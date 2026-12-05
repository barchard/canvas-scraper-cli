// Loads the app's settings: the defaults built into the app, with the user's
// config.json (from the working directory) layered on top when there is one.
//
// The released executables are a single file, so nobody downloading one has a
// config.json next to it. The repo's config.json is bundled in as the defaults
// (selectors, tab labels, …), and a local config.json only needs the settings
// a user wants to change.
import fs from "fs";
import defaults from "../config.json" with { type: "json" };

export const DEFAULT_CONFIG = defaults;

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Merges `override` into `base`: nested objects merge, everything else replaces. */
export function mergeConfig(base, override) {
  const out = { ...base };
  for (const [key, value] of Object.entries(override ?? {})) {
    out[key] = isPlainObject(value) && isPlainObject(base?.[key]) ? mergeConfig(base[key], value) : value;
  }
  return out;
}

/**
 * Returns the defaults merged with `path` if it exists. A missing file is
 * fine; a file that exists but isn't valid JSON still throws, so a typo in a
 * user's config isn't silently ignored.
 * @param {string} [path]
 */
export function loadConfig(path = "config.json") {
  let text;
  try {
    text = fs.readFileSync(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return mergeConfig(DEFAULT_CONFIG, {});
    throw new Error(`Could not read config from "${path}": ${e.message}`);
  }
  let user;
  try {
    user = JSON.parse(text);
  } catch (e) {
    throw new Error(`Could not read config from "${path}": ${e.message}`);
  }
  if (!isPlainObject(user)) throw new Error(`Could not read config from "${path}": expected a JSON object`);
  return mergeConfig(DEFAULT_CONFIG, user);
}
