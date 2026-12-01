// Side panel, tabs, modals, toasts. Panels are re-rendered from scratch as HTML strings
// a few times per second; the DOM is only touched when the string actually changes.

import { G, esc, fmt, fmtDuration, stepsFor } from './state.js';
import { BIOMES, POIS, biomeAt, poiAt, dangerAt, poiName } from './world.js';
import { ATTRS, calcStats, xpNeed, potionCost, titleFor, spendPoint, autoSpend } from './hero.js';
import { RARITIES, SLOTS, SLOT_ICONS, STAT_NAMES, genItem, itemStats, score, itemValue, upgradeCost } from './items.js';
import { encounterView, resolveEncounter } from './encounters.js';
import { travelTo, nearestTown, maxDanger, statLabel, key } from './sim.js';
import { save, exportSave, importSave, wipeSave } from './save.js';
import { hashStr, seeded } from './rng.js';
import { zoom } from './render.js';

const $ = (id) => document.getElementById(id);
let tab = 'hero';
let lastUi = 0;
const lastHtml = {};
let hooks = {};

function setHtml(el, html) {
  if (lastHtml[el.id] !== html) { el.innerHTML = html; lastHtml[el.id] = html; }
}

export function initUI(h) {
  hooks = h;
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) { tab = b.dataset.tab; refresh(); }
  });
  document.body.addEventListener('click', onAction);
  document.body.addEventListener('change', onSetting);
  $('btnAuto').onclick = () => { G.s.auto = !G.s.auto; if (!G.s.auto && !G.s.manual) G.s.path = []; refresh(); };
  $('btnTown').onclick = () => {
    const t = nearestTown(G.s.hero.x, G.s.hero.y);
    if (t && !G.s.fight && !G.s.dungeon && travelTo(t.x, t.y, true)) G.cam.free = false;
  };
  $('btnCenter').onclick = () => { G.cam.free = false; };
  $('btnZoomIn').onclick = () => zoom(1.2);
  $('btnZoomOut').onclick = () => zoom(1 / 1.2);
  $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !G.modalLocked) closeModal(); });
}

export function refresh() { lastUi = 0; }

export function uiTick(now) {
  const s = G.s;
  if (!s) return;
  drainToasts();
  if (now - lastUi < 250) return;
  lastUi = now;
  setHtml($('heroCard'), heroCard(s));
  setHtml($('tabs'), tabsHtml(s));
  setHtml($('tabBody'), TABS[tab].render(s));
  setHtml($('fightPanel'), s.fight ? fightPanel(s) : '');
  $('fightPanel').hidden = !s.fight;
  $('btnAuto').textContent = s.auto ? '🧭 Auto-explore: ON' : '🧭 Auto-explore: OFF';
  $('btnAuto').classList.toggle('on', s.auto);
  const n = s.encounters.length;
  document.title = `${n ? `(${n}❔) ` : ''}${activityIcon(s)} Lv ${s.hero.level} · Endless Wayfarer`;
}

// ---------------------------------------------------------------------
// Hero card (always visible)
// ---------------------------------------------------------------------
function activityIcon(s) {
  if (s.activity === 'dead') return '💀';
  if (s.fight) return '⚔️';
  if (s.dungeon) return '🕳️';
  if (s.activity === 'rest') return '💤';
  if (s.activity === 'idle') return '🧍';
  return '🧭';
}

function activityText(s) {
  const h = s.hero;
  const b = BIOMES[biomeAt(h.x, h.y)].name;
  if (s.activity === 'dead') return 'Recovering from an unfortunate incident...';
  if (s.fight) return `Fighting ${esc(s.fight.cur.name)}${s.dungeon ? ` in ${esc(s.dungeon.name)}` : ''}`;
  if (s.dungeon) return `${esc(s.dungeon.name)} — floor ${Math.min(s.dungeon.floor, s.dungeon.floors)}/${s.dungeon.floors}`;
  if (s.activity === 'rest') return `Resting in the ${b}`;
  if (poiAt(h.x, h.y) === 'town' && !s.path.length) return `Relaxing in ${esc(poiName('town', h.x, h.y))}`;
  if (s.activity === 'idle') return `Waiting in the ${b} (auto-explore is off)`;
  const t = s.target;
  const goal = !t ? 'Wandering' : s.manual ? 'Travelling to your marker' :
    { frontier: 'Exploring', wander: 'Patrolling', expedition: 'On an expedition', town: 'Heading to town', manual: 'Travelling' }[t.kind] ||
    `Heading to ${POIS[t.kind] ? POIS[t.kind].name.toLowerCase() : 'something'}`;
  return `${goal} through the ${b}`;
}

