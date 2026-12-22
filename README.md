# Blackjack (and friends)

A casino-style blackjack prototype for quick rounds on the go. Play solo, or share a
four-character table code and let up to five people sit down together.

The same server hosts more games behind a launcher at `/`:

| Path | Game | Network |
|---|---|---|
| `/` | Launcher (`/games` everywhere) | offline |
| `/blackjack` | Blackjack lobby; `/solo` and `/t/{code}` as before | solo offline |
| `/meow` | Hide & Meow, a cat-finding logic puzzle | offline |
| `/sweets` | Sweet Swap, a match-3 with six level types | offline |
| `/picnic` | Ant Picnic, ants eating pixel-art food | offline |
| `/draft` | Draft Battle, a card draft and an auto-battle with three hearts; solo or in a room | solo offline |
| `/cells` | Cell Survivor, a white blood cell holding off virus chains | offline |
| `/hooks` | Hookmaw, a 3D swamp creature that hooks monsters and eats them | offline |
| `/quill` | Quillby, a 3D hedgehog clearing garden rooms: dodge on the move, shoot standing still | offline |
| `/heist` | Heist Hop, a party platformer of mouse thieves: grab a trap, place it, race the bots to the gold; vaults shared as links | offline |
| `/neat` | Neatly, a cozy tidy up puzzle: tap clutter into boxes, a small tray for what has no box yet | offline |
| `/peter` | Schwarzer Peter, live Old Maid for 2 to 12 phones in a room, with bluffing | online |
| `/meiern` | Meiern (Mäxchen), live dice bluffing for 2 to 12 phones in a room | online |
| `/durak` | Durak, the Russian card game, live for 2 to 6 phones in a room | online |
| `/marbles` | Marbles, realtime multiplayer odd/even (ported from `MarbleGame`) | online |

`/` follows the subdomain: `blackjack.*` opens the lobby, `meow.*`, `sweets.*`, `picnic.*`,
`draft.*`, `cells.*`, `hooks.*`, `quill.*`, `heist.*`, `neat.*`, `peter.*`, `meiern.*` and `durak.*` their game, `marbles.*` redirects to `/marbles`, anything else (`games.7mw.de`) gets the launcher.

Each game installs to the home screen as its own app: a browser installs one app per origin,
so every game has a subdomain and a manifest at `/manifest/{app}.webmanifest` (`Apps.kt`).
`static/install.js` is the offer, modelled on Huus: the launcher asks once, on a visit on a
later day; its Install button and each card's install link open the sheet on demand (a card
links to `<game>.7mw.de/#install`).

```bash
bash start.sh              # builds Tailwind + the JS engine + jar, runs on :8090
bash stop.sh
tools/release.sh           # every check below plus the tests, then git push (a push deploys)
./gradlew test             # engine and room-state tests
npm run check:solo         # plays 25 offline rounds through the real bundle, in Node
npm run check:meow         # every difficulty's first 30 boards: unique, solvable, seeded
npm run check:sweets       # Sweet Swap levels: budgets the bot met, won from the player's seed
npm run check:picnic       # Ant Picnic levels: winnable by their own eating order, seeded
npm run check:draft        # Draft Battle: deterministic battles, the troop ring, fair seats and cards, a bot that drafts
npm run check:cells        # Cell Survivor: seeded chapters, the difficulty curve a bot finds, a cheap bullet hell
npm run check:hooks        # Hookmaw: a seeded engine, the campaign a kiting bot plays, a cheap full crowd
npm run check:quill        # Quillby: a seeded engine, the campaign a dodging bot plays, a cheap room of bullets
npm run check:heist        # Heist Hop: clearable vaults, the controls, the scoring rule, links, bot matches that finish
npm run check:neat         # Neatly: every room solvable from the start, shapes, the rules, the bot-measured curve
```

Phone: `http://<your-mac-ip>:8090` on the same wifi — `start.sh` prints the address.

## Stack

Same conventions as [huus](../huus), minus everything a card game does not need:

