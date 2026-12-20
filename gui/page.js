/**
 * The GUI's single page (HTML, CSS and script), served by gui/server.js.
 *
 * Kept as a JS string so esbuild inlines it into the packaged binary with no
 * asset loader. The script inside avoids backticks and "${" so the template
 * literal below needs no escaping.
 */
export const PAGE_HTML = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Canvas Scraper</title>
<style>
  :root {
    --bg: #f6f7f9; --card: #fff; --text: #1d2330; --muted: #6a7282; --line: #e2e5ea;
    --accent: #2f6fde; --accent-text: #fff; --ok: #1f8a4c; --warn: #b26b00; --err: #c43838;
    --log-bg: #f0f2f5; --bar: #dfe3ea;
    color-scheme: light dark;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #15171c; --card: #1e2128; --text: #e6e8ec; --muted: #9098a6; --line: #2e323b;
      --accent: #5b8ff0; --log-bg: #111318; --bar: #2c3038;
      --ok: #4cc27f; --warn: #e0a33b; --err: #ef6b6b;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: var(--bg); color: var(--text);
    font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  }
  header {
    display: flex; align-items: baseline; gap: 12px; padding: 16px 24px 8px;
  }
  header h1 { font-size: 18px; margin: 0; font-weight: 650; }
  header .where { color: var(--muted); font-size: 12px; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  main { padding: 8px 24px 24px; display: grid; gap: 14px; max-width: 980px; margin: 0 auto; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
  .card h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 0 0 12px; font-weight: 600; }
  label.field { display: grid; gap: 4px; margin-bottom: 10px; }
  label.field span { font-size: 12px; color: var(--muted); }
  input[type=text] {
    width: 100%; padding: 8px 10px; border-radius: 7px; border: 1px solid var(--line);
    background: var(--bg); color: var(--text); font: inherit;
  }
  input[type=text]:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .grow { flex: 1; min-width: 220px; }
  button {
    font: inherit; padding: 7px 14px; border-radius: 7px; border: 1px solid var(--line);
    background: var(--card); color: var(--text); cursor: pointer;
  }
  button:hover:not(:disabled) { border-color: var(--accent); }
  button.primary { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 600; }
  button:disabled { opacity: .5; cursor: default; }
  .checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px 14px; }
  .checks label, .extras label { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
  .checks input, .extras input { margin-top: 3px; }
  .extras { display: grid; gap: 6px; margin-top: 8px; }
  .extras small { color: var(--muted); display: block; }
  details summary { cursor: pointer; color: var(--muted); margin-top: 10px; }
  .courses { max-height: 220px; overflow: auto; border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; margin-top: 10px; display: grid; gap: 4px; }
  .courses .course-row { display: flex; gap: 10px; align-items: baseline; }
  .courses .course-row label { flex: 1; }
  a.canvas-link { color: var(--accent); font-size: 12px; white-space: nowrap; text-decoration: none; }
  a.canvas-link:hover { text-decoration: underline; }
  .sub a.canvas-link { font-size: inherit; color: inherit; text-decoration: underline; text-decoration-color: var(--muted); }
  .courses .all { font-weight: 600; border-bottom: 1px solid var(--line); padding-bottom: 6px; margin-bottom: 2px; }
  .hint { color: var(--muted); font-size: 12px; }
  .banner { padding: 10px 14px; border-radius: 8px; border: 1px solid var(--warn); color: var(--warn); }
  .banner.err { border-color: var(--err); color: var(--err); }
  .status { font-weight: 600; display: flex; gap: 8px; align-items: center; }
  .status .grow { flex: 1; }
  .run-controls { display: flex; gap: 8px; }
  .run-controls button { font-weight: 500; }
  button.danger { color: var(--err); }
  .prog.frozen { opacity: .55; }
  .prog.frozen .bar i { transition: none; }
  .spinner { width: 14px; height: 14px; border: 2px solid var(--bar); border-top-color: var(--accent); border-radius: 50%; animation: spin .8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .sub { color: var(--muted); margin-top: 4px; }
  .wait { color: var(--accent); margin-top: 4px; font-size: 13px; }
  .prog { margin-top: 10px; }
  .prog .name { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .prog .bar { height: 6px; background: var(--bar); border-radius: 3px; overflow: hidden; margin: 4px 0 2px; }
  .prog .bar i { display: block; height: 100%; background: var(--ok); width: 0; transition: width .3s; }
  .prog .bar.indet i { width: 30%; animation: slide 1.2s ease-in-out infinite; }
  @keyframes slide { 0% { margin-left: -30%; } 100% { margin-left: 100%; } }
  .prog .meta { font-size: 12px; color: var(--muted); }
  .prompt { margin-top: 12px; padding: 12px; border-radius: 8px; border: 1px solid var(--accent); display: flex; gap: 12px; align-items: center; }
  .prompt p { margin: 0; flex: 1; }
  .blocked-list { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 8px; }
  .blocked-list li { border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; }
  .blocked-list a { color: var(--accent); word-break: break-all; font-weight: 600; }
  .blocked-list .why { color: var(--muted); font-size: 12px; margin-top: 2px; }
  .blocked-list .pill { margin-right: 6px; }
  .drop {
    margin-top: 8px; border: 1.5px dashed var(--line); border-radius: 7px; padding: 8px 10px;
    font-size: 12px; color: var(--muted); display: flex; gap: 10px; align-items: center; flex-wrap: wrap;
  }
  .drop .msg { flex: 1; min-width: 200px; }
  .drop .dest { display: block; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; word-break: break-all; color: var(--text); }
  .drop button { font-size: 12px; padding: 3px 10px; }
  .drop.over { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, transparent); color: var(--text); }
  .drop.busy { border-style: solid; }
  .drop.done { border-style: solid; border-color: var(--ok); }
  .drop.done .msg b { color: var(--ok); }
  .drop.fail .msg b { color: var(--err); }
  #blockedList.locked .drop { opacity: .6; }
  .course-groups { display: grid; gap: 14px; margin-top: 12px; }
  .course-group .course-head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; padding-bottom: 6px; border-bottom: 1px solid var(--line); }
  .course-group .course-head b { font-size: 14px; }
  .course-group .course-head .spacer { flex: 1; }
  .course-group .course-head button { font-size: 12px; padding: 3px 10px; }
  .course-group .blocked-list { margin-top: 8px; }
  pre.log {
    background: var(--log-bg); border-radius: 7px; padding: 10px; margin: 12px 0 0;
    height: 240px; overflow: auto; font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    white-space: pre-wrap; word-break: break-word;
  }
  pre.log .ERROR { color: var(--err); }
  pre.log .WARNING { color: var(--warn); }
  .result { margin-top: 12px; display: flex; gap: 12px; align-items: center; }
  .result.ok b { color: var(--ok); }
  .result.err b { color: var(--err); }
  .result.warn b { color: var(--warn); }
  .about { font-size: 13px; display: grid; grid-template-columns: max-content 1fr; gap: 4px 14px; }
  .about dt { color: var(--muted); }
  .about dd { margin: 0; word-break: break-all; }
  .about-sub { font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 16px 0 8px; font-weight: 600; }
  table.deps { width: 100%; border-collapse: collapse; font-size: 13px; }
  table.deps th { text-align: left; font-weight: 600; color: var(--muted); font-size: 12px; padding: 4px 8px 6px 0; border-bottom: 1px solid var(--line); }
  table.deps td { padding: 6px 8px 6px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  table.deps tr:last-child td { border-bottom: 0; }
  table.deps .path { font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; word-break: break-all; }
  table.deps .why { color: var(--muted); font-size: 12px; }
  .pill { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 999px; border: 1px solid currentColor; white-space: nowrap; }
  .pill.ok { color: var(--ok); }
  .pill.warn { color: var(--warn); }
  .pill.err { color: var(--err); }
  .pill.muted { color: var(--muted); }
  .linkish { background: none; border: 0; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<header>
  <h1>Canvas Scraper</h1>
  <div class="where" id="where"></div>
  <button id="aboutBtn" type="button">About</button>
</header>
<main>
  <div class="banner err" id="noChrome" hidden>
    Google Chrome wasn't found. Scraping and signing in both drive Chrome, so install it from
    google.com/chrome, then reopen Canvas Scraper.
  </div>

  <div class="banner" id="depsBanner" hidden>
    <span id="depsBannerText"></span>
    <button type="button" class="linkish" id="depsDetails">See About</button>
  </div>

  <section class="card" id="aboutCard" hidden>
    <h2>About</h2>
    <dl class="about" id="aboutList"></dl>
    <div class="about-sub">System packages</div>
    <table class="deps">
      <thead><tr><th>Program</th><th>Status</th><th>Location or how to install</th></tr></thead>
      <tbody id="depsBody"></tbody>
    </table>
    <div class="row" style="margin-top:12px">
      <button type="button" id="recheckDeps">Re-check</button>
      <span class="hint">Installed something just now? Re-check to pick it up.</span>
    </div>
  </section>

  <section class="card">
    <h2>1 · Your Canvas</h2>
    <label class="field">
      <span>Canvas URL: your school's address for all courses, or one course's address</span>
      <input type="text" id="url" placeholder="https://canvas.example.edu" autocomplete="off" spellcheck="false">
    </label>
    <div class="row">
      <label class="field grow" style="margin:0">
        <span>Cookies file</span>
        <input type="text" id="cookies" spellcheck="false">
      </label>
      <div style="align-self:flex-end">
        <button type="button" id="loginBtn" class="lockable">Log in…</button>
      </div>
    </div>
    <p class="hint" id="cookieHint"></p>
  </section>

  <section class="card" id="coursesCard">
    <h2>2 · Courses</h2>
    <div class="row">
      <button type="button" id="loadCourses" class="lockable">Load my courses</button>
      <span class="hint" id="coursesHint">Leave unloaded to download every course.</span>
    </div>
    <div class="courses" id="courseList" hidden></div>
  </section>

  <section class="card">
    <h2>3 · What to download</h2>
    <div class="checks" id="types">
      <label><input type="checkbox" data-k="a" checked> Assignments</label>
      <label><input type="checkbox" data-k="m" checked> Modules</label>
      <label><input type="checkbox" data-k="q" checked> Quizzes</label>
      <label><input type="checkbox" data-k="v" checked> Videos (Panopto)</label>
      <label><input type="checkbox" data-k="s" checked> Study.Net materials</label>
      <label><input type="checkbox" data-k="z" checked> Zoom cloud recordings</label>
    </div>
    <label class="field" style="margin-top:14px">
      <span>Save into folder</span>
      <input type="text" id="output" spellcheck="false">
    </label>
    <details>
      <summary>More options</summary>
      <div class="extras" id="extras">
        <label><input type="checkbox" data-k="t"><span>Transcribe downloaded videos</span></label>
        <label><input type="checkbox" data-k="report"><span>Write a CSV report of downloaded files</span></label>
        <label><input type="checkbox" data-k="wiki"><span>Organize as an LLM Wiki<small>raw/, wiki/ and index.md</small></span></label>
        <label><input type="checkbox" data-k="octarine"><span>Organize as an Octarine workspace</span></label>
        <label><input type="checkbox" data-k="dryRun"><span>Dry run<small>Check which articles and files are reachable, download nothing</small></span></label>
        <label><input type="checkbox" data-k="fresh"><span>Fresh run<small>Wipe each course folder and download everything again</small></span></label>
        <label><input type="checkbox" data-k="force"><span>Force<small>Download files again even when they're marked complete</small></span></label>
        <label><input type="checkbox" data-k="prune"><span>Prune<small>Delete local files whose source is gone from the course</small></span></label>
      </div>
    </details>
    <div class="row" style="margin-top:16px">
      <button type="button" class="primary lockable" id="startBtn">Start download</button>
      <button type="button" class="lockable" id="retranscribeBtn">Re-transcribe downloaded videos</button>
      <span class="hint" id="formErr"></span>
    </div>
  </section>

  <section class="card" id="runCard" hidden>
    <h2 id="runTitle">Progress</h2>
    <div class="status">
      <span class="spinner" id="spin"></span><span id="statusText"></span>
      <span class="pill warn" id="pausedPill" hidden>Paused</span>
      <span class="grow"></span>
      <span class="run-controls" id="runControls" hidden>
        <button type="button" id="pauseBtn" title="Finish the current page or file, then wait">Pause</button>
        <button type="button" id="resumeBtn" class="primary" hidden>Resume</button>
        <button type="button" id="cancelBtn" class="danger" title="Stop now. Files already downloaded are kept.">Cancel</button>
      </span>
    </div>
    <div class="sub" id="courseLine"><span id="coursePrefix"></span><a class="canvas-link" id="courseLink" title="Open this course on Canvas"></a><span id="coursePhase"></span></div>
    <div class="wait" id="waitLine"></div>
    <div class="prog" id="dlProg" hidden><div class="name"></div><div class="bar"><i></i></div><div class="meta"></div></div>
    <div class="prog" id="trProg" hidden><div class="name"></div><div class="bar"><i></i></div><div class="meta"></div></div>
    <div class="prompt" id="promptBox" hidden>
      <p id="promptText"></p>
      <button type="button" class="primary" id="continueBtn">I'm signed in — continue</button>
    </div>
    <div class="result" id="result" hidden>
      <b id="resultText"></b>
      <button type="button" id="openOut" hidden>Open folder</button>
    </div>
    <pre class="log" id="log"></pre>
  </section>

  <section class="card" id="blockedCard" hidden>
    <h2>Needs your browser (<span id="blockedCount">0</span>)</h2>
    <p class="hint">
      A paywall or bot check stopped these pages. Click one to open it in your default browser,
      where you're signed in, and save it as a PDF. Then drop the saved file on that link's box:
      it's filed into the same course and folder the scraper would have used, shown in the box.
    </p>
    <div class="row"><button type="button" id="openAllBlocked">Open all</button></div>
    <div class="course-groups" id="blockedList"></div>
  </section>
</main>

<script>
(function () {
  "use strict";
  var token = new URLSearchParams(location.search).get("t") || "";
  var $ = function (id) { return document.getElementById(id); };
  var URL_RE = /^https:\/\/[^/]+(\/courses\/[^/]+)?\/?$/;
  var courses = null;      // the loaded course list: [{ id, name, url }]
  var coursesUrl = "";     // the Canvas URL that list was loaded for
  // Course choices saved last time: known = every course that was listed,
  // chosen = the ticked ones. A course not seen before starts ticked.
  var savedChoice = null;
  var coursesRestored = false; // the list came from last launch, not from Canvas
  var running = null;
  var paused = false;
  var lastOutput = null;
  var MAX_LOG = 800;

  function api(path, body) {
    return fetch(path + "?t=" + encodeURIComponent(token), {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-token": token },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
        return j;
      });
    });
  }

  // ── Form state ─────────────────────────────────────────────────────────────
  function boxes(containerId) {
    return Array.prototype.slice.call($(containerId).querySelectorAll("input[type=checkbox]"));
  }
  function readForm() {
    var f = {
      url: $("url").value.trim().replace(/\/+$/, ""),
      cookies: $("cookies").value.trim() || "cookies.json",
      output: $("output").value.trim() || "courses"
    };
    boxes("types").concat(boxes("extras")).forEach(function (b) { f[b.dataset.k] = b.checked; });
    return f;
  }
  function savePrefs() {
    var f = readForm();
    if (courses) {
      f.coursesUrl = coursesUrl;
      f.courses = courses.map(function (c) { return { id: String(c.id), name: c.name }; });
      f.courseIds = tickedCourseIds();
    }
    api("/api/prefs", f).catch(function () {});
  }
  // Restores last launch's form. Options are matched by name, so one added
  // since keeps its default and one removed since is ignored. Anything that
  // can't be used is skipped rather than stopping the page from loading.
  function applyPrefs(p) {
    if (!p || typeof p !== "object") return;
    var str = function (v) { return typeof v === "string" ? v.trim() : ""; };
    if (str(p.url)) $("url").value = str(p.url);
    if (str(p.cookies)) $("cookies").value = str(p.cookies);
    if (str(p.output)) $("output").value = str(p.output);
    boxes("types").concat(boxes("extras")).forEach(function (b) {
      if (typeof p[b.dataset.k] === "boolean") b.checked = p[b.dataset.k];
    });
    try {
      var list = (Array.isArray(p.courses) ? p.courses : []).filter(function (c) {
        return c && (typeof c.id === "string" || typeof c.id === "number") && typeof c.name === "string";
      });
      if (list.length && str(p.coursesUrl)) {
        courses = list;
        coursesUrl = str(p.coursesUrl).replace(/\/+$/, "");
        coursesRestored = true;
        rememberChoice(list, Array.isArray(p.courseIds) ? p.courseIds : null);
        renderCourses();
      }
    } catch (e) {
      // A saved course list the page can't show: start without it.
      courses = null;
      coursesUrl = "";
      savedChoice = null;
      $("courseList").textContent = "";
    }
    refreshCoursesCard();
  }
  function rememberChoice(list, ids) {
    savedChoice = { known: {}, chosen: {} };
    list.forEach(function (c) { savedChoice.known[String(c.id)] = true; });
    // No saved ticks (an older save) means every course was ticked.
    (Array.isArray(ids) ? ids : list.map(function (c) { return c.id; })).forEach(function (id) {
      if (savedChoice.known[String(id)]) savedChoice.chosen[String(id)] = true;
    });
  }
  function isCourseUrl() { return /\/courses\/[^/]+$/.test(readForm().url); }
  // The loaded list only counts while the URL still matches the one it came from.
  function coursesShown() { return !!courses && !isCourseUrl() && readForm().url === coursesUrl; }
  function refreshCoursesCard() {
    var single = isCourseUrl();
    var shown = coursesShown();
    $("loadCourses").disabled = !!running || single;
    $("loadCourses").textContent = shown ? "Reload my courses" : "Load my courses";
    $("coursesHint").textContent = single
      ? "This URL points at one course, so only that course is downloaded."
      : shown && coursesRestored ? courses.length + " course(s) from last time. Reload them if your courses have changed."
      : shown ? courses.length + " course(s) found. Untick the ones to skip."
      : "Leave unloaded to download every course.";
    $("courseList").hidden = !shown;
  }
  function checkUrl() {
    var u = readForm().url;
    if (!URL_RE.test(u)) {
      $("formErr").textContent = "Enter a Canvas URL like https://canvas.example.edu first.";
      $("url").focus();
      return false;
    }
    $("formErr").textContent = "";
    return true;
  }

  function lock(on) {
    Array.prototype.forEach.call(document.querySelectorAll(".lockable"), function (b) { b.disabled = on; });
    $("blockedList").classList.toggle("locked", !!on);
    refreshCoursesCard();
  }

  // ── Courses ────────────────────────────────────────────────────────────────
  function renderCourses() {
    var list = $("courseList");
    list.textContent = "";
    var all = document.createElement("label");
    all.className = "all";
    var allBox = document.createElement("input");
    allBox.type = "checkbox";
    allBox.checked = true;
    all.appendChild(allBox);
    all.appendChild(document.createTextNode(" All courses"));
    list.appendChild(all);
    var items = courses.map(function (c) {
      var l = document.createElement("label");
      var b = document.createElement("input");
      b.type = "checkbox";
      var id = String(c.id);
      b.checked = !savedChoice || !savedChoice.known[id] || !!savedChoice.chosen[id];
      b.value = id;
      l.appendChild(b);
      l.appendChild(document.createTextNode(" " + c.name + "  (" + c.id + ")"));
      var row = document.createElement("div");
      row.className = "course-row";
      row.appendChild(l);
      if (c.url) row.appendChild(canvasLink(c.url, "Open in Canvas ↗"));
      list.appendChild(row);
      b.addEventListener("change", function () {
        allBox.checked = items.every(function (x) { return x.checked; });
        onCourseTick();
      });
      return b;
    });
    allBox.checked = items.every(function (x) { return x.checked; });
    allBox.addEventListener("change", function () {
      items.forEach(function (x) { x.checked = allBox.checked; });
      onCourseTick();
    });
    refreshCoursesCard();
  }
  function onCourseTick() {
    rememberChoice(courses, tickedCourseIds());
    savePrefs();
  }
  function tickedCourseIds() {
    return Array.prototype.slice.call($("courseList").querySelectorAll(".course-row input"))
      .filter(function (b) { return b.checked; })
      .map(function (b) { return b.value; });
  }
  function selectedCourseIds() {
    if (!coursesShown()) return null;
    var ids = tickedCourseIds();
    return ids.length === courses.length ? null : ids;
  }

  $("loadCourses").addEventListener("click", function () {
    if (!checkUrl()) return;
    var f = readForm();
    $("loadCourses").disabled = true;
    $("coursesHint").textContent = "Fetching your courses…";
    // Keep what was ticked: a reload (new term, new course) only adds courses.
    if (coursesShown()) rememberChoice(courses, tickedCourseIds());
    else if (coursesUrl !== f.url) savedChoice = null;
    api("/api/courses", { url: f.url, cookies: f.cookies }).then(function (r) {
      courses = r.courses;
      coursesUrl = f.url;
      coursesRestored = false;
      renderCourses();
      savePrefs();
    }).catch(function (e) {
      refreshCoursesCard();
      $("coursesHint").textContent = e.message;
    });
  });

  // ── Actions ────────────────────────────────────────────────────────────────
  // ── Blocked links ──────────────────────────────────────────────────────────
  var blockedSeen = {};
  function resetBlocked() {
    blockedSeen = {};
    dropZones = {};
    courseGroups = {};
    $("blockedList").textContent = "";
    $("blockedCount").textContent = "0";
    $("blockedCard").hidden = true;
  }
  // Opens a link in the user's default browser (via the server), falling back
  // to a new window if the server won't open it.
  function openLink(url) {
    return api("/api/open-url", { url: url }).then(function (r) {
      if (!r.ok) window.open(url, "_blank", "noopener");
    }).catch(function () { window.open(url, "_blank", "noopener"); });
  }
  var openBlocked = openLink;
  function canvasLink(url, text) {
    var a = document.createElement("a");
    a.className = "canvas-link";
    a.href = url;
    a.textContent = text;
    a.title = "Open this course on Canvas";
    a.addEventListener("click", function (e) { e.preventDefault(); openLink(url); });
    return a;
  }
  // The progress card's course name, linked to the course on Canvas.
  var courseLinkUrl = "";
  function setCourseLine(name, url) {
    var a = $("courseLink");
    a.textContent = name;
    courseLinkUrl = /^https:\/\//.test(url || "") ? url : "";
    if (courseLinkUrl) a.setAttribute("href", courseLinkUrl);
    else a.removeAttribute("href");
  }
  $("courseLink").addEventListener("click", function (e) {
    e.preventDefault();
    if (courseLinkUrl) openLink(courseLinkUrl);
  });
  // One drop zone per blocked link. The page only names the link (its id);
  // the server files the file by its own record of that link's course and
  // folder, so a file can't be filed under a different link from here.
  var dropZones = {};
  function blockedKey(item) { return item.id || item.url; }
  function addBlocked(item) {
    if (!item || !item.url || blockedSeen[blockedKey(item)]) return;
    blockedSeen[blockedKey(item)] = item;
    var li = document.createElement("li");
    var pill = document.createElement("span");
    pill.className = "pill " + (item.kind === "paywall" ? "warn" : "err");
    pill.textContent = item.kind === "paywall" ? "Paywall" : "Bot check";
    var a = document.createElement("a");
    a.href = item.url;
    a.textContent = item.url;
    a.title = "Open in your default browser";
    a.addEventListener("click", function (e) { e.preventDefault(); openBlocked(item.url); });
    var why = document.createElement("div");
    why.className = "why";
    why.textContent = item.reason;
    li.appendChild(pill);
    li.appendChild(a);
    li.appendChild(why);
    if (item.id) li.appendChild(dropZone(item));
    var group = courseGroup(item);
    group.list.appendChild(li);
    group.urls.push(item.url);
    group.count.textContent = String(group.urls.length);
    $("blockedCount").textContent = String(Object.keys(blockedSeen).length);
    $("blockedCard").hidden = false;
    (item.imported || []).forEach(function (imp) { markImported(item.id, imp); });
  }
  // The list is grouped by course, in the order courses first had a blocked
  // link, so each course's readings are together.
  var courseGroups = {};
  function courseGroup(item) {
    var name = item.courseName || "Other links";
    var key = (item.courseUrl || "") + "\n" + name;
    if (courseGroups[key]) return courseGroups[key];
    var section = document.createElement("section");
    section.className = "course-group";
    var head = document.createElement("div");
    head.className = "course-head";
    var title = document.createElement("b");
    title.textContent = name;
    var count = document.createElement("span");
    count.className = "pill muted";
    count.title = "Links in this course that need your browser";
    head.appendChild(title);
    head.appendChild(count);
    if (/^https:\/\//.test(item.courseUrl || "")) head.appendChild(canvasLink(item.courseUrl, "Open in Canvas ↗"));
    var spacer = document.createElement("span");
    spacer.className = "spacer";
    head.appendChild(spacer);
    var g = { list: document.createElement("ul"), urls: [], count: count };
    var openThese = document.createElement("button");
    openThese.type = "button";
    openThese.textContent = "Open these";
    openThese.title = "Open this course's links in your default browser";
    openThese.addEventListener("click", function () {
      var seen = {};
      g.urls.forEach(function (u) { if (!seen[u]) { seen[u] = true; openBlocked(u); } });
    });
    head.appendChild(openThese);
    g.list.className = "blocked-list";
    section.appendChild(head);
    section.appendChild(g.list);
    $("blockedList").appendChild(section);
    courseGroups[key] = g;
    return g;
  }
  function dropZone(item) {
    var zone = document.createElement("div");
    zone.className = "drop";
    zone.setAttribute("data-id", item.id);
    var msg = document.createElement("div");
    msg.className = "msg";
    var status = document.createElement("b");
    status.textContent = "Drop the saved file here";
    var dest = document.createElement("span");
    dest.className = "dest";
    dest.textContent = "Files into: " + (item.folder || "(course IMPORTED folder)");
    dest.title = "The folder the scraper would have saved this link into";
    msg.appendChild(status);
    msg.appendChild(dest);
    var input = document.createElement("input");
    input.type = "file";
    input.hidden = true;
    input.multiple = true;
    var pick = document.createElement("button");
    pick.type = "button";
    pick.textContent = "Choose file…";
    pick.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () {
      uploadFiles(item, input.files);
      input.value = "";
    });
    zone.appendChild(msg);
    zone.appendChild(pick);
    zone.appendChild(input);
    var depth = 0;
    zone.addEventListener("dragenter", function (e) {
      e.preventDefault();
      depth++;
      zone.classList.add("over");
    });
    zone.addEventListener("dragover", function (e) {
      e.preventDefault();
      e.dataTransfer.dropEffect = running ? "none" : "copy";
    });
    zone.addEventListener("dragleave", function () {
      depth = Math.max(0, depth - 1);
      if (!depth) zone.classList.remove("over");
    });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      zone.classList.remove("over");
      uploadFiles(item, e.dataTransfer && e.dataTransfer.files);
    });
    dropZones[item.id] = { zone: zone, status: status, dest: dest, folder: dest.textContent, done: [] };
    return zone;
  }
  function setZone(id, state, text) {
    var z = dropZones[id];
    if (!z) return;
    z.zone.classList.remove("busy", "done", "fail");
    if (state) z.zone.classList.add(state);
    z.status.textContent = text;
  }
  // Uploads one file at a time so each lands (and is reported) in order.
  function uploadFiles(item, files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    if (running) {
      setZone(item.id, "fail", "Wait for the current run to finish, then drop the file again.");
      return;
    }
    var next = function () {
      var f = list.shift();
      if (!f) return;
      setZone(item.id, "busy", "Importing " + f.name + "…");
      fetch("/api/import-file?t=" + encodeURIComponent(token) + "&id=" + encodeURIComponent(item.id), {
        method: "POST",
        headers: { "content-type": "application/octet-stream", "x-token": token, "x-filename": encodeURIComponent(f.name) },
        body: f
      }).then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) throw new Error(j.error || ("HTTP " + r.status));
          return j;
        });
      }).then(function (j) {
        markImported(item.id, j);
        next();
      }).catch(function (e) {
        setZone(item.id, "fail", "Couldn't import " + f.name + ": " + e.message);
      });
    };
    next();
  }
  function markImported(id, imp) {
    var z = dropZones[id];
    if (!z || !imp || !imp.dest) return;
    var shown = imp.shown || imp.dest;
    if (z.done.indexOf(shown) < 0) z.done.push(shown);
    setZone(id, "done", "Imported " + z.done.length + " file" + (z.done.length === 1 ? "" : "s") + " · drop another to add it too");
    z.dest.textContent = z.done.join("\n");
    z.dest.style.whiteSpace = "pre-wrap";
  }
  $("openAllBlocked").addEventListener("click", function () {
    var urls = {};
    Object.keys(blockedSeen).forEach(function (k) { urls[blockedSeen[k].url] = true; });
    Object.keys(urls).forEach(function (url) { openBlocked(url); });
  });
  // A file dropped anywhere but a drop zone would make the window navigate to
  // it (leaving the app); ignore it instead.
  window.addEventListener("dragover", function (e) { e.preventDefault(); });
  window.addEventListener("drop", function (e) { e.preventDefault(); });

  function beginRun(title) {
    $("runCard").hidden = false;
    $("runTitle").textContent = title;
    $("result").hidden = true;
    $("log").textContent = "";
    setCourseLine("", "");
    $("coursePrefix").textContent = "";
    $("coursePhase").textContent = "";
    $("waitLine").textContent = "";
    $("dlProg").hidden = true;
    $("trProg").hidden = true;
    $("spin").hidden = false;
    $("statusText").textContent = "Starting…";
    setPaused(false);
    showRunControls(false);
    $("runCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  // ── Pause / resume / cancel ────────────────────────────────────────────────
  function showRunControls(on) {
    $("runControls").hidden = !on;
    $("pauseBtn").disabled = false;
    $("resumeBtn").disabled = false;
    $("cancelBtn").disabled = false;
  }
  // A pause lets the file or video in flight finish, so right after Pause the
  // bar may still be moving: show "Pausing" while it is, and "Paused" once no
  // download has reported progress for a few seconds. Then the bar is dimmed
  // and its speed and time left are dropped, so it doesn't look live.
  var lastProgAt = 0;
  var pauseTimer = null;
  var IDLE_MS = 3000;
  function setPaused(on) {
    var was = paused;
    paused = !!on;
    $("pauseBtn").hidden = paused;
    $("resumeBtn").hidden = !paused;
    if (paused && !pauseTimer) pauseTimer = setInterval(updatePauseUi, 1000);
    if (!paused && pauseTimer) { clearInterval(pauseTimer); pauseTimer = null; }
    if (was && !paused) {
      // Resumed: a dimmed bar belonged to a file that already finished.
      ["dlProg", "trProg"].forEach(function (id) {
        if ($(id).classList.contains("frozen")) $(id).hidden = true;
        $(id).classList.remove("frozen");
      });
    }
    updatePauseUi();
  }
  function downloadActive() {
    var shown = !$("dlProg").hidden || !$("trProg").hidden;
    return shown && Date.now() - lastProgAt < IDLE_MS;
  }
  function updatePauseUi() {
    var pill = $("pausedPill");
    if (!paused) {
      pill.hidden = true;
      $("spin").hidden = !running;
      return;
    }
    var finishing = downloadActive();
    pill.hidden = false;
    pill.textContent = finishing ? "Pausing…" : "Paused";
    pill.title = finishing ? "Finishing the current file first, so it's saved whole" : "";
    $("spin").hidden = !finishing;
    ["dlProg", "trProg"].forEach(function (id) {
      var el = $(id);
      if (el.hidden || finishing) { el.classList.remove("frozen"); return; }
      if (!el.classList.contains("frozen")) {
        el.classList.add("frozen");
        el.querySelector(".meta").textContent = "Paused";
      }
    });
  }
  function control(path, btn) {
    btn.disabled = true;
    api(path, {}).catch(function (e) {
      btn.disabled = false;
      appendLog("WARNING", [e.message]);
    });
  }
  // Cancel was accepted; the run is stopping (closing Chrome, stopping yt-dlp).
  function showCancelling() {
    setPaused(false);
    $("pauseBtn").disabled = true;
    $("resumeBtn").hidden = true;
    $("pauseBtn").hidden = false;
    $("cancelBtn").disabled = true;
    $("cancelBtn").textContent = "Cancelling…";
    $("statusText").textContent = "Cancelling…";
  }
  $("pauseBtn").addEventListener("click", function () { control("/api/pause", $("pauseBtn")); });
  $("resumeBtn").addEventListener("click", function () { control("/api/resume", $("resumeBtn")); });
  $("cancelBtn").addEventListener("click", function () {
    if (!confirm("Cancel this run? Files already downloaded are kept, and the next run picks up where this one stopped.")) return;
    $("cancelBtn").textContent = "Cancelling…";
    $("pauseBtn").disabled = true;
    $("resumeBtn").disabled = true;
    control("/api/cancel", $("cancelBtn"));
  });
  var RUN_NOUN = { scrape: "Download", retranscribe: "Re-transcription", login: "Sign-in" };
  var RUN_TITLE = { scrape: "Downloading", retranscribe: "Re-transcribing", login: "Signing in" };
  var runNoun = "Run";
  function start(path, body, title) {
    runNoun = title === "Dry run" ? "Dry run" : RUN_NOUN[path.replace("/api/", "")] || "Run";
    running = path;
    beginRun(title);
    lock(true);
    savePrefs();
    api(path, body).catch(function (e) {
      finish({ state: "error", error: e.message });
    });
  }

  $("loginBtn").addEventListener("click", function () {
    if (!checkUrl()) return;
    var f = readForm();
    start("/api/login", { url: f.url, cookies: f.cookies }, "Signing in");
    $("statusText").textContent = "Opening a Chrome window — sign in there";
  });
  $("startBtn").addEventListener("click", function () {
    if (!checkUrl()) return;
    var f = readForm();
    if (!["a", "m", "q", "v", "s", "z"].some(function (k) { return f[k]; })) {
      $("formErr").textContent = "Tick at least one thing to download.";
      return;
    }
    var ids = selectedCourseIds();
    if (ids && !ids.length) {
      $("formErr").textContent = "Tick at least one course, or tick All courses.";
      return;
    }
    f.courseIds = ids;
    lastOutput = f.output;
    start("/api/scrape", f, f.dryRun ? "Dry run" : "Downloading");
  });
  $("retranscribeBtn").addEventListener("click", function () {
    var f = readForm();
    lastOutput = f.output;
    start("/api/retranscribe", { output: f.output }, "Re-transcribing");
  });
  $("continueBtn").addEventListener("click", function () {
    $("continueBtn").disabled = true;
    api("/api/continue", {}).catch(function () {});
  });
  $("openOut").addEventListener("click", function () {
    api("/api/open", { path: lastOutput || readForm().output }).catch(function () {});
  });
  function showAbout() {
    $("aboutCard").hidden = false;
    loadInfo();
    $("aboutCard").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  $("aboutBtn").addEventListener("click", function () {
    if ($("aboutCard").hidden) showAbout();
    else $("aboutCard").hidden = true;
  });
  $("depsDetails").addEventListener("click", showAbout);
  $("recheckDeps").addEventListener("click", function () {
    $("recheckDeps").disabled = true;
    loadInfo().then(function () { $("recheckDeps").disabled = false; }, function () { $("recheckDeps").disabled = false; });
  });
  $("url").addEventListener("input", refreshCoursesCard);
  ["url", "cookies", "output"].forEach(function (id) { $(id).addEventListener("change", savePrefs); });
  boxes("types").concat(boxes("extras")).forEach(function (b) { b.addEventListener("change", savePrefs); });

  function finish(evt) {
    running = null;
    lock(false);
    setPaused(false);
    $("runControls").hidden = true;
    $("cancelBtn").textContent = "Cancel";
    $("spin").hidden = true;
    $("promptBox").hidden = true;
    $("dlProg").hidden = true;
    $("trProg").hidden = true;
    $("waitLine").textContent = "";
    var r = $("result");
    r.hidden = false;
    var where = status.total > 1 && status.index ? " at course " + status.index + " of " + status.total : "";
    $("runTitle").textContent = runNoun + " " + (evt.state === "cancelled" ? "cancelled" : evt.state === "error" ? "stopped" : "finished");
    // The course line: where a stopped run got to, or nothing once it's all done.
    if (evt.state === "done") {
      setCourseLine("", "");
      $("coursePhase").textContent = "";
    } else if ($("courseLink").textContent) {
      $("coursePrefix").textContent = "Stopped during: ";
    }
    status = { label: "", index: 0, total: 0 };
    if (evt.state === "cancelled") {
      r.className = "result warn";
      $("statusText").textContent = "Cancelled" + where;
      $("resultText").textContent = "Cancelled. Files downloaded so far are kept; start again to pick up where it stopped.";
      $("openOut").hidden = evt.kind === "login";
    } else if (evt.state === "error") {
      r.className = "result err";
      $("statusText").textContent = "Stopped" + where;
      $("resultText").textContent = evt.error;
      $("openOut").hidden = true;
    } else {
      var res = evt.result || {};
      var partial = res.failedCourses && res.failedCourses.length;
      r.className = partial ? "result err" : "result ok";
      $("statusText").textContent = "Finished";
      if (evt.kind === "login") {
        $("resultText").textContent = "Signed in — your cookies are saved.";
        $("openOut").hidden = true;
        loadInfo();
      } else {
        $("resultText").textContent = res.text || "Done.";
        if (res.outputDir) lastOutput = res.outputDir;
        $("openOut").hidden = false;
      }
    }
  }

  // ── Progress ───────────────────────────────────────────────────────────────
  function fmtBytes(n) {
    if (n == null) return "";
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0, v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return (i === 0 ? v : v.toFixed(1)) + " " + u[i];
  }
  function fmtTime(s) {
    if (s == null) return "";
    var t = Math.max(0, Math.round(s));
    return Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
  }
  function showProg(el, p) {
    if (!p) { el.hidden = true; return; }
    el.hidden = false;
    var tr = p.scope === "transcribe";
    var seq = p.count && p.count > 1 ? " [" + (p.index || "?") + "/" + p.count + "]" : "";
    el.querySelector(".name").textContent = (tr ? "Transcribing" : p.scope === "video" ? "Video" : "File") + seq + ": " + (p.name || "");
    var bar = el.querySelector(".bar");
    if (p.percent == null) {
      bar.className = "bar indet";
      bar.firstChild.style.width = "";
    } else {
      bar.className = "bar";
      bar.firstChild.style.width = Math.max(0, Math.min(100, p.percent)) + "%";
    }
    var meta = [];
    if (p.percent != null) meta.push(Math.floor(p.percent) + "%");
    if (tr) {
      if (p.elapsed != null) meta.push(fmtTime(p.elapsed) + " elapsed");
    } else {
      if (p.total) meta.push(fmtBytes(p.received) + " of " + fmtBytes(p.total));
      else if (p.received != null) meta.push(fmtBytes(p.received));
      if (p.speed) meta.push(fmtBytes(p.speed) + "/s");
      if (p.eta != null) meta.push(fmtTime(p.eta) + " left");
    }
    el.querySelector(".meta").textContent = meta.join(" · ");
  }
  var status = { label: "", index: 0, total: 0 };
  function onProgress(evt) {
    if (evt.type === "start") {
      status.total = evt.total;
      status.label = evt.mode === "single" ? "Downloading course" : "Downloading courses";
    } else if (evt.type === "course") {
      status.index = evt.index; status.total = evt.total;
      setCourseLine(evt.name || evt.url || "", evt.url);
      $("coursePhase").textContent = "";
      showProg($("dlProg"), null); showProg($("trProg"), null);
    } else if (evt.type === "phase") {
      $("coursePhase").textContent = evt.label ? " — " + evt.label : "";
      showProg($("dlProg"), null); showProg($("trProg"), null);
    } else if (evt.type === "download") {
      if (evt.phase !== "done") lastProgAt = Date.now();
      if (evt.scope === "transcribe") showProg($("trProg"), evt.phase === "done" ? null : evt);
      else if (evt.phase === "done" && evt.scope === "file") showProg($("dlProg"), null);
      else showProg($("dlProg"), evt);
    }
    if (status.label) {
      $("statusText").textContent = status.label + (status.total ? " (" + status.index + " of " + status.total + ")" : "");
    }
    if (paused) updatePauseUi();
  }

  function appendLog(level, lines) {
    var log = $("log");
    var follow = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
    lines.forEach(function (line) {
      var s = document.createElement("span");
      if (level === "ERROR" || level === "WARNING") s.className = level;
      s.textContent = line + "\n";
      log.appendChild(s);
    });
    while (log.childNodes.length > MAX_LOG) log.removeChild(log.firstChild);
    if (follow) log.scrollTop = log.scrollHeight;
  }

  // ── Events from the server ────────────────────────────────────────────────
  function connect() {
    var es = new EventSource("/api/events?t=" + encodeURIComponent(token));
    es.onmessage = function (m) {
      var evt = JSON.parse(m.data);
      if (evt.type === "log") appendLog(evt.level, evt.lines);
      else if (evt.type === "blocked") addBlocked(evt.item);
      else if (evt.type === "blocked-reset") resetBlocked();
      else if (evt.type === "blocked-imported") markImported(evt.id, evt.imported);
      else if (evt.type === "progress") onProgress(evt.evt);
      else if (evt.type === "wait") $("waitLine").textContent = evt.text || "";
      else if (evt.type === "prompt") {
        $("promptBox").hidden = !evt.message;
        $("promptText").textContent = evt.message || "";
        $("continueBtn").disabled = false;
        if (evt.message) $("statusText").textContent = "Waiting for you to sign in";
      } else if (evt.type === "job") {
        if (evt.state === "running" || evt.state === "paused") {
          showRunControls(!!evt.pausable);
          setPaused(evt.state === "paused");
          if (evt.state === "paused") $("cancelBtn").textContent = "Cancel";
        } else if (evt.state === "cancelling") showCancelling();
        else finish(evt);
      }
      else if (evt.type === "hello" && evt.blocked && evt.blocked.length && !Object.keys(blockedSeen).length) {
        evt.blocked.forEach(addBlocked);
      }
      if (evt.type === "hello" && evt.busy && !running) {
        // Page reloaded mid-run: show the run panel and keep the form locked.
        running = evt.busy;
        runNoun = RUN_NOUN[evt.busy] || "Run";
        beginRun(RUN_TITLE[evt.busy] || "In progress");
        lock(true);
        showRunControls(!!evt.pausable);
        setPaused(!!evt.paused);
        if (evt.cancelling) showCancelling();
      }
    };
  }

  function loadInfo() {
    return api("/api/info").then(function (info) {
      $("where").textContent = "Working folder: " + info.workDir;
      $("noChrome").hidden = !!info.chrome;
      if (!$("cookies").value) $("cookies").value = info.defaults.cookies;
      if (!$("output").value) $("output").value = info.defaults.output;
      $("cookieHint").textContent = info.cookiesFound
        ? "Found a saved cookies file. Log in again if downloads say you're signed out."
        : "No cookies yet: click Log in…, sign in to Canvas in the window that opens, then come back.";
      var dl = $("aboutList");
      dl.textContent = "";
      [["Version", info.version], ["Node", info.node], ["Platform", info.platform], ["OS", info.os],
       ["Working folder", info.workDir], ["Chrome", info.chrome || "not found"]].forEach(function (kv) {
        var dt = document.createElement("dt"); dt.textContent = kv[0];
        var dd = document.createElement("dd"); dd.textContent = kv[1];
        dl.appendChild(dt); dl.appendChild(dd);
      });
      renderDeps(info.deps || []);
      var missing = (info.deps || []).filter(function (d) { return !d.found && d.level !== "optional" && d.id !== "chrome"; });
      $("depsBanner").hidden = !missing.length;
      $("depsBannerText").textContent = "Not installed: " + missing.map(function (d) {
        return d.name + " (needed for " + d.neededFor + ")";
      }).join("; ") + ". ";
      return info;
    });
  }

  function renderDeps(list) {
    var body = $("depsBody");
    body.textContent = "";
    list.forEach(function (d) {
      var tr = document.createElement("tr");
      var name = document.createElement("td");
      name.textContent = d.name;
      var why = document.createElement("div");
      why.className = "why";
      why.textContent = "For " + d.neededFor;
      name.appendChild(why);

      var st = document.createElement("td");
      var pill = document.createElement("span");
      if (d.found) {
        pill.className = "pill ok";
        pill.textContent = d.version ? "Installed · " + d.version : "Installed";
      } else {
        pill.className = "pill " + (d.level === "required" ? "err" : d.level === "recommended" ? "warn" : "muted");
        pill.textContent = "Missing · " + d.level;
      }
      st.appendChild(pill);

      var loc = document.createElement("td");
      if (d.found) {
        var p = document.createElement("div");
        p.className = "path";
        p.textContent = d.path;
        loc.appendChild(p);
        if (d.detail) {
          var det = document.createElement("div");
          det.className = "why";
          det.textContent = d.detail;
          loc.appendChild(det);
        }
      } else {
        if (d.detail) {
          var det2 = document.createElement("div");
          det2.className = "why";
          det2.textContent = d.detail;
          loc.appendChild(det2);
        }
        var inst = document.createElement("div");
        inst.className = "path";
        inst.textContent = d.install;
        loc.appendChild(inst);
      }
      tr.appendChild(name);
      tr.appendChild(st);
      tr.appendChild(loc);
      body.appendChild(tr);
    });
  }

  loadInfo().then(function (info) {
    try {
      applyPrefs(info.prefs);
    } catch (e) {
      appendLog("WARNING", ["Couldn't restore your last settings: " + e.message]);
    }
    var hashUrl = new URLSearchParams(location.hash.slice(1)).get("url");
    if (hashUrl) $("url").value = hashUrl;
    refreshCoursesCard();
    connect();
  }).catch(function (e) {
    document.body.textContent = "Couldn't reach Canvas Scraper: " + e.message;
  });
})();
</script>
</body>
</html>`;

export default { PAGE_HTML };
