# Quillby — build spec

The contract between the people (agents) building Quillby. Each part has one owner and
one set of files; talk to the other parts only through the interfaces below. If an
interface must change, change it here too and say so in your report. Hookmaw
(`docs/hooks-spec.md`, `static/hooks/`) is the sister game built the same way: read it
for patterns that already work (loading, import map, instancing, save, dev server).

## The game

An original top-down 3D action roguelite for phones and desktops, in the browser, fully
offline. Its own name, characters, look and words; not a copy of any existing game.

- **Quillby** is a small round hedgehog with a big brave face and a back full of quills
  he can shoot. Garden pests have taken over the land; he clears it room by room.
- **Move to dodge, stand still to shoot.** Touch: a floating joystick wherever the thumb
  lands. Keyboard: WASD / arrows. While Quillby moves he does not attack. The moment he
  stops (no input), he turns to the nearest enemy and fires quills on his own, as long as
  he stands. That rhythm (dodge, stop, shoot, dodge) is the whole game, so stopping must
  be instant and the first shot quick (about 0.12 s after stopping).
- **Rooms.** A chapter is 15 rooms seen from above, each a walled garden plot that fits
  the screen with obstacles (rocks, logs, hedges block walking and shots; water blocks
  walking only). Clearing a room opens the gate at the top; walking through it scrolls to
  the next room. Room 5 and 10 hold a mini boss, room 15 the chapter boss. After rooms 4
  and 9 comes a calm **owl room**: the Old Owl offers a heal or one more skill.
- **Skills each run.** Kills drop sparks (XP). Each level up pauses the room and offers
  three random skills; picks stack and are lost when the run ends (table below).
- **Gear between runs.** Coins from runs buy and level gear (levels 1–10): a weapon (which
  changes how quills fly), armour, two rings and a buddy. Chapter bosses drop gear on their
  first defeat; a shop sells the rest. Gear is what carries over and makes later
  chapters possible.
- Five chapters, each unlocked by clearing the one before. Dying ends the run; coins and
  gear found are kept. No energy, no ads, no purchases, no timers that make you wait.

## Files and owners

All under `src/jvmMain/resources/static/` unless noted.

| Part | Owner | Files |
|---|---|---|
| Engine + balance check | engine agent | `quill/quill-engine.js`, `tools/quill-check.mjs` |
| 3D models + animation | models agent | `quill/quill-models.js` |
| Renderer (rooms, camera, bullets, effects, perf) | renderer agent | `quill/quill-render.js` |
| UI shell, screens, input, save, page, registration | UI agent | `quill/quill.js`, `quill/quill.css`, `frontend/pages/quillPage.kt`, registration in `Routing.kt`, `Apps.kt`, `hubPage.kt`, `sw.js`, `package.json`, `Dockerfile`, `tools/offline-check.mjs` (add `'quill'`), README/CLAUDE sections |
| Integration, review, commits | lead | everything else |

Rules for everyone:
- Do not commit, push, or run git commands that change anything. The lead commits.
- Do not install or delete packages or tools. three.js 0.187 is vendored at
  `static/vendor/three/` (import it as `'three'`; the import map provides it). Nothing else.
- Do not touch other games' files (Hookmaw included).
- Test in a browser with `GAME=quill PORT=<yours> node tools/game-dev-server.mjs` (engine
  8111, models 8112, renderer 8113, UI 8114; page at `/quill`). Playwright is at
  `/Users/martinwiechmann/Documents/Dev/Git/MarbleGame/node_modules/playwright`
  (Chromium; WebGL works headless). Scratch files go to `/tmp/quill-<part>/`.
- Do not run `start.sh`/`stop.sh` or anything on port 8090; the lead owns that server.
- Only kill processes you started, by PID (other agents run dev servers too).
- Copy has no em/en dashes and no invented facts. Comments short, only where they help later.
- Built for crowds of bullets: no allocations in per-frame or per-step hot loops; phones
  are the target.

## Loading

