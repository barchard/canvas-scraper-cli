import { test } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import fs from "fs";
import os from "os";
import path from "path";

import { createGuiServer, scrapeOptions, pickPrefs, pickBlocked, uploadName } from "../gui/server.js";
import { importToGap } from "../core/import.js";
import helpers from "../scrapers/helpers.js";
import { shouldUseGui, pickWorkDir } from "../gui/launch.js";
import { setPeSubsystem, SUBSYSTEM, infoPlist } from "../scripts/package-gui.mjs";
import { PAGE_HTML } from "../gui/page.js";

const URL = "https://canvas.example.edu";

// ── Launch decisions ─────────────────────────────────────────────────────────

test("a terminal launch keeps the TUI; no terminal opens the GUI", () => {
  assert.equal(shouldUseGui({ isTTY: true }), false);
  assert.equal(shouldUseGui({ isTTY: false }), true);
});

test("--gui and --tui override the terminal check", () => {
  assert.equal(shouldUseGui({ gui: true, isTTY: true }), true);
  assert.equal(shouldUseGui({ tui: true, isTTY: false }), false);
});

test("a Windows console .exe double-clicked from Explorer opens the GUI", () => {
  assert.equal(shouldUseGui({ isTTY: true, fromExplorer: true }), true);
});

test("work dir stays put from a shell but leaves / (a Finder launch)", () => {
  assert.equal(pickWorkDir("/home/u/stuff", "/home/u", () => true), "/home/u/stuff");
  assert.equal(pickWorkDir("/", "/home/u", () => true), "/home/u/Canvas Scraper");
  assert.equal(pickWorkDir("/locked", "/home/u", () => false), "/home/u/Canvas Scraper");
});

// ── Form mapping ─────────────────────────────────────────────────────────────

test("scrapeOptions maps the form to runScrape options", () => {
  const o = scrapeOptions({ url: URL, a: true, v: 1, dryRun: true, courseIds: [101, "102"], junk: true });
  assert.equal(o.url, URL);
  assert.equal(o.output, "courses");
  assert.equal(o.cookies, "cookies.json");
  assert.equal(o.a, true);
  assert.equal(o.v, true);
  assert.equal(o.m, false);
  assert.equal(o.dryRun, true);
  assert.deepEqual(o.courseIds, ["101", "102"]);
  assert.equal("junk" in o, false);
});

test("an empty course subset means every course", () => {
  assert.equal(scrapeOptions({ url: URL, courseIds: [] }).courseIds, null);
});

test("pickPrefs keeps only known, well-typed fields", () => {
  assert.deepEqual(pickPrefs({ url: URL, a: true, m: "yes", evil: 1 }), { url: URL, a: true });
});

// ── Page ─────────────────────────────────────────────────────────────────────

test("the page's script is valid JavaScript", () => {
  const js = PAGE_HTML.split("<script>")[1].split("</script>")[0];
  assert.doesNotThrow(() => new Function(js));
});

// ── Packaging helpers ────────────────────────────────────────────────────────

function fakePe(magic = 0x20b) {
  const buf = Buffer.alloc(0x200);
  buf.write("MZ", 0, "latin1");
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write("PE\0\0", 0x80, "latin1");
  buf.writeUInt16LE(magic, 0x80 + 24);
  buf.writeUInt16LE(SUBSYSTEM.WINDOWS_CUI, 0x80 + 24 + 68);
  return buf;
}

test("setPeSubsystem flips a console exe to a windowed one", () => {
  for (const magic of [0x10b, 0x20b]) {
    const buf = fakePe(magic);
    assert.equal(setPeSubsystem(buf, SUBSYSTEM.WINDOWS_GUI), SUBSYSTEM.WINDOWS_CUI);
    assert.equal(buf.readUInt16LE(0x80 + 24 + 68), SUBSYSTEM.WINDOWS_GUI);
  }
});

test("setPeSubsystem refuses files that aren't Windows executables", () => {
  assert.throws(() => setPeSubsystem(Buffer.alloc(0x200), 2), /MZ/);
  const noPe = fakePe();
  noPe.write("XX", 0x80, "latin1");
  assert.throws(() => setPeSubsystem(noPe, 2), /PE header/);
});

