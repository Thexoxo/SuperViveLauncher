// Local UI server: 127.0.0.1 only, random port.
//
// Security: this API can launch programs. Any web page open in your browser can send
// requests to 127.0.0.1, so it must not be able to do ANYTHING without the secret token,
// generated at every start and known only to the launcher window. We also check the
// Host header (against DNS rebinding).
import crypto from "node:crypto";
import { backlog, emit, listenerCount, on, log, type LauncherEvent } from "./bus.ts";
import { load, save, publicView } from "./settings.ts";
import { IS_WIN, detectRuntime, launcherDir, openInFileManager, pickFolder, defaultInstallDir, localAppData } from "./platform.ts";
import { ping } from "./remote.ts";
import { ctx } from "./steps/core.ts";
import { STEPS, refresh, runStep, prepare, play, stopGame, uploadLogs, gameRunning, isBusy } from "./orchestrator.ts";
import { signIn, signOut, readAccount } from "./steps/account.ts";
import { setGameDir, downloadGame, cancelDownload } from "./steps/game.ts";
import { report } from "./steps/core.ts";
import path from "node:path";

import html from "../ui/index.html" with { type: "text" };
import css from "../ui/app.css" with { type: "text" };
// @ts-ignore — imported as raw text, not as a module
import js from "../ui/app.js" with { type: "text" };

export const TOKEN = crypto.randomBytes(24).toString("base64url");
export const VERSION = "0.1.0";

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const fail = (e: any, status = 400) => json({ ok: false, error: e?.message || String(e), actions: e?.actions ?? [] }, status);

/** Runs a long task without blocking the request; the result arrives through the event stream. */
function background(fn: () => Promise<unknown>) {
  fn().catch((e) => log.error(e?.message || String(e)));
  return json({ ok: true, started: true });
}

function state() {
  const c = ctx();
  const a = readAccount(c);
  return {
    version: VERSION, platform: IS_WIN ? "windows" : "linux",
    runtime: c.rt.kind, settings: publicView(load()), device: c.device,
    gameDir: c.gameDir, account: a ? { username: a.username, userId: a.userId } : null,
    steps: STEPS.map((s) => ({ id: s.id, title: s.title })),
    busy: isBusy(), gameRunning: gameRunning(),
    paths: { launcher: launcherDir(), revive: c.revive, localAppData: localAppData(c.s, c.rt), installDefault: defaultInstallDir() },
  };
}

export function startServer() {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const host = req.headers.get("host") || "";
      if (host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}`) return new Response("host refused", { status: 403 });

      // --- page and assets (the token is passed in the window URL)
      if (url.pathname === "/") return new Response(html as unknown as string, { headers: { "content-type": "text/html; charset=utf-8" } });
      if (url.pathname === "/app.css") return new Response(css, { headers: { "content-type": "text/css; charset=utf-8" } });
      if (url.pathname === "/app.js") return new Response(js, { headers: { "content-type": "text/javascript; charset=utf-8" } });

      const token = req.headers.get("x-launcher-token") || url.searchParams.get("t");
      if (token !== TOKEN) return new Response("invalid token", { status: 401 });

      // --- live event stream
      if (url.pathname === "/api/events") {
        let off: (() => void) | null = null;
        let hb: ReturnType<typeof setInterval> | null = null;
        const stream = new ReadableStream({
          start(ctrl) {
            const enc = new TextEncoder();
            const send = (ev: LauncherEvent) => { try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch {} };
            for (const ev of backlog()) send(ev);
            off = on(send);
            hb = setInterval(() => { try { ctrl.enqueue(enc.encode(": ping\n\n")); } catch {} }, 15000);
            refresh();
            ping().then((p) => emit({ type: "server", ...p }));
          },
          cancel() { off?.(); if (hb) clearInterval(hb); },
        });
        req.signal.addEventListener("abort", () => { off?.(); if (hb) clearInterval(hb); });
        return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" } });
      }

      if (req.method === "GET" && url.pathname === "/api/state") return json(state());
      if (req.method === "GET" && url.pathname === "/api/ping") return json({ ok: true });
      if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

      let body: any = {};
      try { body = await req.json(); } catch {}
      const c = ctx();

      try {
        switch (url.pathname) {
          case "/api/refresh": await refresh(); return json({ ok: true });
          case "/api/prepare": return background(prepare);
          case "/api/play": return background(play);
          case "/api/stop-game": await stopGame(); return json({ ok: true });
          case "/api/step": return background(() => runStep(String(body.id)));

          case "/api/account":
            await signIn(c, body.mode === "register" ? "register" : "login", String(body.username || ""), String(body.password || ""), !!body.remember);
            refresh("account");
            return json({ ok: true });
          // One-click account: you just pick a username. The password is generated, kept on
          // this PC (0600 file) and visible in the Account tab to play elsewhere.
          case "/api/quick-account": {
            const pw = crypto.randomBytes(15).toString("base64url");
            await signIn(c, "register", String(body.username || ""), pw, true);
            refresh("account");
            return json({ ok: true });
          }
          case "/api/account-secret": {
            const s = load();
            return json({ ok: true, username: s.username, password: s.remember ? s.password : "" });
          }
          case "/api/logout": signOut(c); refresh("account"); return json({ ok: true });

          case "/api/settings": {
            const allowed = ["server", "gameDir", "prefix", "runtime", "protonPath", "windowed", "resX", "resY", "netLogs", "linuxUe4ss"] as const;
            const patch: any = {};
            for (const k of allowed) if (k in body) patch[k] = body[k];
            save(patch);
            refresh();
            ping().then((p) => emit({ type: "server", ...p }));
            return json({ ok: true, settings: publicView(load()) });
          }

          case "/api/pick-game": {
            const dir = body.path ? String(body.path) : await pickFolder("Choose the SUPERVIVE folder (the one that contains Loki)");
            if (!dir) return json({ ok: false, error: "no folder selected", needManual: !body.path });
            setGameDir(dir);
            refresh();
            return json({ ok: true });
          }
          case "/api/pick-install": {
            const dir = await pickFolder("Where to install SUPERVIVE? (~31 GB free needed during install)");
            return json({ ok: !!dir, path: dir });
          }
          case "/api/download": {
            const dir = String(body.dir || path.join(defaultInstallDir()));
            return background(async () => {
              report("game", { status: "running", detail: "Preparing download…" }, -1);
              try {
                await downloadGame(dir, (p, d) => report("game", { status: "running", detail: d ?? "…" }, p));
              } catch (e: any) {
                report("game", { status: "error", detail: e.message, actions: ["download", "pick"] });
                throw e;
              }
              refresh();
            });
          }
          case "/api/cancel-download": cancelDownload(); return json({ ok: true });

          case "/api/upload-logs": return json({ ok: true, sent: await uploadLogs() });
          case "/api/open": {
            const which = String(body.which);
            const p = which === "game" ? c.gameDir : which === "logs" ? path.join(localAppData(c.s, c.rt), "SUPERVIVE", "Saved", "Logs")
              : which === "revive" ? c.revive : launcherDir();
            if (p) openInFileManager(p);
            return json({ ok: true });
          }
          case "/api/quit":
            setTimeout(() => process.emit("SIGTERM" as any), 150);
            return json({ ok: true });
        }
      } catch (e: any) {
        return fail(e);
      }
      return new Response("not found", { status: 404 });
    },
  });
  return server;
}

export const uiClients = () => listenerCount();
export { detectRuntime };
