// Monster generation. Stats scale with level; elites and bosses are multipliers on top.

import { pick } from './rng.js';
import { BOSS_TITLES, baseName } from './world.js';

const CREATURES = {
  plains:   [['Wolf', '🐺'], ['Bandit', '🥷'], ['Boar', '🐗'], ['Goblin', '👺'], ['Scarecrow', '🎃']],
  forest:   [['Giant Spider', '🕷️'], ['Bear', '🐻'], ['Moss Troll', '🧌'], ['Feral Druid', '🧙'], ['Angry Treant', '🌳']],
  hills:    [['Ogre', '👹'], ['Harpy', '🦅'], ['Gnoll', '🐕'], ['Hill Giant', '🗿']],
  mountain: [['Rock Golem', '🗿'], ['Wyvern', '🐉'], ['Dwarf Ghost', '👻'], ['Mountain Lion', '🦁']],
  peak:     [['Frost Drake', '🐲'], ['Storm Eagle', '🦅'], ['Abominable Snowman', '❄️']],
  desert:   [['Giant Scorpion', '🦂'], ['Mummy', '🧟'], ['Sand Wurm', '🐛'], ['Djinn', '🧞']],
  snow:     [['Yeti', '🦍'], ['Ice Wraith', '👻'], ['Frost Wolf', '🐺'], ['Snow Goblin', '👺']],
  swamp:    [['Bog Troll', '🧌'], ['Swamp Hag', '🧙‍♀️'], ['Leech Swarm', '🪱'], ['Lizardfolk', '🦎']],
  beach:    [['Giant Crab', '🦀'], ['Pirate', '🏴‍☠️'], ['Siren', '🧜']],
  deep:     [['Sea Serpent', '🐍'], ['Kraken Spawn', '🦑'], ['Drowned Sailor', '🧟']],
  shallow:  [['Angry Fish', '🐟'], ['Giant Crab', '🦀'], ['Pirate', '🏴‍☠️']],
  dungeon:  [['Skeleton', '💀'], ['Zombie', '🧟'], ['Cultist', '🧛'], ['Mimic', '📦'], ['Gelatinous Cube', '🟩'], ['Lich Apprentice', '☠️']],
};

const ADJ = ['Feral', 'Grumpy', 'Ancient', 'Rabid', 'Cursed', 'Hungry', 'Sneaky', 'Overconfident', 'Tax-Evading', 'Sleep-Deprived', 'Furious', 'Vampiric', 'Armored', 'Elder', 'Unemployed', 'Philosophical', 'Very Large', 'Suspiciously Polite', 'Moody', 'Caffeinated'];

export function makeMonster(level, biome, o = {}) {
  level = Math.max(1, Math.round(level));
  const [base, icon] = pick(CREATURES[biome] || CREATURES.plains);
  let name = Math.random() < 0.5 ? `${pick(ADJ)} ${base}` : base;
  if (o.boss) name = o.bossName || `${baseName(Math.random)} ${pick(BOSS_TITLES)}`;
  else if (o.elite) name = `Elite ${name}`;
  const hpM = o.boss ? 3 : o.elite ? 1.8 : 1;
  const atkM = o.boss ? 1.2 : o.elite ? 1.2 : 1;
  const defM = o.boss ? 1.2 : o.elite ? 1.15 : 1;
  const rewardM = o.boss ? 5 : o.elite ? 2.2 : 1;
  // Tuned so an even-level fight with level-appropriate gear takes ~5 rounds and ~30% HP.
  const maxHp = Math.round((35 + 25 * level) * hpM);
  return {
    name, icon: o.boss ? '👑' : icon, level, maxHp, hp: maxHp,
    atk: (3 + 3.7 * level) * atkM,
    def: (1 + 1.2 * level) * defM,
    xp: Math.round(8 * Math.pow(level, 1.15) * rewardM),
    gold: Math.round((2 + level * 1.6) * rewardM * (0.7 + Math.random() * 0.6)),
    elite: !!o.elite, boss: !!o.boss,
  };
}
