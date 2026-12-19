import fs from "fs";
import { Command } from "commander";
import inquirer from "inquirer";

import helpers from "./scrapers/helpers.js";
import { runScrape } from "./core/scrape.js";
import { retranscribeAll } from "./core/transcribe.js";
import { runLogin } from "./core/login.js";
import { runImport } from "./core/import.js";
import { importCookies } from "./core/cookieImport.js";
import { renderTui } from "./tui/app.js";
import { ensureChrome } from "./core/chrome.js";
import { runGui, shouldUseGui, launchedFromExplorer } from "./gui/launch.js";
import pkg from "./package.json" with { type: "json" };

const argDef = [
  {
    type: "input",
    name: "[url]",
    message:
      "Enter a Course URL (https://<school_domain>/courses/<course_id>) or just the domain (https://<school_domain>) to scrape all your courses:",
    validate: (input) =>
      /^https:\/\/[^/]+(\/courses\/[^/]+)?\/?$/.test(input) ||
      "Invalid URL. Use https://<school_domain> (all courses) or https://<school_domain>/courses/<course_id> (one course).",
    description:
      "Course URL, or a bare https://<school_domain> to scrape all your courses",
  },
];

const flagDef = [
  {
    type: "input",
    name: "output",
    message: "Please enter the output directory name:",
    default: "courses",
    flags: "-o, --output <dir_name>",
    description:
      "main output directory; each course is saved in its own subfolder named after the course",
  },
  {
    type: "input",
    name: "cookies",
    message: "Please enter the path to the cookies file:",
    default: "cookies.json",
    flags: "-c, --cookies <path>",
    description: "path to cookies file (JSON or Netscape HTTP Cookie File)",
    onlyShowValid: true,
    validate: (input) => {
      if (!fs.existsSync(input))
        return "File does not exist. Please enter a valid path.";
      return true;
    },
  },
  {
    type: "confirm",
    name: "a",
    message: "Do you want to scrape assignments?",
    default: false,
    flags: "-a",
    description: "scrape assignments",
  },
  {
    type: "confirm",
    name: "m",
    message: "Do you want to scrape modules?",
    default: false,
    flags: "-m",
    description: "scrape modules",
  },
  {
    type: "confirm",
    name: "q",
    message: "Do you want to scrape quizzes?",
    default: false,
    flags: "-q",
    description: "scrape quizzes",
  },
  {
    type: "confirm",
    name: "v",
    message: "Do you want to scrape the Videos (Panopto) page?",
    default: false,
    flags: "-v",
    description: "scrape the Videos (Panopto) page",
  },
  {
    type: "confirm",
    name: "s",
    message: "Do you want to scrape the Study.Net Materials page?",
    default: false,
    flags: "-s",
    description: "scrape the Study.Net Materials page",
  },
  {
    type: "confirm",
    name: "z",
    message: "Do you want to download the Zoom tab's cloud recordings?",
    default: false,
    flags: "-z",
    description: "download the Zoom tab's cloud recordings (and transcripts)",
  },
  {
    type: "confirm",
    name: "t",
    message:
      "Do you want to transcribe downloaded videos? (uses config.json transcribeCommand, or an auto-detected transcriber)",
    default: false,
    flags: "-t",
    description: "transcribe downloaded videos (config.json transcribeCommand, or auto-detected)",
  },
  {
    type: "confirm",
    name: "dryRun",
    message:
      "Do you want a dry run (probe for inaccessible articles/artifacts without downloading)?",
    default: false,
    flags: "--dry-run",
    description:
      "probe every article/artifact for accessibility and write dry-run-report.csv, without downloading anything",
  },
  {
    type: "confirm",
    name: "report",
    message:
      "Do you want to write a CSV report of every downloaded asset (report.csv)?",
    default: false,
    flags: "--report",
    description: "write a report.csv listing every downloaded asset",
  },
  {
    type: "confirm",
    name: "wiki",
    message:
      "Do you want to organize the output as an LLM Wiki (raw/ + index.md + wiki/)?",
    default: false,
    flags: "--wiki",
    description:
      "organize output into the Karpathy LLM Wiki layout (raw/, wiki/, index.md)",
  },
  {
    type: "confirm",
    name: "octarine",
    message:
      "Do you want to organize the output as an Octarine workspace (.attachments/ + course notes)?",
    default: false,
    flags: "--octarine",
    description:
      "organize output into an Octarine workspace (.attachments/, course notes, Index.md)",
  },
  {
    type: "confirm",
    name: "fresh",
    message:
      "Do you want a fresh run (wipe each course folder and re-download everything)?",
    default: false,
    flags: "--fresh",
    description:
      "wipe each course folder and re-download from scratch; the default resumes, keeping files already on disk",
  },
  {
    type: "confirm",
    name: "force",
    message:
      "Do you want to force re-downloading files already marked complete (e.g. if you suspect a file on disk is corrupt)?",
    default: false,
    flags: "--force",
    description:
      "re-download assets even when the manifest says they're already complete (default: trust the manifest and skip them)",
  },
  {
    type: "confirm",
    name: "prune",
    message:
      "Do you want to delete local files whose source is no longer in the course (e.g. archived/removed content)?",
    default: false,
    flags: "--prune",
    description:
      "delete local files whose source is gone from the course (default: keep them, only flag them in the manifest)",
  },
];

