// Offline test: every request is intercepted. No live gateway or external network.
const {chromium}=require("playwright-core")
const fs=require("node:fs"),assert=require("node:assert/strict")
const dist=process.env.VX_EMBEDDED_UI==="1"?"artifacts/usb/embedded/":"ui/admin/dist/",out=process.env.VX_TEMPLATE_UI==="1"?"artifacts/shadcn-ui/":"artifacts/usb/ui/"
fs.mkdirSync(out,{recursive:true})
const customer={brand:"VerizonX",accent:"#6141df",client:27,credit_cents:0,credit_seconds:0,notice:"",stations:[{id:1,name:"Main vendo"}],station:1,remaining_ms:3600000,paused:false,can_pause:true,held:false,cooldown_ms:0,rates:[{bonus:0,pulses:1,minutes:15},{bonus:0,pulses:5,minutes:60},{bonus:0,pulses:10,minutes:180}]}
const status={sales:3,pulses:15,equipment:[],fabric:{version:0,ssid:"VerizonX",country:"PH",channel:6,encryption:"wpa2",targets:["198.51.100.2","203.0.113.2"]},vlans:{version:0,segments:[]},serial_config:{version:0,port:"auto",baud:300,billing:false,output:"off",invert:false},serial_adapters:{"/dev/ttyUSB2":"FTDI"},serial_ports:["/dev/ttyUSB2"],pulse_map:{version:0,counts:[1,5,10]},presence:{version:0,idle:0,absent:0,resume:false},station_lock:true,queues:{version:0,enabled:false,overhead:0,atm:false,rules:""},slot:{version:0,first:15,extend:30,attempts:3,window:300,cooldown:60,auto:0,low:0,inactive:0,redeemed:0},access:{version:0,free:'',blocked:'',hosts:'',reservations:''},calendar:{version:0,minute:120,task:'disabled',days:0,last:null,offset:0},power:true,interfaces:[{name:'vxwan0',rx:8800000,tx:2200000}],system:{clock:Date.now(),total:380000,available:200000,bytes:131072,firmware:true,load:"0.24",dhcp:[20,15,48,"10.44.0","vlan"],schedule:{hours:6,copies:[]}},policy:{},bench:{managed:true,},network:{lab:true,applied:true,wan:true,dns:true,clients:[1,2].map(client=>({client,hostname:client===1?"Desk-A":null,alias:client===1?"Avery":"Sam",created:1797282000000,seen:1797292800000,changed:1797292800000,mac:"02:00:00:00:00:0"+client,last_ip:"10.44.0."+(19+client),remaining:client*600000,paused:true,revision:1,pauses:0}))},uptime:5600,total_cents:1500,active:2,paused:1,version:"2.0.0-dev.61",architecture:"x86_64"}
const rewards={version:1,threshold:5,small:2,big:15,odds:20,cost:10,minutes:15,wheel:1,balance:25,spun:false,history:[{client:27,kind:"Purchase",points:10,minutes:0,at:1797292800000}]}
status.shop={daily:[],audit:[],vouchers:[],rates:customer.rates.map(r=>({...r,scheduled:0,starts:0,until:0,version:1,mb:r.pulses===5?250:0,points:r.pulses,validity:24,cap:3,penalty:15})),rewards,history:rewards.history}
status.shop.business={sites:[{name:"South",id:2,seen:0,pending:false,approved:1,revision:1,down:18600,up:17000,fingerprint:"123456789abcdef012345678"},{name:"North",id:1,seen:0,pending:true,issued:Date.now(),fingerprint:"abcdef0123456789abcdef01"}],reporters:["sales"],down:0,up:0,version:0,keys:[{id:2,name:"Till totals",scope:"sales",created:Date.now(),seen:null}],expenses:[]}
status.shop.daily=[{at:1797292800000,sales:1,cents:500,commission:100,expense:50,seconds:3600,serial:500,uses:0}]
status.stations=[1,2].map(id=>({details:{revision:0,vlan:null,description:"",brand:"",notice:"",accent:""},rate_revision:0,overrides:[],register:{seller:"",location:"",revision:0,total:500,collected:0,cash:500,history:[]},name:id===1?"Main":"North",id,enabled:true,busy:false,lease:null,cents:0,pending:0,sales:0,share:10,commission:0,multiplier:100,paired:id===2,hardware:id===2?{board:"Test module",firmware:"1.3",interface:"eth0",observed:Date.now(),uptime:3660}:null,heartbeat:0}))
status.network.leases=[]
status.network.transitions=[]
status.policy={manual:true,brand:"VerizonX",notice:"Welcome",accent:"#6141df",version:1,idle:0,quiet:300,limit:0,debounce:50}
const snapshot=Buffer.concat([Buffer.from("SQLite format 3\0"),Buffer.alloc(4096,19)])
const checksum=require("node:crypto").createHash("sha256").update(snapshot).digest("hex")
status.system.schedule.copies=[["vx-fixture.sqlite3",checksum]]
let staged=0
async function run(){
 const browser=await chromium.launch({executablePath:process.env.VX_BROWSER||undefined})
 try{
 const page=await browser.newPage()
 page.setDefaultTimeout(10000)
 const errors=[];let change
 let owner=false,offline=false
 page.on("pageerror",err=>{console.error(err.message);errors.push(err.message)})
 await page.addInitScript(()=>{window.EventSource=undefined})
 await page.route("**/*",route=>{
    const path=new URL(route.request().url()).pathname
    if(path==="/")return route.fulfill({path:"ui/customer/index.html",contentType:"text/html"})
    if(path.startsWith("/admin/")&&!path.includes(".."))return route.fulfill({path:dist+(path.slice(7)||"index.html")})
    if(path==="/api/v2/customer"&&offline)return route.abort()
    if(path==="/api/v2/queues"||path==="/api/v2/coin-policy"||path==="/api/v2/access"||path==="/api/v2/calendar"){
      change=route.request().postDataJSON()
      return route.fulfill({json:{...change,offset:0,version:1}})
    }
    if(path==="/api/v2/system-log")return route.fulfill({json:{available:true,rows:[{date:"2026-12-16",clock:"11:00:00",level:"Warning",tag:"dnsmasq",message:"Timeout"}]}})
    if(path==="/api/v2/account"){
      if(route.request().method()==="GET")return route.fulfill({json:{name:"admin",retention:0,enabled:false,left:0,history:[{at:Date.now(),detail:"Sign in · Linux / Firefox"}]}})
      change=route.request().postDataJSON()
      return route.fulfill({json:change.action==="prepare"?{codes:Array.from({length:21},(_,i)=>String(i).padStart(32,"0"))}:{ok:true}})
    }
    if(path==="/api/v2/power"){
      change=route.request().postDataJSON()
      return route.fulfill({json:{accepted:true}})
    }
    if(path==="/api/v2/traffic")return route.fulfill({json:{now:Date.now(),samples:[{at:Date.now()-300000,name:"vxwan0",rx:500000,tx:100000,span:300000}]}})
    if(process.env.VX_TEMPLATE_UI==="1"&&path==="/api/v2/insights"){
      const rows=[5,10,5,1,10,5].map((pesos,i)=>({at:Date.now()-i*540000,ref:"R"+(38-i),kind:"Sale",channel:i===1?"Voucher":"Coin",state:"Paid",client:[4,17,3,9,5,12][i],station:1,cents:pesos*100,seconds:pesos*720,detail:""}))
      const groups=[12200,18700,16400,25500,21100,32200,29300].map((cents,i)=>({axis:"date",label:new Date(Date.now()+28800000-86400000*(6-i)).toISOString().slice(0,10),cents,count:30}))
      return route.fulfill({json:{count:6,sales:90,gross:groups.slice(-3).reduce((n,g)=>n+g.cents,0),groups,rows}})
    }
    if(path==="/api/v2/insights")return route.fulfill({json:{count:1,sales:1,gross:500,groups:[{axis:"date",label:new Date(Date.now()+28800000).toISOString().slice(0,10),cents:500,count:1},{axis:"channel",label:"remote",cents:500,count:1},{axis:"product",label:"60 min · ₱5.00",cents:500,count:1},{axis:"station",label:"Station #2",cents:500,count:1}],rows:[{at:Date.now(),ref:"R12",kind:"Sale",channel:"remote",state:"Paid",client:4,station:2,cents:500,seconds:3600,detail:""}]}})
    if(path==="/api/v2/backups/vx-fixture.sqlite3")return route.fulfill({body:snapshot})
    if(path==="/api/v2/uploads/restore"){
      assert.deepEqual(route.request().postDataBuffer(),snapshot)
      assert.equal(route.request().headers()["x-confirm"],checksum)
      staged++
      return route.fulfill({json:{ok:true}})
    }
    if(path==="/api/v2/directory"){
      const q=route.request().postDataJSON()
      return route.fulfill({json:{clients:[{...status.network.clients[0],alias:"Archive "+q.page}],more:q.page===0}})
    }
    if(path==="/api/v2/business"){
      change=route.request().postDataJSON()
      const codes=[1,2].map(id=>({id,code:"NET-ABCDEFGHJKLMN000"+id,minutes:60,mb:250,points:5,expires:1797897600000,batch:"123456789ABCDEF0"}))
      return route.fulfill({json:["convert","batch"].includes(change.action)?{codes}:change.action==="reprint"?{codes:codes.slice(0,1)}:{}})
    }
    if(path==="/api/v2/calendar/clock"){change=route.request().postDataJSON();return route.fulfill({json:{guest_clock:Date.now()}})}
    if(path==="/api/v2/probe"){change=route.request().postDataJSON();return route.fulfill({json:{tcp_ms:2,mbps:32,bytes:1048576}})}
    if(path==="/api/v2/controls"){
        const v=route.request().postDataJSON()
        if(["fabric","equipment","rollout"].includes(v.action)){change=v;return route.fulfill({json:{}})}
        if(v.action==="vlans"){change=v;status.vlans={...v.plan,version:v.plan.version+1};return route.fulfill({json:{}})}
        if(v.action==="design"||v.action==="serial"||v.action==="cleanup"||v.action==="retention"||v.action==="switching"||v.action==="presence"||v.action==="mapping"){
          change=v
          return route.fulfill({json:{preview:"preview-digest",count:2}})
        }
        if(v.action==="manage") change=v
        return route.fulfill({json:{grants:{used_ms:[0,30000,60000,0,0,180000,0],start:1796745600000,daily:[0,900,0,1800,0,0,3600],recent:[{at:1797292800000,source:"Coin",cents:500,seconds:3600,station:1}]},history:[{at:1797292800000,actor:"DHCP",detail:"First lease"}]}})
    }
    if(path==="/api/v2/stations"||path==="/api/v2/gift"||path==="/api/v2/shop"||path==="/api/v2/command"){
        change=route.request().postDataJSON()
        return route.fulfill({json:{seconds:120}})
    }
    const data={bootstrap:{configured:true,signed_in:owner},status,setup:{storage:{free:321,total:512},saved:{version:1},vm:true},customer}
    return route.fulfill({json:data[path.split("/").pop()]||{}})
 })
 async function check(name,width){
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(!/NaN|undefined/.test(await page.locator("body").innerText()),"invalid displayed data")
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    if(overflow>1)console.error(await page.evaluate(()=>[...document.querySelectorAll("main *")].filter(e=>e.getBoundingClientRect().right>innerWidth+2).slice(0,5).map(e=>[e.className?.toString()?.slice(0,120),e.textContent?.slice(0,60)])))
    assert.ok(overflow<=1,name+" "+width+" overflows "+overflow)
    if(width===360||width===1280)await page.screenshot({path:out+name+"-"+width+".png",fullPage:true})
 }
 async function section(name){
   const dropdown=page.getByLabel("Gateway section",{exact:true})
   await dropdown.waitFor({state:"attached"})
   if(await dropdown.isVisible())await dropdown.selectOption(name)
   else await page.getByRole("navigation",{name:"Gateway sections"}).getByRole("button",{name,exact:true}).click()
 }
 if(process.env.VX_SUNSET==="1"){
  Object.assign(customer,{ip:"10.0.0.20",mac:"02:00:00:00:00:01",remaining_ms:0})
  for(const width of [390,320,1024]){
    await page.setViewportSize({width,height:847})
    await page.goto("https://vx.invalid/")
    await page.waitForSelector("#prices tr")
    await page.evaluate(()=>document.fonts.ready)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:out+"sunset-"+width+".png",fullPage:true})
  }
  await page.click("#theme")
  customer.remaining_ms=60000
  await page.reload()
  await page.waitForSelector("#toggle:enabled")
  await page.fill("#code","VXTEST123456")
  await page.click("#apply")
  await page.waitForFunction(()=>document.querySelector("#code").value==="")
  assert.equal(change.code,"VXTEST123456")
  await page.click("#buy")
  customer.lease={ms:15000,id:"fixture"}
  await page.reload()
  await page.waitForSelector("dialog[open]")
  assert.deepEqual(errors,[])
  console.log("PASS sunset portal")
  return
 }
 if(process.env.VX_TEMPLATE_UI==="1"){
    owner=true
    Object.assign(status,{sales:146,pulses:1230,total_cents:134900})
    for(const width of [1440,360,320,768,1280]){
      await page.setViewportSize({width,height:930})
      await page.goto("https://vx.invalid/admin/")
      await page.getByRole("heading",{name:"Dashboard",exact:true}).waitFor()
      await page.getByText("Recent Sales",{exact:true}).first().waitFor()
      await page.waitForTimeout(500)
      await page.screenshot({path:out+"dashboard-"+width+".png"})
      await check("overview",width)
      if(width<768)await page.locator('[data-slot="sidebar-trigger"]').click()
      else {
        await page.locator('[data-slot="sidebar-trigger"]').click()
        await page.locator('[data-state=collapsed][data-slot=sidebar]').waitFor()
        await page.locator('[data-slot="sidebar-trigger"]').click()
      }
      await page.locator('[data-sidebar="menu-button"]').filter({hasText:"Coin Reader"}).first().click()
      await page.getByRole("heading",{name:"Coin Reader",exact:true}).waitFor()
      await page.waitForTimeout(400)
      await check("reader",width)
      await page.getByRole("tab",{name:"Serial & Pulse Map"}).click()
      await page.getByText("Serial connection",{exact:true}).first().waitFor()
      await check("serial",width)
      assert.equal(errors.length,0,errors.join(", "))
      console.log("PASS Shadcn Admin layout, navigation and Reader",width)
    }
    return
 }
 for(const width of [320,360,768,1280]){
    await page.setViewportSize({width,height:820})
    owner=false
    await page.goto("https://vx.invalid/admin/")
    await page.getByText("Admin sign-in").waitFor()
    await check("login",width)
    owner=true
    await page.reload()
    await page.getByText("Gateway connected").waitFor()
    await page.getByText("Recent transactions").waitFor()
    await page.getByText("321 / 512 MiB").waitFor()
    await page.getByText("24-hour traffic · 1 interval").click()
    await page.getByText("R12 · remote").waitFor()
    for(const value of ["Today","Month to date","Year to date"]){
     const [req]=await Promise.all([page.waitForRequest(r=>r.url().endsWith("/api/v2/insights")),page.getByLabel("Revenue period").selectOption(value)])
     const {start,end,kind}=req.postDataJSON()
     assert.equal(kind,"Sale")
     assert.equal((start+28800000)%86400000,0)
     assert.ok(end-start>0&&end-start<=366*86400000)
     if(value==="Today")assert.equal(end-start,86400000)
     await page.getByText("Recent transactions").waitFor()
    }
    await check("dashboard",width)
    for(const name of ["Fleet","Audit","Sales","Stations","Settings","Network","System","Reader","Vouchers"]){
      await section(name)
      if(name==="Fleet"){
        await page.getByText("Publish on next sync",{exact:true}).waitFor()
      }
      if(name==="Audit"){
        await page.getByLabel("System level").selectOption("Warning")
        await page.getByLabel("System tag").selectOption("dnsmasq")
        await page.getByLabel("System date").fill("2026-12-16")
        await page.getByLabel("System message").fill("offline")
        await page.getByText("No matching system events").waitFor()
        await page.getByLabel("System message").fill("TIMEOUT")
        await page.getByText("No matching system events").waitFor({state:"hidden"})

        await page.getByLabel("Activity retention · days").fill("90")
        page.once("dialog",d=>d.accept())
        await page.getByText("Save retention",{exact:true}).click()
        await page.getByText("Activity retention saved").waitFor()
        assert.equal(change.days,90)
        await page.getByLabel("Event category").selectOption("Security")
        await page.getByLabel("Severity").selectOption("Warning")
        const [filtered]=await Promise.all([page.waitForRequest(r=>r.url().endsWith("/api/v2/insights")),page.getByRole("button",{name:"Apply filters",exact:true}).click()])
        assert.equal(filtered.postDataJSON().category,"Security")
        assert.equal(filtered.postDataJSON().severity,"Warning")
        await page.getByText("Follow activity").click()
        if(width===320){
          const poll=await page.waitForRequest(r=>r.url().endsWith("/api/v2/insights"))
          assert.equal(poll.postDataJSON().kind,"Audit")
        }
        await page.getByText("Stop live updates").click()
        await page.getByText("Follow activity").waitFor()
      }
      if(name==="Fleet"){
        page.once("dialog",d=>d.accept("bad"))
        await page.getByText("Approve key").click()
        await page.getByText("Fingerprint mismatch").waitFor()
        page.once("dialog",d=>d.accept("ABCDEF0123456789abcdef01"))
        await page.getByText("Approve key").click()
        await page.getByText("Saved",{exact:true}).waitFor()
        assert.deepEqual(change,{action:"approve",id:1,fingerprint:"abcdef0123456789abcdef01"})
      }
      if(name==="Stations"){
        await page.getByLabel("Banknote input").check()
        await page.getByText("Save reader profile",{exact:true}).click()
        await page.getByText("Station settings saved").waitFor()
        assert.equal(change.action,"equipment")
        assert.equal(change.profile.notes,true)
        assert.deepEqual(change.profile.note_counts,[1,5,10])
        await check("reader profile",width)
        await page.getByLabel("Lock station during active and paused sessions").click()
        await page.getByText("Switching policy saved").waitFor()
        assert.deepEqual(change,{action:"switching",locked:false})
        await page.getByText("Station details",{exact:true}).first().click()
        await page.locator("[name=stationVlan]").first().fill("15")
        assert.ok(await page.getByText("Save station details").first().isDisabled())
        await page.locator("[name=stationVlan]").first().fill("100")
        await page.locator("[name=brand]").first().fill("Shop")
        await page.getByText("Save station details").first().click()
        await page.getByText("Station updated",{exact:true}).waitFor()
        assert.equal(change.settings.vlan,100)
        assert.equal(change.settings.brand,"Shop")
        await page.getByText("Local rates · 0 overrides").first().click()
        await page.locator("[name=minutes-5]").first().fill("90")
        await page.locator("[name=points-5]").first().fill("8")
        await page.locator("[name=note-5]").first().fill("Special")
        page.once("dialog",d=>d.accept())
        await page.getByText("Publish local rates").first().click()
        await page.getByText("Station updated",{exact:true}).waitFor()
        assert.deepEqual(change,{action:"rates",station:1,revision:0,tiers:[{pulses:5,minutes:90,points:8,note:"Special"}]})
        await page.getByText("Test module · eth0 · Firmware 1.3").waitFor()
        await page.getByText("Local rates · 0 overrides").last().click()
        await page.locator("[name=raw-5]").fill("1")
        assert.ok(await page.getByText("Publish local rates").last().isDisabled())
        await page.locator("[name=raw-5]").fill("2")
        page.once("dialog",d=>d.accept())
        await page.getByText("Publish local rates").last().click()
        await page.waitForFunction(()=>document.body.textContent.includes("Station updated"))
        assert.deepEqual(change.counts,[1,2,10])
        await page.getByText("Seller and location",{exact:true}).first().click()
        await page.locator("[name=seller]").first().fill("Maria")
        await page.locator("[name=location]").first().fill("Shop")
        await page.getByText("Save profile",{exact:true}).first().click()
        await page.getByText("Station updated",{exact:true}).waitFor()
        assert.deepEqual(change,{action:"profile",station:1,revision:0,seller:"Maria",location:"Shop"})
        await page.getByText("Collections · None yet",{exact:true}).first().click()
        await page.locator("[name=note]").first().fill("Shift end")
        page.once("dialog",d=>d.accept())
        await page.getByText("Record collection",{exact:true}).first().click()
        await page.getByText("Station updated",{exact:true}).waitFor()
        assert.deepEqual(change,{action:"collect",station:1,revision:0,expected:500,total:500,note:"Shift end"})
      }
      if(name==="Settings"){
        await page.locator("[name=departure]").fill("60")
        await page.locator("[name=trafficIdle]").fill("15")
        await page.getByLabel("Resume on verified lease return").check()
        await page.getByText("Save pause rules").click()
        await page.getByText("Enter 0 or 30–86,400 seconds.").waitFor()
        await page.locator("[name=trafficIdle]").fill("300")
        await page.getByText("Save pause rules").click()
        await page.getByText("Pause rules saved").waitFor()
        assert.deepEqual(change.policy,{version:0,absent:60,idle:300,resume:true})
        await page.getByLabel("Business subtitle").fill("Corner Shop")
        await page.getByLabel("Logo initials").fill("vx")
        await page.getByLabel("Footer label").fill("My connection")
        await page.getByLabel("Footer destination").selectOption("device")
        await page.getByLabel("Low-time alarm",{exact:false}).fill("120")
        await page.getByText("VX",{exact:true}).waitFor()
        await page.getByLabel("After payment").selectOption("device")
        const png=await page.screenshot({clip:{x:0,y:0,width:32,height:32}})
        await page.getByLabel(/Shop logo ·/).setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:png})
        await page.locator("canvas[aria-label='Shop logo']").waitFor()
        await page.getByText("Remove logo",{exact:true}).click()
        await page.getByText("Portal layout editor",{exact:true}).click()
        await page.getByText("Rates first",{exact:true}).click()
        assert.equal(await page.locator('[aria-label="Panel preview"]>div').first().innerText(),"Rates · My device")
        await page.getByLabel("Panel HTML and CSS").fill("<script>bad</script>")
        await page.getByText("Invalid panel markup",{exact:true}).waitFor()
        await page.getByText("Session first",{exact:true}).click()
        await page.getByLabel(/Banner media/).setInputFiles({name:"icon.png",mimeType:"image/png",buffer:png})
        await page.getByText("Use as logo",{exact:true}).waitFor()
        await page.getByText("Add banner",{exact:true}).click()
        await page.getByText("Welcome to VerizonX",{exact:true}).waitFor()
        await page.locator("#slide-code").fill("<iframe>invalid</iframe>")
        await page.getByText(/Invalid banner format/).waitFor()
        await page.getByText("Discard banner edits").click()
        await page.getByText("Add banner",{exact:true}).click()
        await page.getByText("Save browser theme",{exact:true}).click()
        await page.getByText("Discard draft",{exact:true}).click()
        assert.equal(await page.locator("#slide-code").inputValue(),"")
        await page.getByText("Load VerizonX").click()
        await page.getByText("Welcome to VerizonX",{exact:true}).waitFor()
        await page.getByText("Remove theme").click()
      }
      if(name==="Reader"){
        assert.ok(await page.getByLabel("SET control").isDisabled())
        await page.getByLabel("RXD mode").selectOption("billing")
        assert.ok(await page.getByLabel("SET control").isDisabled())
        await page.getByLabel("USB-TTL port").selectOption("/dev/ttyUSB2")
        await page.getByLabel("SET control").selectOption("dtr")
        await page.getByLabel("Invert SET logic").check()
        await page.getByLabel("Baud rate").selectOption("1200")
        await page.getByText("Apply serial settings").click()
        await page.getByText("Reader settings saved").waitFor()
        assert.deepEqual(change.policy,{port:"/dev/ttyUSB2",baud:1200,version:0,billing:true,output:"dtr",invert:true})
        await page.locator("[name=pulses-5]").fill("1")
        assert.ok(await page.getByText("Save pulse mapping").isDisabled())
        await page.locator("[name=pulses-5]").fill("2")
        await page.locator("[name=test-count]").fill("2")
        await page.getByText("Preview: ₱5").waitFor()
        page.once("dialog",d=>d.accept())
        await page.getByText("Save pulse mapping").click()
        await page.getByText("Serial mapping saved").waitFor()
        assert.deepEqual(change.policy,{version:0,counts:[1,2,10]})
        await page.locator("[name=coin-auto]").fill("29")
        await page.getByText("Save coin policies").click()
        await page.getByText(/Use zero or a delay/).waitFor()
        await page.locator("[name=coin-auto]").fill("8")
        await page.getByText("Save coin policies").click()
        await page.getByText("Coin policies saved").waitFor()
        assert.equal(change.auto,8)
      }
      if(name==="Network"){
        await page.getByLabel("Bridge extra LAN").check()
        await page.getByText("Save VM network",{exact:true}).click()
        await page.getByText("VM profile saved").waitFor()
        assert.equal(change.plan.bridge,true)
        await page.getByLabel("Speed test server").selectOption("backup")
        await page.getByText("Run speed test",{exact:true}).click()
        await page.getByText(/TCP ping 2/).waitFor()
        assert.equal(change.server,"backup")
        await page.getByText("Add VLAN",{exact:true}).click()
        await page.getByText("Stage networks",{exact:true}).click()
        await page.getByText("Tagged networks staged for next VM boot.").waitFor()
        assert.equal(change.action,"vlans")
        await check("vlans",width)
        await page.getByText("Gaming preset").click()
        await page.getByLabel("Application profile").selectOption("Mail sync")
        await page.getByLabel("Traffic class").selectOption("bulk")
        await page.getByText("Apply to draft",{exact:true}).click()
        page.once("dialog",d=>d.accept())
        await page.getByText("Stage queue profile").click()
        await page.getByText("Queue profile staged").waitFor()
        assert.equal(change.enabled,true)
        assert.match(change.rules,/udp 3074 priority/)
        assert.match(change.rules,/tcp 993 bulk/)
        await page.locator("[name=resolvers]").fill("198.51.100.2")
        await page.locator("[name=hosts]").fill("offers.test 198.51.100.2")
        await page.locator("[name=free]").fill("198.51.100.2 tcp 80")
        page.once("dialog",d=>d.accept())
        await page.getByText("Stage network rules").click()
        await page.getByText("Rules staged for next boot").waitFor()
        assert.equal(change.resolvers,"198.51.100.2")
        assert.equal(change.hosts,"offers.test 198.51.100.2")
      }
      if(name==="System"){
        page.once("dialog",d=>d.accept())
        await page.getByText("Restore portal design only").click()
        await page.getByText(/Portal design restored/).waitFor()
        assert.equal(change.action,"design")
        assert.equal(change.sha,checksum)
        const vault=page.locator("details").filter({has:page.locator("summary",{hasText:"Encrypted backup"})}).last()
        await vault.locator("summary").click()
        const pass="sample only temporary strong passphrase"
        await vault.getByLabel("Backup passphrase").fill(pass)
        await vault.getByLabel("Repeat passphrase").fill(pass)
        const download=page.waitForEvent("download")
        await vault.getByText("Download encrypted copy").click()
        const bytes=fs.readFileSync(await (await download).path())
        assert.equal(bytes.subarray(0,8).toString(),"VXBACK01")
        assert.ok(!bytes.includes("SQLite format 3"))
        await vault.getByRole("button",{name:"Recover",exact:true}).click()
        const before=staged
        for(const mode of ["wrong","corrupt","valid"]){
          const buffer=Buffer.from(bytes)
          if(mode==="corrupt")buffer[buffer.length-1]^=1
          await vault.locator("[name=archive]").setInputFiles({name:"sample.vxb",mimeType:"application/octet-stream",buffer})
          await vault.getByLabel("Backup passphrase").fill(mode==="wrong"?pass+"x":pass)
          if(mode==="valid")page.once("dialog",d=>d.accept())
          await vault.getByText("Decrypt and stage").click()
          if(mode!=="valid"){
            await vault.getByText(/Cannot open backup/).waitFor()
            assert.equal(staged,before)
          }else{
            await vault.getByText(/Snapshot staged/).waitFor()
            assert.equal(staged,before+1)
          }
        }
        await vault.locator("summary").click()
        await page.getByText("Till totals",{exact:true}).waitFor()
        await page.getByLabel("Reporting access").selectOption("health")
        await page.getByLabel("Account action").selectOption("prepare")
        await page.getByLabel("Current owner password").fill("fixture")
        await page.getByRole("button",{name:"Generate sign-in codes"}).click()
        assert.equal((await page.getByLabel("Private code list").inputValue()).split("\n").length,21)
        await page.getByLabel("First saved code").fill("0".repeat(32))
        await page.getByLabel("Current owner password").fill("fixture")
        await page.getByRole("button",{name:"Activate saved codes"}).click()
        await page.getByText("Owner settings updated").waitFor()
        assert.equal(change.action,"activate")
        assert.equal(await page.getByLabel("Private code list").count(),0)
        page.once("dialog",d=>d.accept())
        await page.getByText("Apply to VM clock").click()
        await page.getByText("Guest clock updated. Billing time is unchanged.").waitFor()
        assert.equal(change.confirm,"SYNC")
        await page.locator("[name=job]").selectOption("verify")
        await page.getByRole("button",{name:"Thu",exact:true}).click()
        await page.locator("[name=outageWindow]").check()
        await page.getByLabel("Scheduler clock").selectOption("ntp")
        await page.getByText("Save calendar").click()
        await page.getByText("Maintenance calendar saved").waitFor()
        assert.equal(change.ntp,true)
        assert.equal(change.clock,null)
        assert.equal(change.days,8)
        assert.equal(change.outage.duration,1440)
        await page.getByText("Download redacted diagnostics").waitFor()
        const dl=page.waitForEvent("download",{timeout:30000})
        await page.getByText("Download redacted diagnostics").click()
        const file=await dl
        const diag=JSON.parse(fs.readFileSync(await file.path(),"utf8"))
        assert.deepEqual(Object.keys(diag).sort(),["architecture","available","bytes","fleet","held","load","maintenance","network","reader_online","total","uptime","version"])
        assert.deepEqual(diag.fleet,{stations:2,busy:0,pending:1})
        assert.deepEqual(Object.keys(diag.network).sort(),["applied","dns","leases","wan"])
        assert.deepEqual(Object.keys(diag.maintenance).sort(),["backups","queued"])
        await page.getByText("Reboot VM").click()
        const submit=page.getByText("Confirm reboot")
        assert.ok(await submit.isDisabled())
        await page.getByLabel("Type REBOOT to confirm").fill("REBOOT")
        await submit.click()
        await page.getByText(/VM reboot accepted/).waitFor()
        assert.deepEqual(change,{action:"reboot",confirm:"REBOOT"})
      }
      if(name==="Sales"){
        await page.getByText("R12 · Sale · Paid").waitFor()
        await page.getByText("Year to date",{exact:true}).click()
        await page.getByText("Time sold",{exact:true}).click()
        await page.getByText("60 min · ₱5.00 · 1 sale").waitFor()
        await page.getByRole("region",{name:"All matching sales"}).getByText("Station",{exact:true}).click()
        await page.getByText("Station #2 · 1 sale").waitFor()
        const [file]=await Promise.all([page.waitForEvent("download"),page.getByText("Export filtered CSV").click()])
        assert.ok(fs.readFileSync(await file.path(),"utf8").includes('"R12","Sale"'))
        await page.getByText("Reset period").click()
        await page.getByText("R12 · Sale · Paid").waitFor()
      }
      assert.equal(await page.getByText("Record expense",{exact:true}).count(),name==="Sales"?1:0)
      assert.equal(await page.getByText("Register gateway",{exact:true}).count(),name==="Fleet"?1:0)
      await check(name,width)
    }
    await page.getByText("Convert paused time to a voucher").click()
    await page.locator("[name=transfer]").fill("4")
    await page.getByText("Review conversion").click()
    await check("exchange",width)
    const saved=await page.locator("details code").textContent()
    assert.match(saved,/^[0-9A-F]{32}$/)
    await page.getByText("Confirm conversion").click()
    await page.locator("main img[alt='Voucher QR']").first().waitFor()
    assert.deepEqual(change,{action:"convert",client:1,revision:1,minutes:4,code:saved})
    await section("Sales")
    await section("Vouchers")
    await page.locator("[name=alphabet]").selectOption("letters")
    await page.locator("[name=pesos]").fill("10")
    await page.locator("[name=prefix]").fill("NET-")
    await page.locator("[name=count]").fill("2")
    await page.getByText("Create batch",{exact:true}).click()
    await page.locator("main img[alt='Voucher QR']").first().waitFor()
    assert.equal(change.options.prefix,"NET-")
    assert.equal(change.options.alphabet,"letters")
    assert.equal(change.options.pesos,10)
    await page.getByText("Voucher print template").click()
    await page.locator("[name=template]").fill("<div>Not supported</div>")
    await page.getByText(/Invalid ticket layout/).waitFor()
    assert.ok(await page.getByText("Print 2",{exact:true}).isDisabled())
    await page.getByText("Restore default",{exact:true}).click()
    await page.getByText("Save template",{exact:true}).click()
    await page.getByText("Publish template",{exact:true}).click()
    await page.getByText("Template published to this gateway").waitFor()
    assert.equal(change.lines[0].tag,"strong")
    await page.getByText("Clear selection",{exact:true}).click()
    await page.getByText("Select all",{exact:true}).click()
    await page.locator("main input[type=checkbox]").first().uncheck()
    await page.getByText("Print 1",{exact:true}).waitFor()
    await check("tickets",width)
    await page.emulateMedia({media:"print"})
    assert.equal(await page.locator("#voucher-print article").count(),1)
    assert.ok(await page.locator("#voucher-print").isVisible())
    await page.emulateMedia({media:"screen"})
    page.once("dialog",d=>d.accept())
    await page.getByText("Hide batch",{exact:true}).click()
    {
    const saved="id,code,minutes,batch,expires_ms,MB,points,face_value_pesos\r\n1,NET-ABCDEFGHJKLMN0001,60,123456789ABCDEF0,1797897600000,250,5,0"
    const file=page.getByLabel("Reprint unused vouchers from saved CSV")
    await file.setInputFiles({name:"bad.csv",mimeType:"text/csv",buffer:Buffer.from("bad")})
    await page.getByText("Choose an original VerizonX voucher CSV.").waitFor()
    await file.setInputFiles({name:"vouchers.csv",mimeType:"text/csv",buffer:Buffer.from(saved)})
    await page.getByText("1 of 1 unused vouchers verified.",{exact:false}).waitFor()
    await page.getByText("Print 1",{exact:true}).waitFor()
    assert.equal(await page.locator("#voucher-print article").count(),1)
    }
    await section("System")
    await page.getByText("Hotspot network").waitFor()
    await page.getByText("Network diagnostics ·",{exact:false}).first().click()
    await page.getByText("Hotspot neighbors",{exact:true}).waitFor()
    await page.locator("select:has(option[value=direct])").selectOption("direct")
    await page.locator('input[name=manager]').fill("02:00:00:00:00:02")
    await check("system",width)
    await section("Devices")
    await page.getByLabel("Customer device").selectOption("1")
    await page.getByText("First lease").waitFor()
    await page.getByText("Time credited · 7 days").waitFor()
    await page.getByText("Time used · 7 days").waitFor()
    const [archive]=await Promise.all([page.waitForRequest(r=>r.url().endsWith("/api/v2/insights")),page.getByRole("button",{name:"Session archive",exact:true}).click()])
    assert.equal(archive.postDataJSON().kind,"Session")
    assert.equal(archive.postDataJSON().client,1)
    await page.getByText("Session archive · #1").waitFor()
    await page.getByRole("button",{name:"Close session archive"}).click()
    await page.getByText("Recent grants (1)").click()
    await page.getByText("₱5.00 · 60 min",{exact:true}).waitFor()
    await page.locator("[name=operation]").selectOption("markap")
    await page.locator("[name=reason]").fill("Hallway")
    page.once("dialog",d=>d.accept())
    await page.getByText("Review change").click()
    await page.getByText("Customer updated").waitFor()
    assert.deepEqual(change.change,{operation:"markap"})
    for(const [operation,key,value] of [["points","delta",20],["topup","mode","extend"],["membership","kind","member"],["expiry","hours",6],["allowance","cap",3]]){
      await page.locator("[name=operation]").selectOption(operation)
      const input=page.locator("[name="+key+"]")
      if(key==="kind"||key==="mode")await input.selectOption(value)
      else await input.fill(String(value))
      await page.locator("[name=reason]").fill("Owner correction")
      change=null
      page.once("dialog",d=>d.accept())
      await page.getByText("Review change").click()
      await page.getByText("Customer updated").waitFor()
      assert.deepEqual(change.change,{operation,[key]:value,...(key==="delta"?{expected:0}:{})})
    }
    await page.locator("[name=operation]").selectOption("merge")
    await page.locator("[name=destination]").selectOption("2")
    await page.locator("[name=reason]").fill("Device change")
    await check("devices",width)
    change=null
    page.once("dialog",d=>d.accept())
    await page.getByText("Review change").click()
    await page.getByText("Customer updated").waitFor()
    assert.deepEqual(change.change,{operation:"merge",target:2,destination_revision:1})
    Object.assign(status.network.clients[0],{ip:"10.44.0.20",paused:false})
    Object.assign(status.network,{applied:true,leases:["10.44.0.20"]})
    await page.reload()
    await section("Customers")
    await page.getByText("Search all records",{exact:true}).click()
    await page.getByText(/Archive 0/).first().waitFor()
    await page.getByRole("button",{name:"Next",exact:true}).first().click()
    await page.getByText(/Archive 1/).first().waitFor()
    await page.getByText("Back to recent").click()
    page.once("dialog",d=>d.accept())
    await page.getByText("Preview cleanup").click()
    await page.getByText("Cleared 2 finished profiles").waitFor()
    assert.equal(change.confirm,"preview-digest")
    await page.getByLabel("Device state").selectOption("paused")
    await page.getByLabel("Search",{exact:true}).fill("desk-a")
    await page.getByText("No matching customers.").waitFor()
    await page.getByLabel("Device state").selectOption("online")
    await page.getByText(/Desk-A/).first().waitFor()
    assert.equal(await page.getByRole("button",{name:"Rename",exact:true}).count(),1)
    await page.getByLabel("Search",{exact:true}).fill("")
    await page.getByLabel("Device state").selectOption("any")
    await page.locator("[name=giftMinutes]").fill("10")
    await page.locator("[name=giftReason]").fill("Guest appreciation")
    await check("grant",width)
    page.once("dialog",d=>d.accept())
    await page.getByText("Grant active sessions",{exact:true}).click()
    await page.getByText("Time granted to 1 sessions").waitFor()
    assert.deepEqual(change.recipients,[[1,1]])
    Object.assign(status.network.clients[0],{ip:null,paused:true})
    await section("Rates")
    await page.getByText("Loyalty & daily wheel").waitFor()
    await page.getByText(/Saved rate sets/).click()
    await page.getByLabel("Rate set name").fill("Weekend")
    await page.getByText("Save active rates").click()
    await page.getByText("Changes saved").waitFor()
    assert.deepEqual(change,{action:"saveplan",name:"Weekend",versions:[1,1,1]})
    await page.getByText(/Saved rate sets/).click()
    assert.equal(await page.locator("#voucher-print").count(),0)
    await check("rates",width)
    await page.getByText("Save ₱5 rate").click()
    await page.getByText("Changes saved").waitFor()
    assert.equal(change.terms.mb,250)
    assert.equal(change.terms.penalty,15)
    page.once("dialog",d=>d.accept())
    await page.getByText("Reset ₱5 rate").click()
    await page.getByText("Changes saved").waitFor()
    assert.equal(change.minutes,60)
    assert.equal(change.terms.mb,0)
    customer.logo_id="a".repeat(64)
    customer.identity={logo:"f00f".repeat(1024),after:"device",subtitle:"Corner shop",footer:"My connection",link:"device",monogram:"VX",alarm:120}
    customer.media_id="b".repeat(64)
    customer.studio={icons:["ff0f".repeat(1024)],layout:{first:"info",gap:10,radius:8},sounds:false,slides:[{tag:"em",color:"#342133",align:"center",text:"Weekend WiFi"}]}
    await page.goto("https://vx.invalid/")
    await page.locator("#slides em").filter({hasText:"Weekend WiFi"}).waitFor()
    await page.locator("#slides canvas").waitFor()
    assert.equal(await page.locator(".layout>.info").evaluate(el=>el.style.order),"-1")
    delete customer.studio.icons
    await page.getByText("Pause time",{exact:true}).waitFor()
    assert.deepEqual(await page.locator("#prices tr td:last-child").allTextContents(),["15 minutes","1 hour","3 hours"])
    await page.getByText("Corner shop",{exact:true}).waitFor()
    assert.equal(await page.locator("#footerLink").getAttribute("href"),"#device")
    await page.locator("#shopLogo").waitFor()
    assert.equal(await page.locator("#shopLogo").evaluate(el=>el.getContext("2d").getImageData(0,0,1,1).data[0]),255)
    await check("portal",width)
    await page.locator("#code").click()
    await page.locator("#code").fill("VXTEST123456")
    await page.locator("#apply").click()
    await page.waitForFunction(()=>document.activeElement.id==="device")
    delete customer.identity.logo
    delete customer.logo_id
    customer.studio.sounds=true
    customer.remaining_ms=90000
    await page.reload()
    await page.locator("#lowTime").waitFor()
    await page.evaluate(()=>{
      window.tones=[]
      const start=OscillatorNode.prototype.start
      OscillatorNode.prototype.start=function(...args){window.tones.push(this.frequency.value);return start.apply(this,args)}
    })
    await page.locator("#heading").click()
    await page.waitForFunction(()=>window.tones.includes(660))
    await page.waitForTimeout(1100)
    assert.deepEqual(await page.evaluate(()=>window.tones),[660])
    customer.studio.sounds=false
    customer.remaining_ms=3600000
    customer.station_lock=true
    customer.stations.push({id:2,name:"Busy station",busy:true},{id:3,name:"Offline station",offline:true})
    await page.reload()
    await page.locator("#station option[value='3']").waitFor({state:"attached"})
    for(const id of [2,3])assert.ok(await page.locator("#station option[value='"+id+"']").isDisabled())
    assert.ok(await page.locator("#station").isDisabled())
    customer.station_lock=false
    customer.stations.length=1
    customer.show_rates=customer.show_voucher=customer.show_coin=false
    await page.reload()
    await page.locator("#rates").waitFor({state:"hidden"})
    for(const id of ["#buy","#redeem","#prices"])assert.ok(await page.locator(id).isHidden())
    assert.ok(await page.getByText("My device").isVisible())
    customer.show_rates=customer.show_voucher=customer.show_coin=true
    customer.rewards=rewards
    await page.reload()
    await page.getByText("25 points").waitFor()
    await check("rewards",width)
    await page.locator("#spin").click()
    await page.locator("#notice").filter({hasText:"added"}).waitFor()
    assert.equal(change.action,"spin")
    assert.equal(change.version,1)
    delete customer.rewards
    await page.locator("#code").click()
    assert.ok(await page.locator("#redeem").isVisible())
    assert.ok(await page.locator("#code").evaluate(el=>document.activeElement===el))
    Object.assign(customer,{credit_cents:500,credit_seconds:3600,held:true})
    await page.reload()
    await page.getByText("Connection unavailable · Time protected",{exact:true}).waitFor()
    assert.ok(await page.locator("#buy").isDisabled())
    customer.held=false
    await page.reload()
    await page.getByText("Continue payment").waitFor()
    assert.ok(await page.locator("#buy").isEnabled())
    await page.locator("#meta").filter({hasText:"₱5 saved"}).waitFor()
    customer.lease={ms:15000,id:"fixture"}
    await page.reload()
    await page.locator("dialog[open]").waitFor()
    await check("coin",width)
    const savedLocale=customer.locale
    customer.locale={language:"fil",zone:"UTC",currency:"PHP-code",hostname:"branch-2"}
    await page.reload()
    await page.getByText("Itabi muna").waitFor()
    assert.equal(await page.locator("html").getAttribute("lang"),"fil")
    await check("coin-fil",width)
    customer.locale=savedLocale
    await page.reload()
    await page.locator("dialog[open]").waitFor()
    offline=true
    await page.locator("dialog").waitFor({state:"hidden"})
    assert.ok(await page.locator("#buy").isDisabled())
    offline=false
    if(width===320){
      await page.locator("dialog[open]").waitFor()
      customer.lease.ms=0
      await page.locator("dialog").waitFor({state:"hidden"})
      await page.getByText("Checking slot…").waitFor()
      assert.ok(await page.locator("#buy").isDisabled())
      delete customer.lease
      customer.busy=true
      await page.getByText("Coin slot busy").waitFor()
      assert.ok(await page.locator("#buy").isDisabled())
      customer.busy=false
      await page.getByText("Continue payment").waitFor()
      assert.ok(await page.locator("#buy").isEnabled())
    }
    delete customer.lease
    customer.credit_cents=customer.credit_seconds=0
    console.log("PASS: voucher printing, fleet, sales, settings, stations, sign-in, overview, network, devices and merge, customer, voucher and offline modal",width)
 }
 assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
run().catch(err=>{console.error(err);process.exitCode=1})
