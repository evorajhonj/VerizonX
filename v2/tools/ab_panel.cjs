const {chromium}=require("playwright-core");
const assert=require("node:assert/strict");
(async()=>{
const [port,mode,out]=process.argv.slice(2);
const http=process.env.VX_HTTP_PORT;
const mapping=http ? "MAP 10.0.0.1:80 127.0.0.1:"+http+",MAP 10.0.0.1:443 127.0.0.1:"+port : "MAP 10.15.0.1:8788 127.0.0.1:"+port;
const browser=await chromium.launch({args:["--no-proxy-server","--host-resolver-rules="+mapping]});
const page=await browser.newPage({ignoreHTTPSErrors:true,viewport:{width:1440,height:960}});
page.setDefaultTimeout(35000)
try{
 if(http){
   const portal=await page.goto("http://10.0.0.1/");
   assert.equal(portal.status(),200);
   assert.equal(page.url(),"http://10.0.0.1/");
 }
 await page.goto(http?"http://10.0.0.1/admin":"https://10.15.0.1:8788/admin/",{waitUntil:"domcontentloaded"});
 if(http) assert.equal(page.url(),"https://10.0.0.1/admin/");
 await page.fill("#vx-user","bench");
 await page.fill("#vx-pass",process.env.VX_PASSWORD);
 await page.press("#vx-pass","Enter");
 if(mode==="new") await page.getByRole("button",{name:"Set up later",exact:true}).click(); // published build 62 only
 await page.getByText("Overview",{exact:true}).first().waitFor({timeout:60000});
 if(process.env.VX_MONITOR_TEST==="1"){
   await page.getByText("System",{exact:true}).first().click();
   await page.getByText("Updates",{exact:true}).last().click();
   await page.getByRole("button",{name:"Check and stage update"}).waitFor();
   console.log("Dashboard and GitHub update control visible");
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
