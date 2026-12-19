import fs from "fs";
import os from "os";
import path from "path";
import { execFile } from "child_process";

import { findChrome } from "./chrome.js";
import { resolveTranscribeCommand } from "./transcribe.js";
import { loadConfig } from "./config.js";

/**
 * Status of the programs outside this app that downloads rely on (Chrome,
 * yt-dlp, ffmpeg, …), for the TUI's About screen and the GUI's About panel.
 *
 * Lookups scan PATH directly instead of spawning `which`, so a check is fast
 * enough to run every time a menu is drawn. Versions come separately from
 * addVersions(), which has to run each tool.
 */

/**
 * Finds an executable on PATH.
 * @param {string} bin command name, e.g. "yt-dlp"
 * @param {object} [o]
 * @param {string} [o.platform]
 * @param {object} [o.env]
 * @param {(p: string) => boolean} [o.isExecutable]
 * @returns {string|null} full path, or null when it isn't on PATH
 */
export function findOnPath(bin, { platform = process.platform, env = process.env, isExecutable = defaultIsExecutable(platform) } = {}) {
  const win = platform === "win32";
  const pathVar = (win ? env.Path || env.PATH || env.path : env.PATH) || "";
  const dirs = pathVar.split(win ? ";" : ":").filter(Boolean);
  const join = win ? path.win32.join : path.posix.join;
  const exts = win
    ? path.extname(bin)
      ? [""]
      : (env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
    : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir.replace(/^"|"$/g, ""), bin + ext);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

function defaultIsExecutable(platform) {
  return (p) => {
    try {
      if (!fs.statSync(p).isFile()) return false;
      if (platform !== "win32") fs.accessSync(p, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
}

/**
 * Apps opened from Finder (and some Linux launchers) get a minimal PATH that
 * leaves out Homebrew, pip's user folder and Deno, so tools installed the usual
 * way look missing and yt-dlp can't be spawned. Adds those folders when they
 * exist and aren't already listed. Shell launches already have them, so this
 * changes nothing there.
 *
 * @param {object} [o]
 * @returns {string[]} the folders that were added
 */
export function addCommonToolDirs({ platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  if (platform === "win32") return [];
  const candidates =
    platform === "darwin"
      ? ["/opt/homebrew/bin", "/usr/local/bin", `${home}/.local/bin`, `${home}/.deno/bin`, "/opt/local/bin"]
      : ["/usr/local/bin", `${home}/.local/bin`, `${home}/.deno/bin`, "/snap/bin", "/home/linuxbrew/.linuxbrew/bin"];
  const current = (env.PATH || "").split(":").filter(Boolean);
  const added = candidates.filter((d) => !current.includes(d) && exists(d));
  if (added.length) env.PATH = [...current, ...added].join(":");
  return added;
}

/** Install commands per tool and platform. */
const INSTALL = {
  chrome: {
    darwin: "brew install --cask google-chrome (or https://www.google.com/chrome/)",
    win32: "scoop install extras/googlechrome (or https://www.google.com/chrome/)",
    linux: "install Google Chrome or Chromium from your package manager",
  },
  "yt-dlp": { darwin: "brew install yt-dlp", win32: "scoop install yt-dlp", linux: "pip install -U yt-dlp (or your package manager)" },
  ffmpeg: { darwin: "brew install ffmpeg", win32: "scoop install ffmpeg", linux: "sudo apt install ffmpeg (or your package manager)" },
  deno: { darwin: "brew install deno", win32: "scoop install deno", linux: "curl -fsSL https://deno.land/install.sh | sh" },
  transcriber: {
    darwin: "pip install mlx-whisper (or brew install openai-whisper)",
    win32: "scoop install .\\bucket\\faster-whisper-xxl.json",
    linux: "pip install -U openai-whisper",
  },
};

function installHint(id, platform) {
  const byOs = INSTALL[id] || {};
  return byOs[platform] || byOs.linux || "";
}

/** Pulls a version-looking string out of a tool's first line of output. */
export function parseVersion(output) {
  const line = String(output || "").split(/\r?\n/).find((l) => l.trim());
  if (!line) return null;
  const m = line.match(/version\s+(\S+)/i) || line.match(/(\d+(?:[.\-]\d+)+\S*)/);
  return m ? m[1] : line.trim().slice(0, 40);
}

/** Runs `<file> <flag>` and resolves its version, or null. Never rejects. */
function readVersion(file, flag) {
  return new Promise((resolve) => {
    try {
      execFile(file, [flag], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
        resolve(parseVersion(stdout || stderr));
      });
    } catch {
      resolve(null);
    }
  });
}

const VERSION_FLAGS = { "yt-dlp": "--version", ffmpeg: "-version", deno: "--version" };

/**
 * Fills in `version` for every found tool, asking them all at once.
 * @param {ReturnType<typeof checkDependencies>} list
 * @param {(file: string, flag: string) => Promise<string|null>} [version]
 * @returns {Promise<typeof list>} the same list
 */
export async function addVersions(list, version = readVersion) {
  await Promise.all(
    list.map(async (d) => {
      if (d.found && VERSION_FLAGS[d.id]) d.version = await version(d.path, VERSION_FLAGS[d.id]);
    })
  );
  return list;
}

/**
 * Checks every external program the scrapers use.
 *
 * @param {object} [o]
 * @param {string} [o.platform]
 * @param {(bin: string) => (string|null)} [o.find] PATH lookup
 * @param {() => (string|null)} [o.chrome] Chrome lookup
 * @param {object} [o.config] loaded config.json (for transcribeCommand)
 * @returns {Array<{id:string, name:string, level:"required"|"recommended"|"optional", neededFor:string, found:boolean, path:string|null, version:string|null, detail:string|null, install:string}>}
 */
export function checkDependencies({
  platform = process.platform,
  find = (bin) => findOnPath(bin, { platform }),
  chrome = findChrome,
  config,
} = {}) {
  const cfg = config || safeConfig();
  const entry = (id, name, level, neededFor, found, extra = {}) => ({
    id,
    name,
    level,
    neededFor,
    found: !!found,
    path: found || null,
    version: null,
    detail: null,
    install: installHint(id, platform),
    ...extra,
  });

  const list = [
    entry("chrome", "Google Chrome", "required", "signing in and every scrape", chrome()),
    entry("yt-dlp", "yt-dlp", "recommended", "Panopto/YouTube videos, Zoom recordings and dry-run video checks", find("yt-dlp")),
    entry("ffmpeg", "ffmpeg", "recommended", "merging video and audio tracks (yt-dlp) and transcription", find("ffmpeg")),
    entry("deno", "Deno", "optional", "YouTube videos (yt-dlp's JavaScript runtime)", find("deno")),
  ];

  // The transcriber is whichever -t would use: config.json's command, or the
  // first supported one installed.
  const t = resolveTranscribeCommand(cfg, { platform, has: (b) => !!find(b) });
  if (t.source === "config") {
    const bin = t.command.trim().split(/\s+/)[0].replace(/^"|"$/g, "");
    const p = path.isAbsolute(bin) && fs.existsSync(bin) ? bin : find(bin);
    list.push(
      entry("transcriber", `Transcriber (${path.basename(bin)})`, "optional", "-t / re-transcribe", p, {
        detail: p ? "from config.json transcribeCommand" : "config.json transcribeCommand names a program that isn't on PATH",
      })
    );
  } else if (t.source === "auto") {
    list.push(entry("transcriber", `Transcriber (${t.tool})`, "optional", "-t / re-transcribe", find(t.tool), { detail: "auto-detected" }));
  } else {
    list.push(entry("transcriber", "Transcriber (Whisper)", "optional", "-t / re-transcribe", null));
  }

  return list;
}

function safeConfig() {
  try {
    return loadConfig();
  } catch {
    return {};
  }
}

/**
 * One-line summary, e.g. "System packages: 4 of 5 found · missing yt-dlp".
 * @param {ReturnType<typeof checkDependencies>} list
 * @returns {{text: string, ok: boolean}} ok is false when a required or
 *   recommended program is missing.
 */
export function summarizeDependencies(list) {
  const found = list.filter((d) => d.found).length;
  const missing = list.filter((d) => !d.found);
  const important = missing.filter((d) => d.level !== "optional");
  const text =
    `System packages: ${found} of ${list.length} found` +
    (missing.length ? ` · missing ${missing.map((d) => d.name).join(", ")}` : "");
  return { text, ok: important.length === 0 };
}

/**
 * Plain-text lines for a terminal: a status mark, the name, and its path or
 * what's missing and how to install it.
 * @param {ReturnType<typeof checkDependencies>} list
 * @returns {Array<{mark: string, tone: "ok"|"warn"|"error"|"muted", text: string, sub: string|null}>}
 */
export function dependencyLines(list) {
  return list.map((d) => {
    if (d.found) {
      return {
        mark: "✔",
        tone: "ok",
        text: `${d.name}${d.version ? ` ${d.version}` : ""}`,
        sub: d.path + (d.detail ? `  (${d.detail})` : ""),
      };
    }
    const tone = d.level === "required" ? "error" : d.level === "recommended" ? "warn" : "muted";
    return {
      mark: d.level === "optional" ? "○" : "✖",
      tone,
      text: `${d.name}: missing (${d.level}, for ${d.neededFor})`,
      sub: (d.detail ? `${d.detail}. ` : "") + (d.install ? `Install: ${d.install}` : ""),
    };
  });
}

export default { findOnPath, addCommonToolDirs, checkDependencies, addVersions, parseVersion, summarizeDependencies, dependencyLines };