test("infoPlist names the bundled executable", () => {
  const plist = infoPlist({ version: "2.3.4", executable: "canvas-scraper" });
  assert.match(plist, /<key>CFBundleExecutable<\/key><string>canvas-scraper<\/string>/);
  assert.match(plist, /<string>2\.3\.4<\/string>/);
});

// ── Server ───────────────────────────────────────────────────────────────────

function request(base, path, { method = "GET", body, token, host, type = "application/json" } = {}) {
  const u = new globalThis.URL(path, base);
  if (token) u.searchParams.set("t", token);
  return new Promise((resolve, reject) => {
    const req = http.request(
      u,
      { method, headers: { ...(body ? { "content-type": type } : {}), ...(host ? { host } : {}) } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch {
            /* html */
          }
          resolve({ status: res.statusCode, json, text: data });
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

/** Collects SSE events until `until(events)` is true. */
function listen(base, token, until) {
  return new Promise((resolve, reject) => {
    const events = [];
    const req = http.get(new globalThis.URL(`/api/events?t=${token}`, base), (res) => {
      let buf = "";
      res.on("data", (c) => {
        buf += c;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (chunk.startsWith("data: ")) events.push(JSON.parse(chunk.slice(6)));
        }
        if (until(events)) {
          req.destroy();
          resolve(events);
        }
      });
    });
    req.on("error", (e) => (e.code === "ECONNRESET" ? null : reject(e)));
  });
}

async function withServer(actions, fn) {
  const gui = createGuiServer({
    token: "tok",
    actions: { info: () => ({ workDir: "/w" }), ...actions },
  });
  const address = await gui.listen(0);
  const base = address.split("?")[0];
  try {
    await fn(base, gui);
  } finally {
    await gui.close();
  }
}

test("every request needs the launch token", async () => {
  await withServer({}, async (base) => {
    assert.equal((await request(base, "/")).status, 403);
    assert.equal((await request(base, "/", { token: "nope" })).status, 403);
    const ok = await request(base, "/", { token: "tok" });
    assert.equal(ok.status, 200);
    assert.match(ok.text, /<title>Canvas Scraper<\/title>/);
  });
});

test("requests for another host name are refused (DNS rebinding)", async () => {
  await withServer({}, async (base) => {
    const r = await request(base, "/api/info", { token: "tok", host: "evil.example.com" });
    assert.equal(r.status, 403);
  });
});

test("POSTs must be JSON", async () => {
  await withServer({}, async (base) => {
    const r = await request(base, "/api/prefs", { method: "POST", token: "tok", body: "a=1", type: "text/plain" });
    assert.equal(r.status, 415);
  });
});

test("a bad Canvas URL is rejected before anything starts", async () => {
  let ran = false;
  await withServer({ scrape: async () => (ran = true) }, async (base) => {
    const r = await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: "http://x" } });
    assert.equal(r.status, 400);
    assert.equal(ran, false);
  });
});

test("a scrape streams logs and progress, then its summary; a second run waits", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  let seen;
  const actions = {
    scrape: async (url, options, hooks) => {
      seen = options;
      hooks.onLog({ type: "NOTE", name: "X", message: "hello" });
      hooks.onProgress({ type: "course", index: 1, total: 1, name: "Econ" });
      await gate;
      return { outputDir: options.output, courseCount: 1, failedCourses: [] };
    },
    describeSummary: (s) => `Scraped ${s.courseCount} course(s).`,
  };
  await withServer(actions, async (base) => {
    const done = listen(base, "tok", (evs) => evs.some((e) => e.type === "job" && e.state === "done"));
    await new Promise((r) => setTimeout(r, 50)); // let the stream attach
    const first = await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL, m: true } });
    assert.equal(first.status, 200);
    const second = await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL } });
    assert.equal(second.status, 409);
    release();
    const events = await done;
    assert.equal(seen.m, true);
    assert.ok(events.some((e) => e.type === "log" && e.lines[0].includes("hello")));
    assert.ok(events.some((e) => e.type === "progress" && e.evt.name === "Econ"));
    const end = events.find((e) => e.type === "job" && e.state === "done");
    assert.equal(end.result.text, "Scraped 1 course(s).");
  });
});