| | |
|---|---|
| Rules | Kotlin Multiplatform — one engine, compiled for the JVM **and** the browser |
| Server | Kotlin 2.1 · Ktor 2.3 (Netty) · kotlinx.html · kotlinx.serialization |
| Client | Tailwind + DaisyUI · vanilla JS · [anime.js](https://animejs.com/) 4.5 |
| Transport | SSE (`/api/rooms/{code}/events`), JSON actions over `fetch` |
| State | In-memory rooms. No database, no jOOQ, no Flyway |
| Money | `localStorage` in the browser |

## Rules

Six-deck shoe reshuffled at 75% penetration, dealer stands on all 17s (soft
included), blackjack pays 3:2, double on any two cards, one split per hand, split
aces draw one card each. No insurance and no surrender. Everything tunable lives in
`models/Constants.kt` — `Rules` for the game, `Pace` for the clocks — and is injected
into the page as `window.BJ`, so the client never carries its own copy of a number.

## How a round runs

`Room` is a state machine behind one mutex: `BETTING → PLAYER_TURN → DEALER_TURN →
PAYOUT → BETTING`. `RoomRegistry` sweeps every live room on a 250 ms loop, advances
whatever deadline is due, and broadcasts the new state to that room's subscribers
only when its version changed.

**Clocks only exist when they need to.** A table with one player has no deadline at
all — a phone in a pocket never loses a hand. The moment a second player sits down,
the betting and action timers arm themselves, an expired action counts as a stand,
and a seat that has been disconnected for 90 s is freed so nobody else waits on it.
Empty rooms are dropped two minutes later.

## The money

There is no wallet on the server. The browser holds the cash in `localStorage`, and
the server only ever hears a bet size, so **a modified client can give itself chips**
— fine for a prototype with no stakes, not fine the day this means anything.

The payout a round produced stays on the seat past the payout phase, so a client
that missed those four seconds — a reconnect, a locked screen — still finds its
winnings on the next frame it sees. Reconciliation is stake-based, in `bank.js`: every state carries what the seat has on
the felt (`stake`) and, once settled, what came back (`returned`). A per-table ledger
remembers how much of the round has already been charged, so a reload mid-hand cannot
charge twice. Broke players get a top-up rather than a dead end. Known limitation: two tabs of the
same table both apply the same frame to one bankroll, so a bet can be charged twice —
`localStorage` has no transaction, and a prototype does not need one.

## Offline

**Solo play never touches the network.** `/solo` runs a `Room` — the same one the
server runs — compiled to JavaScript by Kotlin Multiplatform, so a plane, a basement
or a dead cell works exactly like a good connection. Nothing about it creates a room
on the server.

That is the whole reason the rules are multiplatform: a second engine written in
JavaScript would be a second set of rules to keep right, and the two would disagree
the first time one changed. `src/commonMain` is the only place a rule exists;
`SoloTable.kt` is a thin facade over it, and `table.js` renders the same state
whichever side produced it.

anime.js is vendored (no CDN) and the compiled engine is a build artifact, both under
`static/vendor/`. The service worker precaches the shell — `/`, `/solo`, stylesheet,
scripts, both bundles — and a failed navigation falls back to that page's cached copy
before it falls back to `/offline`. Static assets are fetched network-first and cached
under their path alone, so a deploy is live on the next load and the cache holds one
copy of each file rather than one per build.

Shared tables still need the server, and the lobby says so when the browser is
offline rather than failing on tap. Marbles is online only: its pages bypass the
service worker and land on `/offline` without a network, and the launcher dims its
card.

## Hide & Meow

Find one cat per colour, one per row and column, no two touching (corners included).
Tap or drag to mark a spot with an X, double tap to look under it; a wrong look costs
one of three fish.

A level is a seed: `meow-engine.js` derives the board from `difficulty:level`, so a
level is the same board on every phone and the server holds nothing. The generator
only accepts a board that has **exactly one solution** and that its logic solver can
finish **without guessing**. The solver's techniques are graded, and each difficulty
names the hardest grade a board may need and the grade it must be too hard for:

| | Size | May need | Must beat |
|---|---|---|---|
| Easy (levels 1–100) | 6×6 | singles, one colour confined to a line | — |
| Medium (101–200) | 7×7 | confinement of 2–3 colours/lines at once | grade 1 |
| Hard (201–300) | 8×8 | "a cat here would empty a line" | grade 2 |
| Expert (301 on) | 9×9 | the same, following forced cats | grade 2 |

There is no difficulty picker: the track (`LADDER` in the engine) steps up a
difficulty every hundred levels. Finishing a band unlocks that difficulty's endless
mode in the level selector — its own boards, seeded far past any track index — and the
player can switch between it and the track at any time.
The page keeps to the board: levels, restart and rules on round buttons, and Next level
or Try again fading in over the board once the win or loss animation is done. Seven cat breeds (`meow-cats.js`)
blink and twitch on staggered CSS clocks. A find picks one of five entrances (hearts,
jump, spin, peek, meow) and ripples the cells around it; a win bounces the cats in a
wave under one of three parties (confetti, fireworks, balloons); an unlock bursts a
padlock open. Every particle removes itself when its animation ends.

Power-ups — Catnip (reveal a cat), Yarn ball (mark what found cats rule out), Golden
fish (+1 life, up to five), Bell (next look is free) — start at one each; after every
finished game there is a 1-in-7 roll for a random one, shown by `static/gift.js`, which
Sweet Swap shares.

Region growth is skewed (a few big colours, some small) because even regions almost
never give a unique board, and capped at 26% of the board so no colour swallows it.
After 3000 tries a board that is merely solvable is accepted, so no seed can hang the
page. Progress is the level reached, one board in progress and the power-up pouch.

## Ant Picnic

Twenty-one pixel-art foods on a 26×26 mat. The art is generated (`assets/picnic/*.png`)
and turned into boards by `tools/picnic-pixelize.py`, which finds the pixel grid, keeps
white inside a picture as food, and merges each picture down to a few colours; it
writes `picnic-pics.js`, which is not edited by hand.

Nests wait in lanes; tapping a lane's front nest fills a jar with that many ants of its
colour. An ant can take any block open to the outside on some side. The plate shows
the picture plus a ring of open space (a window onto the 26x26 grid), and an ant is
about a cell long, so it walks one-cell gaps without touching a block. A jar's ants
set off in single file, round the picture and in through open space; one whose way
is still blocked by pixels earlier ants will take queues two cells short and goes on
once they are lifted (routes only ever wait on earlier pixels, so nothing waits in a
circle). At its block the ant turns to face it and the pixel is swapped, in one frame,
for the same block in its jaws; it carries it out and down the hole. A Digger's ants
pop up under their blocks instead. Ants whose colour is still buried wait in their
jar; every jar full of ants that cannot reach anything and lunch is over. While every
slot still shows a jar, taps wait.

A level is a seed. `eatingOrder` plays the board while it builds it, sending some nests
before their colour can be reached, never so many that every slot fills; nests are
dealt to the shortest lane in runs without reordering, so following that order always
wins (`npm run check:picnic`). Same track as Hide & Meow (100 levels a difficulty, an
endless mode after each band), the same gift drops, and four power-ups: Extra seat,
Digger, Recall, Feast. Progress keeps the board in progress as its list of actions,
with a fingerprint of the board so a changed level starts fresh.

Colour-blind mode (in Rules) puts a symbol per colour (●▲■◆★♥✚◎) on the picture, the
nests and the jars; without it they stay plain. On Hard and Expert the nests behind the
front row stay "?" until they reach it.

## Sweet Swap

A match-3: four in a row makes a striped candy, an L or T a wrapped one, five a colour
bomb, and every pair of specials has its own combo. Six level types — score, jelly
(single and double), ingredient drop, orders, clear the blockers, timed — over frosting
with up to three layers, spreading chocolate, licorice locks, countdown candy bombs and
odd-shaped boards, and four boosters (hammer, free switch, +5 moves, colour bomb) that drop
on the same 1-in-7 roll and gift animation as Hide & Meow's power-ups.

A level is a seed (`sweets-engine.js`, `level(n)`). The engine builds the board and the
goal, then a greedy bot plays it three times — the first run from the player's own
seed — to prove each level can be won and to set move budgets (twice what it needed at
first, narrowing as levels climb). Score targets come from a casual bot that taps any
match at random: they start below what it scores and climb past it. A design the bot cannot finish is
redesigned; after six tries the level falls back to a plain score level. Moves return
events with board snapshots, and the page animates snapshot to snapshot.

There is no map: the game opens on the last level played, and Levels lists every
unlocked level with its stars in a sheet, like the other games.

## Draft Battle

Both players draft at once, each from offers of their own: three cards of one rarity a pick, three
picks in the first round and two in every round after. Cards stay for the whole match, so
round three fights with everything picked in rounds one to three, and troop cards bring
more troops the later they are kept. Each player has three hearts; a lost battle costs
one, a draw none. Offers lean against the leader: a player's standing (the hearts they
are up or down, plus a step for the round just fought, -3 to 3) sets the odds of a rare
or epic offer, so whoever is behind is dealt rarer cards and whoever leads plainer ones,
the more so the bigger the lead. Cards are
troops, multipliers (a double of every troop, a triple as an epic card, Rally, Call to
Arms), boosts (rage, armor, shields, haste, vampire, bomb belts, medics, berserk),
buildings (wall, tower, catapult) and spells (fireball, lightning, a poison cloud, an
earthquake that breaks buildings and walls, a battle cry that speeds troops up, a meteor
shower, a vortex that gathers the enemy and bursts). No spell holds a battle up: a freeze
that both players could cast on each other only made battles longer, so there is none. An army too big for the field sends veterans: fewer troops, each as strong as
the ones it stands for.

