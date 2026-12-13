function createModules({el,node,link,api,post,run,toast,copyCode}) {
  const collections={
    users:"Current sessions",vouchers:"Voucher inventory",coins:"Coin transactions",logs:"System log",
  };
  const labels={transdate:"Date",transtime:"Time",mac:"MAC",ip:"IP",remaining:"Time left",time:"Minutes",vcode:"Voucher",coinamt:"Amount",addonline:"Source",msg:"Message"};
  Object.assign(labels,{transdate:"Date",transtime:"Time",msg:"Event"});
  const fieldName=key=>labels[key]||key.replaceAll("_"," ").replace(/^./,s=>s.toUpperCase());
  let template={title:"VerizonX",footer:"Enter this code in the WiFi portal."};
  try {template=JSON.parse(localStorage.getItem("voucherTemplate"))||template;} catch {}
  function printCode(code,minutes){
    const ticket=node("div",null,"paper");
    ticket.append(node("h2",template.title),node("strong",code),node("div",minutes+" minutes"),node("p",template.footer));
    document.body.append(ticket);
    window.print();
    ticket.remove();
  }
  function card(parent,title,description){
    const panel=node("article");
    parent.append(panel);
    if(title)panel.append(node("h2",title));
    if(description)panel.append(node("p",description));
    return panel;
  }
  function input(form,k,title,value,type="text",attr={}){
    const label=node("label",title), control=node("input");
    control.name=k;
    control.type=type;
    if(type==="checkbox"){control.checked=!!value;label.className="check";label.prepend(control);}
    else {control.value=value??"";label.append(control);}
    Object.assign(control,attr);
    form.append(label);
    return control;
  }
  function save(form,title,fn){
    const btn=node("button",title,"btn primary");btn.type="submit";form.append(btn);
    form.onsubmit=e=>{
      e.preventDefault();
      run(btn,()=>fn(Object.fromEntries(new FormData(form))));
    };
  }
  function display(key,value,section) {
    if(value==null||value==="")return "—";
    if(key==="remaining")return Math.floor(value/3600)+"h "+Math.floor(value/60%60)+"m "+value%60+"s";
    if(key==="status"&&section==="users")return value===1?"Paused":"Online";
    if(key==="status"&&section==="vouchers")return value===1?"Redeemed":"Unused";
    return String(value);
  }
  async function records(host,key,description){
    const panel=card(host);
    const url="admin/records?module="+key;
    let offset=0;
    async function load(){
      const data=await api(url+"&offset="+offset);
      if(!panel.isConnected)return;
      panel.replaceChildren();
      const heading=node("div",null,"section-title");
      heading.append(node("h2",collections[key]));
      const actions=node("div",null,"power");
      actions.append(link("Refresh",load));
      heading.append(actions);
      panel.append(heading);
      if(description) panel.append(node("p",description));
      const wrap=node("div",null,"table-wrap"),t=node("table");
      const tr=t.createTHead().insertRow();
      const interactive=["users","vouchers"].includes(key);
      for (const col of data.columns) tr.append(node("th",fieldName(col)));
      if(interactive)tr.append(node("th","Actions"));
      const body=t.createTBody();
      for(const row of data.rows) {
        const item=body.insertRow();
        for(const col of data.columns){
          const td=item.insertCell();
          td.dataset.label=fieldName(col);
          td.textContent=display(col,row[col],key);
        }
        if (!interactive)continue;
        const td=item.insertCell();
        td.dataset.label="Actions";
        if(key==="users"){
          const action=row.status===1?"resume":"pause";
          td.append(link(fieldName(action),async()=>{
            if(!confirm(fieldName(action)+" session for "+row.mac+"?"))return;
            await post("admin/session",{id:row.id,mac:row.mac,action});await load();
          }));
        }else if(key==="vouchers"){
          if(row.status===0)td.append(link("Copy",()=>copyCode(row.vcode)),link("Print",()=>printCode(row.vcode,row.minutes)));
          else td.textContent="—";
        }
      }
      wrap.append(t);
      panel.append(wrap);
      if(!data.rows.length)panel.append(node("p","No records found."));
      if(data.more||offset){
        const pager=node("div",null,"power");
        if(offset)pager.append(link("Previous",()=>{offset-=50;return load();}));
        pager.append(node("small","Page "+(offset/50+1)));
        if(data.more)pager.append(link("Next",()=>{offset+=50;return load();}));
        panel.append(pager);
      }
    }
    await load();
  }

  const sections={
    slot:["Main coin slot","Changes apply to new coin sessions."],
    portal:["Client portal","Show or hide customer controls."],
    design:["Portal design","Update the customer-facing title, announcement and colors."]
  };
  async function preferences(host,id) {
    const data=await api("admin/preferences");
    if (!host.isConnected)return;
    const panel=card(host,...sections[id]);
    const form=node("form",null,"fields");panel.append(form);
    const flag=(k,label)=>input(form,k,label,data[k],"checkbox");
    const num=(k,label,min,max,def)=>input(form,k,label,data[k]||def,"number",{min,max,required:true});
    const text=(k,label,max=30)=>input(form,k,label,data[k]||"*","text",{maxLength:max,required:true});
    if(id==="slot"){
      form.classList.add("slotFields");
      const switches=node("div",null,"slotSwitches");
      form.append(switches);
      input(switches,"main","Main vendo enabled",data.main,"checkbox");
      input(switches,"insert","Accept coins",data.insert,"checkbox");
      num("first","First coin (seconds)",5,300,15);
      num("window","After each coin (seconds)",5,300,60);
      num("poll","Waiting room check (seconds)",2,30,5);
      num("attempts","Empty turns before cooldown",1,100,3);
      num("cooldown","Cooldown (minutes)",1,60,1);
      panel.append(node("p","An empty turn is a cancellation or timeout without payment. A payment clears the count. Waiting never counts."));
    }
    if(id==="portal"){
      flag("showRates","Show WiFi rates");flag("enterVoucher","Allow voucher entry");flag("allowPause","Allow customers to pause time");
    }
    if(id==="design"){
      text("title","Portal title",25);
      input(form,"announcement","Announcement",data.announcement,"text",{maxLength:255});
      const color=node("label","Color"), select=node("select");select.name="accent";
      for(const v of ["violet","teal","blue"])select.add(new Option(fieldName(v),v,false,data.accent===v));
      color.append(select);form.append(color);
      const preview=node("a","View client portal ↗","link");preview.href="/";preview.target="_blank";preview.rel="noopener";
      panel.append(preview);
    }
    save(form,"Save settings",async payload=>{
      for(const x of form.querySelectorAll("input")){
        if(x.type==="number")payload[x.name]=Number(x.value);
        if(x.type==="checkbox")payload[x.name]=x.checked;
      }
      await post("admin/preferences",{section:id,...payload});
      toast("Settings saved.");
    });
  }

  function speedTest(host){
    const panel=card(host,"Local speed test","Measures browser-to-hotspot transfer speed, not your internet plan. Uses up to 5 MB.");
    const result=node("strong","Ready");
    const start=link("Run test",async()=>{
      result.textContent="Measuring…";
      let elapsed=0;
      try {
        for(let i=0;i<5;i++){
          const t=performance.now();
          const res=await fetch("/api/admin/speed-probe",{cache:"no-store"});
          if(!res.ok||(await res.arrayBuffer()).byteLength!==1048576) throw new Error();
          elapsed+=performance.now()-t;
        }
        result.textContent=(5*1048576*8/elapsed/1000).toFixed(2)+" Mbps";
      }catch {result.textContent="Transfer failed. Please retry.";}
    });
    start.className="btn primary";
    panel.append(start,"  ",result);
  }
  function printer(host){
    const panel=card(host,"Print voucher template","Saved on this browser. Print unused codes from Voucher Generator.");
    const form=node("form",null,"fields");panel.append(form);
    input(form,"title","Heading",template.title,"text",{maxLength:60,required:true});
    input(form,"footer","Instructions",template.footer,"text",{maxLength:160});
    save(form,"Save template",data=>{
      localStorage.setItem("voucherTemplate",JSON.stringify(data));template=data;toast("Template saved.");
    });
    panel.append(link("Print sample",()=>printCode("SAMPLE",60)));
  }

  async function show(id) {
    const page=el("modulePage");
    page.replaceChildren();
    const host=node("div",null,"column");
    const native=el(id)?.classList.contains("page");
    page.hidden=!!native;
    document.querySelectorAll(".extras").forEach(x=>x.remove());
    if(native){host.classList.add("extras");el(id).append(host);}
    else page.append(host);
    try {
      if(sections[id])await preferences(host,id);
      if(id==="print")printer(host);
      if(id==="speedtest")speedTest(host);
      const key=id==="sales"?"coins":id;
      if(collections[key])await records(host,key);
      if(!host.children.length)host.remove();
    } catch(error) {if(host.isConnected)card(host,"Could not load this view",error.message);}
  }
  return {show};
}
