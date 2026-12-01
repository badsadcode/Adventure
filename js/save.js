// Game state creation, save/load (localStorage) and export/import.

import { G, SAVE_KEY } from './state.js';
import { genItem } from './items.js';

export function newState(name) {
  const starter = genItem(1, { slot: 'weapon', rarity: 0 });
  starter.name = 'Rusty Sword';
  starter.base = 'Sword';
  return {
    v: 1,
    seed: Math.floor(Math.random() * 2 ** 31),
    created: Date.now(),
    lastStep: Date.now(),
    stepCount: 0,
    hero: {
      name, level: 1, xp: 0, hp: 9999, gold: 25, potions: 3, points: 0, autoIdx: 0,
      attr: { str: 0, vit: 0, grit: 0, dex: 0, luck: 0 },
      x: 0, y: 0,
      equip: { weapon: starter, helm: null, armor: null, gloves: null, boots: null, ring: null, amulet: null },
    },
    inv: [], invCap: 40,
    auto: true, manual: false, path: [], target: null, moveProg: 0,
    activity: 'walk', fight: null, dungeon: null, deadT: 0,
    revealed: new Map(), visited: new Set(), avoid: {}, caution: 0,
    towns: [], wonders: [], wonderBonus: {},
    encounters: [], journal: [], buffs: [], shop: null,
    stats: { kills: 0, deaths: 0, goldEarned: 0, tiles: 0, maxDist: 0, chests: 0, dungeons: 0, bosses: 0, encounters: 0, potions: 0, found: [0, 0, 0, 0, 0, 0] },
    settings: { risk: 2, restAt: 45, potions: 5, autoSell: 1, autoEquip: true, autoSkill: 'off', highlightsOnly: false },
  };
}

// Fog of war: each 16x16 chunk is a Uint8Array(256) of 0/1, packed to 32 bytes -> base64.
function pack(arr) {
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 256; i++) if (arr[i]) bytes[i >> 3] |= 1 << (i & 7);
  return btoa(String.fromCharCode(...bytes));
}
function unpack(b64) {
  const str = atob(b64), arr = new Uint8Array(256);
  for (let i = 0; i < 256; i++) arr[i] = (str.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return arr;
}

export function serialize(s) {
  return JSON.stringify({ ...s, revealed: [...s.revealed].map(([k, a]) => [k, pack(a)]), visited: [...s.visited] });
}

export function deserialize(str) {
  const o = JSON.parse(str);
  const fresh = newState(o.hero?.name || 'Hero');
  const s = { ...fresh, ...o };
  // Fill in any fields added in later versions.
  s.hero = { ...fresh.hero, ...o.hero, attr: { ...fresh.hero.attr, ...o.hero?.attr }, equip: { ...fresh.hero.equip, ...o.hero?.equip } };
  s.stats = { ...fresh.stats, ...o.stats };
  s.settings = { ...fresh.settings, ...o.settings };
  s.revealed = new Map((o.revealed || []).map(([k, b]) => [k, unpack(b)]));
  s.visited = new Set(o.visited || []);
  return s;
}

export function save() {
  if (!G.s) return;
  try { localStorage.setItem(SAVE_KEY, serialize(G.s)); } catch (e) { console.warn('Save failed', e); }
}

export function loadSaved() {
  try {
    const str = localStorage.getItem(SAVE_KEY);
    return str ? deserialize(str) : null;
  } catch (e) {
    console.warn('Load failed', e);
    return null;
  }
}

export const exportSave = () => btoa(unescape(encodeURIComponent(serialize(G.s))));
export const importSave = (code) => deserialize(decodeURIComponent(escape(atob(code.trim()))));
export function wipeSave() { localStorage.removeItem(SAVE_KEY); }
