// Files distributed by the backend (/_loki/file/<name>), with offline fallback.
//
// Order: 1) the server  2) the local cache of the last version received  3) the copy
// shipped in the Revive package, next to the game folder. Every file used is logged with
// its SHA-256, so you know exactly what is running.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { launcherDir } from "./platform.ts";
import { load } from "./settings.ts";
import { log } from "./bus.ts";

export type Source = "server" | "cache" | "package";
export interface Fetched { path: string; sha256: string; source: Source; size: number }

const cacheDir = () => path.join(launcherDir(), "files");
const sha = (b: Uint8Array) => crypto.createHash("sha256").update(b).digest("hex");

/** What the server sometimes returns instead of a file: a list of numbers. */
const looksBroken = (t: string) => /^\d+(\s+\d+){10,}/.test(t);

export async function fetchFile(name: string, opts: { binary?: boolean; packageDir?: string | null; timeoutMs?: number } = {}): Promise<Fetched> {
  const server = load().server;
  const dest = path.join(cacheDir(), name);
  fs.mkdirSync(cacheDir(), { recursive: true });

  try {
    const res = await fetch(`${server}/_loki/file/${encodeURIComponent(name)}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
      headers: { "cache-control": "no-cache" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!opts.binary) {
      const txt = new TextDecoder().decode(buf);
      if (txt.length < 8 || looksBroken(txt)) throw new Error("invalid content");
    }
    const tmp = dest + ".tmp";
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dest);
    const h = sha(buf);
    log.info(`${name} received from server · ${buf.length} B · sha256 ${h.slice(0, 12)}`, "files");
    return { path: dest, sha256: h, source: "server", size: buf.length };
  } catch (e: any) {
    log.warn(`${name}: server unreachable (${e.message}), using local copy`, "files");
  }

  if (fs.existsSync(dest)) {
    const buf = fs.readFileSync(dest);
    log.info(`${name} from cache`, "files");
    return { path: dest, sha256: sha(buf), source: "cache", size: buf.length };
  }
  if (opts.packageDir) {
    const p = path.join(opts.packageDir, name);
    if (fs.existsSync(p)) {
      const buf = fs.readFileSync(p);
      fs.copyFileSync(p, dest);
      log.info(`${name} from local package`, "files");
      return { path: dest, sha256: sha(buf), source: "package", size: buf.length };
    }
  }
  throw new Error(`Cannot get ${name}: server unreachable and no local copy`);
}

export async function fetchText(name: string, packageDir?: string | null): Promise<string> {
  const f = await fetchFile(name, { packageDir });
  return fs.readFileSync(f.path, "utf8").replace(/^﻿/, "");
}

/** The Revive package keeps its files in SUPERVIVE-Revive/, next to SUPERVIVE/. */
export function packageDirFor(gameDir: string | null): string | null {
  if (!gameDir) return null;
  const parent = path.dirname(gameDir);
  return fs.existsSync(path.join(parent, "loki-proxy.mjs")) || fs.existsSync(path.join(parent, "ue4ss-loki.zip")) ? parent : null;
}

export async function ping(): Promise<{ online: boolean; latency?: number }> {
  const t0 = performance.now();
  try {
    const r = await fetch(`${load().server}/_loki/health`, { signal: AbortSignal.timeout(6000) });
    return { online: r.ok, latency: Math.round(performance.now() - t0) };
  } catch { return { online: false }; }
}

export async function postJson(p: string, body: unknown, timeoutMs = 15000): Promise<any> {
  const r = await fetch(`${load().server}${p}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await r.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!r.ok) {
    const msg = data?.error || data?.message || data?.raw || `HTTP ${r.status}`;
    const err: any = new Error(String(msg));
    err.status = r.status; err.data = data;
    throw err;
  }
  return data;
}
