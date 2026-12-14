// Contract shared by every step.
//   check(): reports where we stand without changing anything. Called often, must be fast.
//   run():   does the work. Must be safe to run again (idempotent).
import type { StepStatus } from "../bus.ts";
import { emit } from "../bus.ts";
import { load, deviceId, type Settings } from "../settings.ts";
import { detectRuntime, findGameDir, reviveDir, prefixReady, type Runtime } from "../platform.ts";

export interface StepResult { status: StepStatus; detail: string; actions?: string[] }

export interface Ctx {
  s: Settings;
  rt: Runtime;
  gameDir: string | null;
  revive: string;
  device: string;
}

export interface Step {
  id: string;
  title: string;
  check(c: Ctx): Promise<StepResult>;
  run?(c: Ctx, progress: (p: number, detail?: string) => void): Promise<void>;
}

export function ctx(): Ctx {
  const s = load();
  const rt = detectRuntime(s.runtime);
  const revive = reviveDir(s, rt);
  return { s, rt, gameDir: findGameDir(s), revive, device: deviceId(revive, prefixReady(s, rt)) };
}

export class StepError extends Error {
  constructor(msg: string, public actions: string[] = []) { super(msg); }
}

export function report(id: string, r: StepResult, progress?: number) {
  emit({ type: "step", id, status: r.status, detail: r.detail, actions: r.actions, progress });
}
