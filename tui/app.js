import fs from "fs";
import os from "os";
import { execSync } from "child_process";
import { fileURLToPath } from "url";
import path from "path";
import React from "react";
import { render, Box, Text, useApp, useInput, useStdin } from "ink";

import { runScrape, parseTarget, readCookies, describeCourseSummary } from "../core/scrape.js";
import { runLogin } from "../core/login.js";
import { launchBrowser } from "../core/browser.js";
import helpers from "../scrapers/helpers.js";
import waits, { formatWait } from "../scrapers/waits.js";
import { retranscribeAll } from "../core/transcribe.js";
import { openUrl as openInBrowser, terminalLink } from "../core/openUrl.js";
import {
  checkDependencies,
  addVersions,
  summarizeDependencies,
  dependencyLines,
} from "../core/deps.js";

// Written with React.createElement (no JSX) so the app needs no build/transform
// step and stays friendly to the nexe binary packaging.
const h = React.createElement;

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const MAX_LOGS = 14; // how many recent log lines to keep on screen
const LIST_WINDOW = 12; // how many list items to show at once
const MAX_BLOCKED_SHOWN = 8; // blocked links listed on screen (all are in report-skipped.csv)

const URL_RE = /^https:\/\/[^/]+(\/courses\/[^/]+)?\/?$/;

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Collects the lines shown by the "About" menu action: app version, Node/OS
 * details, and the current git commit. Each lookup is best-effort — a packaged
 * binary has no package.json or git checkout, so those simply read "unknown".
 */
