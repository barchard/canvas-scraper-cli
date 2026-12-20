# Canvas Scraper CLI

A NodeJS command-line interface for scraping and downloading data (e.g. assignments and modules) from a Canvas course.


## Desktop app

Canvas Scraper has a desktop window, so you can download your courses without the command line. Pick your courses, tick what you want, and click **Start download**. You can pause or cancel a run at any time, and the app remembers your choices for next time.

<p align="center"><img src="docs/images/gui-setup.png" alt="The Canvas Scraper window: Canvas URL and cookies, the course list with checkboxes, and what to download" width="640"></p>

### Get the app

- **Download it:** from the [Releases](https://github.com/barchard/canvas-scraper-cli/releases) page, get `canvas-scraper-mac-app.zip` (macOS, Apple silicon) or `canvas-scraper-win-gui.exe` (Windows). On macOS, unzip it and open **Canvas Scraper.app**. The first time, macOS blocks it because it isn't notarized: see [getting past Gatekeeper](#macos-getting-past-gatekeeper).
- **Run it from source:** see [Build the app from source](#build-the-app-from-source) below.

You also need [Google Chrome](https://www.google.com/chrome/). For videos, install `yt-dlp` and `ffmpeg` too (`brew install yt-dlp ffmpeg` on macOS). **About** in the app shows what's installed and how to install anything missing (see [Checking system packages](#checking-system-packages)).

### Use the app

1. **Your Canvas.** Enter your school's Canvas address, such as `https://canvas.example.edu`, or one course's address to download only that course. Click **Log in…**: a Chrome window opens. Sign in as usual (single sign-on and two-factor work), and open your Panopto site there too if you want videos. Then click **I'm signed in — continue**. Your session is saved to `cookies.json`.
2. **Courses.** Click **Load my courses** and untick the ones to skip. If you skip this step, every course is downloaded.
3. **What to download.** Tick the kinds of content and choose the folder to save into. **More options** has transcription, a CSV report, the LLM Wiki and Octarine layouts, a dry run, and the fresh/force/prune controls (see [Usage](#usage)).
4. Click **Start download**. The window shows the course and step it's on, a progress bar for each file or video, and the log. When it's done, **Open folder** shows the results.

Running it again is safe: files that are already downloaded are skipped, so a second run only fetches what's new or missing.

**Pause, resume and cancel.** **Pause** lets the file or video in progress finish, so nothing is left half-saved, then waits. The badge says **Pausing…** until that file is done, then **Paused**. **Resume** carries on with the next item. **Cancel** stops at once and keeps everything already downloaded. The next run picks up where this one stopped.

<p align="center">
  <img src="docs/images/gui-running.png" alt="A download in progress, with Pause and Cancel buttons" width="640"><br>
  <img src="docs/images/gui-paused.png" alt="A paused download: the Paused badge, the Resume button and a dimmed progress bar" width="640"><br>
  <img src="docs/images/gui-cancelled.png" alt="A cancelled download, showing the course and step it stopped during" width="640">
</p>

**Paywalls and bot checks.** Some readings are behind a news paywall or a "verify you're human" page. The scraper never tries to get past those. It lists them under **Needs your browser**, grouped by course. Click a link to open it in your usual browser, where you're signed in, and save it as a PDF. Then drop the file on that link's box: it's filed into the course folder where the scraper would have put it (see [Drop zones in the desktop app](#drop-zones-in-the-desktop-app)).

<p align="center"><img src="docs/images/gui-needs-browser.png" alt="The Needs your browser list: blocked links grouped by course, each with a drop zone" width="640"></p>

**Your choices are remembered.** The Canvas URL, cookies file, output folder, options and ticked courses are saved in `.canvas-scraper-gui.json` and restored when you open the app again. When opened from Finder, the macOS app keeps its files, including downloads, in `~/Canvas Scraper`. For more on how the window works, see [Desktop app (GUI)](#desktop-app-gui).

### Build the app from source

You need [Node.js](https://nodejs.org/) 20 or newer (the release builds use Node 24) and Google Chrome.

```bash
git clone https://github.com/barchard/canvas-scraper-cli.git
```

```bash
cd canvas-scraper-cli
```

```bash
npm install
```

To run the app straight from the source:

```bash
npm run gui
```

To package it as a double-clickable app, build for your platform. Each build bundles the code with esbuild, then uses [pkg](https://github.com/yao-pkg/pkg) to make a standalone executable (it downloads a Node base binary the first time):

| Command | Builds (in `dist/`) | Open the app with |
| --- | --- | --- |
| `npm run build-mac` | `Canvas Scraper.app`, `canvas-scraper-mac-app.zip` and the `canvas-scraper-mac` command-line binary (Apple silicon) | `open "dist/Canvas Scraper.app"` |
| `npm run build-win` | `canvas-scraper-win-gui.exe` (no console window) and `canvas-scraper-win.exe` (console) | double-click `canvas-scraper-win-gui.exe` |
| `npm run build-linux` | `canvas-scraper-linux` | `./dist/canvas-scraper-linux --gui` |

Build the macOS app on a Mac: the app is signed ad hoc and zipped with `codesign` and `ditto`, which only exist on macOS. A copy you built yourself isn't marked as downloaded, so Gatekeeper doesn't block it. To install it, drag `dist/Canvas Scraper.app` into Applications. The Windows build works from any platform.

Run the tests with `npm test`. Every push to `main` builds all three platforms in GitHub Actions (`.github/workflows/build.yml`) and publishes them on the Releases page.

## Dependencies

Canvas-Scraper uses [Puppeteer](https://pptr.dev/), a headless browser, to navigate and scrape data from Canvas. This requires some form of [Chromium](https://www.chromium.org/chromium-projects/) to be available on the system. The easiest way to do this is by installing [Google Chrome](https://www.google.com/chrome/).

To download embedded videos (saved as `mp4`), Canvas-Scraper shells out to [yt-dlp](https://github.com/yt-dlp/yt-dlp), which must be installed and available on your `PATH` (e.g. `brew install yt-dlp` on macOS). It handles [YouTube](https://www.youtube.com/) and [Panopto](https://www.panopto.com/) links. If `yt-dlp` is not installed, video links are skipped (with a warning) and the rest of the scrape continues normally.

For **YouTube** links, recent `yt-dlp` versions need a JavaScript runtime — without one you'll see "No supported JavaScript runtime could be found" and some formats may be missing or fail. Install [Deno](https://deno.com/) and `yt-dlp` will pick it up automatically: `brew install deno` (macOS) or `scoop install deno` (Windows). See the [yt-dlp EJS wiki](https://github.com/yt-dlp/yt-dlp/wiki/EJS) for details.

**Windows path length:** course/module folders can nest deeply; the scraper passes `yt-dlp` an absolute output path so it can use Windows extended-length paths and avoid the 260-char `MAX_PATH` limit. If you still hit `unable to open for writing … No such file or directory`, either [enable Win32 long paths](https://learn.microsoft.com/windows/win32/fileio/maximum-file-path-limitation) (`LongPathsEnabled`) or use a short output directory near the drive root, e.g. `-o D:\c`.

Panopto videos are often behind a login. So that `yt-dlp` can authenticate, the scraper converts your cookies file into a cookie file it passes to `yt-dlp`. For login-gated Panopto sites (e.g. `*.hosted.panopto.com`), make sure your cookies file also includes the cookies for the Panopto domain (export them the same way you export your Canvas cookies, while signed into Panopto).

A link to a Panopto **folder** (e.g. `…/Pages/Sessions/List.aspx?folderID=…`) is downloaded as a playlist — every session in it is saved as `mp4` into a subfolder named after the folder. A link to a single **session** (`Viewer.aspx`/`Embed.aspx?id=…`) downloads just that one video.

To send other providers through `yt-dlp`, add their hostnames to the `videoHosts` array in `config.json` (it accepts anything [yt-dlp supports](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md), e.g. `"vimeo.com"`). Subdomains match automatically, so `panopto.com` already covers `*.hosted.panopto.com`. Any external link not matched by a video host is downloaded directly as a file.

## Getting Started

You'll first need to get the cookies for your current Canvas session to allow the scraper to have credentials to your Canvas. The cookies file can be either a **JSON array** of cookie objects (an example can be found in cookies-example.json) or a **Netscape HTTP Cookie File** (the `cookies.txt` format exported by many extensions and used by `curl`/`yt-dlp`). The scraper auto-detects which format the file is in, so either works.

#### Recommended: log in interactively

The easiest way is to let the scraper capture the cookies for you. Run:

```
node index.js login https://<school_domain>
```

A Chrome window opens at your Canvas domain. Log in normally — single sign-on and two-factor prompts all work, because you're logging in yourself. If you want video downloads, open and sign in to your Panopto site in the same window too. Then return to the terminal and press **Enter**: the scraper reads your session cookies straight out of the browser (including `HttpOnly` cookies like `canvas_session`, which extensions that read `document.cookie` can't see) and writes them to `cookies.json`. No extension and no hand-merging required.

**Session checks before closing.** After you press Enter, the login flow checks
whether it captured cookies for the login-gated content sources — **Panopto**
(videos) and **Study.Net** (course-pack materials). If either is missing it
**warns you and gives you a second chance without closing the browser**: sign in
to the flagged site(s) in the same window — for Panopto, open your Panopto site;
for Study.Net, open any course's "Study.Net Materials" tab (that signs you in) —
then press Enter again and it re-checks. If you set `"panoptoUrl"` (and/or
`"studyNetUrl"`) in `config.json`, it opens that site for you in a new tab
automatically so you only have to sign in. This way you find out about a missing
session right away, instead of when those downloads silently fail (and leave an
empty folder) later. (Press Enter without signing in to continue without that
source.)

By default the cookies are written to `cookies.json`; pass `-c <path>` to write elsewhere (use the same path you'll pass the scraper). This is a **fresh** login each time — no browser profile is saved, so you log in again whenever your cookies expire.

You can also fold the login into a scrape in one shot with the `--login` flag — it captures cookies first, then scrapes:

```
node index.js --login https://<school_domain>/courses/<course_id> --all
```

#### Alternative: export with a browser extension

If you'd rather not use the interactive flow, log into Canvas in your browser and use an extension to export your current cookies (e.g. [CookieManager](https://chromewebstore.google.com/detail/cookiemanager-cookie-edit/hdhngoamekjhmnpenphenpaiindoinpo) for Chrome), saving them to `cookies.json`.

### Cookies for Panopto (and other login-gated videos)

Panopto support is built in — `panopto.com` and its subdomains (e.g. `*.hosted.panopto.com`) are already recognized, so you **do not** need to change `config.json` to download Panopto videos. Optionally, set `"panoptoUrl"` in `config.json` to your Panopto site (e.g. `"https://<your-org>.hosted.panopto.com"`); the interactive `login` flow will then open it for you automatically if it notices your Panopto cookies are missing.

There is **no separate Panopto cookies file**. The scraper uses one cookies file for everything: it authenticates Canvas with it and also converts it into the cookie file it hands to `yt-dlp`. To download login-gated Panopto videos, that same file must also contain your Panopto session cookies.

If you used the interactive `login` flow above, this is automatic: just open and sign in to your Panopto site in the same browser window before you press Enter — the capture reads every cookie in the browser, so Canvas and Panopto are saved together in one file.

If you're exporting cookies with an extension instead, add the Panopto cookies to the file by hand:

1. In the same browser, open and sign in to your Panopto site (e.g. `https://<your-org>.hosted.panopto.com`).
2. Using CookieManager (or your cookie-export extension), export the cookies for the Panopto domain.
3. Open your cookies file and add the exported Panopto cookies alongside your Canvas cookies, then save. For a JSON file (see `cookies-example.json`) append the Panopto cookie objects to the array; for a Netscape `cookies.txt` file append the Panopto cookie lines.

**Name and location:** Panopto has no special filename or path — reuse the cookies file you already pass to the scraper. By default that is `cookies.json` in the directory you run the scraper from; if you pass `-c <path>` (or set it in the wizard), put the Panopto cookies in that file. Canvas and Panopto entries simply live side by side in the same array, for example:

```json
[
  { "name": "canvas_session", "value": "…", "domain": ".instructure.com", "path": "/", "secure": true },
  { "name": ".ASPXAUTH",      "value": "…", "domain": "your-org.hosted.panopto.com", "path": "/", "secure": true }
]
```

If the Panopto cookies are missing or expired, those video downloads are skipped with a warning and the rest of the scrape continues.

### Cookies for news and publisher sites (The Economist, NYT, …)

Courses often link to articles on subscription sites. If you have your own subscription, the scraper can use your session so those articles are saved in full instead of as a "subscribe" teaser. These cookies go into the same cookies file as everything else. Adding them never removes your Canvas or Panopto cookies, and logging in to Canvas again never removes them either.

Pick whichever fits how you browse. All three work on macOS, Windows and Linux and need no special system permissions:

```bash
# 1. Any browser (including Safari): sign in once in a Chrome window the scraper opens
canvas-scraper login --site economist.com

# 2. Any browser: import a cookie export (JSON or cookies.txt) made with a browser extension
canvas-scraper cookies import ~/Downloads/cookies.txt --site economist.com

# 3. Firefox: read the cookies straight from your Firefox profile
canvas-scraper cookies import --browser firefox --site economist.com
```

- `--site` takes one or more sites, comma-separated (`--site economist.com,nytimes.com`). Only those sites' cookies are saved, even if an export holds your whole browser.
- `--profile <name>` picks a non-default Firefox profile. `--jar <path>` (or `-c`) picks a cookies file other than `cookies.json`.
- Safari and Chrome cookies aren't read directly: Safari's store needs Full Disk Access, and Chrome encrypts its cookies. Use option 1 or 2 for those browsers.
- If an article is still paywalled, `report-skipped.csv` says why: **needs login** (no cookies saved for that site) or **session expired** (cookies saved but they didn't unlock it). Both include the command to fix it.

**Sites that block automated browsers.** Some publishers (The Economist among them) refuse any browser driven by software and show a page like "Access is temporarily restricted" / "unusual activity". The scraper does not try to get around this. Instead:

- `login --site` spots the block, says so, saves nothing for that site, and points you to option 2 (a cookie export from your own browser).
- During a scrape (and `--dry-run`), a blocked article prints a `[WARNING] BLOCKED` line. It is listed in `report-skipped.csv` / `dry-run-report.csv` with a reason starting `bot-blocked:`, and a `bot-wall` entry with what the scraper saw goes into `download-diagnostics.jsonl`. Imported cookies may not help for these sites. Open the article in your own browser, save it as a PDF, and add it with [`canvas-scraper import`](#manual-import-import).
- Once a site has blocked the scraper, its other links (including its subdomains) are skipped for the rest of the run. Each one prints `[NOTE] SKIP` and gets its own `bot-blocked:` row in the report naming the link that was blocked first. That way every article you need to save by hand is still listed, without loading each one only to hit the same block. A new run tries the site again.
- In the [desktop app](#desktop-app-gui) and the [terminal UI](#terminal-ui---tui), paywalled and bot-blocked links are collected in a **Needs your browser** list as the run goes. In the desktop app the list is grouped by course: each course has a heading with its count, a link to the course on Canvas, and **Open these** to open just that course's links. Click a link (or **Open all**) to open it in your default browser, where you're already signed in. Save the page as a PDF, then drop the file on that link's box in the list (or click **Choose file…**). It's filed into the same course and folder the scraper would have used, shown in the box as **Files into:** (see [Drop zones in the desktop app](#drop-zones-in-the-desktop-app)). In the terminal UI, the links are clickable in terminals that support hyperlinks (iTerm2, Ghostty, WezTerm, Kitty, VS Code). When the run ends, press `o` to open them all, or Enter to quit. The scraper never tries to get past a bot check itself.

### Using Pre-Compiled Release

First, download the latest version from the [Releases](https://github.com/xxmistacruzxx/canvas-scraper/releases) page:

| Download | Use it for |
| --- | --- |
| `canvas-scraper-mac-app.zip` | macOS desktop app: unzip, then open **Canvas Scraper.app** |
| `canvas-scraper-win-gui.exe` | Windows desktop app: double-click it |
| `canvas-scraper-mac` / `canvas-scraper-win.exe` / `canvas-scraper-linux` | the command line (and the desktop app, see below) |

The `.app` and `-gui.exe` open the [desktop app](#desktop-app-gui). `canvas-scraper-win.exe` double-clicked does too, with a console window beside it. The bare `canvas-scraper-mac` opens in Terminal with the terminal wizard. Run from a shell, every one of them works exactly like the command line below.

When opened from Finder, the macOS app keeps its files (cookies, downloads) in `~/Canvas Scraper`.

e.g Windows<br/>
`./canvas-scraper.exe [options] <url>`

#### macOS: getting past Gatekeeper

The macOS builds are signed ad hoc but not notarized by Apple, so macOS marks them as downloaded from the internet and blocks them the first time. You'll see "Canvas Scraper is damaged and can't be opened", "Apple could not verify… is free of malware", or a `killed` message in Terminal. These builds come from this repository's GitHub Actions workflow (`.github/workflows/build.yml`), built from `main`. If you trust that source, clear the download flag with the commands below. They assume the files are in `~/Downloads`.

**The app (`canvas-scraper-mac-app.zip`):**

```bash
cd ~/Downloads
ditto -x -k canvas-scraper-mac-app.zip .
```

```bash
xattr -dr com.apple.quarantine "Canvas Scraper.app"
```

```bash
mv "Canvas Scraper.app" /Applications/
```

If Safari already unzipped it, skip the `ditto` line. Then open **Canvas Scraper** from Applications as usual.

**The command-line binary (`canvas-scraper-mac`):** downloads also lose the "executable" permission, so restore that too:

```bash
cd ~/Downloads
chmod +x canvas-scraper-mac
```

```bash
xattr -d com.apple.quarantine canvas-scraper-mac
```

```bash
./canvas-scraper-mac --help
```

**Still blocked?**

- If Terminal prints `killed` (no other error), re-apply the ad hoc signature, then run it again:

  ```bash
  codesign --force --deep --sign - "Canvas Scraper.app"
  ```

  For the bare binary, use `codesign --force --sign - canvas-scraper-mac`.
- Without Terminal: try to open the app once and dismiss the warning, then go to **System Settings → Privacy & Security**, scroll to the "Canvas Scraper was blocked" note, and click **Open Anyway**. On macOS 15 (Sequoia) and later, right-click → **Open** no longer offers this, so use System Settings.
- To check the flag is gone, run `xattr "Canvas Scraper.app"`. It should not list `com.apple.quarantine`.

**Linux:** the binary also downloads without the executable permission. Run `chmod +x canvas-scraper-linux` once.

### Using Source Code

You will need [NodeJS](https://nodejs.org/en) and [NPM](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm).

Once installed, download the project dependencies using...

`npm i`

After, you can simply run the entry file directly...

`node index.js [options] <url>`

### Guided setup (no arguments)

Not sure about the flags? Just run it with no arguments:

`node index.js`

This starts an interactive wizard in the same [Ink](https://github.com/vadimdemedes/ink) terminal UI as `--tui` (navigate with the arrow keys, Space to toggle checkboxes, Enter to confirm) and walks you through the whole run: it asks for your Canvas URL, offers to **log you in** (opening a browser to capture your cookies — see [Getting Started](#getting-started)) or reuse an existing cookies file, lets you choose **what to scrape** (assignments / modules / quizzes / videos / study.net), and — if you gave a school domain rather than a single course URL — fetches your enrolled courses so you can **pick one course or scrape them all**. Finally it asks for the output directory and any extras (report / wiki / octarine / transcribe), then runs the scrape — login progress and the scrape itself stream in the same UI.

## Usage

```
Usage: canvas-scraper [options] <url>

Scrape data from a canvas course

Arguments:
  url                      Course URL (https://<school_domain>/courses/<course_id>), or a bare https://<school_domain> to scrape all your courses

Options:
  -o, --output <dir_name>  main output directory; each course is saved in its own subfolder named after the course (default: "courses")
  -c, --cookies <path>     path to cookies file, JSON or Netscape format (default: "cookies.json")
  -a                       scrape assignments (default: false)
  -m                       scrape modules (default: false)
  -q                       scrape quizzes (default: false)
  -v                       scrape the Videos (Panopto) page (default: false)
  -s                       scrape the Study.Net Materials page (default: false)
  -z                       download the Zoom tab's cloud recordings (and transcripts) (default: false)
  -t                       transcribe downloaded videos via config.json transcribeCommand (default: false)
  --dry-run                probe every article/artifact for accessibility and write dry-run-report.csv, without downloading anything (default: false)
  --report                 write a report.csv listing every downloaded asset (default: false)
  --wiki                    organize output into the Karpathy LLM Wiki layout (raw/, wiki/, index.md) (default: false)
  --octarine                organize output into an Octarine workspace (.attachments/, course notes, Index.md) (default: false)
  --fresh                  wipe each course folder and re-download from scratch; the default resumes, keeping files already on disk (default: false)
  --force                  re-download assets even when the manifest says they're already complete (default: trust the manifest and skip them) (default: false)
  --prune                  delete local files whose source is gone from the course (default: keep them, only flag them in the manifest) (default: false)
  --all                    scrape all content types (-a -m -q -v -s -z)
  --courses <ids>          comma-separated course ids to scrape (subset of a bare-domain URL); omit for all courses
  --tui                    run with the interactive terminal UI (Ink)
  --gui                    open the desktop window instead of the terminal UI (the default when not started from a terminal)
  --login                  open a browser to log in and capture cookies before scraping
  --login-mode <mode>      cookie capture strategy for --login (default: "fresh")
  -h, --help               display help for command

Commands:
  login [options] [url]    open a browser to log in and save your Canvas (and Panopto) cookies (see "Getting Started"); --site <sites> signs in to publisher sites instead
  cookies import [file]    import publisher-site cookies from an export file or --browser firefox (see "Cookies for news and publisher sites")
```

Use any combination of the `a`, `m`, `q`, `v`, and `s` flags to choose what to scrape. If none are provided, all of them are scraped. (`-t`, `--dry-run`, `--report`, `--wiki`, `--octarine`, `--fresh`, `--force`, and `--prune` are separate modifiers — they are **not** included in "scrape all".)

### Resuming a scrape (`--fresh`, `--force`)

**Scraping is safe to run repeatedly.** By default the scraper reconciles each
course folder **in place** instead of wiping it: files already downloaded are
kept and **skipped** on the next run, so a re-run fetches only what's missing or
incomplete. This makes it safe to re-run after an expired cookie, a dropped
connection, or a `Ctrl-C` — you don't lose (or re-download) the work already
done, and you pick up where you left off.

How it knows what's already done: each course folder carries a small
`.scrape-manifest.json` recording every downloaded asset (its source URL, saved
path, and size). On the next run a file whose manifest entry still matches what's
on disk is skipped (logged as `[NOTE] SKIP`); a file that's missing or the wrong
size is re-downloaded. The manifest keys assets by a normalized URL, so a Canvas
link whose one-time `verifier` token has rotated still matches.

Downloads are also **interruption-safe**: every file is written to a temporary
`.part` file and renamed into place only once it has fully arrived, so an aborted
run never leaves a truncated file that a later run would trust as complete. A
leftover `*.part` file means that download was interrupted (it will be re-fetched
next run).

**Videos** resume too: `yt-dlp` downloads are recorded in a per-course
`.yt-dlp-archive.txt` and skipped on the next run (and a partially-downloaded
video resumes rather than restarting), so re-running never re-fetches gigabytes
you already have.

**Content that locks, unlocks, or is archived.** Because courses change as the
term progresses, a re-run reconciles state rather than assuming it's fixed:

- **Locked → unlocked:** an item that was inaccessible (so nothing was saved)
  simply downloads on the run after it opens up — resume fills the gap.
- **Downloaded → locked:** once a file is on disk it's skipped on later runs, so
  a now-locked item keeps the copy you already have (the scraper never even
  re-requests the locked endpoint).
- **Archived / removed:** an asset the manifest recorded but that's no longer
  referenced anywhere in the scraped course is flagged `removed` in the manifest
  and, by default, **kept on disk** (a run logs `[NOTE] RESUME … kept on
  disk`). This detection is scoped to the content types you actually scraped, so
  a partial run (e.g. `-a` only) never touches modules' or quizzes' files.

Three escape hatches:

- `--fresh` deletes each course's folder and re-downloads everything from
  scratch — use it to discard a previous scrape entirely (sibling courses in the
  output directory are left untouched; only the courses in this run are wiped).
- `--force` keeps the existing files but re-downloads every asset even if the
  manifest marks it complete — use it if you suspect a file on disk is corrupt.
- `--prune` deletes local files whose source is no longer in the course (instead
  of just flagging them) — use it to keep the output an exact mirror of the
  current course. Also scoped to the categories you scraped.

**Resume works under `--wiki` / `--octarine` too.** Those layouts relocate each
course into `raw/<course>` / `.attachments/<course>` (keeping its internal
structure), and the resume manifest and `.yt-dlp-archive.txt` travel inside the
folder with it. On the next run the scraper detects the relocated course and
**resumes directly into it** (logged as `[NOTE] RESUME … layout`) — skipping
files already there and downloading only what's new — rather than re-fetching
everything into a fresh canonical folder. Re-applying `--wiki` / `--octarine` is
idempotent: the organizer merges any new files into the existing layout and
regenerates the index, so `--all --wiki` is safe to run over and over. `--fresh`
wipes the course everywhere (canonical **and** any reorganized copy) for a clean
slate.

Point the scraper at a bare `https://<school_domain>` to work across your courses. By default every course is scraped; pass `--courses 123,456` to limit the run to specific course ids. In the interactive terminal UI you don't need the ids — the Scrape action lists your courses as a checklist where you can toggle individual courses with **Space** or use the **All courses** row to select/de-select every course at once (all start selected).

### Timeouts and waiting

When the scraper is waiting on something, it shows a running timer instead of going quiet. The terminal UI shows a line such as `⏳ Waiting for www.example.com to load — 0:12 (gives up at 0:30)`. If nothing new has appeared for a while, it shows `⏳ No new output for 1:05 …` along with the last thing it did. On the plain command line, the same message is printed every 30 seconds while a wait lasts.

Every limit can be changed in `config.json` with a `"timeouts"` object, in **seconds**. Leave out any you don't want to change:

```json
"timeouts": {
  "chromeRequest": 300,
  "openTab": 300,
  "pageLoad": 60,
  "articleLoad": 30,
  "siteResponse": 30,
  "downloadStall": 60,
  "chromeCheck": 30
}
```

| Setting | What it limits | Default |
| --- | --- | --- |
| `chromeRequest` | Any single request to Chrome (rendering a PDF, running a script, …) | 300 |
| `openTab` | Opening a new Chrome tab | 300 |
| `pageLoad` | Loading a Canvas page | 60 |
| `articleLoad` | Loading an outside article before saving it as a PDF | 30 |
| `siteResponse` | An outside site starting to answer a download | 30 |
| `downloadStall` | A download that stops sending data | 60 |
| `chromeCheck` | Checking that Chrome still answers before restarting it | 30 |

Raise `chromeRequest` or `pageLoad` on a slow machine or connection. Lower `articleLoad` or `siteResponse` to move past unresponsive news sites faster. Unknown names and values that aren't positive numbers are ignored, with a warning at the start of the run.

### Desktop app (GUI)

The same program can show a window instead of the terminal UI. It opens:

- when you double-click the app or executable (there's no terminal to draw on), or
- when you pass `--gui` (or run `npm run gui`), e.g. `node index.js --gui`. `--gui <url>` fills in the URL for you.

From a terminal, running with no arguments still opens the terminal wizard, and flag-driven runs never open a window. `--tui` always picks the terminal UI.

The window walks through the same steps as the wizard: your Canvas URL and **Log in…** (a Chrome window opens; sign in, then click **I'm signed in — continue**), **Load my courses** to choose a subset (skip it to download every course), what to download, the output folder and the extra options. Progress shows the current course and phase, download and transcription bars, and the log. **Open folder** shows the results when it's done.

While a download or re-transcription runs, **Pause** lets the current page, file or video finish, so nothing is left half-saved, then waits until you click **Resume**. The status shows **Pausing…** while that last item is still downloading, and **Paused** once it's done. **Cancel** stops at once: it stops yt-dlp, along with any ffmpeg or transcriber it started, and closes the scraper's Chrome. Files already downloaded are kept, so the next run picks up where it stopped:

- A file that was downloading is written to a `.part` file and only renamed into place once it's complete, so a cancel deletes the `.part` and the next run downloads that file again from the start. You never get a truncated file under its real name.
- A video that was downloading keeps yt-dlp's `.part` file(s), and the next run resumes them. A video is only added to the course's `.yt-dlp-archive.txt` once it's fully downloaded and merged, so a half-done one is never skipped.
- A video whose transcription was cancelled isn't transcribed again on the next run (it's already downloaded); use **Re-transcribe downloaded videos** for that. A cancelled run doesn't reconcile the course, so `--prune` never removes files the run didn't get to. Closing the window mid-run cancels it the same way.

The form is remembered between launches in `.canvas-scraper-gui.json`, in the working folder: the Canvas URL, cookies file, output folder, every option, and the course list with the courses you ticked. Next time, that list is shown with the same courses ticked, without loading it again. **Reload my courses** fetches the list again and keeps your choices; a course you haven't seen before starts ticked. A course that's gone from Canvas drops off the list. If the file is from an older version, was edited by hand or is damaged, the parts that still make sense are restored and the rest fall back to the defaults: an option that no longer exists is ignored, and a new one starts at its default.

**About** lists the [system packages](#checking-system-packages) along with the version details. If yt-dlp or ffmpeg is missing, a banner at the top of the window says so.

How it works: the app serves a page on `127.0.0.1` (random port, with a per-launch token in the address that every request must carry) and opens it in your installed Google Chrome as an app window, using a temporary profile. Closing the window quits the app. Without Chrome, the page opens in your default browser and explains that Chrome is needed. The page (`gui/page.js`) and its server (`gui/server.js`) call the same `runScrape` / `runLogin` / `retranscribeAll` core as the CLI and TUI.

### Checking system packages

Some downloads rely on programs installed separately. Both front-ends check for them:

| Program | Needed for | If it's missing |
| --- | --- | --- |
| Google Chrome | signing in and every scrape | required: nothing runs |
| `yt-dlp` | Panopto/YouTube videos, Zoom recordings, dry-run video checks | those are skipped with a warning |
| `ffmpeg` | merging video and audio tracks (yt-dlp), transcription | video and audio may come down as separate files instead of one `.mp4` |
| Deno | YouTube videos (yt-dlp's JavaScript runtime) | some YouTube formats are missing |
| a transcriber (Whisper) | `-t` and re-transcribe | transcription is unavailable |

- **Terminal UI:** the main menu shows a one-line summary, such as `System packages: 4 of 5 found · missing Deno`. **About** lists each program with its version and path, or the command to install it on your system.
- **Desktop app:** **About** shows the same list as a table. **Re-check** picks up anything you've just installed.

For the transcriber, the check looks for whichever program `-t` would use: `transcribeCommand` from `config.json`, or else the first supported one installed.

When opened from Finder, the macOS app adds the usual install folders (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.deno/bin`) to its `PATH`. Finder doesn't include them, and without them Homebrew's yt-dlp and ffmpeg wouldn't be found.

### Terminal UI (`--tui`)

Add `--tui` (or run `npm run tui`) to drive a scrape from an [Ink](https://github.com/vadimdemedes/ink) terminal UI instead of a wall of log lines: a live spinner, the current course and phase (`3/12 — Modules`), a scrolling pane of the most recent log messages, and a final summary. It accepts all the same flags — e.g. `node index.js https://<school_domain> --all --tui` — and falls back to the interactive wizard when no URL is given.

`--login` works inside the TUI too: `node index.js https://<school_domain> --all --tui --login` opens the browser as an interactive first phase, waits (in the UI) for you to press **Enter** once you're signed in, saves your cookies, then rolls straight into the scrape.

The scraping logic itself lives in a UI-agnostic core (`core/scrape.js`, `runScrape(url, options, hooks)`); the CLI, the TUI and the [desktop app](#desktop-app-gui) are all thin front-ends over it, so the three stay in sync automatically.

### Dry run (`--dry-run`)

Add `--dry-run` to find out **which articles and artifacts are inaccessible before committing to a full download**. The scraper walks the same courses, tabs, and links it normally would — Canvas pages, embedded files, external documents and web pages, Panopto/YouTube videos, Harvard Business Publishing PDFs, and Study.Net materials — but instead of saving anything it only *probes* each item for accessibility:

- Canvas files are fetched and checked (a locked file returns HTTP 403, a broken link 404, an invalid session 401).
- Pages are checked by their load status (a disabled tab or restricted page is flagged).
- External documents and web pages are probed and paywalled / bot-walled articles are flagged.
- Videos are resolved with `yt-dlp --simulate` (no media is downloaded).

**Nothing is written to disk** — no PDFs, files, or videos, and existing output folders are left untouched. Instead the run writes a single `dry-run-report.csv` into the output directory and prints a summary, with one row per probed item:

| Column | Meaning |
| --- | --- |
| `status` | `inaccessible` or `accessible` |
| `kind` | what the item is (`file`, `page`, `webpage`, `video`, `study.net`, `lti-pdf`, …) |
| `url` | the source URL |
| `reason` | why an inaccessible item couldn't be downloaded (e.g. "locked/restricted file (HTTP 403)", "paywalled article") |
| `course_name` / `course_url` | the course it belongs to |

Inaccessible items are listed first (and echoed to the console) so you can see at a glance what a real run would miss. Combine it with the content flags to narrow the probe (e.g. `--all --dry-run`, or `-v --dry-run` to only check videos); on its own with a URL it probes everything. `--dry-run` turns the recorder on itself, so you don't also need `--report`.

### Asset report (`--report`)

Add `--report` to write a `report.csv` into the output directory listing **every asset the scraper downloaded** — Canvas files, external documents, archived web pages, Panopto/YouTube videos, Harvard Business Publishing PDFs, and Study.Net materials. Each row has:

| Column | Description |
| --- | --- |
| `file` | the saved filename |
| `type` | the file's extension (e.g. `pdf`, `mp4`, `docx`) |
| `size_bytes` | the exact size in bytes |
| `size` | the same size, human-readable (`KB`, `MB`, `GB`, … as appropriate) |
| `course_name` | the course the asset came from |
| `course_url` | that course's Canvas URL |
| `original_url` | where the asset was downloaded from |

When scraping all your courses, every course's assets are listed together in one `report.csv` at the top of the output directory. Generated page snapshots (the `HOMEPAGE.pdf` / `MODULE.pdf` / `QUIZ.pdf` course-navigation PDFs) are **not** included — the report covers downloaded assets, not the tool's own page captures.

Alongside it, a second file — `report-skipped.csv` — lists every asset that was **skipped or failed to download** (view-only Study.Net materials, Panopto folders/sessions `yt-dlp` couldn't fetch, external-tool launches with no downloadable file, links that returned an error page, etc.):

| Column | Description |
| --- | --- |
| `url` | the asset's source URL |
| `reason` | why it was skipped or failed |
| `dest_dir` | the folder the scraper would have saved the file into (used by the [manual importer](#manual-import-import) to place a hand-obtained copy) |
| `course_name` | the course the asset belonged to |
| `course_url` | that course's Canvas URL |

`report-skipped.csv` is only written when there is at least one skipped/failed download.

### Error tracking (`errors.csv`)

Every run — no flag required — records the errors it hits (a page that wouldn't load, a submission it couldn't scrape, a browser timeout, etc.) and writes them to `errors.csv` in the output directory so they can be tracked and resolved. It's written only when at least one error occurred, and it's flushed even if the run itself fails partway. Each row has:

| Column | Description |
| --- | --- |
| `time` | when the error was logged (ISO timestamp) |
| `item` | what it was about (e.g. `ASSIGNMENT 'BUS 101 Session 5 — Pre-work'`) |
| `error` | the short, logged error message |
| `error_type` | the underlying error's class (e.g. `TimeoutError`, `ProtocolError`, `TypeError`) |
| `detail` | the underlying cause message (e.g. `Requesting main frame too early!`, `Target.createTarget timed out …`) |
| `course_name` | the course being scraped |
| `course_url` | that course's Canvas URL |
| `stack` | the full stack trace (file + line) of the underlying error, when available |

Together these give a developer (or an LLM) enough to locate and fix a failure: `error` + `item` say what the scraper was doing, `error_type` + `detail` say what went wrong, and `stack` points at the exact code path. The only thing not captured is the failing item's own URL (the `course_url` and the human-readable `item` name are recorded instead).

Transient browser hiccups (`Target.createTarget timed out`, `Requesting main frame too early!`) are automatically retried before they're logged as errors, and the headless browser is launched with a higher `protocolTimeout` (5 min) so opening a tab or rendering a large page under load no longer aborts the scrape.

### Download diagnostics (`download-diagnostics.jsonl`)

`report-skipped.csv` says *that* a download failed and gives a one-line reason, but not enough to fix the scraper when an item that fails automatically still opens fine by hand (Harvard Business Publishing readings are the common case: the Canvas `external_tools/retrieve?url=…hbsp.harvard.edu…` link performs a signed LTI launch that works in a real browser but can fail the headless POST). For those, every run — no flag required — also writes `download-diagnostics.jsonl` in the output directory: one JSON object per line capturing the page state at the point of failure, so the failing case can be reproduced and the scraper updated. It's written only when at least one such diagnostic was captured. Each entry includes:

| Field | Description |
| --- | --- |
| `time` | when the failure was captured (ISO timestamp) |
| `kind` | the download type (e.g. `lti-pdf` for an HBSP launch) |
| `url` | the Canvas link that was attempted (the `retrieve?url=…` launch URL) |
| `target` | the LTI `url` target the launch pointed at (e.g. the HBSP resource) |
| `outcome` | why it ended: `pdf-post-failed`, `no-pdf-form`, `hbsp-expired`, `hbsp-not-accessible`, or `exception` |
| `httpStatus` | the HTTP status the initial launch page returned |
| `landedUrl` | where the launch actually navigated to |
| `launchFormSubmitted` | whether the signed launch form was found and submitted |
| `docTitle` | the landed page's title (often the readable case name) |
| `bodyTextSnippet` | the first ~1 KB of the landed page's text (surfaces status/error pages) |
| `frames` | per-frame form/POST details — `formAction`, `status`, `contentType`, `contentDisposition` — for every frame that held a download form (the PDF bytes are **not** included) |
| `error` | the exception message, when the launch threw |
| `course_name` / `course_url` | the course being scraped |

Between `outcome`, `landedUrl`/`httpStatus`, `bodyTextSnippet`, and the per-frame POST `status`/`contentType`, an entry says exactly where the launch diverged from a successful download — a `403` on the `pdf-downloads` POST, an HTML error page returned where a PDF was expected, a launch that never navigated, or a "not accessible" status page — which is what the scraper needs to be taught the case.

### Manual import (`import`)

When an item can't be pulled automatically but opens fine by hand (again, HBSP readings are the common case), the `import` subcommand files a copy you downloaded yourself into the exact place the scraper would have put it — so the output tree stays complete. It's a pure filesystem operation (no browser, no login):

```bash
# 1. Scrape as usual — gaps land in report-skipped.csv with a dest_dir.
canvas-scraper <canvas url>/courses/12345 -a -m --report

# 2. Open the failed links by hand and save the files into courses/import/,
#    then map each file to its gap and import:
canvas-scraper import courses --interactive
```

How it works:

- The **worklist** is the set of gaps the scraper recorded — it reads `report-skipped.csv` (and `download-diagnostics.jsonl`) from the output directory. Each gap is keyed by its original Canvas URL and carries the `dest_dir` the file belongs in.
- You drop the hand-obtained files into `<output>/import/` and tell the importer which gap each one fills, either with `--interactive` (it prompts you per file) or by writing a **manifest** — `<output>/import/manifest.csv` with `file,url` columns (JSON is also accepted). The `url` is the gap's Canvas link from `report-skipped.csv`; matching also succeeds on the HBSP resource id (e.g. `H03PQF-PDF-ENG`) if the URL was lightly edited.
- Each file is copied to its `dest_dir` (falling back to `<output>/<course>/IMPORTED/` for older rows with no `dest_dir`), a `<file>.imported.json` sidecar records where it came from, and the import is logged to `<output>/import/imported.log.jsonl`. If the scrape produced a `report.csv`, imported files are appended to it as first-class assets.
- Imports are **idempotent** — re-running skips anything already imported — and `--dry-run` shows what would happen without copying.
- If the output was reorganized with `--wiki` or `--octarine`, the importer notices, places the file under `raw/` (or `.attachments/`) beside the scraped material, and regenerates `index.md` / the Octarine notes so the import shows up in the catalog.

| Flag | Description |
| --- | --- |
| `-o, --output <dir>` | output directory to import into (also the first positional arg; default `courses`) |
| `--from <path>` | an extra worklist source (a `.csv` or `.jsonl` of gaps) in addition to the output dir's reports |
| `--manifest <path>` | manifest file (default `<output>/import/manifest.csv`) |
| `--dir <path>` | folder holding the dropped files (default `<output>/import`) |
| `--interactive` | prompt to match each unmapped dropped file to a gap |
| `--dry-run` | show what would be imported without copying anything |

#### Drop zones in the desktop app

In the [desktop app](#desktop-app-gui), each link in the **Needs your browser** list has its own drop zone, so you don't need a manifest for links that were blocked in the run you just did:

1. Click the link, save the page as a PDF in your own browser.
2. Drag the saved file onto that link's box (or click **Choose file…**). You can drop more than one file on a link, for example a book saved one chapter at a time.
3. The box turns green and lists where each file went.

How the app keeps files in the right place:

- **The box decides the folder, not the page.** Each box stands for one gap: the link, its course and the folder the scraper would have saved it into, as the scraper reported it. The app keeps that record and files the dropped file by it. The page only says which box the file was dropped on, so a file can't be sent to another course or folder from there.
- **One box per place a link appears.** A reading linked from two modules, or from two courses, gets a box for each, and a file dropped on one box goes only to that box's folder.
- **Nothing is overwritten.** Dropping a second file with the same name keeps both (`reading (1).pdf`).
- **Same records as `import`.** Each file gets the `<file>.imported.json` sidecar with the link and course it came from, a line in `<output>/import/imported.log.jsonl`, and a row in `report.csv` when there is one. A `--wiki` or `--octarine` output files it under `raw/` (or `.attachments/`) and refreshes the catalog.
- **Only after the run.** Drops are refused while a run is still going, because `--wiki` and `--octarine` reorganize the output at the end of the run. Wait until it finishes, then drop.
- **Only this run's links.** The boxes are for the latest run in this window. For gaps from earlier runs, use `canvas-scraper import`.
- The folder always stays inside the output folder. A gap with no recorded folder goes to `<output>/<course>/IMPORTED/`.

### LLM Wiki layout (`--wiki`)

Add `--wiki` to reorganize the output into the [LLM Wiki pattern](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) popularized by Andrej Karpathy — a layout that separates immutable source material from LLM-generated synthesis, so you can point an agent (Claude Code, Codex, …) at the folder and have it build a knowledge base instead of re-reading every file on each query:

```
<output>/
  raw/        every scraped file, grouped by course/content type — immutable sources
  wiki/       LLM-generated synthesis pages (scaffolded empty, the agent owns this)
  index.md    a catalog of everything under raw/, linked and grouped by course/category
  log.md      an append-only record of each ingest
  CLAUDE.md   the schema: how the vault is laid out and how an agent should maintain it
```

The scraper fills the `raw/`, `index.md`, `log.md`, and `CLAUDE.md` layers and leaves `wiki/` empty for an agent to build out. `index.md` links each source with its type, size, and (where known) the URL it came from — `--wiki` turns the asset recorder on for those source links, so you don't also need `--report`. Combine `--wiki` with the content flags as usual (e.g. `--all --wiki`).

### Octarine workspace (`--octarine`)

Add `--octarine` to organize the output as an [Octarine](https://octarine.app) workspace — Octarine is a local-first Markdown note-taking / personal-knowledge app, so the scrape becomes a set of notes you can open directly:

```
<output>/                    (the Octarine workspace)
  .attachments/              every scraped file, grouped by course/content type
  Courses/<Course>.md        one note per course — YAML properties, a #course tag,
                             and a doclink to each of that course's assets
  Index.md                   a note that doclinks every course note
```

Following Octarine's conventions, downloaded files are kept in the workspace's `.attachments/` folder, notes carry YAML frontmatter ("Properties") and `#tags`, and everything is cross-linked with doclinks (`[[Courses/<Course>]]`, `[[.attachments/<Course>/…/file.pdf]]`) using the full path from the workspace root. Each asset doclink is annotated with its type, size, and (where known) source URL — like `--wiki`, this flag turns the asset recorder on for those links, so you don't also need `--report`. Point Octarine at the output directory to open it as a workspace.

`--wiki` and `--octarine` are two alternative ways to lay out the same files; if you pass both, `--wiki` wins and `--octarine` is skipped.

### Scraping all your courses

Pass a bare domain (no `/courses/<id>`) to scrape **every course you're enrolled in**:

```
node index.js -o courses https://<school_domain>
```

The scraper queries the Canvas API (`/api/v1/courses`, using your cookies) for all your courses — current **and** past/completed enrollments — and scrapes each one into its own subfolder of the output directory, named after the course. The course id is appended (`<Course Name> (<id>)`) only when it's needed to keep the folder name usable or unique. (Courses you can no longer open, e.g. those date-restricted after a term ends, are skipped.) If your institution blocks cookie-authenticated API access, it automatically falls back to scraping the `/courses` page instead. The same flags apply to every course; a course that fails (e.g. an inaccessible homepage) is logged and skipped without stopping the rest.

Give a full course URL to scrape just that one course. It's placed in its own self-contained subfolder of the output directory, named after the course (looked up via the Canvas API, falling back to `course-<id>` if the name is unavailable) — so the main output folder holds one folder per course whether you scrape one course or all of them. Folder names are sanitized to be valid on both macOS and Windows. Because each course lives in its own folder, re-scraping a single course refreshes only that folder and leaves the other courses in the main folder untouched.

The `-v` flag archives the course's **Videos** tab (the Panopto course folder): it launches the Panopto LTI tab while signed in, finds the folder it lands on, and downloads every session as `mp4` via `yt-dlp` into `VIDEOS/`. This requires your Panopto cookies in the cookies file (see [Cookies for Panopto](#cookies-for-panopto-and-other-login-gated-videos)). The nav tab is matched by the label `Videos` by default; if your course names it differently, set `"videosTabLabel"` in `config.json`.

The `-s` flag archives the course's **Study.Net Materials** tab into `STUDYNET/`. Study.Net is a third-party course-pack tool reached through a signed Canvas LTI launch: the scraper opens the tab while signed in, which performs the launch and renders the materials list, then downloads each material (the per-user watermarked PDF / spreadsheet) into `STUDYNET/`. Files are saved **in the instructor's order** with a zero-padded numeric prefix (`01 - <name>.pdf`, `02 - …`) so they sort correctly on disk instead of alphabetically; the numbering matches the list you see in the tab. Website links the instructor included in the list are saved in place as `.url` shortcuts (e.g. `03 - <name> (LINK).url`), keeping the reading list complete and contiguous. The launch usually establishes the Study.Net session on its own, but in practice it's much more reliable if your captured cookies already include a Study.Net session — so if you **never opened a Study.Net page while logging in**, downloads can fail. The easiest way to get one is to open any course's **Study.Net Materials** tab once in the browser during the interactive `login` flow; the login checker now flags a missing Study.Net session and prompts you to do exactly that before it saves your cookies (you can also add a `www.study.net` `PHPSESSID` cookie by hand, or set `"studyNetUrl"` in `config.json` to have the login flow open it for you — note a Study.Net session is short-lived, roughly a day). If the session is missing at scrape time, the run **reports it clearly** (rather than failing silently) and doesn't leave an empty `STUDYNET/` folder behind. The nav tab is matched by the label `Study.Net Materials` by default; if your course names it differently, set `"studyNetTabLabel"` in `config.json`. Anything the tool refuses to hand over (view-only content) is skipped with a warning that points you to the tab so you can open it manually.

The `-z` flag archives the course's **Zoom** tab (the Zoom LTI Pro app) into `ZOOM/`. It opens the tab while signed in and lists the course's **cloud recordings** through the tab's own API. Then it signs in to your institution's Zoom (e.g. `example.zoom.us`) through its SAML SSO, which reuses the identity-provider session already in your cookies, so no extra login step is needed. Finally it downloads every recording's MP4 via `yt-dlp`. This works **even when the host has turned off downloads**, because it saves the same stream the web player plays. Files are named `<YYYY-MM-DD HHMM> <topic>.mp4` in the meeting's time zone. A meeting with several MP4s (for example separate speaker and shared-screen views) gets ` - part N` suffixes. When the player has a transcript, it's saved next to the video as a `.vtt` with speaker names. Recordings already on disk are skipped on a re-run. If SSO fails (an expired identity-provider session), the run says so and you can re-capture cookies with `login`. The nav tab is matched by the label `Zoom` by default; if your course names it differently, set `"zoomTabLabel"` in `config.json`. yt-dlp's own Zoom extractor can't handle these links, so the scraper resolves the signed media URL itself and hands that to `yt-dlp`.

### Transcribing videos

The `-t` flag runs a transcription command on each downloaded video. Set the command in `config.json` as `"transcribeCommand"`; it runs once per finished file, replacing `{}` with the video's path (covering playlists/Panopto folders automatically). If `{}` is omitted, the file path is appended.

Transcription is interleaved with downloading: as soon as each video finishes downloading it starts transcribing in the background while the next video downloads, so the two overlap instead of waiting for the whole folder. Progress shows in the terminal UI as its own `📝` line (alongside the `🎬` download line) with elapsed time, plus a percentage bar when the transcriber prints one — most Whisper-family tools do. Since the command is arbitrary, tools that emit no progress simply show elapsed time until they finish.

[MacWhisper](https://goodsnooze.gumroad.com/l/macwhisper) has no headless CLI, so the practical macOS options are:

```jsonc
// Run a MacWhisper Shortcut you created (input file -> Transcribe -> save .txt next to the video):
"transcribeCommand": "shortcuts run \"Transcribe Video\" -i {}"

// Or just queue each video into the MacWhisper app (you click Transcribe/Export):
"transcribeCommand": "open -a MacWhisper {}"
```

Any other transcriber works too — e.g. a headless Whisper CLI: `"transcribeCommand": "whisper {} --model small --output_format txt"`. `-t` is opt-in.

**Auto-detection:** if `transcribeCommand` is empty, `-t` picks the first installed transcriber for your OS (macOS: `mlx_whisper`, `whisperkit-cli`, `whisper`; Windows: `whisper-faster`, `faster-whisper-xxl`, `whisper`; Linux: `faster-whisper-xxl`, `whisper`) and writes a `.txt` transcript next to each video. In a custom command, `{}` is the video path and `{dir}` is its folder.

**Re-transcribe everything already downloaded** (no login or browser needed):

```bash
node index.js retranscribe -o courses
```

#### Whisper on Windows (pure binary via Scoop)

On Windows you can transcribe with **no Python** using Purfview's standalone [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win). There is no official Scoop bucket for it, so this repo ships a manifest (`bucket/faster-whisper-xxl.json`) that installs the official release binary. In PowerShell:

```powershell
# 1. Install Scoop (skip if you already have it)
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
Invoke-RestMethod -Uri https://get.scoop.sh | Invoke-Expression

# 2a. Install directly from the bundled manifest (adds a `whisper-faster` command):
scoop install .\bucket\faster-whisper-xxl.json

# 2b. ...or add this repo as a Scoop bucket and install by name:
#     scoop bucket add canvas-scraper https://github.com/<you>/canvas-scraper-cli
#     scoop install faster-whisper-xxl

# 3. Verify
whisper-faster --help
```

Then point `transcribeCommand` in `config.json` at the `whisper-faster` shim, sending transcripts to your `VIDEOS` folder:

```jsonc
"transcribeCommand": "whisper-faster {} --model small --language English --output_format txt --output_dir courses\\VIDEOS"
```

`yt-dlp` replaces `{}` with each video's path. Notes:
- `--output_dir` is where the `.txt`/`.srt` files are written (default: the current directory). Set it to wherever you want the transcripts; match your `-o` output path.
- Pick a model by speed/accuracy: `tiny` / `base` (fast, lower quality) → `small` / `medium` → `large-v3` (slowest, best). The standalone runs on CPU and is much faster with an NVIDIA GPU.
- Scoop extracts `.7z`, so the manifest installs a 7-Zip dependency; the first install prints a "No hash" warning (the manifest fills the hash on `scoop update`). If install can't find the exe, the archive layout changed across releases — drop `"extract_dir"` from the manifest.
- Run the scrape with `-t`, e.g. `node index.js -v -t https://<school_domain>/courses/<course_id>`.

#### Whisper on macOS (via Homebrew)

If you'd rather not use the MacWhisper GUI, install a headless Whisper with [Homebrew](https://brew.sh/). The simplest is OpenAI's Whisper, which transcribes the downloaded `.mp4` files directly:

```sh
brew install openai-whisper ffmpeg
whisper --help
```

Then set `transcribeCommand` in `config.json` (sending transcripts to your `VIDEOS` folder):

```jsonc
"transcribeCommand": "whisper {} --model small --language en --output_format txt --output_dir courses/VIDEOS"
```

Faster, native alternatives (both Apple-Silicon-accelerated) are also in Homebrew:
- **`brew install whisper-cpp`** — [whisper.cpp](https://github.com/ggml-org/whisper.cpp)'s `whisper-cli`. It's much faster but needs a downloaded GGML model (`.bin`) and 16 kHz WAV input, so you'd convert with `ffmpeg` first inside the command.
- **`brew install whisperkit-cli`** — Apple's CoreML-based `whisperkit-cli`.

See the model/speed notes above; on Apple Silicon even `medium`/`large-v3` are practical with `whisper-cpp`/`whisperkit-cli`.

In addition to Canvas-hosted files, the scraper now also captures **externally-hosted links** found in assignment descriptions and module/quiz content:
- **Files** (PDFs, Office docs, etc.) are downloaded as-is.
- **Webpages** (e.g. a linked news article) are rendered to a **PDF archive** by the headless browser, named from the page title (e.g. `Journalism That Stands Apart … - The New York Times.pdf`). This is best-effort: paywalled or login-gated pages capture only what's publicly visible, and bot-protected sites may render a blocked page.
- **Videos** (YouTube, Panopto) are downloaded as `mp4` via `yt-dlp`.

Some course materials are **LTI external-tool launches** rather than direct files — most notably Harvard Business Publishing (HBS) cases, which link through Canvas (e.g. `…/external_tools/retrieve?url=…hbsp.harvard.edu…`). For HBS links the scraper performs the signed launch in the authenticated browser and, if the resulting page offers a **Download PDF** option, submits it and saves the PDF automatically (named from the case, e.g. `What Is Strategy.pdf`). This only works for items your institution has licensed for PDF download — exactly what you'd get by clicking the button yourself. Anything that can't be downloaded (a non-HBS tool, or an HBS item that only offers an online reader/video) is listed at the end of the run under "could not download" so you can open the Canvas URL while signed in and save it manually.

## Download File Structure

- ASSIGNMENTS
  - [\<Assignment\> (<(Grade %) or (Points Earned/Total Points) or (N/A) or (✅ or ❌)>)]
    - ASSIGNMENT
      - ASSIGNMENT.pdf
      - {Embedded Files}
      - {External Documents & Videos}
    - COMMENTS.txt
    - SUBMISSIONDETAILS.pdf
    - {Submission Files}
  - ASSIGNMENTS.pdf
- MODULES
  - MODULE SECTION
    - MODULE NAME
      - MODULE.pdf
      - {Embedded Files}
      - {External Documents & Videos}
  - MODULES.pdf
- QUIZZES
  - QUIZ SECTION
    - QUIZ NAME
      - QUIZ.pdf
      - {Embedded Files}
      - {External Documents & Videos}
  - QUIZZES.pdf
- VIDEOS
  - {Panopto folder name}
    - {Session recordings as mp4}
- STUDYNET
  - {NN - Material Name.pdf / .xlsx / …}
  - {NN - Website Name (LINK).url}
- ZOOM
  - {YYYY-MM-DD HHMM Topic.mp4}
  - {YYYY-MM-DD HHMM Topic.vtt}
- HOMEPAGE.pdf

## Development

### Tests

The test suite uses Node's built-in test runner (no extra dependencies) and runs
entirely offline — the resume/download tests spin up a throwaway local HTTP
server rather than touching Canvas or the network. Run them with:

```
npm test
```

`node --test` auto-discovers everything under `test/` (`test/*.test.js`), so new
test files are picked up automatically. Puppeteer's Chromium isn't needed for
the tests; if you're only running them you can skip that download with
`PUPPETEER_SKIP_DOWNLOAD=true npm ci`.

The same suite runs in **GitHub Actions**: the `test` job in
`.github/workflows/build.yml` runs `npm test` on every push to `main` **and on
every pull request**, and the standalone executables are only built/released
once those tests pass (on `main`, not on PRs).

## Video Tutorial

Watch the video below for a quick guide on how to download and use the CLI!

[![Video Tutorial Thumbnail](https://img.youtube.com/vi/LkUe-pfXVFE/0.jpg)](https://www.youtube.com/watch?v=LkUe-pfXVFE)
