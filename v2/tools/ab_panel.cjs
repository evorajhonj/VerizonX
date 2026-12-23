const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
const [port,mode,out]=process.argv.slice(2);
const http=process.env.VX_HTTP_PORT;
const mapping=http ? "MAP 10.0.0.1:80 127.0.0.1:"+http+",MAP 10.0.0.1:443 127.0.0.1:"+port : "MAP 10.15.0.1:8788 127.0.0.1:"+port;
const browser=await chromium.launch({args:["--no-proxy-server","--host-resolver-rules="+mapping]});
const mobile=process.env.VX_MOBILE==="1";
const page=await browser.newPage({ignoreHTTPSErrors:true,isMobile:mobile,hasTouch:mobile,
  viewport:mobile?{width:375,height:812}:{width:1440,height:960}});
page.on("pageerror",e=>console.error("Browser error:",e.message));
page.setDefaultTimeout(35000)
try{
 if(http){
   const portal=await page.goto("http://10.0.0.1/");
   assert.equal(portal.status(),200);
   assert.equal(await page.locator("#station").count(),0);
   assert.equal(page.url(),"http://10.0.0.1/");
 }
 await page.goto(http?"http://10.0.0.1/admin":"https://10.15.0.1:8788/admin/",{waitUntil:"domcontentloaded"});
 if(http) {
   assert.equal(page.url(),"http://10.0.0.1/admin");
   assert.equal(await page.locator('input').count(),0);
   const [download]=await Promise.all([
     page.waitForEvent("download"),
     page.locator("summary").click().then(()=>page.getByText("Download device certificate").click())
   ]);
   const ca=new (require("node:crypto").X509Certificate)(require("node:fs").readFileSync(await download.path()));
   assert.ok(ca.ca);
   await new Promise((resolve,reject)=>{
     const sock=require("node:tls").connect({host:"127.0.0.1",port:Number(port),ca:ca.toString(),
       checkServerIdentity:(_,cert)=>require("node:tls").checkServerIdentity("10.0.0.1",cert)},()=>{
         sock.end();resolve();
       });
     sock.on("error",reject);
   });
   console.log("Unpaid admin entry and trusted device certificate for 10.0.0.1 verified");
   await page.locator("a.open").click();
   await page.waitForURL("https://10.0.0.1/admin/");
 }
 await page.waitForSelector("#vx-user");
 if(process.env.VX_FIRST_SETUP==="1"){
   assert.equal(await page.locator("#vx-code,#vx-confirm").count(),0);
   assert.equal(await page.getByText("Create admin",{exact:true}).count()>=1,true);
 }
 await page.fill("#vx-user","bench");
 await page.fill("#vx-pass",process.env.VX_PASSWORD);
 await page.press("#vx-pass","Enter");
 if(mode==="new") await page.getByRole("button",{name:"Set up later",exact:true}).click(); // published build 62 only
 await page.getByText("Overview",{exact:true}).first().waitFor({timeout:60000});
 if(process.env.VX_MONITOR_TEST==="1"){
   if(mobile) {
     await page.locator('[data-sidebar="trigger"]').first().tap();
     console.log("Mobile admin dashboard opened at 375px");
   }
   await page.getByText("System",{exact:true}).first().click();
   if(mobile){
     await page.locator('aside button[role="combobox"]:visible').first().click();
     await page.getByRole("option",{name:"Updates",exact:true}).click();
   } else await page.getByText("Updates",{exact:true}).last().click();
   await page.getByRole("button",{name:"Check and stage update"}).waitFor();
   console.log("Dashboard and GitHub update control visible");
   assert.equal(await page.getByText("Stations",{exact:true}).count(),0);
   assert.equal(await page.evaluate(async()=> (await fetch("/api/v2/stations",{method:"POST",headers:{"x-vx2":"local"}})).status),404);
   if(process.env.VX_WAN_TEST==="1"){
     const rejected=await page.evaluate(async()=> (await fetch("/api/v2/github-update",{method:"POST",headers:{"x-vx2":"local","x-confirm":"OFFLINE"},body:new Uint8Array(5000)})).status);
     assert.equal(rejected,400);
     const response=page.waitForResponse(r=>r.url().endsWith("/api/v2/github-update"),{timeout:150000});
     await page.locator("#vx-firmware").setInputFiles(require("node:path").join(__dirname,"../artifacts/eee/mobile67/VerizonX-v2-eee-i686.vxb"));
     await page.getByRole("button",{name:"Continue",exact:true}).click();
     const res=await response;
     assert.equal(res.status(),200);
     await page.getByText("Already on this build or newer.",{exact:true}).first().waitFor();
     console.log("Unsigned upload rejected, signed same-build upload verified without reinstallation");
   }
   const log=await page.evaluate(async()=> (await fetch("/api/v2/system-log")).json());
   console.log("Hardware events",log.rows?.map(r=>r.message));
   assert.ok(log.available && log.rows.some(r=>r.message.includes("Connect USB Ethernet")));
   if(process.env.VX_WAN_TEST==="1") assert.ok(log.rows.some(r=>r.message.includes("gateway 192.168.254.254")));
   assert.ok(log.rows.some(r=>r.message.includes("ttyUSB")));
   assert.ok(log.rows.some(r=>r.message.includes("Admin: listening")));
   return;
 }
 await page.getByText("System",{exact:true}).first().click();
 await page.getByText("Updates",{exact:true}).last().click();
 const check=page.getByRole("button",{name:"Check and stage update"});
 await check.waitFor();
 const build=mode==="new"?62:61;
 await page.getByText(new RegExp("Active build: "+build+" ")).waitFor();
 console.log("Admin login and active build",build);
 if(mode==="stage"){
   page.on("request",r=>{if(r.url().endsWith("/github-update"))console.log("Request sent")});
   page.on("requestfailed",r=>{if(r.url().endsWith("/github-update"))console.log("Failure",r.failure())});
   await check.click();
   console.log("Opened confirmation");
   const reply=page.waitForResponse(r=>r.url().endsWith("/api/v2/github-update"),{timeout:220000});
   await page.getByRole("button",{name:"Continue",exact:true}).click();
   console.log("Confirmed update");
   const r=await reply;const data=await r.json();
   console.log("OTA",r.status(),data);
   assert.equal(data.status,"staged");assert.equal(data.sequence,62);
   await page.waitForTimeout(1000);
 }
 await page.screenshot({path:out+"/panel-"+mode+".png"});
} catch(e){console.log(String(e));await page.screenshot({path:out+"/error.png",timeout:5000}).catch(()=>{});console.log((await page.locator("body").innerText()).slice(-500));throw e}
finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