The six troops form a ring: Spearmen beat Knights, Knights beat Archers, Archers beat
Goblins, Goblins beat Mages, Mages beat Giants, Giants beat Spearmen. A troop hits the
next one on the ring twice as hard, still has the edge two steps on, and goes for what it
beats first, so no single troop wins everything; the Dragon and the buildings hang off the
ring with a prey and a foe each.

`draft-engine.js` holds every rule and the battle, a fixed-tick simulation in integers
only (`Math.sqrt` of an integer, floored, is exact in every browser; sin, pow and
`Math.random` are not). That is what lets a live room work without the server knowing a
single card: both phones run the same battle on the same seed and picks.
`de.mw.draft.DraftRoom` only collects the picks: per round and seat, hiding a rival's
picks of the round still being drafted (they show as -1 until both are done), a 20 s
clock per pick that keeps the first card for an absent player, and both players being
ready for the next round or a rematch. A player who leaves mid-match keeps their seat
(the clock picks for them, and the link brings them back to their own army); a phone on
another build than the server's reloads, since it would fight other battles. Rooms live
in `DraftRooms` with their own stream instance (`DraftEvents`), swept and handed back
like the blackjack tables.

Solo plays against a bot that tries each card on offer in quick battles against what its
rival has shown, which makes it counter-pick; it thinks in a worker (`draft-bot.js`) so
the page never stalls. Lower ranks (Bronze to Master, by trophies) slip into random picks
now and then, and from Gold on the bot drafts from rarer cards. A solo match in progress
is saved and resumes.

