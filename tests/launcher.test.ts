// Launcher tests. Everything runs in a temporary folder: the real settings, the real
// prefix and the real game are never touched.
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "svr-launcher-test-"));
process.env.XDG_DATA_HOME = TMP;     // BEFORE any launcher import

const { flags } = await import("../src/orchestrator.ts");
const { toGamePath, resolveGameDir, EXE_REL, IS_WIN } = await import("../src/platform.ts");
const { extractZip } = await import("../src/transfer.ts");
const settings = await import("../src/settings.ts");

afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

// ------------------------------------------------------------------ flags

// Copied from the launch-zandy-inject.ps1 script (SUPERVIVE-Revive-Full-2.0.4 package).
const ZANDY = "-abIamServerUrl iam,-abPlatformServerUrl platform,-abChatServerUrl chat,-abBasicServerUrl basic,-abCloudStorageServerUrl binary,-abGameProfileServerUrl soc-profile,-abGroupServerUrl group,-abStatisticServerUrl statistic,-abQosManagerServerUrl qosm,-abLeaderboardServerUrl leaderboard,-abGameTelemetryServerUrl game-telemetry,-abAgreementServerUrl agreement,-abCloudSaveServerUrl cloudsave,-abAchievementServerUrl achievement,-abSessionBrowserServerUrl sessionbrowser,-abUGCServerUrl ugc,-abInventoryServerUrl inventory,-abSeasonPassServerUrl seasonpass,-abReportingServerUrl reporting,-abSessionServerUrl session,-abMatchmakingV2ServerUrl match2,-abGDPRServerUrl gdpr,-abAMSServerUrl ams,-abSocialServerUrl social,-abMatchmakingServerUrl matchmaking,-abLoginServerUrl login,-abLoginQueueServerUrl login-queue,-abConfigServerUrl config,-abChallengeServerUrl challenge"
  .split(",").map((x) => x.split(" "));

function fakeCtx(over: Partial<ReturnType<typeof settings.load>> = {}) {
  const s = { ...settings.load(), server: "https://loki.failure.fail", windowed: true, resX: 1280, resY: 720, netLogs: false, ...over };
  return { s, rt: { kind: "umu", bin: "umu-run" }, gameDir: "/g", revive: "/r", device: "pc-test" } as any;
}

test("the 29 service URLs match the original Windows launcher", () => {
  const f = flags(fakeCtx(), "TOKEN");
  for (const [flag, p] of ZANDY) {
    const i = f.indexOf(flag);
    expect(i, `${flag} manquant`).toBeGreaterThan(-1);
    expect(f[i + 1]).toBe(`https://loki.failure.fail/${p}`);
  }
  const mine = f.filter((x) => /^-ab\w+ServerUrl$/.test(x));
  expect(mine.length).toBe(ZANDY.length + 1);          // + the lobby over wss://
});

test("the lobby uses wss:// and follows the chosen server", () => {
  const f = flags(fakeCtx({ server: "http://192.168.1.20:24970" }), "T");
  expect(f[f.indexOf("-abLobbyServerUrl") + 1]).toBe("ws://192.168.1.20:24970/lobby");
  expect(f[f.indexOf("-abBaseUrl") + 1]).toBe("http://192.168.1.20:24970");
});

test("base flags: no Steam, through the proxy, auth token passed", () => {
  const f = flags(fakeCtx(), "abc.def");
  for (const x of ["-nosteam", "-AccelbyteLauncher", "-SkipVersionCheck", "-httpproxy=127.0.0.1:24972", "-AccelbyteEnv=TCProduction", "--AB_AUTH_CODE=abc.def", "-dx11", "-windowed"])
    expect(f).toContain(x);
  expect(f.some((x) => x.startsWith("-LogCmds"))).toBe(false);
  expect(flags(fakeCtx({ netLogs: true, windowed: false }), "t")).toContain("-fullscreen");
  expect(flags(fakeCtx({ netLogs: true }), "t").some((x) => x.startsWith("-LogCmds="))).toBe(true);
});

// ------------------------------------------------------------------ paths

test.skipIf(IS_WIN)("a Linux path becomes Z:\\... for the game under Wine", () => {
  expect(toGamePath("/home/x/Games/SUPERVIVE/a.lua")).toBe("Z:\\home\\x\\Games\\SUPERVIVE\\a.lua");
});

test("the game folder is found whatever form is given", () => {
  const root = path.join(TMP, "games");
  const game = path.join(root, "SUPERVIVE-Revive", "SUPERVIVE");
  fs.mkdirSync(path.dirname(path.join(game, EXE_REL)), { recursive: true });
  fs.writeFileSync(path.join(game, EXE_REL), "");
  expect(resolveGameDir(game)).toBe(game);
  expect(resolveGameDir(path.join(root, "SUPERVIVE-Revive"))).toBe(game);
  expect(resolveGameDir(root)).toBe(game);
  expect(resolveGameDir(path.join(TMP, "nope"))).toBeNull();
});

// ------------------------------------------------------------------ zip

