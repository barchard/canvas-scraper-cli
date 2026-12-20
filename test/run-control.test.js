import { test } from "node:test";
import assert from "node:assert/strict";
import http from "http";
import { EventEmitter } from "events";

import { RunControl, CancelledError, isCancelled } from "../core/runControl.js";
import { createGuiServer, pickPrefs, withCourseUrls } from "../gui/server.js";
import helpers from "../scrapers/helpers.js";
import { PAGE_HTML } from "../gui/page.js";
import { killTree, descendants } from "../core/processTree.js";
import { spawn } from "child_process";

const URL = "https://canvas.example.edu";
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

// ── RunControl ───────────────────────────────────────────────────────────────

test("a checkpoint passes while running and waits while paused", async () => {
  const c = new RunControl();
  await c.checkpoint();
  assert.equal(c.pause(), true);
  assert.equal(c.state, "paused");
  let passed = false;
  const p = c.checkpoint().then(() => (passed = true));
  await tick();
  assert.equal(passed, false);
  assert.equal(c.resume(), true);
  await p;
  assert.equal(passed, true);
});

test("cancel throws at waiting and later checkpoints and runs cancel hooks once", async () => {
  const c = new RunControl();
  let hooks = 0;
  c.onCancel(() => hooks++);
  c.pause();
  const waiting = c.checkpoint();
  c.cancel();
  await assert.rejects(waiting, (e) => isCancelled(e) && e instanceof CancelledError);
  await assert.rejects(c.checkpoint(), CancelledError);
  assert.equal(c.cancel(), false);
  assert.equal(c.resume(), false);
  assert.equal(c.pause(), false);
  assert.equal(hooks, 1);
  // Hooks added after a cancel run at once.
  c.onCancel(() => hooks++);
  assert.equal(hooks, 2);
});

test("state changes are reported to listeners", () => {
  const c = new RunControl();
  const seen = [];
  c.onChange((s) => seen.push(s));
  c.pause();
  c.pause();
  c.resume();
  c.cancel();
  assert.deepEqual(seen, ["paused", "running", "cancelled"]);
});

// ── Helpers ──────────────────────────────────────────────────────────────────

test("helpers checkpoints follow the run control and kill children on cancel", async () => {
  const c = new RunControl();
  const prev = helpers.runControl;
  helpers.setRunControl(c);
  try {
    await helpers.checkpoint();
    const child = new EventEmitter();
    let killed = 0;
    child.kill = () => killed++;
    child.once("exit", helpers.killOnCancel(child, (c) => c.kill()));
    const done = new EventEmitter();
    done.kill = () => killed++;
    done.once("exit", helpers.killOnCancel(done, (c) => c.kill()));
    done.emit("exit", 0); // finished before the cancel: never killed
    c.cancel();
    assert.equal(killed, 1);
    assert.equal(helpers.isCancelled(), true);
    await assert.rejects(helpers.checkpoint(), CancelledError);
  } finally {
    helpers.setRunControl(prev);
  }
  await helpers.checkpoint(); // no control: a no-op
});

test("after a cancel, errors from the unwinding run are not logged", () => {
  const c = new RunControl();
  const prevControl = helpers.runControl;
  const prevPrinter = helpers.printer;
  const lines = [];
  helpers.setPrinter((r) => lines.push(r.type));
  helpers.setRunControl(c);
  try {
    c.cancel();
    helpers.print("ERROR", "X", "boom", 0);
    helpers.print("WARNING", "X", "hmm", 0);
    helpers.print("NOTE", "X", "fine", 0);
  } finally {
    helpers.setRunControl(prevControl);
    helpers.setPrinter(prevPrinter);
  }
  assert.deepEqual(lines, ["NOTE"]);
});

// ── Server ───────────────────────────────────────────────────────────────────

function post(base, path, body = {}) {
  const u = new globalThis.URL(path, base);
  u.searchParams.set("t", "tok");
  return new Promise((resolve, reject) => {
    const req = http.request(u, { method: "POST", headers: { "content-type": "application/json" } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(data || "{}") }));
    });
    req.on("error", reject);
    req.end(JSON.stringify(body));
  });
}

function get(base, path) {
  return new Promise((resolve, reject) => {
    http.get(new globalThis.URL(`${path}?t=tok`, base), (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve(JSON.parse(data)));
    }).on("error", reject);
  });
}