test("login waits at its prompt until the page says continue", async () => {
  let continued = false;
  const actions = {
    login: async (url, options, hooks) => {
      await hooks.prompt("Sign in, then continue");
      continued = true;
    },
  };
  await withServer(actions, async (base) => {
    const prompted = listen(base, "tok", (evs) => evs.some((e) => e.type === "prompt" && e.message));
    await new Promise((r) => setTimeout(r, 50));
    await request(base, "/api/login", { method: "POST", token: "tok", body: { url: URL } });
    await prompted;
    assert.equal(continued, false);
    const finished = listen(base, "tok", (evs) => evs.some((e) => e.type === "job" && e.state === "done"));
    await new Promise((r) => setTimeout(r, 50));
    await request(base, "/api/continue", { method: "POST", token: "tok", body: {} });
    await finished;
    assert.equal(continued, true);
  });
});

test("a failing job reports its error message", async () => {
  const actions = {
    retranscribe: async () => {
      throw new Error("no videos folder");
    },
  };
  await withServer(actions, async (base) => {
    const failed = listen(base, "tok", (evs) => evs.some((e) => e.type === "job" && e.state === "error"));
    await new Promise((r) => setTimeout(r, 50));
    await request(base, "/api/retranscribe", { method: "POST", token: "tok", body: {} });
    const events = await failed;
    assert.equal(events.find((e) => e.state === "error").error, "no videos folder");
  });
});

// ── Blocked links ────────────────────────────────────────────────────────────

const BLOCKED = "https://www.economist.com/finance/2026/01/01/article?a=1&b=2";

test("blocked links stream to the page and only those can be opened", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const opened = [];
  const actions = {
    scrape: async (url, options, hooks) => {
      hooks.onProgress({
        type: "blocked",
        url: BLOCKED,
        host: "economist.com",
        kind: "bot",
        reason: "bot-blocked: economist.com blocked the automated browser",
        courseName: "Econ",
      });
      await gate;
      return { outputDir: options.output, courseCount: 1, failedCourses: [] };
    },
    openUrl: (u) => {
      opened.push(u);
      return true;
    },
  };
  await withServer(actions, async (base) => {
    const got = listen(base, "tok", (evs) => evs.some((e) => e.type === "blocked"));
    await new Promise((r) => setTimeout(r, 50));
    await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL } });
    const events = await got;
    assert.ok(events.some((e) => e.type === "blocked-reset"));
    const item = events.find((e) => e.type === "blocked").item;
    assert.match(item.id, /^[0-9a-f]{16}$/);
    assert.deepEqual(item, {
      id: item.id,
      url: BLOCKED,
      host: "economist.com",
      kind: "bot",
      reason: "bot-blocked: economist.com blocked the automated browser",
      courseName: "Econ",
      courseUrl: "",
      folder: path.join("Econ", "IMPORTED"),
    });
    // A blocked event is not also sent as generic progress.
    assert.ok(!events.some((e) => e.type === "progress" && e.evt.type === "blocked"));

    // A page that (re)connects gets the list back.
    const hello = (await listen(base, "tok", (evs) => evs.some((e) => e.type === "hello"))).find(
      (e) => e.type === "hello"
    );
    assert.deepEqual(hello.blocked.map((b) => b.url), [BLOCKED]);

    const ok = await request(base, "/api/open-url", { method: "POST", token: "tok", body: { url: BLOCKED } });
    assert.deepEqual(ok.json, { ok: true });
    for (const url of ["https://evil.example.com/", "file:///etc/passwd", 42]) {
      const r = await request(base, "/api/open-url", { method: "POST", token: "tok", body: { url } });
      assert.deepEqual(r.json, { ok: false });
    }
    assert.deepEqual(opened, [BLOCKED]);

    const noToken = await request(base, "/api/open-url", { method: "POST", body: { url: BLOCKED } });
    assert.equal(noToken.status, 403);
    release();
  });
});

