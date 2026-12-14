// Step 6 — Zandy ID account. A real form in the launcher, instead of the web popup + the
// listener daemon + the ticket relay. Same routes as the original script's "headless" mode:
// /zandy-id/register then /zandy-id/activate.
//
// Result: two files in the revive folder, read by the game and the proxy:
//   account-inject.lua  → read by the auto-login mod when the game starts (LOKI_INJECT)
//   account.json        → read by the proxy (user_id, token) — WITHOUT the password
import fs from "node:fs";
import path from "node:path";
import { load, save } from "../settings.ts";
import { launcherDir } from "../platform.ts";
import { emit, log } from "../bus.ts";
import { postJson } from "../remote.ts";
import { StepError, type Ctx, type Step } from "./core.ts";

interface Auth { username: string; userId: string; namespace: string; accessToken: string; refreshToken: string; at: number }

let session: { username: string; password: string } | null = null;   // password kept in memory only

// The account is stored in the launcher folder, then copied into the game's revive folder
// at play time. On Linux the Wine prefix may not exist yet when signing in: we never write
// into it before it is created.
const store = () => path.join(launcherDir(), "account");
const files = (_c?: Ctx) => ({ lua: path.join(store(), "account-inject.lua"), json: path.join(store(), "account.json") });
const gameFiles = (c: Ctx) => ({ lua: path.join(c.revive, "account-inject.lua"), json: path.join(c.revive, "account.json") });

/** Copies the account where the auto-login mod and the proxy read it. Called right before playing. */
export function installAccount(c: Ctx) {
  const src = files(), dst = gameFiles(c);
  if (!fs.existsSync(src.json)) throw new StepError("Sign in first.", ["login"]);
  fs.mkdirSync(c.revive, { recursive: true });
  fs.copyFileSync(src.lua, dst.lua);
  fs.copyFileSync(src.json, dst.json);
  for (const f of [dst.lua, dst.json]) { try { fs.chmodSync(f, 0o600); } catch {} }
}

const luaQuote = (s: string) =>
  '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';

export function readAccount(c: Ctx): Auth | null {
  try {
    const a = JSON.parse(fs.readFileSync(files(c).json, "utf8"));
    if (!a.user_id || !a.username) return null;
    return { username: a.username, userId: a.user_id, namespace: a.namespace || "", accessToken: a.access_token || "",
             refreshToken: a.refresh_token || "", at: a.at || 0 };
  } catch { return null; }
}

function writeAccount(c: Ctx, username: string, password: string, r: any) {
  fs.mkdirSync(store(), { recursive: true });
  const f = files(c);
  const lua = [
    "-- Written by the SUPERVIVE Revive launcher: Zandy ID account for auto-login.",
    "LOKI_INJECT = {",
    `  username      = ${luaQuote(username)},`,
    `  password      = ${luaQuote(password)},`,
    `  access_token  = ${luaQuote(String(r.access_token || ""))},`,
    `  refresh_token = ${luaQuote(String(r.refresh_token || ""))},`,
    `  user_id       = ${luaQuote(String(r.account?.userId || ""))},`,
    `  namespace     = ${luaQuote(String(r.account?.namespace || ""))},`,
    `  platform_id   = "steam",`,
    "}",
  ].join("\r\n");
  fs.writeFileSync(f.lua, lua, { encoding: "utf8", mode: 0o600 });
  fs.writeFileSync(f.json, JSON.stringify({
    username, user_id: r.account?.userId, namespace: r.account?.namespace,
    access_token: r.access_token, refresh_token: r.refresh_token,
    display_name: r.account?.displayName || username, device: c.device, at: Date.now(),
  }, null, 2), { mode: 0o600 });
}

/** Sign in (or register, then sign in). Throws a readable error on failure. */
export async function signIn(c: Ctx, mode: "login" | "register", username: string, password: string, remember: boolean) {
  username = username.trim();
  if (!/^[A-Za-z0-9_.-]{3,24}$/.test(username)) throw new StepError("Username: 3 to 24 characters, letters, digits, . _ -");
  if (password.length < 4) throw new StepError("Password too short.");

  if (mode === "register") {
    try {
      await postJson("/zandy-id/register", { username, password, displayName: username });
      log.ok(`account ${username} created`, "account");
    } catch (e: any) {
      if (e.status && e.status < 500 && /exist|taken|already|pris/i.test(e.message)) {
        throw new StepError("This username is already taken. Pick another one, or sign in if it is yours.");
      }
      throw new StepError(`Could not create the account: ${e.message}`);
    }
  }

  let r: any;
  try {
    r = await postJson("/zandy-id/activate", { username, password, device: c.device });
  } catch (e: any) {
    if (e.status === 401 || e.status === 403 || /password|invalid|incorrect/i.test(e.message)) {
      throw new StepError("Wrong username or password.");
    }
    throw new StepError(`Could not sign in: ${e.message}`);
  }
  if (!r?.ok || !r?.account?.userId) throw new StepError("The server refused the sign-in.");

  writeAccount(c, username, password, r);
  session = { username, password };
  save({ username, remember, password: remember ? password : "" });
  emit({ type: "account", username });
  log.ok(`signed in: ${username} (${r.account.userId})`, "account");
}

export function signOut(c: Ctx) {
  const f = files(c), g = gameFiles(c);
  for (const p of [f.lua, f.json, g.lua, g.json]) fs.rmSync(p, { force: true });
  session = null;
  save({ password: "", remember: false });
  emit({ type: "account", username: null });
  log.info("signed out", "account");
}

/** Before each match: renews the tokens if we have what it takes. */
export async function refreshBeforePlay(c: Ctx) {
  const s = load();
  const creds = session ?? (s.remember && s.username && s.password ? { username: s.username, password: s.password } : null);
  if (creds) {
    await signIn(c, "login", creds.username, creds.password, s.remember);
    return;
  }
  const a = readAccount(c);
  if (!a) throw new StepError("Sign in first.", ["login"]);
  if (Date.now() - a.at > 20 * 3600 * 1000) {
    throw new StepError("Your session is more than 20 h old: sign in again to renew it.", ["login"]);
  }
}

export const accountStep: Step = {
  id: "account",
  title: "Zandy ID account",

  async check(c) {
    const a = readAccount(c);
    if (!a || !fs.existsSync(files(c).lua)) return { status: "todo", detail: "Sign in or create an account (no Steam needed).", actions: ["login"] };
    return { status: "ok", detail: `${a.username} · ${a.userId}` };
  },

  async run(c) {
    if (!readAccount(c)) throw new StepError("Sign in first.", ["login"]);
  },
};