A hidden custom mode sets the hearts (up to 99999), the cards picked every round (1 to
10), and whether catch-up cards are on (`balance`; always on in a standard match). Tapping or scrolling five times on the mage at the foot of the rules shows it on the
home screen (five more hide it). It plays the bot or opens a room: the room keeps its
`DraftRules`, which every state carries, so the friend who joins plays the same rules.
Custom matches against the bot are saved apart from the ranked one and count for no
trophies. However many hearts, a match ends after 1000 rounds (`ROUND_LIMIT`, on both
sides), the hearts left deciding: that bounds what a room keeps and sends. A long custom
match grows armies past anything a standard one reaches, so a troop's worth is capped
(`MAX_WORTH`) to keep every number finite, and a solo match keeps its results so a reload
does not refight every round.

`npm run check:draft` keeps the battle deterministic, the server's
pick counts equal to the engine's, the ring intact, both seats even and the bot ahead of
random drafting. It also fights every card against every other card of its rarity
(`tools/draft-cards.mjs`): two armies share a base drawn from real offers, each adds one
card, and they fight from both seats. A card may beat some others clearly, but none more
than two thirds of its rarity. Card strength is one table (`POWER` in the engine) that
`node tools/draft-cards.mjs --tune` sets; the release image does not build when a check
fails.

The battlefield draws generated sprites (`static/draft/img`), batched shadows and team
rings, and baked glows; a phone that keeps missing frames lowers its canvas resolution.

## Cell Survivor

