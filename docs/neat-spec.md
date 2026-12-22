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
| `static/neat/img/room-<key>.webp` | One wide illustrated room per room (2376 x 900, 2.64 : 1 like the floor), furniture along the back wall and the ends, open floor below. Sources `wide-<key>.png`. |
| `tools/neat-art.cjs` | Builds the art from `~/Documents/Dev/Git/neat-art-src` (sources not in the repo). |
| `tools/neat-shapes.cjs` | Bakes `neat-shapes.js` from `img/items.webp` (Playwright). Rerun after the art changes, then tune. |
| `tools/neat-check.mjs` | `npm run check:neat`; `--tune` rewrites `PICK`. Per level work runs on worker threads. |
| `tools/neat-taps.mjs` | Playwright on the dev twin: 8 taps 60 ms apart all taken in order, flights start at once; drag, spring back, covered items stay put; swipes pan, coast and spring back; a full room pans at full frame rate on a slowed processor. |
| `tools/neat-dev.html` | Dev twin of `neatPage.kt`: `GAME=neat PORT=8131 node tools/game-dev-server.mjs`. |

## Rules

- The floor is `W x H` = 2640 x 1000 units, about 2.5 to 3 portrait screens wide; items keep `BACK` = 90 units clear of the back wall. Item `{id, cat, sp, x, y, s, rot, z}`; `x, y` its centre, `s` its size, drawn as an `s` square rotated `rot` degrees about its centre.
- Shapes: each sprite's mask cells are mapped through both items' rotation (integer sine table) and size. `hides(A, B)` counts B's opaque cells under A's opaque cells.
- A covers B when `A.z > B.z` and A hides at least `COVER` = 8 percent of B. An item is free when nothing that covers it is left. Boards keep every overlapping pair under `TOUCH` = 3 or at `CLEAR` = 14 percent and over, and every item at least `peek` (45 down to 30) percent in sight.
- Boxes come from `L.queue` (a category per box), `L.open` at a time (2 or 3, see `kinds`), each taking `L.cap` items.
- A tapped free item goes to the open box of its category with room, else to the tray.
- A full box closes. An empty slot takes the first queue box whose category is not open already (never two open boxes of one kind; a slot stays empty while only open kinds are left) and that box takes matching items out of the tray, oldest first, until full (it may close again at once).
- One item more than the tray holds (`TRAY` = 5) loses. All boxes closed wins.
- Extra slot raises the tray to 6 for this level and takes an overflowing item back in. Undo replays the actions without the last tap. Hint is the first tap of a solver win from the current state.
- Stars: 3 if the tray never got deeper than the level's own winning order (`L.par`), 2 within two more, else 1.

## Levels

- 100 track levels in 8 rooms (`ROOMS`, 12 or 13 each; each orders all ten categories, most at home first), then endless rooms (cycling the house at the top of the curve).
- `knobs(t)` sets item count (42 to 160, 120 and more from level 70), box size (3, then 4 from about level 45), `kinds` (the mixes of open boxes and categories a board may draw: 2 boxes with 7 or 8 categories at first, later also 3 boxes with 8 to 10), how often and how deep the winning order parks items in the tray, the number of piles (3 to 6), their most layers (4 to 12), the share of loose items, how often an item lands on the top of its pile, and how much of each must stay in sight.
- `build` plays a winning order on the real rules, then places items bottom up in reverse order, so every board is solvable from the start without power-ups.
- `place` spreads the piles across the room (`heaps`), nearer the back and the front by turns. An item goes onto a pile, on its top or beside any other of it, within a reach that grows with the pile; some lie loose. A full pile hands it to the next; if none takes it, a scattered walk over the room finds a legal spot. From level 70 at least three places in the room run five layers deep or more.
- Each track level draws 36 candidate boards (`variant(n, v)`); `PICK[n - 1]` (base 36) names the one nearest the curve, as two careless bots measure it: a casual player (what fits, else any) should lose about 30 percent of level 1, climbing to over 70 percent late, and a random tapper (any free item) at least 60 percent of level 1, 85 by level 20 and nearly always after. There is no warm up: level 1 already needs planning. Changing the generator, the shapes or the rules means rerunning `--tune` and updating `GOLDEN` in the check (the stamp includes who covers whom).
- The solver tries eager search first (while anything fits a box, only boxing), then every move with the budget left. The hint first tries the level's own winning order without what is gone, then the solver with a small budget (`HINT_NODES`), so it stays quick on a full room.
- Sprites are dealt from a stream of their own (`dress`), before placing (placement depends on shape): each category runs through all its sprites before one repeats.
- The queue spreads each category's boxes out, so a box rarely waits for its kind; `check:neat` asserts no two open boxes share a kind in random play on every level.

