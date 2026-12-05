import { test } from "node:test";
import assert from "node:assert/strict";
import { splitGraphemes, FallbackSegmenter, segmenterWorks } from "../core/intl-segmenter-shim.js";

const real = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const realSplit = (s) => [...real.segment(s)].map((p) => p.segment);
const fallbackSplit = (s) => splitGraphemes(s).map((p) => p.segment);

test("fallback matches the real segmenter on common terminal text", () => {
  const samples = [
    "plain ascii text",
    "café naïve é",
    "👍🏽 thumbs",
    "👨‍👩‍👧‍👦 family",
    "🇺🇸🇫🇷 flags",
    "❤️ heart",
    "🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F} scotland",
    "line\r\nbreak",
    "日本語のテキスト",
    "",
  ];
  for (const s of samples) assert.deepEqual(fallbackSplit(s), realSplit(s), JSON.stringify(s));
});

test("segments carry index and input, and containing() finds the cluster", () => {
  const s = "a👍🏽b";
  const segs = new FallbackSegmenter(undefined, { granularity: "grapheme" }).segment(s);
  assert.deepEqual([...segs].map((p) => p.index), [0, 1, 5]);
  assert.equal(segs.containing(3).segment, "👍🏽");
  assert.equal(segs.containing(5).input, s);
  assert.equal(segs.containing(99), undefined);
});

test("detects a Segmenter whose segment() throws, like pkg's stub", () => {
  class Stub {
    segment() {
      throw new RangeError("pkg: Intl.Segmenter is unavailable");
    }
  }
  assert.equal(segmenterWorks(Stub), false);
  assert.equal(segmenterWorks(Intl.Segmenter), true);
  assert.equal(segmenterWorks(null), false);
});