const bar = (cls, v, max, label) =>
  `<div class="bar ${cls}"><div style="width:${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%"></div><span>${label}</span></div>`;

function heroCard(s) {
  const h = s.hero, st = calcStats(s);
  const buffs = s.buffs.map((b) => {
    const left = Math.max(0, Math.ceil(((b.until - s.stepCount) * 700) / 60000));
    return `<span class="chip ${b.pct < 0 ? 'neg' : ''}" title="${esc(b.name)}">${b.icon} ${b.pct > 0 ? '+' : ''}${b.pct}% ${statLabel(b.stat)} · ${left}m</span>`;
  }).join('');
  return `
    <div class="hc-top">
      <div class="hc-name">${esc(h.name)} <span class="dim">the ${titleFor(h.level)}</span></div>
      <div class="hc-lvl">Lv ${h.level}${h.points ? ` <span class="pts" title="Unspent attribute points">+${h.points}</span>` : ''}</div>
    </div>
    ${bar('hp', h.hp, st.maxHp, `❤️ ${Math.ceil(h.hp)} / ${st.maxHp}`)}
    ${bar('xp', h.xp, xpNeed(h.level), `XP ${fmt(h.xp)} / ${fmt(xpNeed(h.level))}`)}
    <div class="hc-row">
      <span title="Gold">💰 ${fmt(h.gold)}</span>
      <span title="Potions">🧪 ${h.potions}</span>
      <span title="Attack">⚔️ ${Math.round(st.atk)}</span>
      <span title="Defense">🛡️ ${Math.round(st.def)}</span>
      <span title="Danger here / your comfort limit">☠️ ${dangerAt(h.x, h.y)}/${maxDanger(s)}</span>
    </div>
    <div class="hc-act">${activityIcon(s)} ${activityText(s)}</div>
    ${buffs ? `<div class="chips">${buffs}</div>` : ''}`;
}

function fightPanel(s) {
  const f = s.fight, m = f.cur, h = s.hero, st = calcStats(s);
  return `
    <div class="fp-head"><span class="fp-icon">${m.icon}</span>
      <div><b class="${m.boss ? 'boss' : m.elite ? 'elite' : ''}">${esc(m.name)}</b> <span class="dim">Lv ${m.level}${f.queue.length ? ` · +${f.queue.length} more` : ''}</span>
      ${bar('mhp', m.hp, m.maxHp, `${Math.max(0, Math.ceil(m.hp))} / ${m.maxHp}`)}</div></div>
    ${bar('hp small', h.hp, st.maxHp, `You: ${Math.ceil(h.hp)} / ${st.maxHp}`)}
    <div class="fp-lines">${f.lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`;
}

// ---------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------
function tabsHtml(s) {
  const n = s.encounters.length;
  const inTown = poiAt(s.hero.x, s.hero.y) === 'town';
  return Object.entries(TABS).map(([id, t]) => {
    let badge = '';
    if (id === 'enc' && n) badge = `<i class="badge">${n}</i>`;
    if (id === 'hero' && s.hero.points) badge = `<i class="badge">${s.hero.points}</i>`;
    if (id === 'town' && inTown) badge = '<i class="badge dot"></i>';
    return `<button data-tab="${id}" class="${tab === id ? 'active' : ''}">${t.label}${badge}</button>`;
  }).join('');
}

function statRows(stats) {
  return Object.entries(stats).map(([k, v]) => {
    const val = ['atk', 'def', 'hp', 'maxHp'].includes(k) ? Math.round(v) : (Math.round(v * 10) / 10);
    return `<span>${v > 0 && k !== 'maxHp' ? '+' : ''}${val} ${STAT_NAMES[k] || k}</span>`;
  }).join('');
}

