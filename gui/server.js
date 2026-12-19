import http from "http";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

import { PAGE_HTML } from "./page.js";

/**
 * Local HTTP back-end for the desktop GUI.
 *
 * The GUI is a single web page shown in a Chrome "app" window (see
 * gui/launch.js). This server hands it the page, accepts actions as JSON POSTs,
 * and streams log lines and progress back over Server-Sent Events. It is a thin
 * front-end over the same core the CLI and TUI use — every action is injected
 * through `actions`, so the server itself holds no scraping logic and tests can
 * drive it with fakes.
 *
 * Safety: it binds to 127.0.0.1 only, and every request (page and API) must
 * carry a random per-launch token, so other local programs and web pages open
 * in the user's browser can't drive it. The Host header is checked as well,
 * which blocks DNS-rebinding tricks.
 */

const MAX_BODY = 64 * 1024;
// Largest file the drop zones accept (a long scanned reading can be big).
const MAX_UPLOAD = 1024 * 1024 * 1024;

/**
 * @typedef {object} GuiActions
 * @property {(url: string, options: object, hooks: object) => Promise<object>} scrape
 *   runs a scrape; `hooks` is { onLog, onProgress } like runScrape.
 * @property {(url: string, options: object, hooks: object) => Promise<any>} login
 *   captures cookies; `hooks` is { onLog, prompt }.
 * @property {(output: string, hooks: object) => Promise<number>} retranscribe
 *   re-transcribes downloaded videos; `hooks` is { onLog, onProgress }.
 * @property {(url: string, cookies: string, hooks: object) => Promise<Array<{id:any,name:string}>>} listCourses
 * @property {() => (object|Promise<object>)} info  about/version details, system
 *   package status and defaults for the form.
 * @property {(path: string) => void} [openPath] reveals a folder in the file manager.
 * @property {(url: string) => boolean} [openUrl] opens a blocked link in the
 *   default browser. Only URLs reported blocked in the latest scrape, and
 *   Canvas course pages the server listed or scraped, reach it.
 * @property {(srcFile: string, gap: object, opts: {output: string}, hooks: {onLog: Function}) => (object|Promise<object>)} [importFile]
 *   files a dropped file into the gap a blocked link left (core/import.js
 *   importToGap). `gap` is the server's own record of that link — URL, course
 *   and destination folder from the scrape — never anything the page sent.
 * @property {() => (string|null)} [waitText] describes what the scraper is waiting on.
 * @property {(summary: object) => string} [describeSummary]
 * @property {() => (object|null)} [loadPrefs] the form values saved last time.
 * @property {(prefs: object) => void} [savePrefs]
 */

/**
 * Creates (but doesn't start) the GUI server.
 *
 * @param {object} opts
 * @param {GuiActions} opts.actions
 * @param {string} [opts.token] request token; random when omitted.
 * @param {() => void} [opts.onShutdown] called when the page asks to quit.
 * @returns {{ server: http.Server, token: string, listen: (port?: number) => Promise<string>, close: () => Promise<void>, clientCount: () => number, busy: () => boolean, onClientsChange: (fn: (n: number) => void) => void }}
 */
