import { test } from "node:test";
import assert from "node:assert/strict";
import { Writable, PassThrough } from "stream";
import React from "react";
import { render } from "ink";

import { isWebUrl, openUrl, openUrlCommand, terminalLink } from "../core/openUrl.js";
import helpers from "../scrapers/helpers.js";
import { App } from "../tui/app.js";

const URL1 = "https://www.economist.com/finance/2026/01/01/article?a=1&b=2";

// ── Opening links ────────────────────────────────────────────────────────────

test("only http(s) URLs count as web links", () => {
  assert.equal(isWebUrl(URL1), true);
  assert.equal(isWebUrl("http://example.com/x"), true);
  for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "ftp://x", "", null, 42, "https://a.com/\"x", "https://a.com/ x"]) {
    assert.equal(isWebUrl(bad), false, String(bad));
  }
});

test("the opener never goes through a shell on Windows", () => {
  assert.deepEqual(openUrlCommand(URL1, "darwin"), ["open", [URL1]]);
  assert.deepEqual(openUrlCommand(URL1, "linux"), ["xdg-open", [URL1]]);
  assert.deepEqual(openUrlCommand(URL1, "win32"), ["rundll32", ["url.dll,FileProtocolHandler", URL1]]);
});

test("openUrl spawns the opener for web links and refuses anything else", () => {
  const calls = [];
  const fake = (cmd, args, opts) => {
    calls.push([cmd, args, opts.detached]);
    return { on() {}, unref() {} };
  };
  assert.equal(openUrl(URL1, fake), true);
  assert.equal(openUrl("file:///etc/passwd", fake), false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].at(-1), URL1);
  assert.equal(calls[0][2], true);
  assert.equal(openUrl(URL1, () => { throw new Error("ENOENT"); }), false);
});

test("terminalLink wraps text in an OSC 8 hyperlink", () => {
  assert.equal(terminalLink("here", URL1), `\u001b]8;;${URL1}\u0007here\u001b]8;;\u0007`);
  assert.equal(terminalLink("here", "javascript:alert(1)"), "here");
});

// ── Scraper events ───────────────────────────────────────────────────────────

test("notifyBlocked reports each URL once per run and infers the kind", () => {
  const seen = [];
  const prev = helpers.blockedSink;
  helpers.resetBlocked();
  helpers.setBlockedSink((b) => seen.push(b));
  try {
    helpers.notifyBlocked(URL1, "bot-blocked: economist.com blocked the automated browser");
    helpers.notifyBlocked(URL1, "bot-blocked: again");
    helpers.notifyBlocked("https://www.nytimes.com/a", "paywalled (high): HTTP 403 from nytimes.com");
    helpers.notifyBlocked("https://hbr.org/x", "anything", "paywall");
    assert.deepEqual(
      seen.map((b) => [b.url, b.host, b.kind]),
      [
        [URL1, "economist.com", "bot"],
        ["https://www.nytimes.com/a", "nytimes.com", "paywall"],
        ["https://hbr.org/x", "hbr.org", "paywall"],
      ]
    );
    helpers.resetBlocked();
    helpers.notifyBlocked(URL1, "bot-blocked: next run");
    assert.equal(seen.length, 4);
  } finally {
    helpers.setBlockedSink(prev);
    helpers.resetBlocked();
  }
});

test("notifyBlocked carries the course and folder, once per link and folder", () => {
  const seen = [];
  const prev = helpers.blockedSink;
  helpers.resetBlocked();
  helpers.setBlockedSink((b) => seen.push(b));
  try {
    helpers.notifyBlocked(URL1, "bot-blocked: x", "bot", "courses/A/MODULES/W1");
    helpers.notifyBlocked(URL1, "bot-blocked: x", "bot", "courses/A/MODULES/W1");
    helpers.notifyBlocked(URL1, "bot-blocked: x", "bot", "courses/A/ASSIGNMENTS/S/I/ASSIGNMENT");
    assert.deepEqual(
      seen.map((b) => b.destDir),
      ["courses/A/MODULES/W1", "courses/A/ASSIGNMENTS/S/I/ASSIGNMENT"]
    );
    for (const b of seen) {
      assert.equal(typeof b.courseUrl, "string");
      assert.equal(typeof b.courseName, "string");
    }
  } finally {
    helpers.setBlockedSink(prev);
    helpers.resetBlocked();
  }
});

