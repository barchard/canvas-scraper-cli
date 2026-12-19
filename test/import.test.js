import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";

import helpers from "../scrapers/helpers.js";
import wiki from "../scrapers/wiki.js";
import octarine from "../scrapers/octarine.js";
import {
  parseCsv,
  hbspToken,
  urlKeys,
  readWorklist,
  readManifest,
  resolve,
  applyImports,
  runImport,
  gapLabel,
  detectLayout,
  importToGap,
  readImportLog,
  remapUnderSubdir,
} from "../core/import.js";

// Keep test output quiet.
helpers.setPrinter(() => {});

const HBSP_URL =
  "<canvas url>/courses/12345/external_tools/retrieve?url=https%3A%2F%2Fservices.hbsp.harvard.edu%2Flti%2Flinks%2FH03PQF-PDF-ENG%2Frich-text";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "importer-test-"));
}

test("parseCsv handles quoted fields, commas, and CRLF", () => {
  const csv = 'url,reason,dest_dir\r\n"a,b","x ""y""",courses/C/ASSIGNMENTS/S/I\r\n';
  const rows = parseCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, "a,b");
  assert.equal(rows[0].reason, 'x "y"');
  assert.equal(rows[0].dest_dir, "courses/C/ASSIGNMENTS/S/I");
});

test("hbspToken extracts the resource id from a retrieve URL", () => {
  assert.equal(hbspToken(HBSP_URL), "H03PQF-PDF-ENG");
  assert.equal(
    hbspToken("https://services.hbsp.harvard.edu/lti/links/R1105C-PDF-ENG/rich-text"),
    "R1105C-PDF-ENG"
  );
  assert.equal(hbspToken("https://example.com/plain"), "");
});

test("urlKeys of a retrieve URL and its bare HBSP target intersect", () => {
  const a = new Set(urlKeys(HBSP_URL));
  const b = urlKeys(
    "https://services.hbsp.harvard.edu/lti/links/H03PQF-PDF-ENG/rich-text"
  );
  assert.ok(b.some((k) => a.has(k)), "shared hbsp token should match");
});