function getAboutInfo() {
  let version = "unknown";
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8")
    );
    version = pkg.version || version;
  } catch {
    /* no package.json (e.g. packaged binary) */
  }

  let sha = "unknown";
  try {
    sha = execSync("git rev-parse HEAD", {
      cwd: PROJECT_ROOT,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    /* not a git checkout */
  }
  const shortSha = sha === "unknown" ? sha : sha.slice(0, 7);

  return [
    `Canvas Scraper CLI v${version}`,
    `Commit: ${shortSha}${sha !== "unknown" ? ` (${sha})` : ""}`,
    `Node: ${process.version}`,
    `Platform: ${process.platform} ${process.arch}`,
    `OS: ${os.type()} ${os.release()}`,
  ];
}

const TONE_COLOR = { ok: "green", warn: "yellow", error: "red", muted: undefined };

/** The "System packages" block on the About screen: one entry per tool. */
function dependencyBlock(list) {
  return h(
    Box,
    { flexDirection: "column", marginTop: 1 },
    h(Text, { bold: true }, "System packages"),
    ...dependencyLines(list).map((line, i) =>
      h(
        Box,
        { key: i, flexDirection: "column" },
        h(
          Text,
          { color: TONE_COLOR[line.tone], dimColor: line.tone === "muted" },
          `${line.mark} ${line.text}`
        ),
        line.sub ? h(Text, { dimColor: true, wrap: "truncate-end" }, `    ${line.sub}`) : null
      )
    )
  );
}

/** Formats a byte count as a short human-readable string (e.g. "1.4 GB"). */
function fmtBytes(n) {
  if (n == null) return "?";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`;
}

/** Formats a seconds count as m:ss (e.g. 92 -> "1:32"). */
function fmtEta(s) {
  if (s == null) return "";
  const t = Math.max(0, Math.round(s));
  const m = Math.floor(t / 60);
  const ss = String(t % 60).padStart(2, "0");
  return `${m}:${ss}`;
}

/** Renders a text progress bar of the given width; empty if percent unknown. */
function progressBar(percent, width = 20) {
  if (percent == null) return "";
  const clamped = Math.max(0, Math.min(100, percent));
  const filled = Math.round((clamped / 100) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

/**
 * Renders a two-line progress block for one download or transcription event.
 * Downloads show bytes/speed/ETA; transcriptions show elapsed time (and a
 * percentage bar when the transcriber reports one, else "transcribing…").
 */
function progressBlock(p) {
  const isTranscribe = p.scope === "transcribe";
  const icon = isTranscribe ? "📝" : p.scope === "video" ? "🎬" : "⬇";
  const seq =
    p.count && p.count > 1 ? ` [${p.index || "?"}/${p.count}]` : "";
  const bar = progressBar(p.percent);
  const pct = p.percent != null ? `${Math.floor(p.percent)}%` : "";

  let meta;
  if (isTranscribe) {
    meta = p.elapsed != null ? fmtEta(p.elapsed) : "";
  } else {
    const size = p.total
      ? `${fmtBytes(p.received)}/${fmtBytes(p.total)}`
      : p.received != null
      ? fmtBytes(p.received)
      : "";
    const speed = p.speed ? `${fmtBytes(p.speed)}/s` : "";
    const eta = p.eta != null ? `ETA ${fmtEta(p.eta)}` : "";
    meta = [size, speed, eta].filter(Boolean).join("  ");
  }

  const idleLabel = isTranscribe ? "transcribing…" : "downloading…";
  return h(
    Box,
    { flexDirection: "column" },
    h(
      Text,
      { color: isTranscribe ? "cyan" : "magenta", wrap: "truncate-end" },
      `${icon}${seq} ${p.name || ""}`
    ),
    h(
      Text,
      null,
      bar ? h(Text, { color: "green" }, bar) : h(Text, { dimColor: true }, idleLabel),
      h(Text, null, pct ? `  ${pct}` : ""),
      meta ? h(Text, { dimColor: true }, `  ${meta}`) : null
    )
  );
}

/** Flattens a helpers.print record (and any attached error) into text lines. */
function recordToLines(rec) {
  const lines = [rec.line || `[${rec.type}] ${rec.name} | ${rec.message}`];
  if (rec.additional) {
    lines.push(String(rec.additional.message || rec.additional));
  }
  return lines;
}

// ── Reusable keyboard-driven prompts (built on useInput; no extra deps) ──────

/** Single-line text input. Enter submits (after optional validate). */
function TextPrompt({ message, initialValue = "", validate, onSubmit }) {
  const [value, setValue] = React.useState(initialValue);
  const [err, setErr] = React.useState(null);

  useInput((input, key) => {
    if (key.return) {
      const v = value.trim();
      if (validate) {
        const r = validate(v);
        if (r !== true) {
          setErr(typeof r === "string" ? r : "Invalid input.");
          return;
        }
      }
      onSubmit(v);
      return;
    }
    if (key.backspace || key.delete) {
      setValue((s) => s.slice(0, -1));
      setErr(null);
      return;
    }
    // Ignore control/navigation keys; append everything else.
    if (key.ctrl || key.meta || key.escape || key.tab || key.upArrow ||
        key.downArrow || key.leftArrow || key.rightArrow) {
      return;
    }
    if (input) {
      setValue((s) => s + input);
      setErr(null);
    }
  });

  return h(
    Box,
    { flexDirection: "column" },
    h(
      Text,
      null,
      h(Text, { color: "green" }, "? "),
      h(Text, { bold: true }, `${message} `),
      h(Text, { color: "cyan" }, value),
      h(Text, { inverse: true }, " ")
    ),
    err ? h(Text, { color: "red" }, err) : null
  );
}

/** Windowed slice of a list around the cursor, with scroll hints. */
function windowed(items, idx) {
  if (items.length <= LIST_WINDOW) return { start: 0, visible: items };
  let start = Math.min(
    Math.max(0, idx - Math.floor(LIST_WINDOW / 2)),
    items.length - LIST_WINDOW
  );
  if (start < 0) start = 0;
  return { start, visible: items.slice(start, start + LIST_WINDOW) };
}

/** Single-select list. Up/Down to move, Enter to choose. */
function SelectPrompt({ message, items, onSelect }) {
  const [idx, setIdx] = React.useState(0);

  useInput((input, key) => {
    if (key.upArrow) setIdx((i) => (i - 1 + items.length) % items.length);
    else if (key.downArrow) setIdx((i) => (i + 1) % items.length);
    else if (key.return) onSelect(items[idx].value, items[idx]);
  });

  const { start, visible } = windowed(items, idx);
  return h(
    Box,
    { flexDirection: "column" },
    h(
      Text,
      null,
      h(Text, { color: "green" }, "? "),
      h(Text, { bold: true }, message),
      h(Text, { dimColor: true }, "  (↑/↓, Enter)")
    ),
    start > 0 ? h(Text, { dimColor: true }, "  ▲ more") : null,
    ...visible.map((it, i) => {
      const absolute = start + i;
      const active = absolute === idx;
      return h(
        Text,
        { key: absolute, color: active ? "cyan" : undefined },
        `${active ? "❯ " : "  "}${it.label}`
      );
    }),
    start + visible.length < items.length
      ? h(Text, { dimColor: true }, "  ▼ more")
      : null
  );
}

/**
 * Multi-select checklist. Up/Down to move, Space to toggle, Enter to submit.
 *
 * When `selectAllLabel` is set, an extra row is shown at the top: toggling it
 * checks or unchecks every item at once, and its own checkbox reflects whether
 * all items are currently checked. `validate(values)` may return a string to
 * block submission with an error message.
 */
function MultiSelectPrompt({ message, items, onSubmit, selectAllLabel, validate }) {
  const [idx, setIdx] = React.useState(0);
  const [checked, setChecked] = React.useState(
    () => new Set(items.filter((i) => i.checked).map((i) => i.value))
  );
  const [err, setErr] = React.useState(null);

  // Rows the cursor can land on: the optional "select all" row, then the items.
  const rows = selectAllLabel
    ? [{ selectAll: true, label: selectAllLabel }, ...items]
    : items;
  const allChecked = items.length > 0 && items.every((it) => checked.has(it.value));

  useInput((input, key) => {
    if (key.upArrow) setIdx((i) => (i - 1 + rows.length) % rows.length);
    else if (key.downArrow) setIdx((i) => (i + 1) % rows.length);
    else if (input === " ") {
      setErr(null);
      const row = rows[idx];
      setChecked((prev) => {
        const next = new Set(prev);
        if (row.selectAll) {
          // Toggle every item: if all are on, clear them; otherwise select all.
          if (items.every((it) => next.has(it.value))) {
            for (const it of items) next.delete(it.value);
          } else {
            for (const it of items) next.add(it.value);
          }
        } else if (next.has(row.value)) {
          next.delete(row.value);
        } else {
          next.add(row.value);
        }
        return next;
      });
    } else if (key.return) {
      const values = items.filter((it) => checked.has(it.value)).map((it) => it.value);
      if (validate) {
        const r = validate(values);
        if (r !== true) {
          setErr(typeof r === "string" ? r : "Invalid selection.");
          return;
        }
      }
      onSubmit(values);
    }
  });

  const { start, visible } = windowed(rows, idx);
  return h(
    Box,
    { flexDirection: "column" },
    h(
      Text,
      null,
      h(Text, { color: "green" }, "? "),
      h(Text, { bold: true }, message),
      h(Text, { dimColor: true }, "  (↑/↓, Space, Enter)")
    ),
    start > 0 ? h(Text, { dimColor: true }, "  ▲ more") : null,
    ...visible.map((it, i) => {
      const absolute = start + i;
      const active = absolute === idx;
      const box = it.selectAll
        ? allChecked
          ? "◉"
          : "◯"
        : checked.has(it.value)
        ? "◉"
        : "◯";
      return h(
        Text,
        { key: absolute, color: active ? "cyan" : undefined, bold: it.selectAll || undefined },
        `${active ? "❯ " : "  "}${box} ${it.label}`
      );
    }),
    start + visible.length < rows.length
      ? h(Text, { dimColor: true }, "  ▼ more")
      : null,
    err ? h(Text, { color: "red" }, err) : null
  );
}

// ── The unified app: wizard steps → login → scrape, all in one Ink render ────

function App({ url, options = {}, onFinish, run = runScrape, login = runLogin, openUrl = openInBrowser }) {
  const { exit } = useApp();

  // Everything the run needs is collected here. In flag/--tui mode it's seeded
  // from the CLI options; in wizard mode the steps fill it in.
  const configRef = React.useRef(
    url
      ? {
          ...options,
          url,
          loginMode: options.loginMode || "fresh",
          // Interactive when opened for the action menu (`<url>` / `--tui <url>`
          // with no content flags); flag-driven runs skip straight to scraping.
          _menu: !!options._menu,
          _domain: parseTarget(url).domain,
          _courseId: parseTarget(url).courseId,
        }
      : {
          url: "",
          output: "courses",
          cookies: "cookies.json",
          loginMode: "fresh",
          a: false, m: false, q: false, v: false, s: false,
          t: false, report: false, wiki: false, octarine: false,
          dryRun: false,
          all: false, tui: false,
          courseIds: null,
          _menu: true,
          _domain: "",
          _courseId: null,
        }
  );

  // Step machine. Wizard mode (no url) asks for the URL first, then everything
  // funnels through the action menu. Flag-driven runs jump straight to login or
  // scraping.
  const firstStep = url
    ? options._menu
      ? "menu"
      : options.login
      ? "login"
      : "scraping"
    : "url";
  const [step, setStep] = React.useState(firstStep);

  const [logs, setLogs] = React.useState([]);
  const [courses, setCourses] = React.useState([]);
  const [courseFailure, setCourseFailure] = React.useState("");
  const [download, setDownload] = React.useState(null);
  const [transcribe, setTranscribe] = React.useState(null);
  const [status, setStatus] = React.useState({
    label: "Starting…", index: 0, total: 0, course: "", phase: "",
  });
  const [frame, setFrame] = React.useState(0);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [summary, setSummary] = React.useState(null);
  const [awaitingEnter, setAwaitingEnter] = React.useState(false);
  // Links a paywall or bot wall stopped, listed (clickable) so the user can
  // open each in their own browser and save it by hand.
  const [blocked, setBlocked] = React.useState([]);
  const [openedBlocked, setOpenedBlocked] = React.useState(0);
  const { isRawModeSupported } = useStdin();
  // System packages (Chrome, yt-dlp, ffmpeg, …): a quick PATH check up front for
  // the menu summary; About re-checks and adds versions.
  const [deps, setDeps] = React.useState(() => {
    try {
      return checkDependencies();
    } catch {
      return null;
    }
  });

  const enterResolver = React.useRef(null);
  const loginStarted = React.useRef(false);
  const scrapeStarted = React.useRef(false);

  const appendLogs = React.useCallback((newLines) => {
    setLogs((prev) => [...prev, ...newLines].slice(-MAX_LOGS));
  }, []);

  const fail = React.useCallback((e) => {
    setError(e && e.message ? e.message : String(e));
    setDone(true);
  }, []);

  // Enter during login satisfies the "press Enter once you're signed in" prompt.
  useInput(
    (input, key) => {
      if (awaitingEnter && key.return) {
        setAwaitingEnter(false);
        const resolve = enterResolver.current;
        enterResolver.current = null;
        if (resolve) resolve();
      }
    },
    { isActive: step === "login" && awaitingEnter }
  );

  // Enter on the About screen returns to the action menu.
  useInput(
    (input, key) => {
      if (key.return) setStep("menu");
    },
    { isActive: step === "about" }
  );

  // Entering About re-checks the system packages (something may have been
  // installed since) and fills in their versions in the background.
  React.useEffect(() => {
    if (step !== "about") return undefined;
    let cancelled = false;
    let list;
    try {
      list = checkDependencies();
    } catch {
      return undefined;
    }
    setDeps(list);
    addVersions(list.map((d) => ({ ...d }))).then((withVersions) => {
      if (!cancelled) setDeps(withVersions);
    });
    return () => {
      cancelled = true;
    };
  }, [step]);

  // Spinner animation (only while something is running).
  React.useEffect(() => {
    if (done) return undefined;
    const id = setInterval(() => setFrame((f) => (f + 1) % SPINNER.length), 90);
    return () => clearInterval(id);
  }, [done]);

  // Login phase: capture cookies interactively, then advance (to the next
  // wizard step, or straight to scraping in flag/--tui mode).
  React.useEffect(() => {
    if (step !== "login" || loginStarted.current) return undefined;
    loginStarted.current = true;
    let cancelled = false;

    const prevPrinter = helpers.printer;
    helpers.setPrinter((rec) => {
      if (!cancelled) appendLogs(recordToLines(rec));
    });

    const prompt = (msg) =>
      new Promise((resolve) => {
        if (cancelled) return resolve();
        appendLogs([msg]);
        enterResolver.current = resolve;
        setAwaitingEnter(true);
        return undefined;
      });

    login(configRef.current.url, {
      cookies: configRef.current.cookies,
      loginMode: configRef.current.loginMode,
      prompt,
    })
      .then(() => {
        if (cancelled) return;
        helpers.setPrinter(prevPrinter);
        // Allow logging in again later (the menu can re-enter this step).
        loginStarted.current = false;
        setStep(configRef.current._menu ? "menu" : "scraping");
      })
      .catch((e) => {
        if (cancelled) return;
        helpers.setPrinter(prevPrinter);
        loginStarted.current = false;
        fail(e);
      });

    return () => {
      cancelled = true;
      helpers.setPrinter(prevPrinter);
    };
  }, [step]);

  // Course-fetch phase: list the user's courses so they can pick one.
  React.useEffect(() => {
    if (step !== "fetchCourses") return undefined;
    let cancelled = false;

    (async () => {
      let cookies;
      try {
        cookies = readCookies(configRef.current.cookies);
      } catch (e) {
        appendLogs([`[WARNING] COURSES | Could not read cookies: ${e.message}`]);
        appendLogs([
          "[NOTE] COURSES | Tip: run the Log in action first to capture cookies.",
        ]);
        if (!cancelled) {
          setCourseFailure(e.message);
          setStep("courseFail");
        }
        return;
      }
      appendLogs(["[NOTE] COURSES | Fetching your courses…"]);
      const domain = configRef.current._domain;
      let found = [];
      try {
        // Try the cookie-authed REST API first (no browser needed); only spin
        // up Chrome for the HTML fallback if the API returns nothing.
        found = await helpers.listCourses(domain, cookies);
        if (!found.length) {
          let browser;
          try {
            browser = await launchBrowser();
            found = await helpers.listCourses(domain, cookies, browser);
          } finally {
            if (browser) await helpers.closeBrowser(browser);
          }
        }
      } catch (e) {
        appendLogs([`[WARNING] COURSES | Could not list courses: ${e.message}`]);
      }
      if (cancelled) return;
      if (!found.length) {
        const reason = helpers.courseListError || "no courses were returned";
        appendLogs([`[WARNING] COURSES | No courses found: ${reason}`]);
        setCourseFailure(reason);
        setStep("courseFail");
        return;
      }
      setCourses(found);
      setStep("course");
    })();

    return () => {
      cancelled = true;
    };
  }, [step]);

  // Scrape phase: run the scrape and stream progress/log into state.
  React.useEffect(() => {
    if (step !== "scraping" || scrapeStarted.current) return undefined;
    scrapeStarted.current = true;
    let cancelled = false;

    const hooks = {
      onLog: (rec) => {
        if (!cancelled) appendLogs(recordToLines(rec));
      },
      onProgress: (evt) => {
        if (cancelled) return;
        if (evt.type === "blocked") {
          if (evt.url) {
            setBlocked((prev) => (prev.some((b) => b.url === evt.url) ? prev : [...prev, evt]));
          }
        } else if (evt.type === "start") {
          setStatus((s) => ({
            ...s,
            total: evt.total,
            label: evt.mode === "single" ? "Scraping course" : "Scraping courses",
          }));
        } else if (evt.type === "course") {
          setStatus((s) => ({
            ...s,
            index: evt.index, total: evt.total,
            course: evt.name || evt.url, phase: "",
          }));
          setDownload(null);
          setTranscribe(null);
        } else if (evt.type === "phase") {
          setStatus((s) => ({ ...s, phase: evt.label }));
          setDownload(null);
          setTranscribe(null);
        } else if (evt.type === "download") {
          // Download and transcription run concurrently, so each gets its own
          // slot. Videos keep their last frame between playlist items; files and
          // finished transcriptions clear so they don't linger stale.
          if (evt.scope === "transcribe") {
            setTranscribe(evt.phase === "done" ? null : evt);
          } else if (evt.phase === "done" && evt.scope === "file") {
            setDownload(null);
          } else {
            setDownload(evt);
          }
        }
      },
    };

    run(configRef.current.url, configRef.current, hooks)
      .then((sum) => {
        if (cancelled) return;
        setSummary(sum);
        setDone(true);
      })
      .catch((e) => {
        if (cancelled) return;
        fail(e);
      });

    return () => {
      cancelled = true;
    };
  }, [step]);

  // Re-transcribe phase: run the transcriber over every downloaded video.
  React.useEffect(() => {
    if (step !== "retranscribing") return undefined;
    let cancelled = false;
    const prevPrinter = helpers.printer;
    const prevSink = helpers.progressSink;
    helpers.setPrinter((rec) => {
      if (!cancelled) appendLogs(recordToLines(rec));
    });
    helpers.setProgressSink((evt) => {
      if (!cancelled) setTranscribe(evt.phase === "done" ? null : evt);
    });
    retranscribeAll(configRef.current.output || "courses")
      .then((n) => {
        if (cancelled) return;
        setSummary({ retranscribed: n });
        setDone(true);
      })
      .catch((e) => {
        if (!cancelled) fail(e);
      })
      .finally(() => {
        helpers.setPrinter(prevPrinter);
        helpers.setProgressSink(prevSink);
      });
    return () => {
      cancelled = true;
    };
  }, [step]);

  // A finished scrape with blocked links stays open (when keys can be read) so
  // the user can press o to open them all in their browser.
  const holdForBlocked = done && !error && step === "scraping" && blocked.length > 0 && !!isRawModeSupported;
  const [released, setReleased] = React.useState(false);

  useInput(
    (input, key) => {
      if (input === "o" || input === "O") {
        let n = 0;
        for (const b of blocked) if (openUrl(b.url)) n++;
        setOpenedBlocked(n);
      } else if (key.return || key.escape || input === "q" || input === "Q") {
        setReleased(true);
      }
    },
    { isActive: holdForBlocked && !released }
  );

  // Let the final frame paint, then exit cleanly. The error (if any) is reported
  // through onFinish rather than exit() — passing an Error to Ink's exit() would
  // reject waitUntilExit() and dump a stack trace over the rendered UI.
  React.useEffect(() => {
    if (!done || (holdForBlocked && !released)) return undefined;
    const t = setTimeout(() => {
      if (onFinish) onFinish(error || null);
      exit();
    }, 120);
    return () => clearTimeout(t);
  }, [done, holdForBlocked, released]);

  // ── Wizard step handlers ───────────────────────────────────────────────────

  const onUrl = (value) => {
    const cfg = configRef.current;
    cfg.url = value;
    const { domain, courseId } = parseTarget(value);
    cfg._domain = domain;
    cfg._courseId = courseId;
    setStep("menu");
  };

  const onMenu = (value) => {
    const cfg = configRef.current;
    if (value === "scrape") {
      // Browse the courses first (unless the URL already names one), then ask
      // what to download. The course list lets you pick any subset (or all).
      setStep(cfg._courseId ? "types" : "fetchCourses");
    } else if (value === "login") {
      loginStarted.current = false;
      setStep("cookiesPathLogin");
    } else if (value === "retranscribe") {
      setStep("retranscribeDir");
    } else if (value === "about") {
      setStep("about");
    } else if (value === "changeUrl") {
      setStep("url");
    } else if (value === "exit") {
      setDone(true);
    }
  };

  const onRetranscribeDir = (value) => {
    configRef.current.output = value || "courses";
    setStep("retranscribing");
  };

  const onCookiesPathLogin = (value) => {
    configRef.current.cookies = value || "cookies.json";
    loginStarted.current = false;
    setStep("login");
  };

  const onCourses = (ids) => {
    const cfg = configRef.current;
    // Scrape from the bare domain; runScrape lists the courses and (when
    // courseIds is set) narrows to the chosen subset. Selecting every course is
    // the same as "all", so drop the filter in that case.
    cfg.url = cfg._domain;
    cfg._courseId = null;
    cfg.courseIds = ids.length === courses.length ? null : ids;
    setStep("types");
  };

  const onTypes = (values) => {
    const cfg = configRef.current;
    cfg.a = values.includes("a");
    cfg.m = values.includes("m");
    cfg.q = values.includes("q");
    cfg.v = values.includes("v");
    cfg.s = values.includes("s");
    cfg.z = values.includes("z");
    setStep("output");
  };

  const onOutput = (value) => {
    configRef.current.output = value || "courses";
    setStep("extras");
  };

  const onExtras = (values) => {
    const cfg = configRef.current;
    cfg.report = values.includes("report");
    cfg.wiki = values.includes("wiki");
    cfg.octarine = values.includes("octarine");
    cfg.t = values.includes("t");
    cfg.dryRun = values.includes("dryRun");
    cfg.fresh = values.includes("fresh");
    cfg.force = values.includes("force");
    cfg.prune = values.includes("prune");
    setStep("scraping");
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  const header = h(Text, { color: "cyan", bold: true }, "Canvas Scraper — Terminal UI");

  const spin = (label) => h(Text, null, `${SPINNER[frame]} ${label}`);

  let view = null;
  if (done) {
    view = h(
      Text,
      { color: error ? "red" : "green", bold: true },
      error ? `✖ ${error}` : "✔ Done"
    );
  } else if (step === "url") {
    view = h(TextPrompt, {
      message: "Canvas URL (https://<school_domain> or a course URL):",
      validate: (v) =>
        URL_RE.test(v) ||
        "Use https://<school_domain> or https://<school_domain>/courses/<id>.",
      onSubmit: onUrl,
    });
  } else if (step === "menu") {
    view = h(SelectPrompt, {
      message: `What would you like to do? (${configRef.current.url})`,
      items: [
        { label: "Scrape / download from courses", value: "scrape" },
        { label: "Re-transcribe all downloaded videos", value: "retranscribe" },
        { label: "Log in (opens a browser to capture cookies)", value: "login" },
        { label: "About (version, system & git info)", value: "about" },
        { label: "Change Canvas URL", value: "changeUrl" },
        { label: "Exit", value: "exit" },
      ],
      onSelect: onMenu,
    });
  } else if (step === "retranscribeDir") {
    view = h(TextPrompt, {
      message: "Folder containing the downloaded videos:",
      initialValue: configRef.current.output || "courses",
      onSubmit: onRetranscribeDir,
    });
  } else if (step === "retranscribing") {
    view = spin("Re-transcribing downloaded videos");
  } else if (step === "about") {
    view = h(
      Box,
      { flexDirection: "column" },
      ...getAboutInfo().map((line, i) => h(Text, { key: i }, line)),
      deps ? dependencyBlock(deps) : null,
      h(
        Box,
        { marginTop: 1 },
        h(Text, { color: "cyan" }, "Press Enter to return to the menu.")
      )
    );
  } else if (step === "cookiesPathLogin") {
    view = h(TextPrompt, {
      message: "Where should the captured cookies be saved?",
      initialValue: configRef.current.cookies || "cookies.json",
      onSubmit: onCookiesPathLogin,
    });
  } else if (step === "types") {
    view = h(MultiSelectPrompt, {
      message: "What do you want to scrape?",
      items: [
        { label: "Assignments", value: "a", checked: true },
        { label: "Modules", value: "m", checked: true },
        { label: "Quizzes", value: "q", checked: true },
        { label: "Videos (Panopto)", value: "v", checked: true },
        { label: "Study.Net Materials", value: "s", checked: true },
        { label: "Zoom cloud recordings", value: "z", checked: true },
      ],
      onSubmit: onTypes,
    });
  } else if (step === "fetchCourses") {
    view = spin("Fetching your courses…");
  } else if (step === "courseFail") {
    view = h(SelectPrompt, {
      message: `Couldn't list your courses: ${courseFailure}`,
      items: [
        { label: "Log in again to refresh cookies", value: "login" },
        { label: "Scrape ALL courses anyway", value: "all" },
        { label: "Back to menu", value: "menu" },
      ],
      onSelect: (value) => {
        if (value === "login") onMenu("login");
        else if (value === "all") setStep("types");
        else setStep("menu");
      },
    });
  } else if (step === "course") {
    view = h(MultiSelectPrompt, {
      message: `Which courses? (${courses.length} found)`,
      selectAllLabel: "All courses",
      // Default to everything checked; use the "All courses" row or Space to
      // de-select the ones you don't want.
      items: courses.map((c) => ({
        label: `${c.name} (${c.id})`,
        value: c.id,
        checked: true,
      })),
      validate: (values) =>
        values.length > 0 || "Select at least one course (Space to toggle).",
      onSubmit: onCourses,
    });
  } else if (step === "output") {
    view = h(TextPrompt, {
      message: "Output directory:",
      initialValue: configRef.current.output || "courses",
      onSubmit: onOutput,
    });
  } else if (step === "extras") {
    view = h(MultiSelectPrompt, {
      message: "Any extras? (optional)",
      items: [
        { label: "Dry run — find inaccessible articles/artifacts, download nothing (--dry-run)", value: "dryRun" },
        { label: "CSV report of downloaded assets (--report)", value: "report" },
        { label: "Organize as an LLM Wiki (--wiki)", value: "wiki" },
        { label: "Organize as an Octarine workspace (--octarine)", value: "octarine" },
        { label: "Transcribe downloaded videos (-t)", value: "t" },
        { label: "Fresh run — wipe each course folder and re-download from scratch (--fresh)", value: "fresh" },
        { label: "Force — re-download files even if already complete (--force)", value: "force" },
        { label: "Prune — delete local files whose source is gone from the course (--prune)", value: "prune" },
      ],
      onSubmit: onExtras,
    });
  } else if (step === "login") {
    view = spin("Logging in — finish signing in in the browser window");
  } else if (step === "scraping") {
    view = spin(
      `${status.label}` + (status.total ? ` (${status.index}/${status.total})` : "")
    );
  }

  const promptLine =
    !done && step === "login" && awaitingEnter
      ? h(
          Text,
          { color: "cyan", bold: true },
          "→ Press Enter here once you're logged in (open Panopto too for videos)."
        )
      : null;

  // Under the main menu: a one-line system packages summary, yellow when
  // something a download needs is missing.
  const depsSummary = !done && step === "menu" && deps ? summarizeDependencies(deps) : null;
  const depsLine = depsSummary
    ? h(
        Box,
        { marginTop: 1 },
        h(
          Text,
          { color: depsSummary.ok ? undefined : "yellow", dimColor: depsSummary.ok },
          `${depsSummary.ok ? "✔" : "!"} ${depsSummary.text}` +
            (deps.some((d) => !d.found) ? " (details in About)" : "")
        )
      )
    : null;

  const courseLine =
    !done && step === "scraping" && status.course
      ? h(
          Text,
          { color: "yellow" },
          `Course: ${status.course}` + (status.phase ? ` — ${status.phase}` : "")
        )
      : null;

  // A running timer whenever the scraper is waiting on something (a slow site,
  // a Chrome tab, or nothing visible at all), so a long wait never looks like a
  // freeze. Re-rendered by the spinner tick.
  const waitText = !done && step === "scraping" ? formatWait(waits.describe()) : "";
  const waitLine = waitText
    ? h(Text, { color: "cyan", wrap: "truncate-end" }, waitText)
    : null;

  // Live download and transcription progress (they run concurrently, so each
  // shows on its own line). Otherwise the big Panopto/video jobs are a single
  // opaque line.
  const showProgress = !done && (step === "scraping" || step === "retranscribing");
  const downloadLines = showProgress && download ? progressBlock(download) : null;
  const transcribeLines = showProgress && transcribe ? progressBlock(transcribe) : null;

  const showLogs =
    done || ["login", "fetchCourses", "courseFail", "scraping", "retranscribing"].includes(step);
  const logBox = showLogs
    ? h(
        Box,
        {
          flexDirection: "column",
          marginTop: 1,
          borderStyle: "round",
          borderColor: "gray",
          paddingX: 1,
        },
        logs.length
          ? logs.map((line, i) =>
              h(Text, { key: i, dimColor: true, wrap: "truncate-end" }, line)
            )
          : h(Text, { dimColor: true }, "Waiting for output…")
      )
    : null;

  const blockedBox =
    step === "scraping" && blocked.length
      ? h(
          Box,
          {
            flexDirection: "column",
            marginTop: 1,
            borderStyle: "round",
            borderColor: "yellow",
            paddingX: 1,
          },
          h(
            Text,
            { color: "yellow", bold: true },
            `Needs your browser (${blocked.length}) — a paywall or bot check stopped these`
          ),
          ...blocked.slice(0, MAX_BLOCKED_SHOWN).map((b) =>
            h(
              Text,
              { key: b.url, wrap: "truncate-end" },
              h(Text, { color: b.kind === "paywall" ? "yellow" : "red" }, b.kind === "paywall" ? "paywall " : "bot     "),
              terminalLink(b.url, b.url)
            )
          ),
          blocked.length > MAX_BLOCKED_SHOWN
            ? h(Text, { dimColor: true }, `+${blocked.length - MAX_BLOCKED_SHOWN} more in report-skipped.csv`)
            : null,
          h(
            Text,
            { dimColor: true },
            "Open each in your browser, save it as a PDF, then add it with `canvas-scraper import`."
          ),
          holdForBlocked && !released
            ? h(
                Text,
                { color: "cyan" },
                (openedBlocked ? `Opened ${openedBlocked} link(s). ` : "") +
                  "Press o to open them all in your browser, or Enter to quit."
              )
            : null
        )
      : null;

  const summaryBox =
    done && !error && summary && summary.retranscribed != null
      ? h(Text, { color: "green" }, `Re-transcribed ${summary.retranscribed} video(s).`)
      : done && !error && summary
      ? h(
          Box,
          { flexDirection: "column", marginTop: 1 },
          h(
            Text,
            { color: summary.failedCourses && summary.failedCourses.length ? "yellow" : "green" },
            describeCourseSummary(summary)
          ),
          h(
            Text,
            null,
            summary.dryRun
              ? `Report: ${summary.outputDir}/dry-run-report.csv`
              : `Output: ${summary.outputDir}`
          )
        )
      : null;

  return h(
    Box,
    { flexDirection: "column" },
    header,
    h(Box, { marginTop: 1 }, view),
    depsLine,
    promptLine,
    courseLine,
    waitLine,
    downloadLines,
    transcribeLines,
    logBox,
    summaryBox,
    blockedBox
  );
}

/**
 * Renders the unified Ink terminal UI and resolves when it exits.
 *
 * @param {string} [url] the target Canvas URL. Omit it to run the interactive
 *   wizard: it asks for the URL, then opens the action menu (Log in / About /
 *   Scrape …). The Scrape action browses the courses first, then asks what to
 *   download. Pass `options._menu` to open that same menu for a given URL.
 * @param {object} [options] resolved scrape options (used when `url` is given).
 */
export async function renderTui(url, options = {}) {
  let runError = null;
  const app = render(
    h(App, { url, options, onFinish: (e) => (runError = e) })
  );
  await app.waitUntilExit();
  if (runError) process.exitCode = 1;
}

export { App };
export default { renderTui, App };
