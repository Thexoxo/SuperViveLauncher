// Launcher entry point.
//   • single instance: if the launcher is already running, we just reopen its window
//   • "app mode" window (Edge / Chrome / Chromium, no address bar)
//   • closing the window quits the launcher — unless a game or a download is in progress
import fs from "node:fs";
import path from "node:path";
import { IS_WIN, launcherDir, HOME } from "./platform.ts";
import { log, setLogFile } from "./bus.ts";
import { load } from "./settings.ts";
import { startServer, TOKEN, VERSION, uiClients } from "./server.ts";
import { gameRunning, isBusy, shutdown, refresh } from "./orchestrator.ts";

const args = new Set(process.argv.slice(2));
const NO_WINDOW = args.has("--no-window");

fs.mkdirSync(launcherDir(), { recursive: true });
const instanceFile = path.join(launcherDir(), "instance.json");

// ------------------------------------------------------------ single instance
try {
  const prev = JSON.parse(fs.readFileSync(instanceFile, "utf8"));
  const r = await fetch(`http://127.0.0.1:${prev.port}/api/ping`, { headers: { "x-launcher-token": prev.token }, signal: AbortSignal.timeout(1200) });
  if (r.ok) {
    if (!NO_WINDOW) openWindow(`http://127.0.0.1:${prev.port}/?t=${prev.token}`);
    console.log(`The launcher is already running: http://127.0.0.1:${prev.port}/?t=${prev.token}`);
    process.exit(0);
  }
} catch {}

setLogFile(path.join(launcherDir(), "launcher.log"));
load();
const server = startServer();
const url = `http://127.0.0.1:${server.port}/?t=${TOKEN}`;
fs.writeFileSync(instanceFile, JSON.stringify({ port: server.port, token: TOKEN, pid: process.pid }), { mode: 0o600 });
log.info(`SUPERVIVE Revive — launcher ${VERSION} · ${IS_WIN ? "Windows" : "Linux"} · ${url.replace(TOKEN, "…")}`);
console.log(`Launcher ready: ${url}`);
refresh();

if (!NO_WINDOW) openWindow(url);

// ------------------------------------------------------------ window
function openWindow(target: string) {
  const profile = path.join(launcherDir(), "ui-profile");
  const appArgs = [`--app=${target}`, "--window-size=1100,680", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-features=Translate"];
  const candidates = IS_WIN
    ? [
        `${process.env["ProgramFiles(x86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`,
        `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
        `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
        `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
      ]
    : ["chromium", "chromium-browser", "google-chrome-stable", "google-chrome", "brave-browser", "brave",
       "microsoft-edge-stable", "vivaldi-stable"].map((b) => Bun.which(b) || "");
  for (const bin of candidates) {
    if (bin && (IS_WIN ? fs.existsSync(bin) : true)) {
      try { Bun.spawn([bin, ...appArgs], { stdout: "ignore", stderr: "ignore", stdin: "ignore" }); return; } catch {}
    }
  }
  // fallback: default browser, in a normal tab
  if (IS_WIN) Bun.spawn(["cmd", "/c", "start", "", target], { stdout: "ignore", stderr: "ignore" });
  else Bun.spawn(["xdg-open", target], { stdout: "ignore", stderr: "ignore" });
}

// ------------------------------------------------------------ lifecycle
let idleSince = Date.now() + 45_000;   // give the window time to open
setInterval(() => {
  if (NO_WINDOW) return;
  if (uiClients() > 0 || gameRunning() || isBusy()) { idleSince = Date.now(); return; }
  if (Date.now() - idleSince > 20_000) quit("window closed");
}, 2000);

function quit(reason: string) {
  log.info(`launcher stopping (${reason})`);
  shutdown();
  try { fs.rmSync(instanceFile, { force: true }); } catch {}
  setTimeout(() => process.exit(0), 200);
}
process.on("SIGINT", () => quit("Ctrl+C"));
process.on("SIGTERM", () => quit("stop requested"));
void HOME;
