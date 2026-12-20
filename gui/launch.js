import fs from "fs";
import os from "os";
import path from "path";
import { spawn, execFileSync } from "child_process";

import { createGuiServer } from "./server.js";
import { runScrape, readCookies, parseTarget, describeCourseSummary } from "../core/scrape.js";
import { runLogin } from "../core/login.js";
import { launchBrowser } from "../core/browser.js";
import { retranscribeAll } from "../core/transcribe.js";
import { findChrome } from "../core/chrome.js";
import { openUrl } from "../core/openUrl.js";
import { importToGap } from "../core/import.js";
import { addCommonToolDirs, checkDependencies, addVersions, summarizeDependencies } from "../core/deps.js";
import helpers from "../scrapers/helpers.js";
import waits, { formatWait } from "../scrapers/waits.js";

/** Remembers the GUI form between launches (in the working folder). */
const PREFS_FILE = ".canvas-scraper-gui.json";

/**
 * Decides whether a launch with no URL should open the desktop GUI instead of
 * the terminal wizard.
 *
 * - `--gui` always opens it; `--tui` never does.
 * - With no terminal attached (double-clicked .app, Linux launcher, the
 *   GUI-subsystem Windows build) there is nothing to draw a TUI on, so the GUI
 *   opens.
 * - On Windows, double-clicking the console .exe gives it a fresh console, so a
 *   TTY alone doesn't prove someone is at a shell; `launchedFromExplorer`
 *   catches that case.
 *
 * @param {object} [o]
 * @param {boolean} [o.gui] --gui was passed
 * @param {boolean} [o.tui] --tui was passed
 * @param {boolean} [o.isTTY] stdin and stdout are terminals
 * @param {boolean} [o.fromExplorer] the parent process is Windows Explorer
 * @returns {boolean}
 */
export function shouldUseGui({ gui, tui, isTTY, fromExplorer } = {}) {
  if (gui) return true;
  if (tui) return false;
  if (!isTTY) return true;
  return !!fromExplorer;
}

/**
 * Best-effort check (Windows only) for "the user double-clicked the .exe":
 * Explorer is the parent process. Any failure answers false, keeping the
 * terminal behavior.
 * @returns {boolean}
 */
export function launchedFromExplorer() {
  if (process.platform !== "win32" || !process.ppid) return false;
  try {
    const out = execFileSync(
      "tasklist",
      ["/FI", `PID eq ${process.ppid}`, "/FO", "CSV", "/NH"],
      { stdio: ["ignore", "pipe", "ignore"], timeout: 3000, windowsHide: true }
    ).toString();
    return /^"explorer\.exe"/i.test(out.trim());
  } catch {
    return false;
  }
}

/**
 * Picks the folder relative paths (cookies.json, courses/, config.json) are
 * resolved against. A shell launch keeps its own working directory, exactly
 * like the CLI. A macOS app opened from Finder starts in "/", which isn't
 * writable, so the GUI moves to ~/Canvas Scraper instead.
 *
 * @param {string} cwd
 * @param {string} home
 * @param {(dir: string) => boolean} writable
 * @returns {string}
 */
export function pickWorkDir(cwd, home, writable) {
  if (cwd && cwd !== "/" && writable(cwd)) return cwd;
  return path.join(home, "Canvas Scraper");
}

