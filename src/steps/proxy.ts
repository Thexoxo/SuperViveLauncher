// Step 7 — The local proxy (loki-proxy.mjs, served by the Revive backend).
//
// The game is started with -httpproxy=127.0.0.1:24972. The proxy intercepts the dead
// Theorycraft/AccelByte hosts, terminates TLS with a local authority (added to THE GAME's
// cacert.pem, not to the system — which is why it also works under Wine) and forwards
// everything to the Revive backend, adding this PC's device id.
//
// It runs on the Bun runtime embedded in the launcher itself (BUN_BE_BUN=1): no need for
// the 87 MB node.exe shipped in the package.
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { Subprocess } from "bun";
import { localAppData } from "../platform.ts";
import { log } from "../bus.ts";
import { fetchFile, packageDirFor } from "../remote.ts";
import { StepError, type Step } from "./core.ts";

export const PROXY_PORT = 24972;
let child: Subprocess | null = null;

export function portOpen(port: number, host = "127.0.0.1", timeoutMs = 600): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v: boolean) => { s.destroy(); resolve(v); };
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
    s.setTimeout(timeoutMs, () => done(false));
  });
}

export function proxyRunning() { return !!child && child.exitCode === null; }

export function stopProxy() {
  if (child && child.exitCode === null) { child.kill(); log.info("proxy stopped", "proxy"); }
  child = null;
}

export const proxyStep: Step = {
  id: "proxy",
  title: "Local proxy",

  async check(c) {
    if (proxyRunning()) return { status: "ok", detail: `running on 127.0.0.1:${PROXY_PORT} → ${c.s.server}` };
    if (await portOpen(PROXY_PORT)) return { status: "ok", detail: `a proxy is already running on ${PROXY_PORT} (another launcher?) — it will be used as is` };
    return { status: "todo", detail: "Starts automatically when the game launches." };
  },

  async run(c, progress) {
    if (!c.gameDir) throw new StepError("The game files are needed first.");
    if (proxyRunning() || (await portOpen(PROXY_PORT))) return;
    progress(-1, "Starting the proxy…");

    const script = await fetchFile("loki-proxy.mjs", { packageDir: packageDirFor(c.gameDir) });
    const env: Record<string, string> = {
      ...(process.env as Record<string, string>),
      BUN_BE_BUN: "1",
      LOKI_PROXY_PORT: String(PROXY_PORT),
      LOKI_TARGET: c.s.server,
      LOKI_UPSTREAM: c.s.server,
      LOKI_CACERT_PATH: path.join(c.gameDir, "Loki", "Content", "Certificates", "cacert.pem"),
      LOKI_CERT_DIR: path.join(c.revive, "certs"),
      LOKI_PROXY_LOG: path.join(c.revive, "loki-proxy.log"),
      LOKI_DEVICE_ID: c.device,
      // On Linux, the proxy must write into the PREFIX's revive folder, the one the game reads.
      LOCALAPPDATA: localAppData(c.s, c.rt),
    };
    fs.mkdirSync(path.join(c.revive, "certs"), { recursive: true });

    child = Bun.spawn([process.execPath, script.path], { env, stdout: "pipe", stderr: "pipe" });
    const pump = async (stream: ReadableStream<Uint8Array>, warn: boolean) => {
      const dec = new TextDecoder();
      let buf = "";
      for await (const chunk of stream) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (line) (warn ? log.warn : log.info)(line.slice(0, 240), "proxy");
        }
      }
    };
    pump(child.stdout as ReadableStream<Uint8Array>, false);
    pump(child.stderr as ReadableStream<Uint8Array>, true);

    for (let i = 0; i < 40; i++) {
      if (await portOpen(PROXY_PORT)) {
        log.ok(`proxy ready on 127.0.0.1:${PROXY_PORT} (pid ${child.pid}) · sha256 ${script.sha256.slice(0, 12)}`, "proxy");
        return;
      }
      if (child.exitCode !== null) break;
      await Bun.sleep(200);
    }
    const code = child.exitCode;
    stopProxy();
    throw new StepError(`the proxy did not start${code !== null ? ` (code ${code})` : ""}. Details in the log.`);
  },
};
