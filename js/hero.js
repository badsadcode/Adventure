// Hero stats, experience and levelling.

import { log, toast, float, stepsFor } from './state.js';
import { SLOTS, itemStats } from './items.js';

export const ATTRS = {
  str:  { name: 'Strength',  icon: '💪', desc: '+2.5 Attack' },
  vit:  { name: 'Vitality',  icon: '❤️', desc: '+14 Max HP' },
  grit: { name: 'Grit',      icon: '🪨', desc: '+2 Defense' },
  dex:  { name: 'Dexterity', icon: '🎯', desc: '+0.5% crit, +0.35% haste, +0.25% dodge' },
  luck: { name: 'Luck',      icon: '🍀', desc: '+3% gold find, +2.5% magic find' },
};

const AUTO_PATTERNS = {
  balanced: ['str', 'vit', 'grit', 'str', 'vit', 'dex', 'luck'],
  brute: ['str', 'str', 'vit', 'dex'],
  tank: ['vit', 'grit', 'vit', 'str'],
  lucky: ['luck', 'str', 'vit'],
};

export const xpNeed = (L) => Math.floor(40 * Math.pow(L, 1.7));
export const potionCost = (L) => 8 + 3 * L;

const TITLES = [[1, 'Wanderer'], [5, 'Adventurer'], [10, 'Pathfinder'], [15, 'Veteran'], [20, 'Hero'], [30, 'Champion'], [40, 'Legend'], [55, 'Myth'], [75, 'Demigod'], [100, 'Cartographer of Infinity']];
export const titleFor = (L) => TITLES.filter(([l]) => L >= l).pop()[1];

/** Percent-style stats: atk/def/maxHp multiply, everything else adds percentage points. */
function applyPct(st, stat, pct) {
  if (stat === 'atk' || stat === 'def' || stat === 'maxHp') st[stat] *= 1 + pct / 100;
  else st[stat] = (st[stat] || 0) + pct;
}

export function calcStats(s) {
  const h = s.hero, L = h.level, a = h.attr;
  const st = {
    maxHp: 80 + 12 * L + a.vit * 14,
    atk: 8 + 2 * L + a.str * 2.5,
    def: 3 + L + a.grit * 2,
    crit: 5 + a.dex * 0.5,
    critDmg: 150,
    haste: a.dex * 0.35,
    dodge: a.dex * 0.25,
    lifesteal: 0,
    gold: a.luck * 3,
    magic: a.luck * 2.5,
    xp: 0,
    regen: 0.5 + L * 0.1,
    vision: 3,
  };
  for (const slot of SLOTS) {
    const it = h.equip[slot];
    if (!it) continue;
    for (const [k, v] of Object.entries(itemStats(it))) {
      if (k === 'hp') st.maxHp += v; else st[k] += v;
    }
  }
  for (const [k, v] of Object.entries(s.wonderBonus)) applyPct(st, k, v);
  for (const b of s.buffs) applyPct(st, b.stat, b.pct);
  st.crit = Math.min(st.crit, 75);
  st.dodge = Math.min(st.dodge, 50);
  st.haste = Math.min(st.haste, 75);
  st.vision = Math.min(Math.floor(st.vision), 7);
  st.maxHp = Math.max(1, Math.round(st.maxHp));
  st.atk = Math.max(1, st.atk);
  st.def = Math.max(0, st.def);
  return st;
}

export function spendPoint(s, attr) {
  if (s.hero.points <= 0 || !ATTRS[attr]) return;
  s.hero.points--;
  s.hero.attr[attr]++;
}

export function autoSpend(s, pattern = s.settings.autoSkill) {
  const pat = AUTO_PATTERNS[pattern];
  if (!pat) return;
  while (s.hero.points > 0) {
    spendPoint(s, pat[s.hero.autoIdx % pat.length]);
    s.hero.autoIdx++;
  }
}

/** Returns the XP actually gained (after bonuses). */
export function gainXp(s, base) {
  const h = s.hero;
  const amt = Math.max(1, Math.round(base * (1 + calcStats(s).xp / 100)));
  h.xp += amt;
  while (h.xp >= xpNeed(h.level)) {
    h.xp -= xpNeed(h.level);
    h.level++;
    h.points += 3;
    autoSpend(s);
    h.hp = calcStats(s).maxHp;
    log('⭐', `<b>Level ${h.level}!</b> ${h.level % 5 === 0 ? `You are now known as a <b>${titleFor(h.level)}</b>.` : 'You feel slightly more heroic.'}`, { hi: true });
    toast(`⭐ Level ${h.level}!`, 'lvl');
    float('LEVEL UP!', '#ffd23f', -1);
  }
  return amt;
}

export function addBuff(s, { name, icon, stat, pct, minutes }) {
  s.buffs = s.buffs.filter((b) => b.name !== name);
  s.buffs.push({ name, icon, stat, pct, until: s.stepCount + stepsFor(minutes) });
}

