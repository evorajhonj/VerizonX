// Build the isolated React reader fixture on the development machine.
const path=require("node:path")
const base=path.resolve("ui/admin")
require(path.join(base,"node_modules/esbuild")).buildSync({
  stdin:{contents:`import {createRoot} from "react-dom/client"
    import {SerialPort} from "./src/Automation"
    const adapters=Object.fromEntries(["CP210x","CH340/CH341","PL2303","FTDI"].map((name,n)=>["/dev/ttyUSB"+n,name]))
    createRoot(document.getElementById("root")).render(<SerialPort ports={Object.keys(adapters)}
      adapters={adapters} managed saved={{port:"auto",baud:300,version:0}}
      send={async policy=>{document.title=JSON.stringify(policy)}}/>)`,
    resolveDir:base,loader:"tsx"},
  alias:{"@":path.join(base,"src")},define:{"process.env.NODE_ENV":'"production"'},
  jsx:"automatic",minify:true,bundle:true,outfile:"artifacts/usb/reader.js"
})
