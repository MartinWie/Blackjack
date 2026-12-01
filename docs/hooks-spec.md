# Hookmaw — build spec

The contract between the people (agents) building Hookmaw. Each part has one owner and
one set of files; talk to the other parts only through the interfaces below. If an
interface must change, change it here too and say so in your report.

## The game

An original top-down 3D action RPG for phones and desktops, in the browser, fully
offline. Not a copy of any existing game: its own name, characters, look and words.

- **Maw** is a round little swamp creature, half toad, half troll: a huge mouth, stubby
  legs, a rusty chain hook slung over one shoulder. It starts small.
- **The player only moves.** Touch: a floating joystick wherever the thumb lands.
  Keyboard: WASD / arrows. No aim, no attack button.
- **Everything attacks on its own.** The hook flies at the nearest monster in reach every
  cooldown, bites in and reels it to Maw; when it arrives Maw chomps it (big damage). A
  monster that dies in Maw's mouth is **eaten**. Equipped weapons swing, throw or pulse
  on their own cooldowns.
- **Eating makes Maw grow for good.** Each monster kind feeds one stat (table below),
  kept across runs with no cap (diminishing per bite, never zero). Eating enough of a
  kind grows a **mutation** on Maw's body you can see (horns, shell plates, bat wings,
  a fat belly, …): three tiers each.
- **The player's choices are the gear.** Out of a run they pick what to carry (the hook
  is always on, plus three weapon slots), buy new gear and level it up with coins
  (levels 1–10). Gear is found as boss drops and in the shop.
- **Islands.** Five islands, each a run: survive waves for its duration, then its boss
  comes; beat the boss to clear the island and unlock the next. Dying ends the run;
  everything eaten and every coin is kept. Cleared islands can be replayed (coins, food).
- No ads, no purchases, no timers that make you wait.

## Files and owners

All under `src/jvmMain/resources/static/` unless noted.

| Part | Owner | Files |
|---|---|---|
| Engine + balance check | engine agent | `hooks/hooks-engine.js`, `tools/hooks-check.mjs` |
| 3D models + animation | models agent | `hooks/hooks-models.js` |
| Renderer (scene, camera, effects, perf) | renderer agent | `hooks/hooks-render.js` |
| UI shell, screens, input, save, page, registration | UI agent | `hooks/hooks.js`, `hooks/hooks.css`, `hooks/img/*`, `frontend/pages/hooksPage.kt`, registration in `Routing.kt`, `Apps.kt`, `hubPage.kt`, `sw.js`, `package.json`, `Dockerfile`, README/CLAUDE sections |
| Integration, review, commits | lead (me) | everything else |

Rules for everyone:
- Do not commit, push, or run git commands that change anything. The lead commits.
- Do not install or delete packages or tools. three.js 0.187 is vendored at
  `static/vendor/three/` (import it as `'three'`; the import map provides it). Nothing else.
- Do not touch other games' files.
- Test in a browser with `PORT=<yours> node tools/hooks-dev-server.mjs` (engine 8101,
  models 8102, renderer 8103, UI 8104). Playwright is at
  `/Users/martinwiechmann/Documents/Dev/Git/MarbleGame/node_modules/playwright`
  (Chromium; WebGL works headless). Put scratch scripts outside the repo, e.g. `/tmp/hooks-<part>/`.
- Copy has no em/en dashes and no invented facts. Comments short, only where they help later.
- Built for crowds: no allocations in per-frame hot loops; phones are the target.

## Loading

- `hooks-engine.js` is a classic script (IIFE) that sets `window.HooksEngine` and
  `module.exports` (so Node can run it). No three.js, no DOM.
- `hooks-models.js`, `hooks-render.js`, `hooks.js` are ES modules; they `import * as THREE from 'three'`.
- `hooks.js` is the entry (`<script type="module">`); it imports the renderer, which
  imports the models.
- The page is thin: `<div id="app">`; `hooks.js` builds the DOM. `tools/hooks-dev.html`
  has the same head as `hooksPage.kt`.

## World

- Ground plane XZ, Y up, units are metres. An island is a disc of radius `ISLAND_R`
  (engine constant, about 26) centred at the origin; water beyond it. Nothing walks
  past the shore.
- A facing `angle` is `Math.atan2(dx, dz)` (0 faces +Z).
- Fixed tick `TICK = 1/30` s.

## Engine API (`HooksEngine`)