As Hookmaw: `quill-engine.js` is a classic script (IIFE) setting `window.QuillEngine` and
`module.exports`, no three.js, no DOM. `quill-models.js`, `quill-render.js`, `quill.js`
are ES modules importing `'three'`. `quill.js` is the entry; the page is a thin
`<div id="app">` and `quill.js` builds the DOM. `tools/quill-dev.html` has the same head
as `quillPage.kt`, whose import map also pins `three.core.js`, `quill-render.js` and
`quill-models.js` to their `?v=` copies (see `hooksPage.kt`).

## World

- Ground plane XZ, Y up, metres. A room is `ROOM_W` x `ROOM_H` (about 11 x 17) with its
  centre at the origin, +Z toward the player's bottom of the screen (the entry), -Z toward
  the gate at the top. Walls all round; the gate is a gap in the top wall, closed until
  the room is clear.
- Obstacles sit on a 1 m grid (`room.grid`, row-major, `ROOM_W` x `ROOM_H` cells):
  0 floor, 1 rock (blocks walk and shots), 2 log or hedge (blocks walk and shots, looks
  different), 3 water (blocks walk only).
- A facing `angle` is `Math.atan2(dx, dz)` (0 faces +Z). Fixed tick `TICK = 1/30` s.

## Engine API (`QuillEngine`)

```js
TICK, ROOM_W, ROOM_H, MAX_LEVEL, CHAPTERS, ROOMS_PER_CHAPTER
ENEMIES      // id -> {name, hp, speed, damage, radius, coins, xp, fly?, boss?, mini?, attack: {...}}
SKILLS       // id -> {name, desc, max (stack limit), kind: 'shot'|'stat'|'element'|'buddy'|...}
GEAR         // id -> {name, slot: 'weapon'|'armor'|'ring'|'buddy', desc, price, shop, drop, levels[1..10]}
CHAPTERS     // [{id, name, enemies:[ids], mini:[ids], boss, palette:{floor, wall, water, accent}, props:[...]}]
heroStats(loadout)       // loadout {weapon:{id,lvl}, armor, rings:[..2], buddy} -> base stats
levelCost(gearId, level) // coins to go from level to level+1 (level 0: shop price)
new Run({chapter, loadout, seed, quiet})
run.step(input)          // input {x, z} in [-1,1]; advances one TICK; no input = stand and shoot
run.choose(skillId)      // answer a pending level up (run.pending is set while it waits)
run.owl(choice)          // 'heal' | 'skill' in an owl room
run.events               // this tick's events (array reused each step; read right after it)
run.hero                 // {x, z, px, pz, angle, hp, maxHp, radius, moving, shooting, level, xp, need, inv}
run.room                 // {index (0-based), kind: 'fight'|'mini'|'boss'|'owl', grid, open (gate), cleared}
run.enemies              // [{id, kind, x, z, px, pz, angle, hp, maxHp, radius, state, t, boss, mini, fly}]
run.bullets              // enemy shots [{x, z, px, pz, r, kind, angle}] (many; pooled)
run.shots                // Quillby's shots [{x, z, px, pz, kind, angle, element}] (pooled)
run.pickups              // sparks and coins on the floor [{x, z, kind, n}]
run.pending              // null, or {kind: 'level', options: [skillId x3]} or {kind: 'owl'}
run.skills               // {skillId: stacks}
run.time, run.over, run.won, run.gained   // gained: {coins, drops:[gearIds], rooms, kills}
```

Events (`{t: ...}`): `shoot` (hero), `hit` (enemy id, damage, crit, element) at most one
per enemy per 0.1 s unless crit, `kill` (id), `hurt` (hero, damage), `dodge`, `heal`,
`fire` (enemy id, pattern) when an enemy shoots, `spark`/`coin` picked up, `levelup`,
`skill` (id), `open` (gate), `room` (new room index), `boss` (id), `bossdown`, `owl`,
`dead`, `clear` (chapter cleared). Raise per-hit events only when `!run.quiet`.

Moving: `hero.moving` is true while there is input; `hero.shooting` while he stands and a
target exists. Stop is instant (no slide); start is a very short ramp (≤ 0.08 s).