test("readWorklist reads report-skipped.csv with dest_dir and dedupes by URL", () => {
  const dir = tmpDir();
  const dest = "courses/C/ASSIGNMENTS/Past/Item/ASSIGNMENT";
  fs.writeFileSync(
    path.join(dir, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n` +
      `${HBSP_URL},HBSP content not accessible,${dest},BUS 101,<canvas url>/courses/12345\r\n` +
      `${HBSP_URL},HBSP content not accessible,,BUS 101,<canvas url>/courses/12345\r\n`
  );
  const wl = readWorklist(dir);
  assert.equal(wl.length, 1, "same URL collapses to one gap");
  assert.equal(wl[0].destDir, dest);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("readWorklist backfills dest_dir from download-diagnostics.jsonl", () => {
  const dir = tmpDir();
  const dest = "/abs/courses/C/MODULES/Wk1/Item";
  // CSV row lacks a dest_dir; the diagnostics line supplies one.
  fs.writeFileSync(
    path.join(dir, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n${HBSP_URL},reason,,BUS 101,url\r\n`
  );
  fs.writeFileSync(
    path.join(dir, "download-diagnostics.jsonl"),
    JSON.stringify({ url: HBSP_URL, destDir: dest, outcome: "no-pdf-form" }) + "\n"
  );
  const wl = readWorklist(dir);
  assert.equal(wl.length, 1);
  assert.equal(wl[0].destDir, dest);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("readManifest parses CSV and JSON", () => {
  const dir = tmpDir();
  const csvPath = path.join(dir, "m.csv");
  fs.writeFileSync(csvPath, `file,url\nA.pdf,${HBSP_URL}\n`);
  assert.deepEqual(readManifest(csvPath), [{ file: "A.pdf", url: HBSP_URL }]);

  const jsonPath = path.join(dir, "m.json");
  fs.writeFileSync(jsonPath, JSON.stringify([{ file: "B.pdf", url: HBSP_URL }]));
  assert.deepEqual(readManifest(jsonPath), [{ file: "B.pdf", url: HBSP_URL }]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("gapLabel returns the item folder name", () => {
  assert.equal(
    gapLabel({ destDir: "courses/C/ASSIGNMENTS/Past Assignments/Session 5/ASSIGNMENT" }),
    "Session 5"
  );
  assert.equal(gapLabel({ courseName: "BUS 101", url: "x" }), "BUS 101");
});

test("resolve classifies ready / missing-file / unmatched-url", () => {
  const dir = tmpDir();
  const dropDir = path.join(dir, "import");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "present.pdf"), "%PDF-1.4 present");

  const worklist = [
    { url: HBSP_URL, reason: "r", destDir: path.join(dir, "dest"), courseName: "C", courseUrl: "u" },
  ];
  const manifest = [
    { file: "present.pdf", url: HBSP_URL },
    { file: "missing.pdf", url: HBSP_URL },
    { file: "present.pdf", url: "https://unknown.example/x" },
  ];
  const resolved = resolve(worklist, manifest, dropDir, []);
  assert.equal(resolved[0].status, "ready");
  assert.equal(resolved[1].status, "missing-file");
  assert.equal(resolved[2].status, "unmatched-url");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("applyImports copies the file, writes provenance, and is idempotent", () => {
  const dir = tmpDir();
  const output = dir;
  const dropDir = path.join(output, "import");
  const destDir = path.join(output, "courses", "C", "ASSIGNMENTS", "Past", "Item");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "case.pdf"), "%PDF-1.4 body");

  const worklist = [
    { url: HBSP_URL, reason: "not accessible", destDir, courseName: "C", courseUrl: "u" },
  ];
  const manifest = [{ file: "case.pdf", url: HBSP_URL }];

  const first = applyImports(resolve(worklist, manifest, dropDir, []), { output });
  assert.equal(first.imported, 1);
  const placed = path.join(destDir, "case.pdf");
  assert.ok(fs.existsSync(placed), "file copied into dest_dir");
  assert.ok(fs.existsSync(`${placed}.imported.json`), "sidecar written");
  const logPath = path.join(output, "import", "imported.log.jsonl");
  assert.ok(fs.existsSync(logPath), "import log written");
  assert.equal(fs.readFileSync(logPath, "utf8").trim().split("\n").length, 1);

  // Re-run: already-imported, nothing copied again.
  const log = fs
    .readFileSync(logPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const second = applyImports(resolve(worklist, manifest, dropDir, log), { output });
  assert.equal(second.imported, 0);
  assert.equal(second.skipped, 1, "second run recognizes already-imported");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("applyImports folds into an existing report.csv without duplicating", () => {
  const dir = tmpDir();
  const output = dir;
  const dropDir = path.join(output, "import");
  const destDir = path.join(output, "courses", "C", "MODULES", "Wk1");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "reading.pdf"), "%PDF-1.4 reading bytes");
  fs.writeFileSync(
    path.join(output, "report.csv"),
    "file,type,size_bytes,size,course_name,course_url,original_url\r\n"
  );

  const worklist = [{ url: HBSP_URL, reason: "r", destDir, courseName: "C", courseUrl: "u" }];
  const manifest = [{ file: "reading.pdf", url: HBSP_URL }];
  applyImports(resolve(worklist, manifest, dropDir, []), { output });

  const rows = parseCsv(fs.readFileSync(path.join(output, "report.csv"), "utf8"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].file, "reading.pdf");
  assert.equal(rows[0].original_url, HBSP_URL);
  assert.equal(rows[0].type, "pdf");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("dry-run plans but writes nothing", () => {
  const dir = tmpDir();
  const output = dir;
  const dropDir = path.join(output, "import");
  const destDir = path.join(output, "courses", "C", "ASSIGNMENTS", "S", "I");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "x.pdf"), "bytes");
  const worklist = [{ url: HBSP_URL, reason: "r", destDir, courseName: "C", courseUrl: "u" }];
  const manifest = [{ file: "x.pdf", url: HBSP_URL }];
  const summary = applyImports(resolve(worklist, manifest, dropDir, []), {
    output,
    dryRun: true,
  });
  assert.equal(summary.imported, 1);
  assert.equal(summary.planned.length, 1);
  assert.ok(!fs.existsSync(path.join(destDir, "x.pdf")), "nothing copied on dry-run");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("detectLayout recognizes wiki, octarine, and plain outputs", () => {
  const dir = tmpDir();
  assert.equal(detectLayout(dir).kind, "plain");
  fs.mkdirSync(path.join(dir, "raw"), { recursive: true });
  fs.writeFileSync(path.join(dir, "CLAUDE.md"), "schema");
  assert.deepEqual(detectLayout(dir), { kind: "wiki", subdir: "raw" });
  const dir2 = tmpDir();
  fs.mkdirSync(path.join(dir2, ".attachments"), { recursive: true });
  assert.deepEqual(detectLayout(dir2), { kind: "octarine", subdir: ".attachments" });
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
});

test("import into a wiki workspace remaps under raw/ and regenerates index.md", async () => {
  const output = tmpDir();
  const scraped = path.join(output, "BUS 101", "ASSIGNMENTS", "Past", "Item", "ASSIGNMENT");
  fs.mkdirSync(scraped, { recursive: true });
  fs.writeFileSync(path.join(scraped, "existing.pdf"), "%PDF-1.4 existing");
  fs.writeFileSync(
    path.join(output, "report.csv"),
    "file,type,size_bytes,size,course_name,course_url,original_url\r\n" +
      "existing.pdf,pdf,17,17 B,BUS 101,https://c/12345,https://c/orig\r\n"
  );
  fs.writeFileSync(
    path.join(output, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n${HBSP_URL},not accessible,${scraped},BUS 101,https://c/12345\r\n`
  );
  // Organize into the wiki layout (moves BUS 101 into raw/).
  wiki.build(output, [
    { file: "existing.pdf", originalUrl: "https://c/orig", courseName: "BUS 101", courseUrl: "https://c/12345" },
  ]);
  assert.equal(detectLayout(output).kind, "wiki");

  // Drop a hand-obtained file and import it.
  const dropDir = path.join(output, "import");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "session5.pdf"), "%PDF-1.4 s5");
  fs.writeFileSync(path.join(dropDir, "manifest.csv"), `file,url\nsession5.pdf,${HBSP_URL}\n`);

  const summary = await runImport(output, {});
  assert.equal(summary.imported, 1);

  const placed = path.join(output, "raw", "BUS 101", "ASSIGNMENTS", "Past", "Item", "ASSIGNMENT", "session5.pdf");
  assert.ok(fs.existsSync(placed), "imported file lands under raw/ beside scraped material");

  const index = fs.readFileSync(path.join(output, "index.md"), "utf8");
  assert.match(index, /session5\.pdf\)/, "index lists the import");
  assert.match(index, /existing\.pdf/, "index still lists scraped material");
  assert.doesNotMatch(index, /imported\.json/, "provenance sidecar is not catalogued as a source");
  const log = fs.readFileSync(path.join(output, "log.md"), "utf8");
  assert.match(log, /manual import/, "log records the import");
  fs.rmSync(output, { recursive: true, force: true });
});

test("import into an Octarine workspace remaps under .attachments/ and regenerates Index.md", async () => {
  const output = tmpDir();
  const scraped = path.join(output, "BUS 101", "MODULES", "Wk1", "Item");
  fs.mkdirSync(scraped, { recursive: true });
  fs.writeFileSync(path.join(scraped, "existing.pdf"), "%PDF-1.4 existing");
  fs.writeFileSync(
    path.join(output, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n${HBSP_URL},not accessible,${scraped},BUS 101,https://c/12345\r\n`
  );
  octarine.build(output, [
    { courseName: "BUS 101", courseUrl: "https://c/12345" },
  ]);
  assert.equal(detectLayout(output).kind, "octarine");

  const dropDir = path.join(output, "import");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "reading.pdf"), "%PDF-1.4 reading");
  fs.writeFileSync(path.join(dropDir, "manifest.csv"), `file,url\nreading.pdf,${HBSP_URL}\n`);

  const summary = await runImport(output, {});
  assert.equal(summary.imported, 1);

  const placed = path.join(output, ".attachments", "BUS 101", "MODULES", "Wk1", "Item", "reading.pdf");
  assert.ok(fs.existsSync(placed), "imported file lands under .attachments/");
  const note = fs.readFileSync(path.join(output, "Courses", "BUS 101.md"), "utf8");
  assert.match(note, /reading\.pdf/, "course note links the import");
  fs.rmSync(output, { recursive: true, force: true });
});

test("import leaves top-level artifacts in place (no wrongful sweep on reindex)", async () => {
  const output = tmpDir();
  const scraped = path.join(output, "BUS 101", "ASSIGNMENTS", "S", "I", "ASSIGNMENT");
  fs.mkdirSync(scraped, { recursive: true });
  fs.writeFileSync(path.join(scraped, "existing.pdf"), "bytes");
  fs.writeFileSync(
    path.join(output, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n${HBSP_URL},r,${scraped},BUS 101,u\r\n`
  );
  wiki.build(output, []);
  // Artifacts the sweep does NOT reserve, written after build in a real run.
  fs.writeFileSync(path.join(output, "download-diagnostics.jsonl"), "{}\n");
  fs.writeFileSync(path.join(output, "errors.csv"), "time\n");

  const dropDir = path.join(output, "import");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "x.pdf"), "x");
  fs.writeFileSync(path.join(dropDir, "manifest.csv"), `file,url\nx.pdf,${HBSP_URL}\n`);
  await runImport(output, {});

  // These must still be at top level (not swept into raw/) after reindex.
  assert.ok(fs.existsSync(path.join(output, "download-diagnostics.jsonl")));
  assert.ok(fs.existsSync(path.join(output, "errors.csv")));
  assert.ok(!fs.existsSync(path.join(output, "raw", "download-diagnostics.jsonl")));
  fs.rmSync(output, { recursive: true, force: true });
});

test("runImport end-to-end via manifest", async () => {
  const dir = tmpDir();
  const output = dir;
  const dropDir = path.join(output, "import");
  const destDir = path.join(output, "courses", "C", "ASSIGNMENTS", "Past", "Session 5");
  fs.mkdirSync(dropDir, { recursive: true });
  fs.writeFileSync(path.join(dropDir, "session5.pdf"), "%PDF-1.4 s5");
  fs.writeFileSync(
    path.join(output, "report-skipped.csv"),
    `url,reason,dest_dir,course_name,course_url\r\n${HBSP_URL},not accessible,${destDir},BUS 101,u\r\n`
  );
  fs.writeFileSync(path.join(dropDir, "manifest.csv"), `file,url\nsession5.pdf,${HBSP_URL}\n`);

  const summary = await runImport(output, {});
  assert.equal(summary.imported, 1);
  assert.ok(fs.existsSync(path.join(destDir, "session5.pdf")));
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── importToGap: a file dropped on one blocked link ──────────────────────────

const PRIMO = "https://library.example.edu/permalink/INST/abc/cdi_book_9780000000001";

function dropped(dir, name, body) {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), "drop-src-"));
  const p = path.join(srcDir, name);
  fs.writeFileSync(p, body);
  return p;
}

test("importToGap files into the gap's own folder with the gap's provenance", () => {
  const output = tmpDir();
  const dest = path.join(output, "LEAD 101 Leadership", "MODULES", "Week 2");
  const src = dropped(output, "Saved Reading.pdf", "%PDF-1.4 r");
  const r = importToGap(
    src,
    { url: PRIMO, reason: "bot-blocked: x", destDir: dest, courseName: "LEAD 101 Leadership", courseUrl: "https://c/courses/7" },
    { output }
  );
  assert.equal(r.folder, dest);
  assert.equal(r.dest, path.join(dest, "Saved Reading.pdf"));
  assert.equal(r.layout, "plain");
  assert.equal(fs.readFileSync(r.dest, "utf8"), "%PDF-1.4 r");
  const side = JSON.parse(fs.readFileSync(`${r.dest}.imported.json`, "utf8"));
  assert.equal(side.url, PRIMO);
  assert.equal(side.courseName, "LEAD 101 Leadership");
  assert.equal(side.courseUrl, "https://c/courses/7");
  assert.equal(side.source, "Saved Reading.pdf");
  const log = readImportLog(path.join(output, "import", "imported.log.jsonl"));
  assert.deepEqual(log.map((e) => [e.url, e.dest, e.courseName]), [[PRIMO, r.dest, "LEAD 101 Leadership"]]);
  // The source is copied, not moved.
  assert.ok(fs.existsSync(src));
  fs.rmSync(output, { recursive: true, force: true });
});

test("importToGap keeps two courses' copies of one link apart", () => {
  const output = tmpDir();
  const a = path.join(output, "Course A", "MODULES", "W1");
  const b = path.join(output, "Course B", "ASSIGNMENTS", "S", "Item", "ASSIGNMENT");
  const ra = importToGap(dropped(output, "r.pdf", "A"), { url: PRIMO, destDir: a, courseName: "Course A" }, { output });
  const rb = importToGap(dropped(output, "r.pdf", "B"), { url: PRIMO, destDir: b, courseName: "Course B" }, { output });
  assert.equal(fs.readFileSync(ra.dest, "utf8"), "A");
  assert.equal(fs.readFileSync(rb.dest, "utf8"), "B");
  assert.equal(path.dirname(ra.dest), a);
  assert.equal(path.dirname(rb.dest), b);
  assert.equal(JSON.parse(fs.readFileSync(`${rb.dest}.imported.json`, "utf8")).courseName, "Course B");
  fs.rmSync(output, { recursive: true, force: true });
});

test("importToGap never overwrites: a second drop gets its own name", () => {
  const output = tmpDir();
  const d = path.join(output, "C", "MODULES", "W1");
  const first = importToGap(dropped(output, "x.pdf", "1"), { url: PRIMO, destDir: d }, { output });
  const second = importToGap(dropped(output, "x.pdf", "2"), { url: PRIMO, destDir: d }, { output });
  assert.equal(path.basename(second.dest), "x (1).pdf");
  assert.equal(fs.readFileSync(first.dest, "utf8"), "1");
  assert.equal(fs.readFileSync(second.dest, "utf8"), "2");
  fs.rmSync(output, { recursive: true, force: true });
});

test("importToGap without a recorded folder uses the course's IMPORTED folder", () => {
  const output = tmpDir();
  const r = importToGap(dropped(output, "x.pdf", "1"), { url: PRIMO, courseName: "Bus: 101" }, { output });
  assert.equal(path.dirname(r.dest), path.join(output, "Bus- 101", "IMPORTED"));
  fs.rmSync(output, { recursive: true, force: true });
});

test("importToGap won't write outside the output folder", () => {
  const output = tmpDir();
  const elsewhere = tmpDir();
  const r = importToGap(
    dropped(output, "x.pdf", "1"),
    { url: PRIMO, destDir: path.join(elsewhere, "C", "MODULES"), courseName: "C" },
    { output }
  );
  assert.equal(path.dirname(r.dest), path.join(output, "C", "IMPORTED"));
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  fs.rmSync(output, { recursive: true, force: true });
  fs.rmSync(elsewhere, { recursive: true, force: true });
});

test("importToGap refuses a gap with no URL or a missing file, writing nothing", () => {
  const output = tmpDir();
  const d = path.join(output, "C", "MODULES");
  assert.throws(() => importToGap(dropped(output, "x.pdf", "1"), { url: "", destDir: d }, { output }), /source URL/);
  assert.throws(() => importToGap(dropped(output, "x.pdf", "1"), { url: "javascript:alert(1)", destDir: d }, { output }), /source URL/);
  assert.throws(() => importToGap(path.join(output, "nope.pdf"), { url: PRIMO, destDir: d }, { output }), /File not found/);
  assert.deepEqual(fs.readdirSync(output), []);
  fs.rmSync(output, { recursive: true, force: true });
});

test("importToGap into a wiki files under raw/ and lists it in index.md", () => {
  const output = tmpDir();
  const scraped = path.join(output, "BUS 101", "MODULES", "Week 1");
  fs.mkdirSync(scraped, { recursive: true });
  fs.writeFileSync(path.join(scraped, "existing.pdf"), "%PDF-1.4 existing");
  wiki.build(output, [{ file: "existing.pdf", originalUrl: "https://c/orig", courseName: "BUS 101", courseUrl: "https://c/1" }]);
  // The scrape recorded the pre-reorganization folder.
  const r = importToGap(dropped(output, "late.pdf", "%PDF late"), { url: PRIMO, destDir: scraped, courseName: "BUS 101" }, { output });
  assert.equal(r.layout, "wiki");
  assert.equal(r.dest, path.join(output, "raw", "BUS 101", "MODULES", "Week 1", "late.pdf"));
  assert.ok(fs.existsSync(r.dest));
  assert.equal(fs.existsSync(path.join(output, "BUS 101")), false, "nothing recreated outside raw/");
  assert.match(fs.readFileSync(path.join(output, "index.md"), "utf8"), /late\.pdf/);
  fs.rmSync(output, { recursive: true, force: true });
});

test("a scrape that resumed inside raw/ isn't filed into raw/raw/", () => {
  const output = tmpDir();
  const scraped = path.join(output, "BUS 101", "MODULES", "Week 1");
  fs.mkdirSync(scraped, { recursive: true });
  fs.writeFileSync(path.join(scraped, "existing.pdf"), "%PDF-1.4 existing");
  wiki.build(output, [{ file: "existing.pdf", originalUrl: "https://c/orig", courseName: "BUS 101", courseUrl: "https://c/1" }]);
  // A later run resumed into the relocated course, so its folder is under raw/.
  const resumed = path.join(output, "raw", "BUS 101", "MODULES", "Week 1");
  const r = importToGap(dropped(output, "late.pdf", "x"), { url: PRIMO, destDir: resumed, courseName: "BUS 101" }, { output });
  assert.equal(r.dest, path.join(resumed, "late.pdf"));
  assert.equal(fs.existsSync(path.join(output, "raw", "raw")), false);
  fs.rmSync(output, { recursive: true, force: true });
});

test("remapUnderSubdir moves a plain folder under the subdir exactly once", () => {
  const out = path.join("o");
  assert.equal(remapUnderSubdir(path.join(out, "C", "M"), out, "raw"), path.join(out, "raw", "C", "M"));
  assert.equal(remapUnderSubdir(path.join(out, "raw", "C", "M"), out, "raw"), path.join(out, "raw", "C", "M"));
  assert.equal(
    remapUnderSubdir(path.join(out, ".attachments", "C"), out, ".attachments"),
    path.join(out, ".attachments", "C")
  );
  // A course literally named "rawhide" is not mistaken for raw/.
  assert.equal(remapUnderSubdir(path.join(out, "rawhide", "M"), out, "raw"), path.join(out, "raw", "rawhide", "M"));
  assert.equal(remapUnderSubdir(path.join("elsewhere", "C"), out, "raw"), path.join(out, "raw", "IMPORTED"));
});
