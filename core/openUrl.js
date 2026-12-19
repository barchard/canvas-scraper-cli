import { spawn } from "child_process";

/**
 * Opening blocked links (paywalled or bot-walled pages) in the user's own
 * default browser, where they are signed in, so they can save the page by hand
 * and add it with `canvas-scraper import`. Shared by the GUI and the TUI.
 */

/** Whether `url` is an http(s) URL safe to hand to the OS opener. */
export function isWebUrl(url) {
  if (typeof url !== "string" || !url || /[\s"'`<>^|]/.test(url)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * The command that opens `url` in the default browser on `platform`. On
 * Windows this avoids `cmd /c start`, which would treat `&` in a URL as a
 * command separator.
 * @returns {[string, string[]]}
 */
export function openUrlCommand(url, platform = process.platform) {
  if (platform === "darwin") return ["open", [url]];
  if (platform === "win32") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return ["xdg-open", [url]];
}

/**
 * Opens an http(s) URL in the default browser. Anything else is refused.
 * @param {string} url
 * @param {(cmd: string, args: string[], opts: object) => any} [spawnFn] for tests
 * @returns {boolean} whether the browser was asked to open it
 */
export function openUrl(url, spawnFn = spawn) {
  if (!isWebUrl(url)) return false;
  const [cmd, args] = openUrlCommand(url);
  try {
    const child = spawnFn(cmd, args, { detached: true, stdio: "ignore" });
    if (child && typeof child.on === "function") child.on("error", () => {});
    if (child && typeof child.unref === "function") child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wraps `text` in an OSC 8 terminal hyperlink to `url`, which terminals such as
 * iTerm2, Ghostty, WezTerm, Kitty and VS Code make clickable. Terminals without
 * support print only `text`. Returns `text` unchanged for a non-web URL.
 */
export function terminalLink(text, url) {
  if (!isWebUrl(url)) return text;
  return `\u001b]8;;${url}\u0007${text}\u001b]8;;\u0007`;
}

export default { isWebUrl, openUrl, openUrlCommand, terminalLink };
