# Drop zones on blocked links — plan

## Problem

The desktop app's **Needs your browser** list (see
[blocked-links-plan.md](blocked-links-plan.md)) makes a blocked link easy to
open, but getting the saved PDF back into the corpus still meant leaving the
app: `canvas-scraper import`, a drop folder, and a manifest (or the
interactive prompt) that maps each file to a URL by hand. With a dozen library
links from one course that's slow, and it's easy to map a file to the wrong
link.

## Goal

Drop a saved file on the link it came from and have it filed into the course
and folder the scraper would have used. The main risk is misfiling: putting a
reading under the wrong link, course or folder. Most of the design is about
preventing that.

## Design

1. **The event carries the destination.** `helpers.notifyBlocked(url, reason,
   kind, destDir)` now receives the folder the scraper was saving into (every
   caller already had it for `report.recordFailure`). The event also carries
   `courseUrl`. It fires once per **URL and folder** instead of once per URL:
   the same reading linked from two modules or two courses is two gaps with two
   folders, and each needs its own drop zone. The TUI already dedupes its list
   by URL, so its display is unchanged.
2. **The server keeps the gap; the page gets an id.** `gui/server.js`
   `pickBlocked()` splits each event into:
   - `gap` (server only): URL, reason, course name and URL, `destDir`, and the
     run's output folder.
   - `item` (sent to the page): an `id` (a hash of URL, course URL, `destDir`
     and output), the link, reason, course name, and `folder`, the destination
     relative to the output folder, shown in the box as **Files into:**.
   The page never sees, or sends back, an absolute path.
3. **Upload by id.** `POST /api/import-file?id=<id>` takes the raw file
   (`application/octet-stream`, name in `x-filename`). The server looks up the
   gap by id and ignores any other query field. It needs the launch token and a
   non-CORS-safelisted content type (the same CSRF guards as the JSON routes).
   It refuses unknown ids (404), an empty body (400), files over 1 GiB (413),
   and any upload while a run is going (409), because `--wiki` and `--octarine`
   reorganize the output at the end of the run. While an import is in progress
   no new run can start. The filename is reduced to a safe basename
   (`uploadName`). The body is streamed to a private temp folder, imported, and
   the temp folder is removed.
4. **Filing.** `core/import.js` `importToGap(srcFile, gap, { output })` builds
   the same resolved entry the manifest flow would and passes it to
   `applyImports`. That writes the same sidecar, import-log line and
   `report.csv` row as `canvas-scraper import`, with provenance taken from the
   gap, never from the file. It also:
   - remaps the folder under `raw/` or `.attachments/` for a reorganized output
     and re-indexes the catalog;
   - falls back to `<output>/<course>/IMPORTED/` when there's no folder, or when
     the recorded folder is outside the output folder;
   - refuses a gap with no http(s) URL, a missing file, or any destination
     outside the output folder;
   - never overwrites: a name clash gets ` (n)`.
5. **Fix: no `raw/raw/`.** A scrape that resumed into an already-reorganized
   course records a `destDir` under `raw/`. `remapUnderSubdir` used to prefix
   `raw/` again. It now leaves a path alone when it's already under the subdir
   (matching the whole folder name, so a course called `rawhide` still moves).
   This also fixes `canvas-scraper import`.
6. **Grouped by course.** The list is grouped by course, in the order courses
   first had a blocked link. Each group has a heading with the course name, a
   count, **Open in Canvas ↗** and **Open these** (just that course's links).
   Items carry `courseUrl` (https only) for this; the server adds it to the
   pages `/api/open-url` may open. Links with no course go under "Other links".
7. **Page.** Each blocked item gets a dashed drop zone showing **Files into:**,
   with a **Choose file…** button as a keyboard and no-drag fallback. Files
   upload one at a time. On success the server broadcasts
   `{ type: "blocked-imported", id, imported }` and records it on the item, so
   other windows and a reloaded page show the box as done. A drop anywhere else
   in the window is ignored, so the app doesn't navigate away to the file.

## Not in scope

- Checking that the file's content matches the link. The scraper can't read the
  page (that's why it's blocked), so there's nothing to compare against. The
  box shows the destination before you drop, and the sidecar records the link,
  so a mistake is easy to spot and undo.
- Drop zones in the TUI. A terminal has no drag and drop. Use
  `canvas-scraper import`.
- Gaps from earlier runs. The list is the current run's. Use
  `canvas-scraper import` with `report-skipped.csv`.

## Tests

- `test/import.test.js`: `importToGap` files into the gap's folder with the
  gap's provenance; two courses' copies of one link stay apart; no overwrite;
  IMPORTED fallback; nothing outside the output folder; bad gaps write nothing;
  wiki remap and re-index; resumed-in-`raw/` isn't doubled; `remapUnderSubdir`
  edge cases.
- `test/gui.test.js`: one id per link and folder (repeats merged, no absolute
  paths sent to the page); same filename dropped on three gaps lands in three
  folders with the right bytes and provenance; query parameters and `../` in
  the name can't redirect a file; repeat drops keep both copies and are
  replayed on reload; refusals (mid-run, unknown id, no token, wrong type,
  empty) write nothing; `pickBlocked` id inputs; `uploadName`; the page has
  the drop zone.
- `test/blocked-links.test.js`: the event carries course and folder and is
  sent once per link and folder.
