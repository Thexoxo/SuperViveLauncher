// Step 5 — UE4SS and the Revive mods.
//
// UE4SS loads into the game through a dwmapi.dll placed next to the executable ("proxy DLL"):
// the game thinks it loads the real Windows dwmapi and loads UE4SS along the way. This is
// UE4SS's standard method, and the only one that works under Wine/Proton (with dwmapi=n,b).
// The original Windows launcher ALSO injects the DLL with CreateRemoteThread; we skip that:
// it is redundant with the proxy, impossible on Linux, and typically flagged by antivirus.
//
// The LokiRevive mods (auto-login, match hosting, chat, labels) are Lua scripts loaded by a
// main.lua that dofile()s their absolute paths — as seen by the game, so Z:\... under Wine.
import fs from "node:fs";
import path from "node:path";
import { toGamePath, win64Dir } from "../platform.ts";
import { IS_WIN } from "../platform.ts";
import { log } from "../bus.ts";
import { fetchFile, fetchText, packageDirFor } from "../remote.ts";
import { extractZip } from "../transfer.ts";
import { StepError, type Step } from "./core.ts";

const MODS = ["auto-login.lua", "match-host.lua", "chat.lua", "labels.lua"];

function paths(gameDir: string) {
  const w = win64Dir(gameDir);
  const ue = path.join(w, "ue4ss");
  const mod = path.join(ue, "Mods", "LokiRevive");
  return { w, ue, dll: path.join(ue, "UE4SS.dll"), proxyDll: path.join(w, "dwmapi.dll"),
           mod, scripts: path.join(mod, "Scripts"), modsTxt: path.join(ue, "Mods", "mods.txt") };
}

export const ue4ssStep: Step = {
  id: "ue4ss",
  title: "UE4SS + Revive mods",

  async check(c) {
    if (!c.gameDir) return { status: "idle", detail: "Waiting for the game files." };
    // Linux: the game code is encrypted page by page and preloader.dll only decrypts a page
    // when the game executes it. UE4SS's signature scanner reads pages that are still locked
    // (PAGE_NOACCESS) -> access violation -> "Dumping failed". Measured on 2026-12-14:
    // ~67 MB of the 121 MB .text stay locked permanently. The game works without UE4SS
    // (login, menu, match verified); we lose chat.lua, labels.lua and match-host.lua.
    if (!IS_WIN && !c.s.linuxUe4ss) {
      return { status: "skip", detail: "Disabled on Linux: UE4SS crashes under Proton because of the game's protection. The game works without it (login and matches OK)." };
    }
    const p = paths(c.gameDir);
    const miss: string[] = [];
    if (!fs.existsSync(p.dll) || !fs.existsSync(p.proxyDll)) miss.push("UE4SS");
    if (MODS.some((m) => !fs.existsSync(path.join(p.scripts, m))) || !fs.existsSync(path.join(p.scripts, "main.lua"))) miss.push("mods LokiRevive");
    let txt = ""; try { txt = fs.readFileSync(p.modsTxt, "utf8"); } catch {}
    if (!/LokiRevive\s*:\s*1/.test(txt)) miss.push("activation");
    if (!miss.length) return { status: "ok", detail: "UE4SS loaded via dwmapi.dll · auto-login, match host, chat, labels" };
    return { status: "todo", detail: `To install: ${miss.join(", ")}` };
  },

  async run(c, progress) {
    if (!c.gameDir) throw new StepError("The game files are needed first.");
    const p = paths(c.gameDir);
    const pkg = packageDirFor(c.gameDir);

    if (!fs.existsSync(p.dll) || !fs.existsSync(p.proxyDll)) {
      progress(-1, "Installing UE4SS…");
      const zip = await fetchFile("ue4ss-loki.zip", { binary: true, packageDir: pkg, timeoutMs: 60000 });
      const n = await extractZip(zip.path, p.w);
      log.ok(`UE4SS installed (${n} files) · sha256 ${zip.sha256.slice(0, 12)}`, "ue4ss");
    }

    // Scripts are re-synced on every run: they change on the server side.
    fs.mkdirSync(p.scripts, { recursive: true });
    for (const m of MODS) {
      try {
        fs.writeFileSync(path.join(p.scripts, m), await fetchText(m, pkg), "utf8");
      } catch (e: any) {
        log.warn(`${m} unavailable: ${e.message}`, "ue4ss");
      }
    }
    const hook = (tag: string, file: string) =>
      `-- ${tag}\r\ndofile("${toGamePath(path.join(p.scripts, file)).replaceAll("\\", "\\\\")}")\r\n`;
    fs.writeFileSync(path.join(p.scripts, "main.lua"),
      hook("loki-autologin-hook", "auto-login.lua") + "\r\n" +
      hook("loki-matchhost-hook", "match-host.lua") + "\r\n" +
      hook("loki-chat-bridge", "chat.lua") + "\r\n" +
      hook("loki-labels", "labels.lua"), "utf8");

    let txt = ""; try { txt = fs.readFileSync(p.modsTxt, "utf8"); } catch {}
    txt = txt.replace(/LokiDump\s*:\s*1/, "LokiDump : 0");      // dump module, useless in game
    if (!/LokiRevive\s*:\s*1/.test(txt)) txt = txt.replace(/\s*$/, "") + "\r\nLokiRevive : 1\r\n";
    fs.mkdirSync(path.dirname(p.modsTxt), { recursive: true });
    fs.writeFileSync(p.modsTxt, txt, "utf8");
    fs.writeFileSync(path.join(p.mod, "enabled.txt"), "");
    log.ok("LokiRevive mods synced and enabled", "ue4ss");
  },
};
