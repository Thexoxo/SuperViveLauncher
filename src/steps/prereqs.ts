// Step 3 — Windows prerequisites: Visual C++ 2015-2022, DirectX/UE5 runtime, and the
// UDP 7777 firewall rule for hosting matches. Everything runs in ONE elevated script,
// so a single UAC prompt instead of three.
// On Linux, Proton already provides VC++ and DirectX: the step is skipped.
import fs from "node:fs";
import path from "node:path";
import { IS_WIN, run } from "../platform.ts";
import { launcherDir } from "../platform.ts";
import { log } from "../bus.ts";
import { packageDirFor } from "../remote.ts";
import { download } from "../transfer.ts";
import { StepError, type Step } from "./core.ts";

const RULE = "SUPERVIVE Revive Match Host (UDP 7777)";
const VC_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe";   // official Microsoft link
const sys32 = () => path.join(process.env.SystemRoot || "C:\\Windows", "System32");
const has = (dll: string) => fs.existsSync(path.join(sys32(), dll));

function missing() {
  return {
    vc: !has("vcruntime140_1.dll") || !has("msvcp140.dll"),
    dx: !has("XINPUT1_3.dll") || !has("X3DAudio1_7.dll") || !has("d3dx9_43.dll"),
  };
}

async function firewallRuleExists(): Promise<boolean> {
  const r = await run(["netsh", "advfirewall", "firewall", "show", "rule", `name=${RULE}`], { timeoutMs: 10000 });
  return r.code === 0 && r.out.includes("7777");
}

export const prereqStep: Step = {
  id: "prereqs",
  title: "System prerequisites",

  async check() {
    if (!IS_WIN) return { status: "skip", detail: "Provided by Proton (VC++, DirectX). Nothing to install." };
    const m = missing();
    const fw = await firewallRuleExists();
    const todo = [m.vc && "Visual C++ 2015-2022", m.dx && "DirectX / UE5", !fw && "UDP 7777 firewall rule"].filter(Boolean);
    if (!todo.length) return { status: "ok", detail: "VC++ · DirectX · UDP 7777 firewall" };
    return { status: "todo", detail: `To install: ${todo.join(", ")}. A Windows permission prompt will open once.` };
  },

  async run(c, progress) {
    if (!IS_WIN) return;
    const m = missing();
    const pkg = packageDirFor(c.gameDir);
    const lines: string[] = ["$ErrorActionPreference = 'Continue'"];

    if (m.vc) {
      let vc = pkg ? path.join(pkg, "prereqs", "vc_redist.x64.exe") : "";
      if (!vc || !fs.existsSync(vc)) {
        vc = path.join(launcherDir(), "files", "vc_redist.x64.exe");
        if (!fs.existsSync(vc)) {
          progress(-1, "Downloading Visual C++ from Microsoft…");
          await download(VC_URL, vc, () => {});
        }
      }
      lines.push(`Start-Process -FilePath '${vc}' -ArgumentList '/install','/passive','/norestart' -Wait`);
    }
    if (m.dx && c.gameDir) {
      const ue = path.join(c.gameDir, "Engine", "Extras", "Redist", "en-us", "UEPrereqSetup_x64.exe");
      if (fs.existsSync(ue)) lines.push(`Start-Process -FilePath '${ue}' -ArgumentList '/install','/passive','/norestart' -Wait`);
      else log.warn("UEPrereqSetup_x64.exe missing from the game: DirectX not installed automatically", "prereqs");
    }
    if (!(await firewallRuleExists())) {
      lines.push(`netsh advfirewall firewall delete rule name="${RULE}" | Out-Null`);
      lines.push(`netsh advfirewall firewall add rule name="${RULE}" dir=in action=allow protocol=UDP localport=7777 | Out-Null`);
    }
    if (lines.length === 1) return;

    const script = path.join(launcherDir(), "prereqs-elevated.ps1");
    fs.writeFileSync(script, lines.join("\r\n"), "utf8");
    progress(-1, "Accept the Windows permission prompt…");
    log.info("requesting elevation (UAC) for prerequisites", "prereqs");
    const r = await run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command",
      `try { Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','"${script}"'; exit 0 } catch { exit 5 }`]);
    if (r.code === 5) throw new StepError("Permission denied. Without it the game may not start and you will not be able to host matches.");
    const still = missing();
    if (still.vc) throw new StepError("Visual C++ could not be installed.");
    log.ok("prerequisites installed", "prereqs");
  },
};
