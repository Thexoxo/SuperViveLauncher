// The conductor: step order, game launch, and following the game's log.
import fs from "node:fs";
import path from "node:path";
import type { Subprocess } from "bun";
import { IS_WIN, EXE_REL, localAppData, run, win64Dir } from "./platform.ts";
import { emit, log } from "./bus.ts";
import { postJson } from "./remote.ts";
import { launcherDir } from "./platform.ts";
import { ctx, report, StepError, type Step, type Ctx } from "./steps/core.ts";
import { runtimeStep, umuEnv } from "./steps/runtime.ts";
import { gameStep } from "./steps/game.ts";
import { prereqStep } from "./steps/prereqs.ts";
import { configStep } from "./steps/config.ts";
import { ue4ssStep } from "./steps/ue4ss.ts";
import { accountStep, readAccount, refreshBeforePlay, installAccount } from "./steps/account.ts";
import { proxyStep, stopProxy, PROXY_PORT } from "./steps/proxy.ts";
import { startChatBridge, stopChatBridge } from "./chat.ts";

export const STEPS: Step[] = [runtimeStep, gameStep, prereqStep, configStep, ue4ssStep, accountStep, proxyStep];

// ------------------------------------------------------------------ lock

let busy: string | null = null;
export const isBusy = () => busy;

async function exclusive<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (busy) throw new StepError(`Please wait: "${busy}" is in progress.`);
  busy = label;
  emit({ type: "busy", busy: true, label });
  try { return await fn(); }
  finally { busy = null; emit({ type: "busy", busy: false }); }
}

// ------------------------------------------------------------------ steps

export async function refresh(id?: string) {
  const c = ctx();
  for (const st of STEPS) {
    if (id && st.id !== id) continue;
    try { report(st.id, await st.check(c)); }
    catch (e: any) { report(st.id, { status: "error", detail: e.message }); }
  }
}

async function runOne(st: Step, c: Ctx) {
  const before = await st.check(c);
  if (before.status === "ok" || before.status === "skip") { report(st.id, before); return; }
  if (!st.run) { report(st.id, before); return; }
  report(st.id, { status: "running", detail: "…" }, -1);
  try {
    await st.run(c, (p, detail) => report(st.id, { status: "running", detail: detail ?? "…" }, p));
  } catch (e: any) {
    report(st.id, { status: "error", detail: e.message, actions: e.actions });
    log.error(`${st.title} : ${e.message}`, st.id);
    throw e;
  }
  report(st.id, await st.check(ctx()));
}

export function runStep(id: string) {
  const st = STEPS.find((s) => s.id === id);
  if (!st) throw new StepError(`unknown step: ${id}`);
  return exclusive(st.title, () => runOne(st, ctx()));
}

/** Everything that comes before launch, in order. Stops at the first blocked step. */
async function prepareInner() {
  for (const st of STEPS) {
    if (st.id === "proxy") continue;        // started when playing
    await runOne(st, ctx());
  }
}
export const prepare = () => exclusive("Preparing", prepareInner);

// ------------------------------------------------------------------ game

let game: Subprocess | null = null;
let tailTimer: ReturnType<typeof setInterval> | null = null;
export const gameRunning = () => !!game && game.exitCode === null;

export function flags(c: Ctx, authCode: string): string[] {
  const base = c.s.server;
  const ws = base.replace(/^http/, "ws");
  const svc = ["iam", "platform", "chat", "basic", "binary:CloudStorage", "soc-profile:GameProfile", "group", "statistic",
    "qosm:QosManager", "leaderboard", "game-telemetry:GameTelemetry", "agreement", "cloudsave:CloudSave", "achievement",
    "sessionbrowser:SessionBrowser", "ugc:UGC", "inventory", "seasonpass:SeasonPass", "reporting", "session",
    "match2:MatchmakingV2", "gdpr:GDPR", "ams:AMS", "social", "matchmaking", "login", "login-queue:LoginQueue",
    "config", "challenge"];
  const ab: string[] = ["-abClientId", "ba8fb59a34bb481abca08c46ba488025", "-abNamespace", "loki",
    "-abPublisherNamespace", "theorycraft", "-abBaseUrl", base, "-abLobbyServerUrl", `${ws}/lobby`];
  for (const entry of svc) {
    const [p, name] = entry.split(":");
    const n = name ?? p[0].toUpperCase() + p.slice(1);
    ab.push(`-ab${n}ServerUrl`, `${base}/${p}`);
  }
  const f = ["-AccelbyteEnv=TCProduction", `-httpproxy=127.0.0.1:${PROXY_PORT}`, "-nosteam", "-AccelbyteLauncher",
    `--AB_AUTH_CODE=${authCode}`, "-SkipVersionCheck", ...ab, "-dx11",
    c.s.windowed ? "-windowed" : "-fullscreen", `-ResX=${c.s.resX}`, `-ResY=${c.s.resY}`, "-nosplash"];
  if (c.s.netLogs) f.push("-LogCmds=LogNet VeryVerbose, LogNetTraffic Verbose, LogHandshake VeryVerbose, LogNetPackageMap Verbose, LogNetPlayerMovement Log");
  return f;
}

