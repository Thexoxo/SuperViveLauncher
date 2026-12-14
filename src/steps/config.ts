// Step 4 — Engine configuration. Appends the Engine.ini / Game.ini overrides served by the
// server (once, detected by a marker, with a backup of the original), and removes the
// unsigned test pak that prevents loading.
import fs from "node:fs";
import path from "node:path";
import { localAppData } from "../platform.ts";
import { log } from "../bus.ts";
import { fetchText, packageDirFor } from "../remote.ts";
import { StepError, type Ctx, type Step } from "./core.ts";

const FILES = [
  { ini: "Engine.ini", remote: "EngineOverride-204.ini", marker: "EngineOverride-204-marker" },
  { ini: "Game.ini", remote: "GameOverride-204.ini", marker: "GameOverride-204-marker" },
];

const cfgDir = (c: Ctx) => path.join(localAppData(c.s, c.rt), "SUPERVIVE", "Saved", "Config", "WindowsClient");
const testPak = (gameDir: string) => path.join(gameDir, "Loki", "Content", "Paks", "pakchunk99-WindowsClient_P.pak");

function hasMarker(file: string, marker: string) {
  try { return fs.readFileSync(file, "utf8").includes(marker); } catch { return false; }
}

export const configStep: Step = {
  id: "config",
  title: "Engine configuration",

  async check(c) {
    if (!c.gameDir) return { status: "idle", detail: "Waiting for the game files." };
    const dir = cfgDir(c);
    const missing = FILES.filter((f) => !hasMarker(path.join(dir, f.ini), f.marker)).map((f) => f.ini);
    const pak = fs.existsSync(testPak(c.gameDir));
    if (!missing.length && !pak) return { status: "ok", detail: "Engine.ini and Game.ini configured for Revive" };
    const parts = [...missing.map((m) => `${m} needs updating`), pak && "test pak to remove"].filter(Boolean);
    return { status: "todo", detail: parts.join(" · ") };
  },

  async run(c) {
    if (!c.gameDir) throw new StepError("The game files are needed first.");
    const dir = cfgDir(c);
    fs.mkdirSync(dir, { recursive: true });
    const pkg = packageDirFor(c.gameDir);
    for (const f of FILES) {
      const ini = path.join(dir, f.ini);
      if (hasMarker(ini, f.marker)) continue;
      const override = await fetchText(f.remote, pkg);
      if (fs.existsSync(ini)) fs.copyFileSync(ini, ini + ".bak-revive");
      fs.appendFileSync(ini, `\r\n; ${f.marker}\r\n${override.replace(/\r?\n/g, "\r\n")}`, "utf8");
      log.ok(`${f.ini}: Revive override added`, "config");
    }
    const pak = testPak(c.gameDir);
    if (fs.existsSync(pak)) {
      fs.rmSync(pak, { force: true });
      log.ok("unsigned test pak removed", "config");
    }
  },
};
