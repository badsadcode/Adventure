// Encounters: odd things the hero finds on the road. They are queued (the hero keeps
// walking) so you can make the decisions whenever you're back at your desk.
//
// Each type: setup(e, r) fills e.d with serializable details (r = seeded rng),
// title(e), text(e), and choices(e) -> [{label, can?(s), run(s) -> result text}].

import { G, log, toast, esc } from './state.js';
import { seeded, pick, shuffle } from './rng.js';
import { baseName, dangerAt, reveal } from './world.js';
import { gainXp, addBuff, calcStats } from './hero.js';
import { genItem } from './items.js';
import { makeMonster } from './monsters.js';
import { addLoot, grantGold, startFight } from './sim.js';

const MAX_QUEUE = 12;
const chance = (p) => Math.random() < p;

function hurt(s, pct) {
  const st = calcStats(s);
  const dmg = Math.round(st.maxHp * pct);
  s.hero.hp = Math.max(1, s.hero.hp - dmg);
  return dmg;
}
const busy = (s) => !!(s.fight || s.dungeon || s.activity === 'dead');

const DOMAINS = {
  war:       { label: 'War',       stat: 'atk',   pct: 20, buff: 'Blessing of War',       icon: '⚔️' },
  stone:     { label: 'Stone',     stat: 'def',   pct: 25, buff: 'Blessing of Stone',     icon: '🪨' },
  vigor:     { label: 'Vigor',     stat: 'maxHp', pct: 20, buff: 'Blessing of Vigor',     icon: '❤️' },
  wisdom:    { label: 'Wisdom',    stat: 'xp',    pct: 30, buff: 'Blessing of Wisdom',    icon: '📚' },
  greed:     { label: 'Greed',     stat: 'gold',  pct: 40, buff: 'Blessing of Greed',     icon: '💰' },
  fortune:   { label: 'Fortune',   stat: 'magic', pct: 40, buff: 'Blessing of Fortune',   icon: '🍀' },
  precision: { label: 'Precision', stat: 'crit',  pct: 8,  buff: 'Blessing of Precision', icon: '🎯' },
};
const GOD_EPITHETS = ['the Patient', 'the Hungry', 'the Forgotten', 'the Smiling', 'the Many-Eyed', 'the Moist', 'the Unbothered', 'the Slightly Late'];

const RIDDLES = [
  ['I have keys but open no locks. I have space but no room. You can enter, but never go inside.', 'A keyboard', ['A piano', 'A prison']],
  ['The more you take, the more you leave behind.', 'Footsteps', ['Time', 'Cake']],
  ['What has to be broken before you can use it?', 'An egg', ['A promise', 'A build pipeline']],
  ["I'm tall when I'm young and short when I'm old.", 'A candle', ['A tree', 'A wizard']],
  ['What runs but never walks, has a mouth but never talks?', 'A river', ['A clock', 'A goblin']],
  ['What can you catch but not throw?', 'A cold', ['A fish', 'A dragon']],
  ['I have cities but no houses, forests but no trees, water but no fish.', 'A map', ['A dream', 'A painting']],
  ['What has one eye but cannot see?', 'A needle', ['A cyclops', 'A potato']],
  ['What gets wetter the more it dries?', 'A towel', ['The sea', 'A sponge']],
  ['Forward I am heavy, backward I am not.', 'Ton', ['Stone', 'Lead']],
  ['What has hands but cannot clap?', 'A clock', ['A statue', 'A lobster']],
  ['What goes up but never comes down?', 'Your age', ['Smoke', 'A balloon']],
];