test("the page lists blocked links with a panel and Open all", () => {
  assert.match(PAGE_HTML, /id="blockedCard"/);
  assert.match(PAGE_HTML, /id="openAllBlocked"/);
  assert.match(PAGE_HTML, /\/api\/open-url/);
});

// ── Canvas course links ──────────────────────────────────────────────────────

test("listed and scraped courses get Canvas links the page can open", async () => {
  const opened = [];
  const actions = {
    listCourses: async () => [
      { id: 38543, name: "Organizations Lab" },
      { id: 38545, name: "Global Strategy" },
    ],
    scrape: async (url, options, hooks) => {
      hooks.onProgress({ type: "course", index: 1, total: 1, name: "Econ", url: `${URL}/courses/777` });
      return { outputDir: options.output, courseCount: 1, failedCourses: [] };
    },
    openUrl: (u) => opened.push(u) > 0,
  };
  await withServer(actions, async (base) => {
    const r = await request(base, "/api/courses", { method: "POST", token: "tok", body: { url: URL } });
    assert.deepEqual(r.json.courses[0], {
      id: 38543,
      name: "Organizations Lab",
      url: `${URL}/courses/38543`,
    });
    const open = (url) => request(base, "/api/open-url", { method: "POST", token: "tok", body: { url } });
    assert.deepEqual((await open(`${URL}/courses/38545`)).json, { ok: true });
    // Not a course the server listed.
    assert.deepEqual((await open(`${URL}/courses/1`)).json, { ok: false });

    const done = listen(base, "tok", (evs) => evs.some((e) => e.type === "job" && e.state === "done"));
    await new Promise((res) => setTimeout(res, 50));
    await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL } });
    const events = await done;
    assert.ok(events.some((e) => e.type === "progress" && e.evt.url === `${URL}/courses/777`));
    assert.deepEqual((await open(`${URL}/courses/777`)).json, { ok: true });
    assert.deepEqual(opened, [`${URL}/courses/38545`, `${URL}/courses/777`]);
  });
});

test("the page links course names to Canvas", () => {
  assert.match(PAGE_HTML, /id="courseLink"/);
  assert.match(PAGE_HTML, /Open in Canvas/);
});

// ── Drop zones: importing a file onto a blocked link ─────────────────────────

/** POSTs raw bytes the way the page's drop zone does. */
function upload(base, { id, name, data, token = "tok", type = "application/octet-stream", extraQuery = "" }) {
  const u = new globalThis.URL(`/api/import-file?id=${encodeURIComponent(id || "")}${extraQuery}`, base);
  if (token) u.searchParams.set("t", token);
  return new Promise((resolve, reject) => {
    const req = http.request(
      u,
      {
        method: "POST",
        headers: { "content-type": type, ...(name != null ? { "x-filename": encodeURIComponent(name) } : {}) },
      },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not json */
          }
          resolve({ status: res.statusCode, json });
        });
      }
    );
    req.on("error", reject);
    req.end(data);
  });
}

const LIB_A = "https://library.example.edu/permalink/INST/abc/cdi_book_9780000000001";
const LIB_B = "https://library.example.edu/permalink/INST/abc/alma990000000000001";

/**
 * Runs a fake scrape that reports two blocked links in two different courses
 * (the second also linked from a second folder), then hands the test a server
 * whose importFile is the real core importer writing into a temp output.
 */