```js
TICK, ISLAND_R
STATS        // ['hp','armor','damage','haste','speed','regen','reach','bulk','luck']
MONSTERS     // id -> {name, hp, speed, damage, radius, feeds: statId, coins, boss?: true, ...}
GEAR         // id -> {name, kind: 'hook'|'weapon', desc, ...level tables}
ISLANDS      // [{id, name, duration, boss, kinds:[monster ids], palette:{ground, water, accent}, props:[...]}]
growth(eaten)        // eaten: {monsterId: count} -> {statId: bonus}  (sqrt-ish, never capped)
mutations(eaten)     // -> {part: tier 0..3}  parts: 'horns','shell','wings','belly','spikes','tusks','glow','tail'
levelCost(gearId, level)  // coins to go from level to level+1
new Run({island, loadout: {hook: lvl, weapons: [{id, lvl}, ...up to 3]}, eaten, seed})
run.step(input)      // input {x, z} in [-1,1] each, advances one TICK
run.events           // this tick's events, emptied at the start of each step (see below)
run.hero             // {x, z, angle, hp, maxHp, radius, speed, moving, size}
run.monsters         // array (alive and dying); each {id, kind, x, z, angle, hp, maxHp, radius,
                     //   state: 'walk'|'attack'|'hooked'|'chomped'|'dying', t (seconds in state), boss}
run.shots            // [{id, kind, x, z, angle, r, t}] weapon projectiles and areas
run.hooks            // [{state: 'out'|'reel'|'back', x, z, target}] (one per hook, max 3)
run.time, run.duration, run.bossDue, run.over, run.won
run.gained           // {eaten: {kind: n}, coins, drops: [gearId...]} for this run
```

Events (`{t: ...}`): `hook` (from hero to monster id), `bite` (hook bit in), `chomp`
(monster id, damage), `eat` (kind, stat, amount), `hit` (monster id, damage, crit),
`swing`/`throw`/`pulse` (weapon id, angle), `hurt` (hero, damage), `die` (monster id),
`coin` (x, z, n), `spawn` (monster id), `boss` (monster id), `mutate` (part, tier),
`clear`, `dead`. Raise per-hit events only when `!run.quiet`; the balance check runs quiet.

As built (engine agent), on top of the above:
- Also exported: `MAX_LEVEL` (10), `SLOTS` (3), `MAX_ALIVE`, `STAT_INFO` (stat -> {name,
  rate, fmt with `{n}`, desc}), `PARTS` (part -> {stats, tiers}), `heroStats(eaten)` (the
  numbers a run plays with), `gearStats(id, lvl)`, `gains(id, lvl)` (what that level adds,
  a few words), `hashSeed`, `rng`.