const TYPES = {
  shrine: {
    icon: '⛩️',
    setup(e, r) {
      e.d = { god: `${baseName(r)} ${pick(GOD_EPITHETS, r)}`, domain: pick(Object.keys(DOMAINS), r), cost: 20 + e.level * 12 };
    },
    title: (e) => `Shrine of ${e.d.god}`,
    text: (e) => `A moss-covered shrine to ${e.d.god}, god of ${DOMAINS[e.d.domain].label}. Candles flicker, though nobody has lit them in centuries. Spooky, but promising.`,
    choices: (e) => {
      const D = DOMAINS[e.d.domain];
      return [
        { label: `Offer ${e.d.cost} gold`, can: (s) => s.hero.gold >= e.d.cost, run(s) {
          s.hero.gold -= e.d.cost;
          addBuff(s, { name: D.buff, icon: D.icon, stat: D.stat, pct: D.pct, minutes: 45 });
          return `The candles flare. ${D.buff} (+${D.pct}% ${D.label.toLowerCase()} stuff) for 45 minutes.`;
        } },
        { label: 'Pray humbly', run(s) {
          if (chance(0.5)) {
            addBuff(s, { name: D.buff, icon: D.icon, stat: D.stat, pct: Math.round(D.pct / 2), minutes: 20 });
            return `A warm feeling. A minor ${D.buff} for 20 minutes.`;
          }
          return `${e.d.god} is unimpressed by prayers that come without snacks. Nothing happens.`;
        } },
        { label: 'Pocket the offerings (bad idea)', run(s) {
          const g = grantGold(5 + e.level * 5);
          if (chance(0.4)) {
            addBuff(s, { name: `Curse of ${e.d.god}`, icon: '🌩️', stat: 'atk', pct: -20, minutes: 15 });
            return `You grab ${g} gold. Thunder rumbles. You are cursed: -20% attack for 15 minutes.`;
          }
          return `You grab ${g} gold. ${e.d.god} appears to be on lunch break. Lucky.`;
        } },
      ];
    },
  },

  merchant: {
    icon: '🛒',
    setup(e, r) { e.d = { name: baseName(r), price: 40 + e.level * 25 }; },
    title: (e) => `${e.d.name}'s Discount Wagon`,
    text: (e) => `A merchant named ${e.d.name} waves you over. The cart is full of "definitely not stolen" goods and one ominous crate that occasionally ticks.`,
    choices: (e) => [
      { label: `Buy the mystery crate (${e.d.price}g)`, can: (s) => s.hero.gold >= e.d.price, run(s) {
        s.hero.gold -= e.d.price;
        const it = genItem(e.level + 1, { magic: calcStats(s).magic, bonus: 0.6, minRarity: 1 });
        addLoot(it, 'in a mystery crate');
        return `The crate stops ticking. Inside: <b class="r${it.rarity}">${esc(it.name)}</b>.`;
      } },
      { label: 'Haggle aggressively', can: (s) => s.hero.gold >= Math.floor(e.d.price / 2), run(s) {
        if (chance(0.45)) {
          const p = Math.floor(e.d.price / 2);
          s.hero.gold -= p;
          const it = genItem(e.level + 1, { magic: calcStats(s).magic, bonus: 0.6, minRarity: 1 });
          addLoot(it, 'in a bargain crate');
          return `${e.d.name} weeps but agrees to ${p} gold. You get <b class="r${it.rarity}">${esc(it.name)}</b>.`;
        }
        return `${e.d.name} is deeply offended and drives off, muttering about "kids these days".`;
      } },
      { label: 'Walk away', run: () => 'You keep your gold. The crate ticks sadly as the wagon rolls on.' },
    ],
  },

  ruins: {
    icon: '🏛️',
    setup(e, r) { e.d = { name: baseName(r) }; },
    title: (e) => `Ruins of ${e.d.name}`,
    text: () => 'Crumbling walls, a half-buried staircase and a sign that reads "DO NOT DIG". It is very old and probably not legally binding.',
    choices: (e) => [
      { label: 'Search carefully', run(s) {
        const g = grantGold(10 + e.level * 6);
        if (chance(0.45)) { addLoot(genItem(e.level, { magic: calcStats(s).magic }), 'among the ruins'); return `You find ${g} gold and an old piece of gear.`; }
        return `You find ${g} gold and a lot of dust.`;
      } },
      { label: 'Dig recklessly', run(s) {
        if (chance(0.55)) {
          const it = genItem(e.level + 1, { magic: calcStats(s).magic, bonus: 0.8, minRarity: 2 });
          addLoot(it, 'deep in the ruins');
          return `Your shovel hits something shiny: <b class="r${it.rarity}">${esc(it.name)}</b>!`;
        }
        const d = hurt(s, 0.3);
        return `The floor collapses. You fall into a pit of mildly venomous snakes (-${d} HP). The sign was right.`;
      } },
      { label: 'Leave it to the archaeologists', run: (s) => { const xp = gainXp(s, 10 * e.level); return `Respect for history earns you ${xp} XP of wisdom.`; } },
    ],
  },

  traveler: {
    icon: '🤕',
    setup(e, r) { e.d = { name: baseName(r) }; },
    title: () => 'A Wounded Traveler',
    text: (e) => `A traveler named ${e.d.name} sits by the road, clutching a bandaged leg. "Spare a potion, friend?"`,
    choices: (e) => [
      { label: 'Give a potion', can: (s) => s.hero.potions > 0, run(s) {
        s.hero.potions--;
        const xp = gainXp(s, 25 * e.level), g = grantGold(20 + e.level * 8);
        let extra = '';
        if (chance(0.3)) { addLoot(genItem(e.level, { magic: calcStats(s).magic, bonus: 0.5, minRarity: 1 }), `from ${e.d.name}`); extra = ' They also insist you take a family heirloom.'; }
        return `${e.d.name} is grateful and rewards you with ${g} gold. +${xp} XP for being nice.${extra}`;
      } },
      { label: 'Share some rations', run: (s) => { const xp = gainXp(s, 10 * e.level); return `You share a sandwich and some life advice. +${xp} XP.`; } },
      { label: 'Rob them (very bad idea)', run(s) {
        if (chance(0.5) && !busy(s)) {
          startFight([makeMonster(e.level + 1, 'plains', { elite: true })], 'wild');
          return `"${e.d.name}" throws off the bandages. It was a bandit chief all along! FIGHT!`;
        }
        const g = grantGold(15 + e.level * 5);
        return `You take ${g} gold. You feel terrible about it. (Not terrible enough to give it back.)`;
      } },
    ],
  },

  frog: {
    icon: '🐸',
    setup(e, r) { e.d = { name: baseName(r) }; },
    title: () => 'A Frog in a Tiny Crown',
    text: (e) => `"Ribbit. I am Royal Highness ${e.d.name}, cursed by a witch. One kiss and I shall reward you handsomely." The frog winks. You did not know frogs could wink.`,
    choices: (e) => [
      { label: 'Kiss the frog', run(s) {
        const roll = Math.random();
        if (roll < 0.4) {
          const g = grantGold(40 + e.level * 20);
          addLoot(genItem(e.level + 1, { magic: calcStats(s).magic, bonus: 1, minRarity: 2 }), 'from a grateful royal');
          return `POOF! ${e.d.name} is royalty again and pays ${g} gold plus a royal treasure.`;
        }
        if (roll < 0.8) return 'It was just a frog. You feel slimy and question your choices.';
        addBuff(s, { name: 'Frog Form', icon: '🐸', stat: 'atk', pct: -30, minutes: 10 });
        return 'POOF! The curse jumps to YOU. You are a frog for 10 minutes (-30% attack). Ribbit.';
      } },
      { label: 'Help find a witch', run: (s) => { const xp = gainXp(s, 20 * e.level); return `You spend an hour searching. No witch, but +${xp} XP for the cardio.`; } },
      { label: 'Ignore the talking frog', run: () => 'You leave. The frog yells some very unroyal words after you.' },
    ],
  },

  riddle: {
    icon: '🗿',
    setup(e, r) {
      const [q, a, wrong] = pick(RIDDLES, r);
      e.d = { q, a, opts: shuffle([a, ...wrong], r) };
    },
    title: () => 'The Riddle Stone',
    text: (e) => `A stone face grinds open its eyes. "ANSWER ME THIS: <i>${e.d.q}</i>"`,
    choices: (e) => e.d.opts.map((o) => ({
      label: o,
      run(s) {
        if (o === e.d.a) {
          const xp = gainXp(s, 40 * e.level);
          addBuff(s, { name: 'Smug Satisfaction', icon: '🧠', stat: 'xp', pct: 25, minutes: 30 });
          return `"CORRECT." +${xp} XP and Smug Satisfaction (+25% XP for 30 min).`;
        }
        const d = hurt(s, 0.15);
        return `"WRONG." The stone bonks you on the head (-${d} HP). The answer was "${e.d.a}".`;
      },
    })),
  },

  goblin: {
    icon: '🎲',
    setup(e, r) { e.d = { name: baseName(r), bet: 15 + e.level * 10 }; },
    title: (e) => `${e.d.name} the Gambling Goblin`,
    text: (e) => `A goblin flips a coin with suspicious skill. "Double or nothing, tall one? Only ${e.d.bet} gold!"`,
    choices: (e) => [
      { label: `Bet ${e.d.bet} gold`, can: (s) => s.hero.gold >= e.d.bet, run(s) {
        if (chance(0.5)) { s.hero.gold += e.d.bet; return `Heads! You win ${e.d.bet} gold. The goblin grumbles.`; }
        s.hero.gold -= e.d.bet; return `Tails. You lose ${e.d.bet} gold. Was that coin two-tailed?`;
      } },
      { label: 'Bet EVERYTHING (bad idea)', can: (s) => s.hero.gold > 0, run(s) {
        const g = s.hero.gold;
        if (chance(0.48)) { s.hero.gold += g; return `YOU WON! ${g} gold becomes ${g * 2}. The goblin faints. Bad Ideas Works approves.`; }
        s.hero.gold = 0; return `You lost all ${g} gold. The goblin buys a tiny yacht. Classic bad idea.`;
      } },
      { label: 'Decline politely', run: () => '"Your loss," says the goblin, who has never lost.' },
    ],
  },

  portal: {
    icon: '🌀',
    setup(e, r) { e.d = { angle: r() * Math.PI * 2, jump: 15 + Math.floor(r() * 20) }; },
    title: () => 'A Humming Portal',
    text: () => 'A swirling purple portal hangs in the air. It hums a tune you almost recognise. A sign says "PROBABLY SAFE".',
    choices: (e) => [
      { label: 'Step through (dangerous!)', can: (s) => !busy(s), run(s) {
        const h = s.hero, d = Math.sqrt(h.x * h.x + h.y * h.y) + e.d.jump;
        h.x = Math.round(Math.cos(e.d.angle) * d); h.y = Math.round(Math.sin(e.d.angle) * d);
        s.path = []; s.activity = 'walk'; G.moveAnim = null; G.cam.free = false;
        reveal(h.x, h.y, 6);
        const lvl = dangerAt(h.x, h.y);
        addLoot(genItem(lvl, { magic: calcStats(s).magic, bonus: 0.8, minRarity: 2 }), 'next to the portal exit');
        return `WHOOSH. You land ${e.d.jump} leagues further out (danger ${lvl}) next to a treasure. Good luck getting home!`;
      } },
      { label: 'Throw a rock in', run: () => {
        if (chance(0.5)) { const g = grantGold(20 + e.level * 10); return `The rock comes back as a gold nugget worth ${g} gold. Physics is weird.`; }
        return 'The rock comes back. Faster. Ow.';
      } },
      { label: 'Back away slowly', run: () => 'You back away. The portal sounds disappointed.' },
    ],
  },

  bard: {
    icon: '🎻',
    setup(e, r) { e.d = { name: baseName(r), cost: 10 + e.level * 6 }; },
    title: (e) => `${e.d.name} the Bard`,
    text: (e) => `A bard named ${e.d.name} insists on composing a ballad about your adventures. "Only ${e.d.cost} gold, and I promise to rhyme your name with something heroic."`,
    choices: (e) => [
      { label: `Commission a ballad (${e.d.cost}g)`, can: (s) => s.hero.gold >= e.d.cost, run(s) {
        s.hero.gold -= e.d.cost;
        addBuff(s, { name: 'Ballad of the Hero', icon: '🎶', stat: 'xp', pct: 30, minutes: 40 });
        return `"${esc(s.hero.name)} the Bold, whose sword was cold..." Inspiring! +30% XP for 40 minutes.`;
      } },
      { label: 'Sing along', run(s) {
        if (chance(0.5)) { addBuff(s, { name: 'Duet Energy', icon: '🎤', stat: 'atk', pct: 10, minutes: 20 }); return 'A surprisingly good duet! +10% attack for 20 minutes.'; }
        return 'Your singing is so bad the bard pays YOU to stop. Well, actually, the bard just leaves.';
      } },
      { label: 'Pay them to go away (5g)', can: (s) => s.hero.gold >= 5, run(s) { s.hero.gold -= 5; return 'Blessed silence. Worth every coin.'; } },
    ],
  },

  fortune: {
    icon: '🔮',
    setup(e, r) { e.d = { name: baseName(r), cost: 15 + e.level * 8 }; },
    title: (e) => `Madame ${e.d.name}'s Fortunes`,
    text: (e) => `A fortune teller beckons from a tent that is bigger on the inside. "For ${e.d.cost} gold, I shall reveal your destiny."`,
    choices: (e) => [
      { label: `Pay for a reading (${e.d.cost}g)`, can: (s) => s.hero.gold >= e.d.cost, run(s) {
        s.hero.gold -= e.d.cost;
        if (chance(0.5)) { addBuff(s, { name: 'Destiny Awaits', icon: '🔮', stat: 'magic', pct: 50, minutes: 30 }); return '"I see... treasure in your future." +50% magic find for 30 minutes.'; }
        const xp = gainXp(s, 30 * e.level); return `"I see... you will meet a tall, dark monster." Very helpful. +${xp} XP for the foresight.`;
      } },
      { label: 'Read HER fortune instead', run: (s) => { const xp = gainXp(s, 12 * e.level); return `You predict she'll lose a customer. You are correct. +${xp} XP.`; } },
      { label: 'Leave', run: () => '"I knew you would do that," she calls after you.' },
    ],
  },
};

