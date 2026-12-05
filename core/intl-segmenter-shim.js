// Fallback for Intl.Segmenter inside pkg-built executables.
//
// pkg embeds a small-icu Node.js build without break-iterator data, and its
// prelude replaces Intl.Segmenter.prototype.segment with a function that throws
// (nodejs/node#51752). ink (through string-width, slice-ansi, wrap-ansi) calls
// segment() to measure every line it draws, so the TUI crashed on its first
// render. build.mjs puts this file at the top of the bundle, before any module
// creates a Segmenter.
//
// When the real Segmenter works (`node index.js`, full-icu builds) this does
// nothing. Otherwise it installs a grapheme splitter that's close enough for
// terminal width math: it keeps combining marks, variation selectors, emoji
// skin tones, ZWJ sequences, tag sequences, flag pairs and CRLF together.

export function splitGraphemes(input) {
  const str = String(input);
  const out = [];
  let i = 0;
  while (i < str.length) {
    const start = i;
    let cp = str.codePointAt(i);
    i += cp > 0xffff ? 2 : 1;
    if (cp === 0x0d && str.charCodeAt(i) === 0x0a) {
      i += 1;
    } else {
      // Regional indicators pair up into one flag.
      if (isRegionalIndicator(cp) && i < str.length && isRegionalIndicator(str.codePointAt(i))) {
        i += 2;
      }
      while (i < str.length) {
        const next = str.codePointAt(i);
        if (isExtender(next)) {
          i += next > 0xffff ? 2 : 1;
        } else if (next === 0x200d) {
          // ZWJ joins with whatever follows it.
          i += 1;
          if (i < str.length) {
            const joined = str.codePointAt(i);
            i += joined > 0xffff ? 2 : 1;
          }
        } else {
          break;
        }
      }
    }
    out.push({ segment: str.slice(start, i), index: start, input: str });
  }
  return out;
}

const MARK = /\p{M}/u;

function isExtender(cp) {
  return (
    (cp >= 0xfe00 && cp <= 0xfe0f) || // variation selectors
    (cp >= 0x1f3fb && cp <= 0x1f3ff) || // emoji skin-tone modifiers
    (cp >= 0xe0020 && cp <= 0xe007f) || // tag characters (subdivision flags)
    (cp >= 0xe0100 && cp <= 0xe01ef) || // variation selectors supplement
    MARK.test(String.fromCodePoint(cp))
  );
}

function isRegionalIndicator(cp) {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

class FallbackSegments {
  #parts;
  constructor(input) {
    this.#parts = splitGraphemes(input);
  }
  containing(index = 0) {
    const n = Number(index);
    return this.#parts.find((p) => n >= p.index && n < p.index + p.segment.length);
  }
  [Symbol.iterator]() {
    return this.#parts[Symbol.iterator]();
  }
}

export class FallbackSegmenter {
  #granularity;
  constructor(_locales, options = {}) {
    this.#granularity = options.granularity ?? "grapheme";
  }
  segment(input) {
    return new FallbackSegments(input);
  }
  resolvedOptions() {
    return { locale: "en", granularity: this.#granularity };
  }
  static supportedLocalesOf() {
    return [];
  }
}

export function segmenterWorks(Segmenter = globalThis.Intl?.Segmenter) {
  if (typeof Segmenter !== "function") return false;
  try {
    return [...new Segmenter().segment("ab")].length === 2;
  } catch {
    return false;
  }
}

export function installSegmenterFallback() {
  if (segmenterWorks()) return false;
  globalThis.Intl.Segmenter = FallbackSegmenter;
  return true;
}
