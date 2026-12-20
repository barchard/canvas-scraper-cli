import { execFileSync } from "child_process";

/**
 * Stopping a child process and everything it started.
 *
 * child.kill() only signals the process itself. yt-dlp hands merging (and
 * some streams) to ffmpeg, and a transcription command runs under a shell, so
 * a plain kill on cancel would leave those running, still writing files after
 * the run has ended. This signals the whole tree instead.
 *
 * Children aren't started in their own process group on purpose: then Ctrl-C
 * in a terminal still reaches them the usual way.
 */

/**
 * Every descendant of `pid`, deepest first, from a `ps` listing.
 * @param {number} pid
 * @param {string} psOutput lines of "pid ppid"
 * @returns {number[]}
 */
export function descendants(pid, psOutput) {
  const children = new Map();
  for (const line of String(psOutput).split(/\r?\n/)) {
    const m = line.trim().match(/^(\d+)\s+(\d+)$/);
    if (!m) continue;
    const [child, parent] = [Number(m[1]), Number(m[2])];
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(child);
  }
  const out = [];
  const seen = new Set([pid]);
  const walk = (p) => {
    for (const c of children.get(p) || []) {
      if (seen.has(c)) continue;
      seen.add(c);
      walk(c);
      out.push(c);
    }
  };
  walk(pid);
  return out;
}

/**
 * Stops `child` and all its descendants. Best effort: anything already gone
 * is skipped, and a failure falls back to child.kill().
 * @param {import("child_process").ChildProcess} child
 * @param {object} [deps] for tests
 */
export function killTree(child, { platform = process.platform, exec = execFileSync, kill = process.kill } = {}) {
  if (!child || !child.pid) return;
  try {
    if (platform === "win32") {
      exec("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 5000 });
      return;
    }
    // List the tree before signalling: once the parent dies its children are
    // re-parented and can't be found by walking from it any more.
    const ps = exec("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", timeout: 5000 });
    for (const pid of [...descendants(child.pid, ps), child.pid]) {
      try {
        kill(pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
  } catch {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
  }
}

export default { killTree, descendants };
