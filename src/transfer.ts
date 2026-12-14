// Resumable download (Range requests) and streaming ZIP extraction.
// Built for the full game archive: 15 GB, so nothing held in memory, and nothing to redo
// if the connection drops at 90%.
import fs from "node:fs";
import path from "node:path";
import { once } from "node:events";
import yauzl from "yauzl";

export interface Progress { done: number; total: number; rate: number; label?: string }

export async function download(url: string, dest: string, onProgress: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
  const part = dest + ".part";
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let start = fs.existsSync(part) ? fs.statSync(part).size : 0;

  let res = await fetch(url, { headers: start ? { Range: `bytes=${start}-` } : {}, signal });
  if (res.status === 416) {                       // already complete
    fs.renameSync(part, dest);
    return;
  }
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  // We asked to resume but got the whole file (200): a server, cache or HTTP client ignored
  // "Range". Retry once; otherwise discard the bytes we already have instead of overwriting
  // the partial file (never lose what was already downloaded).
  let skip = 0;
  if (res.status === 200 && start) {
    await res.body.cancel().catch(() => {});
    res = await fetch(url, { headers: { Range: `bytes=${start}-` }, signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    if (res.status === 200) skip = start;
  }

  let total = 0;
  const cr = res.headers.get("content-range");
  if (cr && /\/(\d+)$/.test(cr)) total = Number(cr.match(/\/(\d+)$/)![1]);
  else total = start + Number(res.headers.get("content-length") || 0);

  const ws = fs.createWriteStream(part, { flags: start ? "a" : "w" });
  if (skip) total = Number(res.headers.get("content-length") || 0);
  let done = start, lastT = performance.now(), lastDone = done, rate = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      let chunk = value;
      if (skip) {                                 // bytes already on disk: skip them
        const n = Math.min(skip, chunk.byteLength);
        skip -= n;
        chunk = chunk.subarray(n);
        if (!chunk.byteLength) continue;
      }
      if (!ws.write(chunk)) await once(ws, "drain");
      done += chunk.byteLength;
      const now = performance.now();
      if (now - lastT > 500) {
        rate = ((done - lastDone) / (now - lastT)) * 1000;
        lastT = now; lastDone = done;
        onProgress({ done, total, rate });
      }
    }
  } finally {
    ws.end();
    await once(ws, "close").catch(() => {});
  }
  if (total && fs.statSync(part).size < total) throw new Error("incomplete download");
  fs.renameSync(part, dest);
  onProgress({ done: total || done, total: total || done, rate: 0 });
}

/**
 * Extracts a ZIP archive (ZIP64 included). Rejects any path that would escape the
 * destination folder ("zip slip"). `strip` removes a leading path prefix from entries.
 */
export function extractZip(zipPath: string, destDir: string, onProgress?: (p: Progress) => void, strip = ""): Promise<number> {
  const root = path.resolve(destDir);
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true, decodeStrings: true }, (err, zip) => {
      if (err || !zip) return reject(err || new Error("unreadable archive"));
      let total = 0, done = 0, files = 0;
      const entries: yauzl.Entry[] = [];
      // first pass: total size, for an accurate progress bar
      zip.on("entry", (e: yauzl.Entry) => { entries.push(e); total += e.uncompressedSize; zip.readEntry(); });
      zip.on("error", reject);
      zip.on("end", () => {
        yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err2, z2) => {
          if (err2 || !z2) return reject(err2);
          let lastEmit = 0;
          z2.on("error", reject);
          z2.on("end", () => { onProgress?.({ done: total, total, rate: 0 }); resolve(files); });
          z2.on("entry", (e: yauzl.Entry) => {
            let name = e.fileName.replaceAll("\\", "/");
            if (strip && name.startsWith(strip)) name = name.slice(strip.length);
            if (!name) { z2.readEntry(); return; }
            const out = path.resolve(root, name);
            if (out !== root && !out.startsWith(root + path.sep)) {
              return reject(new Error(`path rejected in archive: ${e.fileName}`));
            }
            if (name.endsWith("/")) {
              fs.mkdirSync(out, { recursive: true });
              z2.readEntry();
              return;
            }
            fs.mkdirSync(path.dirname(out), { recursive: true });
            z2.openReadStream(e, (err3, rs) => {
              if (err3 || !rs) return reject(err3);
              const ws = fs.createWriteStream(out);
              rs.on("data", (c: Buffer) => {
                done += c.length;
                const now = Date.now();
                if (onProgress && now - lastEmit > 400) { lastEmit = now; onProgress({ done, total, rate: 0, label: name }); }
              });
              rs.on("error", reject);
              ws.on("error", reject);
              ws.on("close", () => { files++; z2.readEntry(); });
              rs.pipe(ws);
            });
          });
          z2.readEntry();
        });
      });
      zip.readEntry();
    });
  });
}
