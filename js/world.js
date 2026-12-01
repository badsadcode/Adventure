// The infinite world: terrain, points of interest, danger, fog of war, and place names.
// Everything here is a pure function of (x, y, seed), cached per 16x16 chunk.

import { hash2, seeded, pick } from './rng.js';
import { G } from './state.js';

export const CHUNK = 16;

export const BIOMES = {
  deep:     { name: 'Deep Sea',  color: [29, 59, 110],   cost: 3, danger: 1, enc: 0.05, water: true },
  shallow:  { name: 'Shallows',  color: [47, 95, 158],   cost: 2, danger: 0, enc: 0.04, water: true },
  beach:    { name: 'Beach',     color: [216, 199, 138], cost: 1, danger: 0, enc: 0.04 },
  plains:   { name: 'Plains',    color: [127, 176, 90],  cost: 1, danger: 0, enc: 0.05 },
  forest:   { name: 'Forest',    color: [63, 125, 58],   cost: 1, danger: 0, enc: 0.07 },
  hills:    { name: 'Hills',     color: [140, 155, 90],  cost: 2, danger: 1, enc: 0.06 },
  mountain: { name: 'Mountains', color: [125, 116, 104], cost: 2, danger: 1, enc: 0.06 },
  peak:     { name: 'Peaks',     color: [228, 234, 240], cost: 3, danger: 2, enc: 0.05 },
  desert:   { name: 'Desert',    color: [224, 184, 106], cost: 1, danger: 1, enc: 0.05 },
  snow:     { name: 'Tundra',    color: [200, 214, 222], cost: 1, danger: 1, enc: 0.05 },
  swamp:    { name: 'Swamp',     color: [85, 104, 74],   cost: 2, danger: 1, enc: 0.08 },
};

export const POIS = {
  town:    { icon: '🏰', name: 'Town',          oneShot: false },
  camp:    { icon: '🔥', name: 'Campsite',      oneShot: false },
  chest:   { icon: '📦', name: 'Treasure',      oneShot: true },
  event:   { icon: '❔', name: 'Something odd', oneShot: true },
  lair:    { icon: '💀', name: 'Monster lair',  oneShot: true },
  dungeon: { icon: '🕳️', name: 'Dungeon',       oneShot: true },
  wonder:  { icon: '✨', name: 'Wonder',        oneShot: true },
};

// Chance per land tile (checked in this order).
const POI_RATES = [
  ['wonder', 0.0004], ['town', 0.0013], ['dungeon', 0.0013], ['lair', 0.002],
  ['camp', 0.002], ['chest', 0.004], ['event', 0.0022],
];

// ---------- noise ----------
const smooth = (t) => t * t * (3 - 2 * t);
function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, seed, oct) {
  let s = 0, amp = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f, y * f, seed + i * 101);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return s / norm;
}
const stretch = (v) => Math.min(1, Math.max(0, (v - 0.5) * 1.9 + 0.5));

function computeBiome(x, y, seed) {
  let e = stretch(fbm(x / 38, y / 38, seed, 4));
  const d = Math.sqrt(x * x + y * y);
  if (d < 10) e += (0.5 - e) * (1 - d / 10); // guarantee a friendly start
  const t = stretch(fbm(x / 70 + 500, y / 70 - 300, seed + 1000, 3));
  const m = stretch(fbm(x / 45 - 200, y / 45 + 700, seed + 2000, 3));
  if (e < 0.28) return 'deep';
  if (e < 0.36) return 'shallow';
  if (e < 0.395) return 'beach';
  if (e > 0.83) return 'peak';
  if (e > 0.73) return 'mountain';
  if (t < 0.3) return 'snow';
  if (t > 0.66 && m < 0.42) return 'desert';
  if (m > 0.66 && t > 0.45) return 'swamp';
  if (e > 0.64) return 'hills';
  if (m > 0.5) return 'forest';
  return 'plains';
}

function computePoi(x, y, b, seed) {
  if (x === 0 && y === 0) return 'town';
  if (Math.abs(x) + Math.abs(y) < 3) return null;
  if (BIOMES[b].water) return hash2(x, y, seed + 31) < 0.0015 ? 'chest' : null; // shipwrecks
  const r = hash2(x, y, seed + 17);
  let acc = 0;
  for (const [type, p] of POI_RATES) {
    acc += p;
    if (r < acc) return type;
  }
  return null;
}

// ---------- chunk cache ----------
const cache = new Map();
export const resetWorldCache = () => cache.clear();

function genChunk(cx, cy) {
  const seed = G.s.seed;
  const biome = new Array(256), poi = new Array(256), color = new Array(256);
  for (let ly = 0; ly < CHUNK; ly++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const x = cx * CHUNK + lx, y = cy * CHUNK + ly, i = (ly << 4) | lx;
      const b = computeBiome(x, y, seed);
      biome[i] = b;
      poi[i] = computePoi(x, y, b, seed);
      const sh = 0.93 + hash2(x, y, seed + 7) * 0.14;
      const c = BIOMES[b].color;
      color[i] = `rgb(${(c[0] * sh) | 0},${(c[1] * sh) | 0},${(c[2] * sh) | 0})`;
    }
  }
  return { biome, poi, color };
}

