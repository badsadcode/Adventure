// The simulation. step() advances the world by one tick (STEP_MS of game time).
// The exact same code runs live and during offline catch-up, so whatever the hero
// does while you're away is "real" — just fast-forwarded.

import { G, log, toast, float, esc } from './state.js';
import { BIOMES, POIS, biomeAt, poiAt, dangerAt, reveal, isRevealed, poiName, bossNameAt, dist } from './world.js';
import { calcStats, gainXp, potionCost } from './hero.js';
import { makeMonster } from './monsters.js';
import { genItem, score, itemValue, RARITIES } from './items.js';
import { createEncounter } from './encounters.js';
import { hashStr, seeded, ri, pick } from './rng.js';

export const key = (x, y) => x + ',' + y;
const unkey = (k) => k.split(',').map(Number);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Highest danger level auto-explore is willing to walk into. */
export function maxDanger(s) {
  return Math.max(2, s.hero.level + s.settings.risk - (s.hero.level < s.caution ? 2 : 0));
}

function poiOk(type, danger, maxD) {
  if (type === 'lair' || type === 'dungeon') return danger + 1 <= maxD;
  return danger <= maxD + 1;
}

// =====================================================================
// Main tick
// =====================================================================
export function step() {
  const s = G.s, h = s.hero;
  s.stepCount++;
  if (s.buffs.length) {
    const expired = s.buffs.filter((b) => b.until <= s.stepCount);
    if (expired.length) {
      s.buffs = s.buffs.filter((b) => b.until > s.stepCount);
      expired.forEach((b) => log(b.icon, `${b.name} has worn off.`));
    }
  }
  const st = calcStats(s);
  h.hp = Math.min(h.hp, st.maxHp);

  if (s.activity === 'dead') {
    if (--s.deadT <= 0) respawn(st);
    return;
  }
  if (s.fight) { combatRound(st); return; }

  if (h.hp < st.maxHp) h.hp = Math.min(st.maxHp, h.hp + st.regen);

  if (s.activity === 'rest') {
    h.hp = Math.min(st.maxHp, h.hp + st.maxHp * 0.035 + 1);
    if (!s.dungeon && Math.random() < 0.01) { log('😱', 'Your nap was rudely interrupted!'); wildFight(biomeAt(h.x, h.y)); return; }
    if (h.hp >= st.maxHp * 0.97) s.activity = 'walk';
    return;
  }
  if (h.hp < (st.maxHp * s.settings.restAt) / 100) {
    if (poiAt(h.x, h.y) === 'town') h.hp = st.maxHp;
    else { s.activity = 'rest'; return; }
  }
  if (s.dungeon) { advanceDungeon(st); return; }
  moveStep(st);
}

// =====================================================================
// Movement & pathfinding
// =====================================================================
function moveStep(st) {
  const s = G.s, h = s.hero;
  if (!s.path.length) {
    s.manual = false;
    if (s.auto) chooseTarget(st);
    if (!s.path.length) { s.activity = 'idle'; return; }
  }
  s.activity = 'walk';
  const next = s.path[0];
  s.moveProg = (s.moveProg || 0) + 1;
  if (s.moveProg < BIOMES[biomeAt(next.x, next.y)].cost) return;
  s.moveProg = 0;
  s.path.shift();
  if (!G.fast) G.moveAnim = { fx: h.x, fy: h.y, t: performance.now() };
  h.x = next.x; h.y = next.y;
  enterTile(st);
}

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(n) {
    const a = this.a; a.push(n);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

/**
 * Generic Dijkstra / A*. `goal(x, y, g)` returns {score, kind} for acceptable targets;
 * the lowest score wins. `h` is an optional A* heuristic.
 */
function search(sx, sy, o) {
  const best = new Map(), parent = new Map(), heap = new Heap(), seen = [];
  best.set(key(sx, sy), 0);
  heap.push([o.h ? o.h(sx, sy) : 0, 0, sx, sy]);
  let found = null, bestScore = Infinity, n = 0;
  while (heap.size) {
    const [f, g, x, y] = heap.pop();
    const k = key(x, y);
    if (g > best.get(k)) continue;
    if (f >= bestScore || ++n > o.maxNodes) break;
    seen.push([x, y, g]);
    const res = o.goal(x, y, g);
    if (res && res.score < bestScore) { bestScore = res.score; found = { x, y, kind: res.kind }; }
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (o.revealedOnly && !isRevealed(nx, ny)) continue;
      if (o.maxDanger && dangerAt(nx, ny) > o.maxDanger) continue;
      const ng = g + BIOMES[biomeAt(nx, ny)].cost, nk = key(nx, ny);
      if (ng < (best.get(nk) ?? Infinity)) {
        best.set(nk, ng); parent.set(nk, k);
        heap.push([ng + (o.h ? o.h(nx, ny) : 0), ng, nx, ny]);
      }
    }
  }
  return { found, parent, seen };
}

