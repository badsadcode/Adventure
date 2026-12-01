// Boot + main loop.
//
// Time model: the world advances in fixed ticks of STEP_MS. Every frame (and once per
// second while the tab is hidden) we run however many ticks are "due" since s.lastStep.
// Big gaps (tab closed, laptop asleep) are simulated in fast mode, chunked across frames.

import { G, STEP_MS, MAX_OFFLINE_MS, log, esc } from './state.js';
import { resetWorldCache, reveal } from './world.js';
import { calcStats } from './hero.js';
import { step, townVisit } from './sim.js';
import { newState, save, loadSaved } from './save.js';
import { initRender, draw } from './render.js';
import { initUI, uiTick, refresh, showWelcome, snapshot, showAwayReport, showCatchup, closeModal } from './ui.js';

const FAST_CHUNK = 2500;       // ticks simulated per frame while catching up
const REPORT_AFTER_MS = 90000; // show "while you were away" if gone longer than this

let awaySnap = null;
let catchTotal = 0;

function startGame(s) {
  G.s = s;
  resetWorldCache();
  G.cam.x = s.hero.x; G.cam.y = s.hero.y; G.cam.free = false;
  G.floats = []; G.moveAnim = null;
  awaySnap = snapshot(s);
  refresh();
}

function newGame(name) {
  const s = newState(name);
  startGame(s);
  const st = calcStats(s);
  s.hero.hp = st.maxHp;
  reveal(0, 0, st.vision + 1);
  townVisit('0,0', st);
  log('🌅', `<b>${esc(name)}</b> sets out from home with a rusty sword, three potions and an unreasonable amount of optimism.`, { hi: true });
  awaySnap = null;
  save();
}

function loadGame(s) {
  startGame(s);
  save();
}

/** Run all due ticks. Returns true while still catching up. */
function pump() {
  const s = G.s;
  if (!s) return false;
  const now = Date.now();
  if (now - s.lastStep > MAX_OFFLINE_MS) s.lastStep = now - MAX_OFFLINE_MS;
  const due = Math.floor((now - s.lastStep) / STEP_MS);
  if (due <= 0) return false;
  if (due <= 3) {
    for (let i = 0; i < due; i++) { step(); s.lastStep += STEP_MS; }
    return false;
  }
  G.fast = true;
  const n = Math.min(due, FAST_CHUNK);
  try {
    for (let i = 0; i < n; i++) { step(); s.lastStep += STEP_MS; }
  } finally {
    G.fast = false;
  }
  G.floats = []; G.moveAnim = null;
  const left = due - n;
  if (left > 0) {
    catchTotal = Math.max(catchTotal, due);
    showCatchup(left, catchTotal);
    return true;
  }
  catchTotal = 0;
  showCatchup(0);
  return false;
}

function maybeReport() {
  const s = G.s;
  if (!awaySnap || document.hidden) return;
  if (s.lastStep - awaySnap.t > REPORT_AFTER_MS) showAwayReport(s, awaySnap);
  awaySnap = null;
}

function frame(now) {
  const catching = pump();
  if (!catching) maybeReport();
  draw(now);
  uiTick(now);
  requestAnimationFrame(frame);
}

function boot() {
  initRender(document.getElementById('map'));
  initUI({ newGame, load: loadGame });
  const saved = loadSaved();
  if (saved) startGame(saved);
  else showWelcome();

  // requestAnimationFrame stops in background tabs; keep simulating anyway.
  setInterval(() => { if (document.hidden) pump(); }, 1000);
  setInterval(save, 15000);
  document.addEventListener('visibilitychange', () => {
    if (!G.s) return;
    if (document.hidden) { save(); awaySnap = snapshot(G.s); }
  });
  window.addEventListener('beforeunload', save);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !G.modalLocked) closeModal(); });
  requestAnimationFrame(frame);
}

boot();
