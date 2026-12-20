/**
 * Pause, resume and cancel for a running scrape.
 *
 * The scraper calls `checkpoint()` before each page, file and video. While the
 * run is paused, a checkpoint waits until it's resumed; once the run is
 * cancelled, every checkpoint (including one already waiting) throws a
 * CancelledError. So a pause lets whatever is in flight finish and stops
 * before the next item, while a cancel also runs the `onCancel` hooks, which
 * stop work in flight (kill yt-dlp, close Chrome).
 */

export class CancelledError extends Error {
  constructor(message = "Cancelled.") {
    super(message);
    this.name = "CancelledError";
    this.cancelled = true;
  }
}

/** Whether `e` is (or was caused by) a cancel. */
export function isCancelled(e) {
  return !!(e && (e.cancelled || e.name === "CancelledError"));
}

export class RunControl {
  constructor() {
    this.paused = false;
    this.cancelled = false;
    this._waiters = [];
    this._cancelHooks = new Set();
    this._listeners = new Set();
  }

  /** "running", "paused" or "cancelled". */
  get state() {
    return this.cancelled ? "cancelled" : this.paused ? "paused" : "running";
  }

  /** Calls fn(state) whenever the state changes; returns an unsubscribe. */
  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  /** Runs fn() when the run is cancelled (at once if it already was); returns an unsubscribe. */
  onCancel(fn) {
    if (this.cancelled) {
      safeCall(fn);
      return () => {};
    }
    this._cancelHooks.add(fn);
    return () => this._cancelHooks.delete(fn);
  }

  pause() {
    if (this.cancelled || this.paused) return false;
    this.paused = true;
    this._emit();
    return true;
  }

  resume() {
    if (this.cancelled || !this.paused) return false;
    this.paused = false;
    this._release();
    this._emit();
    return true;
  }

  cancel() {
    if (this.cancelled) return false;
    this.cancelled = true;
    this.paused = false;
    this._release();
    for (const fn of [...this._cancelHooks]) safeCall(fn);
    this._cancelHooks.clear();
    this._emit();
    return true;
  }

  /** Throws if cancelled. */
  throwIfCancelled() {
    if (this.cancelled) throw new CancelledError();
  }

  /** Waits out a pause, then throws if the run was cancelled. */
  async checkpoint() {
    while (this.paused && !this.cancelled) {
      await new Promise((resolve) => this._waiters.push(resolve));
    }
    this.throwIfCancelled();
  }

  _release() {
    const waiters = this._waiters;
    this._waiters = [];
    for (const resolve of waiters) resolve();
  }

  _emit() {
    for (const fn of [...this._listeners]) safeCall(() => fn(this.state));
  }
}

function safeCall(fn) {
  try {
    fn();
  } catch {
    /* a failing hook must not break pause/cancel */
  }
}

export default { RunControl, CancelledError, isCancelled };