As built (engine agent), on top of the above:
- Also exported: `MAX_HERO_LEVEL`, `STAGES`, `GATE_HALF` (1.5), `FIRST_SHOT` (0.12),
  `HERO_R`, `HIT_R` (what a bullet must touch), `FLOOR`/`ROCK`/`HEDGE`/`WATER` (0..3),
  `BULLETS` (bullet kind -> radius), `ELEMENTS`, `TEMPLATES`, `START_LOADOUT`, `hashSeed`,
  `rng`, `gearStats(id, lvl)`, `gains(id, lvl)` (what a level adds, a few words),
  `gearText(id, lvl)` (what a piece does at a level, for the gear screen), `xpNeed(level)`,
  `normLoadout`, `makeRoom(chapter, stage, seed)`, `lineClear(grid, x0, z0, x1, z1, mask)`.
- `Run` options also take `owned: [gearIds]` (a boss drops its gear only if not owned).
  Starting gear: `{weapon: {id: 'quills', lvl: 1}, armor: {id: 'moss', lvl: 1}, rings: [], buddy: null}`.
- **Rooms and stages.** A chapter is 17 stages: rooms 1-4, owl, 5 (mini), 6-9, owl, 10
  (mini), 11-14, 15 (boss). `run.room.index` is the room number - 1 (0..14); an owl room
  repeats the index of the room before it, so **tell rooms apart by `room.stage` (0..16) or
  by `run.room` identity** (every room is a new object), not by `index`. `run.room` also has
  `stage`, `template`, `seed`, `t` (seconds in it), `owl` (`{x, z}` of the Old Owl, null
  elsewhere), `owlDone`. The first room exists at construction (no `room` event).
- Grid: cell (c, r) spans x c-W/2..c+1-W/2 and z r-H/2..r+1-H/2, row 0 at the gate (-Z).
  The walls are outside the grid. The gate is the gap |x| < `GATE_HALF` in the top wall;
  Quillby walks through it once `room.open`, and past z < -H/2 - 0.5 the next room starts
  with him at (0, H/2 - 0.9). Rocks and hedges stop bullets and quills, water does not.
- `run.hero` also has `vx, vz, speed, shield` (Acorn Shield ready), `target` (enemy id).
- `run.enemies[i].state`: `idle` (just appeared, harmless, about 1 s), `walk`, `windup`
  (the tell: `move` names the pattern, `aim` the direction; a dash or charge holds its line
  for its last 0.25-0.35 s), `attack` (a spiral or stream firing), `dash`, `charge`, `hop`
  (`y` is the jump height), `under` (a mole burrowed: cannot be hit, draw a mound), `stun`
  (crashed), `dying` (0.7 s, then gone). Also `phase` (1.., minis 2 phases, bosses 3),
  `summoned`, `slowT`, `burnT`, `poisonN`, `hitT` (run time of its last hit).
  `ENEMIES[id]` also has `desc`, `shot`, `cost`, `ai`, `phases`; a mini has `base` (the
  critter it is a big version of: hornet wasp, stagbeetle beetle, bullfrog toad, glowfly
  firefly, digger mole, lunamoth moth, bramble thistle, weaver spider).
- `run.boss`: the room's mini boss or boss while it lives.
- `run.bullets[i]`: `kind` (`slime`, `bubble`, `web`, `dust`, `thorn`, `spark` (firefly),
  `sting`, `clod`, `orb`, `shear`, `moon`), `r`, `y` (height), `t`, `life`, `owner`
  (enemy id), `from` (enemy kind). A `lob` bullet (clods) arcs from where it was thrown to
  `tx, tz` and only hurts where it lands, after `life` seconds: draw its landing spot.
- `run.shots[i].kind`: `quill`, `burr`, `acorn`, `leaf` (comes back), `seed` (from a
  sparrow or the Bird Buddy), `orbit` (a Leaf Guard leaf). `element` is the last element
  picked ('' none), `elements` a bitmask (fire 1, frost 2, poison 4, bolt 8).