function listen(base, until) {
  return new Promise((resolve, reject) => {
    const events = [];
    const req = http.get(new globalThis.URL("/api/events?t=tok", base), (res) => {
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
  const gui = createGuiServer({ token: "tok", actions: { info: () => ({ workDir: "/w" }), ...actions } });
  const base = (await gui.listen(0)).split("?")[0];
  try {
    await fn(base, gui);
  } finally {
    await gui.close();
  }
}

/** A fake scrape that walks `items` checkpoints, like the real one. */
function fakeScrape(items, progress) {
  return async (url, options, hooks) => {
    for (let i = 0; i < items; i++) {
      await hooks.control.checkpoint();
      progress.push(i);
      await tick(10);
    }
    return { outputDir: options.output, courseCount: 1, failedCourses: [] };
  };
}

test("a scrape can be paused, resumed and run to the end", async () => {
  const progress = [];
  await withServer({ scrape: fakeScrape(6, progress) }, async (base) => {
    const done = listen(base, (evs) => evs.some((e) => e.type === "job" && e.state === "done"));
    await tick(50);
    await post(base, "/api/scrape", { url: URL });
    await tick(15);
    const r = await post(base, "/api/pause");
    assert.equal(r.json.state, "paused");
    const info = await get(base, "/api/info");
    assert.equal(info.paused, true);
    assert.equal(info.pausable, true);
    const at = progress.length;
    await tick(60);
    assert.ok(progress.length <= at + 1, "no more items start while paused");
    assert.equal((await post(base, "/api/resume")).json.state, "running");
    const events = await done;
    assert.equal(progress.length, 6);
    const states = events.filter((e) => e.type === "job").map((e) => e.state);
    assert.deepEqual(states, ["running", "paused", "running", "done"]);
  });
});

test("cancel ends a scrape as cancelled, even while paused", async () => {
  const progress = [];
  await withServer({ scrape: fakeScrape(50, progress) }, async (base, gui) => {
    const done = listen(base, (evs) => evs.some((e) => e.type === "job" && e.state === "cancelled"));
    await tick(50);
    await post(base, "/api/scrape", { url: URL });
    await tick(15);
    await post(base, "/api/pause");
    await post(base, "/api/cancel");
    const events = await done;
    assert.ok(progress.length < 50);
    assert.ok(!events.some((e) => e.type === "job" && e.state === "error"));
    // Cancelling while it winds down, then cancelled exactly once, at the end.
    const states = events.filter((e) => e.type === "job").map((e) => e.state);
    assert.deepEqual(states, ["running", "paused", "cancelling", "cancelled"]);
    await tick();
    assert.equal(gui.busy(), false);
  });
});

test("pause and cancel need a pausable job", async () => {
  await withServer({}, async (base) => {
    assert.equal((await post(base, "/api/pause")).status, 409);
    assert.equal((await post(base, "/api/cancel")).status, 409);
  });
});

test("closing the server cancels a running scrape", async () => {
  let control;
  const gui = createGuiServer({
    token: "tok",
    actions: {
      info: () => ({}),
      scrape: async (u, o, hooks) => {
        control = hooks.control;
        await new Promise(() => {});
      },
    },
  });
  const base = (await gui.listen(0)).split("?")[0];
  await post(base, "/api/scrape", { url: URL });
  await tick();
  await gui.close();
  assert.equal(control.cancelled, true);
});

// ── Saved course choices ─────────────────────────────────────────────────────

test("pickPrefs keeps the loaded course list and the ticked course ids", () => {
  const p = pickPrefs({
    url: URL,
    coursesUrl: URL,
    courses: [{ id: 101, name: "Econ", url: "https://evil" }, { id: {}, name: "bad" }, { name: "no id" }],
    courseIds: [101, "102", { x: 1 }],
  });
  assert.deepEqual(p.courses, [{ id: "101", name: "Econ" }]);
  assert.deepEqual(p.courseIds, ["101", "102"]);
  assert.equal(p.coursesUrl, URL);
});

test("saved courses get links rebuilt from the saved Canvas URL", () => {
  const p = withCourseUrls({ coursesUrl: URL, courses: [{ id: "7", name: "Fin" }], courseIds: ["7"] });
  assert.deepEqual(p.courses, [{ id: "7", name: "Fin", url: `${URL}/courses/7` }]);
  const bad = withCourseUrls({ coursesUrl: "javascript:alert(1)", courses: [{ id: "7", name: "Fin" }], courseIds: ["7"] });
  assert.equal(bad.courses, undefined);
  assert.equal(bad.courseIds, undefined);
  assert.equal(withCourseUrls(null), null);
});

test("the info route returns saved courses, and their Canvas pages can be opened", async () => {
  const opened = [];
  const saved = { url: URL, coursesUrl: URL, courses: [{ id: "7", name: "Fin" }], courseIds: ["7"] };
  await withServer({ loadPrefs: () => saved, openUrl: (u) => opened.push(u) }, async (base) => {
    const info = await get(base, "/api/info");
    assert.deepEqual(info.prefs.courseIds, ["7"]);
    assert.equal(info.prefs.courses[0].url, `${URL}/courses/7`);
    assert.equal((await post(base, "/api/open-url", { url: `${URL}/courses/7` })).json.ok, true);
    assert.equal((await post(base, "/api/open-url", { url: `${URL}/courses/8` })).json.ok, false);
  });
});

test("the page has pause, resume and cancel buttons and saves course choices", () => {
  for (const id of ["pauseBtn", "resumeBtn", "cancelBtn", "pausedPill"]) assert.match(PAGE_HTML, new RegExp(`id="${id}"`));
  assert.match(PAGE_HTML, /\/api\/pause/);
  assert.match(PAGE_HTML, /\/api\/resume/);
  assert.match(PAGE_HTML, /\/api\/cancel/);
  assert.match(PAGE_HTML, /f\.courseIds = tickedCourseIds\(\)/);
});

// ── Restoring after the options or course list changed ───────────────────────

test("every option on the page is saved and passed to the scrape", async () => {
  const { OPTION_FLAGS } = await import("../gui/server.js");
  const onPage = [...PAGE_HTML.matchAll(/data-k="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...onPage].sort(), [...OPTION_FLAGS].sort());
});

test("prefs from an older or newer version keep only what still applies", () => {
  const p = withCourseUrls({
    url: URL,
    a: true,
    oldOption: true, // removed since
    v: "yes", // wrong type
    coursesUrl: URL,
    courses: [{ id: 1, name: "Econ" }, { id: 1, name: "Econ again" }, { id: 2 }, { id: "../x", name: "bad" }, null, 7],
    courseIds: [1, 99, "2", 1], // 99 is no longer listed
  });
  assert.equal("oldOption" in p, false);
  assert.equal("v" in p, false);
  assert.equal(p.a, true);
  assert.deepEqual(p.courses.map((c) => [c.id, c.name]), [["1", "Econ"], ["2", "Course 2"]]);
  assert.deepEqual(p.courseIds, ["1", "2"]);
});

test("unusable prefs files restore as nothing", () => {
  for (const bad of [null, 0, "text", [], [1, 2], { courses: "x", courseIds: {} }, { courses: [], courseIds: ["1"] }]) {
    const p = withCourseUrls(bad);
    assert.ok(p === null || (p.courses === undefined && p.courseIds === undefined), JSON.stringify(bad));
  }
  // Ticks with no list are dropped.
  assert.equal(withCourseUrls({ courseIds: ["1"] }).courseIds, undefined);
});

test("the page still loads when the prefs file can't be read", async () => {
  await withServer({ loadPrefs: () => { throw new Error("EACCES"); } }, async (base) => {
    const info = await get(base, "/api/info");
    assert.equal(info.prefs, null);
    assert.equal(info.workDir, "/w");
  });
});

// ── Stopping a download's whole process tree ─────────────────────────────────

test("descendants lists a process's children and grandchildren, deepest first", () => {
  const ps = ["  10     1", "  11    10", "  12    11", "  13    10", "  14     1", "junk"].join("\n");
  assert.deepEqual(descendants(10, ps), [12, 11, 13]);
  assert.deepEqual(descendants(99, ps), []);
});

test("killTree signals the children before the parent, and uses taskkill on Windows", () => {
  const killed = [];
  const exec = () => "100 1\n101 100\n102 101\n";
  killTree({ pid: 100 }, { platform: "darwin", exec, kill: (pid, sig) => killed.push([pid, sig]) });
  assert.deepEqual(killed, [[102, "SIGTERM"], [101, "SIGTERM"], [100, "SIGTERM"]]);

  const calls = [];
  killTree({ pid: 7 }, { platform: "win32", exec: (cmd, args) => calls.push([cmd, ...args]) });
  assert.deepEqual(calls, [["taskkill", "/pid", "7", "/T", "/F"]]);

  let fallback = 0;
  killTree({ pid: 5, kill: () => fallback++ }, { platform: "linux", exec: () => { throw new Error("no ps"); } });
  assert.equal(fallback, 1);
});

test("killTree stops a shell and the command it started", { skip: process.platform === "win32" }, async () => {
  // A shell that starts a long sleep in the background, then waits on it.
  const child = spawn("sh", ["-c", "sleep 30 & echo $!; wait"], { stdio: ["ignore", "pipe", "ignore"] });
  const grandchild = await new Promise((r) => child.stdout.once("data", (d) => r(Number(String(d).trim()))));
  const exited = new Promise((r) => child.once("exit", r));
  killTree(child);
  await exited;
  await tick(100);
  assert.throws(() => process.kill(grandchild, 0), "the background sleep was stopped too");
});

test("the page keeps a cancelled run locked until it has really stopped", () => {
  assert.match(PAGE_HTML, /evt\.state === "cancelling"\) showCancelling\(\)/);
  assert.match(PAGE_HTML, /id="coursePrefix"/);
  assert.match(PAGE_HTML, /"Stopped during: "/);
  assert.match(PAGE_HTML, /Pausing…/);
});
