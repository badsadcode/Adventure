// Loot: rarities, slots, affixes, generation, scoring and value.

import { pick } from './rng.js';

export const RARITIES = [
  { name: 'Common',    mult: 1.0,  affix: [0, 1], value: 1 },
  { name: 'Uncommon',  mult: 1.12, affix: [1, 2], value: 2 },
  { name: 'Rare',      mult: 1.25, affix: [2, 3], value: 4 },
  { name: 'Epic',      mult: 1.42, affix: [3, 4], value: 8 },
  { name: 'Legendary', mult: 1.65, affix: [4, 5], value: 16 },
  { name: 'Mythic',    mult: 2.0,  affix: [5, 6], value: 40 },
];

export const SLOTS = ['weapon', 'helm', 'armor', 'gloves', 'boots', 'ring', 'amulet'];
export const SLOT_ICONS = { weapon: '🗡️', helm: '🪖', armor: '🦺', gloves: '🧤', boots: '🥾', ring: '💍', amulet: '📿' };

export const STAT_NAMES = {
  atk: 'Attack', def: 'Defense', hp: 'Max HP', maxHp: 'Max HP', crit: 'Crit %', critDmg: 'Crit Dmg %',
  haste: 'Haste %', dodge: 'Dodge %', lifesteal: 'Lifesteal %', gold: 'Gold Find %',
  magic: 'Magic Find %', xp: 'XP Bonus %', regen: 'Regen/tick', vision: 'Vision',
};

const BASES = {
  weapon: { names: ['Sword', 'Axe', 'Mace', 'Dagger', 'Spear', 'Warhammer', 'Staff', 'Scimitar', 'Katana', 'Club', 'Halberd', 'Flail'], stats: (l) => ({ atk: 4 + l * 1.8 }) },
  helm:   { names: ['Cap', 'Helm', 'Hood', 'Crown', 'Circlet', 'Bascinet', 'Bucket'], stats: (l) => ({ def: 1 + l * 0.45, hp: 5 + l * 2.5 }) },
  armor:  { names: ['Tunic', 'Chainmail', 'Breastplate', 'Robe', 'Brigandine', 'Jerkin', 'Hauberk'], stats: (l) => ({ def: 2 + l * 0.8, hp: 10 + l * 5 }) },
  gloves: { names: ['Gloves', 'Gauntlets', 'Bracers', 'Mitts'], stats: (l) => ({ atk: 1 + l * 0.5, crit: 1 }) },
  boots:  { names: ['Boots', 'Sandals', 'Greaves', 'Sabatons', 'Slippers'], stats: (l) => ({ def: 1 + l * 0.35, dodge: 1.5 }) },
  ring:   { names: ['Ring', 'Band', 'Signet', 'Loop'], stats: (l) => (Math.random() < 0.5 ? { atk: 1 + l * 0.6 } : { crit: 2 + Math.random() * 2 }) },
  amulet: { names: ['Amulet', 'Pendant', 'Talisman', 'Charm', 'Locket'], stats: (l) => ({ hp: 8 + l * 3 }) },
};

// w = weight, v = base value at item level l (before rarity multiplier)
const AFFIX = {
  atk:       { w: 10, v: (l) => 1 + l * 0.55, pre: 'Brutal', suf: 'of Ruin' },
  def:       { w: 10, v: (l) => 1 + l * 0.4, pre: 'Sturdy', suf: 'of the Turtle' },
  hp:        { w: 10, v: (l) => 6 + l * 3, pre: 'Hale', suf: 'of the Bear' },
  crit:      { w: 6, v: () => 1 + Math.random() * 3, pre: 'Keen', suf: 'of Precision' },
  critDmg:   { w: 5, v: () => 8 + Math.random() * 17, pre: 'Savage', suf: 'of Carnage' },
  haste:     { w: 5, v: () => 1 + Math.random() * 4, pre: 'Swift', suf: 'of the Wind' },
  dodge:     { w: 5, v: () => 1 + Math.random() * 2.5, pre: 'Elusive', suf: 'of Shadows' },
  lifesteal: { w: 4, v: () => 0.5 + Math.random() * 2, pre: 'Vampiric', suf: 'of the Leech' },
  gold:      { w: 5, v: () => 5 + Math.random() * 15, pre: 'Gilded', suf: 'of Greed' },
  magic:     { w: 5, v: () => 3 + Math.random() * 10, pre: 'Lucky', suf: 'of Fortune' },
  xp:        { w: 5, v: () => 3 + Math.random() * 8, pre: 'Wise', suf: 'of Learning' },
  regen:     { w: 5, v: (l) => 1 + l * 0.25, pre: 'Troll-Blooded', suf: 'of Mending' },
  vision:    { w: 1, v: () => 1, pre: 'Far-Seeing', suf: 'of the Hawk' },
};