function itemCard(s, it, actions, compare = true) {
  const R = RARITIES[it.rarity];
  let delta = '';
  if (compare) {
    const cur = s.hero.equip[it.slot];
    const d = score(it) - score(cur);
    if (cur !== it) delta = d > 0.5 ? `<span class="up">▲ ${Math.round(d)}</span>` : d < -0.5 ? `<span class="down">▼ ${Math.round(-d)}</span>` : '<span class="dim">≈</span>';
  }
  return `<div class="item r${it.rarity}">
    <div class="i-head"><span class="i-name">${SLOT_ICONS[it.slot]} ${esc(it.name)}${it.plus ? ` <span class="plus">+${it.plus}</span>` : ''}${it.locked ? ' 🔒' : ''}</span>${delta}</div>
    <div class="i-meta">${R.name} ${it.base} · iLvl ${it.ilvl} · ${itemValue(it)}g</div>
    <div class="i-stats">${statRows(itemStats(it))}</div>
    ${actions ? `<div class="i-acts">${actions}</div>` : ''}
  </div>`;
}

const btn = (act, arg, label, opts = {}) =>
  `<button class="btn ${opts.cls || ''}" data-act="${act}" data-arg="${esc(arg)}" ${opts.disabled ? 'disabled' : ''} ${opts.title ? `title="${esc(opts.title)}"` : ''}>${label}</button>`;

