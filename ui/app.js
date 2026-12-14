"use strict";
// Launcher UI. No business logic here: we display the state pushed by the launcher
// (SSE stream) and send it commands. The token comes from the window URL.

const TOKEN = new URLSearchParams(location.search).get("t") || "";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const hhmm = (t) => new Date(t).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

const ui = {
  st: null,                 // /api/state
  status: {}, detail: {}, progress: {},
  account: null, busy: null, game: "stopped", gameDetail: "",
  server: null, lastError: null, installDir: "", panel: "",
  afterLogin: null,
};

// ------------------------------------------------------------------ API

async function api(path, body) {
  const r = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-launcher-token": TOKEN, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try { data = await r.json(); } catch {}
  if (!r.ok || data.ok === false) {
    const e = new Error(data.error || `error ${r.status}`);
    e.data = data;
    throw e;
  }
  return data;
}

function toast(msg, err = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast on" + (err ? " err" : "");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = "toast"), 3500);
}

function ask({ title, text = "", input = null, ok = "OK", cancel = "Cancel" }) {
  return new Promise((resolve) => {
    $("mTitle").textContent = title;
    $("mText").textContent = text;
    const inp = $("mInput");
    inp.hidden = input === null;
    if (input !== null) { inp.value = input; setTimeout(() => inp.focus(), 30); }
    $("mOk").textContent = ok;
    $("mCancel").textContent = cancel || "";
    $("mCancel").hidden = !cancel;
    $("modal").hidden = false;
    const done = (v) => { $("modal").hidden = true; $("mOk").onclick = $("mCancel").onclick = null; resolve(v); };
    $("mOk").onclick = () => done(input !== null ? inp.value.trim() : true);
    $("mCancel").onclick = () => done(null);
  });
}

// ------------------------------------------------------------------ main render

function setLight(id, cls, text) {
  const el = $(id);
  el.className = "light " + cls;
  el.querySelector("span").textContent = text;
}
function setTile(id, cls, big, sub) {
  $("tile" + id).className = "tile " + cls;
  $("t" + id).textContent = big;
  $("t" + id + "Sub").textContent = sub || "";
}

