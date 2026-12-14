// Everything that differs between Windows and Linux lives here, and nowhere else.
//
// On Linux the game runs inside a Wine/Proton prefix. From its point of view
// %LOCALAPPDATA% is C:\users\<user>\AppData\Local, which on disk is
// <prefix>/drive_c/users/<user>/AppData/Local. The proxy and chat bridge run natively on
// Linux and must write to the same place: hence localAppData().
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Settings } from "./settings.ts";

export const IS_WIN = process.platform === "win32";
export const HOME = os.homedir();
export const APP_ID = "1283700";               // SUPERVIVE on Steam — used as the game id for umu
export const EXE_REL = path.join("Loki", "Binaries", "Win64", "SUPERVIVE-Win64-Shipping.exe");

/** The launcher's own data (settings, cache, logs). */
export function launcherDir(): string {
  const base = IS_WIN
    ? (process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local"))
    : (process.env.XDG_DATA_HOME || path.join(HOME, ".local", "share"));
  return path.join(base, IS_WIN ? "SuperViveRevive" : "supervive-revive");
}

export function defaultPrefix(): string {
  return path.join(launcherDir(), "prefix");
}

export function defaultInstallDir(): string {
  return path.join(HOME, "Games");
}

// ---------------------------------------------------------------- Windows runtime (Linux)

export type Runtime =
  | { kind: "native" }
  | { kind: "umu"; bin: string }
  | { kind: "wine"; bin: string }
  | { kind: "none" };

/** umu installed by the launcher itself (zipapp, needs python3). */
export function localUmu(): string | null {
  const p = path.join(launcherDir(), "umu", "umu-run");
  return fs.existsSync(p) && Bun.which("python3") ? p : null;
}

export function detectRuntime(pref: Settings["runtime"] = "auto"): Runtime {
  if (IS_WIN) return { kind: "native" };
  const umu = Bun.which("umu-run") ?? localUmu();
  const wine = Bun.which("wine");
  if (pref === "umu") return umu ? { kind: "umu", bin: umu } : { kind: "none" };
  if (pref === "wine") return wine ? { kind: "wine", bin: wine } : { kind: "none" };
  if (umu) return { kind: "umu", bin: umu };
  if (wine) return { kind: "wine", bin: wine };
  return { kind: "none" };
}

/** Windows user name inside the prefix. Proton always uses steamuser. */
function wineUser(rt: Runtime): string {
  if (rt.kind === "umu") return "steamuser";
  return os.userInfo().username;
}

export function prefixReady(s: Settings, rt: Runtime): boolean {
  if (IS_WIN) return true;
  return fs.existsSync(path.join(s.prefix, "system.reg"));
}

/** The %LOCALAPPDATA% the game sees, as a native path. */
export function localAppData(s: Settings, rt: Runtime = detectRuntime(s.runtime)): string {
  if (IS_WIN) return process.env.LOCALAPPDATA || path.join(HOME, "AppData", "Local");
  return path.join(s.prefix, "drive_c", "users", wineUser(rt), "AppData", "Local");
}

/** Exchange folder shared with the Lua mods and the proxy (same as the original Revive launcher). */
export function reviveDir(s: Settings, rt?: Runtime): string {
  return path.join(localAppData(s, rt), "SUPERVIVE", "revive");
}

/** A native path as the game sees it. Under Wine, the Linux root is mounted as Z:. */
export function toGamePath(p: string): string {
  if (IS_WIN) return p;
  return "Z:" + path.resolve(p).replaceAll("/", "\\");
}

// ---------------------------------------------------------------- game folder

/** Accepts the game folder, or a folder containing it (the Revive package). */
export function resolveGameDir(hint: string | undefined | null): string | null {
  if (!hint) return null;
  const candidates = [hint, path.join(hint, "SUPERVIVE"), path.join(hint, "SUPERVIVE-Revive", "SUPERVIVE")];
  for (const c of candidates) {
    try { if (fs.existsSync(path.join(c, EXE_REL))) return path.resolve(c); } catch {}
  }
  return null;
}

export function gameDirCandidates(s: Settings): string[] {
  const exeDir = path.dirname(process.execPath);
  const list = [s.gameDir, exeDir, path.dirname(exeDir), path.join(defaultInstallDir(), "SUPERVIVE-Revive")];
  if (IS_WIN) {
    for (const d of ["C", "D", "E", "F", "G"]) {
      list.push(`${d}:\\Games\\SUPERVIVE-Revive`, `${d}:\\Games\\SUPERVIVE`, `${d}:\\SUPERVIVE`,
        `${d}:\\SteamLibrary\\steamapps\\common\\SUPERVIVE`);
    }
    list.push("C:\\Program Files (x86)\\Steam\\steamapps\\common\\SUPERVIVE");
  } else {
    list.push(
      path.join(HOME, ".local/share/Steam/steamapps/common/SUPERVIVE"),
      path.join(HOME, ".steam/steam/steamapps/common/SUPERVIVE"),
      path.join(HOME, ".var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps/common/SUPERVIVE"),
      path.join(HOME, "Games/SUPERVIVE"),
    );
  }
  return list.filter(Boolean) as string[];
}

export function findGameDir(s: Settings): string | null {
  for (const c of gameDirCandidates(s)) {
    const r = resolveGameDir(c);
    if (r) return r;
  }
  return null;
}

export function win64Dir(gameDir: string) {
  return path.join(gameDir, "Loki", "Binaries", "Win64");
}

// ---------------------------------------------------------------- small system helpers

export async function run(cmd: string[], opts: { env?: Record<string, string>; cwd?: string; timeoutMs?: number } = {}) {
  const p = Bun.spawn(cmd, {
    env: { ...process.env, ...opts.env } as Record<string, string>,
    cwd: opts.cwd, stdout: "pipe", stderr: "pipe",
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (opts.timeoutMs) timer = setTimeout(() => p.kill(), opts.timeoutMs);
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  const code = await p.exited;
  if (timer) clearTimeout(timer);
  return { code, out, err };
}

/** Opens a folder in the file manager. */
export function openInFileManager(p: string) {
  try {
    if (IS_WIN) Bun.spawn(["explorer.exe", p]);
    else Bun.spawn(["xdg-open", p], { stdout: "ignore", stderr: "ignore" });
  } catch {}
}

/** Native folder picker. Returns null if none is available or the user cancels. */
export async function pickFolder(title: string): Promise<string | null> {
  if (IS_WIN) {
    const ps = `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; ` +
      `$d.Description = '${title.replace(/'/g, "''")}'; $d.ShowNewFolderButton = $true; ` +
      `if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }`;
    const r = await run(["powershell.exe", "-NoProfile", "-STA", "-Command", ps]);
    return r.out.trim() || null;
  }
  if (Bun.which("zenity")) {
    const r = await run(["zenity", "--file-selection", "--directory", `--title=${title}`]);
    return r.code === 0 ? r.out.trim() || null : null;
  }
  if (Bun.which("kdialog")) {
    const r = await run(["kdialog", "--getexistingdirectory", HOME, "--title", title]);
    return r.code === 0 ? r.out.trim() || null : null;
  }
  return null;
}

export function freeBytes(dir: string): number | null {
  try {
    let d = dir;
    while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d);
    const st = fs.statfsSync(d);
    return Number(st.bavail) * Number(st.bsize);
  } catch { return null; }
}

export function fmtBytes(n: number): string {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return `${n.toFixed(i >= 3 ? 1 : 0)} ${u[i]}`;
}