const program = new Command();
program
  .name("Canvas Scraper CLI")
  .description(
    "A NodeJS command-line interface for scraping and downloading data (e.g. assignments and modules) from a Canvas course."
  );

argDef.forEach((arg) => program.argument(arg.name, arg.description));

flagDef.forEach((flag) =>
  program.option(flag.flags, flag.description, flag.default)
);

program.option("--all", "scrape all content types (-a -m -q -v -s)");
program.option(
  "--courses <ids>",
  "comma-separated course ids to scrape (subset of a bare-domain URL); omit for all courses"
);
program.option("--tui", "run with the interactive terminal UI (Ink)");
program.option(
  "--gui",
  "open the desktop window instead of the terminal UI (the default when not started from a terminal)"
);
program.option(
  "--login",
  "open a browser to log in and capture cookies before scraping"
);
program.option(
  "--login-mode <mode>",
  "cookie capture strategy for --login (fresh)",
  "fresh"
);

// `login` subcommand: capture cookies interactively, then exit (no scrape).
program
  .command("login [url]")
  .description(
    "open a browser to log in and save your Canvas (and Panopto) cookies"
  )
  .option("-c, --cookies <path>", "path to write the cookies file", "cookies.json")
  .option("--login-mode <mode>", "cookie capture strategy (fresh)", "fresh")
  .option(
    "--site <sites>",
    "sign in to linked publisher site(s) instead of Canvas, e.g. economist.com (comma-separated)"
  )
  .action(async (url, opts) => {
    try {
      // Every flow drives a real Chrome; fail early with install help if absent.
      ensureChrome();
      if (opts.site) {
        await runLogin(url, { cookies: opts.cookies, sites: opts.site });
        return;
      }
      if (!url) {
        const { loginUrl } = await inquirer.prompt([
          {
            type: "input",
            name: "loginUrl",
            message:
              "Enter your Canvas URL (https://<school_domain>, or a course URL):",
            validate: (input) =>
              /^https:\/\/[^/]+(\/courses\/[^/]+)?\/?$/.test(input) ||
              "Invalid URL. Use https://<school_domain> or https://<school_domain>/courses/<course_id>.",
          },
        ]);
        url = loginUrl;
      }
      await runLogin(url, { cookies: opts.cookies, loginMode: opts.loginMode });
    } catch (e) {
      helpers.print("ERROR", "LOGIN", e.message || String(e), 0);
      process.exit(1);
    }
  });

// `cookies import` subcommand: add a publisher's cookies (e.g. The Economist)
// to the cookie jar from a browser export file or straight from Firefox.
const cookiesCmd = program
  .command("cookies")
  .description("manage the cookies file (import publisher-site cookies)");
cookiesCmd
  .command("import [file]")
  .description(
    "import cookies for linked publisher site(s) from a browser export file (JSON or cookies.txt) or --browser firefox"
  )
  .requiredOption("--site <sites>", "site(s) to import, e.g. economist.com (comma-separated)")
  .option("--browser <name>", "read straight from an installed browser instead of a file (firefox)")
  .option("--profile <name>", "browser profile name or folder (default: the browser's default profile)")
  .option("--jar <path>", "cookies file to merge into (default: the -c path, or cookies.json)")
  .action(async (file, opts, cmd) => {
    try {
      const merged = cmd.optsWithGlobals();
      await importCookies({
        file,
        browser: merged.browser,
        profile: merged.profile,
        sites: merged.site,
        cookies: merged.jar || merged.cookies || "cookies.json",
      });
    } catch (e) {
      helpers.print("ERROR", "COOKIES", e.message || String(e), 0);
      process.exit(1);
    }
  });

// `import` subcommand: file manually-obtained content into the scraper's own
// layout, using the gaps recorded in report-skipped.csv / download-diagnostics.
// No browser is needed — this is a pure filesystem operation.
program
  .command("import [output]")
  .description(
    "import manually-downloaded files into the scrape output, mapping them to the gaps in report-skipped.csv"
  )
  .option("-o, --output <dir>", "output directory to import into", "courses")
  .option(
    "--from <path>",
    "extra worklist source (a .csv or .jsonl of gaps) in addition to the output dir's reports"
  )
  .option("--manifest <path>", "manifest file mapping dropped files to gap URLs (default <dir>/import/manifest.csv)")
  .option("--dir <path>", "folder holding the dropped files (default <output>/import)")
  .option("--interactive", "prompt to match each unmapped dropped file to a gap")
  .option("--dry-run", "show what would be imported without copying anything")
  .action(async (output, opts, cmd) => {
    try {
      // The parent program also declares --dry-run / -o (for the scrape flow),
      // and commander routes a colliding flag to the parent, so read merged
      // (global + local) options to see --dry-run and --output here.
      const merged = cmd.optsWithGlobals();
      const dir = output || merged.output || "courses";
      await runImport(
        dir,
        {
          from: merged.from,
          manifest: merged.manifest,
          dir: merged.dir,
          interactive: !!merged.interactive,
          dryRun: !!merged.dryRun,
        },
        { prompt: promptForMatches }
      );
    } catch (e) {
      helpers.print("ERROR", "IMPORT", e.message || String(e), 0);
      process.exit(1);
    }
  });

