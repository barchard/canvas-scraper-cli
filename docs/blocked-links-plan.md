# Clickable blocked links in the GUI and TUI — plan

## Problem

When a paywall or bot wall stops an external article, the scraper logs a
`[WARNING] BLOCKED` / `PAYWALL` line and writes a `report-skipped.csv` row. In
the desktop app the URL is plain text in the log, and in the terminal UI only
the last 14 log lines stay on screen, so blocked links scroll away during a long
run. Getting each page by hand meant copying URLs out of the CSV.

## Scope decision

This makes blocked links easy to open in the user's **own** browser, where they
are signed in, so they can save the page and add it with `canvas-scraper import`.
It does **not** try to get past bot detection: no stealth plugins, fingerprint or
user-agent spoofing, or CAPTCHA solving. Those defeat a control the site put in
place on purpose, are against the sites' terms, and break whenever the site
updates its defenses. See [paywall-plan.md](paywall-plan.md) for the same
decision about paywalls.

## Design

1. **Event.** `helpers.notifyBlocked(url, reason, kind)` fires once per URL per
   run from every place a link is blocked or skipped because its site blocked
   the browser earlier. `runScrape` routes it to
   `hooks.onProgress({ type: "blocked", url, host, kind, reason, courseName })`
   only when a front-end is listening. The plain CLI is unchanged.
2. **Opener.** `core/openUrl.js` opens http(s) URLs only, in the default
   browser (`open` / `xdg-open` / `rundll32 url.dll,FileProtocolHandler`, so no
   shell parses the URL on Windows), and formats OSC 8 terminal hyperlinks.
3. **GUI.** The server forwards blocked events as `{ type: "blocked", item }`,
   keeps the run's list (replayed in `hello` when the page reloads) and serves
   `POST /api/open-url`. That endpoint needs the launch token and opens only
   URLs in the current run's blocked list, so it can't be used to open arbitrary
   URLs. The page shows a "Needs your browser" card with each link, its reason,
   and an **Open all** button. Each link also has a drop zone that files a saved
   copy into the link's own course and folder: see
   [blocked-link-dropzones-plan.md](blocked-link-dropzones-plan.md).
4. **TUI.** A "Needs your browser" box lists up to 8 links as OSC 8 hyperlinks
   (Ink 7 measures and wraps these correctly); the rest are in
   `report-skipped.csv`. When the run ends with blocked links and the terminal
   has a keyboard, the TUI waits: `o` opens them all, Enter/q/Esc quits. Without
   a keyboard (stdin isn't a TTY) it exits as before.

## Tests

`test/blocked-links.test.js` (opener, OSC 8, event dedupe, TUI list and `o`
key) and `test/gui.test.js` (event stream, reload replay, `/api/open-url`
allow-list and token check).
