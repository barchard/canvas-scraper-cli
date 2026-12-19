import fs from "fs";
import helpers from "../helpers.js";
import report from "../report.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** True if the URL's hostname is panopto.com or a subdomain (not a substring match). */
function isPanoptoHost(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return h === "panopto.com" || h.endsWith(".panopto.com");
  } catch (e) {
    return false;
  }
}

/** True if the URL is the Panopto LTI landing endpoint (…/Panopto/LTI/…), not a content page. */
function isLtiLanding(u) {
  try {
    return /\/Panopto\/LTI\//i.test(new URL(u).pathname);
  } catch (e) {
    return false;
  }
}

/** Collapses whitespace (including non-breaking spaces) and lower-cases a nav label. */
export function normLabel(s) {
  return String(s || "")
    .replace(/[\s\u00a0\u200b]+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * True if a course nav item launches an external (LTI) tool: an
 * …/external_tools/<id> link, a `context_external_tool_<id>` tab id, or a tabs
 * API entry of type "external".
 */
export function isExternalToolTab(t) {
  if (!t) return false;
  return (
    /\/external_tools\/\d+/.test(t.href || "") ||
    /^context_external_tool_\d+$/.test(t.id || "") ||
    t.type === "external"
  );
}

/**
 * Picks the course's "Videos" tab from a list of nav items
 * ({ label, href, id?, type?, hidden? }), or null. Prefers an external tool whose
 * label is exactly `label`, then any external tool whose label mentions videos
 * or Panopto, then any item labelled exactly `label`. Matching is on the
 * visible label (case- and whitespace-insensitive): LTI tabs have opaque ids
 * like `context_external_tool_123`, so the id and href can't say what they are.
 */
export function pickVideosTab(tabs, label = "Videos") {
  const items = (tabs || []).filter((t) => t && t.href);
  const want = normLabel(label);
  const tools = items.filter(isExternalToolTab);
  const byPref = (list) =>
    list.find((t) => !t.hidden) || list[0] || null;
  return (
    byPref(tools.filter((t) => normLabel(t.label) === want)) ||
    byPref(tools.filter((t) => /\bvideos?\b|panopto/.test(normLabel(t.label)))) ||
    byPref(items.filter((t) => normLabel(t.label) === want))
  );
}

/**
 * Parses a Canvas `GET /api/v1/courses/:id/tabs` response body into nav items.
 * Strips Canvas's `while(1);` JSON-hijacking prefix if present. Returns [] for
 * anything that isn't a tabs array.
 */
export function parseTabsResponse(body) {
  let data;
  try {
    data = JSON.parse(String(body || "").replace(/^\s*while\(1\);/, ""));
  } catch (e) {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter((t) => t && (t.html_url || t.full_url))
    .map((t) => ({
      id: t.id,
      label: t.label,
      href: t.full_url || t.html_url,
      type: t.type,
      hidden: !!t.hidden,
    }));
}

/** The numeric course id in a Canvas course URL, or null. */
export function courseIdFromUrl(u) {
  const m = String(u || "").match(/\/courses\/(\d+)(?:$|[/?#])/);
  return m ? m[1] : null;
}

/** Reads the course's left-hand nav items from the rendered course page. */
async function readNavTabs(page) {
  // The nav is server-rendered in Canvas, but give a slow page a moment.
  await page.waitForSelector("#section-tabs a", { timeout: 5000 }).catch(() => {});
  return page.evaluate(() => {
    const seen = new Set();
    const out = [];
    const anchors = document.querySelectorAll(
      "#section-tabs a, #left-side nav a, a[class*='context_external_tool_']"
    );
    for (const a of anchors) {
      if (!a.href || seen.has(a.href)) continue;
      seen.add(a.href);
      const clone = a.cloneNode(true);
      clone.querySelectorAll(".screenreader-only").forEach((n) => n.remove());
      const label =
        (clone.textContent || "").trim() ||
        a.getAttribute("aria-label") ||
        a.getAttribute("title") ||
        "";
      const cls = (a.className && String(a.className)) || "";
      const idm = cls.match(/context_external_tool_\d+/);
      out.push({ label, href: a.href, id: idm ? idm[0] : null });
    }
    return out;
  });
}

/** Lists the course's tabs via the Canvas API, from inside the course page (its session). */
async function readApiTabs(page, courseUrl) {
  const id = courseIdFromUrl(courseUrl);
  if (!id) return [];
  const body = await page.evaluate(async (id) => {
    const r = await fetch(`/api/v1/courses/${id}/tabs?per_page=100`, {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    return r.ok ? r.text() : "";
  }, id);
  const origin = new URL(courseUrl).origin;
  return parseTabsResponse(body).map((t) => ({ ...t, href: new URL(t.href, origin).href }));
}

/**
 * Finds the course's "Videos" navigation tab (an external-tool launch, typically
 * Panopto) and returns { url, seen }: its absolute URL (or null) and the nav
 * labels that were looked at, for the warning when it's missing. Tries the
 * rendered nav first, then the Canvas tabs API.
 */
export async function findVideosTab(page, courseUrl, label) {
  const seen = [];
  for (const read of [() => readNavTabs(page), () => readApiTabs(page, courseUrl)]) {
    const tabs = await read().catch(() => []);
    const hit = pickVideosTab(tabs, label);
    if (hit) return { url: hit.href, seen };
    for (const t of tabs) if (t.label && !seen.includes(t.label.trim())) seen.push(t.label.trim());
  }
  return { url: null, seen };
}

/**
 * Waits for a frame that is actually hosted on Panopto (the LTI launch redirects
 * through a Canvas OIDC page whose URL merely *contains* the Panopto redirect_uri
 * — that must not be matched). Prefers a content page over the LTI landing.
 * @returns {Promise<import('puppeteer').Frame|null>}
 */
async function waitForPanoptoFrame(page, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let fallback = null;
  while (Date.now() < deadline) {
    const frames = page.frames().filter((f) => isPanoptoHost(f.url()));
    const content = frames.find((f) => !isLtiLanding(f.url()));
    if (content) return content;
    if (frames.length) fallback = frames[0];
    await sleep(1000);
  }
  return fallback;
}

/** Reads the Panopto folder id and any session links from inside the Panopto frame. */
async function readFolderInfo(frame) {
  return frame.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll("a[href]")).map((a) => a.href);
    const sessions = [
      ...new Set(
        anchors.filter((h) => /\/Pages\/(Viewer|Embed)\.aspx\?id=/i.test(h))
      ),
    ];
    let folderId = null;
    for (const h of [location.href, ...anchors]) {
      let s = h;
      try {
        s = decodeURIComponent(h);
      } catch (e) {
        /* keep raw */
      }
      const m = s.match(/folder(?:ID)?=?["'\s]{0,2}([0-9a-fA-F-]{36})/i);
      if (m) {
        folderId = m[1];
        break;
      }
    }
    return { href: location.href, folderId, sessions };
  });
}

/**
 * Scrapes the course's "Videos" (Panopto) page: launches the Panopto LTI tab,
 * resolves the Panopto folder it lands on, and downloads every session as mp4 via
 * yt-dlp (folders are treated as playlists). Best-effort and never throws.
 */
async function scrapeVideos(browser, cookies, url, dir) {
  console.log("=== SCRAPING VIDEOS ===");
  const videosDir = `${dir}/VIDEOS`;

  let coursePage;
  let toolPage;
  try {
    if (!helpers.dryRun) fs.mkdirSync(videosDir, { recursive: true });

    const label =
      JSON.parse(process.env.config || "{}").videosTabLabel || "Videos";

    // 1. Load the course page and find the "Videos" nav tab.
    coursePage = await helpers.newPage(browser, cookies, url);
    if (coursePage.status !== 200) {
      helpers.print("ERROR", "VIDEOS", "Could not load course page. Skipping...", 0);
      return;
    }
    const { url: tabUrl, seen } = await findVideosTab(coursePage, url, label).catch(() => ({
      url: null,
      seen: [],
    }));
    if (!tabUrl) {
      helpers.print(
        "WARNING",
        "VIDEOS",
        `No "${label}" tab found in the course navigation. Skipping...`,
        0,
        seen.length ? `Tabs seen: ${seen.join(", ")}` : null
      );
      return;
    }

    // 2. Launch the tab. The Panopto LTI page long-polls and never fires "load",
    //    so navigate tolerantly and don't wait for full load.
    toolPage = await helpers.openTab(browser);
    if (cookies && cookies.length) await toolPage.setCookie(...cookies);
    await toolPage
      .goto(tabUrl, { waitUntil: "domcontentloaded", timeout: 45000 })
      .catch(() => {});

    // 3. Wait for a real Panopto-hosted frame (skipping the Canvas OIDC redirect).
    const frame = await waitForPanoptoFrame(toolPage, 30000);
    if (!frame) {
      helpers.print(
        "WARNING",
        "VIDEOS",
        "Could not reach the Panopto folder for the Videos tab. Skipping...",
        0
      );
      return;
    }

    // 4. Wait for the folder content (id or session links) to populate.
    let info = { href: frame.url(), folderId: null, sessions: [] };
    const evalDeadline = Date.now() + 12000;
    while (Date.now() < evalDeadline) {
      try {
        info = await readFolderInfo(frame);
      } catch (e) {
        /* frame may be mid-navigation; retry */
      }
      if (info.folderId || (info.sessions && info.sessions.length)) break;
      await sleep(1500);
    }

    let origin = null;
    try {
      origin = new URL(info.href || frame.url()).origin;
    } catch (e) {
      /* leave null */
    }

    let folderUrl = null;
    if (info.folderId && origin) {
      // yt-dlp scopes to the folder id in the URL *fragment*, not the query
      // string; use the canonical form so the download stays scoped to this
      // course folder (see helpers.panoptoListUrl).
      folderUrl = helpers.panoptoListUrl(origin, info.folderId);
    }
    if (!folderUrl) folderUrl = helpers.panoptoFolderUrl(info.href || frame.url());

    // 5. Download the folder (preferred) or the individual sessions we found.
    if (folderUrl) {
      helpers.print("NOTE", "VIDEOS", `Downloading Panopto folder: ${folderUrl}`, 0);
      const ok = await helpers
        .downloadVideo(folderUrl, videosDir, cookies)
        .catch(() => false);
      if (!ok) {
        report.recordFailure(folderUrl, "Panopto folder download failed");
        helpers.print(
          "WARNING",
          "VIDEOS",
          `Could not download the Videos folder. Open it manually: ${folderUrl}`,
          0
        );
      }
    } else if (info.sessions && info.sessions.length) {
      helpers.print(
        "NOTE",
        "VIDEOS",
        `Downloading ${info.sessions.length} Panopto session(s)...`,
        0
      );
      for (const s of info.sessions) {
        const ok = await helpers
          .downloadVideo(s, videosDir, cookies)
          .catch(() => false);
        if (!ok) {
          report.recordFailure(s, "Panopto session download failed");
          helpers.print("WARNING", "VIDEOS", `Could not download ${s}`, 1);
        }
      }
    } else {
      report.recordFailure(
        info.href || frame.url(),
        "could not find Panopto folder or sessions"
      );
      helpers.print(
        "WARNING",
        "VIDEOS",
        `Could not find the Panopto folder or sessions. Open it manually: ${
          info.href || frame.url()
        }`,
        0
      );
    }
  } catch (e) {
    helpers.print("ERROR", "VIDEOS", "Could not scrape the Videos page", 0, e);
  } finally {
    if (coursePage) await coursePage.close().catch(() => {});
    if (toolPage) await toolPage.close().catch(() => {});
    // Don't leave an empty VIDEOS/ behind when nothing downloaded (no tab, a
    // cookie wall, an empty folder) — it just looks like a broken download.
    if (!helpers.dryRun) {
      try {
        if (fs.existsSync(videosDir) && fs.readdirSync(videosDir).length === 0) {
          fs.rmdirSync(videosDir);
        }
      } catch (e) {
        /* ignore */
      }
    }
    console.log("=== DONE SCRAPING VIDEOS ===");
  }
}

export default scrapeVideos;
