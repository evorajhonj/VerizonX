(() => {
  "use strict";

  const el = id => document.getElementById(id);
  const value = id => el(id).value.trim();
  const number = id => Number(value(id));
  const money = amount => "₱" + Number(amount).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const duration = min => min % 60 ? min + " min" : min === 60 ? "1 hour" : min / 60 + " hours";
  const list = selector => [...document.querySelectorAll(selector)];
  let priorities, daily = [], weeks = [], months = [], rates = [], toastTimer;
  let range = "7", current = "dashboard";
  const monitor = createMonitor({el,node,api,table,renderSales});
  const modules = createModules({el,node,api,post: (...args)=>post(...args),link,run,toast,copyCode});

  function toast(message) {
    const box = el("adminToast");
    box.textContent = message;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.hidden = true, 3600);
  }

  async function api(path, options = {}) {
    const res = await fetch("/api/" + path, options);
    if (res.status === 401) {
      location.replace("/admin");
      throw new Error("Sign in again to continue.");
    }
    const json = await res.json().catch(() => null);
    if (!res.ok || !json) throw new Error(json?.error || json?.message || "Request failed. Please refresh.");
    return json;
  }

  const post = (path, payload) => api(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  async function run(button, task) {
    if (button.disabled) return;
    button.disabled = true;
    try { await task(); }
    catch (error) { toast(error.message); }
    finally { button.disabled = false; }
  }

  function submit(id, task) {
    el(id).onsubmit = event => {
      event.preventDefault();
      run(el(id).querySelector("button[type=submit]"), task);
    };
  }

  function node(tag, text, className) {
    const item = document.createElement(tag);
    if (text != null) item.textContent = text;
    if (className) item.className = className;
    return item;
  }

  function link(text, task) {
    const button = node("button", text, "link");
    button.type = "button";
    button.onclick = () => run(button, task);
    return button;
  }

  function table(id, rows, blank = "No entries yet.") {
    const body = el(id);
    const headers = body.closest("table").tHead.rows[0].cells;
    body.replaceChildren();
    if (!rows.length) {
      const cell = body.insertRow().insertCell();
      cell.className = "empty";
      cell.colSpan = headers.length;
      cell.textContent = blank;
    }
    for (const row of rows) {
      const tr = body.insertRow();
      row.forEach((data, index) => {
        const cell = tr.insertCell();
        cell.dataset.label = headers[index].textContent;
        cell.append(data ?? "");
      });
    }
  }

  function theme(dark) {
    document.documentElement.classList.toggle("dark", dark);
    el("theme").setAttribute("aria-pressed", dark);
    el("theme").querySelector("use").setAttribute("href", dark ? "#i-sun" : "#i-moon");
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  }

  function menu(open) {
    el("sidebar").classList.toggle("open", open);
    el("shade").hidden = !open;
    el("openNav").setAttribute("aria-expanded", open);
    document.querySelector("main").inert = open;
    if (open) el("closeNav").focus();
  }

  const pages = list("nav button");
  function navigate() {
    el("adminToast").hidden = true;
    const prior = current;
    const selected = pages.find(btn => btn.dataset.page === location.hash.slice(1)) || pages[0];
    const id = selected.dataset.page;
    current = id;
    document.body.classList.toggle("overview", id === "dashboard");
    if (prior!==id && (id==="dashboard"||id==="sales")) loadSales().catch(error=>toast(error.message));
    const group = selected.closest("details") || selected;
    for (const folder of list("nav details")) folder.open=folder===group;
    let label=group.previousElementSibling;
    while(label && label.tagName!=="H3")label=label.previousElementSibling;
    el("groupName").textContent=label?.textContent||"Main";
    el("crumbTitle").textContent=selected.textContent;
    el("viewReport").hidden=id==="sales";
    for (const btn of pages) {
      if (btn === selected) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }
    for (const section of list(".page")) section.hidden = section.id !== id;
    el("heading").textContent = selected.textContent;
    document.title = selected.textContent + " · VerizonX";
    el(id === "sales" ? "reportHost" : "graphHost").append(el("chartCard"));
    el("chartCard").hidden = false;
    menu(false);
    modules.show(id);
    monitor.show(id);
    window.scrollTo(0, 0);
  }

  for (const btn of list("[data-page],[data-go]")) {
    btn.onclick = () => {
      menu(false);
      location.hash = btn.dataset.page || btn.dataset.go;
    };
  }
  el("collapse").onclick=()=>document.body.classList.toggle("collapsed");
  el("toggleStatus").onclick = () => {
    const closed = document.body.classList.toggle("hide-status");
    el("toggleStatus").setAttribute("aria-expanded", !closed);
  };

  const search = el("pageSearch"), query = el("query"), results = el("results");
  function matches() {
    const term = query.value.trim().toLowerCase();
    results.replaceChildren();
    for (const page of pages) {
      if (!page.textContent.toLowerCase().includes(term)) continue;
      const result = node("button", page.textContent);
      const icon = page.querySelector("svg");
      if (icon) result.prepend(icon.cloneNode(true));
      result.onclick = () => { search.close(); page.click(); };
      results.append(result);
    }
    if (!results.childElementCount) results.append(node("p","No matching pages."));
  }
  el("searchMenu").onclick = () => {
    query.value = "";
    matches();
    search.showModal();
    results.scrollTop = 0;
    query.focus();
  };
  query.oninput = matches;
  query.onkeydown = e => {
    if (e.key === "Enter") results.querySelector("button")?.click();
    if (e.key === "ArrowDown") { e.preventDefault(); results.querySelector("button")?.focus(); }
  };
  results.onkeydown = e => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      (e.key === "ArrowUp" ? e.target.previousElementSibling || query : e.target.nextElementSibling)?.focus();
    }
  };
  el("closeSearch").onclick = () => search.close();
  search.onclick = e => { if (e.target === search) search.close(); };
  window.addEventListener("keydown", e => {
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.matches("input,select,textarea") && !search.open && el("shade").hidden) {
      e.preventDefault();
      el("searchMenu").click();
    }
  });
  window.addEventListener("hashchange", navigate);
  el("openNav").onclick = () => menu(true);
  el("shade").onclick = el("closeNav").onclick = () => menu(false);
  window.addEventListener("keydown", e => { if (e.key === "Escape") menu(false); });
  window.addEventListener("resize", () => { if (innerWidth > 960) menu(false); });
  try { theme(localStorage.getItem("theme") === "dark"); } catch {}
  el("theme").onclick = () => theme(!document.documentElement.classList.contains("dark"));

  const period = () => range==="weeks" ? weeks : range==="months" ? months : daily.slice(-Number(range));
  const total = row => row.coins + row.vouchers;
  const shortDate = date => new Date(date + "T12:00:00").toLocaleDateString("en-US", {month:"short", day:"numeric"});
  function breakdown(rows) {
    const coins = rows.reduce((sum,r) => sum + r.coins, 0);
    const vouchers = rows.reduce((sum,r) => sum + r.vouchers, 0);
    const share = coins + vouchers > 0 ? coins / (coins + vouchers) * 100 : null;
    el("coinsTotal").textContent = rows.length ? money(coins) : "—";
    el("voucherTotal").textContent = rows.length ? money(vouchers) : "—";
    el("coinShare").textContent = share == null ? "—" : Math.round(share) + "%";
    el("donut").classList.toggle("empty", share == null);
    el("donut").style.setProperty("--share", (share || 0) + "%");
    el("mixRange").textContent = el("rangeLabel").textContent;
  }

  function series(rows, step) {
    let path = "", prev;
    const last = Math.max(1, rows.length - 1);
    rows.forEach((row, i) => {
      const x = 100*i/last, y = 100 - total(row)*25/step;
      path += i ? " C" + (x-60/last) + " " + prev + " " + (x-40/last) + " " + y + " " + x + " " + y : "M0 " + y;
      prev = y;
    });
    return path;
  }

  function chart() {
    const rows = period();
    el("rangeLabel").textContent = ({7:"Last 7 days",30:"Last 30 days",weeks:"Last 8 weeks",months:"Last 12 months"})[range];
    for(const button of list("[data-range]"))button.setAttribute("aria-pressed",button.dataset.range===range);
    breakdown(rows);
    const compare = range === "7" && daily.length >= 14 ? daily.slice(-14,-7) : [];
    el("comparison").hidden = !compare.length;
    const container = el("chart");
    container.replaceChildren();
    el("export").disabled = !rows.length;
    table("dailyRows", rows.slice().reverse().map(row =>
      [row.date, money(row.coins), money(row.vouchers), money(total(row))]), "Daily sales unavailable.");
    if (!rows.length) {
      el("periodTotal").textContent = "—";
      container.textContent = "Daily sales unavailable. Check that the hotspot software is up to date.";
      return;
    }
    el("periodTotal").textContent = money(rows.reduce((sum, row) => sum + total(row), 0));
    const plot = node("div", null, "plot");
    container.append(plot);
    const peak = Math.max(4, ...rows.map(total), ...compare.map(total));
    const unit = Math.pow(10, Math.floor(Math.log10(peak / 4)));
    const step = Math.ceil(peak / 4 / unit) * unit;
    const units = new Intl.NumberFormat("en", {notation:"compact", maximumFractionDigits:1});
    for (let i = 0; i <= 4; i++) {
      const line = node("div", null, "grid-line");
      line.style.top = (100 - 25*i) + "%";
      line.append(node("span", "₱" + units.format(i * step)));
      plot.append(line);
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 100 100");
    svg.setAttribute("preserveAspectRatio","none");
    svg.setAttribute("aria-hidden","true");
    svg.innerHTML = '<defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".11"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs><path fill="url(#fade)"/><path fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/>';
    plot.append(svg);
    const last = rows.length - 1;
    const path = series(rows,step);
    if (compare.length) {
      const prior = document.createElementNS(svg.namespaceURI, "path");
      prior.setAttribute("d",series(compare,step));
      prior.setAttribute("class","prior");
      svg.append(prior);
    }
    rows.forEach((row, i) => {
      const x = 100*i/last, y = 100 - total(row)*25/step;
      const date = range==="months" ? new Date(row.date+"T12:00:00").toLocaleDateString("en-US",{month:"short"}) : shortDate(row.date);
      if (last<=11 || i % 6 === 0 || i === last) {
        const tick = node("span", date, "tick");
        tick.style.left = x + "%";
        plot.append(tick);
      }
      const dot = node("button", null, "point" + (x < 25 ? " start" : x > 75 ? " end" : "") + (last > 6 ? " small" : ""));
      dot.style.left = x + "%";
      dot.style.top = y + "%";
      dot.setAttribute("aria-label", date + " · " + money(total(row)) + (compare.length ? " / " + money(total(compare[i])) + " prior" : ""));
      dot.onclick = () => dot.focus();
      plot.append(dot);
    });
    svg.children[1].setAttribute("d", path + " L100 100 H0 Z");
    svg.children[2].setAttribute("d", path);
  }

  for(const button of list("[data-range]"))button.onclick=()=>{range=button.dataset.range;chart()};
  el("export").onclick = () => {
    const rows = period().map(r => [r.date, r.coins, r.vouchers, total(r).toFixed(2)].join(","));
    const csv = ["Date,Coins (PHP),Vouchers (PHP),Total (PHP)", ...rows].join("\r\n");
    const a = node("a");
    a.href = URL.createObjectURL(new Blob([csv], {type:"text/csv"}));
    a.download = "VerizonX-sales-" + daily.at(-1).date + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  async function loadSales() {
    renderSales(await api("admin/sales?daily=1"));
  }

  function renderSales(data) {
    for (const [id, amount] of [["Today", data.today_php], ["Week",data.week_php], ["Month", data.month_php], ["Year",data.year_php], ["Total", data.total_php]]) {
      const stat = el("kpi" + id);
      stat.textContent = amount==null?"—":money(amount);
      stat.classList.toggle("compact", stat.textContent.length > 10);
    }
    daily = data.daily || [];
    weeks = data.weeks || [];
    months = data.months || [];
    const date = daily.length ? new Date(daily.at(-1).date + "T12:00:00") : new Date();
    el("today").textContent = date.toLocaleDateString("en-US",{dateStyle:"full"});
    chart();
  }

  function editRate(rate) {
    for (const [id, key] of Object.entries({rPulses:"Pulses",rAmount:"Amount",rMinutes:"Time",rDown:"Download",rUp:"Upload",rNote:"Note"})) {
      el(id).value = rate[key] ?? "";
    }
    el("rPulses").focus();
  }

  async function loadRates() {
    rates = (await api("admin/rates")).rates || [];
    const preset = el("preset");
    preset.replaceChildren(new Option("Custom",""));
    rates.forEach((r, i) => {
      preset.add(new Option("₱" + r.Amount + " · " + duration(r.Time), i));
      if (r.Time === number("vMinutes") && r.Amount === number("vAmount")) preset.value = i;
    });
    table("ratesTableBody", rates.map(r => [r.Pulses, "₱" + r.Amount, duration(r.Time),
      r.Download + " / " + r.Upload, r.Note || "—", link("Edit", () => editRate(r))]));
  }

  el("preset").onchange = () => {
    const rate = rates[value("preset")];
    if (rate) {
      el("vMinutes").value = rate.Time;
      el("vAmount").value = rate.Amount;
    } else el("vMinutes").focus();
  };
  el("vMinutes").oninput = el("vAmount").oninput = () => el("preset").value = "";

  async function copyCode(code) {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const temp = node("textarea");
      temp.value = code;
      temp.style.position = "fixed";
      temp.style.top = "0";
      document.body.append(temp);
      temp.select();
      try {
        if (!document.execCommand("copy")) throw new Error("Select and copy the text manually.");
      } finally { temp.remove(); }
    }
    toast("Voucher code copied.");
  }
  el("copyCode").onclick = () => run(el("copyCode"), () => copyCode(el("code").textContent));
  submit("genVoucherForm", async () => {
    const payload = { minutes:number("vMinutes"), amount:number("vAmount") };
    const res = await post("coinslot/voucher-generate", payload);
    el("code").textContent = res.vcode;
    el("voucherOutput").hidden = false;
    if (current === "vouchers") modules.show("vouchers");
    toast("Voucher created.");
  });
  submit("rateForm", async () => {
    await post("admin/rates", {
      pulses:number("rPulses"), amount:number("rAmount"), minutes:number("rMinutes"),
      download:number("rDown"), upload:number("rUp"), note:value("rNote")
    });
    await loadRates();
    toast("Rate saved.");
  });

  async function loadPrio() {
    const rows = await api("admin/port-priority");
    if (!Array.isArray(rows)) throw new Error("Could not read priority rules.");
    priorities = rows;
    table("prioTableBody", rows.map((r, index) => [r.app, r.ports, r.protocol, r.priority, link("Remove", async () => {
      if (confirm("Remove the priority rule for " + r.app + "?")) {
        await savePriorities(rows.filter((_, i) => i !== index));
      }
    })]));
  }

  async function savePriorities(next) {
    if (!priorities || JSON.stringify(await api("admin/port-priority")) !== JSON.stringify(priorities)) {
      await loadPrio();
      throw new Error("Rules refreshed. Review them and try again.");
    }
    await post("admin/port-priority", next);
    await loadPrio();
    toast("Priority rules updated.");
  }

  submit("prioForm", async () => {
    const rule = {app:value("pApp"), ports:value("pPorts"), protocol:value("pProto"), priority:value("pLevel")};
    await savePriorities([...(priorities || []), rule]);
    el("pApp").value = el("pPorts").value = "";
  });
  submit("sqmForm", async () => {
    await post("admin/sqm", { bandwidth_kbps:number("sqmKbps") });
    toast("Bandwidth applied.");
  });

  async function loadDevices() {
    const rows = (await api("admin/mac-control")).mac_rules || [];
    table("macTableBody", rows.map(r => [
      r.MAC, ["Blocked","Speed limit","VIP access"][r.Function],
      r.Function === 1 ? r.Download + " / " + r.Upload : "—", r.Note || "—",
      link("Remove", async () => {
        if (!confirm("Remove the policy for " + r.MAC + "?")) return;
        await api("admin/mac-control?mac=" + encodeURIComponent(r.MAC), {method:"DELETE"});
        await loadDevices();
        toast("Device policy removed.");
      })
    ]));
  }
  el("mFunc").onchange = () => el("mDown").disabled = el("mUp").disabled = number("mFunc") !== 1;
  submit("macForm", async () => {
    const limited = number("mFunc") === 1;
    await post("admin/mac-control", {
      mac:value("mMac"), function:number("mFunc"), note:value("mNote"),
      download:limited ? number("mDown") : 0, upload:limited ? number("mUp") : 0
    });
    await loadDevices();
    el("mMac").value = el("mNote").value = "";
    toast("Device policy saved.");
  });

  function siteList(key, path, field, input, column) {
    const url = "admin/" + path;
    const property = column.toLowerCase();
    async function load() {
      const rows = (await api(url))[field] || [];

      const list = el(key + "List");
      list.replaceChildren();
      if (!rows.length) list.append(node("li","No domains added.", "empty"));
      for (const row of rows) {
        const li = node("li");
        const domain = row[column];
        li.append(node("span", domain), link("Remove", async () => {
          if (!confirm("Remove " + domain + " from this list?")) return;
          await api(url + "?" + property + "=" + encodeURIComponent(domain), {method:"DELETE"});
          await load();
        }));
        list.append(li);
      }
    }
    submit(key + "Form", async () => {
      await post(url, {[property]:value(input)});
      el(input).value = "";
      await load();
      toast("Domain added.");
    });
    return load;
  }
  const loadGarden = siteList("garden","walled-garden","walled_garden","gSite","Website");
  const loadBlocked = siteList("block","blocked-sites","blocked_sites","bSite","SiteName");

  async function refresh(initial=false) {
    const loaders = { sales:loadSales, rates:loadRates, priority:loadPrio, devices:loadDevices, allowed:loadGarden, blocked:loadBlocked };
    if(initial)delete loaders.sales;
    const results = await Promise.allSettled(Object.values(loaders).map(fn => fn()));
    const failed = Object.keys(loaders).filter((_, i) => results[i].status === "rejected");
    el("loadError").hidden = !failed.length;
    el("loadError").textContent = "Couldn’t refresh: " + failed.join(", ") + ". Check the connection and try again.";
    return !failed.length;
  }

  const account = el("accountForm");
  if (account) submit("accountForm", async () => {
    const res = await fetch(account.action, {method:"POST",body:new URLSearchParams(new FormData(account)),redirect:"manual"});
    if (res.type === "opaqueredirect" || res.status === 303) return location.replace("/admin");
    if (res.status === 429) throw new Error("Try again in " + (res.headers.get("Retry-After") || "1") + " seconds.");
    if (res.status === 401) throw new Error("Check your current password or sign in again.");
    throw new Error(await res.text() || "Could not save the account.");
  });

  submit("restoreForm", async () => {
    if (!confirm("Replace all current tables with the selected backup? This cannot be undone.")) return;
    await api("admin/restore", {method:"POST", body:new FormData(el("restoreForm"))});
    location.reload();
  });

  for (const [id, command, label] of [["btnReboot","reboot","Restart"],["btnShutdown","shutdown","Shut down"]]) {
    el(id).onclick = () => run(el(id), async () => {
      if (!confirm(label + " this hotspot now? All clients will disconnect.")) return;
      await api("system-" + command,{method:"POST"});
      toast(command==="reboot" ? "Restart requested." : "Shutdown requested.");
    });
  }
  el("btnRefreshAll").onclick = () => run(el("btnRefreshAll"), async () => {
    modules.show(current);
    monitor.show(current);
    if (await refresh()) toast("Dashboard refreshed.");
  });
  renderSales(JSON.parse(el("initialSales").textContent));
  navigate();
  run(el("btnRefreshAll"),()=>refresh(true));
})();