async function withBlockedRun(fn, { holdJob = false } = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "gui-drop-"));
  const dirA = path.join(out, "Leadership", "MODULES", "Week 1");
  const dirB = path.join(out, "Strategy", "ASSIGNMENTS", "Case prep", "Reading");
  const dirB2 = path.join(out, "Strategy", "MODULES", "Week 3");
  let release;
  const gate = new Promise((r) => (release = r));
  const prevPrinter = helpers.printer;
  const actions = {
    scrape: async (url, options, hooks) => {
      const send = (u, courseName, courseUrl, destDir) =>
        hooks.onProgress({ type: "blocked", url: u, host: "library.example.edu", kind: "bot", reason: "bot-blocked: x", courseName, courseUrl, destDir });
      send(LIB_A, "Leadership", "https://canvas.example.edu/courses/1", dirA);
      send(LIB_B, "Strategy", "https://canvas.example.edu/courses/2", dirB);
      send(LIB_B, "Strategy", "https://canvas.example.edu/courses/2", dirB2);
      // A repeat of the same link and folder is one gap, not two.
      send(LIB_B, "Strategy", "https://canvas.example.edu/courses/2", dirB);
      if (holdJob) await gate;
      return { outputDir: options.output, courseCount: 2, failedCourses: [] };
    },
    importFile: (src, gap, opts) => {
      helpers.setPrinter(() => {});
      try {
        return importToGap(src, gap, opts);
      } finally {
        helpers.setPrinter(prevPrinter);
      }
    },
  };
  try {
    await withServer(actions, async (base) => {
      const got = listen(base, "tok", (evs) => evs.filter((e) => e.type === "blocked").length >= 3 && (holdJob || evs.some((e) => e.type === "job" && e.state === "done")));
      await new Promise((r) => setTimeout(r, 50));
      await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL, output: out } });
      const events = await got;
      const items = events.filter((e) => e.type === "blocked").map((e) => e.item);
      await fn({ base, out, items, dirA, dirB, dirB2, release });
      release();
    });
  } finally {
    release();
    fs.rmSync(out, { recursive: true, force: true });
  }
}

test("each blocked link gets its own gap id; repeats are merged", async () => {
  await withBlockedRun(async ({ items }) => {
    assert.equal(items.length, 3);
    assert.equal(new Set(items.map((i) => i.id)).size, 3);
    assert.deepEqual(
      items.map((i) => i.folder),
      [
        path.join("Leadership", "MODULES", "Week 1"),
        path.join("Strategy", "ASSIGNMENTS", "Case prep", "Reading"),
        path.join("Strategy", "MODULES", "Week 3"),
      ]
    );
    // The page never sees the server's absolute paths or output folder.
    for (const i of items) {
      assert.equal("destDir" in i, false);
      assert.equal("output" in i, false);
    }
  });
});

test("a file dropped on a link is filed into that link's course and folder", async () => {
  await withBlockedRun(async ({ base, out, items, dirA, dirB, dirB2 }) => {
    const [a, b, b2] = items;
    const ra = await upload(base, { id: a.id, name: "reading.pdf", data: Buffer.from("%PDF-A") });
    assert.equal(ra.status, 200, JSON.stringify(ra.json));
    const rb = await upload(base, { id: b.id, name: "reading.pdf", data: Buffer.from("%PDF-B") });
    const rb2 = await upload(base, { id: b2.id, name: "reading.pdf", data: Buffer.from("%PDF-B2") });
    assert.equal(rb.status, 200);
    assert.equal(rb2.status, 200);

    // Same filename, three gaps: each lands in its own folder with its own bytes.
    assert.equal(fs.readFileSync(path.join(dirA, "reading.pdf"), "utf8"), "%PDF-A");
    assert.equal(fs.readFileSync(path.join(dirB, "reading.pdf"), "utf8"), "%PDF-B");
    assert.equal(fs.readFileSync(path.join(dirB2, "reading.pdf"), "utf8"), "%PDF-B2");
    assert.equal(ra.json.dest, path.join(dirA, "reading.pdf"));
    assert.equal(ra.json.shown, path.join("Leadership", "MODULES", "Week 1", "reading.pdf"));

    // Provenance is the gap's own link and course.
    const sideA = JSON.parse(fs.readFileSync(path.join(dirA, "reading.pdf.imported.json"), "utf8"));
    assert.equal(sideA.url, LIB_A);
    assert.equal(sideA.courseName, "Leadership");
    assert.equal(sideA.courseUrl, "https://canvas.example.edu/courses/1");
    const sideB = JSON.parse(fs.readFileSync(path.join(dirB, "reading.pdf.imported.json"), "utf8"));
    assert.equal(sideB.url, LIB_B);
    assert.equal(sideB.courseName, "Strategy");

    // Nothing leaked into the other course.
    assert.equal(fs.existsSync(path.join(out, "Leadership", "MODULES", "Week 3")), false);
    assert.equal(fs.readdirSync(path.join(out, "Leadership")).join(), "MODULES");
  });
});

