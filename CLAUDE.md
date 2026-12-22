# Blackjack — project notes

Casino-style blackjack prototype. Quick rounds on a phone, solo or in a shared room.
The same server also hosts a launcher (`/`, `/games`), Marbles (`/marbles`, package
`de.mw.marbles`), Hide & Meow (`/meow`, `static/meow/`), Sweet Swap (`/sweets`,
`static/sweets/`), Ant Picnic (`/picnic`, `static/picnic/`), Draft Battle
(`/draft`, `static/draft/`, rooms in `de.mw.draft`), Cell Survivor (`/cells`,
`static/cells/`), Hookmaw (`/hooks`, `static/hooks/`, spec in `docs/hooks-spec.md`),
Quillby (`/quill`, `static/quill/`, spec in `docs/quill-spec.md`), Heist Hop (`/heist`,
`static/heist/`, spec in `docs/heist-spec.md`), Neatly (`/neat`, `static/neat/`, spec in `docs/neat-spec.md`), Schwarzer Peter (`/peter`, `static/peter/`,
rooms in `de.mw.peter`, spec in `docs/peter-spec.md`), Meiern (`/meiern`, `static/meiern/`,
rooms in `de.mw.meiern`, spec in `docs/meiern-spec.md`) and Durak (`/durak`, `static/durak/`,
rooms in `de.mw.durak`, spec in `docs/durak-spec.md`).
Read `README.md` first; it covers the stack, the rules and the trade-offs. This file is
what a change needs to know.

## Ground rules

- **No database.** Rooms live in `RoomRegistry` and die with the process; cash lives
  in the browser's `localStorage`. Do not add persistence without being asked.
- **One engine, two targets.** Every rule lives in `src/commonMain` (`game/Engine.kt`,
  `game/Room.kt`) and is compiled for the JVM and the browser. A shared table runs it
  on the server; `/solo` runs it in the page via `jsMain/SoloTable.kt`. Writing a rule
  in JavaScript — or letting `table.js` decide an outcome — is a bug: it would be a
  second set of rules to keep in agreement.
- **Solo is always local**, online or off. It creates no room on the server, which is
  both why it works on a plane and why an idle phone costs the server nothing.
- `static/vendor/engine.js` is the compiled bundle, produced by the `copyEngine` task
  and gitignored. Never edit it; `jvmProcessResources` depends on it, so the jar can
  never ship a stale one.
- **Numbers live in `models/Constants.kt`.** `Rules` (game) and `Pace` (clocks) are
  injected into the page as `window.BJ`; never hard-code a bet size or payout twice.
- **One lock per table.** Every mutation goes through `Room.change {}`, which bumps
  the version the sweep broadcasts on. State read outside the lock is a snapshot.
- **Offline matters.** No CDN, ever: anime.js and the engine are vendored. New assets
  belong in the service worker's `SHELL` list in `static/sw.js`; its `VERSION` is
  replaced with the build id when served, so every deploy refreshes the cache. A new
  page that must work offline has to be precached there too —
  `/solo` is, which is what makes a plane work. A `?v=<build>` asset is served
  `immutable` and, once the worker of that build is installed, straight from its cache
  (no network trip); anything else is network first, falling back to the cache after
  a few seconds. One missing SHELL entry fails the install and offline play with it;
  `check:offline` (part of the release build) guards that.
