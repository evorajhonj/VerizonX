// Run in WSL2 against the bundled component, never the live gateway.
const {chromium}=require("playwright-core")
const assert=require("node:assert/strict")
;(async()=>{
 const browser=await chromium.launch()
 try{
 for(const width of [360,1280]){
 const page=await browser.newPage({viewport:{width,height:820}})
 page.on("pageerror",e=>console.error(e.message))
 await page.route("**/*",r=>r.request().url()==="https://vx.invalid/reader.js"?r.fulfill({path:"artifacts/usb/reader.js",contentType:"text/javascript"}):r.request().url()==="https://vx.invalid/"?r.fulfill({contentType:"text/html",body:'<div id="root"></div>'}):r.abort())
 await page.goto("https://vx.invalid/")
 await page.addScriptTag({url:"https://vx.invalid/reader.js"})
 page.setDefaultTimeout(10000)
 const field=i=>page.getByRole("combobox").nth(i)
 const select=async(i,name)=>{
  await field(i).click()
  await page.getByRole("option",{name}).click()
 }
 await field(3).waitFor()
 assert.ok(await field(3).isDisabled())
 await select(2,/Main slot/)
 assert.ok(await field(3).isDisabled())
 await select(0,/FTDI/)
 await select(1,/1200 bps/)
 await select(3,/DTR/)
 await page.locator("#vx-invert-set").click()
 await page.getByText("Apply serial settings").click()
 await page.waitForFunction(()=>document.title.includes("dtr"))
 assert.deepEqual(JSON.parse(await page.title()),{port:"/dev/ttyUSB3",baud:1200,billing:true,output:"dtr",invert:true,version:0})
 await select(0,/CH340/)
 assert.match(await field(3).innerText(),/Off/)
 console.log("PASS reader UI",width)
 await page.close()
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
