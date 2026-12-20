# Neatly spec

A cozy tidy up puzzle at `/neat`. Pure client, offline, no timers, no money, no ads.

## Files

| File | Role |
|---|---|
| `static/neat/neat-engine.js` | Rules, level generator, solver, hint. No DOM, no `Math.random`, no float maths in generation. UMD (`window.NeatEngine` or `module.exports`). |
| `static/neat/neat.js` | The page: draws the engine's state and plays its events back. Never decides an outcome. |
| `static/neat/neat.css` | Layout and motion (transforms and opacity only in motion). |
| `static/neat/img/items.webp` | Item atlas: 8 columns (`SPRITES`) by 10 rows (categories, `CATS` order), 80 items, shadows baked in. |
| `static/neat/img/room-<key>.webp` | One illustrated room scene per room, calm in the middle where items lie. |
| `tools/neat-art.cjs` | Builds the art from `~/Documents/Dev/Git/neat-art-src` (sources not in the repo). |
| `tools/neat-check.mjs` | `npm run check:neat`; `--tune` rewrites `PICK`. |
| `tools/neat-dev.html` | Dev twin of `neatPage.kt`: `GAME=neat PORT=8131 node tools/game-dev-server.mjs`. |

## Rules

- The floor is `W x H` = 1000 x 1250 units. Item `{id, cat, sp, x, y, s, rot, z}`; `x, y` its centre, `s` its size.
- A covers B when `A.z > B.z` and their footprints overlap (`dist < 0.39 * (sA + sB)`). An item is free when nothing that covers it is left.
- Boxes come from `L.queue` (a category per box), `L.open` at a time, each taking `L.cap` items.
- A tapped free item goes to the leftmost open box of its category with room, else to the tray.
- A full box closes. An empty slot takes the first queue box whose category is not open already (never two open boxes of one kind; a slot stays empty while only open kinds are left) and that box takes matching items out of the tray, oldest first, until full (it may close again at once).
- One item more than the tray holds (`TRAY` = 5) loses. All boxes closed wins.
- Extra slot raises the tray to 6 for this level and takes an overflowing item back in. Undo replays the actions without the last tap. Hint is the first tap of a solver win from the current state.
- Stars: 3 if the tray never got deeper than the level's own winning order (`L.par`), 2 within two more, else 1.

## Levels

- 100 track levels in 8 rooms (`ROOMS`, 12 or 13 each), then endless rooms (cycling the house at the top of the curve).
- `knobs(t)` sets item count (21 to 45), box size (3, then 4 from about level 45), open boxes (3 for the first five, then 2), categories (3 to 7), how often and how deep the winning order parks items in the tray, and how much items pile up.
- `build` plays a winning order on the real rules, then places items bottom up in reverse order, so every board is solvable from the start without power-ups.
- Each track level draws 36 candidate boards (`variant(n, v)`); `PICK[n - 1]` (base 36) names the one the casual bot found nearest the curve. Changing the generator or the rules means rerunning `--tune` and updating `GOLDEN` in the check.
- Sprites are dealt from a stream of their own (`dress`): each category runs through all its sprites before one repeats, and more art never moves a board.
- The queue spreads each category's boxes out, so a box rarely waits for its kind; `check:neat` asserts no two open boxes share a kind in random play on every level.

## Engine API

`level(n)`, `endless(n)`, `stamp(L)` (fingerprint), `variant(n, v)`, `start(L)`, `tap(st, id)` returns events or null, `addSlot(st)`, `replay(L, actions)`, `free(st)`, `isFree(st, id)`, `slotFor(st, cat)`, `solve(st, budget)`, `hint(st)`, `moves(st)`, `stars(L, peak)`, `clone(st)`.

Events, in order: `box {id, slot, box}`, `tray {id, at}`, `close {slot, box}`, `open {slot, box}`, `flush {id, slot, box, from}`, `lost`, `won`.

## Page

- The engine takes every tap at once. Flights into a box already on screen start at once; anything after a tap that closes a box waits until the new box is in and the tray has emptied into it.
- Save `neat.v1`: mode, level, unlocked, endless count, stars per level, the pouch (`undo`, `slot`, `hint`), `mute`, `coached`, and the board in progress as `{mode, n, sig, actions}`; `sig` holds the board's `stamp`, so saved taps never replay onto a changed board.
- A win is credited on the winning tap, before its animation, so leaving early never loses it.
- A win credits the next level and always leads forward: after level 100, endless rooms.
- The pile is fitted by its bounding box; on a floor wider than tall it is drawn transposed (x and y swapped), a mirror that keeps every overlap, so items stay large on short screens.
- A finished board's card (won or lost) replaces the dock; a won floor shows the before photo, centred.
- Power-ups only come from the shared gift drop (`Gift.show`, 1 in 7 after a win).
- First visit: level 1 with a ghost thumb on the first two taps, nothing else.
- Sound is synthesized with WebAudio (no files); the Rules sheet holds the toggle.
