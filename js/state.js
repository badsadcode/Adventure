// Shared runtime state + tiny utilities used everywhere.
// G.s is the saved game state (plain data). Everything else in G is transient.

export const STEP_MS = 700;                    // one simulation "tick" of game time
export const MAX_OFFLINE_MS = 10 * 3600 * 1000; // offline progress cap (10h)
export const SAVE_KEY = 'endless-wayfarer-v1';

export const G = {
  s: null,          // saved state
  fast: false,      // true while catching up (skip animations/toasts)
  floats: [],       // floating combat text on the map
  toasts: [],       // pending toast notifications
  moveAnim: null,   // hero walk interpolation
  cam: { x: 0, y: 0, free: false },
  ts: 28,           // tile size in px (zoom)
};

export const stepsFor = (minutes) => Math.round((minutes * 60000) / STEP_MS);

export function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Journal entry. `text` may contain trusted HTML (escape user input before passing it!). */
export function log(icon, text, opts = {}) {
  const s = G.s;
  s.journal.push({ t: s.lastStep, icon, text, hi: !!opts.hi });
  if (s.journal.length > 400) s.journal.splice(0, s.journal.length - 400);
}

export function toast(text, cls = '') {
  if (!G.fast) G.toasts.push({ text, cls });
}

/** Floating text above the hero on the map. */
export function float(text, color, dy = 0) {
  if (G.fast) return;
  const h = G.s.hero;
  G.floats.push({ text, color, x: h.x + (Math.random() - 0.5) * 0.7, y: h.y + dy, born: performance.now() });
}

export function fmtDuration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export const fmt = (n) => (Math.abs(n) >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));