- `Run` options: `island` is an index 0..4 (an id or the island object also work),
  `owned: [gearIds]` (a boss drops its island's gear only if it is not owned), `quiet`.
  Starting gear: `{hook: 1, weapons: [{id: 'cleaver', lvl: 1}]}`.
- `ISLANDS[i]` also has `n` (1..5), `drop` (gear id the boss drops), `hpMul`, `dmgMul`,
  `coinMul`, `rate`, `horde`, `ramp`, `weights`. `GEAR[id]` has `price` (shop),
  `shop` (islands cleared before it is sold), `drop` (boss id), `levels[1..10]`.
  `levelCost(id, 0)` is the price; `levelCost(id, 10)` is null.
- A boss monster has `feeds` and `feeds2`, `phase` (1..3, angrier below 66% and 33%
  health) and `move` (the move it is winding up or doing while `state === 'attack'`:
  `{kind: 'sweep'|'slam'|'charge', r, windup}`, `mode` 1 wind-up, 2 charging, 3 recovering).
  Every monster also has `fly` (bats, wisps) and `hitT` (run time of its last hit).
- `run.bossDue` is a boolean: true once the boss is on the island; `run.boss` is it.
- `run.hooks[i].state` is also `'idle'` while the hook sits on Maw's shoulder.
- Shot kinds: `boomerang`, `glob` (spit in flight), `splash` (where it hit, r = splash
  radius), `shockwave` (slam, r grows to its radius), `cloud` (stink, r), `thorn` (orbit).
  `life` is a shot's whole duration in seconds, `t` its age. The cleaver is only a
  `swing` event.
- An eaten monster raises `chomp`, `eat` and `die`, is `chomped` for 0.15 s, then
  `dying` (0.7 s) like any other. A boss is never reeled: the hook bites (`bite`) and
  tears a chunk out (`hit`). A dead boss raises `die`, two `eat`s (its two stats), and
  `clear`; every other monster then goes `dying` without paying.
- Event fields: `hook` {id, hook}, `bite` {id, hook}, `chomp` {id, damage, crit},
  `eat` {id, kind, stat, amount}, `hit` {id, damage, crit}, `swing`/`throw`/`pulse`
  {weapon, angle}, `hurt` {damage, id of the biter}, `die` {id, kind}, `spawn` {id, kind},
  `boss` {id, kind}.
- Hero, monsters, shots and hooks carry `px`, `pz` (position before this step).

## Monsters

Original creatures, chunky low-poly, each with a clear silhouette and colour.

| id | creature | feeds | island(s) |
|---|---|---|---|
| `slime` | green jelly blob | `hp` | 1, 2 |
| `beetle` | armoured dung beetle | `armor` | 1, 3 |
| `boar` | tusked swamp boar | `damage` | 1, 4 |
| `bat` | big-eared cave bat (flies) | `haste` | 2, 5 |
| `shroom` | walking mushroom | `regen` | 2 |
| `imp` | quick little horned imp | `speed` | 3, 4 |
| `crab` | shore crab with one big claw | `reach` | 1, 3 |
| `golem` | mossy rock golem, slow | `bulk` | 4, 5 |
| `wisp` | glowing marsh wisp (floats) | `luck` | 5 |

Bosses (one per island, 4–6x scale, extra parts): `crabking` (1), `mothermold` (2, a
giant mushroom), `dunebeetle` (3), `emberboar` (4), `frostgolem` (5). A boss feeds two
stats and drops gear on its first defeat.

## Gear

The hook is always carried; three weapon slots. Levels 1–10.

| id | kind | what it does |
|---|---|---|
| `hook` | hook | flies at the nearest monster, reels it in, Maw chomps. Levels: reach, cooldown, reel speed, chomp damage; 2 hooks at 5, 3 at 10 |
| `cleaver` | weapon | a wide swipe at the nearest monster (starter) |
| `boomerang` | weapon | bone boomerang thrown out and back, pierces |
| `spit` | weapon | acid glob at the nearest monster, splashes |
| `slam` | weapon | belly slam: a shockwave around Maw |
| `thorns` | weapon | thorns orbit Maw |
| `stink` | weapon | a stink cloud around Maw, damage over time |

## Islands

| # | name | look | monsters | boss |
|---|---|---|---|---|
| 1 | Mudflat Shore | wet sand, reeds, driftwood | slime, crab, beetle, boar | crabking |
| 2 | Glowcap Grove | dark moss, glowing mushrooms | slime, shroom, bat | mothermold |
| 3 | Bone Dunes | pale sand, ribs, cacti | beetle, imp, crab | dunebeetle |
| 4 | Cinder Rocks | black rock, lava cracks | boar, imp, golem | emberboar |
| 5 | Frost Spire | snow, ice shards, pines | bat, golem, wisp | frostgolem |

## Models API (`hooks-models.js`)

```js
export const PALETTE                   // shared colours (hex), islands.<theme> too
export const MATERIALS                 // {toon, glow, fx}: shared; clone before patching
export const RIG_KINDS, PROP_KINDS, SHOT_KINDS
export function createHero()            // -> {root: Object3D, update(anim), setMutations({part: tier}), setWeapons([ids])}
export function createRig(kind)         // monsters and bosses, for instancing:
                                        // -> {kind, root, parts: [{node, geometry, material, matrix}], pose(anim),
                                        //     scale, height, flyer, boss}
export function createProp(kind, rng)   // static scenery in world metres -> Object3D (toon mesh + optional glow mesh)
export function createShot(kind)        // weapon visual -> one Mesh (instanceable), null for unknown kinds
export function renderIcon(kind, id, size)  // 'gear' | 'monster' | 'mutation' | 'hero' | 'prop' -> PNG data URL (cached), '' without WebGL
```

`anim` is `{t, walk (0..1), attack (0..1 phase), hit (0..1), dying (0..1), hooked (bool),
chomp (0..1, hero only), hookOut (bool, hero only, optional)}`. `walk` is how much the
creature walks (0 idle, 1 full stride); the stride itself is timed from `t`, so offset `t`
per instance to keep a crowd out of step. For the hero, `attack` is the weapon swing (the
cleaver arm) and `chomp` the bite; `hookOut` hides the hook hanging at its hip.
`pose(anim)` sets local transforms of the rig's nodes, then refreshes each part's
`matrix` (root-relative; equal to `node.matrixWorld` while root has no parent and an
identity transform), which the renderer copies into one `InstancedMesh` per part. A part
with `node.visible === false` should be skipped. Rigs have at most 8 parts and face +Z.

Scale: a rig is modelled at footprint radius 1; `rig.scale` is its world scale (the engine
radius, x1.1 for normal monsters so small ones read). `height` is the model's top in
model units, `flyer` marks bat and wisp (they hover about 1.5 units up). Maw is built for
`hero.size` 1 with footprint radius about 0.9; its hook chain leaves the right shoulder.

Props (world metres, base at the origin, turn and scale them yourself): shore `reeds`,
`driftwood`, `puddle`, `rock`; grove `glowcap`, `mushroom`, `mossrock`, `stump`; dunes
`ribs`, `cactus`, `skull`, `dune`; cinder `lavacrack`, `basalt`, `emberrock`, `deadtree`;
frost `pine`, `iceshard`, `snowrock`, `icicle`. Unknown kinds fall back to a rock.

Shots: `swipe` (cleaver arc), `boomerang`, `glob` (spit), `splash`, `ring` (slam), `thorn`,
`cloud` (stink), `hook` (point leads +Z, eye at the back), `chain` (one link along Z),
`coin`; weapon ids work as aliases. Flat ones lie in XZ with radius about 1; fading ones
use `MATERIALS.fx` (transparent).

## Renderer API (`hooks-render.js`)

```js
export const STAT_STYLE                // stat -> [short label, colour], as the pops show them
export function createRenderer(canvas) // -> {
//   setIsland(island | index | id), setHero(eaten, loadout), consume(events, run?),
//   frame(run | null, alpha, dt), resize(), setQuality('auto' | 'high' | 'medium' | 'low' | 0..4),
//   preview(kind | null, id), setCoinTarget(x, y), onCoin (settable callback), dispose(),
//   quality (getter), stats(), debug() }
```

It draws `run` as it is after the last step, interpolating positions with `alpha` between
the engine's `px/pz` and `x/z`; `consume(events, run)` after each step turns the events
into effects (pass `run` so a new run is picked up before its first frame). Instanced
monsters (one InstancedMesh per rig part, posed through the shared rig), blob shadows, a
follow camera tilted 55° that keeps ~8.6 m of ground across (Maw's body about 100 px on a
390 px phone) and pulls back in step with `hero.size`, effects for every event, and a
pixel-ratio step-down (2, 1.5, 1.25, 1, 0.8) after frames run long for about a second.
`frame(null, …)` without a preview draws the island turning slowly behind Maw.
`preview(kind, id)`: `'hero'` (Maw with the mutations and gear from `setHero`), `'gear'`
(Maw carrying only that weapon), `'monster'` (that rig walking), `null` to leave; it draws
into the same canvas with a transparent background. Text pops and the hurt and boss
vignettes are a pointer-events-free div placed right after the canvas in its parent.

How `hooks.js` drives it (one renderer, one canvas, moved between the gear screen and the
run; `resize()` is called after every move and on window resize):
- The run: `preview(null)`, `setIsland(island)`, `setHero(eaten, loadout)`, then per tick
  `run.step(input); renderer.consume(run.events, run)`, and per animation frame
  `frame(run, alpha, dt)`. A paused run gets no `frame` calls, except one with dt 0 when the screen is resized. Coins fly to the HUD's
  counter: `setCoinTarget(x, y)` (0..1 of the canvas from the top left) and `onCoin(n)`,
  called as each lands, which the HUD counts up.
- The gear screen: `setHero(eaten, loadout)` then `preview('hero')`, a slow turntable of
  Maw with its mutations and carried gear; `frame(null, 1, dt)` draws it every animation
  frame. A change of gear calls `setHero` alone, and the preview eases to the new frame
  (`preview` frames at once). `setIsland` (a new run) leaves preview mode.
- The camera's fit to the view follows a resize at once; only its zoom (Maw's size, the
  boss, the end) eases, so a resize never plays as a zoom. `resize()` does nothing when
  the canvas kept its size. The run's view is `100lvh` tall from the top, so Safari's bars
  coming and going never resize it.