const EPITHETS = ['Off-By-One', 'Null Pointer', 'Merge Conflict', 'Race Condition', 'Hotfix', 'Legacy Code', 'Segfault', 'Deadline', 'Overdue Invoice', 'Spaghetti', 'Heisenbug', 'Rubber Duck', 'Final_v2_REAL', 'Kernel Panic', 'Undefined', 'Technical Debt', 'Works On My Machine', 'Grimfang', 'Dawnbreaker', 'Widowmaker', 'Oathkeeper', 'Excalibur (Replica)', 'Bad Idea', 'Second Opinion', "Noor's Favourite", 'Mr. Sage', 'Coffee Break', 'Processing...', 'Long Weekend'];

const SCORE_W = { atk: 3, def: 2.5, hp: 0.5, crit: 4, critDmg: 1, haste: 4, dodge: 4, lifesteal: 5, gold: 0.5, magic: 0.8, xp: 0.8, regen: 2, vision: 10 };

export function rollRarity(magic = 0, bonus = 0, min = 0) {
  const base = [600, 250, 100, 40, 9, 1.2];
  const w = base.map((v, i) => (i < min ? 0 : i === 0 ? v : v * (1 + magic / 100) * Math.pow(1 + bonus, i)));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return 0;
}

function pickAffixes(n) {
  const keys = Object.keys(AFFIX), out = [];
  while (out.length < n) {
    const pool = keys.filter((k) => !out.includes(k));
    let r = Math.random() * pool.reduce((a, k) => a + AFFIX[k].w, 0);
    for (const k of pool) { r -= AFFIX[k].w; if (r < 0) { out.push(k); break; } }
  }
  return out;
}

const round1 = (v) => Math.round(v * 10) / 10;

export function genItem(ilvl, o = {}) {
  ilvl = Math.max(1, Math.round(ilvl));
  const slot = o.slot || pick(SLOTS);
  const B = BASES[slot];
  const base = pick(B.names);
  const rarity = o.rarity ?? rollRarity(o.magic || 0, o.bonus || 0, o.minRarity || 0);
  const R = RARITIES[rarity];
  const q = 0.9 + Math.random() * 0.2;
  const stats = {};
  for (const [k, v] of Object.entries(B.stats(ilvl))) stats[k] = round1(v * R.mult * q);
  const [lo, hi] = R.affix;
  const affixes = pickAffixes(lo + Math.floor(Math.random() * (hi - lo + 1)));
  for (const k of affixes) {
    const v = k === 'vision' ? 1 : AFFIX[k].v(ilvl) * R.mult * (0.8 + Math.random() * 0.4);
    stats[k] = round1((stats[k] || 0) + v);
  }
  let name;
  if (rarity >= 4) name = `“${pick(EPITHETS)}” ${base}`;
  else {
    name = base;
    if (affixes[0]) name = `${AFFIX[affixes[0]].pre} ${name}`;
    if (affixes[1]) name += ` ${AFFIX[affixes[1]].suf}`;
  }
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    slot, base, name, rarity, ilvl, plus: 0, stats, locked: false,
  };
}

/** Effective stats including blacksmith upgrades (+10% per level). */
export function itemStats(it) {
  const m = 1 + 0.1 * it.plus, out = {};
  for (const [k, v] of Object.entries(it.stats)) out[k] = k === 'vision' ? v : v * m;
  return out;
}

export function score(it) {
  if (!it) return 0;
  let s = 0;
  for (const [k, v] of Object.entries(itemStats(it))) s += v * (SCORE_W[k] || 0);
  return s;
}

export const itemValue = (it) => Math.floor((6 + it.ilvl * 3) * RARITIES[it.rarity].value * (1 + it.plus * 0.3));
export const upgradeCost = (it) => Math.floor((20 + it.ilvl * 6) * Math.pow(1.4, it.plus) * (1 + it.rarity * 0.25));