// `retranscribe` subcommand: re-run the transcriber over every video already
// downloaded into the output folder. No browser or login needed.
program
  .command("retranscribe [output]")
  .description("re-transcribe every video already downloaded into the output folder")
  .option("-o, --output <dir>", "output directory to scan", "courses")
  .action(async (output, opts, cmd) => {
    try {
      const merged = cmd.optsWithGlobals();
      const dir = output || merged.output || "courses";
      await retranscribeAll(dir);
    } catch (e) {
      helpers.print("ERROR", "TRANSCRIBE", e.message || String(e), 0);
      process.exit(1);
    }
  });

/**
 * Interactive matcher for `import --interactive`: for each dropped file not yet
 * in the manifest, asks which gap it fills. Returns manifest entries.
 * @param {Array} worklist gaps from the reports
 * @param {string[]} files unmapped dropped file basenames
 * @param {Array} _log the import log (unused here)
 * @param {{gapLabel:function}} helpersIn label helper from core/import.js
 * @returns {Promise<Array<{file:string,url:string}>>}
 */
async function promptForMatches(worklist, files, _log, { gapLabel }) {
  const entries = [];
  for (const file of files) {
    const { url } = await inquirer.prompt([
      {
        type: "list",
        name: "url",
        message: `Which item is "${file}" for?`,
        pageSize: 15,
        choices: [
          ...worklist.map((row) => ({
            name: `${gapLabel(row)}  —  ${row.reason || "gap"}${
              row.courseName ? `  [${row.courseName}]` : ""
            }`,
            value: row.url,
          })),
          new inquirer.Separator(),
          { name: "Skip this file", value: "" },
        ],
      },
    ]);
    if (url) entries.push({ file, url });
  }
  return entries;
}

program.action(async (url, options) => {
  try {
    // The desktop GUI: asked for with --gui, or picked automatically when
    // there's no terminal to draw on (a double-clicked .app/.exe). Flag-driven
    // runs (a URL plus content flags) always stay on the command line. The GUI
    // checks for Chrome itself and explains in the window if it's missing.
    const interactive =
      options.gui || !url ||
      !(options.a || options.m || options.q || options.v || options.s || options.z ||
        options.all || options.login || options.courses || options.dryRun || options.tui);
    if (interactive) {
      const isTTY = !!(process.stdin.isTTY && process.stdout.isTTY);
      const gui = shouldUseGui({
        gui: options.gui,
        tui: options.tui,
        isTTY,
        fromExplorer: isTTY && !options.gui && launchedFromExplorer(),
      });
      if (gui) {
        await runGui({ url, version: pkg.version, fromTerminal: isTTY });
        process.exit(0);
      }
    }

    // Every flow drives a real Chrome; fail early with install help if absent.
    ensureChrome();

    // Normalize --courses into the courseIds array runScrape expects.
    if (typeof options.courses === "string") {
      options.courseIds = options.courses
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }

    // No URL -> the unified Ink wizard: it prompts for the URL, then shows an
    // action menu (Log in / About / Scrape …). Scraping browses the courses
    // first, then asks what to download — all in one terminal UI.
    if (!url) {
      await renderTui(undefined, {});
      return;
    }

    // Whether the user asked to scrape specific content up front. When they
    // didn't (a bare interactive `<url>` or `--tui <url>`), open the action
    // menu instead of scraping; flag-driven runs stay non-interactive.
    const hasContentFlags =
      options.a || options.m || options.q || options.v || options.s || options.z || options.all;

    // Passing --courses or --dry-run is an explicit non-interactive intent to
    // scrape (content defaults to everything), so don't divert to the action
    // menu for it.
    if (!hasContentFlags && !options.login && !options.courses && !options.dryRun) {
      await renderTui(url, { ...options, _menu: true });
      return;
    }

    // --tui renders the run in an Ink terminal UI; otherwise stream to the
    // console. The TUI drives --login itself (as an interactive first phase),
    // so only run the standalone capture here for the non-TUI path.
    if (options.tui) {
      await renderTui(url, options);
      return;
    }

    // --login: capture fresh cookies into options.cookies before scraping.
    if (options.login) {
      await runLogin(url, {
        cookies: options.cookies,
        loginMode: options.loginMode,
      });
    }

    await runScrape(url, options);
  } catch (e) {
    helpers.print("ERROR", "SCRAPE", e.message || String(e), 0);
    process.exit(1);
  }
});

program.parse();