/** Tiny ZIP writer (deflate) to build test archives. */
function makeZip(entries: [string, string][]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let off = 0;
  for (const [name, text] of entries) {
    const data = Buffer.from(text), comp = zlib.deflateRawSync(data), nm = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nm, comp); centrals.push(ch, nm);
    off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test("ZIP extraction: tree and content restored", async () => {
  const z = path.join(TMP, "ok.zip");
  fs.writeFileSync(z, makeZip([["dwmapi.dll", "proxy"], ["ue4ss/UE4SS.dll", "x".repeat(5000)], ["ue4ss/Mods/mods.txt", "LokiDump : 1\n"]]));
  const dest = path.join(TMP, "out");
  const n = await extractZip(z, dest);
  expect(n).toBe(3);
  expect(fs.readFileSync(path.join(dest, "ue4ss/UE4SS.dll"), "utf8").length).toBe(5000);
  expect(fs.readFileSync(path.join(dest, "ue4ss/Mods/mods.txt"), "utf8")).toBe("LokiDump : 1\n");
});

test("ZIP extraction: rejects a path escaping the folder (zip slip)", async () => {
  const z = path.join(TMP, "evil.zip");
  fs.writeFileSync(z, makeZip([["../../evil.txt", "pwned"]]));
  const dest = path.join(TMP, "out2");
  // yauzl already rejects these names; our extra guard must never let one through.
  await expect(extractZip(z, dest)).rejects.toThrow();
  expect(fs.existsSync(path.join(TMP, "evil.txt"))).toBe(false);
});

// ------------------------------------------------------------------ local server

let srv: any, base = "", TOKEN = "";
beforeAll(async () => {
  const m = await import("../src/server.ts");
  srv = m.startServer(); TOKEN = m.TOKEN; base = `http://127.0.0.1:${srv.port}`;
});
afterAll(() => srv?.stop(true));

test("the API rejects any request without the token", async () => {
  expect((await fetch(`${base}/api/state`)).status).toBe(401);
  expect((await fetch(`${base}/api/play`, { method: "POST" })).status).toBe(401);
  expect((await fetch(`${base}/api/state`, { headers: { "x-launcher-token": "faux" } })).status).toBe(401);
});

test("the API rejects a foreign Host header (DNS rebinding)", async () => {
  const r = await fetch(`${base}/api/state`, { headers: { "x-launcher-token": TOKEN, host: "evil.example:80" } });
  expect(r.status).toBe(403);
});

test("with the token: state is readable, without the password", async () => {
  const r = await fetch(`${base}/api/state`, { headers: { "x-launcher-token": TOKEN } });
  expect(r.status).toBe(200);
  const s = await r.json();
  expect(s.steps.map((x: any) => x.id)).toEqual(["runtime", "game", "prereqs", "config", "ue4ss", "account", "proxy"]);
  expect("password" in s.settings).toBe(false);
});

test("the page and its assets are served (and the page is text)", async () => {
  const html = await (await fetch(`${base}/`)).text();
  expect(html).toContain('id="btnMain"');
  expect((await fetch(`${base}/app.js`)).headers.get("content-type")).toContain("javascript");
  expect((await (await fetch(`${base}/app.css`)).text()).length).toBeGreaterThan(1000);
});

// ---------------------------------------------------------------- download resume
// Real bug from 2026-12-14: resuming restarted from zero and overwrote the partial file.
import { download } from "../src/transfer.ts";

describe("download resume", () => {
  const data = new Uint8Array(300_000).map((_, i) => (i * 7 + 3) & 255);
  const serve = (honorRange: boolean) => Bun.serve({
    port: 0,
    fetch(req) {
      const m = req.headers.get("range")?.match(/bytes=(\d+)-/);
      if (honorRange && m) {
        const s = Number(m[1]);
        if (s >= data.length) return new Response(null, { status: 416 });
        return new Response(data.slice(s), { status: 206, headers: { "content-range": `bytes ${s}-${data.length - 1}/${data.length}` } });
      }
      return new Response(data);
    },
  });

  for (const honor of [true, false]) {
    test(honor ? "server honoring Range: the rest is appended" : "server ignoring Range: nothing is lost", async () => {
      const srv = serve(honor);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "svl-dl-"));
      const dest = path.join(dir, "x.zip");
      fs.writeFileSync(dest + ".part", data.slice(0, 123_457));          // already 123,457 bytes
      await download(`http://127.0.0.1:${srv.port}/x.zip`, dest, () => {});
      srv.stop(true);
      expect(Buffer.compare(fs.readFileSync(dest), Buffer.from(data))).toBe(0);
      expect(fs.existsSync(dest + ".part")).toBe(false);
    });
  }

  test("file already complete (416): simple rename", async () => {
    const srv = serve(true);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "svl-dl-"));
    const dest = path.join(dir, "x.zip");
    fs.writeFileSync(dest + ".part", data);
    await download(`http://127.0.0.1:${srv.port}/x.zip`, dest, () => {});
    srv.stop(true);
    expect(fs.readFileSync(dest).length).toBe(data.length);
  });
});
