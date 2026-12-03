# Schwarzer Peter: spec

The contract between the server (`de.mw.peter`) and the page (`static/peter/`). Change an
interface here first.

## The game

The traditional German Old Maid, live only: 2 to 12 phones in one room, joined by link or
a 4-digit code. No bots, no solo.

- **No language needed.** Pictures, numbers, colour, arrows and motion carry every action
  and state (whose turn, draw from whom, pairs, who lost, the clock, rematch, invite, join).
  Words are decoration only; help is a picture sequence. Opening a room link
  (`/peter?r=4827`) joins at once, no form; a name is optional (the avatar identifies you).

- **Deck.** Pairs of animal cards plus one Schwarzer Peter, a sooty black cat. The host picks
  the deck in the lobby (pictures: a big fan or a small fan, with the expected minutes on an
  hourglass): **classic** (a hand starts at 5 to 8 cards), **short** (about 3 cards in big
  rooms) or **auto**, the default: classic up to 5 players, short from 6. One draw at a time
  makes big classic games long, so the short deck exists.

  | players | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | classic pairs | 7 | 9 | 12 | 14 | 17 | 20 | 23 | 26 | 29 | 32 | 35 |
  | classic cards each | 7-8 | 6-7 | 6-7 | 5-6 | 5-6 | 5-6 | 5-6 | 5-6 | 5-6 | 5-6 | 5-6 |
  | classic draws a game | 4 | 16 | 38 | 57 | 97 | 154 | 225 | 323 | 435 | 585 | 769 |
  | short pairs | 4 | 5 | 6 | 7 | 9 | 10 | 12 | 13 | 15 | 16 | 18 |
  | short cards each | 4-5 | 3-4 | 3-4 | 3 | 3-4 | 3 | 3-4 | 3 | 3-4 | 3 | 3-4 |
  | short draws a game | 3 | 8 | 12 | 21 | 34 | 50 | 69 | 92 | 127 | 159 | 201 |

  Draws are the mean of simulated games with random picks. The state's `minutes` is draws x
  3 s, rounded up: classic at 12 players is about 39 minutes, short about 11.
  There are 35 animal motifs, one per pair even at 12 players.
- **Deal.** The server shuffles and deals everything, one card at a time from the host's
  left. Every pair in a hand is laid down at once (the page animates it during `deal`).
- **Turns.** The drawer takes one face-down card from the *holder*: the next player after
  them in seat order who still holds cards. A drawn card that makes a pair is laid down
  with its partner. Then the turn passes to the next player after the drawer who still
  holds cards. A player whose hand empties is out, safe.
- **End.** When one player is left holding cards, that card is the Peter: they lose. Their
  Peter count goes up and their avatar wears soot until the next game is over.
- **Clock.** A draw has 12 s. When it runs out the server draws a random card for them.
- **Gone.** A phone without a stream for 60 s leaves its seat as if it had tapped leave.
- **Away.** A drawer who timed out twice in a row, or whose phone has been disconnected for 3
  s, is *away*: the server draws for them after 1.5 s. They keep their cards, can still lose,
  and are back the moment they act (draw, order, shuffle, raise) or reconnect.
- **Leaving.** Leaving in the lobby or after a game frees the seat. Leaving mid-game puts
  the seat out (`left`, no Peter counted) and deals its hand, shuffled, round the remaining
  players starting with the one who would have drawn from it; new pairs are laid down. If
  that leaves one player with cards, the game ends with no loser. Coming back mid-game makes
  you a spectator until the next deal.
- **Joining mid-game** gives a seat that waits for the next deal.
- **Host.** The first present seat (not `left`, connected or not) starts a game: from `lobby` or
  `over`, with 2 or more present seats. Rematch is just another start: the room, the seats and
  the Peter counts stay.

## Bluffing

- The holder of a hand can drag their cards into any order (`order`) or have the server
  shuffle it (`shuffle`), any time.
