// Builds both executables from any machine (Linux included):
//   dist/SuperViveRevive-Launcher-linux-x64
//   dist/SuperViveRevive-Launcher.exe
import { VERSION } from "./src/server.ts";

const targets = [
  { target: "bun-linux-x64", out: "dist/SuperViveRevive-Launcher-linux-x64", win: false },
  { target: "bun-windows-x64", out: "dist/SuperViveRevive-Launcher.exe", win: true },
];
const only = process.argv[2];

for (const t of targets) {
  if (only && !t.target.includes(only)) continue;
  const args = ["build", "--compile", "--minify", "--sourcemap=none", `--target=${t.target}`, "src/main.ts", "--outfile", t.out];
  if (t.win) args.push("--windows-hide-console");
  // Bun only writes exe metadata (title, version…) when compiling on Windows.
  if (t.win && process.platform === "win32") args.push("--windows-title=SUPERVIVE Revive", "--windows-publisher=SUPERVIVE Revive",
    `--windows-version=${VERSION}.0`, "--windows-description=SUPERVIVE Revive Launcher");
  const t0 = performance.now();
  const p = Bun.spawn([process.execPath, ...args], { stdout: "inherit", stderr: "inherit" });
  if ((await p.exited) !== 0) { console.error(`failed: ${t.target}`); process.exit(1); }
  const size = Bun.file(t.out).size;
  console.log(`✓ ${t.out}  ${(size / 1048576).toFixed(1)} MB  ${Math.round(performance.now() - t0)} ms`);
}
