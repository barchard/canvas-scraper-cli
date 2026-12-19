import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normLabel,
  isExternalToolTab,
  pickVideosTab,
  parseTabsResponse,
  courseIdFromUrl,
} from "../scrapers/videos/index.js";

const ORIGIN = "https://canvas.example.edu";

// A realistic GET /api/v1/courses/:id/tabs body for a course whose "Videos"
// item is a Panopto LTI tool, with Canvas's JSON-hijacking prefix.
const TABS_BODY =
  "while(1);" +
  JSON.stringify([
    { id: "home", html_url: "/courses/4242", full_url: `${ORIGIN}/courses/4242`, position: 1, visibility: "public", label: "Home", type: "internal" },
    { id: "context_external_tool_811", html_url: "/courses/4242/external_tools/811", full_url: `${ORIGIN}/courses/4242/external_tools/811`, position: 2, visibility: "public", label: "A+ Attendance", type: "external" },
    { id: "announcements", html_url: "/courses/4242/announcements", full_url: `${ORIGIN}/courses/4242/announcements`, position: 3, visibility: "public", label: "Announcements", type: "internal" },
    { id: "files", html_url: "/courses/4242/files", full_url: `${ORIGIN}/courses/4242/files`, position: 4, visibility: "public", label: "Files", type: "internal" },
    { id: "context_external_tool_377", html_url: "/courses/4242/external_tools/377", full_url: `${ORIGIN}/courses/4242/external_tools/377`, position: 11, visibility: "public", label: "Videos", type: "external" },
    { id: "context_external_tool_902", html_url: "/courses/4242/external_tools/902", full_url: `${ORIGIN}/courses/4242/external_tools/902`, position: 12, visibility: "public", label: "Zoom", type: "external" },
  ]);

test("parseTabsResponse reads a Canvas tabs API body (with the while(1); prefix)", () => {
  const tabs = parseTabsResponse(TABS_BODY);
  assert.equal(tabs.length, 6);
  const videos = tabs.find((t) => t.label === "Videos");
  assert.deepEqual(videos, {
    id: "context_external_tool_377",
    label: "Videos",
    href: `${ORIGIN}/courses/4242/external_tools/377`,
    type: "external",
    hidden: false,
  });
  assert.deepEqual(parseTabsResponse(""), []);
  assert.deepEqual(parseTabsResponse("<html>login</html>"), []);
  assert.deepEqual(parseTabsResponse('{"errors":[]}'), []);
});

test("pickVideosTab finds an LTI-backed Videos tab from the tabs API", () => {
  const hit = pickVideosTab(parseTabsResponse(TABS_BODY), "Videos");
  assert.equal(hit.href, `${ORIGIN}/courses/4242/external_tools/377`);
});

test("pickVideosTab finds the Videos nav link despite padding, case and screen-reader quirks", () => {
  // What readNavTabs returns from the rendered left-hand course nav.
  const nav = [
    { label: "Home", href: `${ORIGIN}/courses/4242`, id: null },
    { label: "A+ Attendance", href: `${ORIGIN}/courses/4242/external_tools/811`, id: "context_external_tool_811" },
    { label: "\n      VIDEOS\u00a0\n    ", href: `${ORIGIN}/courses/4242/external_tools/377`, id: "context_external_tool_377" },
    { label: "Zoom", href: `${ORIGIN}/courses/4242/external_tools/902`, id: "context_external_tool_902" },
  ];
  assert.equal(pickVideosTab(nav, "Videos").href, `${ORIGIN}/courses/4242/external_tools/377`);
});

test("pickVideosTab accepts an LTI tab identified only by its context_external_tool id", () => {
  // e.g. a tabs entry whose URL is a sessionless-launch route rather than /external_tools/<id>
  const tabs = [
    { id: "context_external_tool_377", label: "Videos", href: `${ORIGIN}/courses/4242/lti/launch?tool=377` },
  ];
  assert.equal(pickVideosTab(tabs, "Videos").href, tabs[0].href);
});

test("pickVideosTab falls back to a Panopto/video-named tool, and never picks an unrelated tool", () => {
  const tabs = [
    { label: "Zoom", href: `${ORIGIN}/courses/1/external_tools/9`, type: "external" },
    { label: "Panopto Recordings", href: `${ORIGIN}/courses/1/external_tools/5`, type: "external" },
  ];
  assert.equal(pickVideosTab(tabs, "Videos").href, `${ORIGIN}/courses/1/external_tools/5`);
  assert.equal(pickVideosTab([tabs[0]], "Videos"), null);
  assert.equal(pickVideosTab([], "Videos"), null);
});

test("pickVideosTab honours a custom label and prefers a visible tab over a hidden one", () => {
  const tabs = [
    { label: "Lecture Capture", href: `${ORIGIN}/courses/1/external_tools/1`, type: "external", hidden: true },
    { label: "Lecture Capture", href: `${ORIGIN}/courses/1/external_tools/2`, type: "external" },
  ];
  assert.equal(pickVideosTab(tabs, "lecture capture").href, `${ORIGIN}/courses/1/external_tools/2`);
  assert.equal(pickVideosTab([tabs[0]], "Lecture Capture").href, tabs[0].href);
});

test("helpers: normLabel, isExternalToolTab, courseIdFromUrl", () => {
  assert.equal(normLabel("  Videos\u00a0\n"), "videos");
  assert.equal(isExternalToolTab({ href: `${ORIGIN}/courses/1/external_tools/3` }), true);
  assert.equal(isExternalToolTab({ id: "context_external_tool_3", href: "x" }), true);
  assert.equal(isExternalToolTab({ type: "external", href: "x" }), true);
  assert.equal(isExternalToolTab({ id: "files", href: `${ORIGIN}/courses/1/files`, type: "internal" }), false);
  assert.equal(courseIdFromUrl(`${ORIGIN}/courses/4242`), "4242");
  assert.equal(courseIdFromUrl(`${ORIGIN}/courses/4242/modules`), "4242");
  assert.equal(courseIdFromUrl(`${ORIGIN}/accounts/1`), null);
});