- While someone is choosing from your hand you can raise one card (`raise`) to tempt them.
- The drawer's finger over a card (`hover`) is shown live to the holder and everyone else.
  Hover and raise are slots (positions in the holder's current order). A raised card follows
  its card when the hand is reordered; it drops when the turn moves on.

## Hidden information

The server holds the deck and deals with its own RNG. A player's view holds their own hand
and, of everyone else, only card counts. A drawn card's id goes to the drawer and the holder
only; a pair laid down is public (it lies face up). Nothing else about a hand leaves the
server.

## Cards

A card is an int id. `0` is the Peter. `1..2P` are the pairs: pair `p = (id - 1) / 2`, motif
`p % 35` (`motifs` in the state). Motif images are `img/a<motif>.webp`, the Peter
`img/peter.webp`, the back `img/back.webp`, the soot overlay `img/soot.webp`. A seat's `avatar`
is a motif. The art's source PNGs and prompt live outside the repo.

| motif | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|---|
| animal | fox | owl | bear | rabbit | hedgehog | frog | penguin | elephant | lion |

| motif | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 |
|---|---|---|---|---|---|---|---|---|---|
| animal | panda | pig | duck | koala | raccoon | turtle | giraffe | mouse | dog |

| motif | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 | 26 |
|---|---|---|---|---|---|---|---|---|---|
| animal | tiger | zebra | monkey | cow | sheep | horse | squirrel | beaver | seal |

| motif | 27 | 28 | 29 | 30 | 31 | 32 | 33 | 34 |
|---|---|---|---|---|---|---|---|---|
| animal | flamingo | parrot | crocodile | hippo | kangaroo | sloth | otter | deer |

## API

Everything under `/api/peter`, identity is the signed `bj-player` cookie (`POST /api/name
{name}` sets the name; a join after that takes it). Errors are `{error}` with 404 (room
gone), 409 (move refused) or 400.

| call | body | answer |
|---|---|---|
| `POST /rooms` | | `{code}`, 4 digits |
| `POST /rooms/{code}/join` | optional `{avatar}`, used when free | state; 409 when 12 seats are taken |
| `POST /rooms/{code}/me` | `{name?, avatar?}` | state; 409 when another seat wears that animal |
| `POST /rooms/{code}/deck` | `{deck}`: auto, classic or short; host, outside a game | state |
| `POST /rooms/{code}/leave` | | `{error:"ok"}` |
| `POST /rooms/{code}/start` | `{game}` the game number you saw | state |
| `POST /rooms/{code}/draw` | `{turn, slot}` | state |
| `POST /rooms/{code}/order` | `{hand:[ids]}` a permutation of your hand | state |
| `POST /rooms/{code}/shuffle` | | state |
| `POST /rooms/{code}/raise` | `{slot, card}` (-1 lowers; the card id wins, so a reorder in flight cannot raise the wrong card) | 204 |
| `POST /rooms/{code}/hover` | `{turn, slot}` (-1 none) | 204 |
| `GET /rooms/{code}/state` | | state |
| `GET /rooms/{code}/events` | | SSE, `event: state` frames; 403 without a seat |

The stream carries two kinds of JSON in `event: state` frames:

- a **state** (below), whenever the room's `version` moves;
- a **hover**, `{"hv":turn,"v":version,"h":slot,"r":slot}`: the drawer's hovered slot and
  the holder's raised slot, -1 for none. Tiny on purpose; the page sends hover at most every
  80 ms, the server publishes at most every 60 ms per room and the trailing value on its next
  100 ms tick. A hover carries the version last broadcast; one ahead of the page's state means a
  state was missed: the page fetches `/state`. A page whose seat was freed joins again.

### State

```json
{
  "code": "4827", "version": 41, "build": "…",
  "motifs": 35,          // animal images a0 .. a(motifs-1)
  "deck": "auto",        // the host's setting: auto | classic | short
  "short": false,        // the deck the present players would get (or got)
  "minutes": 3,          // expected length of a game for them
  "you": 0,              // your seat, -1 when you hold none
  "host": 0,             // seat that may start, -1 when none
  "phase": "lobby",      // lobby | deal | play | over
  "game": 3,             // games started in this room
  "turn": 12,            // draws made this game
  "drawer": 2, "holder": 3,   // -1 outside play
  "turnLeftMs": 8000, "turnMs": 12000,  // null when no clock runs
  "dealLeftMs": 0,       // time left in the deal phase
  "seats": [ { "name": "Ana", "avatar": 4, "cards": 5, "pairs": 2, "peters": 1,
               "soot": true, "connected": true, "away": false, "left": false,
               "playing": true, "out": false } , null ],
  "hand": [7, 0, 12],    // your cards in your order
  "dealt": [7, 8, 0, 12],// during deal only: your hand before pairs went down
  "table": [3, 9],       // motifs laid down this game, in order
  "last": { "turn": 12, "from": 3, "to": 2, "slot": 1, "card": -1, "pair": 9, "auto": false },
  "hover": -1, "raised": -1,
  "loser": -1            // seat holding the Peter at the end; -1 none (or no game over)
}
```

`seats[i].playing`: dealt into the current or last game. `out`: playing and no cards left.
`last.card` is the drawn id for drawer and holder, else -1; `last.pair` the motif laid
down by that draw, else -1. `last.auto`: the server drew (clock or away).

## Rooms

`PeterRoom` holds one room behind its own lock; every change bumps `version`. `PeterRooms` is
the registry and a 100 ms sweep: connection flags, the deal and turn clocks, away draws,
broadcasts and pending hovers, then handing rooms back, the same rule as `DraftRooms`: empty
(no present seat) past 2 minutes, or untouched for 30 minutes. `PeterEvents` is the room
kind's own `RoomStreams`; the sweep closes streams of dropped rooms and orphans. At most 300
rooms.

## Files

| File | What |
|---|---|
| `de/mw/peter/PeterRoom.kt` | rules, deal, turns, clocks, views |
| `de/mw/peter/PeterRooms.kt` | registry, sweep, `PeterEvents` |
| `de/mw/peter/PeterRouting.kt` | `/api/peter` |
| `frontend/pages/peterPage.kt`, `tools/peter-dev.html` | the page head, kept in step |
| `static/peter/peter.js`, `peter.css` | the page; top clears `var(--top)` |
| `static/peter/qr.js` | QR encoder for the join link |
| `static/peter/img/` | generated WebP art, precached; source PNGs outside the repo |

Players pick their own name and animal (saved in localStorage `peter.v1`); a link join
joins first with the saved ones, then offers the picker prefilled. The host's lobby shows a
QR code of the join link (`qr.js`, a small local encoder) and the code big, plus a share
button (`navigator.share`, else copy).

The page works from the service worker offline and says a room needs a connection.
Dev twin: `GAME=peter PORT=8140 node tools/game-dev-server.mjs` serves the page with
`static/` from source; the API needs the real server.
