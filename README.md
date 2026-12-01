# 🧭 Endless Wayfarer

*An idle adventure for people who have to wait for things.*
A Bad Ideas Works production — where bad ideas receive suspiciously serious engineering.

Your hero wanders an **infinite, procedurally generated world** on their own: fighting monsters,
looting treasure, raiding dungeons, toppling bosses and finding wonders. It keeps going while
the tab is in the background or closed (up to 10 hours of offline progress), and when you come
back you get a **"While you were away"** report.

Built for the rhythm of *do stuff → wait 0.5–1.5h → do stuff*:
pop in between tasks to spend attribute points, sort loot, upgrade gear at the blacksmith,
and decide the fate of the **encounters** your hero queued up for you (shrines, riddles,
gambling goblins, suspicious portals, talking frogs...).

## Playing

- **Auto-explore** is on by default. The hero pushes outward until the danger matches their level.
- **Click the map** to send the hero somewhere. Drag to pan, scroll to zoom.
- Red-tinted tiles are above your comfort limit (level + risk appetite, set in ⚙️).
- 🏰 town · 🔥 camp · 📦 treasure · ❔ encounter · 💀 boss lair · 🕳️ dungeon · ✨ wonder
- Saves automatically to `localStorage`. Use ⚙️ → Export/Import to move between computers.

## Running locally

It's plain HTML + ES modules, no build step. Modules need to be served over HTTP:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## GitHub Pages

Settings → Pages → *Deploy from a branch* → pick the branch and `/ (root)`.

## Code map

| File | What lives there |
|---|---|
| `js/main.js` | Boot, main loop, offline catch-up, away report trigger |
| `js/sim.js` | The simulation tick: movement, pathfinding, combat, loot, towns, dungeons |
| `js/world.js` | Infinite terrain (value noise), POIs, danger, fog of war, place names |
| `js/encounters.js` | Queued choice events (add new ones to `TYPES`) |
| `js/items.js` | Rarities, slots, affixes, item generation and scoring |
| `js/hero.js` | Stats, XP curve, attributes, buffs |
| `js/monsters.js` | Monster generation and scaling |
| `js/render.js` | Canvas map rendering and map input |
| `js/ui.js` | Side panel, tabs, modals, toasts |
| `js/save.js` | State shape, save/load, export/import |

Time model: the world advances in fixed 700 ms ticks. Whatever ticks are "due" since the last
one are simulated, live or fast-forwarded, through the exact same code path.
