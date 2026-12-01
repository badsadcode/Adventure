// Map rendering + map input (pan, zoom, click-to-travel, hover tooltip).

import { G, STEP_MS, esc } from './state.js';
import { BIOMES, POIS, biomeAt, poiAt, colorAt, dangerAt, isRevealed, poiName } from './world.js';
import { maxDanger, travelTo, key } from './sim.js';

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
let canvas, ctx, W = 0, H = 0, dpr = 1;

export function initRender(cv) {
  canvas = cv;
  ctx = canvas.getContext('2d');
  initInput();
}

function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  if (r.width !== W || r.height !== H || canvas.width !== Math.round(r.width * dpr)) {
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
}

const screenToTile = (sx, sy) => ({
  x: Math.round(G.cam.x + (sx - W / 2) / G.ts),
  y: Math.round(G.cam.y + (sy - H / 2) / G.ts),
});

export function draw(now) {
  const s = G.s;
  if (!s) return;
  resize();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ts = G.ts, h = s.hero;

  // Smooth hero walking.
  let hx = h.x, hy = h.y;
  const a = G.moveAnim;
  if (a) {
    const k = Math.min(1, (now - a.t) / (STEP_MS * 0.85));
    hx = a.fx + (h.x - a.fx) * k;
    hy = a.fy + (h.y - a.fy) * k;
    if (k >= 1) G.moveAnim = null;
  }
  if (!G.cam.free) {
    if (Math.abs(G.cam.x - hx) > 40 || Math.abs(G.cam.y - hy) > 40) { G.cam.x = hx; G.cam.y = hy; }
    G.cam.x += (hx - G.cam.x) * 0.12;
    G.cam.y += (hy - G.cam.y) * 0.12;
  }

  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, W, H);

  const sx = (x) => (x - G.cam.x) * ts + W / 2 - ts / 2;
  const sy = (y) => (y - G.cam.y) * ts + H / 2 - ts / 2;
  const x0 = Math.floor(G.cam.x - W / 2 / ts) - 1, x1 = Math.ceil(G.cam.x + W / 2 / ts) + 1;
  const y0 = Math.floor(G.cam.y - H / 2 / ts) - 1, y1 = Math.ceil(G.cam.y + H / 2 / ts) + 1;
  const maxD = maxDanger(s);
  const pois = [];

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isRevealed(x, y)) continue;
      const px = sx(x), py = sy(y);
      ctx.fillStyle = colorAt(x, y);
      ctx.fillRect(px, py, ts + 0.6, ts + 0.6);
      const d = dangerAt(x, y);
      if (d > maxD) {
        ctx.fillStyle = d > maxD + 3 ? 'rgba(190,20,30,0.32)' : 'rgba(220,40,40,0.16)';
        ctx.fillRect(px, py, ts + 0.6, ts + 0.6);
      }
      const p = poiAt(x, y);
      if (p) pois.push([x, y, p]);
    }
  }

  // Soft fog edge: darken revealed tiles that border the unknown.
  ctx.fillStyle = 'rgba(7,9,13,0.35)';
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (isRevealed(x, y) && (!isRevealed(x + 1, y) || !isRevealed(x - 1, y) || !isRevealed(x, y + 1) || !isRevealed(x, y - 1)))
      ctx.fillRect(sx(x), sy(y), ts + 0.6, ts + 0.6);
  }

  // Planned path.
  if (s.path.length) {
    ctx.fillStyle = s.manual ? 'rgba(255,220,120,0.9)' : 'rgba(255,255,255,0.55)';
    const r = Math.max(1.5, ts * 0.08);
    for (const p of s.path.slice(0, 200)) {
      ctx.beginPath();
      ctx.arc(sx(p.x) + ts / 2, sy(p.y) + ts / 2, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = s.path[s.path.length - 1];
    ctx.strokeStyle = s.manual ? '#ffd23f' : 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx(t.x) + 2, sy(t.y) + 2, ts - 4, ts - 4);
  }

  // Points of interest.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(ts * 0.72)}px ${EMOJI_FONT}`;
  for (const [x, y, p] of pois) {
    const done = POIS[p].oneShot && s.visited.has(key(x, y));
    if (done) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.arc(sx(x) + ts / 2, sy(y) + ts / 2, ts * 0.12, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillText(POIS[p].icon, sx(x) + ts / 2, sy(y) + ts / 2 + 1);
    }
  }

  // Hero.
  const hpx = (hx - G.cam.x) * ts + W / 2, hpy = (hy - G.cam.y) * ts + H / 2;
  const bob = s.activity === 'walk' ? Math.sin(now / 120) * ts * 0.04 : 0;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(hpx, hpy + ts * 0.35, ts * 0.32, ts * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = s.activity === 'dead' ? '#555' : '#f6e7b4';
  ctx.strokeStyle = '#3b2a10';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(hpx, hpy + bob, ts * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.font = `${Math.round(ts * 0.62)}px ${EMOJI_FONT}`;
  ctx.fillText(s.activity === 'dead' ? '👻' : '🧙', hpx, hpy + bob + 1);
  const badge = { fight: '⚔️', rest: '💤' }[s.activity] || (s.dungeon ? '🕳️' : '');
  if (badge) {
    ctx.font = `${Math.round(ts * 0.5)}px ${EMOJI_FONT}`;
    ctx.fillText(badge, hpx + ts * 0.45, hpy - ts * 0.5 + Math.sin(now / 200) * 2);
  }

  // Floating combat text.
  ctx.font = `bold ${Math.max(11, Math.round(ts * 0.5))}px system-ui, sans-serif`;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  G.floats = G.floats.filter((f) => now - f.born < 1100);
  for (const f of G.floats) {
    const age = (now - f.born) / 1100;
    const fx = (f.x - G.cam.x) * ts + W / 2, fy = (f.y - G.cam.y) * ts + H / 2 - age * ts * 1.4 - ts * 0.4;
    ctx.globalAlpha = 1 - age * age;
    ctx.strokeText(f.text, fx, fy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, fx, fy);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------
function initInput() {
  const tip = document.getElementById('tooltip');
  let drag = null;

  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, cx: G.cam.x, cy: G.cam.y, moved: false };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.moved || Math.abs(dx) + Math.abs(dy) > 6) {
        drag.moved = true;
        G.cam.free = true;
        G.cam.x = drag.cx - dx / G.ts;
        G.cam.y = drag.cy - dy / G.ts;
      }
    }
    if (e.pointerType === 'mouse') showTip(tip, e.clientX - r.left, e.clientY - r.top);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      const r = canvas.getBoundingClientRect();
      const t = screenToTile(e.clientX - r.left, e.clientY - r.top);
      const s = G.s;
      if (s.activity !== 'dead' && !s.fight && !s.dungeon) {
        if (travelTo(t.x, t.y, true)) G.cam.free = false;
      }
    }
    drag = null;
  });
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, { passive: false });
}