You are a white blood cell in a petri dish. Virus chains, a spiky head and its segments,
crawl in single file down a winding agar channel to the heart at the bottom; every
segment that gets through hurts it (a head three times as much), and the run ends when
the heart does. The cell fights on its own with medical weapons (capsules, a spinning
scalpel, a cotton swab, soap bubbles, acupuncture needles, med towers, static shock,
satellites, a phage maw), each with eight levels; at the top level, with its partner boost
taken, a weapon evolves (Megadose, Blade Storm, Needle Rain and so on). Popped viruses
drop DNA; every level up offers three picks: an evolution, a new weapon, a weapon's next
level, or a boost. Boosts stack without end, among them Twin Shot (one more pill, needle
and bubble per shot), Ricochet and Chain Reaction (popped viruses burst on their
neighbours, a beat later, so a crowd pops in a ripple). The Antibody
Burst charges up and is the one thing you tap. A chapter has chests at a quarter, half
and the end, a mid-boss and a boss; coins buy permanent upgrades in the lab.

A chapter is a seed (`cells-engine.js`, `chapter(n)`): its channel (rows kept clear of
where the cell stands, centre or bottom by chapter), its waves and its boss. Viruses
toughen steeply within a chapter, as a run's weapons stack up, and gently from one
chapter to the next, so later chapters need the lab. A run steps at a fixed tick, so
`npm run check:cells` plays the same game as the page: a bot that picks sensibly wins
the first chapters without the lab, loses chapter 12 without it, wins it about half the
time with what a player could have bought by then, and beats careless picks. It also runs a
fully evolved build deep in the game to keep a dish of several hundred shots cheap: shots
look up viruses in a grid of buckets, stats are worked out once per pick, and only crits
raise a hit event. The page scales each sprite once to the pixels it is drawn at, keeps
the dish as one cached layer, and drops its canvas resolution a step on a slow phone.

## Hookmaw

Maw is a round swamp creature, half toad, half troll, with a huge mouth and a rusty chain
hook over one shoulder. The player only moves it (a joystick wherever the thumb lands, or
WASD and the arrows); everything else attacks on its own. The hook flies at the nearest
monster in reach, reels it in and Maw chomps; a monster that dies in Maw's mouth is eaten.
Every kind feeds one stat for good, with no cap and a little less per bite, and eating
enough of a kind grows a mutation you can see on Maw (horns, shell plates, bat wings, a fat
belly and more, three steps each). Between runs the player picks what to carry: the hook
plus three weapon slots, bought in the shop or dropped by a boss, levelled up to 10 with
coins. Five islands, each a run: hold out until the timer runs out, beat the boss, open
the next. Dying ends the run and keeps everything eaten and every coin.

It is the site's one 3D game: three.js 0.187 is vendored in `static/vendor/three/` and
reaches the page through an import map, so it works offline like the rest. Four files
split the work (`static/hooks/`): `hooks-engine.js` holds every rule and steps a run at a
fixed tick with no three.js and no DOM, `hooks-models.js` builds the low-poly creatures,
`hooks-render.js` draws a run (instanced monsters, a follow camera, the effects, a quality
step-down) and `hooks.js` is the page: the island map, gear, the loop, input and the save
(`hooks.v1` in localStorage). `docs/hooks-spec.md` is the contract between them. Because
the engine is seeded and knows nothing of the screen, `npm run check:hooks` plays the same
campaign in Node. While working on it, `PORT=8101 node tools/hooks-dev-server.mjs` serves
the page from the source tree with no jar to rebuild.

## Quillby

Quillby is a small round hedgehog with a brave face and a back full of quills. Garden pests
have taken over the land and he clears it room by room. The one rule: **move to dodge,
stand still to shoot.** While the thumb is on the screen (or a key is down) he runs and
does not attack; the tick it lets go he stops dead, turns to the nearest pest and fires on
his own for as long as he stands. Dodge, stop, shoot, dodge.

A chapter is 15 walled rooms, each fitting a phone held upright. Clearing one opens the
gate at the top; rooms 5 and 10 hold a mini boss, room 15 the chapter's boss, and after
rooms 4 and 9 the Old Owl offers a heal or one more skill. Kills drop sparks; every level
up pauses the room on three skill cards (more quills and their angles, fire, frost,
poison, bolt, stats, leaves, a bird, and more), which stack and last for that run only.
Between runs coins buy and level up gear to 10: a weapon (which changes how the quills
fly), armour, two rings and a buddy. A chapter boss drops a piece the first time it falls.
Five chapters, each opened by clearing the one before; dying keeps the coins and gear.

