function createMonitor({el, node, api, table, renderSales}) {
  let current, previous, selected, latest, stream, timer, controller, watchdog;
  const history = new Map();
  const views = ["dashboard","graph","status","interfaces","wan","vlan","sales"];
  const bytes = n => {
    if (n == null) return "—";
    const index = Math.min(4,Math.floor(Math.log2(Math.max(1,n))/10));
    return Number((n/1024**index).toFixed(1)) + " " + ["B","KB","MB","GB","TB"][index];
  };
  const seconds = s => {
    if (s == null) return "Unavailable";
    return [Math.floor(s/86400)+"d",Math.floor(s/3600)%24+"h",Math.floor(s/60)%60+"m",Math.floor(s)%60+"s"].join(" ");
  };
  const speed = n => n == null ? "—" : n.toFixed(2) + " Mbps";
  function meter(box,name,percent) {
    const label = node("div",name,"meter-row");
    label.append(node("b",percent == null ? "—" : percent.toFixed(0)+"%"));
    box.append(label);
    if (percent == null) return;
    const bar = node("div",null,"meter");
    const fill = node("div");
    fill.style.width = Math.min(100,Math.max(0,percent))+"%";
    if (percent>85) fill.className="high";
    bar.append(fill);
    box.append(bar);
  }
  function status(id,msg,good) {
    el(id).textContent=msg;
    el(id).className=good==null ? "" : good ? "good" : "bad";
  }
  function resources(data) {
    status("server","Online",true);
    status("socket",data.slot,data.slot==="Online");
    status("uptime",seconds(data.uptime),data.uptime!=null || null);
    status("temperature",data.temperature==null?"Unavailable":data.temperature.toFixed(1)+" °C",data.temperature==null?null:data.temperature<85);
    status("arch",data.architecture);
    status("cores",data.cores);
    const cpu=el("cpuLoad");
    cpu.replaceChildren();
    for (const entry of data.cpu) {
      const prev=previous?.cpu.find(item=>entry.name===item.name);
      const dt=entry.total-prev?.total;
      const idle=entry.idle-prev?.idle;
      const usage=dt>0&&idle>=0&&idle<=dt ? (1-idle/dt)*100 : null;
      const group=node("div");
      cpu.append(group);
      meter(group,entry.name==="cpu" ? "CPU · "+data.cores+" cores" : "Core "+entry.name.slice(3),usage);
    }
    if (!data.cpu.length) cpu.textContent="CPU · No reading";
    const memory=el("memory");
    memory.replaceChildren();
    for(const [label,item] of [["RAM",data.ram],["Disk",data.disk]]) {
      meter(memory,label+(item?" · "+bytes(item.used)+" / "+bytes(item.total):""),item?.total?item.used/item.total*100:null);
    }
    el("clientCount").textContent=data.online;
    el("pauseCount").textContent=data.paused;
  }
  function sample(data) {
    const dt=data.timestamp-previous?.timestamp;
    if (!(dt>0 && dt<12000)) history.clear();
    for(const name of history.keys())if(!data.interfaces.some(p=>p.name===name))history.delete(name);
    for (const port of data.interfaces) {
      const prev=previous?.interfaces.find(p=>p.name===port.name && p.mac===port.mac);
      if (!history.has(port.name)) history.set(port.name,[]);
      const rows=history.get(port.name);
      const rate = key => prev?.[key]!=null && port[key]!=null && port[key]>=prev[key] ? (port[key]-prev[key])*0.008/dt : null;
      if (dt>0 && dt<12000) {
        const rx=rate("rx"), tx=rate("tx");
        const down = port.role==="LAN" ? tx : rx;
        const up = port.role==="LAN" ? rx : tx;
        if (down==null || up==null) rows.length=0;
        else rows.push({down,up,time:data.timestamp});
      }
      while (rows.length && data.timestamp-rows[0].time>60000) rows.shift();
    }
  }
  function bandwidth(data) {
    const port=data.interfaces.find(p=>p.name===selected)||data.interfaces.find(p=>p.role==="WAN")||data.interfaces[0];
    selected=port?.name;
    const ports=el("ports");
    const keys=data.interfaces.map(p=>p.name+":"+p.role).join(",");
    if (ports.dataset.keys!==keys) {
      ports.dataset.keys=keys;
      ports.replaceChildren();
      for(const p of data.interfaces) {
        const btn=node("button",p.name+(p.role?" · "+p.role:""));
        btn.onclick=()=>{selected=p.name; bandwidth(latest)};
        btn.dataset.port=p.name;
        ports.append(btn);
      }
    }
    for(const btn of ports.children)btn.setAttribute("aria-pressed",btn.dataset.port===selected);
    const rows=history.get(selected)||[];
    const last=rows.at(-1);
    el("rx").textContent=speed(last?.down);
    el("tx").textContent=speed(last?.up);
    el("rxTotal").textContent="↓ "+bytes(port?.role==="LAN"?port?.tx:port?.rx);
    el("txTotal").textContent="↑ "+bytes(port?.role==="LAN"?port?.rx:port?.tx);
    el("live").textContent=port?(port.up?"Last 60 seconds":"Link down"):"";
    const box=el("bandwidth");
    box.replaceChildren();
    if (!last) {
      box.append(node("span",!port?"No network interfaces":port.rx==null?"Counters unavailable":"Sampling traffic…","waiting"));
      return;
    }
    const peak=Math.max(1,...rows.flatMap(r=>[r.down,r.up]));
    const max=Math.ceil(peak*1.12);
    const plot=node("div",null,"plot");box.append(plot);
    for(let j=0;j<=4;j++){
      const grid=node("div",null,"grid-line");
      grid.style.top=j*25+"%";
      grid.append(node("span",Number((max*(4-j)/4).toFixed(2))));
      plot.append(grid);
      const time=node("span",j===4?"Now":"−"+(4-j)*15+"s","tick");
      time.style.left=j*25+"%";
      plot.append(time);
    }
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 100 100");
    svg.setAttribute("preserveAspectRatio","none");
    for(const key of ["down","up"]){
      const line=document.createElementNS(svg.namespaceURI,"polyline");
      line.setAttribute("class",key);
      line.setAttribute("points",rows.map(r=>(100-(data.timestamp-r.time)/600)+","+(100-100*r[key]/max)).join(" "));
      svg.append(line);
    }
    plot.append(svg);
  }

  function interfaces(data) {
    let ports=data.interfaces;
    if(current==="wan")ports=ports.filter(p=>p.role==="WAN");
    if(current==="vlan")ports=ports.filter(p=>p.vlan);
    table("netRows",ports.map(p=>[p.name,p.role||"—",p.vlan||"—",p.up?"Up":"Down",p.addresses.join(", ")||"—",p.mac,p.mtu,bytes(p.rx),bytes(p.tx)]),"No matching interfaces detected.");
  }
  function feed(text,state) {
    el("feed").hidden=!text;
    el("feed").textContent=text;
    el("feed").dataset.state=state;
  }
  function receive(data) {
    latest=data;
    resources(data);
    sample(data);
    bandwidth(data);
    if(el("netRows"))interfaces(data);
    previous=data;
    feed("Live","live");
  }
  function stop() {
    clearTimeout(timer);
    clearTimeout(watchdog);
    controller?.abort();
    controller=null;
    stream?.close();
    stream=null;
  }
  const needsSales=()=>current==="dashboard"||current==="sales";
  let lastReport=0;
  async function poll(){
    const req=controller=new AbortController();
    watchdog=setTimeout(()=>req.abort(),6500);
    try {
      const data=await api("admin/monitor",{signal:req.signal});
      if(req!==controller)return;
      receive(data);
      if(needsSales()&&Date.now()-lastReport>30000){
        renderSales(await api("admin/sales?daily=1",{signal:req.signal}));
        lastReport=Date.now();
      }
    } catch {
      if(req!==controller)return;
      feed("Offline","offline");
      status("server","Unreachable",false);
      status("socket","Unknown");
      el("live").textContent="Updates paused";
      el("rx").textContent=el("tx").textContent="—";
      previous=null;
    } finally {
      if(req===controller){clearTimeout(watchdog);timer=setTimeout(poll,2000);}
    }
  }
  function refresh(){
    stop();
    feed("");
    if(!views.includes(current)||document.hidden)return;
    feed("Connecting","waiting");
    if(!window.EventSource){poll();return;}
    const source=stream=new EventSource("/api/admin/live"+(needsSales()?"?sales=1":""));
    function fallback(){
      if(stream!==source)return;
      stop();
      poll();
    }
    function arm(){
      clearTimeout(watchdog);
      watchdog=setTimeout(fallback,7500);
    }
    source.addEventListener("monitor",e=>{
      if(stream!==source)return;
      try {receive(JSON.parse(e.data));arm();}catch{fallback();}
    });
    source.addEventListener("sales",e=>{
      if(stream===source)renderSales(JSON.parse(e.data));
    });
    source.onerror=fallback;
    arm();
  }
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("pagehide",stop);
  window.addEventListener("pageshow",e=>{if(e.persisted)refresh();});
  function show(id) {
    current=id;
    el(id==="graph"?"graph":"trafficHost").append(el("traffic"));
    const health=el(id==="status"?"status":"healthHost");
    health.append(el("health"),el("resources"),el("sessions"));
    if (["interfaces","wan","vlan"].includes(id)) {
      const article=node("article");
      article.append(node("h2","Network interfaces"),node("p","Live counters since each interface came up."));
      const wrap=node("div",null,"table-wrap");
      wrap.innerHTML='<table><thead><tr><th>Interface</th><th>Role</th><th>VLAN</th><th>Link</th><th>Addresses</th><th>MAC</th><th>MTU</th><th>Received</th><th>Sent</th></tr></thead><tbody id="netRows"></tbody></table>';
      article.append(wrap);
      el("modulePage").append(article);
      if(latest) interfaces(latest);
    }
    refresh();
  }
  return {show,refresh};
}