export function createGuiServer({ actions, token, onShutdown } = {}) {
  const secret = token || crypto.randomBytes(18).toString("base64url");
  const clients = new Set();
  const clientListeners = [];
  let job = null; // { kind, promptResolve }
  let waitTimer = null;
  let lastWait = "";
  // Links a paywall or bot wall stopped in the latest scrape. Only these may be
  // opened through /api/open-url, so the endpoint can't open arbitrary URLs.
  // Kept (id -> { item, gap }) so a page that reloads gets the list back:
  // `item` is what the page sees; `gap` is the server-only record (URL, course,
  // destination folder, output folder) a file dropped on that link is filed by.
  const blocked = new Map();
  let importing = 0;
  // Canvas course pages the server has listed or scraped: also openable, so the
  // page can link each course name to the course on Canvas.
  const courseUrls = new Set();
  const canOpen = (url) => courseUrls.has(url) || [...blocked.values()].some((b) => b.item.url === url);
  const blockedItems = () => [...blocked.values()].map((b) => b.item);

  const notifyClients = () => {
    for (const fn of clientListeners) fn(clients.size);
  };

  /** Sends one event to every connected page. */
  const broadcast = (event) => {
    const data = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of clients) res.write(data);
  };

  const log = (rec) => {
    const lines = [rec.line || `[${rec.type}] ${rec.name} | ${rec.message}`];
    if (rec.additional) lines.push(String(rec.additional.message || rec.additional));
    broadcast({ type: "log", level: rec.type || "INFO", lines });
  };

  /**
   * Runs one long action as "the job". Only one runs at a time, because the
   * core keeps run-wide state (printer, progress sink, dry-run flag) on the
   * shared helpers object.
   */
  const startJob = (kind, fn) => {
    if (job || importing) return false;
    job = { kind, promptResolve: null };
    broadcast({ type: "job", kind, state: "running" });
    if (actions.waitText) {
      waitTimer = setInterval(() => {
        const text = actions.waitText() || "";
        if (text !== lastWait) {
          lastWait = text;
          broadcast({ type: "wait", text });
        }
      }, 1000);
    }
    Promise.resolve()
      .then(fn)
      .then(
        (result) => broadcast({ type: "job", kind, state: "done", result }),
        (e) => broadcast({ type: "job", kind, state: "error", error: e && e.message ? e.message : String(e) })
      )
      .finally(() => {
        if (waitTimer) clearInterval(waitTimer);
        waitTimer = null;
        lastWait = "";
        broadcast({ type: "wait", text: "" });
        job = null;
      });
    return true;
  };

  const routes = {
    "GET /api/info": async () => ({
      ...(await actions.info()),
      prefs: actions.loadPrefs ? actions.loadPrefs() : null,
      busy: job ? job.kind : null,
    }),

    "POST /api/prefs": async (body) => {
      if (actions.savePrefs) actions.savePrefs(pickPrefs(body));
      return { ok: true };
    },

    "POST /api/courses": async (body) => {
      requireUrl(body.url);
      const list = await actions.listCourses(body.url, body.cookies || "cookies.json", { onLog: log });
      const origin = new URL(body.url).origin;
      const courses = (list || []).map((c) => {
        const url = `${origin}/courses/${encodeURIComponent(String(c.id))}`;
        courseUrls.add(url);
        return { ...c, url };
      });
      return { courses };
    },

    "POST /api/login": async (body) => {
      requireUrl(body.url);
      const ok = startJob("login", () =>
        actions.login(body.url, { cookies: body.cookies || "cookies.json" }, {
          onLog: log,
          prompt: (message) =>
            new Promise((resolve) => {
              job.promptResolve = resolve;
              broadcast({ type: "prompt", message });
            }),
        })
      );
      return busyOr(ok);
    },

    "POST /api/continue": async () => {
      if (job && job.promptResolve) {
        const resolve = job.promptResolve;
        job.promptResolve = null;
        broadcast({ type: "prompt", message: null });
        resolve();
      }
      return { ok: true };
    },

    "POST /api/scrape": async (body) => {
      requireUrl(body.url);
      const options = scrapeOptions(body);
      const ok = startJob("scrape", async () => {
        blocked.clear();
        broadcast({ type: "blocked-reset" });
        const summary = await actions.scrape(options.url, options, {
          onLog: log,
          onProgress: (evt) => {
            if (evt && evt.type === "blocked") {
              if (!evt.url) return;
              const { item, gap } = pickBlocked(evt, options.output);
              if (blocked.has(item.id)) return;
              blocked.set(item.id, { item, gap });
              // The course heading links to Canvas, so its page may be opened.
              if (item.courseUrl) courseUrls.add(item.courseUrl);
              broadcast({ type: "blocked", item });
              return;
            }
            if (evt && evt.type === "course" && typeof evt.url === "string" && /^https:\/\//.test(evt.url)) {
              courseUrls.add(evt.url);
            }
            broadcast({ type: "progress", evt });
          },
        });
        return {
          ...summary,
          text: actions.describeSummary ? actions.describeSummary(summary) : "Done.",
        };
      });
      return busyOr(ok);
    },

    "POST /api/retranscribe": async (body) => {
      const output = body.output || "courses";
      const ok = startJob("retranscribe", async () => {
        const n = await actions.retranscribe(output, {
          onLog: log,
          onProgress: (evt) => broadcast({ type: "progress", evt: { type: "download", ...evt } }),
        });
        return { outputDir: output, text: `Re-transcribed ${n} video(s).` };
      });
      return busyOr(ok);
    },

    "POST /api/open": async (body) => {
      if (!actions.openPath) return { ok: false };
      actions.openPath(body.path || ".");
      return { ok: true };
    },

    "POST /api/open-url": async (body) => {
      const url = body && body.url;
      if (!actions.openUrl || typeof url !== "string" || !canOpen(url)) return { ok: false };
      return { ok: !!actions.openUrl(url) };
    },

    "POST /api/quit": async () => {
      setTimeout(() => onShutdown && onShutdown(), 50);
      return { ok: true };
    },
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");

    // Only answer requests addressed to the loopback name we handed out.
    const host = (req.headers.host || "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") return send(res, 403, { error: "forbidden" });

    const given = url.searchParams.get("t") || req.headers["x-token"];
    if (!safeEqual(given, secret)) return send(res, 403, { error: "forbidden" });

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy":
          "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:",
      });
      return res.end(PAGE_HTML);
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      res.write(`data: ${JSON.stringify({ type: "hello", busy: job ? job.kind : null, blocked: blockedItems() })}\n\n`);
      clients.add(res);
      notifyClients();
      const ping = setInterval(() => res.write(": ping\n\n"), 15000);
      req.on("close", () => {
        clearInterval(ping);
        clients.delete(res);
        notifyClients();
      });
      return undefined;
    }

    if (req.method === "POST" && url.pathname === "/api/import-file") {
      return handleImport(req, res, url);
    }

    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return send(res, 404, { error: "not found" });

    // Browsers only send this content type cross-origin after a CORS preflight
    // (which we never approve), so requiring it is a second CSRF guard.
    if (req.method === "POST" && !String(req.headers["content-type"] || "").startsWith("application/json")) {
      return send(res, 415, { error: "expected application/json" });
    }

    try {
      const body = req.method === "POST" ? await readJson(req) : {};
      const out = await handler(body);
      return send(res, out && out.status ? out.status : 200, out);
    } catch (e) {
      return send(res, e.status || 500, { error: e.message || String(e) });
    }
  });

  /**
   * POST /api/import-file?id=<blocked item id> with the raw file as the body
   * (application/octet-stream) and its name in the x-filename header. Files it
   * into the gap that link left, using only the server's record of that gap,
   * so the page can't choose (or mistype) the course or folder.
   */
  async function handleImport(req, res, url) {
    // Not a CORS-safelisted type, so a cross-site page can't send it without a
    // preflight we never approve (same guard as the JSON routes).
    if (!String(req.headers["content-type"] || "").startsWith("application/octet-stream")) {
      req.resume();
      return send(res, 415, { error: "expected application/octet-stream" });
    }
    const entry = blocked.get(url.searchParams.get("id") || "");
    if (!entry) {
      req.resume();
      return send(res, 404, { error: "That link isn't in this run's blocked list any more. Run the scrape again." });
    }
    if (!actions.importFile) {
      req.resume();
      return send(res, 501, { error: "Importing isn't available." });
    }
    if (job) {
      req.resume();
      return send(res, 409, { error: "Wait for the current run to finish, then drop the file again." });
    }
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_UPLOAD) {
      req.resume();
      return send(res, 413, { error: "That file is too large to import." });
    }

    importing++;
    let tmpDir = "";
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "canvas-scraper-drop-"));
      const srcFile = path.join(tmpDir, uploadName(req.headers["x-filename"]));
      await receiveFile(req, srcFile);
      if (!fs.statSync(srcFile).size) {
        const e = new Error("That file is empty.");
        e.status = 400;
        throw e;
      }
      const result = await actions.importFile(srcFile, { ...entry.gap }, { output: entry.gap.output }, { onLog: log });
      const dest = String((result && result.dest) || "");
      // `shown`: the file's place relative to the output folder, for the box.
      const imported = { dest, shown: displayFolder(dest, entry.gap.output, entry.gap.courseName), time: new Date().toISOString() };
      entry.item.imported = [...(entry.item.imported || []), imported];
      broadcast({ type: "blocked-imported", id: entry.item.id, imported });
      return send(res, 200, { ok: true, id: entry.item.id, ...imported });
    } catch (e) {
      return send(res, e.status || 500, { error: e.message || String(e) });
    } finally {
      importing--;
      if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return {
    server,
    token: secret,
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
          const { port: p } = server.address();
          resolve(`http://127.0.0.1:${p}/?t=${secret}`);
        });
      });
    },
    close() {
      for (const res of clients) res.end();
      clients.clear();
      if (waitTimer) clearInterval(waitTimer);
      const closed = new Promise((resolve) => server.close(() => resolve()));
      // Drop idle keep-alive sockets so close() doesn't wait out their timeout.
      server.closeAllConnections();
      return closed;
    },
    clientCount: () => clients.size,
    busy: () => !!job,
    onClientsChange(fn) {
      clientListeners.push(fn);
    },
  };
}