## Engine API

`level(n)`, `endless(n)`, `stamp(L)` (fingerprint), `contains(it, x, y)` (is a floor point on the item's opaque shape), `hides(a, b)`, `variant(n, v)`, `start(L)`, `tap(st, id)` returns events or null, `addSlot(st)`, `replay(L, actions)`, `free(st)`, `isFree(st, id)`, `slotFor(st, cat)`, `solve(st, budget)`, `hint(st)`, `moves(st)`, `stars(L, peak)`, `clone(st)`.

Events, in order: `box {id, slot, box}`, `tray {id, at}`, `close {slot, box}`, `open {slot, box}`, `flush {id, slot, box, from}`, `lost`, `won`.

## Page

- The engine takes every tap at once and its flight starts at once, whatever is still playing. A box that opens gets its element at the tap that opens it (hidden, laid out), so later taps fly to it; a flight into a box still sliding in takes as long as that, then lands. Box changes (lid, slide in, tray emptying into it) play in order on a track per slot; a slot that is behind plays them at double speed. The win card waits for every track and landing.
- Input: a tap on a covered item shakes it and lifts what lies on it. A press on a free item that lets go within 9 px is a tap (taken on release). Moving further lifts it: a ghost follows the finger, raised a little, with a shadow; its open box or the tray light up under it. Dropped on its open box or on the tray it is taken (where a tap would send it); anywhere else, another box included, it springs back. Several fingers work at once, one item each.
- Pan: a mostly sideways swipe from the bare floor or a covered item moves the room (from a gap within a fingertip of a free item too); up or down does nothing. It coasts, and past an end it gives less and less and springs back. A finger that catches a fast moving room only stops it. Wheel, trackpad and arrow keys pan as well.
- The room (`.pan`: background and items) is one layer moved by one `translate3d`, written by `paintPan` from one animation frame loop that reads no layout; `will-change` stays on, since making the layer at each swipe repaints the whole room. It is placed on whole device pixels. Covered items use a dimmed copy of the sheet baked once at load (`bakeDim`); a CSS filter does it only until that is ready.
- Where you are: a slim bar at the bottom, a soft shade at an edge with more room behind it, and a glow in the box's colour at an edge while an item that fits an open box lies off that side (the nearest one decides the colour).
- Opening a level pans across the whole room, then to where play starts: the view with the most items that fit a box (`homeX`). Reduced motion, a restart and a board in progress go there at once. Hint and Undo bring their item into view.
- Hit test: the top item whose shape is under the finger; in a gap, a free item within 14 px.
- Save `neat.v1`: mode, level, unlocked, endless count, stars per level, the pouch (`undo`, `slot`, `hint`), `mute`, `coached`, and the board in progress as `{mode, n, sig, actions}`; `sig` holds the board's `stamp`, so saved taps never replay onto a changed board.
- A win is credited on the winning tap, before its animation, so leaving early never loses it.
- A win credits the next level and always leads forward: after level 100, endless rooms.
- The room fills the page from its top edge down to the dock, edge to edge; its width follows its height. The buttons float over it at `--top`, and the items start at `view.y` (the same height): the generator leaves the top tenth free, so no item starts under a button. In landscape the buttons sit in the side column and `view.y` is 0.
- The shelf is centred while every box fits, else it slides along with the open boxes; the bar under the level number fills green as boxes close.
- Layout: `html` has a solid background (the floor tone, never white) and `body` is pinned to the viewport (`position: fixed; inset: 0`) with `.app` at `height: 100%`, so the document can never be taller than the window and Safari never scrolls the HUD under its status bar. On the iPhone Home Screen `html` is taller by the top inset (at most `100lvh`), which iOS leaves out of the page's height, and `--top` clears the blur below the status bar.
- The dock is one row of boxes, then the tray with the three power-ups beside it. An extra slot shrinks the wells rather than widening the tray.
- A finished board's card (won or lost) replaces the dock and shelf, and may stand taller than them; a won floor shows the before photo of the whole room, centred.
- Power-ups only come from the shared gift drop (`Gift.show`, 1 in 7 after a win).
- First visit: level 1 with a ghost thumb on the first two taps, nothing else.
- Sound is synthesized with WebAudio (no files); the Rules sheet holds the toggle.