const TABS = {
  hero: { label: 'Hero', render(s) {
    const h = s.hero, st = calcStats(s);
    const statList = [
      ['Max HP', st.maxHp], ['Attack', Math.round(st.atk)], ['Defense', Math.round(st.def)],
      ['Crit', st.crit.toFixed(1) + '%'], ['Crit Dmg', Math.round(st.critDmg) + '%'], ['Haste', st.haste.toFixed(1) + '%'],
      ['Dodge', st.dodge.toFixed(1) + '%'], ['Lifesteal', st.lifesteal.toFixed(1) + '%'], ['Regen', st.regen.toFixed(1) + '/tick'],
      ['Gold Find', '+' + Math.round(st.gold) + '%'], ['Magic Find', '+' + Math.round(st.magic) + '%'], ['XP Bonus', '+' + Math.round(st.xp) + '%'],
      ['Vision', st.vision],
    ].map(([k, v]) => `<div><span class="dim">${k}</span><b>${v}</b></div>`).join('');
    const attrs = Object.entries(ATTRS).map(([k, a]) => `
      <div class="attr"><span>${a.icon} ${a.name} <b>${h.attr[k]}</b></span><span class="dim small">${a.desc}</span>
      <span class="attr-btns">${h.points >= 5 ? btn('attr5', k, '+5', { cls: 'sm ghost' }) : ''}${btn('attr', k, '+', { disabled: !h.points, cls: 'sm' })}</span></div>`).join('');
    const equip = SLOTS.map((slot) => {
      const it = h.equip[slot];
      return it ? itemCard(s, it, btn('unequip', slot, 'Unequip', { cls: 'sm ghost' }) + btn('lock', it.id, it.locked ? 'Unlock' : 'Lock', { cls: 'sm ghost' }), false)
        : `<div class="item empty">${SLOT_ICONS[slot]} <span class="dim">No ${slot}</span></div>`;
    }).join('');
    return `
      <h3>Stats</h3><div class="statgrid">${statList}</div>
      <h3>Attributes ${h.points ? `<span class="pts">${h.points} point${h.points > 1 ? 's' : ''} to spend!</span> ${btn('autoattr', '', 'Auto-assign all', { cls: 'sm ghost' })}` : ''}</h3>
      <div class="attrs">${attrs}</div>
      <h3>Equipment</h3>${equip}`;
  } },

  bag: { label: 'Bag', render(s) {
    const inTown = poiAt(s.hero.x, s.hero.y) === 'town';
    const items = s.inv.slice().sort((a, b) => b.rarity - a.rarity || score(b) - score(a));
    const list = items.map((it) => itemCard(s, it,
      btn('equip', it.id, 'Equip', { cls: 'sm' }) +
      (inTown ? btn('sell', it.id, `Sell ${itemValue(it)}g`, { cls: 'sm ghost', disabled: it.locked })
        : btn('scrap', it.id, `Scrap ${Math.floor(itemValue(it) * 0.4)}g`, { cls: 'sm ghost', disabled: it.locked, title: 'Sell in town for full price' })) +
      btn('lock', it.id, it.locked ? '🔒' : '🔓', { cls: 'sm ghost', title: 'Locked items are never sold or scrapped' }))).join('');
    return `<h3>Bag <span class="dim">${s.inv.length}/${s.invCap}</span></h3>
      <p class="dim small">▲/▼ compares with what you have equipped. ${inTown ? 'You are in town: items sell for full price.' : 'Scrapping gives 40%. Towns pay full price.'}</p>
      ${list || '<p class="dim">Your bag is empty. Go hit something.</p>'}`;
  } },

  enc: { label: 'Encounters', render(s) {
    if (!s.encounters.length) return '<h3>Encounters</h3><p class="dim">Nothing awaits your judgement. Your hero will collect odd situations on the road and leave the decisions to you.</p>';
    return `<h3>Encounters <span class="dim">${s.encounters.length}/12</span></h3>
      <p class="dim small">Your hero met these while you were busy. Older ones expire when the list is full.</p>` +
      s.encounters.slice().reverse().map((e) => {
        const v = encounterView(e);
        const choices = v.choices.map((c, i) => btn('enc', `${e.id}|${i}`, esc(c.label).replace(/\(bad idea\)|\(very bad idea\)/i, '<i>$&</i>'), { disabled: c.can && !c.can(s), cls: 'choice' })).join('');
        return `<div class="enc"><div class="enc-title">${v.icon} ${esc(v.title)} <span class="dim small">Lv ${e.level}</span></div>
          <div class="enc-text">${v.text}</div><div class="enc-choices">${choices}</div></div>`;
      }).join('');
  } },

  town: { label: 'Town', render(s) {
    const h = s.hero;
    if (poiAt(h.x, h.y) !== 'town') {
      const towns = s.towns.map((t) => ({ ...t, d: Math.abs(t.x - h.x) + Math.abs(t.y - h.y) })).sort((a, b) => a.d - b.d);
      return `<h3>Not in a town</h3><p class="dim">Towns heal you, buy your junk, sell potions & gear, and have a blacksmith. Your hero visits them automatically when the bag is full or potions run low.</p>
        <h3>Known towns</h3>${towns.map((t) => `<div class="row"><span>🏰 ${esc(t.name)} <span class="dim small">${t.d} leagues · danger ${dangerAt(t.x, t.y)}</span></span>${btn('travel', `${t.x},${t.y}`, 'Travel', { cls: 'sm', disabled: !!(s.fight || s.dungeon) })}</div>`).join('')}`;
    }
    const t = s.towns.find((t) => t.key === key(h.x, h.y));
    const shop = getShop(s);
    const pc = potionCost(h.level);
    const shopHtml = shop.items.map((it, i) => shop.bought.includes(i) ? '' :
      itemCard(s, it, btn('buy', i, `Buy ${itemValue(it) * 4}g`, { cls: 'sm', disabled: h.gold < itemValue(it) * 4 }))).join('') || '<p class="dim">Sold out. New stock arrives every 30 minutes.</p>';
    const smith = SLOTS.filter((sl) => h.equip[sl]).map((sl) => {
      const it = h.equip[sl], c = upgradeCost(it);
      return `<div class="row"><span>${SLOT_ICONS[sl]} <span class="r${it.rarity}">${esc(it.name)}</span> <span class="plus">+${it.plus}</span></span>${btn('upgrade', sl, `+1 for ${fmt(c)}g`, { cls: 'sm', disabled: h.gold < c })}</div>`;
    }).join('');
    const junk = [0, 1, 2].map((r) => {
      const n = s.inv.filter((it) => !it.locked && it.rarity <= r).length;
      return btn('selljunk', r, `Sell ≤ ${RARITIES[r].name} (${n})`, { cls: 'sm ghost', disabled: !n });
    }).join('');
    return `<h3>🏰 ${esc(t ? t.name : 'Town')}</h3>
      <p class="dim small">The innkeeper patched you up for free. ${s.auto ? 'Auto-explore is ON, so your hero will leave soon — turn it off to linger.' : ''}</p>
      <h3>Apothecary</h3>
      <div class="row"><span>🧪 Health potion (heals 40%) — ${pc}g</span><span>${btn('potion', 1, '+1', { cls: 'sm', disabled: h.gold < pc })}${btn('potion', 5, '+5', { cls: 'sm', disabled: h.gold < pc * 5 })}</span></div>
      <h3>Market</h3><div class="row wrap">${junk}</div>
      <h3>Blacksmith <span class="dim small">+10% item stats per upgrade</span></h3>${smith}
      <h3>Shop</h3>${shopHtml}`;
  } },

  journal: { label: 'Journal', render(s) {
    const only = s.settings.highlightsOnly;
    const entries = s.journal.filter((e) => !only || e.hi).slice(-150).reverse();
    return `<h3>Journal <label class="small dim"><input type="checkbox" data-set="highlightsOnly" ${only ? 'checked' : ''}> highlights only</label></h3>
      <div class="journal">${entries.map((e) => `<div class="j ${e.hi ? 'hi' : ''}"><span class="j-t">${new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span class="j-i">${e.icon}</span><span>${e.text}</span></div>`).join('')}</div>`;
  } },

  atlas: { label: 'Atlas', render(s) {
    const st = s.stats;
    const rows = [
      ['Monsters slain', st.kills], ['Bosses defeated', st.bosses], ['Dungeons cleared', st.dungeons], ['Treasures looted', st.chests],
      ['Encounters resolved', st.encounters], ['Tiles explored', st.tiles], ['Furthest from home', st.maxDist + ' leagues'],
      ['Gold earned', fmt(st.goldEarned)], ['Potions chugged', st.potions], ['Deaths', st.deaths],
      ['Time adventuring', fmtDuration(s.stepCount * 700)],
    ].map(([k, v]) => `<div><span class="dim">${k}</span><b>${v}</b></div>`).join('');
    const found = st.found.map((n, i) => `<span class="r${i}">${RARITIES[i].name}: ${n}</span>`).join(' · ');
    const bonus = Object.entries(s.wonderBonus).map(([k, v]) => `<span class="chip">+${v}% ${statLabel(k)}</span>`).join('');
    const wonders = s.wonders.slice().reverse().map((w) => `<div class="row"><span>✨ ${esc(w.name)}</span><span class="dim small">+${w.amt}% ${statLabel(w.stat)}</span></div>`).join('');
    return `<h3>Chronicle</h3><div class="statgrid">${rows}</div>
      <p class="small">${found}</p>
      <h3>Wonders <span class="dim">${s.wonders.length}</span></h3>
      ${bonus ? `<div class="chips">${bonus}</div>` : ''}
      ${wonders || '<p class="dim">No wonders yet. They are rare ✨ sights that grant permanent bonuses.</p>'}
      <h3>Towns <span class="dim">${s.towns.length}</span></h3>
      <p class="dim small">${s.towns.map((t) => esc(t.name)).join(', ')}</p>`;
  } },

  settings: { label: '⚙️', render(s) {
    const st = s.settings;
    const sel = (k, opts) => `<select data-set="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(st[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<h3>Hero</h3>
      <div class="row"><span>Name</span><input data-set="name" value="${esc(s.hero.name)}" maxlength="24"></div>
      <h3>Autopilot</h3>
      <div class="row"><span>Risk appetite <span class="dim small">(how far above your level auto-explore goes)</span></span>${sel('risk', [[0, 'Cautious (+0)'], [2, 'Normal (+2)'], [4, 'Bold (+4)'], [7, 'Reckless (+7)']])}</div>
      <div class="row"><span>Rest when HP below</span>${sel('restAt', [[30, '30%'], [45, '45%'], [60, '60%'], [75, '75%']])}</div>
      <div class="row"><span>Keep potions stocked</span>${sel('potions', [[0, '0'], [3, '3'], [5, '5'], [10, '10'], [20, '20']])}</div>
      <div class="row"><span>Auto-sell in town</span>${sel('autoSell', [[-1, 'Nothing'], [0, 'Common'], [1, '≤ Uncommon'], [2, '≤ Rare']])}</div>
      <div class="row"><span>Auto-equip upgrades</span><input type="checkbox" data-set="autoEquip" ${st.autoEquip ? 'checked' : ''}></div>
      <div class="row"><span>Auto-spend attribute points</span>${sel('autoSkill', [['off', 'Off (I like choosing)'], ['balanced', 'Balanced'], ['brute', 'Brute'], ['tank', 'Tank'], ['lucky', 'Lucky']])}</div>
      <h3>Save</h3>
      <p class="dim small">Saved automatically in this browser. Export a backup code to move your hero between computers.</p>
      <div class="row wrap">${btn('export', '', 'Export save')}${btn('import', '', 'Import save', { cls: 'ghost' })}${btn('reset', '', 'Start over', { cls: 'ghost danger' })}</div>
      <h3>How to play</h3>
      <div class="help small">
        <p>Your hero explores an endless, procedurally generated world <b>on their own</b>, including while this tab is in the background or closed (up to 10 hours of offline progress).</p>
        <p>Danger rises the further you go from home. Tiles tinted <span class="warn">red</span> are above your comfort limit (level + risk).</p>
        <p><b>Click the map</b> to send the hero somewhere specific. Drag to pan, scroll to zoom.</p>
        <p>Come back between tasks to spend attribute points, sort loot, upgrade gear in towns and decide the fate of queued <b>encounters</b>.</p>
        <p>🏰 town · 🔥 camp · 📦 treasure · ❔ encounter · 💀 boss lair · 🕳️ dungeon · ✨ wonder</p>
        <p class="dim">A Bad Ideas Works production. Where bad ideas receive suspiciously serious engineering.</p>
      </div>`;
  } },
};

function getShop(s) {
  const k = key(s.hero.x, s.hero.y), epoch = Math.floor(s.stepCount / stepsFor(30));
  if (!s.shop || s.shop.key !== k || s.shop.epoch !== epoch) {
    const lvl = Math.max(dangerAt(s.hero.x, s.hero.y) + 1, s.hero.level);
    const r = seeded(hashStr(k) + epoch);
    const items = [];
    for (let i = 0; i < 4; i++) items.push(genItem(lvl, { minRarity: 1, bonus: 0.3 + r() * 0.5 }));
    s.shop = { key: k, epoch, items, bought: [] };
  }
  return s.shop;
}

// ---------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------
function onAction(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const s = G.s, h = s && s.hero, arg = b.dataset.arg;
  const findInv = (id) => s.inv.findIndex((it) => it.id === id);
  switch (b.dataset.act) {
    case 'attr': spendPoint(s, arg); break;
    case 'attr5': for (let i = 0; i < 5; i++) spendPoint(s, arg); break;
    case 'autoattr': autoSpend(s, s.settings.autoSkill === 'off' ? 'balanced' : s.settings.autoSkill); break;
    case 'equip': {
      const i = findInv(arg); if (i < 0) break;
      const it = s.inv[i], cur = h.equip[it.slot];
      h.equip[it.slot] = it;
      s.inv.splice(i, 1);
      if (cur) s.inv.push(cur);
      break;
    }
    case 'unequip': {
      if (s.inv.length >= s.invCap) { flash('Your bag is full.'); break; }
      const it = h.equip[arg];
      if (it) { s.inv.push(it); h.equip[arg] = null; }
      break;
    }
    case 'lock': {
      const it = s.inv.find((x) => x.id === arg) || Object.values(h.equip).find((x) => x && x.id === arg);
      if (it) it.locked = !it.locked;
      break;
    }
    case 'sell': case 'scrap': {
      const i = findInv(arg); if (i < 0) break;
      const v = itemValue(s.inv[i]);
      h.gold += b.dataset.act === 'sell' ? v : Math.floor(v * 0.4);
      s.inv.splice(i, 1);
      break;
    }
    case 'selljunk': {
      let total = 0;
      s.inv = s.inv.filter((it) => { if (!it.locked && it.rarity <= +arg) { total += itemValue(it); return false; } return true; });
      h.gold += total;
      flash(`Sold for ${total} gold.`);
      break;
    }
    case 'potion': {
      const n = +arg, c = potionCost(h.level);
      if (h.gold >= c * n) { h.gold -= c * n; h.potions += n; }
      break;
    }
    case 'buy': {
      const shop = getShop(s), it = shop.items[+arg], price = itemValue(it) * 4;
      if (h.gold >= price && !shop.bought.includes(+arg)) {
        h.gold -= price; shop.bought.push(+arg);
        if (s.inv.length < s.invCap) s.inv.push(it); else flash('Bag full!');
      }
      break;
    }
    case 'upgrade': {
      const it = h.equip[arg]; if (!it) break;
      const c = upgradeCost(it);
      if (h.gold >= c) { h.gold -= c; it.plus++; flash(`🔨 ${it.name} is now +${it.plus}!`); }
      break;
    }
    case 'travel': {
      const [x, y] = arg.split(',').map(Number);
      if (travelTo(x, y, true)) G.cam.free = false;
      break;
    }
    case 'enc': {
      const [id, i] = arg.split('|');
      const out = resolveEncounter(id, +i);
      if (out) showModal(`<div class="result">${out}</div><div class="modal-acts">${btn('close', '', 'Onwards!')}</div>`);
      break;
    }
    case 'close': closeModal(); break;
    case 'export':
      showModal(`<h2>Export save</h2><p class="dim small">Copy this code somewhere safe.</p><textarea readonly rows="8" onclick="this.select()">${exportSave()}</textarea><div class="modal-acts">${btn('close', '', 'Done')}</div>`);
      break;
    case 'import':
      showModal(`<h2>Import save</h2><p class="dim small">Paste a save code. This replaces your current hero!</p><textarea id="importBox" rows="8"></textarea><div class="modal-acts">${btn('doimport', '', 'Import')}${btn('close', '', 'Cancel', { cls: 'ghost' })}</div>`);
      break;
    case 'doimport':
      try { hooks.load(importSave($('importBox').value)); closeModal(); flash('Save imported!'); }
      catch (err) { flash('That code did not work.'); }
      break;
    case 'reset':
      showModal(`<h2>Start over?</h2><p>Your hero, loot and map will be gone forever. (Export a backup first if you want one.)</p><div class="modal-acts">${btn('doreset', '', 'Yes, new adventure', { cls: 'danger' })}${btn('close', '', 'Never mind', { cls: 'ghost' })}</div>`);
      break;
    case 'doreset': wipeSave(); location.reload(); break;
    case 'begin': {
      const name = ($('heroName').value || '').trim() || 'Nameless Hero';
      G.modalLocked = false;
      closeModal();
      hooks.newGame(name);
      break;
    }
    case 'gotab': tab = arg; closeModal(); break;
  }
  save();
  refresh();
}

function onSetting(e) {
  const el = e.target.closest('[data-set]');
  if (!el) return;
  const s = G.s, k = el.dataset.set;
  if (k === 'name') s.hero.name = el.value.trim().slice(0, 24) || s.hero.name;
  else if (el.type === 'checkbox') s.settings[k] = el.checked;
  else if (k === 'autoSkill') s.settings[k] = el.value;
  else s.settings[k] = +el.value;
  save();
  refresh();
}

// ---------------------------------------------------------------------
// Modals, toasts, reports
// ---------------------------------------------------------------------
export function showModal(html, locked = false) {
  G.modalLocked = locked;
  $('modalBox').innerHTML = html;
  $('modal').hidden = false;
}
export function closeModal() { $('modal').hidden = true; }
const flash = (text) => G.toasts.push({ text, cls: '' });

function drainToasts() {
  if (!G.toasts.length) return;
  const box = $('toasts');
  for (const t of G.toasts.splice(0, 4)) {
    const el = document.createElement('div');
    el.className = `toast ${t.cls}`;
    el.textContent = t.text;
    if (t.cls === 'enc') { el.dataset.act = 'gotab'; el.dataset.arg = 'enc'; el.title = 'Open encounters'; }
    box.appendChild(el);
    setTimeout(() => el.classList.add('out'), 4000);
    setTimeout(() => el.remove(), 4600);
  }
  G.toasts.length = 0;
  while (box.children.length > 5) box.firstChild.remove();
}

export function showWelcome() {
  showModal(`
    <h1>Endless Wayfarer</h1>
    <p class="sub">An idle adventure for people who have to wait for things.</p>
    <p>Your hero wanders an <b>infinite</b> world on their own: fighting monsters, looting treasure, raiding dungeons and finding wonders. It keeps going while you work. When you come back, you get a report of everything that happened.</p>
    <p>Pop in between tasks to spend points, equip loot, upgrade gear and make the decisions your hero leaves for you.</p>
    <label>Name your hero<input id="heroName" maxlength="24" placeholder="e.g. Tom the Unreasonable" autofocus></label>
    <div class="modal-acts">${btn('begin', '', 'Begin the adventure ➜')}</div>`, true);
  setTimeout(() => $('heroName')?.focus(), 50);
  $('heroName').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.querySelector('[data-act="begin"]').click(); });
}

