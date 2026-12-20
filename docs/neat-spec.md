# Neatly spec

A cozy tidy up puzzle at `/neat`. Pure client, offline, no timers, no money, no ads.

## Files

| File | Role |
|---|---|
| `static/neat/neat-engine.js` | Rules, level generator, solver, hint. No DOM, no `Math.random`, no float maths in generation. UMD (`window.NeatEngine` or `module.exports`). |
| `static/neat/neat-shapes.js` | Generated: a 32 x 32 opaque mask per sprite (`NeatShapes`), loaded before the engine. |
| `static/neat/neat.js` | The page: draws the engine's state and plays its events back. Never decides an outcome. |
| `static/neat/neat.css` | Layout and motion (transforms and opacity only in motion). |
| `static/neat/img/items.webp` | Item atlas: 8 columns (`SPRITES`) by 10 rows (categories, `CATS` order), 80 items, shadows baked in. |
| `static/neat/img/room-<key>.webp` | One illustrated room scene per room, calm in the middle where items lie. |
| `tools/neat-art.cjs` | Builds the art from `~/Documents/Dev/Git/neat-art-src` (sources not in the repo). |
| `tools/neat-shapes.cjs` | Bakes `neat-shapes.js` from `img/items.webp` (Playwright). Rerun after the art changes, then tune. |
| `tools/neat-check.mjs` | `npm run check:neat`; `--tune` rewrites `PICK`. |
| `tools/neat-taps.mjs` | Playwright on the dev twin: 8 taps 60 ms apart all taken in order, flights start at once; drag, spring back, covered items stay put. |
| `tools/neat-dev.html` | Dev twin of `neatPage.kt`: `GAME=neat PORT=8131 node tools/game-dev-server.mjs`. |

## Rules

- The floor is `W x H` = 1000 x 1000 units. Item `{id, cat, sp, x, y, s, rot, z}`; `x, y` its centre, `s` its size, drawn as an `s` square rotated `rot` degrees about its centre.
- Shapes: each sprite's mask cells are mapped through both items' rotation (integer sine table) and size. `hides(A, B)` counts B's opaque cells under A's opaque cells.
- A covers B when `A.z > B.z` and A hides at least `COVER` = 8 percent of B. An item is free when nothing that covers it is left. Boards keep every overlapping pair under `TOUCH` = 3 or at `CLEAR` = 14 percent and over, and every item at least `peek` (45 down to 30) percent in sight.
- Boxes come from `L.queue` (a category per box), `L.open` at a time (2, or 1 on a board that mixes fewer kinds), each taking `L.cap` items.
- A tapped free item goes to the open box of its category with room, else to the tray.
- A full box closes. An empty slot takes the first queue box whose category is not open already (never two open boxes of one kind; a slot stays empty while only open kinds are left) and that box takes matching items out of the tray, oldest first, until full (it may close again at once).
- One item more than the tray holds (`TRAY` = 5) loses. All boxes closed wins.
- Extra slot raises the tray to 6 for this level and takes an overflowing item back in. Undo replays the actions without the last tap. Hint is the first tap of a solver win from the current state.
- Stars: 3 if the tray never got deeper than the level's own winning order (`L.par`), 2 within two more, else 1.

## Levels

- 100 track levels in 8 rooms (`ROOMS`, 12 or 13 each), then endless rooms (cycling the house at the top of the curve).
- `knobs(t)` sets item count (21 to 45), box size (3, then 4 from about level 45), the chance of a single open box (none before level 13, then a quarter rising to most), categories (3 on level 1, then 4 to 7; a single box board mixes 3, or 4 at the top), how often and how deep the winning order parks items in the tray, how much items pile up, how often they stack on the latest ones, and how much of each must stay in sight.
- `build` plays a winning order on the real rules, then places items bottom up in reverse order, so every board is solvable from the start without power-ups.
- Each track level draws 36 candidate boards (`variant(n, v)`); `PICK[n - 1]` (base 36) names the one nearest the curve, as two careless bots measure it: a random tapper (any free item) should lose about a tenth of levels 1 to 5, half around 30 and most from 80; a casual player (what fits, else any) never loses the first five and about two thirds at the end. Changing the generator, the shapes or the rules means rerunning `--tune` and updating `GOLDEN` in the check (the stamp includes who covers whom).
- The solver tries eager search first (while anything fits a box, only boxing), then every move with the budget left.
- Sprites are dealt from a stream of their own (`dress`), before placing (placement depends on shape): each category runs through all its sprites before one repeats.
- The queue spreads each category's boxes out, so a box rarely waits for its kind; `check:neat` asserts no two open boxes share a kind in random play on every level.

## Engine API

`level(n)`, `endless(n)`, `stamp(L)` (fingerprint), `contains(it, x, y)` (is a floor point on the item's opaque shape), `hides(a, b)`, `variant(n, v)`, `start(L)`, `tap(st, id)` returns events or null, `addSlot(st)`, `replay(L, actions)`, `free(st)`, `isFree(st, id)`, `slotFor(st, cat)`, `solve(st, budget)`, `hint(st)`, `moves(st)`, `stars(L, peak)`, `clone(st)`.

Events, in order: `box {id, slot, box}`, `tray {id, at}`, `close {slot, box}`, `open {slot, box}`, `flush {id, slot, box, from}`, `lost`, `won`.

## Page

- The engine takes every tap at once and its flight starts at once, whatever is still playing. A box that opens gets its element at the tap that opens it (hidden, laid out), so later taps fly to it; a flight into a box still sliding in takes as long as that, then lands. Box changes (lid, slide in, tray emptying into it) play in order on a track per slot; a slot that is behind plays them at double speed. The win card waits for every track and landing.
- Input: a press on a covered item shakes it and lifts what lies on it. A press on a free item that lets go within 9 px is a tap (taken on release). Moving further lifts it: a ghost follows the finger, raised a little, with a shadow; its open box or the tray light up under it. Dropped on its open box or on the tray it is taken (where a tap would send it); anywhere else, another box included, it springs back. Several fingers work at once, one item each.
- Hit test: the top item whose shape is under the finger; in a gap, a free item within 14 px.
- Save `neat.v1`: mode, level, unlocked, endless count, stars per level, the pouch (`undo`, `slot`, `hint`), `mute`, `coached`, and the board in progress as `{mode, n, sig, actions}`; `sig` holds the board's `stamp`, so saved taps never replay onto a changed board.
- A win is credited on the winning tap, before its animation, so leaving early never loses it.
- A win credits the next level and always leads forward: after level 100, endless rooms.
- The pile is fitted by its bounding box and drawn as is (never transposed: shapes would no longer match). The square floor keeps items as large as the old transposed layout on short and landscape screens.
- Layout: `html` has a solid background (the floor tone, never white) and `body` is pinned to the viewport (`position: fixed; inset: 0`) with `.app` at `height: 100%`, so the document can never be taller than the window and Safari never scrolls the HUD under its status bar.
- A finished board's card (won or lost) replaces the dock; a won floor shows the before photo, centred.
- Power-ups only come from the shared gift drop (`Gift.show`, 1 in 7 after a win).
- First visit: level 1 with a ghost thumb on the first two taps, nothing else.
- Sound is synthesized with WebAudio (no files); the Rules sheet holds the toggle.