export function createEncounter(x, y, level) {
  const s = G.s;
  const r = seeded(Math.floor(Math.random() * 4294967296));
  const type = pick(Object.keys(TYPES), r);
  const e = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type, level, x, y, t: s.lastStep, d: {} };
  TYPES[type].setup(e, r);
  s.encounters.push(e);
  if (s.encounters.length > MAX_QUEUE) s.encounters.shift(); // the moment passed...
  log(TYPES[type].icon, `Encountered: <b>${TYPES[type].title(e)}</b>. (Waiting for your decision.)`);
  toast(`${TYPES[type].icon} ${TYPES[type].title(e)} — decision waiting`, 'enc');
}

export function encounterView(e) {
  const T = TYPES[e.type];
  return { icon: T.icon, title: T.title(e), text: T.text(e), choices: T.choices(e) };
}

/** Resolve an encounter choice; returns the outcome text (HTML) or null. */
export function resolveEncounter(id, idx) {
  const s = G.s;
  const e = s.encounters.find((x) => x.id === id);
  if (!e) return null;
  const c = encounterView(e).choices[idx];
  if (!c || (c.can && !c.can(s))) return null;
  const out = c.run(s);
  s.encounters = s.encounters.filter((x) => x.id !== id);
  s.stats.encounters++;
  log(TYPES[e.type].icon, `<b>${TYPES[e.type].title(e)}</b> — ${out}`);
  return out;
}