It is built like Hookmaw, from four files in `static/quill/`: `quill-engine.js` holds every
rule and steps a run at a fixed tick with no three.js and no DOM, `quill-models.js` builds
the low-poly hedgehog, pests and props, `quill-render.js` draws a room (a fixed camera per
room, instanced pests and bullets, the effects, a quality step-down) and `quill.js` is the
page: the garden map, gear, the run's HUD, the skill cards, the owl, the loop, input and the
save (`quill.v1` in localStorage). `docs/quill-spec.md` is the contract between them.
`npm run check:quill` plays the campaign in Node with a bot that dodges. While working on
it, `GAME=quill PORT=8111 node tools/game-dev-server.mjs` serves the page from the source
tree with no jar to rebuild.

## Heist Hop

Masked mouse thieves raid a one-screen vault guarded by a cat. The thief runs by itself and
turns at walls; a tap jumps, a tap against a wall jumps off it. Runs are short, precise and
retried often. A solo match against three bots goes in rounds: a party box offers one piece
more than there are thieves (saw, spikes, a guard cat, a cannon, a crumble block, a spring, a
plank, dynamite) and whoever trails picks first; everyone puts their piece in the shared
vault; then all thieves run at once as ghosts. Gold only goes to thieves who get out while
someone else does not (10, 5 more for the first, 3 to a trap's owner per rival caught):
everyone out or nobody out scores nothing. First to 40 gold wins, and the vault keeps every
piece from round to round.

Anyone can build a vault of their own from a base layout and up to 12 pieces, clear it once
and share it as a link: the vault, the builder's clearing run and name fit in the URL
fragment, so nothing is stored anywhere. A friend raids it and sends back a result link,
which replays their best run on the builder's phone.

`heist-engine.js` holds every rule at a fixed 60 Hz tick in integers, so a run is just its
tap ticks and replays the same on every phone (that is also what lets a link prove it can
be cleared). A breadth-first solver finds a way through a vault in tens of milliseconds; a
placement that would leave no way through with some room for error is refused, so a vault
can never be sealed. Bots pick, place traps where they lengthen the current path, and run
that path with a tick of jitter and an occasional slip, finding a new way after a slip like
a player would; they think in a worker (`heist-bot.js`). `docs/heist-spec.md` is the
contract; `npm run check:heist` plays bot matches to the end. Live rooms are not built yet.
While working on it, `GAME=heist PORT=8130 node tools/game-dev-server.mjs`.

## Neatly

A cozy tidy up puzzle. A room is about three phone screens wide (swipe sideways to pan) and
its floor holds 150 to 300 items in deep piles; only an item with nothing on it can be taken, and covered ones are dimmed. What lies
on what follows the sprites' real shapes. Two or three open boxes sit below, each asking for one category (books, dishes, toys, clothes, plants, tools,
stationery, bath, food, shoes) and taking 3 items, later 4. A tapped (or dragged) item
flies into its open box, or into a tray of 5 slots when its box is not open yet; a full box
closes, goes up to the shelf, and the next box slides in and takes its items out of the
tray. One item more than the tray holds loses the level. No ads, no money, no timers.

`neat-engine.js` holds the rules and builds each level from its number: it first plays a
winning order on the real rules (now and then parking an item in the tray, never deeper than
the level allows), then lays the items down in reverse, so the first taken lies on top. Every
board is therefore solvable from the start without power-ups. 100 track levels in eight rooms
(Bedroom to Attic), then endless rooms. Each track level picks one of 36 boards drawn from its
seed: `node tools/neat-check.mjs --tune` has two careless bots play every candidate (a random
tapper, and a casual one that taps what fits when it sees one) and keeps the board nearest the
curve, writing the choice into the engine's `PICK`: it is hard from the start, with 7 to 10
categories on every board. Random tapping nearly always loses; tapping whatever fits loses about
30 percent of level 1 and over 70 percent of the last levels. `npm run check:neat` proves every level
with an independent solver and checks the curve. Power-ups (Undo, Extra slot, Hint) come only
from the shared gift drop.

Covering is judged on shapes: `tools/neat-shapes.cjs` bakes a 32 x 32 opaque mask per sprite
from the atlas into `neat-shapes.js`, and the engine rotates and scales them in integers (a
sine table). An item covers another when it hides at least 8 percent of it, and the generator
keeps every overlapping pair under 3 or at 14 percent and more, so nothing looks in between.
`node tools/neat-taps.mjs` drives the dev twin in Chromium: eight taps 60 ms apart, all taken
in order with their flights starting at once, dragging, and panning (a full room keeps its
frame rate on a processor slowed four times).