test("the page can't choose where a dropped file goes", async () => {
  await withBlockedRun(async ({ base, out, items, dirA }) => {
    const evil = path.join(os.tmpdir(), "elsewhere");
    const r = await upload(base, {
      id: items[0].id,
      name: "../../../escape.pdf",
      data: Buffer.from("x"),
      extraQuery: `&dest=${encodeURIComponent(evil)}&destDir=${encodeURIComponent(evil)}`,
    });
    assert.equal(r.status, 200);
    // The name loses its folders and the query's dest is ignored.
    assert.equal(r.json.dest, path.join(dirA, "escape.pdf"));
    assert.ok(fs.existsSync(path.join(dirA, "escape.pdf")));
    assert.equal(fs.existsSync(path.join(out, "..", "escape.pdf")), false);
  });
});

test("dropping again keeps both copies and the page hears about each import", async () => {
  await withBlockedRun(async ({ base, items, dirA }) => {
    const heard = listen(base, "tok", (evs) => evs.filter((e) => e.type === "blocked-imported").length >= 2);
    await new Promise((r) => setTimeout(r, 50));
    await upload(base, { id: items[0].id, name: "ch1.pdf", data: Buffer.from("one") });
    await upload(base, { id: items[0].id, name: "ch1.pdf", data: Buffer.from("two") });
    const evs = (await heard).filter((e) => e.type === "blocked-imported");
    assert.deepEqual(evs.map((e) => e.id), [items[0].id, items[0].id]);
    assert.deepEqual(evs.map((e) => path.basename(e.imported.dest)), ["ch1.pdf", "ch1 (1).pdf"]);
    assert.equal(fs.readFileSync(path.join(dirA, "ch1.pdf"), "utf8"), "one");
    assert.equal(fs.readFileSync(path.join(dirA, "ch1 (1).pdf"), "utf8"), "two");

    // A page that reloads sees which links already have a file.
    const hello = (await listen(base, "tok", (e) => e.some((x) => x.type === "hello"))).find((x) => x.type === "hello");
    const a = hello.blocked.find((b) => b.id === items[0].id);
    assert.equal(a.imported.length, 2);
    assert.equal(hello.blocked.find((b) => b.id === items[1].id).imported, undefined);
  });
});

test("imports are refused for unknown links, bad requests, and mid-run", async () => {
  await withBlockedRun(
    async ({ base, items, dirA, release }) => {
      const id = items[0].id;
      // Still scraping: the output may be reorganized at the end of the run.
      const busy = await upload(base, { id, name: "a.pdf", data: Buffer.from("x") });
      assert.equal(busy.status, 409);
      release();
      await new Promise((r) => setTimeout(r, 50));

      assert.equal((await upload(base, { id: "0000000000000000", name: "a.pdf", data: Buffer.from("x") })).status, 404);
      assert.equal((await upload(base, { id, name: "a.pdf", data: Buffer.from("x"), token: "" })).status, 403);
      assert.equal((await upload(base, { id, name: "a.pdf", data: Buffer.from("x"), type: "text/plain" })).status, 415);
      assert.equal((await upload(base, { id, name: "a.pdf", data: Buffer.alloc(0) })).status, 400);
      assert.equal(fs.existsSync(dirA), false, "nothing was written by a refused import");

      // Once the run is over the same drop works.
      assert.equal((await upload(base, { id, name: "a.pdf", data: Buffer.from("x") })).status, 200);
    },
    { holdJob: true }
  );
});

