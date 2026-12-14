// Event bus: everything that happens in the launcher goes through here, then is sent
// live to the UI (SSE) and written to launcher.log.
import fs from "node:fs";

export type Level = "info" | "ok" | "warn" | "error";
export type StepStatus = "idle" | "ok" | "todo" | "running" | "error" | "skip";

export type LauncherEvent =
  | { type: "log"; level: Level; msg: string; t: number; src?: string }
  | { type: "step"; id: string; status: StepStatus; detail: string; progress?: number; actions?: string[] }
  | { type: "game"; state: "stopped" | "starting" | "running"; pid?: number; detail?: string }
  | { type: "gamelog"; line: string; t: number }
  | { type: "account"; username: string | null }
  | { type: "server"; online: boolean; latency?: number }
  | { type: "busy"; busy: boolean; label?: string };

type Listener = (ev: LauncherEvent) => void;

const listeners = new Set<Listener>();
const history: LauncherEvent[] = [];
const HISTORY_MAX = 600;
let logFile: string | null = null;

export function setLogFile(p: string) {
  logFile = p;
  // Keep the previous session: after a crash, that's usually the one you want to read.
  try { if (fs.existsSync(p)) fs.renameSync(p, p.replace(/\.log$/, ".prev.log")); } catch {}
  try { fs.writeFileSync(p, `=== launcher started ${new Date().toISOString()} ===\n`); } catch {}
}

export function emit(ev: LauncherEvent) {
  if (ev.type === "log" || ev.type === "gamelog") {
    history.push(ev);
    if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
  }
  if (ev.type === "log" && logFile) {
    const line = `${new Date(ev.t).toISOString().slice(11, 19)} ${ev.level.toUpperCase().padEnd(5)} ${ev.src ? `[${ev.src}] ` : ""}${ev.msg}\n`;
    try { fs.appendFileSync(logFile, line); } catch {}
  }
  for (const l of listeners) {
    try { l(ev); } catch {}
  }
}

export function on(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function backlog(): LauncherEvent[] {
  return history.slice();
}

export function listenerCount() {
  return listeners.size;
}

const mk = (level: Level) => (msg: string, src?: string) => emit({ type: "log", level, msg, t: Date.now(), src });
export const log = { info: mk("info"), ok: mk("ok"), warn: mk("warn"), error: mk("error") };