export function snapshot(s) {
  return {
    t: s.lastStep, level: s.hero.level, gold: s.hero.gold, kills: s.stats.kills, tiles: s.stats.tiles,
    deaths: s.stats.deaths, chests: s.stats.chests, dungeons: s.stats.dungeons, bosses: s.stats.bosses,
    wonders: s.wonders.length, found: s.stats.found.slice(), towns: s.towns.length,
  };
}

export function showAwayReport(s, snap) {
  const dt = s.lastStep - snap.t;
  const lines = [];
  const add = (cond, text) => { if (cond) lines.push(`<li>${text}</li>`); };
  add(s.hero.level > snap.level, `⭐ Gained <b>${s.hero.level - snap.level}</b> level${s.hero.level - snap.level > 1 ? 's' : ''} (now ${s.hero.level})`);
  add(true, `💰 Gold: ${fmt(snap.gold)} → <b>${fmt(s.hero.gold)}</b>`);
  add(s.stats.kills > snap.kills, `⚔️ Slew <b>${s.stats.kills - snap.kills}</b> monsters`);
  add(s.stats.tiles > snap.tiles, `🗺️ Explored <b>${s.stats.tiles - snap.tiles}</b> new tiles`);
  add(s.stats.chests > snap.chests, `📦 Looted <b>${s.stats.chests - snap.chests}</b> treasures`);
  add(s.stats.dungeons > snap.dungeons, `🕳️ Cleared <b>${s.stats.dungeons - snap.dungeons}</b> dungeon${s.stats.dungeons - snap.dungeons > 1 ? 's' : ''}`);
  add(s.stats.bosses > snap.bosses, `👑 Defeated <b>${s.stats.bosses - snap.bosses}</b> boss${s.stats.bosses - snap.bosses > 1 ? 'es' : ''}`);
  add(s.towns.length > snap.towns, `🏰 Discovered <b>${s.towns.length - snap.towns}</b> town${s.towns.length - snap.towns > 1 ? 's' : ''}`);
  add(s.wonders.length > snap.wonders, `✨ Found <b>${s.wonders.length - snap.wonders}</b> wonder${s.wonders.length - snap.wonders > 1 ? 's' : ''}!`);
  add(s.stats.deaths > snap.deaths, `💀 Died <b>${s.stats.deaths - snap.deaths}</b> time${s.stats.deaths - snap.deaths > 1 ? 's' : ''} (it happens)`);
  const loot = s.stats.found.map((n, i) => n - snap.found[i]).map((n, i) => (n > 0 && i >= 1 ? `<span class="r${i}">${n} ${RARITIES[i].name}</span>` : '')).filter(Boolean).join(', ');
  add(loot, `🎁 Loot: ${loot}`);
  add(s.hero.points, `🔺 <b>${s.hero.points}</b> attribute points waiting to be spent`);
  add(s.encounters.length, `❔ <b>${s.encounters.length}</b> encounter${s.encounters.length > 1 ? 's' : ''} waiting for your decision`);
  const hi = s.journal.filter((e) => e.hi && e.t > snap.t).slice(-12).reverse();
  showModal(`
    <h2>While you were away <span class="dim">(${fmtDuration(dt)})</span></h2>
    <ul class="report">${lines.join('')}</ul>
    ${hi.length ? `<h3>Highlights</h3><div class="journal">${hi.map((e) => `<div class="j hi"><span class="j-i">${e.icon}</span><span>${e.text}</span></div>`).join('')}</div>` : ''}
    <div class="modal-acts">
      ${s.encounters.length ? btn('gotab', 'enc', '❔ See encounters') : ''}
      ${s.hero.points ? btn('gotab', 'hero', '🔺 Spend points', { cls: 'ghost' }) : ''}
      ${btn('close', '', 'Back to adventure', { cls: s.encounters.length ? 'ghost' : '' })}
    </div>`);
}

export function showCatchup(remainingSteps, totalSteps) {
  const el = $('catchup');
  if (!remainingSteps) { el.hidden = true; return; }
  el.hidden = false;
  const pct = 100 * (1 - remainingSteps / totalSteps);
  el.innerHTML = `<div><div class="cu-title">⏳ Catching up on your hero's adventures...</div>
    <div class="bar xp"><div style="width:${pct.toFixed(1)}%"></div><span>${fmtDuration(remainingSteps * 700)} left to simulate</span></div></div>`;
}
