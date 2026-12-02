# Heist Hop: spec

The contract between the engine, the page and the check. Change an interface here first.

## The game

An original party platformer for phones, offline. Masked mouse thieves raid a one-screen
bank vault guarded by a cat; the chest of gold sits at the far end.

- **Controls.** The thief runs by itself and turns around when it runs into a wall on the
  ground. One tap jumps; a tap while touching a wall in the air jumps off it, the other way.
  Touch anywhere off the buttons, or Space / Up / W.
- **A match** (solo, against three bots): every round 1) the party box offers players + 1
  pieces and whoever trails picks first, 2) everyone puts their piece in the shared vault,
  3) the heist: all thieves run at once as ghosts that do not collide, 4) scoring. The vault
  keeps its pieces from round to round.
- **Scoring.** Gold only when some thieves reach the chest and some do not: 10 for each who
  gets out, 5 more for the first (when more than one got out), 3 to a piece's owner for
  each rival it catches. Everyone out or nobody out: nobody scores. First to 40 wins; after
  12 rounds the most gold wins (ties share).
- **Own vaults.** Pick a base vault, place up to 12 pieces, clear it once, share it as a
  link. Friends raid it (tries and best time kept per vault) and send a result link back,
  which shows their time and replays their run.
- Live rooms for 2 to 4 phones are not built yet (see "Rooms" below).

## Files

All under `src/jvmMain/resources/static/heist/` unless noted.

| File | What |
|---|---|
| `heist-engine.js` | every rule: physics, vaults, pieces, solver, match, bots, links. Classic script, `window.HeistEngine` + `module.exports`, no DOM |
| `heist-bot.js` | worker: `importScripts` the engine, answers `botOp(op, data)` |
| `heist.js` | the page: builds the DOM, match flow, builder, raids, input, loop, canvas |
| `heist.css` | styles; the top of the screen is `var(--top)` |
| `img/` | generated WebP art (see `tools/heist-art.cjs`, sources outside the repo) |
| `frontend/pages/heistPage.kt`, `tools/heist-dev.html` | the page head, kept in step |
| `tools/heist-check.mjs` | `npm run check:heist`, also in the Dockerfile |

Dev: `GAME=heist PORT=8130 node tools/game-dev-server.mjs`, page at `/heist`.

## Units and the world

- Fixed tick `TPS = 60`. Integers only in the engine (no `Math.random`, sin, cos, pow,
  hypot, sqrt): the check scans the source.
- A tile is `U = 256` units. A vault is `COLS x ROWS` = 11 x 17 tiles including its border
  walls; y grows downward. Cell (c, r) spans x `c*U..(c+1)*U`, y `r*U..(r+1)*U`.
- The thief's box: `HW` half width (72), `BH` height (176); `x` is its middle, `y` its feet.
- `LAYOUTS[i]`: `{name, rows}` with `#` wall, `S`/`s` start running right/left, `C` chest.
  `INFO[i]`: `{base, sc, sr, sd, cc, cr, name}`. Every layout must be clearable empty.

## Pieces

`PIECES[k]` (`KIND.SAW .. KIND.BOMB` = 0..7): saw, spikes, guard, turret (Cannon), crumble,
spring, plank, bomb (Dynamite). `floor: true` pieces need something solid under them (a wall,
plank, crumble or cannon). A piece in a vault is `{k, c, r, d, o}`: `d` 0 faces right, 1
left (cannons); `o` the owner's seat or -1.

| piece | rule |
|---|---|
| saw | circle of `SAW_R` at the cell's middle |
| spikes | box over the cell's bottom 92 units |
| guard | walks its floor between walls and edges, ping-pong, as a function of the tick (`guardX`, `guardDir`); one guard per 3 cells of a row |
| turret | solid; fires every 100 ticks along its row until a wall (`eachBolt` for drawing) |
| crumble | solid; standing on it starts it: shakes `CR_FALL` ticks, gone `CR_BACK`, back once nobody is in its cell. Per thief |
| spring | a falling or walking thief touching it is thrown up (`SPRING`) |
| plank | two solid cells |
| bomb | never stays: removes every piece within one cell |

