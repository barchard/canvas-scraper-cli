// Wraps the pkg-built executables so they open the desktop GUI when
// double-clicked, while still working as command-line tools.
//
//   node scripts/package-gui.mjs mac   dist/canvas-scraper-mac  -> dist/Canvas Scraper.app
//                                                                 (+ dist/canvas-scraper-mac-app.zip on macOS)
//   node scripts/package-gui.mjs win   dist/canvas-scraper-win.exe -> dist/canvas-scraper-win-gui.exe
//
// How each opens the GUI: the app picks the GUI when it has no terminal
// attached (see gui/launch.js). Finder launches a .app with no terminal; the
// Windows copy is marked as a windowed (GUI-subsystem) program, so Windows
// gives it no console window either. The console .exe still opens the GUI when
// double-clicked (it notices Explorer started it), just with a console window
// alongside.
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const APP_NAME = "Canvas Scraper";
const BUNDLE_ID = "io.github.canvas-scraper";

/** PE optional-header Subsystem values. */
export const SUBSYSTEM = { WINDOWS_GUI: 2, WINDOWS_CUI: 3 };

/**
 * Sets the Subsystem field of a Windows PE executable in place.
 * The field sits at the same offset (68) in PE32 and PE32+ optional headers.
 *
 * @param {Buffer} buf the whole .exe
 * @param {number} subsystem SUBSYSTEM.WINDOWS_GUI or SUBSYSTEM.WINDOWS_CUI
 * @returns {number} the previous value
 */
export function setPeSubsystem(buf, subsystem) {
  if (buf.length < 0x40 || buf.toString("latin1", 0, 2) !== "MZ") {
    throw new Error("not a Windows executable (no MZ header)");
  }
  const pe = buf.readUInt32LE(0x3c);
  if (pe + 24 + 70 > buf.length || buf.toString("latin1", pe, pe + 4) !== "PE\0\0") {
    throw new Error("not a Windows executable (no PE header)");
  }
  const magic = buf.readUInt16LE(pe + 24);
  if (magic !== 0x10b && magic !== 0x20b) {
    throw new Error(`unknown PE optional header magic 0x${magic.toString(16)}`);
  }
  const at = pe + 24 + 68;
  const prev = buf.readUInt16LE(at);
  buf.writeUInt16LE(subsystem, at);
  return prev;
}

/** The Info.plist for the macOS bundle. */
export function infoPlist({ version = "1.0.0", executable = "canvas-scraper" } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${APP_NAME}</string>
  <key>CFBundleDisplayName</key><string>${APP_NAME}</string>
  <key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string>
  <key>CFBundleExecutable</key><string>${executable}</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
}

function buildMacApp(binary) {
  const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
  const app = path.join(path.dirname(binary), `${APP_NAME}.app`);
  fs.rmSync(app, { recursive: true, force: true });
  fs.mkdirSync(path.join(app, "Contents", "MacOS"), { recursive: true });
  fs.mkdirSync(path.join(app, "Contents", "Resources"), { recursive: true });
  fs.writeFileSync(path.join(app, "Contents", "Info.plist"), infoPlist({ version }));
  const exe = path.join(app, "Contents", "MacOS", "canvas-scraper");
  fs.copyFileSync(binary, exe);
  fs.chmodSync(exe, 0o755);
  console.log(`Wrote ${app}`);

  if (process.platform !== "darwin") return;
  // Ad-hoc sign the bundle (Apple Silicon refuses unsigned code), then zip it
  // with ditto so the executable bit and signature survive the download.
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  const zip = path.join(path.dirname(binary), "canvas-scraper-mac-app.zip");
  fs.rmSync(zip, { force: true });
  execFileSync("ditto", ["-c", "-k", "--keepParent", app, zip], { stdio: "inherit" });
  console.log(`Wrote ${zip}`);
}

function buildWinGui(binary) {
  const out = binary.replace(/\.exe$/i, "") + "-gui.exe";
  const buf = fs.readFileSync(binary);
  setPeSubsystem(buf, SUBSYSTEM.WINDOWS_GUI);
  fs.writeFileSync(out, buf);
  console.log(`Wrote ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [target, binary] = process.argv.slice(2);
  if (!binary || !fs.existsSync(binary)) {
    console.error("usage: node scripts/package-gui.mjs <mac|win> <built executable>");
    process.exit(1);
  }
  if (target === "mac") buildMacApp(binary);
  else if (target === "win") buildWinGui(binary);
  else {
    console.error(`unknown target "${target}" (expected mac or win)`);
    process.exit(1);
  }
}