const ckey = (x, y) => Math.floor(x / CHUNK) + ',' + Math.floor(y / CHUNK);
function chunkAt(x, y) {
  const k = ckey(x, y);
  let c = cache.get(k);
  if (!c) {
    if (cache.size > 4000) cache.clear();
    c = genChunk(Math.floor(x / CHUNK), Math.floor(y / CHUNK));
    cache.set(k, c);
  }
  return c;
}
const idx = (x, y) => ((y & 15) << 4) | (x & 15);

export const biomeAt = (x, y) => chunkAt(x, y).biome[idx(x, y)];
export const poiAt = (x, y) => chunkAt(x, y).poi[idx(x, y)];
export const colorAt = (x, y) => chunkAt(x, y).color[idx(x, y)];
export const dist = (x, y) => Math.sqrt(x * x + y * y);
export const dangerAt = (x, y) => {
  const d = dist(x, y);
  return 1 + Math.floor(d / 5) + (d > 12 ? BIOMES[biomeAt(x, y)].danger : 0); // gentle start zone
};

// ---------- fog of war ----------
export function isRevealed(x, y) {
  const r = G.s.revealed.get(ckey(x, y));
  return r ? r[idx(x, y)] === 1 : false;
}

/** Reveal a circle; returns number of newly revealed tiles. */
export function reveal(cx, cy, radius) {
  let n = 0;
  const r2 = radius * radius + radius;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const x = cx + dx, y = cy + dy, k = ckey(x, y);
      let arr = G.s.revealed.get(k);
      if (!arr) { arr = new Uint8Array(256); G.s.revealed.set(k, arr); }
      const i = idx(x, y);
      if (!arr[i]) { arr[i] = 1; n++; }
    }
  }
  return n;
}

// ---------- names ----------
const NA = ['Ash', 'Bel', 'Cor', 'Dun', 'El', 'Fen', 'Gal', 'Hal', 'Ith', 'Jor', 'Kel', 'Lor', 'Mor', 'Nar', 'Os', 'Pel', 'Quel', 'Rav', 'Sil', 'Thar', 'Ul', 'Vel', 'Wyn', 'Yr', 'Zan', 'Brim', 'Grim', 'Mist', 'Stone', 'Frost', 'Bram', 'Cald', 'Dray', 'Eld'];
const NB = ['a', 'e', 'i', 'o', 'u', 'ae', 'ia', 'or', 'en', 'ar', 'ul', 'is'];
const NC = ['dor', 'mir', 'th', 'wen', 'rak', 'nos', 'gard', 'vain', 'mor', 'lis', 'zar', 'dun'];
const TOWN_SUF = ['ford', 'holm', 'wick', 'gate', 'haven', 'mere', 'fall', 'reach', 'stead', 'burg', 'dale', 'crest', 'bridge', 'port', 'well'];
const DUN_ADJ = ['Sunken', 'Forgotten', 'Howling', 'Crooked', 'Flooded', 'Screaming', 'Abandoned', 'Bureaucratic', 'Endless', 'Moldy', 'Whispering', 'Upside-Down'];
const DUN_NOUN = ['Crypt', 'Catacombs', 'Vault', 'Mine', 'Warrens', 'Tomb', 'Labyrinth', 'Cellar', 'Archives', 'Barrow', 'Sewers'];
const W_ADJ = ['Singing', 'Weeping', 'Floating', 'Upside-Down', 'Whispering', 'Shattered', 'Eternal', 'Glowing', 'Humming', 'Suspiciously Large', 'Frozen', 'Laughing', 'Petrified'];
const W_NOUN = ['Monolith', 'Spire', 'Waterfall', 'Tree', 'Arch', 'Skull', 'Obelisk', 'Statue', 'Crater', 'Sock', 'Teapot', 'Lighthouse', 'Throne', 'Bell', 'Rubber Duck'];
export const BOSS_TITLES = ['the Unkillable', 'the Mildly Inconvenient', 'the Devourer', 'the Tax Collector', 'Breaker of Spreadsheets', 'of the Eternal Hunger', 'Owner of Many Teeth', 'the Unpatched', 'the Overdue', 'Who Replies-All', 'the Deprecated', 'the Ever-Buffering', 'the Unscheduled', 'the Loud'];

export function baseName(r) {
  return pick(NA, r) + (r() < 0.6 ? pick(NB, r) + pick(NC, r) : pick(NC, r));
}
const rngAt = (x, y, salt) => seeded(Math.floor(hash2(x, y, G.s.seed + salt) * 4294967296));

export function bossNameAt(x, y) {
  const r = rngAt(x, y, 99);
  return `${baseName(r)} ${pick(BOSS_TITLES, r)}`;
}

export function poiName(type, x, y) {
  const r = rngAt(x, y, 55);
  switch (type) {
    case 'town': return r() < 0.5 ? pick(NA, r) + pick(TOWN_SUF, r) : baseName(r);
    case 'dungeon': return `The ${pick(DUN_ADJ, r)} ${pick(DUN_NOUN, r)}` + (r() < 0.5 ? ` of ${baseName(r)}` : '');
    case 'wonder': return `The ${pick(W_ADJ, r)} ${pick(W_NOUN, r)} of ${baseName(r)}`;
    case 'lair': return `Lair of ${bossNameAt(x, y)}`;
    case 'chest': return BIOMES[biomeAt(x, y)].water ? 'Shipwreck' : 'Treasure cache';
    case 'camp': return 'Abandoned campsite';
    case 'event': return 'Something odd';
    default: return type;
  }
}