`canPlace(vault, k, c, r)` returns `''` or a reason (`outside`, `taken`, `floor`, `guard`).
Reserved cells: the start, the cell above it and the one ahead, the chest.
`withPiece(vault, piece)` returns a new vault (bombs clear instead).

## A run

`world(vault, margin)` makes a vault ready to run; `margin` widens every hazard (the
solver's room for error). The state of a run is one `Int32Array` (`start(W)`), fields by
`S`: `T, X, Y, VY, DIR, FLAGS (F.GROUND | F.WALL), WS (wall side), STATUS, CAUSE, EV, CR..`
(crumble timers). `step(W, st, tap)` advances one tick; `tap` is whether a tap arrived
since the last tick. `STATUS`: `RUNNING, WON, CAUGHT, TIMEOUT` (`LIMIT` = 30 s). `CAUSE` is
the index of the piece that caught him. `EV` holds this tick's events as bits
(`EV.JUMP, WALLJUMP, LAND, BOUNCE, CRUMBLE, CAUGHT, WON, TURN, TAP`).

Feel: a jump clears 3 tiles, a wall jump about 2.6; `COYOTE` ticks after leaving a floor or
wall still jump; a tap up to `BUFFER` ticks early is kept until it can jump. The page reads
taps right before each tick and gives each tick at most one, so no tap is lost.

A run is its tap ticks: `replay(W, taps)` -> `{status, t, cause, won}`.

## Solver and bots

- `solve(Wor vault, {cap, from})` -> `{taps, t}` or null: breadth first over ticks, a tap
  tried only where it would jump, states merged by place and speed, a crowded tick keeps
  the ones nearest the chest by walking distance (a few per cell). About 10-150 ms.
- `planFor(vault)`: the path furthest from traps (margins `BOT_MARGIN`, `FAIR`, 0).
- A placement is refused (`'blocks'`) unless the vault keeps a path with margin `FAIR`, so
  the vault can never be sealed and stays humanly clearable.
- `botTake`, `botPlace` (traps near the current path where they make it longest, help
  pieces near it, dynamite where rivals' pieces are thickest), `botRun` (the plan with a
  tick of jitter per tap and now and then a bigger slip; after a slip it finds a new path
  from where it is, like a player). All seeded by match seed, round and seat.
- `botOp(op, data)` is the worker's entry: `place`, `check` (the player's placement),
  `runs`. The page applies answers with `place(m, seat, c, r, d, true)`.

## Match

`newMatch({seed, name, players, goal, layout})` -> plain JSON object, saved as is:
`{seed, round, layout, pieces, players: [{name, color, bot, skill, gold, chests, catches}],
goal, phase: 'box'|'place'|'heist'|'score', box, taken, held, placed, dry, over, winners,
last}`. Flow: `pickOrder`, `take`, `place`/`pass`, then `finish(m, results)` with
`[{won, t, cause}]` per seat, then `nextRound`. After a round nobody got out (`dry`), the
box always holds dynamite.

## Links

`/heist#v=<vault>` opens a raid; `#v=<vault>&r=<result>` shows a raider's result.
base64url, a 16-bit check at the end.

- Vault: `[1, layout, n, n x 2 bytes (k:3 d:1 c:4 r:5), taps (varint count, varint deltas),
  name (length + UTF-8), check]`. `decodeVault` only returns a vault whose pieces could all
  be placed and whose own taps clear it: `{vault, taps, name, id}` (`id` is the check).
- Result: `[1, id lo, id hi, cleared, tries varint, taps, name, check]`. `decodeResult`
  refuses another vault's result and a claimed clear that does not replay.

Nothing is stored on the server. The save is `heist.v1` in localStorage: `{name, cue,
match, build, raids (per vault id, at most 30), mine}`.

## Rooms (not built)

When built, follow Draft Battle (`de.mw.draft`): the server relays picks, placements and tap
ticks per seat; every phone runs the same engine on the same seed and replays the same
heist. Rooms keyed by code are cleaned in their sweep like `DraftRooms`.
