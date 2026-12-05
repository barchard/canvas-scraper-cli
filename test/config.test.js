import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { loadConfig, mergeConfig, DEFAULT_CONFIG } from "../core/config.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "config-test-"));

test("no config.json falls back to the built-in defaults", () => {
  const cfg = loadConfig(path.join(tmp(), "config.json"));
  assert.deepEqual(cfg, DEFAULT_CONFIG);
  assert.ok(cfg.selectors.module.itemSelector, "defaults include the scraper selectors");
});

test("a partial config.json only overrides what it sets", () => {
  const file = path.join(tmp(), "config.json");
  fs.writeFileSync(file, JSON.stringify({ videosTabLabel: "Lectures", selectors: { quiz: { itemSelector: ".x" } } }));
  const cfg = loadConfig(file);
  assert.equal(cfg.videosTabLabel, "Lectures");
  assert.equal(cfg.selectors.quiz.itemSelector, ".x");
  assert.equal(cfg.selectors.quiz.headerSelector, DEFAULT_CONFIG.selectors.quiz.headerSelector);
  assert.deepEqual(cfg.selectors.module, DEFAULT_CONFIG.selectors.module);
});

test("invalid JSON is still an error", () => {
  const file = path.join(tmp(), "config.json");
  fs.writeFileSync(file, "{ not json");
  assert.throws(() => loadConfig(file), /Could not read config/);
});

test("arrays replace rather than merge", () => {
  assert.deepEqual(mergeConfig({ a: [1, 2] }, { a: [3] }), { a: [3] });
});
