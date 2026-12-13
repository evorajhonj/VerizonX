(() => {
  "use strict";

  const el = (id) => document.getElementById(id);
  const state = { currency: document.documentElement.dataset.currency || "₱", insertEnabled: !el("btnInsertCoin").hidden, paused: false, endTime: 0 };
  const vouchersEnabled = !el("voucherCard").hidden;
  const offline = "Can’t reach the hotspot. Check your WiFi connection.";
  let toastTimer, revision = 0;
  const insert = el("btnInsertCoin"), toggle = el("btnPauseResume");
  function updateControls() {
    const unavailable = !state.ready || state.blocked;
    toggle.disabled = unavailable || toggle.hasAttribute("aria-busy") || !(state.paused || state.endTime);
    insert.disabled = unavailable || insert.hasAttribute("aria-busy") || !state.readerReady || state.cooling;
    toggle.title = !state.paused && !state.endTime ? "Add time before pausing" : "";
  }

  function showToast(message) {
    el("toast").textContent = message;
    el("toast").hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el("toast").hidden = true, 4000);
  }

  async function request(path, method = "GET", body) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    let response, json;
    try {
      response = await fetch("/api/" + path, { method, body, signal: controller.signal });
      json = await response.json();
    } catch {
      throw new Error(offline);
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok || json.status === "error") {
      throw Object.assign(new Error(json.error || json.message || "Please try again."), {status:response.status});
    }
    return json;
  }

  function action(button, fn) {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute("aria-busy","true");
    fn().catch(err => showToast(err.message)).finally(() => {
      button.removeAttribute("aria-busy");
      button.disabled = false;
      updateControls();
    });
  }

  function formatMinutes(minutes) {
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes % 1440 / 60);
    const mins = minutes % 60;
    if (days && !hours && !mins) return days === 1 ? "1 day" : days + " days";
    if (!days && hours && !mins) return hours === 1 ? "1 hour" : hours + " hours";
    if (!days && !hours) return mins === 1 ? "1 minute" : mins + " minutes";
    return [days && days + "d", hours && hours + "h", mins && mins + "m"].filter(Boolean).join(" ");
  }

  function displayTime(total) {
    const days = Math.floor(total / 86400);
    el("days").hidden = !days;
    el("days").textContent = days + (days === 1 ? " day" : " days");
    const pad = n => String(Math.floor(n)).padStart(2, "0");
    el("hours").textContent = pad(total / 3600 % 24);
    el("minutes").textContent = pad(total / 60 % 60);
    el("seconds").textContent = pad(total % 60);
  }

  function renderUser(user) {
    el("clientIp").textContent = user.ip || "—";
    el("clientMac").textContent = user.mac || "—";
    const remaining = Math.max(0, Number(user.remainingTime ?? user.remaining) || 0);
    const vip = user.is_allowed_mac;
    state.ready = true;
    state.blocked = !!user.blocked;
    state.readerReady = user.readerReady !== false;
    state.insertEnabled = user.insertEnabled ?? state.insertEnabled;
    const allowPause = user.allowPause !== false;
    state.paused = Boolean(user.paused || user.pauseStatus === 1) && remaining > 0 && !vip;
    const connected = vip || user.connected || user.status === 1;
    el("connectionError").hidden = true;
    const badge = el("statusBadge");
    badge.dataset.state = state.paused ? "paused" : connected ? "online" : "offline";
    badge.textContent = state.blocked ? "Blocked" : vip ? "VIP online" : state.paused ? "Paused" : connected ? "Connected" : "Disconnected";
    el("unlimited").hidden = !vip;
    document.querySelector(".time-caption").hidden=!!vip;
    el("timeDisplay").hidden = !!vip;
    displayTime(vip ? 0 : remaining);
    state.endTime = connected && !vip && !state.paused && remaining ? Date.now() + remaining * 1000 : 0;
    toggle.hidden = vip || state.blocked || !(allowPause || state.paused);
    if (toggle.dataset.paused !== String(state.paused)) {
      toggle.dataset.paused = String(state.paused);
      toggle.classList.toggle("accent",state.paused);
      toggle.classList.toggle("secondary",!state.paused);
      insert.classList.toggle("accent",!state.paused);
      insert.classList.toggle("secondary",state.paused);
      toggle.querySelector("span").textContent = state.paused ? "Resume time" : "Pause time";
      toggle.querySelector("use").setAttribute("href",state.paused ? "#play" : "#pause");
    }
    insert.hidden = !!vip || state.blocked || !state.insertEnabled;
    const cooling = state.cooling = user.slotRetrySeconds > 0;
    if (user.slotPollSeconds) state.poll = user.slotPollSeconds;
    state.slotBusy = user.slotBusySeconds > 0 || cooling;
    const label = !state.readerReady ? "Slot offline" : cooling ? "Try again in " + user.slotRetrySeconds + "s" : state.slotBusy ? "Wait for slot · " + user.slotBusySeconds + "s" : "Insert Coin";
    if (insert.querySelector("span").textContent !== label) insert.querySelector("span").textContent = label;
    insert.querySelector("svg").style.display = state.readerReady && !state.slotBusy ? "" : "none";
    toggle.parentElement.hidden = toggle.hidden && insert.hidden;
    el("voucherCard").hidden = !!vip || state.blocked || !vouchersEnabled;
    updateControls();
  }

  async function refreshAuth() {
    const version = ++revision;
    try {
      const json = await request("portal-user/auth");
      if (version === revision) renderUser(json.data);
    } catch {
      if (version !== revision) return;
      state.ready = false;
      updateControls();
      el("connectionError").hidden = false;
      el("statusBadge").textContent = "Unavailable";
      el("statusBadge").dataset.state = "offline";
    }
  }

  async function loadSavedVouchers() {
    if (!vouchersEnabled) return;
    const box = el("savedVouchersList");
    el("savedVouchersWrap").hidden = true;
    const json = await request("portal-user/voucherlist").catch(() => null);
    const list = json?.vouchers || json?.data;
    if (!list?.length) return;
    box.replaceChildren();
    for (const v of list) {
      const button = document.createElement("button");
      button.textContent = v.vcode + " · " + formatMinutes(v.minutes);
      button.onclick = () => redeemCode(v.vcode);
      box.append(button);
    }
    el("savedVouchersWrap").hidden = false;
  }

  function redeemCode(raw) {
    const code = raw.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{1,15}$/.test(code)) {
      el("voucherInput").focus();
      return showToast("Enter a valid voucher code.");
    }
    action(el("voucherForm").querySelector("button"), async () => {
      const json = await request("portal-user/voucher/redeem", "POST", new URLSearchParams({ code }));
      el("voucherInput").value = "";
      showToast("Voucher redeemed! Added " + formatMinutes(json.data.minutes) + ".");
      await Promise.all([refreshAuth(), loadSavedVouchers()]);
    });
  }

  function subscribe(path, events, receive, poll, interval) {
    let stream, timer, stopped = false;
    async function fallback() {
      if (stopped) return;
      stream?.close();
      await poll();
      if (!stopped) timer = setTimeout(fallback, interval);
    }
    if (window.EventSource) {
      stream = new EventSource("/api/sse/" + path);
      for (const event of events) {
        stream.addEventListener(event, ev => {
          if (!stopped) receive(JSON.parse(ev.data));
        });
      }
      stream.onerror = fallback;
    } else {
      fallback();
    }
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.close();
    };
  }

  const modal = el("coinModal");
  let stopSlotUpdates, lastMinutes, closing;
  let audio;
  function coinTone() {
    if (!audio) return;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.setValueAtTime(988, audio.currentTime);
    osc.frequency.setValueAtTime(1319, audio.currentTime + .07);
    gain.gain.setValueAtTime(.12, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .24);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + .25);
  }

  function openDialog(dialog) {
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function closeDialog(dialog) {
    if (dialog.close) dialog.close();
    else dialog.removeAttribute("open");
  }

  function dismissSlot() {
    stopSlotUpdates?.();
    closeDialog(modal);
    refreshAuth();
  }

  function updateSlot(slot) {
    if (!modal.hasAttribute("open") || closing) return;
    if (!slot.timer_active) {
      dismissSlot();
      showToast(lastMinutes ? "Coin session ended. Your time was added." : "Coin session ended.");
      return;
    }
    const minutes = slot.equiv_minutes || 0;
    el("slotTimerBadge").textContent = slot.seconds_remaining + "s";
    el("slotProgressBar").max = slot.connection_seconds || 30;
    el("slotProgressBar").value = slot.seconds_remaining;
    el("coinAmountDisplay").textContent = state.currency + slot.total_peso;
    el("coinMinutesDisplay").textContent = formatMinutes(minutes);
    el("coinModalHint").textContent = slot.reader_offline
      ? "Reader offline. Stop inserting coins."
      : minutes
      ? "Time credited."
      : "Ready";
    el("btnDoneCoin").disabled = !minutes;
    el("btnCancelCoin").hidden = !!minutes;
    if (minutes > lastMinutes) coinTone();
    lastMinutes = minutes;
  }

  async function pollSlot() {
    try {
      const json = await request("coinslot/count");
      updateSlot(json.data);
    } catch {
      if (modal.hasAttribute("open")) {
        el("slotTimerBadge").textContent = "—";
        el("coinModalHint").textContent = "Reconnecting…";
      }
    }
  }

  const waiting = el("waiting");
  let waitTimer, checking = false, waitDeadline;
  function endWait() {
    clearInterval(waitTimer);
    if (waiting.hasAttribute("open")) closeDialog(waiting);
  }
  el("cancelWait").onclick = el("leaveWait").onclick = endWait;
  waiting.oncancel = event => {event.preventDefault(); if (!checking) endWait();};
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && !checking) endWait();
  });
  function waitForSlot() {
    if (document.hidden || state.cooling || !state.readerReady || insert.hidden) return;
    if (!waiting.hasAttribute("open")) {
      waitDeadline = Date.now() + 120000;
      openDialog(waiting);
    }
    const seconds = state.poll || 5;
    const next = Date.now() + seconds * 1000;
    const bar = el("waitProgress");
    bar.max = seconds;
    el("waitStatus").hidden = true;
    function tick() {
      if (document.hidden || !state.ready || state.cooling || insert.hidden || !state.readerReady || Date.now() >= waitDeadline) {
        endWait();
        if (!document.hidden) showToast("Stopped waiting. Check the slot and try again.");
        return;
      }
      const left = Math.max(0, (next - Date.now()) / 1000);
      bar.value = left;
      el("waitCount").textContent = Math.ceil(left) + "s";
      if (left > 0) return;
      clearInterval(waitTimer);
      checking = el("cancelWait").disabled = el("leaveWait").disabled = true;
      el("waitStatus").hidden = false;
      el("waitStatus").textContent = "Checking…";
      startInsertCoin().catch(error => {
        endWait();
        showToast(error.message);
      }).finally(() => {
        checking = el("cancelWait").disabled = el("leaveWait").disabled = false;
      });
    }
    waitTimer = setInterval(tick, 200);
    tick();
  }

  async function startInsertCoin() {
    try {
      if (!audio && window.AudioContext) audio = new AudioContext();
      audio?.resume().catch(() => {});
    } catch {  }
    let json;
    try {
      json = await request("coinslot/start", "POST");
    } catch (error) {
      await refreshAuth();
      if (error.status === 409 && !document.hidden && state.ready && !state.cooling && state.readerReady && !insert.hidden) {
        waitForSlot();
        return;
      }
      throw error;
    }
    const backgrounded = checking && document.hidden;
    endWait();
    if (backgrounded) {
      await request("coinslot/stop", "POST");
      await refreshAuth();
      return;
    }
    lastMinutes = 0;
    closing = false;
    el("slotError").hidden = true;
    openDialog(modal);
    updateSlot(json.data);
    if (modal.hasAttribute("open")) {
      stopSlotUpdates = subscribe("coinslot", ["init", "timer", "coin", "clear", "timer_expired", "busy"],
        updateSlot, pollSlot, 1000);
    }
  }

  async function finishSlot() {
    if (closing) return;
    closing = true;
    el("btnDoneCoin").disabled = el("btnCancelCoin").disabled = true;
    try {
      await request(lastMinutes ? "coinslot/session-generate?type=time" : "coinslot/stop", "POST");
      dismissSlot();
      if (lastMinutes) showToast("Added " + formatMinutes(lastMinutes) + ".");
    } catch (error) {
      el("slotError").textContent = error.message;
      el("slotError").hidden = false;
    } finally {
      closing = false;
      el("btnCancelCoin").disabled = false;
      el("btnDoneCoin").disabled = !lastMinutes;
    }
  }

  function setTheme(dark) {
    document.documentElement.classList.toggle("dark", dark);
    el("btnTheme").setAttribute("aria-pressed", dark);
    el("btnTheme").querySelector("use").setAttribute("href", dark ? "#sun" : "#moon");
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch {}
  }

  try { setTheme(localStorage.getItem("theme") === "dark"); } catch {}
  el("btnTheme").onclick = () => setTheme(!document.documentElement.classList.contains("dark"));
  el("dismiss").onclick = () => el("announcementBox").hidden = true;
  el("retry").onclick = () => location.reload();
  insert.onclick = () => {
    if (state.slotBusy && !insert.disabled) waitForSlot();
    else action(insert, startInsertCoin);
  };
  el("btnDoneCoin").onclick = el("btnCancelCoin").onclick = finishSlot;
  modal.oncancel = event => { event.preventDefault(); finishSlot(); };
  toggle.onclick = () => action(toggle, async () => {
    const path = state.paused ? "resume" : "pause";
    ++revision;
    try {
      const json = await request("portal-user/" + path, "POST");
      ++revision;
      renderUser(json.data);
      showToast(state.paused ? "Time paused." : "Session resumed.");
    } catch (error) {
      await refreshAuth();
      throw error;
    }
  });
  el("voucherForm").onsubmit = event => {
    event.preventDefault();
    redeemCode(el("voucherInput").value);
  };

  setInterval(() => {
    if (!state.endTime) return;
    const left = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
    displayTime(left);
    if (!left) {
      state.endTime = 0;
      updateControls();
      refreshAuth();
    }
  }, 1000);
  if (vouchersEnabled) loadSavedVouchers();
  refreshAuth().then(() => {
    subscribe("portal", ["status"], json => {
      if (toggle.hasAttribute("aria-busy")) return;
      ++revision;
      renderUser(json.data);
    }, refreshAuth, 5000);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshAuth();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) refreshAuth(); });
})();
