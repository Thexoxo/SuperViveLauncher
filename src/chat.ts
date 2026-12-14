// Chat bridge — a port of the original chat-daemon.ps1, so it also works on Linux.
//
// Lua (in the game) has no sockets, so the chat.lua mod exchanges through files:
//   in.jsonl   launcher → game: one JSON message per line (the mod keeps its offset)
//   out.jsonl  game → launcher: one outgoing JSON message per line
//   me.json    game → launcher: the local player's AccelByte userId
// The launcher polls /loki-chat/poll every second and posts what the game wrote.
import fs from "node:fs";
import path from "node:path";
import { load } from "./settings.ts";
import { log } from "./bus.ts";

let timer: ReturnType<typeof setInterval> | null = null;

export function startChatBridge(reviveDir: string, fallbackUserId: string) {
  stopChatBridge();
  const dir = path.join(reviveDir, "chat");
  fs.mkdirSync(dir, { recursive: true });
  const inFile = path.join(dir, "in.jsonl");
  const outFile = path.join(dir, "out.jsonl");
  const meFile = path.join(dir, "me.json");
  const stateFile = path.join(dir, "daemon-state.json");

  let since = 0, outOffset = 0;
  try { ({ since = 0, outOffset = 0 } = JSON.parse(fs.readFileSync(stateFile, "utf8"))); } catch {}
  const saveState = () => { try { fs.writeFileSync(stateFile, JSON.stringify({ since, outOffset })); } catch {} };

  const userId = () => {
    try { const me = JSON.parse(fs.readFileSync(meFile, "utf8")); if (me.userId) return String(me.userId); } catch {}
    return fallbackUserId;
  };
  const call = async (p: string, method = "GET", body?: unknown) => {
    const headers: Record<string, string> = { accept: "application/json" };
    const uid = userId();
    if (uid) headers["X-Loki-Chat-User"] = uid;
    if (body !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(load().server + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json() as Promise<any>;
  };

  const convByType = new Map<string, string>();
  let busy = false;

  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      // 1) receive
      const res = await call(`/loki-chat/poll?since=${since}`).catch(() => null);
      if (res) {
        if (Array.isArray(res.Conversations)) {
          convByType.clear();
          for (const c of res.Conversations) if (!convByType.has(c.ConversationType)) convByType.set(c.ConversationType, c.ConversationId);
        }
        const self = userId();
        const lines: string[] = [];
        for (const m of res.Messages ?? []) {
          if (Number(m.Seq) > since) since = Number(m.Seq);
          if (self && String(m.AuthorId) === self) continue;          // the game already shows what we send
          lines.push(JSON.stringify({
            MessageId: String(m.MessageId ?? ""), ConversationId: String(m.ConversationId ?? ""),
            ConversationType: String(m.ConversationType ?? ""), MessageType: String(m.MessageType ?? ""),
            AuthorId: String(m.AuthorId ?? ""), AuthorName: String(m.AuthorName ?? ""),
            MessageKey: String(m.MessageKey ?? ""), Content: String(m.Content ?? ""), Seq: Number(m.Seq ?? 0),
          }));
          log.info(`💬 ${m.AuthorName ?? "?"}: ${String(m.Content ?? "").slice(0, 120)}`, "chat");
        }
        if (lines.length) fs.appendFileSync(inFile, lines.join("\r\n") + "\r\n", "utf8");
        if (!res.Messages?.length && Number(res.Seq) > since) since = Number(res.Seq);
      }

      // 2) send: complete lines only (never split a message in two)
      if (fs.existsSync(outFile)) {
        const size = fs.statSync(outFile).size;
        if (size < outOffset) outOffset = 0;                         // file was replaced
        if (size > outOffset) {
          const fd = fs.openSync(outFile, "r");
          const buf = Buffer.alloc(size - outOffset);
          fs.readSync(fd, buf, 0, buf.length, outOffset);
          fs.closeSync(fd);
          const text = buf.toString("utf8");
          const end = text.lastIndexOf("\n");
          if (end >= 0) {
            for (const line of text.slice(0, end).split(/\r?\n/)) {
              if (line.trim().length < 3) continue;
              let msg: any; try { msg = JSON.parse(line); } catch { continue; }
              let conv = String(msg.conversationId || "");
              if (!conv) for (const t of ["Team", "Party", "DirectMessage"]) if (convByType.has(t)) { conv = convByType.get(t)!; break; }
              if (!conv) { log.warn(`message ignored (no conversation): ${msg.content}`, "chat"); continue; }
              await call(`/loki-chat/conversations/${encodeURIComponent(conv)}/messages`, "POST", { content: String(msg.content ?? "") })
                .then(() => log.info(`💬 me: ${String(msg.content).slice(0, 120)}`, "chat"))
                .catch((e) => log.warn(`send failed: ${e.message}`, "chat"));
            }
            outOffset += Buffer.byteLength(text.slice(0, end + 1), "utf8");
          }
        }
      }
      saveState();
    } finally { busy = false; }
  };

  timer = setInterval(tick, 1000);
  log.info("chat bridge active", "chat");
}

export function stopChatBridge() {
  if (timer) { clearInterval(timer); timer = null; }
}
