# SUPERVIVE Revive Launcher

A one-click, cross-platform launcher for **SUPERVIVE Revive**, the community revival of SUPERVIVE 2.0.4.
It is a single executable with a game-launcher style UI: it installs the game, sets everything up and
starts it. No Steam, no command line, no PowerShell windows.

| Platform | File |
|---|---|
| Windows 10/11 | `SuperViveRevive-Launcher.exe` |
| Linux x64 | `SuperViveRevive-Launcher-linux-x64` |

> Fan project, not affiliated with Theorycraft Games. This repository contains no game files: the game
> package and the Revive scripts are downloaded from the Revive server at runtime.

## For players

One big button:

- **INSTALL** when the game is not found. The full package (15.4 GB) is downloaded from the Revive server and
  extracted. You can pause at any time; the download resumes where it stopped. "I already have the game"
  lets you pick an existing folder. An existing Steam copy is detected automatically.
- **PLAY** afterwards. On the very first click the launcher only asks for a **username**: a Zandy ID account
  is created with a generated password, stored on this PC (visible in the Account tab if you want to play
  elsewhere). Then the launcher prepares everything and starts the game.

Windows or Linux is detected automatically. Steam is never required.

### Linux

Nothing to install by hand. If neither `umu-run` nor `wine` is present, the launcher downloads
umu-launcher 1.4.4 (430 KB zipapp, SHA-256 pinned and verified) into `~/.local/share/supervive-revive/umu`.
umu then downloads Proton and its runtime (~500 MB) on first launch. Only `python3` and `tar` are needed,
which almost every distribution ships.

**UE4SS is disabled on Linux** (`WINEDLLOVERRIDES=dwmapi=b`). The game's code section is encrypted page by
page and `preloader.dll` only decrypts a page when the game executes it: about 67 MB of the 121 MB `.text`
stays `PAGE_NOACCESS`. UE4SS's signature scanner reads those pages and crashes ("Dumping failed").
Without UE4SS the game still signs in through `--AB_AUTH_CODE`: login, main menu and a match were verified
on 2026-12-14 under umu/Proton. What is lost: in-game chat bridge (`chat.lua`), labels (`labels.lua`) and
local match hosting (`match-host.lua`). The advanced setting "Load UE4SS" re-enables it for experiments.
`native/` holds the diagnostic `dwmapi.dll` proxy used to establish this.

## Steps

| Step | What it does |
|---|---|
| Game runtime | Linux: finds or installs umu (or wine) and creates the Wine prefix. Windows: nothing to do. |
| Game files | Finds the game folder, or downloads and extracts the package (resumable). |
| System prerequisites | Windows: VC++ runtime and a firewall rule for UDP 7777, in a single UAC prompt. |
| Engine configuration | Appends `EngineOverride-204.ini` / `GameOverride-204.ini` (marked, `.bak-revive` backup) and removes the unsigned test pak. |
| UE4SS + Revive mods | Windows: installs UE4SS (loaded through `dwmapi.dll`), syncs and enables the Lua mods. Skipped on Linux. |
| Zandy ID account | `/zandy-id/register` then `/zandy-id/activate`, writes `account-inject.lua`. |
| Local proxy | Runs `loki-proxy.mjs` on `127.0.0.1:24972` using the Bun runtime embedded in the launcher (`BUN_BE_BUN=1`). |

Every step has a read-only `check()` and an idempotent `run()`. Remote files (ini, Lua, proxy, UE4SS) come
from the server (`/_loki/file/`), then the local cache, then the package next to the game. The SHA-256 of
every file is written to the log.

Compared to the original Windows package, the launcher runs the proxy without a bundled `node.exe`,
replaces the PowerShell scripts and the listener daemon (the chat bridge is built in, `src/chat.ts`),
does not inject into the game process, and only uploads logs when you click the button in the Log tab.

## Security

- The UI is served on `127.0.0.1` on a random port. Every API call needs a random per-session token and
  foreign `Host` headers are rejected, so a web page opened elsewhere cannot drive the launcher.
- `settings.json` and `account-inject.lua` are written with mode `0600`.
- **Known limitation:** `account-inject.lua` contains the password in plain text because the auto-login mod
  reads it that way.
- **Known limitation:** scripts downloaded from the server are not signed. Trust relies on the server and HTTPS;
  the SHA-256 is logged but not checked against a signature. The umu download is the exception (pinned hash).

## Development

Requires [Bun](https://bun.sh) 1.4+.

```sh
bun install
bun run dev                    # bun src/main.ts, opens the window
bun src/main.ts --no-window    # prints the URL only
bun test
bun build.ts                   # both executables (cross-compiles from Linux)
bun build.ts linux             # just one
native/build.sh                # rebuild the diagnostic dwmapi.dll (clang + lld-link, no MinGW)
```

The Windows exe title/version/publisher metadata is only written when building on Windows (a Bun limitation).

## Still to verify

- Windows: does UE4SS load through `dwmapi.dll` alone? The original package also injects it at process start.
- Linux: why the UE4SS scan survives on Windows but not under Proton.