test("notifyBlocked is silent without a front-end and survives a failing one", () => {
  const prev = helpers.blockedSink;
  helpers.resetBlocked();
  try {
    helpers.setBlockedSink(null);
    assert.doesNotThrow(() => helpers.notifyBlocked(URL1, "bot-blocked: x"));
    helpers.setBlockedSink(() => {
      throw new Error("ui gone");
    });
    assert.doesNotThrow(() => helpers.notifyBlocked("https://other.example/x", "bot-blocked: x"));
  } finally {
    helpers.setBlockedSink(prev);
    helpers.resetBlocked();
  }
});

// ── TUI ──────────────────────────────────────────────────────────────────────

test("the TUI lists blocked links as clickable terminal links", async () => {
  let out = "";
  const stdout = new Writable({
    write(c, e, cb) {
      out += c;
      cb();
    },
  });
  stdout.columns = 120;
  stdout.rows = 40;
  const stdin = new PassThrough();
  stdin.isTTY = false;
  const run = async (url, options, hooks) => {
    hooks.onProgress({ type: "blocked", url: URL1, host: "economist.com", kind: "bot", reason: "bot-blocked" });
    hooks.onProgress({ type: "blocked", url: URL1, host: "economist.com", kind: "bot", reason: "bot-blocked" });
    return { outputDir: "courses", courseCount: 1, courseTotal: 1, failedCourses: [], single: true };
  };
  let finished;
  const done = new Promise((r) => (finished = r));
  const app = render(
    React.createElement(App, {
      url: "https://canvas.example.edu/courses/1",
      options: { output: "courses" },
      run,
      onFinish: (e) => finished(e),
    }),
    { stdout, stdin, debug: true, patchConsole: false, exitOnCtrlC: false }
  );
  // No keyboard (stdin isn't a TTY), so it must not wait for a key press.
  assert.equal(await done, null);
  app.unmount();
  assert.match(out, /Needs your browser \(1\)/);
  assert.ok(out.includes(terminalLink(URL1, URL1)) || out.includes(`\u001b]8;;${URL1}\u0007`));
  assert.doesNotMatch(out, /Press o/);
});

test("with a keyboard the TUI waits: o opens every blocked link, Enter quits", async () => {
  let out = "";
  const stdout = new Writable({
    write(c, e, cb) {
      out += c;
      cb();
    },
  });
  stdout.columns = 120;
  stdout.rows = 40;
  const stdin = new PassThrough();
  stdin.isTTY = true;
  stdin.setRawMode = () => {};
  stdin.ref = () => {};
  stdin.unref = () => {};
  const URL2 = "https://www.nytimes.com/2026/01/01/x.html";
  const run = async (url, options, hooks) => {
    hooks.onProgress({ type: "blocked", url: URL1, host: "economist.com", kind: "bot", reason: "bot-blocked" });
    hooks.onProgress({ type: "blocked", url: URL2, host: "nytimes.com", kind: "paywall", reason: "paywalled" });
    return { outputDir: "courses", courseCount: 1, courseTotal: 1, failedCourses: [], single: true };
  };
  const opened = [];
  let finished = false;
  const app = render(
    React.createElement(App, {
      url: "https://canvas.example.edu/courses/1",
      options: { output: "courses" },
      run,
      openUrl: (u) => opened.push(u) > 0,
      onFinish: () => (finished = true),
    }),
    { stdout, stdin, debug: true, patchConsole: false, exitOnCtrlC: false }
  );
  const tick = (ms = 200) => new Promise((r) => setTimeout(r, ms));
  await tick();
  assert.match(out, /Press o to open them all/);
  assert.equal(finished, false);
  stdin.write("o");
  await tick(50);
  assert.deepEqual(opened, [URL1, URL2]);
  assert.match(out, /Opened 2 link\(s\)/);
  stdin.write("\r");
  await tick();
  assert.equal(finished, true);
  app.unmount();
});