- `run.pickups[i]`: `kind` `spark` | `coin` | `heart`, `n`, `px, pz`, `t`. They fly to
  Quillby within reach, and all at once when a room is clear.
- `run.buddies`: `[{kind: 'sparrow'|'ladybug'|'bee'|'bird', x, z, px, pz, y, angle, slot}]`
  (the gear buddy, then one `bird` per Bird Buddy stack).
- `run.base` (`heroStats` of the loadout), `run.st` (live numbers with skills),
  `run.order` (skills in the order picked), `run.stage`.
- `run.pending`: `{kind: 'level', options, owl}` (`owl` true when it is the owl's gift) or
  `{kind: 'owl'}`, raised when Quillby walks up to the owl; `run.owl('skill')` turns it into
  a level pending. The gate of an owl room opens once she is answered. `step` does nothing
  while anything is pending.
- `gained`: `{coins, drops, rooms (rooms cleared), kills, level}`.
- **Events** all have the same fields `{t, id, kind, x, z, damage, crit, element, n, angle,
  pattern, to}` and come from a ring of 1024 that is reused: read them right after the
  step and copy what you keep. Fields per event: `shoot` {angle, n quills, kind weapon},
  `hit` {id, kind, x, z, damage, crit, element: '' | fire | frost | poison | bolt | leaf |
  bee}, `zap` {id, to, x, z} (a bolt jumping; loud only), `splash` {x, z, n radius} (acorn;
  loud only), `kill` {id, kind, x, z}, `hurt` {damage, id and kind of the enemy}, `block`
  (Acorn Shield took it), `dodge`, `heal` {n, kind 'ladybug' or ''}, `fire` {id, kind,
  pattern, x, z, angle}, `spark`/`coin` {n, x, z}, `levelup` {n level}, `skill` {kind skill
  id, n stacks}, `open`, `room` {n index, kind}, `boss` {id, kind, n: 1 boss, 0 mini},
  `phase` {id, kind, n}, `bossdown` {id, kind, n}, `owl`, `dead`, `clear`.
- `CHAPTERS[i]` also has `n`, `weights`, `bossName`, `drop` (gear its boss drops),
  `first` (the only critters of its first room: ones that keep their distance), and
  `props`: [rock, hedge, decoration...] named as `quill-models.js` names them.
- `run.queued`: level ups still to offer after the pending one.
- Hero numbers: 120 health before armour, 4.7 m/s, 0.7 s of grace after a hit (`hero.inv`);
  bullets must touch `HIT_R` (0.3), bodies `radius` (0.42). Skill offers are weighted
  (`SKILLS[id].w`); when every skill is full a level up heals a quarter instead.
- Difficulty lives in `CHAPTERS` (`hpMul`, `dmgMul`, `bulletMul`, `fire`, `budget`, `ramp`,
  `pace`, `calm`, `soft`, `coinMul`) and the move tables. A chapter opens gently and ramps up
  over its 15 rooms: the first rooms hold fewer critters (`budget` grows as f^1.3), which
  shoot `calm` times less often, have `soft` less health and fire bullets `soft` slower;
  by room 14 critters have `1 + ramp` times the health and shoot `1 - pace` as often. The
  first mini boss is eased the same way, half as much. `npm run check:quill` holds the
  curve, so retune with it (see the balance check section).

## Enemies

Original garden critters, chunky low-poly, cute but clearly hostile, each with a readable
silhouette, colour and a shot you can learn to dodge.

| id | creature | how it fights |
|---|---|---|
| `snail` | slow snail | spits a single aimed slime blob |
| `wasp` | striped wasp (flies) | darts at Quillby in short dashes |
| `toad` | fat toad | hops, lands, and puffs a ring of bubbles |
| `spider` | round spider | shoots a 3-way spread of web balls |
| `beetle` | horned beetle | lines up, then charges in a straight line |
| `moth` | dusty moth (flies over obstacles) | slow spiral of dust |
| `mole` | mole | burrows, pops up near Quillby, throws three clods |
| `thistle` | thistle plant (stationary) | bursts of thorns in 8 directions |
| `firefly` | firefly (flies, small, in groups) | weaves in, small aimed sparks |

Mini bosses and bosses: bigger versions with patterns that layer (a spiral plus aimed
shots, bullet walls with gaps, summons). Chapter bosses: `snailqueen` (1), `toadking` (2),
`spidermatron` (3), `mantis` (4, a gardener mantis with shears), `mothlord` (5).

## Chapters

| # | name | look | enemies |
|---|---|---|---|
| 1 | Bramble Meadow | grass, brambles, stones | snail, wasp, beetle, thistle |
| 2 | Mushroom Hollow | dark soil, glowing caps | toad, spider, firefly, snail |
| 3 | Sunken Pond | mud, reeds, water pools | toad, mole, moth, wasp |
| 4 | Old Greenhouse | tiles, pots, glass | mole, beetle, thistle, spider |
| 5 | Moonlit Attic | planks, boxes, cobweb | moth, spider, firefly, wasp |

## Skills (picked three at a time on level up)

Shot shape: `front` (+1 quill side by side), `multi` (+1 quill in a row, less damage each),
`diagonal` (+2 at 45°), `side` (+2 at 90°), `rear` (+1 backwards), `pierce` (through
enemies), `ricochet` (bounces to the next enemy), `bounce` (off walls).
Elements: `fire` (burn), `frost` (slow), `poison` (stacking), `bolt` (chains).
Stats: `power` (+damage), `rapid` (+fire rate), `crit` (+crit chance and damage),
`vigor` (+max health and heal), `swift` (move speed), `dodge`.
Others: `leaves` (two leaves orbit Quillby), `buddy` (a little bird that shoots too),
`thirst` (kills heal a little), `shield` (blocks a hit every few seconds),
`rage` (more damage at low health), `magnet` (sparks fly in from further).

## Gear

| slot | ids |
|---|---|
| weapon | `quills` (fast straight, starter), `burr` (3-way spread, lower damage), `acorn` (slow heavy shot that splashes), `leaf` (boomerang leaf, pierces, returns) |
| armor | `moss` (more health, starter), `bark` (less damage taken), `petal` (dodge chance) |
| ring | `ember` (damage), `dew` (fire rate), `clover` (crit), `stone` (health) |
| buddy | `sparrow` (shoots), `ladybug` (heals slowly), `bee` (stings nearby) |

Levels 1–10, cost rising.

## Models API (`quill-models.js`)

```js
export const PALETTE
export function createHero()          // -> {root, update(anim), setGear(loadout)}  anim adds shoot (0..1), stopped (bool)
export function createRig(kind)       // enemies, minis, bosses, for instancing:
                                      // -> {root, parts: [{node, geometry, material, matrix}], pose(anim), scale, height, flyer, boss}
export function createProp(kind, rng) // room obstacles and decoration per chapter -> Object3D
export function createShot(kind)      // quill, burr, acorn, leaf, element variants, enemy blobs/webs/dust/thorns, pickups
export function renderIcon(kind, id, size)  // gear, skill, enemy thumbnails as data URLs (cached)
```

Same conventions as Hookmaw's models: `anim` is `{t, walk (0..1 amount; stride timed
from t), attack (0..1), hit (0..1), dying (0..1)}`; `rig.scale` is the world scale (from
the engine radius); `pose` writes each part's `matrix` relative to root and allocates
nothing; at most ~8 parts and a few hundred triangles per enemy.

Details as implemented (models agent):
- `PALETTE.chapters[1..5]` = `{floor, floorDark, wall, water, accent}`; `MATERIALS` =
  `{toon, glow, fx}` (shared; clone before patching); `RIG_KINDS`, `PROP_KINDS`, `SHOT_KINDS`.
- Quillby is built like a rig: footprint radius 1, faces +Z; scale `root` by `hero.radius`.
  `createHero()` returns `{root, update(anim), setGear(loadout), height}`. His `anim`:
  `{t, walk, shoot (0..1 phase since the last shot; 0 or 1 = none; `attack` is read if
  `shoot` is missing), stopped (standing, aiming), hit, dying}`. `setGear` takes the
  loadout (`{weapon, armor}` as ids or `{id, lvl}`): quill tips tint per weapon, burr pouch,
  acorn cap, leaf in his right paw; moss, bark and petal armour show too (the sling is only in the acorn icon).
- Rigs: `scale` is the engine radius (x1.1 for normal critters), `height` the top in model
  units, `flyer` (wasp, moth, firefly, mothlord, buddies; hover about 1.2 units up),
  `boss`, `mini`. Mole rigs also take an optional `anim.under` (0..1, sinks into a mound).
- Mini bosses: `createRig(id)` dresses a critter as its mini variant: `hornet` (wasp),
  `stagbeetle`, `bullfrog`, `glowfly` (crowned firefly), `digger` (helmet and lamp),
  `lunamoth`, `bramble` (thistle in a knot of canes), `weaver` (spider); other ids use
  `ENEMIES[id].base` if set, else a critter id found in the id.
- Buddies and the owl are rigs too: `createRig('sparrow' | 'bird' | 'ladybug' | 'bee' |
  'owl')` (`bird` is the skill's bluebird; the Old Owl sits on a stump, `attack` 0..1 waves).
- `createProp(kind, rng, chapter)`: chapter 1..5, a chapter object or its id (default 1)
  picks the look of the role kinds `rock` (grid 1), `log` and `hedge` (grid 2), `water`
  (grid 3: a 1x1 m pool cell, top at y 0.015; the attic's is a gap in the boards), `bank`
  (1 m water rim along X at z 0, water on the -Z side), `wall` (1 m segment along X, 1 m
  deep, room side +Z, about 1.1 m high), `corner` (pillar), `gate` (posts 2 m apart along
  X; `obj.userData.setOpen(f)`, f 0 closed .. 1 open, swings toward -Z), `deco` (small
  walkable floor decoration). Chapter kinds work by name too (see `PROP_KINDS`).
- `createShot(kind, element)`: hero `quill`, `burr`, `acorn`, `leaf`, `seed` (buddy),
  `orbit` (the leaves skill) in world metres
  (element `fire`, `frost`, `poison`, `bolt` gives a glowing variant; `'quill-fire'` works);
  pickups `spark` (XP), `coin`, `heart` in world metres; enemy bullets at radius 1 (scale by
  `r`; the engine's firefly bullet `spark` is `ember` here, as `spark` is the pickup):
  `slime`, `sting`, `bubble`, `web`, `dust`, `thorn`, `ember`, `clod`,
  `orb`, `moon` and `shear` (crescents, horns trailing). Unknown kinds give `orb`.
- `renderIcon(kind, id, size)`: kind `gear` | `skill` | `enemy` (minis, bosses, buddies
  too) | `hero` (id: a weapon id or a loadout) | `prop`.

## Renderer API (`quill-render.js`)

```js
export function createRenderer(canvas) // -> {
//   setChapter(chapter), setHero(loadout), consume(events, run), frame(run|null, alpha, dt),
//   resize(), setQuality(q), preview(kind, id), dispose() }
```

A fixed camera per room that shows the whole room on a phone in portrait (tilted ~60°,
slight follow only if the screen is shorter than the room), a smooth scroll up through
the gate to the next room, rooms built from `run.room.grid` with chapter props, instanced
enemies and instanced bullets (hundreds; glowing, high contrast against the floor: a
player must read every bullet at a glance), hero quills with trails, an effect for every
event, damage numbers readable on any floor (bold, light, dark outline), the gate
opening, and a quality step-down on slow phones.

Details as implemented (renderer agent):
- Calls: `setChapter(chapter | index | id)`, `setHero(loadout)` (also dresses the preview),
  `consume(events, run)` right after every step (pass `run`: a new run is picked up before
  its first frame), `frame(run, alpha, dt)` every animation frame, also while
  `run.pending` waits (effects keep playing). `frame(null, …)` with no preview draws the
  chapter's room with Quillby idling. `preview('hero' | 'gear' | 'enemy', id)` draws into
  the same canvas with a transparent background (`'gear'`: Quillby wearing that piece);
  `preview(null)` leaves it. `setQuality('auto' | 'high' | 'medium' | 'low' | 0..4)`.
- Extras: picked-up coins fly to `setCoinTarget(x, y)` (0..1 of the canvas from the top
  left; top right until set), calling the settable `onCoin(n)` as each lands.
  `quality`, `stats()`, `debug()` are for tests.
- The camera fits the floor plus a sliver of wall across a portrait phone, the gate below
  the top 10% (HUD) of the screen; below 24 CSS px a metre it follows Quillby instead. A
  new room is built `ROOM_H + 2 + 8` m further up (an 8 m garden path between); the camera
  scrolls there in 1.15 s while Quillby is drawn walking up the path, and the new room's
  critters pop in (bosses and minis drop from the sky) once it arrives.
- A resize (a Safari toolbar showing or hiding, a rotation) never zooms: the eased distance
  is refit with the aspect, so the world keeps its scale that frame; when only the height
  changes the world keeps its place on screen and eases to the new framing. `resize()`
  draws again at once, so no frame shows a cleared or stretched canvas.
- Reads from the engine: room changes by `run.room` identity (owl rooms repeat an index),
  `room.stage` for the look; `hero.radius` (Quillby drawn 1.2x larger), `inv` (blinks),
  `shield`; enemy `state` (`windup` glows and shows a lane for `dash`/`charge` moves,
  clipped at walls; `hop`, `under`, `stun`, `idle`), `y`, `mv`, `burnT`, `slowT`,
  `poisonN`, `tx/tz` (hop and burrow landings); bullet `y`, `lob`, `t`, `life`, `tx/tz`
  (a red ring where a clod lands); shots `quill/burr/acorn/leaf/seed/orbit` with
  `element`; `run.buddies`, `run.pickups` (`spark`, `coin`, `heart`), `room.owl`.
  Events used: all in the list above plus `zap` (bolt arc), `splash`, `block`, `phase`.
- From the models: `createRig` (critters, bosses, buddies, `owl`), `createHero`,
  `createProp(role, rng, chapter)` for `wall`, `corner`, `gate` (`setOpen`), `rock`,
  `log`, `hedge`, `deco` and named outside props, `createShot(kind, element)` for quills
  and pickups. Enemy bullets are the renderer's own glowing sprites, not models.
- A chapter's walls, garden outside and floor paint are built once (`setChapter`); a room
  change paints only its floor copy and places its obstacles (about 10 ms at 6x CPU
  throttle).

## UI (`quill.js`)

Screens: home (chapter select with best room reached), gear (weapon, armour, two rings,
buddy; shop; level ups; a live 3D preview of Quillby), run (HUD: health, level and XP
bar, room n/15, coins; joystick; pause), level-up picker (three big skill cards, the run
paused), owl room choice, results (rooms cleared, coins, gear found, skills of the run),
help sheet. Save in localStorage `quill.v1` with Hookmaw's safety: re-read before every
change, a hidden tab's run saved as a pending entry with its run id, banked once.
Registration in the house style like Hookmaw: route `/quill`, app key `quill`, hub card,
icons `static/img/games/quill-*.png` rendered from the 3D hero, offline in `sw.js`.

As built (UI agent):
- Reads beyond the base API: `run.queued` (level ups still to offer after the one shown),
  `run.pending.owl`, `run.boss` (boss bar, also raised by the `boss` event), `gains` (the
  "Next:" line), `gearText` (bag rows at the owned level, shop rows at level 1),
  `CHAPTERS[i].bossName`, `GEAR[id].shop`/`drop` (-1 and a boss: found, not sold), and the
  renderer's optional `setCoinTarget(x, y)` and `onCoin(n)` (the HUD counts coins as they land).
- The loop: `readInput(); run.step(input); renderer.consume(run.events, run)`, then
  `run.events.length = 0`; a step that raises `pending` ends the frame's catch-up. While
  anything is pending no step runs and `frame(run, 1, dt)` keeps drawing. After
  `choose`/`owl` the events they raised are consumed the same way. Renderer calls are
  wrapped so a drawing error is logged once and never stops the run.
- Input: floating stick (radius 54 px, dead zone 14%, full speed at 75%, the base follows
  the thumb past the rim), WASD and arrows overriding it, read right before each tick. The
  stick ignores buttons and overlays and lets go when a level up, the owl, pause or the
  results open; cards and owl answers take taps only after 0.42 s; keys 1/2/3 pick, P and
  Escape pause, a blurred window pauses.
- Save `quill.v1`: `{v: 1, coins, gear: {id: level}, worn: {weapon, armor, rings: [id|null, id|null],
  buddy}, best: {chapterId: highest room reached}, cleared: {chapterId: times}, reached
  (highest chapter open, 0-based), chapter (selected), runs, pending, settled, toured}`.
  `toured` means the controls were learned: Quillby moved, then stood still a moment.
- First open (no runs, nothing cleared) starts chapter 1 at once, no home screen and no
  sheet; until `toured`, a ghost thumb at the bottom shows "Drag to move", then "Let go to
  shoot" (keycaps on a desktop) and leaves. The gate and owl pills show on the first three
  runs. Help opens only when asked for: the map's "?" or Help on the pause screen.
- A won chapter selects the next one (`chapter = reached`), so every path after a win (the
  results' big button, Gear then Play, the map then Play) plays the next chapter. The
  results' buttons carry the chapter they play; Replay is the small one.
- Gear is a grid per tab (bag, shop); a tile opens a sheet with what the piece does now
  and next and its one or two buttons, while the preview shows Quillby wearing it.
  `pending` is `{id, chapter, coins, drops, room}`; coins are banked minus what a settled
  entry of the same run already banked, gear and best room are sets and maxima.

## Balance check (`tools/quill-check.mjs`, `npm run check:quill`)

A bot that dodges (samples a few directions each tick, keeps away from bullets and
enemies, stops to shoot when it is safe) plays the campaign with a sensible skill
policy and a greedy gear policy: chapter 1 is cleared with starting gear some of the
time but not always; chapter 5 is not cleared fresh; the campaign clears all five within
a sensible band of runs. Plus: seeded and deterministic for a seed, a step with a full
room of bullets stays fast, and the check finishes in about a minute.

As built (engine agent): the bot weighs standing against 16 directions over the next 0.6 s,
notices a bullet 0.2 s after it appears, watches the 12 nearest, decides ten times a
second and points up to 14° off; it walks to a spot that sees a critter (within its
weapon's reach) when none is in sight, and out through the gate when a room is clear.
Skills by a fixed priority (shot shape first), Vigor when low; the owl heals below 60%
health. The campaign wears the best of each slot by the gear screen's numbers (damage a
second, health with armour and dodge), buys the cheapest of what is for sale and the
level ups of what is worn, and after two losses replays the last chapter cleared. It
holds: chapter 1 fresh won 30-90% of 48 runs and a won run ends with about 10 skills and
over x4 damage a second; chapter 5 fresh never; 24 campaigns clear all five in 12-45
runs; average tries rise chapter by chapter (about 1.4, 2.5, 3.4, 4.3, 8.5); at level 3 in
chapter 2 every weapon, armour, ring and buddy wins some runs and the weakest of a slot at
least 40% as often as the strongest; no run ever stalls; 300 bullets and a full build
step under 1 ms. A second, casual bot never reads bullets: it runs about 0.35 s in a
direction that keeps turning, stands about 0.9 s to shoot, closes in when nothing is in
sight and picks skills at random; in chapter 1 with the starting gear it must clear the
first three rooms in 40 of 48 runs, reach room 5 in 29 and win at most 12.
`NO_TIMING=1` turns the timing lines into reports. About 30 s.
