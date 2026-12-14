// Step 1 — Runtime. Nothing to do on Windows. On Linux we need something to run a .exe:
// umu-run (Proton without Steam) preferably, otherwise wine.
import fs from "node:fs";
import path from "node:path";
import { IS_WIN, APP_ID, prefixReady, launcherDir, detectRuntime, run as runCmd } from "../platform.ts";
import { log } from "../bus.ts";
import { StepError, type Step } from "./core.ts";

export const INSTALL_HELP =
  "Install umu-launcher: Arch/CachyOS \"sudo pacman -S umu-launcher\", Fedora \"sudo dnf install umu-launcher\", " +
  "Debian/Ubuntu: .deb package at github.com/Open-Wine-Components/umu-launcher/releases. Otherwise, wine works too.";

// umu-launcher as a "zipapp": a single Python file, installed without sudo into the launcher
// folder. Version and hash are pinned: we never run a file whose SHA-256 differs.
const UMU_VERSION = "1.4.4";
const UMU_URL = `https://github.com/Open-Wine-Components/umu-launcher/releases/download/${UMU_VERSION}/umu-launcher-${UMU_VERSION}-zipapp.tar`;
const UMU_SHA256 = "eb590691841f7fad3fc3ad8fd5db4ccb87849fe7948e62b28ece7a4ee48cc851";

export async function installUmu(progress: (p: number, d?: string) => void) {
  if (!Bun.which("python3")) throw new StepError(`python3 not found: cannot install umu automatically. ${INSTALL_HELP}`);
  if (!Bun.which("tar")) throw new StepError(`tar not found. ${INSTALL_HELP}`);
  progress(-1, `Downloading umu-launcher ${UMU_VERSION}…`);
  const r = await fetch(UMU_URL, { signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new StepError(`Could not download umu (HTTP ${r.status}). ${INSTALL_HELP}`);
  const buf = new Uint8Array(await r.arrayBuffer());
  const sha = new Bun.CryptoHasher("sha256").update(buf).digest("hex");
  if (sha !== UMU_SHA256) throw new StepError(`Downloaded umu rejected: unexpected hash (${sha.slice(0, 12)}…).`);
  const dir = launcherDir();
  const tarPath = path.join(dir, "umu.tar");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tarPath, buf);
  const x = await runCmd(["tar", "-xf", tarPath, "-C", dir]);
  fs.rmSync(tarPath, { force: true });
  if (x.code !== 0) throw new StepError(`Could not extract umu: ${x.err || x.out}`);
  fs.chmodSync(path.join(dir, "umu", "umu-run"), 0o755);
  log.ok(`umu-launcher ${UMU_VERSION} installed in ${path.join(dir, "umu")} · sha256 ${sha.slice(0, 12)}`, "runtime");
}

export function umuEnv(s: { prefix: string; protonPath: string }): Record<string, string> {
  const env: Record<string, string> = {
    WINEPREFIX: s.prefix,
    GAMEID: `umu-${APP_ID}`,     // applies known Proton fixes for SUPERVIVE
    STORE: "none",
  };
  if (s.protonPath) env.PROTONPATH = s.protonPath;
  return env;
}

export const runtimeStep: Step = {
  id: "runtime",
  title: "Game runtime",

  async check(c) {
    if (IS_WIN) return { status: "ok", detail: "Windows: the game runs natively." };
    if (c.rt.kind === "none") {
      return Bun.which("python3")
        ? { status: "todo", detail: "Proton is not installed yet: the launcher takes care of it (umu, then Proton ~500 MB)." }
        : { status: "error", detail: `Neither umu-run nor wine found, and no python3 to install umu. ${INSTALL_HELP}` };
    }
    const name = c.rt.kind === "umu" ? `umu-run (Proton without Steam)${c.s.protonPath ? ` · ${c.s.protonPath}` : " · UMU-Proton"}` : "wine";
    if (!prefixReady(c.s, c.rt)) return { status: "todo", detail: `${name} found. The Windows prefix still has to be created (first launch: Proton download, ~500 MB).` };
    return { status: "ok", detail: `${name} · prefix ready` };
  },

  async run(c, progress) {
    if (IS_WIN) return;
    if (c.rt.kind === "none") {
      await installUmu(progress);
      c.rt = detectRuntime(c.s.runtime);
      if (c.rt.kind === "none") throw new StepError(`umu installed but unusable. ${INSTALL_HELP}`);
    }
    if (c.rt.kind === "native" || prefixReady(c.s, c.rt)) return;
    fs.mkdirSync(c.s.prefix, { recursive: true });

    // umu-run with an empty executable creates the prefix then exits; wine goes through wineboot.
    const cmd = c.rt.kind === "umu" ? [c.rt.bin, ""] : [c.rt.bin, "wineboot", "-u"];
    const env = c.rt.kind === "umu" ? umuEnv(c.s) : { WINEPREFIX: c.s.prefix };
    log.info(`creating prefix: ${c.s.prefix}`, "runtime");
    progress(-1, "Creating the Windows prefix… (the first time downloads Proton, be patient)");

    const p = Bun.spawn(cmd, {
      env: { ...process.env, ...env, WINEDEBUG: "-all" } as Record<string, string>,
      stdout: "pipe", stderr: "pipe",
    });
    const pump = async (stream: ReadableStream<Uint8Array>) => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of stream) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.search(/[\r\n]/)) >= 0) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (!line) continue;
          const pct = line.match(/(\d{1,3}(?:\.\d+)?)%/);
          if (pct) progress(Math.min(1, Number(pct[1]) / 100), line.slice(0, 140));
          else log.info(line.slice(0, 220), "proton");
        }
      }
    };
    await Promise.all([pump(p.stdout), pump(p.stderr)]);
    const code = await p.exited;
    if (!prefixReady(c.s, c.rt)) throw new StepError(`prefix creation failed (code ${code}). Details in the log.`);
    log.ok("Windows prefix ready", "runtime");
  },
};