const URL_RE = /^https:\/\/[^/]+(\/courses\/[^/]+)?\/?$/;

/**
 * Splits a blocked-link event into what the page sees (`item`) and the
 * server-only record a dropped file is filed by (`gap`). The id is derived from
 * the URL, course and destination folder, so the same reading linked from two
 * places gets two drop zones, each filing into its own folder.
 * @param {object} evt the scraper's blocked event
 * @param {string} output the scrape's output folder
 */
export function pickBlocked(evt, output = "courses") {
  const gap = {
    url: String(evt.url),
    reason: String(evt.reason || ""),
    courseName: String(evt.courseName || ""),
    courseUrl: String(evt.courseUrl || ""),
    destDir: String(evt.destDir || ""),
    output: String(output || "courses"),
  };
  const id = crypto
    .createHash("sha256")
    .update([gap.url, gap.courseUrl, gap.destDir, gap.output].join("\n"))
    .digest("hex")
    .slice(0, 16);
  const item = {
    id,
    url: gap.url,
    host: String(evt.host || ""),
    kind: evt.kind === "paywall" ? "paywall" : "bot",
    reason: gap.reason,
    courseName: gap.courseName,
    // Groups the page's list by course and links the course heading to Canvas.
    courseUrl: /^https:\/\//.test(gap.courseUrl) ? gap.courseUrl : "",
    // Where a dropped file goes, relative to the output folder, so the user can
    // check it before dropping. (A --wiki/--octarine run files it under raw/ or
    // .attachments/ once the run has reorganized the output.)
    folder: displayFolder(gap.destDir, gap.output, gap.courseName),
  };
  return { item, gap };
}