async function killStale() {
  if (IS_WIN) await run(["taskkill", "/F", "/IM", "SUPERVIVE-Win64-Shipping.exe"], { timeoutMs: 8000 });
  else await run(["pkill", "-f", "SUPERVIVE-Win64-Shippin[g]"], { timeoutMs: 8000 });
}

/** Readable milestones spotted in Loki.log, so the UI can say where the game is at. */
const MILESTONES: [RegExp, string][] = [
  [/LokiAutoLogin.*(success|logged in|connect)/i, "Signing in…"],
  [/LogLoad: Took .*LVL_(MainMenu|Frontend|Login)/i, "In the menu"],
  [/Welcomed by server|NMT_Welcome/i, "Connected to the match server"],
  [/LogLoad: Took .*LVL_(?!MainMenu|Frontend|Login)/i, "In a match"],
  [/Closing connection|ObjectReplicatorReceivedBunchFail|NetworkFailure/i, "Lost connection to the match"],
];
const INTERESTING = /Error|Warning|LokiAutoLogin|LogLoad: Took|Welcome|Browse|Travel|NetworkFailure|Closing connection|LogUE4SS|Fatal/i;

function tailLogs(c: Ctx) {
  const logs = path.join(localAppData(c.s, c.rt), "SUPERVIVE", "Saved", "Logs");
  const sources = [
    { file: path.join(logs, "Loki.log"), filter: true },
    { file: path.join(logs, "loki-autologin.log"), filter: false },
  ].map((s) => ({ ...s, off: 0, started: false }));
  const t0 = Date.now();
  tailTimer = setInterval(() => {
    for (const s of sources) {
      let st: fs.Stats;
      try { st = fs.statSync(s.file); } catch { continue; }
      if (!s.started) { s.off = st.mtimeMs < t0 - 2000 ? st.size : 0; s.started = true; }   // skip the previous session
      if (st.size < s.off) s.off = 0;                                                     // log was recreated
      if (st.size === s.off) continue;
      const len = Math.min(st.size - s.off, 512 * 1024);
      const fd = fs.openSync(s.file, "r");
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, s.off);
      fs.closeSync(fd);
      const text = buf.toString("utf8");
      const end = text.lastIndexOf("\n");
      if (end < 0) continue;
      s.off += Buffer.byteLength(text.slice(0, end + 1), "utf8");
      let sent = 0;
      for (const raw of text.slice(0, end).split(/\r?\n/)) {
        const line = raw.replace(/^\[[^\]]+\]\[\s*\d+\]/, "").trim();
        if (!line) continue;
        for (const [re, label] of MILESTONES) if (re.test(line)) emit({ type: "game", state: "running", pid: game?.pid, detail: label });
        if (s.filter && !INTERESTING.test(line)) continue;
        if (sent++ < 60) emit({ type: "gamelog", line: line.slice(0, 300), t: Date.now() });
      }
    }
  }, 800);
}