function buildPath(parent, sx, sy, tx, ty) {
  const path = [], sk = key(sx, sy);
  let k = key(tx, ty);
  while (k !== sk) {
    const [x, y] = unkey(k);
    path.push({ x, y });
    k = parent.get(k);
    if (k === undefined) return [];
  }
  return path.reverse();
}

const isFrontier = (x, y) => DIRS.some(([dx, dy]) => !isRevealed(x + dx, y + dy));

function chooseTarget() {
  const s = G.s, h = s.hero;
  const maxD = maxDanger(s);
  const needTown = s.inv.length >= s.invCap - 3 ||
    (h.potions < Math.ceil(s.settings.potions / 2) && h.gold >= potionCost(h.level) * 2);
  const { found, parent, seen } = search(h.x, h.y, {
    revealedOnly: true, maxNodes: 8000, maxDanger: maxD + 1,
    goal: (x, y, g) => {
      if (g === 0) return null;
      const p = poiAt(x, y);
      if (p === 'town') { if (needTown) return { score: g - 4, kind: 'town' }; }
      else if (p && p !== 'camp') {
        const k = key(x, y);
        const d = dangerAt(x, y);
        if (!s.visited.has(k) && !(s.avoid[k] > h.level) && poiOk(p, d, maxD)) return { score: g + Math.max(0, maxD - 4 - d) * 2, kind: p };
      }
      // Prefer frontiers near our danger limit: push outward instead of mapping every safe corner.
      const d = dangerAt(x, y);
      if (d <= maxD && isFrontier(x, y)) return { score: g + 6 + Math.max(0, maxD - 1 - d) * 5, kind: 'frontier' };
      return null;
    },
  });
  if (found) {
    s.path = buildPath(parent, h.x, h.y, found.x, found.y);
    s.target = found;
    return;
  }
  // The known world is bigger than our search budget: set off on an expedition toward
  // the edge of our comfort zone, in a random direction.
  const reach = Math.max(dist(h.x, h.y) + 10, (maxD - 2) * 5);
  for (let tries = 0; tries < 3; tries++) {
    const a = Math.random() * Math.PI * 2;
    const tx = Math.round(Math.cos(a) * reach), ty = Math.round(Math.sin(a) * reach);
    if (dangerAt(tx, ty) <= maxD && !isRevealed(tx, ty) && travelTo(tx, ty, false)) { s.target.kind = 'expedition'; return; }
  }
  // Nothing new within our comfort zone: wander around grinding, or flee to a town.
  let options = seen.filter(([x, y, g]) => g >= 3 && dangerAt(x, y) <= maxD);
  if (!options.length) options = seen.filter(([, , g]) => g >= 3);
  if (options.length) {
    const [x, y] = pick(options);
    s.path = buildPath(parent, h.x, h.y, x, y);
    s.target = { x, y, kind: 'wander' };
    return;
  }
  // Truly stuck (e.g. dropped somewhere awful by a portal): head home, or just pick a direction.
  const t = nearestTown(h.x, h.y);
  if (!(t && (t.x !== h.x || t.y !== h.y) && travelTo(t.x, t.y, false))) travelTo(h.x + ri(-8, 8), h.y + ri(-8, 8), false);
}

