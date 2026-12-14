// Persistent launcher settings. The file is mode 0600: it may contain the password
// if the user ticks "Remember me".
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { IS_WIN, launcherDir, defaultPrefix } from "./platform.ts";

export interface Settings {
  server: string;                       // Revive backend
  gameDir: string;                      // folder that contains Loki/
  prefix: string;                       // Wine/Proton prefix (Linux)
  runtime: "auto" | "umu" | "wine";     // Windows runtime on Linux
  protonPath: string;                   // specific Proton for umu (empty = automatic UMU-Proton)
  windowed: boolean;
  resX: number;
  resY: number;
  netLogs: boolean;                     // verbose network logs (useful for debugging, costs performance)
  linuxUe4ss: boolean;                  // Linux: load UE4SS anyway (currently crashes, see ue4ss.ts)
  remember: boolean;
  username: string;
  password: string;                     // only if remember
  deviceId: string;
}

const DEFAULTS: Settings = {
  server: "https://loki.failure.fail",
  gameDir: "",
  prefix: "",
  runtime: "auto",
  protonPath: "",
  windowed: true,
  resX: 1280,
  resY: 720,
  netLogs: false,
  linuxUe4ss: false,
  remember: false,
  username: "",
  password: "",
  deviceId: "",
};

const FILE = () => path.join(launcherDir(), "settings.json");
let current: Settings | null = null;

export function load(): Settings {
  if (current) return current;
  let s: Partial<Settings> = {};
  try { s = JSON.parse(fs.readFileSync(FILE(), "utf8")); } catch {}
  current = { ...DEFAULTS, ...s };
  if (!current.prefix) current.prefix = defaultPrefix();
  if (!current.server) current.server = DEFAULTS.server;
  current.server = current.server.replace(/\/+$/, "");
  return current;
}

export function save(patch: Partial<Settings> = {}): Settings {
  const s = { ...load(), ...patch };
  if (patch.server !== undefined) s.server = (patch.server || DEFAULTS.server).trim().replace(/\/+$/, "");
  if (!s.remember) s.password = "";
  current = s;
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(s, null, 2), { mode: 0o600 });
  if (!IS_WIN) { try { fs.chmodSync(FILE(), 0o600); } catch {} }
  return s;
}

/** Settings without the password, for the UI. */
export function publicView(s: Settings) {
  const { password, ...rest } = s;
  return { ...rest, hasPassword: !!password };
}

/**
 * This PC's identifier. The backend uses it to know which account plays on which machine.
 * Reuses the one from the original Revive launcher if present, to stay compatible.
 */
export function deviceId(reviveDir: string, shareWithGame = true): string {
  const s = load();
  const ok = (v: string) => /^[a-z0-9_-]{8,64}$/.test(v);
  const shared = path.join(reviveDir, "device-id.txt");
  let id = s.deviceId;
  if (!ok(id)) {
    try { id = fs.readFileSync(shared, "utf8").trim().toLowerCase(); } catch { id = ""; }
  }
  if (!ok(id)) id = "pc-" + crypto.randomUUID().replaceAll("-", "");
  if (id !== s.deviceId) save({ deviceId: id });
  if (!shareWithGame) return id;
  try {
    fs.mkdirSync(reviveDir, { recursive: true });
    fs.writeFileSync(shared, id, "ascii");
  } catch {}
  return id;
}