export function zoom(f) {
  G.ts = Math.max(10, Math.min(56, G.ts * f));
}

function showTip(tip, mx, my) {
  const s = G.s;
  if (!s) return;
  const t = screenToTile(mx, my);
  if (!isRevealed(t.x, t.y)) {
    tip.innerHTML = `<b>Unexplored</b><br><span class="dim">(${t.x}, ${t.y}) · click to venture there</span>`;
  } else {
    const b = BIOMES[biomeAt(t.x, t.y)], d = dangerAt(t.x, t.y), maxD = maxDanger(s);
    const p = poiAt(t.x, t.y);
    const dcls = d > maxD + 3 ? 'bad' : d > maxD ? 'warn' : 'ok';
    let html = `<b>${b.name}</b> <span class="dim">(${t.x}, ${t.y})</span><br>Danger <b class="${dcls}">${d}</b>`;
    if (p) {
      const done = POIS[p].oneShot && s.visited.has(key(t.x, t.y));
      html += `<br>${POIS[p].icon} ${esc(poiName(p, t.x, t.y))}${done ? ' <span class="dim">(done)</span>' : ''}`;
    }
    tip.innerHTML = html;
  }
  tip.hidden = false;
  tip.style.left = Math.min(mx + 14, W - 200) + 'px';
  tip.style.top = Math.min(my + 14, H - 80) + 'px';
}