/** Path to any tile (fog included). Returns true on success. */
export function travelTo(tx, ty, manual = true) {
  const s = G.s, h = s.hero;
  if (tx === h.x && ty === h.y) return false;
  const { found, parent } = search(h.x, h.y, {
    maxNodes: 40000,
    h: (x, y) => Math.abs(x - tx) + Math.abs(y - ty),
    goal: (x, y, g) => (x === tx && y === ty ? { score: g, kind: 'manual' } : null),
  });
  if (!found) return false;
  s.path = buildPath(parent, h.x, h.y, tx, ty);
  s.target = { x: tx, y: ty, kind: manual ? 'manual' : 'town' };
  s.manual = manual;
  if (s.activity === 'idle' || s.activity === 'rest') s.activity = 'walk';
  return true;
}

export function nearestTown(x, y) {
  let best = null, bd = Infinity;
  for (const t of G.s.towns) {
    const d = Math.abs(t.x - x) + Math.abs(t.y - y);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

// =====================================================================
// Tiles & points of interest
// =====================================================================
function enterTile(st) {
  const s = G.s, h = s.hero;
  s.stats.tiles += reveal(h.x, h.y, st.vision);
  const d = Math.floor(dist(h.x, h.y));
  if (d > s.stats.maxDist) {
    if (Math.floor(d / 25) > Math.floor(s.stats.maxDist / 25))
      log('🧭', `New record! You are <b>${Math.floor(d / 25) * 25} leagues</b> from home. Mum would be worried.`, { hi: true });
    s.stats.maxDist = d;
  }
  const p = poiAt(h.x, h.y);
  if (p) {
    const k = key(h.x, h.y);
    if (!POIS[p].oneShot || !s.visited.has(k)) { interact(p, k, st); return; }
  }
  if (Math.random() < BIOMES[biomeAt(h.x, h.y)].enc) wildFight(biomeAt(h.x, h.y));
}

function interact(p, k, st) {
  const s = G.s, h = s.hero;
  const danger = dangerAt(h.x, h.y);
  const reluctant = !s.manual && (s.avoid[k] > h.level || !poiOk(p, danger, maxDanger(s)));
  switch (p) {
    case 'town': townVisit(k, st); break;
    case 'camp':
      if (h.hp < st.maxHp) { h.hp = st.maxHp; float('🔥 rested', '#ffb347', -0.5); }
      break;
    case 'chest': openChest(k, st); break;
    case 'event':
      s.visited.add(k);
      createEncounter(h.x, h.y, danger);
      break;
    case 'lair': {
      if (reluctant) break;
      const boss = makeMonster(danger, biomeAt(h.x, h.y), { boss: true, bossName: bossNameAt(h.x, h.y) });
      log('💀', `You storm the <b>${poiName('lair', h.x, h.y)}</b>!`, { hi: true });
      startFight([boss], 'lair', k);
      break;
    }
    case 'dungeon': if (!reluctant) enterDungeon(k, danger); break;
    case 'wonder': visitWonder(k); break;
  }
}

function openChest(k, st) {
  const s = G.s, h = s.hero;
  s.visited.add(k);
  s.stats.chests++;
  const lvl = dangerAt(h.x, h.y);
  const gold = grantGold(10 + lvl * 6);
  const name = poiName('chest', h.x, h.y);
  log('📦', `Looted a ${name.toLowerCase()}: ${gold} gold.`);
  float(`+${gold}g`, '#f2c14e', -0.5);
  const n = Math.random() < 0.35 ? 2 : 1;
  for (let i = 0; i < n; i++) addLoot(genItem(lvl, { magic: st.magic, bonus: 0.3 }), `in a ${name.toLowerCase()}`);
}

const WONDER_BONUS = [['atk', 2], ['def', 2], ['maxHp', 2], ['xp', 4], ['gold', 4], ['magic', 4], ['crit', 1]];
function visitWonder(k) {
  const s = G.s, h = s.hero;
  s.visited.add(k);
  const [stat, amt] = pick(WONDER_BONUS);
  s.wonderBonus[stat] = (s.wonderBonus[stat] || 0) + amt;
  const name = poiName('wonder', h.x, h.y);
  s.wonders.push({ name, x: h.x, y: h.y, stat, amt });
  log('✨', `You behold <b>${name}</b>. Deeply moved, you gain a permanent <b>+${amt}% ${statLabel(stat)}</b>.`, { hi: true });
  toast(`✨ Wonder discovered: ${name}`, 'wonder');
  gainXp(s, 30 * h.level);
}
export const statLabel = (k) => ({ atk: 'Attack', def: 'Defense', maxHp: 'Max HP', xp: 'XP', gold: 'Gold Find', magic: 'Magic Find', crit: 'Crit' }[k] || k);

export function townVisit(k, st) {
  const s = G.s, h = s.hero;
  const [x, y] = unkey(k);
  let t = s.towns.find((t) => t.key === k);
  if (!t) {
    t = { key: k, x, y, name: poiName('town', x, y) };
    s.towns.push(t);
    log('🏰', `Discovered the town of <b>${t.name}</b>. The locals seem only mildly suspicious of you.`, { hi: true });
  }
  h.hp = st.maxHp;
  const thr = s.settings.autoSell;
  if (thr >= 0) {
    let total = 0, n = 0;
    s.inv = s.inv.filter((it) => {
      if (!it.locked && it.rarity <= thr) { total += itemValue(it); n++; return false; }
      return true;
    });
    if (n) { h.gold += total; log('💰', `Sold ${n} item${n > 1 ? 's' : ''} in ${t.name} for ${total} gold.`); }
  }
  const want = s.settings.potions - h.potions;
  if (want > 0) {
    const c = potionCost(h.level), can = Math.min(want, Math.floor(h.gold / c));
    if (can > 0) { h.gold -= can * c; h.potions += can; }
  }
}

// =====================================================================
// Loot & gold
// =====================================================================
export function grantGold(base) {
  const s = G.s;
  const g = Math.max(1, Math.round(base * (1 + calcStats(s).gold / 100)));
  s.hero.gold += g;
  s.stats.goldEarned += g;
  return g;
}

export function addLoot(it, source = '') {
  const s = G.s, h = s.hero;
  s.stats.found[it.rarity]++;
  if (it.rarity >= 2) log(it.rarity >= 4 ? '🌟' : '🎁', `Found <b class="r${it.rarity}">${esc(it.name)}</b> (${RARITIES[it.rarity].name})${source ? ' ' + source : ''}.`, { hi: it.rarity >= 3 });
  if (it.rarity >= 3) toast(`${RARITIES[it.rarity].name}: ${it.name}`, `r${it.rarity}`);
  if (!G.fast && it.rarity >= 2) float(RARITIES[it.rarity].name + '!', ['#ccc', '#5ee35e', '#4da6ff', '#c061ff', '#ff9d2e', '#ff4d6d'][it.rarity], -1);
  if (s.settings.autoEquip) {
    const cur = h.equip[it.slot];
    if (!cur || score(it) > score(cur) * 1.02) {
      h.equip[it.slot] = it;
      if (cur) putInBag(cur);
      return;
    }
  }
  putInBag(it);
}

function putInBag(it) {
  const s = G.s;
  s.inv.push(it);
  if (s.inv.length <= s.invCap) return;
  // Bag overflow: scrap the least valuable unlocked thing for a bit of gold.
  let worst = -1, wv = Infinity;
  s.inv.forEach((x, i) => {
    const v = x.locked ? Infinity : x.rarity * 1e6 + itemValue(x);
    if (v < wv) { wv = v; worst = i; }
  });
  if (worst >= 0) {
    const [x] = s.inv.splice(worst, 1);
    s.hero.gold += Math.floor(itemValue(x) * 0.4);
  }
}

// =====================================================================
// Combat
// =====================================================================
function wildFight(biome) {
  const h = G.s.hero;
  const base = dangerAt(h.x, h.y);
  const n = Math.random() < 0.15 ? 2 : 1;
  const mons = [];
  for (let i = 0; i < n; i++) mons.push(makeMonster(Math.max(1, base + ri(-1, 1)), biome, { elite: Math.random() < 0.06 }));
  startFight(mons, 'wild');
}

export function startFight(mons, ctx, poi = null) {
  const s = G.s;
  s.fight = { cur: mons[0], queue: mons.slice(1), ctx, poi, round: 0, lines: [] };
  s.activity = 'fight';
  if (mons[0].elite) log('⚠️', `An <b>${mons[0].name}</b> (Lv ${mons[0].level}) blocks your path!`);
}

const calcDmg = (atk, def) => Math.max(1, ((atk * atk) / (atk + def)) * (0.85 + Math.random() * 0.3));
function fightLine(f, text) { f.lines.push(text); if (f.lines.length > 5) f.lines.shift(); }

function combatRound(st) {
  const s = G.s, h = s.hero, f = s.fight, m = f.cur;
  f.round++;
  if (h.hp < st.maxHp * 0.3 && h.potions > 0) {
    h.potions--;
    const amt = Math.round(st.maxHp * 0.4);
    h.hp = Math.min(st.maxHp, h.hp + amt);
    s.stats.potions++;
    fightLine(f, `🧪 You chug a potion (+${amt} HP)`);
    float(`+${amt}`, '#5f5', -0.3);
  }
  const swings = 1 + (Math.random() * 100 < st.haste ? 1 : 0);
  for (let i = 0; i < swings && m.hp > 0; i++) {
    let dmg = calcDmg(st.atk, m.def);
    const crit = Math.random() * 100 < st.crit;
    if (crit) dmg *= st.critDmg / 100;
    dmg = Math.round(dmg);
    m.hp -= dmg;
    if (st.lifesteal) h.hp = Math.min(st.maxHp, h.hp + (dmg * st.lifesteal) / 100);
    fightLine(f, crit ? `💥 CRIT! You hit for ${dmg}` : `🗡️ You hit for ${dmg}${i ? ' (haste!)' : ''}`);
    float(crit ? `${dmg}!` : `${dmg}`, crit ? '#ffd23f' : '#ffffff', -0.6);
  }
  if (m.hp <= 0) {
    killMonster(m, st);
    f.cur = f.queue.shift();
    if (!f.cur) endFight(true);
    return;
  }
  if (Math.random() * 100 < st.dodge) {
    fightLine(f, `💨 You dodge the ${m.name}`);
    float('dodge', '#8cf', 0.2);
  } else {
    let dmg = calcDmg(m.atk, st.def);
    if (Math.random() < 0.08) dmg *= 1.5;
    dmg = Math.round(dmg);
    h.hp -= dmg;
    fightLine(f, `🩸 ${m.name} hits you for ${dmg}`);
    float(`-${dmg}`, '#ff5c5c', 0.2);
  }
  if (h.hp <= 0) { h.hp = 0; die(); return; }
  if (f.round > 70) {
    if (m.boss) {
      log('🏳️', `The fight with ${m.name} drags on forever. You make a tactical retreat.`);
      if (f.poi) s.avoid[f.poi] = h.level + 1;
      if (s.dungeon) { s.avoid[s.dungeon.key] = h.level + 1; s.dungeon = null; }
      s.fight = null; s.activity = 'walk';
    } else {
      fightLine(f, `${m.name} gets bored and wanders off.`);
      f.cur = f.queue.shift();
      f.round = 0;
      if (!f.cur) endFight(false);
    }
  }
}

/** Fighting things far below your level teaches you very little. */
export function xpFactor(heroLvl, monLvl) {
  const d = monLvl - heroLvl;
  return d >= 0 ? 1 + Math.min(d, 5) * 0.1 : Math.max(0.05, 1 + d * 0.15);
}

function killMonster(m, st) {
  const s = G.s, f = s.fight;
  s.stats.kills++;
  if (m.boss) s.stats.bosses++;
  const xp = gainXp(s, m.xp * xpFactor(s.hero.level, m.level)), gold = grantGold(m.gold);
  fightLine(f, `☠️ ${m.name} defeated! +${xp} XP, +${gold}g`);
  if (m.boss) log('🏆', `Defeated <b>${m.name}</b>! +${xp} XP, +${gold} gold.`, { hi: true });
  else if (m.elite) log('⚔️', `Defeated ${m.name}. +${xp} XP.`);
  const dropChance = m.boss ? 1 : m.elite ? 0.6 : 0.14;
  if (Math.random() < dropChance) {
    const n = m.boss ? 2 : 1;
    for (let i = 0; i < n; i++) addLoot(genItem(m.level, { magic: st.magic, bonus: m.boss ? 1 : m.elite ? 0.3 : 0 }), `from ${m.name}`);
  }
}

function endFight(won) {
  const s = G.s, f = s.fight;
  s.fight = null;
  s.activity = 'walk';
  if (!won) return;
  if (f.ctx === 'lair') {
    s.visited.add(f.poi);
    const [x, y] = unkey(f.poi);
    const gold = grantGold(30 + dangerAt(x, y) * 10);
    log('💀', `The ${poiName('lair', x, y)} is cleared. You find ${gold} gold under a suspicious pile of bones.`);
  } else if (f.ctx === 'dungeon' && s.dungeon) {
    s.dungeon.floor++;
    if (Math.random() < 0.3) addLoot(genItem(s.dungeon.level, { magic: calcStats(s).magic, bonus: 0.4 }), 'in a dusty alcove');
  }
}

function die() {
  const s = G.s, h = s.hero, f = s.fight;
  s.stats.deaths++;
  const lost = Math.floor(h.gold * 0.1);
  h.gold -= lost;
  log('💀', `<b>${esc(h.name)} was defeated by ${f.cur.name}</b>. Lost ${lost} gold and some dignity.`, { hi: true });
  toast(`💀 Defeated by ${f.cur.name}`, 'death');
  if (f.poi) s.avoid[f.poi] = h.level + 2;
  if (s.dungeon) s.avoid[s.dungeon.key] = h.level + 2;
  s.caution = h.level + 1;
  s.fight = null; s.dungeon = null; s.path = []; s.manual = false;
  s.activity = 'dead';
  s.deadT = 10;
}

function respawn(st) {
  const s = G.s, h = s.hero;
  const t = nearestTown(h.x, h.y) || { x: 0, y: 0, name: 'home' };
  h.x = t.x; h.y = t.y;
  h.hp = st.maxHp;
  s.activity = 'walk';
  G.moveAnim = null;
  reveal(h.x, h.y, st.vision);
  log('⛪', `You wake up in ${t.name}. A local priest sends you an invoice.`);
}

// =====================================================================
// Dungeons: a series of fights on one tile, boss on the last floor.
// =====================================================================
function enterDungeon(k, danger) {
  const s = G.s, h = s.hero;
  const r = seeded(hashStr(k) + s.seed);
  s.dungeon = { key: k, name: poiName('dungeon', h.x, h.y), level: danger, floor: 1, floors: 3 + Math.floor(r() * 3) };
  log('🕳️', `You descend into <b>${s.dungeon.name}</b> (${s.dungeon.floors} floors).`);
}

function advanceDungeon(st) {
  const s = G.s, d = s.dungeon;
  if (d.floor > d.floors) {
    s.visited.add(d.key);
    s.stats.dungeons++;
    const gold = grantGold(50 + d.level * 15);
    log('🏆', `Cleared <b>${d.name}</b>! +${gold} gold.`, { hi: true });
    toast(`🏆 Dungeon cleared: ${d.name}`, 'wonder');
    const n = 2 + (Math.random() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) addLoot(genItem(d.level + 1, { magic: st.magic, bonus: 0.9 }), `in the treasure room`);
    s.dungeon = null;
    return;
  }
  const lvl = d.level + Math.floor(d.floor / 3);
  const last = d.floor === d.floors;
  const mons = [];
  const n = last ? ri(0, 1) : ri(1, 3);
  for (let i = 0; i < n; i++) mons.push(makeMonster(lvl, 'dungeon', { elite: Math.random() < 0.15 }));
  if (last) mons.push(makeMonster(d.level + 1, 'dungeon', { boss: true }));
  startFight(mons, 'dungeon');
}