function isWritable(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Opens a folder in Finder / Explorer / the Linux file manager. */
function openPath(p) {
  const target = path.resolve(p);
  if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
  const [cmd, args] =
    process.platform === "darwin"
      ? ["open", [target]]
      : process.platform === "win32"
      ? ["explorer", [target]]
      : ["xdg-open", [target]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

/** Opens a URL in the default browser (fallback when Chrome isn't found). */
function openInDefaultBrowser(url) {
  const [cmd, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).unref();
}

/**
 * Lists the user's courses: the cookie-authed REST API first, then the HTML
 * fallback in a headless Chrome (same order as the TUI).
 */
async function listCourses(url, cookiesPath) {
  const cookies = readCookies(cookiesPath);
  const { domain } = parseTarget(url);
  let found = await helpers.listCourses(domain, cookies);
  if (!found.length) {
    let browser;
    try {
      browser = await launchBrowser();
      found = await helpers.listCourses(domain, cookies, browser);
    } finally {
      if (browser) await helpers.closeBrowser(browser);
    }
  }
  if (!found.length) {
    throw new Error(
      `No courses found: ${helpers.courseListError || "no courses were returned"}. ` +
        "Try logging in again to refresh your cookies."
    );
  }
  return found.map((c) => ({ id: c.id, name: c.name }));
}

/** Runs fn with helpers' printer/progress sink pointed at the GUI, then restores them. */
async function withSinks(hooks, fn) {
  const prevPrinter = helpers.printer;
  const prevSink = helpers.progressSink;
  const prevControl = helpers.runControl;
  helpers.setPrinter(hooks.onLog);
  if (hooks.onProgress) helpers.setProgressSink(hooks.onProgress);
  if (hooks.control) helpers.setRunControl(hooks.control);
  try {
    return await fn();
  } finally {
    helpers.setPrinter(prevPrinter);
    helpers.setProgressSink(prevSink);
    helpers.setRunControl(prevControl);
  }
}

async function aboutInfo(version) {
  const deps = await addVersions(checkDependencies());
  return {
    deps,
    depsSummary: summarizeDependencies(deps),
    version,
    node: process.version,
    platform: `${process.platform} ${process.arch}`,
    os: `${os.type()} ${os.release()}`,
    workDir: process.cwd(),
    chrome: findChrome(),
    defaults: { output: "courses", cookies: "cookies.json" },
    cookiesFound: fs.existsSync("cookies.json"),
  };
}

/**
 * Starts the GUI: a local server plus a Chrome window in app mode (no tabs or
 * address bar). Resolves when the window is closed or the page asks to quit.
 *
 * @param {object} [opts]
 * @param {string} [opts.url] pre-fills the Canvas URL field.
 * @param {string} [opts.version] app version for the About panel.
 * @param {boolean} [opts.fromTerminal] print the address and status lines.
 */
export async function runGui({ url, version = "unknown", fromTerminal = false } = {}) {
  const say = (msg) => {
    if (!fromTerminal) return;
    try {
      console.log(msg);
    } catch {
      /* no console (GUI-subsystem build) */
    }
  };

  // A Finder launch has no Homebrew/pip/Deno folders on PATH; without them
  // yt-dlp and ffmpeg look missing and video downloads can't start.
  addCommonToolDirs();

  const workDir = pickWorkDir(process.cwd(), os.homedir(), isWritable);
  if (workDir !== process.cwd()) {
    fs.mkdirSync(workDir, { recursive: true });
    process.chdir(workDir);
  }

  let finish;
  const finished = new Promise((resolve) => (finish = resolve));

  const gui = createGuiServer({
    onShutdown: () => finish(),
    actions: {
      info: () => aboutInfo(version),
      scrape: (u, options, hooks) => runScrape(u, options, hooks),
      login: (u, options, hooks) =>
        withSinks(hooks, () =>
          runLogin(u, {
            cookies: options.cookies,
            // The core's prompts say "press Enter"; the window has a button.
            prompt: (msg) => hooks.prompt(String(msg).replace(/press Enter/gi, "click Continue")),
          })
        ),
      retranscribe: (output, hooks) => withSinks(hooks, () => retranscribeAll(output)),
      listCourses: (u, cookies, hooks) => withSinks(hooks, () => listCourses(u, cookies)),
      openPath,
      openUrl,
      // A file dropped on a blocked link: filed into that link's own folder.
      importFile: (srcFile, gap, opts, hooks) =>
        withSinks(hooks, async () => importToGap(srcFile, gap, { output: opts.output })),
      waitText: () => formatWait(waits.describe()),
      describeSummary: describeCourseSummary,
      loadPrefs: () => {
        try {
          return JSON.parse(fs.readFileSync(PREFS_FILE, "utf8"));
        } catch {
          return null;
        }
      },
      savePrefs: (prefs) => {
        try {
          // Write a temp file and rename it over the old one, so a crash
          // mid-write can't leave half a file behind.
          const tmp = `${PREFS_FILE}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2));
          fs.renameSync(tmp, PREFS_FILE);
        } catch {
          /* read-only folder: just don't remember */
        }
      },
    },
  });

  let address = await gui.listen(0);
  if (url) address += `#url=${encodeURIComponent(url)}`;

  const chrome = findChrome();
  let profileDir = null;
  let child = null;

  if (chrome) {
    // A throwaway profile keeps this window out of the user's own Chrome
    // session (so it opens as its own app window and its own process).
    profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "canvas-scraper-gui-"));
    child = spawn(
      chrome,
      [
        `--app=${address}`,
        `--user-data-dir=${profileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--window-size=1100,860",
      ],
      { stdio: "ignore" }
    );
    child.on("exit", () => finish());
    child.on("error", () => {
      child = null;
      openInDefaultBrowser(address);
    });
  } else {
    // No Chrome: the page itself explains how to install it (scraping needs it).
    openInDefaultBrowser(address);
  }

  say(`Canvas Scraper is open in a new window. Close it (or press Ctrl+C) to quit.`);
  say(`If no window appeared, open: ${address}`);

  // Quit once the page has gone away and stayed gone. With our own Chrome
  // window that's a short grace (a reload reconnects within a second or two);
  // this matters on macOS, where closing Chrome's last window leaves Chrome
  // running, so the child never exits. In a normal browser tab (no Chrome
  // found) wait longer and don't abandon a run in progress.
  let idleTimer = null;
  gui.onClientsChange((n) => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (n > 0) return;
    const grace = child ? 5000 : 20000;
    idleTimer = setTimeout(function check() {
      if (gui.clientCount() > 0) return;
      if (!child && gui.busy()) idleTimer = setTimeout(check, 10000);
      else finish();
    }, grace);
  });

  // SIGHUP: the terminal it was started from was closed.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  const onSignal = () => finish();
  for (const sig of signals) process.once(sig, onSignal);

  await finished;

  if (idleTimer) clearTimeout(idleTimer);
  for (const sig of signals) process.off(sig, onSignal);
  if (child && child.exitCode == null) child.kill();
  await gui.close();
  if (profileDir) {
    // Give Chrome a moment to release its files; a leftover temp folder is harmless.
    await new Promise((r) => setTimeout(r, 500));
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      /* still locked (Windows); the OS temp cleaner will get it */
    }
  }
}

export default { runGui, shouldUseGui, launchedFromExplorer, pickWorkDir };