function render() {
  if (!ui.st) return;
  const st = ui.st;

  // Platform
  const rt = st.runtime;
  $("platformChip").textContent = st.platform === "windows" ? "Windows"
    : rt === "umu" ? "Linux · Proton (umu)" : rt === "wine" ? "Linux · Wine" : "Linux · runtime missing";
  $("ver").textContent = `Launcher ${st.version} · Game 2.0.4`;

  // Server
  const host = (st.settings.server || "").replace(/^https?:\/\//, "");
  if (ui.disconnected) setLight("lServer", "bad", "Launcher: reconnecting…");
  else if (!ui.server) { setLight("lServer", "", "Revive server: checking…"); setTile("Server", "", "…", host); }
  else if (ui.server.online) { setLight("lServer", "ok", `Revive server: online · ${ui.server.latency} ms`); setTile("Server", "ok", "Online", `${host} · ${ui.server.latency} ms`); }
  else { setLight("lServer", "bad", "Revive server: offline"); setTile("Server", "bad", "Offline", host); }

  // Game
  const g = ui.status.game;
  const installed = g === "ok";
  const downloading = g === "running";
  if (ui.game !== "stopped") { setLight("lGame", "ok", `Game: ${ui.gameDetail || "running"}`); setTile("Game", "ok", "In game", ui.gameDetail); }
  else if (installed) { setLight("lGame", "ok", "Game: installed"); setTile("Game", "ok", "Installed", st.gameDir || ""); }
  else if (downloading) { setLight("lGame", "warn", "Game: installing…"); setTile("Game", "warn", "Installing", ui.detail.game || ""); }
  else { setLight("lGame", "warn", "Game: not installed"); setTile("Game", "warn", "Not installed", "15.4 GB to download"); }

  // Account
  if (ui.account) { setLight("lAccount", "ok", `Account: ${ui.account.username}`); setTile("Account", "ok", ui.account.username, "Zandy ID · signed in"); }
  else { setLight("lAccount", "warn", "Account: pick a username by clicking Play"); setTile("Account", "warn", "Guest", "a username is all you need"); }

  // Main button
  const b = $("btnMain");
  let label = "PLAY", cls = "big", disabled = false, mode = "play";
  if (ui.game !== "stopped") { label = "IN GAME"; cls += " busy"; disabled = true; mode = "ingame"; }
  else if (downloading) { label = "INSTALLING"; cls += " busy"; disabled = true; mode = "download"; }
  else if (ui.busy) { label = "PREPARING"; cls += " busy"; disabled = true; mode = "busy"; }
  else if (!installed) { label = /pause/i.test(ui.detail.game || "") ? "RESUME" : "INSTALL"; cls += " install"; mode = "install"; }
  b.className = cls; b.disabled = disabled; b.dataset.mode = mode;
  $("mainLabel").textContent = label;

  // Progress bar
  const pr = $("progress");
  if (mode === "download" || mode === "busy") {
    pr.hidden = false;
    const p = mode === "download" ? ui.progress.game : undefined;
    const indet = p === undefined || p < 0;
    pr.classList.toggle("indet", indet);
    $("progressBar").style.width = indet ? "" : Math.round(p * 100) + "%";
    $("progressTxt").textContent = mode === "download" ? (ui.detail.game || "…") : (runningDetail() || ui.busy || "…");
    const act = $("progressAct");
    act.hidden = mode !== "download";
    act.textContent = "Pause";
  } else pr.hidden = true;

  // Line under the button
  const u = $("under");
  u.className = "under";
  if (mode === "ingame") u.innerHTML = `The game is running. <a href="#" data-act="stop">Close the game</a>`;
  else if (ui.lastError && mode !== "busy" && mode !== "download") {
    u.className = "under err";
    u.innerHTML = `${esc(ui.lastError)} <a href="#" data-act="journal">View log</a>`;
  } else if (mode === "install") {
    u.innerHTML = `15.4 GB · into <b>${esc(ui.installDir)}</b> <a href="#" data-act="where">Change</a><a href="#" data-act="have">I already have the game</a>`;
  } else u.textContent = "";

  renderAccount();
}

function runningDetail() {
  for (const s of ui.st.steps) if (ui.status[s.id] === "running") return `${s.title} — ${ui.detail[s.id] || "…"}`;
  return "";
}

// ------------------------------------------------------------------ actions

async function onMain() {
  const mode = $("btnMain").dataset.mode;
  ui.lastError = null;
  try {
    if (mode === "install") {
      const ok = await ask({ title: "Install SUPERVIVE?", text: `The game (15.4 GB) will be downloaded and unpacked into ${ui.installDir}. You need about 31 GB free during the install. You can pause at any time.`, ok: "Install" });
      if (ok) await api("/api/download", { dir: ui.installDir });
    } else if (mode === "play") {
      if (!ui.account) { openAcc(() => api("/api/play", {}).catch((e) => toast(e.message, true))); return; }
      await api("/api/play", {});
    }
  } catch (e) { toast(e.message, true); }
  render();
}

async function onUnderClick(e) {
  const a = e.target.closest("a[data-act]");
  if (!a) return;
  e.preventDefault();
  const act = a.dataset.act;
  try {
    if (act === "stop") await api("/api/stop-game", {});
    if (act === "journal") openPanel("journal");
    if (act === "where") { const r = await api("/api/pick-install", {}); if (r.path) { ui.installDir = r.path; render(); } }
    if (act === "have") await pickGame();
  } catch (err) { toast(err.message, true); }
}

async function pickGame() {
  try {
    await api("/api/pick-game", {});
    toast("Game found!");
  } catch (e) {
    if (e.data && e.data.needManual) {
      const p = await ask({ title: "Where is the game?", text: "Paste the path of the SUPERVIVE folder (the one that contains Loki).", input: "" });
      if (p) { try { await api("/api/pick-game", { path: p }); toast("Game found!"); } catch (e2) { toast(e2.message, true); } }
    } else if (!/no folder/.test(e.message)) toast(e.message, true);
  }
}

// ------------------------------------------------------------------ account

let accMode = "register";
function openAcc(then) {
  ui.afterLogin = then || null;
  accMode = "register";
  syncAcc();
  $("accErr").textContent = "";
  $("accModal").hidden = false;
  setTimeout(() => $("fUser").focus(), 30);
}
function syncAcc() {
  const reg = accMode === "register";
  $("accTitle").textContent = reg ? "Pick your username" : "Sign in";
  $("accLead").textContent = reg ? "This is the name other players will see in game. Only once, no password to remember." : "Your Zandy ID username and password.";
  $("fPass").hidden = reg;
  $("accSwitch").textContent = reg ? "I already have an account" : "Create a new username";
  $("accGo").textContent = reg ? "LET'S GO" : "SIGN IN";
}
async function submitAcc(e) {
  e.preventDefault();
  const username = $("fUser").value.trim();
  const go = $("accGo");
  $("accErr").textContent = "";
  go.disabled = true;
  try {
    if (accMode === "register") await api("/api/quick-account", { username });
    else await api("/api/account", { mode: "login", username, password: $("fPass").value, remember: true });
    $("accModal").hidden = true;
    $("fPass").value = "";
    await reloadState();
    toast(`Welcome ${username}!`);
    const then = ui.afterLogin; ui.afterLogin = null;
    if (then) then();
  } catch (err) {
    $("accErr").textContent = err.message;
  } finally { go.disabled = false; }
}

function renderAccount() {
  const a = ui.account;
  $("accIn").hidden = !a; $("accOut").hidden = !!a;
  if (a) { $("meName").textContent = a.username; $("avatar").textContent = a.username[0].toUpperCase(); }
}

async function showSecret(copy) {
  try {
    const r = await api("/api/account-secret", {});
    if (!r.password) { $("secretNote").textContent = "The password is not saved on this PC."; return; }
    if (copy) { await navigator.clipboard.writeText(r.password).catch(() => {}); toast("Password copied"); }
    else { $("secret").type = "text"; $("secret").value = r.password; }
  } catch (e) { toast(e.message, true); }
}

async function logout() {
  let text = "You can sign back in with your username and password.";
  try {
    const r = await api("/api/account-secret", {});
    if (r.password) text = `Write down your password first, or you will lose this account:\n\n${r.password}`;
  } catch {}
  const ok = await ask({ title: "Log out?", text, ok: "Log out" });
  if (!ok) return;
  await api("/api/logout", {});
  $("secret").type = "password"; $("secret").value = "••••••••"; $("secretNote").textContent = "";
  await reloadState();
}

// ------------------------------------------------------------------ panels

function openPanel(name) {
  ui.panel = ui.panel === name ? "" : name;
  for (const n of ["account", "journal", "settings"]) $("panel-" + n).hidden = ui.panel !== n;
  document.querySelectorAll(".nav").forEach((b) => b.classList.toggle("on", b.dataset.panel === ui.panel));
  if (ui.panel === "journal") $("logBadge").hidden = true;
  if (ui.panel === "settings") fillSettings();
}

function fillSettings() {
  const s = ui.st.settings;
  $("sGameDir").value = ui.st.gameDir || "(not found)";
  $("sResX").value = s.resX; $("sResY").value = s.resY;
  $("sWindowed").checked = !!s.windowed;
  $("sServer").value = s.server;
  $("sRuntime").value = s.runtime;
  $("sProton").value = s.protonPath || "";
  $("sNetLogs").checked = !!s.netLogs;
  $("sUe4ss").checked = !!s.linuxUe4ss;
  document.querySelectorAll(".linux-only").forEach((el) => (el.hidden = ui.st.platform === "windows"));
}

async function saveSettings() {
  try {
    await api("/api/settings", {
      server: $("sServer").value.trim().replace(/\/+$/, ""), resX: +$("sResX").value || 1280, resY: +$("sResY").value || 720,
      windowed: $("sWindowed").checked, runtime: $("sRuntime").value, protonPath: $("sProton").value.trim(), netLogs: $("sNetLogs").checked, linuxUe4ss: $("sUe4ss").checked,
    });
    await reloadState();
    toast("Settings saved");
  } catch (e) { toast(e.message, true); }
}

// ------------------------------------------------------------------ log

function addLine(box, html, cls) {
  const el = $(box);
  const stick = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;
  const d = document.createElement("div");
  d.className = "ln " + (cls || "");
  d.innerHTML = html;
  el.appendChild(d);
  while (el.childElementCount > 1500) el.firstChild.remove();
  if (stick) el.scrollTop = el.scrollHeight;
}
function onLog(ev) {
  addLine("linesLauncher", `<time>${hhmm(ev.t)}</time>${esc(ev.msg)}`, ev.level);
  if (ev.level === "error") {
    if (ui.panel !== "journal") $("logBadge").hidden = false;
    if (Date.now() - ev.t < 4000) toast(ev.msg, true);
  }
}
function onGameLog(ev) {
  addLine("linesGame", `<time>${hhmm(ev.t)}</time>${esc(ev.line)}`, /error|fatal/i.test(ev.line) ? "error" : /warning/i.test(ev.line) ? "warn" : "");
}
function renderSteps() {
  $("steps").innerHTML = ui.st.steps.map((s) =>
    `<li class="${ui.status[s.id] || ""}"><span class="st"></span><div><b>${esc(s.title)}</b><p>${esc(ui.detail[s.id] || "")}</p></div></li>`).join("");
}

// ------------------------------------------------------------------ event stream

function connect() {
  const es = new EventSource(`/api/events?t=${encodeURIComponent(TOKEN)}`);
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    switch (ev.type) {
      case "log": onLog(ev); ui.disconnected = false; return;
      case "gamelog": onGameLog(ev); return;
      case "step": {
        const was = ui.status[ev.id];
        ui.status[ev.id] = ev.status; ui.detail[ev.id] = ev.detail; ui.progress[ev.id] = ev.progress;
        if (ev.status === "error") ui.lastError = ev.detail;
        if (ev.id === "game" && was !== "ok" && ev.status === "ok") reloadState();
        renderSteps(); break;
      }
      case "busy": ui.busy = ev.busy ? ev.label : null; break;
      case "game": ui.game = ev.state; ui.gameDetail = ev.detail || ""; break;
      case "account": reloadState(); break;
      case "server": ui.server = ev; break;
    }
    render();
  };
  // Lost link between the window and the launcher (not the game server): EventSource reconnects by itself.
  let lost = null;
  es.onopen = () => { clearTimeout(lost); ui.disconnected = false; render(); };
  es.onerror = () => { clearTimeout(lost); lost = setTimeout(() => { ui.disconnected = true; render(); }, 4000); };
}