async function playInner() {
  await prepareInner();
  const c = ctx();
  if (!c.gameDir) throw new StepError("Game files not found.", ["pick", "download"]);

  report("account", { status: "running", detail: "Renewing the session…" }, -1);
  await refreshBeforePlay(c);
  installAccount(c);
  report("account", await accountStep.check(ctx()));
  const acct = readAccount(c);

  await runOne(proxyStep, c);
  await killStale();
  postJson("/zandy-id/launched", {}).catch(() => {});

  const exe = path.join(c.gameDir, EXE_REL);
  const args = flags(c, acct?.accessToken || "zandy-live-code");
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    AccelbyteEnv: "TCProduction",
    JUSTICE_AUTHORIZATION_CODE: acct?.accessToken || "zandy-live-code",
  };
  let cmd: string[];
  if (IS_WIN) {
    cmd = [exe, ...args];
  } else {
    // Under Proton, UE4SS crashes during its scan (see steps/ue4ss.ts). By default we force
    // Wine's built-in dwmapi ("b" = builtin): UE4SS's dwmapi.dll next to the game is ignored,
    // UE4SS is not loaded, and the game still signs in via --AB_AUTH_CODE.
    // Advanced setting linuxUe4ss: "n,b" = native first, so UE4SS gets loaded.
    env.WINEDLLOVERRIDES = c.s.linuxUe4ss ? "dwmapi=n,b" : "dwmapi=b";
    env.WINEDEBUG = env.WINEDEBUG || "-all";
    if (c.rt.kind === "umu") { Object.assign(env, umuEnv(c.s)); cmd = [c.rt.bin, exe, ...args]; }
    else if (c.rt.kind === "wine") { env.WINEPREFIX = c.s.prefix; cmd = [c.rt.bin, exe, ...args]; }
    else throw new StepError("No runtime available to launch the game.");
  }

  log.info(`launching: ${IS_WIN ? "" : c.rt.kind + " "}${exe}`, "game");
  fs.writeFileSync(path.join(launcherDir(), "last-launch.txt"), cmd.map((a) => (a.includes(" ") ? `"${a}"` : a)).join(" ").replace(/--AB_AUTH_CODE=\S+/, "--AB_AUTH_CODE=***"));
  emit({ type: "game", state: "starting", detail: "Starting the game…" });

  game = Bun.spawn(cmd, { cwd: win64Dir(c.gameDir), env, stdout: "pipe", stderr: "pipe" });
  const sink = async (stream: ReadableStream<Uint8Array>) => {
    const dec = new TextDecoder(); let buf = "";
    for await (const chunk of stream) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line && /err|fail|fatal|umu|proton/i.test(line)) log.info(line.slice(0, 220), IS_WIN ? "game" : c.rt.kind);
      }
    }
  };
  sink(game.stdout as ReadableStream<Uint8Array>);
  sink(game.stderr as ReadableStream<Uint8Array>);

  emit({ type: "game", state: "running", pid: game.pid, detail: "Loading…" });
  startChatBridge(c.revive, acct?.userId || "");
  tailLogs(c);

  game.exited.then((code) => {
    if (tailTimer) { clearInterval(tailTimer); tailTimer = null; }
    stopChatBridge();
    stopProxy();
    game = null;
    emit({ type: "game", state: "stopped", detail: code === 0 ? "Game closed" : `Game closed (code ${code})` });
    log.info(`the game exited (code ${code})`, "game");
    refresh();
  });
}
export const play = () => exclusive("Launching", playInner);

export async function stopGame() {
  await killStale();
  game?.kill();
}

// ------------------------------------------------------------------ logs (on request)

/** Sends logs to the server for debugging. Never automatic. Prefixed with the device id so
 *  players don't overwrite each other's files. */
export async function uploadLogs(): Promise<string[]> {
  const c = ctx();
  const logs = path.join(localAppData(c.s, c.rt), "SUPERVIVE", "Saved", "Logs");
  const list = [
    ["Loki.log", path.join(logs, "Loki.log")],
    ["loki-autologin.log", path.join(logs, "loki-autologin.log")],
    ["loki-proxy.log", path.join(c.revive, "loki-proxy.log")],
    ["launcher.log", path.join(launcherDir(), "launcher.log")],
  ];
  if (c.gameDir) list.push(["UE4SS.log", path.join(win64Dir(c.gameDir), "ue4ss", "UE4SS.log")]);
  const sent: string[] = [];
  for (const [name, file] of list) {
    if (!fs.existsSync(file)) continue;
    const body = fs.readFileSync(file);
    const remote = `${c.device}-${name}`;
    const r = await fetch(`${c.s.server}/_loki/upload/${remote}`, { method: "POST", body: body.subarray(Math.max(0, body.length - 25 * 1024 * 1024)), signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (r?.ok) { sent.push(remote); log.ok(`log sent: ${remote}`, "logs"); }
    else log.warn(`upload failed: ${name}`, "logs");
  }
  return sent;
}

export function shutdown() {
  stopChatBridge();
  stopProxy();
}