The art (an item atlas, eight wide rooms, the icon) is generated; `tools/neat-art.cjs` builds the
WebP files from sources kept outside the repo; rerun `tools/neat-shapes.cjs` after it. `docs/neat-spec.md` is the contract. While
working on it, `GAME=neat PORT=8131 node tools/game-dev-server.mjs`.

## Schwarzer Peter

The traditional German Old Maid, live only: 2 to 12 phones in one room, no bots. Pairs of
animals plus one soot cat; everyone lays down their pairs, then each draws a face-down card
from the next player who still holds cards. Whoever is left with the Peter loses, gets a
Peter on their count and wears soot until the next game is over. The bluffing is the game:
you can reorder or shuffle your hand, raise one card while your neighbour chooses, and both
of you watch the drawer's finger move over the cards live.

Hidden information, so `de.mw.peter.PeterRoom` decides everything: it deals with the server's
RNG, validates every draw, runs a 12 s clock (then draws at random) and sends each phone only
its own hand and everyone else's counts. Away and gone phones, leaving mid-game and the deck
table are in `docs/peter-spec.md`. Rooms have 4-digit codes, a QR code on the host's screen,
and a page that needs no reading. Rooms live in `PeterRooms` with their own `PeterEvents`,
swept like Draft Battle's.

## Meiern

The dice and bluffing game (also Mäxchen or Lügen), live only: 2 to 12 phones in one room,
no bots. The player with the cup shakes it, peeks under it and announces a value that beats
the last one, true or not, then passes the cup. The next player believes (takes the cup,
rolls, must announce more) or doubts (the cup is lifted: a lie costs the announcer a beer
mat, a true claim the doubter; a wrongly doubted Mäxchen costs two). Out at no mats; the last
one standing wins. The host picks the mats (1 to 9) and two variants: announce without
looking, and 21 cannot be beaten.

Hidden information, so `de.mw.meiern.MeiernRoom` rolls with `SecureRandom`, validates every
move, runs the clocks (then makes the fair move) and shows the dice only to the roller after
their peek and to everyone when the cup is lifted. The roller's peek is relayed as a cup tilt.
The page needs no reading; it reuses Peter's QR encoder and animal faces. Rooms live in
`MeiernRooms` with their own `MeiernEvents`, swept like Peter's; the contract is
`docs/meiern-spec.md`.

## Durak

The Russian card game, live only: 2 to 6 phones in one room, no bots. 36 cards, trump from the
card under the deck, hands refilled to 6. The attacker leads, everyone else may throw in cards
of a rank on the table (Podkidnoy), the defender beats each card or takes them all; whoever is
left holding cards is the Durak, gets a mark on their count and wears the fool's cap until the
next game is over. The host can switch on Perevodnoy (pass the attack on with a same-rank
card), shown as a picture.

Hidden information, so `de.mw.durak.DurakRoom` decides everything: it shuffles with the server's
RNG, validates every card, runs one clock per bout step (20 s to lead or defend, 7 s to throw in;
running out leads the lowest card, takes, or passes) and sends each phone only its own hand and
counts. Faces are drawn in SVG and CSS, so the art is only the back, the felt and the cap. The
contract is `docs/durak-spec.md`; rooms live in `DurakRooms` with their own `DurakEvents`, swept
like Peter's.

## Deploying

```bash
bash deploy.sh          # build, swap, wait for /health — safe to re-run
bash deploy.sh --logs   # …and follow the log
```

First run writes `.env` with a freshly generated session key, builds the image
stamped with the current git sha, brings the container up and refuses to call it a
success if the new one never answers `/health` — or if it came up on the public dev
key, which is the one failure here that otherwise looks exactly like a working
deployment. `docker compose down` stops it.

Or by hand:

```bash
docker build -t blackjack --build-arg BUILD_ID=$(git rev-parse --short HEAD) .
docker run -p 8090:8090 -e "SECRET_BJ_SESSION-KEY=$(openssl rand -hex 16)" blackjack
```

Three stages: Tailwind in node, the jar in Gradle, and a runtime of a JRE and one jar
(~350 MB). Nothing needs a database, so there is nothing to migrate and no compose
file.

Two things a deployment has to get right:

