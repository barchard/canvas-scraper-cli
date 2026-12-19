import { test } from "node:test";
import assert from "node:assert/strict";

import {
  findOnPath,
  addCommonToolDirs,
  checkDependencies,
  addVersions,
  parseVersion,
  summarizeDependencies,
  dependencyLines,
} from "../core/deps.js";

test("findOnPath returns the first executable match on PATH", () => {
  const have = new Set(["/b/yt-dlp", "/c/yt-dlp"]);
  const found = findOnPath("yt-dlp", {
    platform: "darwin",
    env: { PATH: "/a:/b:/c" },
    isExecutable: (p) => have.has(p),
  });
  assert.equal(found, "/b/yt-dlp");
  assert.equal(findOnPath("ffmpeg", { platform: "darwin", env: { PATH: "/a:/b" }, isExecutable: () => false }), null);
});

test("findOnPath on Windows tries PATHEXT extensions and ; separators", () => {
  const found = findOnPath("ffmpeg", {
    platform: "win32",
    env: { Path: "C:\\tools;C:\\scoop\\shims", PATHEXT: ".EXE;.CMD" },
    isExecutable: (p) => p === "C:\\scoop\\shims\\ffmpeg.EXE",
  });
  assert.equal(found, "C:\\scoop\\shims\\ffmpeg.EXE");
});

test("addCommonToolDirs adds Homebrew to a Finder-style PATH, once", () => {
  const env = { PATH: "/usr/bin:/bin" };
  const exists = (d) => d === "/opt/homebrew/bin" || d === "/Users/u/.local/bin";
  const added = addCommonToolDirs({ platform: "darwin", env, home: "/Users/u", exists });
  assert.deepEqual(added, ["/opt/homebrew/bin", "/Users/u/.local/bin"]);
  assert.equal(env.PATH, "/usr/bin:/bin:/opt/homebrew/bin:/Users/u/.local/bin");
  assert.deepEqual(addCommonToolDirs({ platform: "darwin", env, home: "/Users/u", exists }), []);
});

test("addCommonToolDirs leaves Windows alone", () => {
  const env = { PATH: "C:\\x" };
  assert.deepEqual(addCommonToolDirs({ platform: "win32", env, exists: () => true }), []);
  assert.equal(env.PATH, "C:\\x");
});

const fakeFind = (have) => (bin) => (have[bin] ? have[bin] : null);

test("checkDependencies reports found tools with their paths", () => {
  const list = checkDependencies({
    platform: "darwin",
    chrome: () => "/Applications/Google Chrome.app",
    find: fakeFind({ "yt-dlp": "/opt/homebrew/bin/yt-dlp", ffmpeg: "/opt/homebrew/bin/ffmpeg", mlx_whisper: "/u/bin/mlx_whisper" }),
    config: {},
  });
  const by = Object.fromEntries(list.map((d) => [d.id, d]));
  assert.equal(by.chrome.found, true);
  assert.equal(by.chrome.level, "required");
  assert.equal(by["yt-dlp"].path, "/opt/homebrew/bin/yt-dlp");
  assert.equal(by.ffmpeg.found, true);
  assert.equal(by.deno.found, false);
  assert.equal(by.deno.install, "brew install deno");
  assert.equal(by.transcriber.name, "Transcriber (mlx_whisper)");
  assert.equal(by.transcriber.path, "/u/bin/mlx_whisper");
});

test("a configured transcribeCommand is checked by its program name", () => {
  const list = checkDependencies({
    platform: "linux",
    chrome: () => null,
    find: fakeFind({}),
    config: { transcribeCommand: "my-whisper {} --out {dir}" },
  });
  const t = list.find((d) => d.id === "transcriber");
  assert.equal(t.name, "Transcriber (my-whisper)");
  assert.equal(t.found, false);
  assert.match(t.detail, /isn't on PATH/);
});

test("missing tools get platform install hints", () => {
  const list = checkDependencies({ platform: "win32", chrome: () => null, find: fakeFind({}), config: {} });
  assert.equal(list.find((d) => d.id === "yt-dlp").install, "scoop install yt-dlp");
  assert.match(list.find((d) => d.id === "chrome").install, /scoop/);
});

test("summary flags missing required/recommended tools but not optional ones", () => {
  const base = { platform: "darwin", chrome: () => "/c", config: {} };
  const allButOptional = checkDependencies({ ...base, find: fakeFind({ "yt-dlp": "/y", ffmpeg: "/f" }) });
  const s1 = summarizeDependencies(allButOptional);
  assert.equal(s1.ok, true);
  assert.match(s1.text, /3 of 5 found · missing Deno, Transcriber/);

  const noYtDlp = checkDependencies({ ...base, find: fakeFind({ ffmpeg: "/f" }) });
  assert.equal(summarizeDependencies(noYtDlp).ok, false);
});

test("dependencyLines shows a path when found and an install command when missing", () => {
  const list = checkDependencies({ platform: "darwin", chrome: () => null, find: fakeFind({ "yt-dlp": "/y" }), config: {} });
  const lines = dependencyLines(list);
  const chrome = lines[0];
  assert.equal(chrome.tone, "error");
  assert.match(chrome.text, /Google Chrome: missing \(required/);
  assert.match(chrome.sub, /Install: brew install --cask google-chrome/);
  const yt = lines[1];
  assert.equal(yt.mark, "✔");
  assert.equal(yt.sub, "/y");
  const deno = lines.find((l) => l.text.startsWith("Deno"));
  assert.equal(deno.tone, "muted");
});

test("parseVersion understands each tool's version output", () => {
  assert.equal(parseVersion("2026.12.12\n"), "2026.12.12");
  assert.equal(parseVersion("ffmpeg version 7.1.1 Copyright (c) 2000-2025\nbuilt with"), "7.1.1");
  assert.equal(parseVersion("deno 2.4.2 (stable, release, aarch64-apple-darwin)\nv8 13.7"), "2.4.2");
  assert.equal(parseVersion(""), null);
});

test("addVersions asks only found tools that report a version", async () => {
  const asked = [];
  const list = checkDependencies({ platform: "darwin", chrome: () => "/c", find: fakeFind({ "yt-dlp": "/y" }), config: {} });
  await addVersions(list, async (file, flag) => {
    asked.push([file, flag]);
    return "1.2.3";
  });
  assert.deepEqual(asked, [["/y", "--version"]]);
  assert.equal(list.find((d) => d.id === "yt-dlp").version, "1.2.3");
  assert.equal(list.find((d) => d.id === "chrome").version, null);
});