- Screen space: up on the screen is -Z, right is +X; the joystick and the keys send
  `{x, z}` in those terms.

## UI (`hooks.js`)

Screens: home (island map, the picked island's monsters and boss clock, Gear and one big
Play naming the island), gear (Maw's preview over the four slots; a Gear tab of tiles for
every piece, owned, for sale or locked, with one detail card that carries, levels up or
buys; a Maw tab of stats from eating and the mutations), run (HUD: health, the boss's
face and clock, food eaten, coins; joystick; pause), results (coins, food, eaten, stats
grown, drops, unlocks; one big button and Gear and Map under it), help sheet behind "?".
Show, don't tell: a few words at most, nothing opens by itself.

A first visit (no runs in the save) goes straight into island 1, with a ghost of the stick
until Maw first moves; later firsts (the first boss) get one toast. Those cues are kept in
the save's `tips`. After a win the next island is the picked one, so every way back to
Play (results, gear, map) plays it. Save in localStorage `hooks.v1`. Registration in the house style like Cell Survivor: route `/hooks`, app key
`hooks`, hub card, icons in `static/img/games/hooks-*.png`, offline in `sw.js`.

## Balance check (`tools/hooks-check.mjs`, `npm run check:hooks`)

A bot that kites (moves away from the crowd, toward food) plays the campaign: island 1
is cleared with the starting gear most of the time; island 5 is not cleared fresh; a
greedy campaign (bank coins and food, buy and level the best gear, replay) clears all
five within a sensible band of runs. Plus the engine is seeded and deterministic for a
seed, and a step with a full crowd stays fast.