function displayFolder(destDir, output, courseName) {
  if (destDir) {
    const rel = path.relative(output, destDir);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) return rel;
    return destDir;
  }
  return path.join(courseName || "unknown-course", "IMPORTED");
}

/**
 * Turns the x-filename header (URI-encoded by the page) into a safe basename:
 * no folders, no path tricks, never empty.
 */
export function uploadName(header) {
  let name = String(header || "");
  try {
    name = decodeURIComponent(name);
  } catch {
    /* keep it raw */
  }
  name = name.split(/[\\/]/).pop() || "";
  name = name
    .replace(/[\x00-\x1f?%*:|"<>]/g, "-")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 200);
  return name || "imported-file";
}

/** Streams a request body to `file`, failing past MAX_UPLOAD bytes. */
function receiveFile(req, file) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    let size = 0;
    let failed = false;
    const fail = (e) => {
      if (failed) return;
      failed = true;
      out.destroy();
      req.unpipe(out);
      req.resume();
      reject(e);
    };
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_UPLOAD) {
        const e = new Error("That file is too large to import.");
        e.status = 413;
        fail(e);
      }
    });
    req.on("error", fail);
    req.on("aborted", () => fail(new Error("upload cancelled")));
    out.on("error", fail);
    out.on("finish", () => (failed ? null : resolve()));
    req.pipe(out);
  });
}

function requireUrl(url) {
  if (!URL_RE.test(url || "")) {
    const e = new Error(
      "Enter a Canvas URL like https://<school_domain> or https://<school_domain>/courses/<course_id>."
    );
    e.status = 400;
    throw e;
  }
}

/** Keeps only the form fields worth remembering between launches. */
export function pickPrefs(body) {
  const out = {};
  for (const k of ["url", "cookies", "output"]) {
    if (typeof body[k] === "string") out[k] = body[k].slice(0, 2048);
  }
  for (const k of ["a", "m", "q", "v", "s", "z", "t", "report", "wiki", "octarine", "dryRun", "fresh", "force", "prune"]) {
    if (typeof body[k] === "boolean") out[k] = body[k];
  }
  return out;
}

function busyOr(ok) {
  return ok ? { ok: true } : { status: 409, error: "Something is already running. Wait for it to finish." };
}

/**
 * Maps the page's form into the options object runScrape expects (the same
 * shape the CLI flags and the TUI wizard produce). Only known keys pass through.
 */
export function scrapeOptions(body) {
  const flags = ["a", "m", "q", "v", "s", "z", "t", "report", "wiki", "octarine", "dryRun", "fresh", "force", "prune"];
  const options = {
    url: body.url,
    output: body.output || "courses",
    cookies: body.cookies || "cookies.json",
    courseIds: null,
  };
  for (const f of flags) options[f] = !!body[f];
  // A course URL names its own course; for a bare domain, an explicit subset
  // narrows the run. No subset (or an empty one) means every course.
  if (Array.isArray(body.courseIds) && body.courseIds.length) {
    options.courseIds = body.courseIds.map(String);
  }
  return options;
}

function send(res, status, obj) {
  const payload = { ...obj };
  delete payload.status;
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(payload));
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        const e = new Error("request too large");
        e.status = 413;
        reject(e);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const e = new Error("invalid JSON");
        e.status = 400;
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

export default { createGuiServer, scrapeOptions, pickPrefs, pickBlocked, uploadName };