test("pickBlocked keys a gap by link, course and folder", () => {
  const evt = { url: LIB_A, courseName: "C", courseUrl: "https://c/courses/1", destDir: "out/C/MODULES/W1" };
  const a = pickBlocked(evt, "out");
  assert.equal(a.item.id, pickBlocked({ ...evt }, "out").item.id);
  assert.notEqual(a.item.id, pickBlocked({ ...evt, destDir: "out/C/MODULES/W2" }, "out").item.id);
  assert.notEqual(a.item.id, pickBlocked({ ...evt, courseUrl: "https://c/courses/2" }, "out").item.id);
  assert.notEqual(a.item.id, pickBlocked(evt, "other").item.id);
  assert.equal(a.item.folder, path.join("C", "MODULES", "W1"));
  assert.equal(a.gap.destDir, "out/C/MODULES/W1");
  assert.equal(a.gap.output, "out");
});

test("uploadName keeps only a safe basename", () => {
  assert.equal(uploadName(encodeURIComponent("../../etc/passwd")), "passwd");
  assert.equal(uploadName(encodeURIComponent("..\\..\\boot.ini")), "boot.ini");
  assert.equal(uploadName(encodeURIComponent("Ch 1: Intro?.pdf")), "Ch 1- Intro-.pdf");
  assert.equal(uploadName(encodeURIComponent("..")), "imported-file");
  assert.equal(uploadName(""), "imported-file");
  assert.equal(uploadName("%E0%A4%A"), "%E0%A4%A".replace(/%/g, "-"));
});

test("the page has a drop zone on each blocked link", () => {
  assert.match(PAGE_HTML, /\/api\/import-file/);
  assert.match(PAGE_HTML, /application\/octet-stream/);
  assert.match(PAGE_HTML, /Drop the saved file here/);
  assert.match(PAGE_HTML, /Files into: /);
  assert.match(PAGE_HTML, /blocked-imported/);
});

// ── Grouping by course ───────────────────────────────────────────────────────

test("blocked items carry their course so the page can group them", async () => {
  await withBlockedRun(async ({ base, items }) => {
    assert.deepEqual(
      items.map((i) => [i.courseName, i.courseUrl]),
      [
        ["Leadership", "https://canvas.example.edu/courses/1"],
        ["Strategy", "https://canvas.example.edu/courses/2"],
        ["Strategy", "https://canvas.example.edu/courses/2"],
      ]
    );
  });
});

test("a blocked link's course page can be opened from its heading", async () => {
  const opened = [];
  const actions = {
    scrape: async (url, options, hooks) => {
      hooks.onProgress({ type: "blocked", url: LIB_A, kind: "bot", reason: "bot-blocked: x", courseName: "Leadership", courseUrl: "https://canvas.example.edu/courses/1", destDir: "" });
      return { outputDir: options.output, courseCount: 1, failedCourses: [] };
    },
    openUrl: (u) => (opened.push(u), true),
  };
  await withServer(actions, async (base) => {
    const got = listen(base, "tok", (evs) => evs.some((e) => e.type === "job" && e.state === "done"));
    await new Promise((r) => setTimeout(r, 50));
    await request(base, "/api/scrape", { method: "POST", token: "tok", body: { url: URL } });
    await got;
    const open = (url) => request(base, "/api/open-url", { method: "POST", token: "tok", body: { url } });
    assert.deepEqual((await open("https://canvas.example.edu/courses/1")).json, { ok: true });
    assert.deepEqual((await open("https://canvas.example.edu/courses/999")).json, { ok: false });
    assert.deepEqual(opened, ["https://canvas.example.edu/courses/1"]);
  });
});

test("pickBlocked passes only an https course URL to the page", () => {
  assert.equal(pickBlocked({ url: LIB_A, courseUrl: "javascript:alert(1)" }).item.courseUrl, "");
  assert.equal(pickBlocked({ url: LIB_A }).item.courseUrl, "");
  assert.equal(pickBlocked({ url: LIB_A, courseUrl: "https://c/courses/1" }).item.courseUrl, "https://c/courses/1");
});

test("the page groups blocked links under a heading per course", () => {
  assert.match(PAGE_HTML, /function courseGroup\(item\)/);
  assert.match(PAGE_HTML, /class="course-groups" id="blockedList"/);
  assert.match(PAGE_HTML, /Open these/);
  assert.match(PAGE_HTML, /Other links/);
});