async function reloadState() {
  ui.st = await api("/api/state");
  ui.account = ui.st.account;
  ui.busy = ui.st.busy || null;
  if (ui.st.gameRunning && ui.game === "stopped") ui.game = "running";
  if (!ui.installDir) ui.installDir = ui.st.paths.installDefault;
  render();
  if (ui.panel === "settings") fillSettings();
}

// ------------------------------------------------------------------ startup

function tick() {
  const d = new Date();
  $("clock").textContent = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}

document.addEventListener("DOMContentLoaded", async () => {
  tick(); setInterval(tick, 10000);
  try { $("tz").textContent = Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop().replace(/_/g, " "); } catch {}

  document.querySelectorAll(".nav").forEach((b) => b.addEventListener("click", () => openPanel(b.dataset.panel)));
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === t));
    $("linesLauncher").hidden = t.dataset.tab !== "launcher";
    $("linesGame").hidden = t.dataset.tab !== "game";
    $("steps").hidden = t.dataset.tab !== "steps";
  }));
  document.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => api("/api/open", { which: b.dataset.open }).catch((e) => toast(e.message, true))));

  $("btnMain").addEventListener("click", onMain);
  $("under").addEventListener("click", onUnderClick);
  $("progressAct").addEventListener("click", (e) => { e.preventDefault(); api("/api/cancel-download", {}).catch(() => {}); });

  $("accForm").addEventListener("submit", submitAcc);
  $("accSwitch").addEventListener("click", (e) => { e.preventDefault(); accMode = accMode === "register" ? "login" : "register"; syncAcc(); $("accErr").textContent = ""; });
  $("accCancel").addEventListener("click", (e) => { e.preventDefault(); $("accModal").hidden = true; ui.afterLogin = null; });
  $("btnOpenAccount").addEventListener("click", () => openAcc());
  $("btnShowSecret").addEventListener("click", () => showSecret(false));
  $("btnCopySecret").addEventListener("click", () => showSecret(true));
  $("btnLogout").addEventListener("click", () => logout().catch((e) => toast(e.message, true)));

  $("btnSave").addEventListener("click", saveSettings);
  $("btnPickGame").addEventListener("click", async () => { await pickGame(); await reloadState(); });
  $("btnRepair").addEventListener("click", () => { ui.lastError = null; api("/api/prepare", {}).catch((e) => toast(e.message, true)); });
  $("btnUpload").addEventListener("click", async () => {
    const ok = await ask({ title: "Send your logs?", text: "The launcher and game logs are sent to Zandy's server to help fix a bug. Your password is not included.", ok: "Send" });
    if (!ok) return;
    try { const r = await api("/api/upload-logs", {}); toast(`${(r.sent || []).length} file(s) sent`); } catch (e) { toast(e.message, true); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("modal").hidden) $("mCancel").click();
    else if (!$("accModal").hidden) $("accCancel").click();
    else if (ui.panel) openPanel(ui.panel);
  });

  try { await reloadState(); } catch (e) { toast("Launcher unreachable: " + e.message, true); return; }
  renderSteps();
  connect();
  api("/api/refresh", {}).catch(() => {});
});