- **`SECRET_BJ_SESSION-KEY` (or `BJ_SESSION_KEY`).** Unset means the public dev key, and the log says so —
  `docker logs … | grep "dev default"` must come back empty.
- **One replica.** Rooms and their SSE subscribers live in this process's memory. A
  second replica is a second set of tables that cannot see the first, and a player
  joining a code that lives on the other node just gets a 404. Sticky sessions do not
  fix it; a shared room registry would, and that is the seam to replace (`RoomRegistry`).

The asset query string (`?v=`) and the service worker's cache name come from
`BuildInfo.id`: `BJ_BUILD_ID` when set to a real value, otherwise a checksum of the
running jar, so it changes with every build and stays put across restarts. (Dokploy
passes no build args; a fixed id kept phones on old scripts.)

Behind a TLS proxy, SSE must not be buffered — `proxy_buffering off` for `/api/` on
nginx, or the table updates in bursts.

## Running for a long time

Nothing here grows without a bound, and `GET /metrics` is how that is checked:

```
rooms 3          tables in the registry
streams 4        open SSE connections
stream_rooms 3   rooms those streams belong to — must not exceed `rooms`
marbles_games 1  live marbles games
heap_mb 41
```

Footprint: about 67 MB idle in a 512 MB container, 110 MB with 25 tables and 50 open
streams. The image sets `MaxRAMPercentage=70`, SerialGC, an unpooled Netty allocator
(the pooled one reserves per-core arenas it never returns) and ceilings on metaspace
and direct memory, so a leak in either surfaces as an error rather than as the kernel
killing the container. The 52 distinct cards are allocated once for the process — a
shoe is 312 references and a reshuffle allocates nothing.

A table is handed back when it is empty past its TTL (2 min) **or** untouched for
three hours — the second rule is the one that matters, because a seat is only freed
when its player disconnects and a forgotten open tab never does. Streams left over
from a dropped room are closed by the same sweep. In the browser, per-table ledgers in
`localStorage` are pruned after a day rather than trusting a clean exit.

## Layout

```
commonMain/   the game, and nothing else — compiled for both targets
  models/       Cards, rules, the serializable views the client receives
  game/         Engine.kt (pure blackjack), Room.kt (the state machine)
jvmMain/      the server
  game/         RoomRegistry.kt — shared tables and the sweep that drives them
  realtime/     Per-room SSE fan-out
  plugins/      Ktor routing and the cookie that is the only identity here
  frontend/     kotlinx.html page shells — the table is rendered client-side
  resources/static/   bank.js (money), lobby.js, table.js (felt + animation), sw.js
  kotlin/de/mw/marbles/   Marbles: game state, HTMX pages, WebSocket fan-out
  resources/static/marbles/  its own stylesheet and scripts
  resources/static/meow/     Hide & Meow: meow-engine.js (rules, levels), meow-cats.js, meow.js
  resources/static/sweets/   Sweet Swap: sweets-engine.js (rules, levels, bot), sweets.js
  resources/static/picnic/   Ant Picnic: picnic-pics.js, picnic-engine.js, picnic.js
  resources/static/hooks/    Hookmaw: hooks-engine.js, hooks-models.js, hooks-render.js, hooks.js
  resources/static/quill/    Quillby: quill-engine.js, quill-models.js, quill-render.js, quill.js
  resources/static/heist/    Heist Hop: heist-engine.js, heist-bot.js (worker), heist.js
  resources/static/neat/     Neatly: neat-engine.js (rules, levels, solver), neat.js, img/
  kotlin/de/mw/peter/        Schwarzer Peter rooms; resources/static/peter/ its page (peter.js, qr.js)
  kotlin/de/mw/meiern/       Meiern rooms; resources/static/meiern/ its page (meiern.js)
  kotlin/de/mw/durak/        Durak rooms; resources/static/durak/ its page (durak.js)
  resources/static/vendor/three/  three.js, for Hookmaw and Quillby
  resources/static/gift.js   the power-up gift the offline games share
jsMain/       SoloTable.kt — the browser's handle on a Room; becomes vendor/engine.js
tools/        solo-session.mjs — plays the offline path headlessly in Node
              meow-check.mjs — generates and verifies Hide & Meow boards
              sweets-check.mjs — builds Sweet Swap levels and replays them with the bot
```

`static/vendor/engine.js` and `static/output.css` are generated by the build. Neither
is committed and neither should be edited.