- **The top of every page clears the status bar through `--top`** (each game's CSS, and
  `input.css` for the Tailwind pages). iPhone Safari draws a tab under its status bar, blurred,
  and reports no inset for it, so `--top` is at least 62px there. Headers, HUDs, sheets and
  toasts start at `var(--top)`, never at a fixed few pixels. iOS 27 starts the page below the bar
  instead, which leaves those 62px empty: let the scene fill them, as Neatly's room does.
  On the Home Screen iOS blurs about 38px past the bar, and a game opened from the launcher's icon
  (`black-translucent`, stored when the icon is added) gets a page too short by the inset. The
  `display-mode: standalone` block in every game's CSS and `input.css` handles both; a new game needs it. `html { touch-action:
  manipulation }` and the pinch block in `sw-register.js` keep iOS from zooming a game.
- **Every game has a dev twin**: `GAME=<game> PORT=<p> node tools/game-dev-server.mjs` serves
  `tools/<game>-dev.html` with `static/` from source, no jar. A markup change in `<game>Page.kt`
  goes into its twin too.
- Port is 8090 (huus 8080, feedbackr 8081).
- **`/` depends on the Host.** `blackjack.*` serves the lobby there, so a link back
  to the launcher goes to `/games`, never `/`.
- **Marbles keeps its own conventions** (HTMX, `style.css`, WebSockets, its own signed
  `user_session` cookie scoped to `/marbles`). Every URL it emits is prefixed with
  `MARBLES`; route definitions stay relative inside `route(MARBLES)`. Tailwind does not
  scan it. Games live in `GameManager`, swept by `RealtimeMaintenanceService`.
- **Hide & Meow and Sweet Swap are pure client.** A level is a seed; both engines must
  stay deterministic (no `Math.random`, no `Math.pow` in generation), or every level
  changes board. Changing a generator means running its check and accepting that
  existing levels move. Sweet Swap's budgets come from its bot: a rule change that
  makes the bot weaker or stronger moves every level's difficulty with it.
- `static/gift.js` is the one power-up drop animation; both games call `Gift.show`.
- **Draft Battle's battle must stay deterministic across browsers**: integers only in
  `draft-engine.js` (no `Math.random`, sin, cos, pow, hypot), or two phones in a room see
  different battles. The server never sees a card; `DraftRoom.OFFER` and `DraftRules`
  (hearts, picks per round, rounds, catch-up offers, the custom mode's limits) mirror the engine, and
  `check:draft` holds them equal. A match's rules travel in its state (`rules`), so code
  that counts picks or hearts takes them from there, never from the standard constants. A rules change
  moves `GOLDEN` in `tools/draft-check.mjs`; the troop ring check must keep passing.
- **No Draft card may be the obvious pick.** `tools/draft-cards.mjs` (part of
  `check:draft`) fights every card against every other card of its rarity on shared
  base armies; none may clearly beat more than two thirds of them. Card strength lives in
  the engine's `POWER` table; after a rules change run `node tools/draft-cards.mjs --tune`
  and keep what it writes.
- **Release with `tools/release.sh`**: it runs `./gradlew test` and every `check:*` script, then
  pushes main (a push deploys). The Docker build only runs `check:offline`, so a push made any
  other way skips the game checks. `--no-push` checks only.
- **Cell Survivor's chapters are seeds** (`chapter(n)`), and its difficulty curve is
  set by `check:cells`'s bot: a change to weapons or wave health moves every chapter.
- **Both canvas games are built for crowds.** No allocations in a frame's hot loops,
  batched paths, effects baked once (`bake`), and a resolution step-down on slow phones.
  Cell Survivor's fixed scale lets it pre-scale every sprite (`sized`); Draft's camera
  zooms, so its sprites stay small (192 px) and are scaled as drawn. In Cell Survivor
  shots find viruses through `Run.near`'s buckets and only crits raise hit events; a
  Draft `fight()` nobody watches raises none. Keep new effects inside those rules.
- Generated art lives in `static/draft/img` and `static/cells/img` (WebP) and is
  precached in `sw.js`; the large source PNGs are not in the repo.
  Draft troops and buildings are strips of poses (`<unit>-<team>-anim.webp`; troops have
  eleven: idle, steps, legs passing, wind-up, strike, follow-through, guard, flinch), built
  by `tools/draft-strips.cjs` from the source frames in `assets/sprites`: it anchors every
  pose on the feet and makes red by recolouring blue. The renderer holds each pose a few
  ticks, like drawn animation, rather than bending one picture.
- **Hookmaw and Quillby are the 3D games.** three.js is vendored (`static/vendor/three/`) and
  imported as `'three'` through the page's import map; `hooksPage.kt` maps every module
  a load imports to its `?v=` copy, so a new module goes in that map, in `sw.js` and in
  `tools/hooks-dev.html`'s twin head. The engine is a classic script with no three.js or
  DOM, seeded, so `check:hooks` plays the page's game; the UI only moves Maw and keeps the
  save (`hooks.v1`). Interfaces between engine, models, renderer and UI live in
  `docs/hooks-spec.md`: change them there first. Quillby is built the same way
  (`quillPage.kt`, `tools/quill-dev.html`, `docs/quill-spec.md`, save `quill.v1`).
- **Quillby's controls are the game.** Input is read right before every tick, so a released
  thumb or key stops him that tick and he shoots; a tap inside the stick's dead zone moves
  nothing; the stick ignores buttons and overlays and lets go when a level up or the owl
  opens, and the cards answer only after a short pause, so a thumb still on the glass picks
  nothing.
- **Heist Hop is integer and seeded** (`heist-engine.js`: no `Math.random`, sin, cos, pow,
  sqrt; `check:heist` scans for them). A run is its tap ticks, which is what vault links,
  result links and bot ghosts rely on: a physics change breaks every shared link, so bump
  the link version byte with it. Layouts must stay clearable empty, and a placement must
  leave a path with `FAIR` margin, so a vault can never be sealed. Rooms are not built; when
  they are, model them on `de.mw.draft` (relay picks, placements and taps, sweep by code).
- **Neatly is seeded and always solvable.** `neat-engine.js` builds a level from its number by
  playing a winning order first and laying items down in reverse, so no board can trap a
  player; no `Math.random`, sin, cos, pow, sqrt (`check:neat` scans). Each track level's board
  is chosen by the random and casual bots (`PICK`): after changing the generator or the rules, run
  `node tools/neat-check.mjs --tune`, keep what it writes and update the check's `GOLDEN`; every level moves with it.
  Covering uses the sprites' baked shapes (`neat-shapes.js`, from `tools/neat-shapes.cjs`; rebake
  after new art, then tune). The page hit tests with the same `contains`, so a free item looks free.
  `neat.js` never decides where an item goes: the engine answers a tap at once and the page
  only plays it back (Undo is a replay of the saved actions, save `neat.v1`). A tap's flight never
  waits for box changes (they play on a track per slot); `node tools/neat-taps.mjs` (Playwright,
  not part of the release checks) proves eight taps 60 ms apart, dragging and panning.
  The floor is about three screens wide and holds 180 to 360 items: the room is one layer moved by
  one transform (`paintPan`), and nothing in the pan loop may read layout or animate per item.
- **Schwarzer Peter is hidden information, so the server decides everything**: it deals,
  validates every draw and sends each phone only its own hand plus counts (`PeterRoom.snapshot`;
  `PeterRoomTest` holds that). `peter.js` never decides a pair or a loser. The UI must play
  without reading: pictures, numbers, colour and motion carry every state; words are decoration.
  Hover frames ride the state stream (`hv`); `PeterRooms.sweep` cleans rooms and `PeterEvents`.
- **Meiern follows Peter**: `MeiernRoom` rolls, judges and times out every move; a view holds the
  dice only for the roller after their peek and for everyone once the cup is lifted
  (`MeiernRoomTest`). `meiern.js` mirrors the value order only to grey out the picker. Cup lifts
  ride the stream (`lf`); `MeiernRooms.sweep` cleans rooms and `MeiernEvents`.
- **Durak follows Peter**: `DurakRoom` shuffles, validates every card, take and pass, and runs the
  bout clock (lead lowest, take, pass); a view holds only your own hand plus counts and the public
  table (`DurakRoomTest`). `durak.js` mirrors the beating rule only to grey out cards and light up
  targets. `DurakRooms.sweep` cleans rooms and `DurakEvents`.
- Hide & Meow's track and endless boards share `generate`; endless indices start at
  `ENDLESS_BASE` so the two never hand out the same board.

## Watch out for

- **Anything keyed by room code is a leak waiting to happen.** `RoomRegistry.rooms`,
  `RoomRegistry.published` and `RoomEvents.subscribers` are all cleaned in one place —
  the tail of `RoomRegistry.sweep`. A new map keyed the same way belongs there too.
  `RoomRegistry.reclaimable` is the single rule for when a table is handed back: empty
  past its TTL, **or** untouched for `Pace.ROOM_IDLE_SECONDS`. The second clause is
  what bounds a long run — a seat is freed only when its player disconnects, and a tab
  left open never does.
  Draft Battle's `DraftRooms.rooms` and `DraftEvents` follow the same rules in
  `DraftRooms.sweep`, Schwarzer Peter's `PeterRooms.rooms` and `PeterEvents` in `PeterRooms.sweep`, Meiern's `MeiernRooms.rooms` and `MeiernEvents` in `MeiernRooms.sweep`, Durak's `DurakRooms.rooms` and `DurakEvents` in `DurakRooms.sweep`; each kind of room has its own `RoomStreams`, since codes of two
  kinds may collide.
- `GET /metrics` reports rooms, streams, stream_rooms and heap. Over a long run all
  of them must come back down when people stop playing; if `stream_rooms` exceeds
  `rooms` for more than a sweep, streams are outliving their table.
- Timers are deliberately absent on a solo table (`Room.armDeadline`). A change that
  arms them unconditionally makes a pocketed phone lose hands.
- The bankroll reconciliation in `bank.js` is stake-based and idempotent per round.
  Changing what `stake` or `returned` mean means changing that ledger too. Its
  `bj.ledger.<code>` keys are pruned on entry (`Bank.pruneLedgers`) — a clean exit is
  not something a browser can be relied on for.

## Checks

```bash
tools/release.sh     # everything below, then git push (--no-push to only check)
./gradlew test       # engine + room state machine (JVM and common)
npm run check:solo   # the offline path: real bundle + real bank.js, 25 rounds in Node
npm run check:meow   # Hide & Meow boards: unique, solvable without guessing, seeded
npm run check:sweets # Sweet Swap levels: bot-calibrated budgets, won from the player seed
npm run check:picnic # Ant Picnic levels: each winnable by the order it was built from
npm run check:draft  # Draft Battle: deterministic battles, the ring, card against card, the bot
npm run check:cells  # Cell Survivor: seeded chapters and the difficulty curve
npm run check:hooks  # Hookmaw: seeded engine, the campaign bot, a full crowd stays fast
npm run check:quill  # Quillby: seeded engine, the dodging campaign bot, a room of bullets stays fast
npm run check:heist  # Heist Hop: clearable vaults, controls, scoring, links, bot matches finish
npm run check:neat   # Neatly: every level solvable from the start, rules, the bot-calibrated curve
npm run check:offline # the service worker's shell: every file exists, every game file is in it
bash start.sh        # Tailwind, engine bundle, jar, run
```

`kotlin-js-store/yarn.lock` is checked in and verified on every build: after changing
a JS-side dependency, run `./gradlew kotlinUpgradeYarnLock` or the build fails with
"Lock file was changed".

The browser test task is disabled (`js { browser { testTask { enabled = false } } }`)
— it launches Chrome, which no build container has. `check:solo` covers the bundle.
