// Step 2 — Game files. Three ways to get them, none of them needs Steam:
//   • they are already somewhere (Steam install, extracted Revive package) → detection
//   • the user points to the folder → native folder picker
//   • nothing at all → download the full archive from the Revive server
import fs from "node:fs";
import path from "node:path";
import { EXE_REL, defaultInstallDir, freeBytes, fmtBytes, resolveGameDir } from "../platform.ts";
import { load, save } from "../settings.ts";
import { log } from "../bus.ts";
import { download, extractZip } from "../transfer.ts";
import { StepError, type Step } from "./core.ts";

export const FULL_ZIP = "SUPERVIVE-Revive-Full-2.0.4.zip";

let abort: AbortController | null = null;

export function cancelDownload() {
  abort?.abort();
}

export function setGameDir(dir: string): string {
  const r = resolveGameDir(dir);
  if (!r) throw new StepError(`No SUPERVIVE in "${dir}" (looking for ${EXE_REL}).`);
  save({ gameDir: r });
  log.ok(`game folder: ${r}`, "game");
  return r;
}

export async function downloadGame(installDir: string, progress: (p: number, detail?: string) => void) {
  const url = `${load().server}/_loki/file/${FULL_ZIP}`;
  const zip = path.join(installDir, FULL_ZIP);

  // Announced size, to check free space BEFORE starting. No HEAD: with Bun 1.4.2, a GET sent
  // after a HEAD on the same connection loses its Range header (broken resume, reproduced on
  // 2026-12-14). We request byte 0 and read the total from Content-Range.
  const head = await fetch(url, { headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(15000) }).catch(() => null);
  if (!head?.ok) throw new StepError("The server does not offer the game archive right now.");
  await head.body?.cancel().catch(() => {});
  const cr = head.headers.get("content-range")?.match(/\/(\d+)$/);
  const size = cr ? Number(cr[1]) : Number(head.headers.get("content-length") || 0);
  const already = fs.existsSync(zip + ".part") ? fs.statSync(zip + ".part").size : 0;
  const need = (size - already) + size * 1.05;      // remaining download + extraction
  const free = freeBytes(installDir);
  if (free !== null && size && free < need) {
    throw new StepError(`Not enough space in ${installDir}: ${fmtBytes(need)} needed, ${fmtBytes(free)} left.`);
  }
  log.info(`downloading ${FULL_ZIP} (${fmtBytes(size)}) to ${installDir}${already ? ` · resuming at ${fmtBytes(already)}` : ""}`, "game");

  abort = new AbortController();
  const t0 = Date.now();
  try {
    await download(url, zip, (p) => {
      const eta = p.rate > 0 ? Math.round((p.total - p.done) / p.rate) : 0;
      const etaTxt = eta ? ` · ~${eta > 3600 ? `${Math.floor(eta / 3600)} h ${Math.round((eta % 3600) / 60)} min` : `${Math.ceil(eta / 60)} min`} left` : "";
      progress(p.total ? (p.done / p.total) * 0.7 : -1,
        `Downloading ${fmtBytes(p.done)} / ${fmtBytes(p.total)} · ${fmtBytes(p.rate)}/s${etaTxt}`);
    }, abort.signal);
  } catch (e: any) {
    if (abort.signal.aborted) throw new StepError("Download paused. Start it again to resume where it stopped.");
    throw new StepError(`Download interrupted (${e.message}). Start it again to resume where it stopped.`);
  } finally { abort = null; }
  log.ok(`archive received in ${Math.round((Date.now() - t0) / 60000)} min`, "game");

  progress(0.7, "Extracting…");
  await extractZip(zip, installDir, (p) => {
    progress(0.7 + (p.total ? (p.done / p.total) * 0.3 : 0), `Extracting ${fmtBytes(p.done)} / ${fmtBytes(p.total)}`);
  });
  fs.rmSync(zip, { force: true });
  const dir = setGameDir(installDir);
  log.ok(`game installed: ${dir}`, "game");
  return dir;
}

export const gameStep: Step = {
  id: "game",
  title: "Game files",

  async check(c) {
    if (c.gameDir) {
      if (c.gameDir !== c.s.gameDir) save({ gameDir: c.gameDir });
      const steam = /steamapps[\\/]common/i.test(c.gameDir);
      return { status: "ok", detail: `${c.gameDir}${steam ? " (Steam copy: Steam does not need to be running)" : ""}`, actions: ["pick"] };
    }
    const part = path.join(defaultInstallDir(), FULL_ZIP + ".part");
    const resume = fs.existsSync(part) ? ` A download is paused at ${fmtBytes(fs.statSync(part).size)}.` : "";
    return {
      status: "todo",
      detail: `SUPERVIVE 2.0.4 not found. Point to its folder, or download it from the server (~15.4 GB).${resume}`,
      actions: ["pick", "download"],
    };
  },

  async run(c) {
    if (!c.gameDir) throw new StepError("Choose the game folder, or start the download.", ["pick", "download"]);
  },
};
