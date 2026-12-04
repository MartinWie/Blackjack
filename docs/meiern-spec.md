# Meiern: spec

The contract between the server (`de.mw.meiern`) and the page (`static/meiern/`). Change an
interface here first.

## The game

Meiern (also Mäxchen or Lügen), the dice and bluffing game, live only: 2 to 12 phones in one
room, joined by QR, link or a 4-digit code. No bots, no solo.

- **No language needed.** Dice, numbers, icons, colour, arrows and motion carry every action
  and state. Words are decoration only; help is a picture sequence behind "?". Opening a room
  link (`/meiern?r=4827`) joins at once; a name is optional (the animal identifies you).
- **Values.** Two dice; the higher die is the tens (3 and 1 is 31). Weakest first:
  31, 32, 41, 42, 43, 51, 52, 53, 54, 61, 62, 63, 64, 65, then the pairs 11 to 66, then
  Mäxchen (21), the highest (`MeiernRoom.ORDER`).
- **A turn.** The player with the cup shakes it (`roll`): the server rolls. They lift the cup
  a little to look (`peek`), then announce a value (`announce`) that beats the last
  announcement of this round, true or not, and the cup passes to the next player in seat
  order still in the game.
- **Believe or doubt.** That player believes (`believe`: takes the cup and rolls, and must
  announce more) or doubts (`doubt`: the cup is lifted for everyone). A lie (the dice are
  less than the announcement) costs the announcer a life; otherwise the doubter loses one.
- **Mäxchen.** A wrong doubt of a Mäxchen costs 2 lives (host option `maexDouble`, on by
  default). After a Mäxchen only Mäxchen can be announced again.
- **Rounds.** A round ends with a doubt. The loser starts the next one with a fresh cup and no
  claim (or the next player still in, if the loser is out). The first round starts with the
  player after the host.
- **Lives** are beer mats; the host picks 1 to 9 (default 5). At 0 a player is out; the last
  one with mats wins and gets a crown on their count. Rematch keeps the room, seats and crowns.
- **Host options** (lobby, as picture tiles):
  - `maexDouble`: a wrong doubt of 21 costs 2 (default on).
  - `blind`: announce without looking. After a roll the cup may go on unpeeked, and a believer
    may pass the old dice on without rolling (`announce` from the roll step); claims made so
    carry `how`: `blind` or `pass`. Default off: you must peek before announcing.
  - `maexFinal`: 21 cannot be beaten. After a Mäxchen the next player can only doubt, or
    believe it, which gives a life up (no dice shown, `reveal.fold`) and starts the next round
    with them. Default off.
- **Clocks.** Roll 10 s, look and announce 20 s, decide 15 s, the lifted cup shows 4.5 s. When a
  clock runs out the server makes the fair move: roll; announce the least value that beats the
  claim (so a timeout gives nothing away); believe. Automatic moves do not count as activity,
  so a table that only plays itself falls idle and is handed back.
- **Away.** A player who timed out twice in a row, or whose phone has been disconnected for
  3 s, is *away*: the server acts for them after 1.5 s. They are back the moment they act or
  reconnect.
- **Gone.** A phone without a stream for 60 s leaves its seat as if it had tapped leave.
- **Leaving.** In the lobby or after a game the seat is freed. Mid-game the seat is out
  (`left`); if it held the cup or made the claim being decided, the round starts over with the
  next player. If one player is left, they win.
- **Joining mid-game** gives a seat that waits for the next game.
- **Host.** The first present seat starts a game (from `lobby` or `over`, 2 or more present)
  and sets the table outside a game.

## Hidden information

The server rolls with `SecureRandom`. The dice are in a view only for the roller after their
own peek (`dice`, during `look`), and for everyone once the cup is lifted (`reveal.dice`).
Nothing else about the dice leaves the server; a timed-out announcement is computed on the
server. `MeiernRoomTest` checks every view.

The roller's lift of the cup while peeking (0 to 100) is relayed to the others as a tilt; it
carries no dice.

## API

Everything under `/api/meiern`, identity is the signed `bj-player` cookie (`POST /api/name
{name}` sets the name; a join after that takes it). Errors are `{error}` with 404 (room
gone), 409 (move refused) or 400.

| call | body | answer |
|---|---|---|
| `POST /rooms` | | `{code}`, 4 digits |
| `POST /rooms/{code}/join` | optional `{avatar}`, used when free | state; 409 when 12 seats are taken |
| `POST /rooms/{code}/me` | `{name?, avatar?}` | state; 409 when another seat wears that animal |
| `POST /rooms/{code}/settings` | `{lives?, maexDouble?, blind?, maexFinal?}`; host, outside a game | state |
| `POST /rooms/{code}/leave` | | `{error:"ok"}` |
| `POST /rooms/{code}/start` | `{game}` the game number you saw | state |
| `POST /rooms/{code}/roll` | `{turn}` | state |
| `POST /rooms/{code}/peek` | `{turn}` | state, now with `dice` |
| `POST /rooms/{code}/announce` | `{turn, value}` | state |
| `POST /rooms/{code}/believe` | `{turn}` | state |
| `POST /rooms/{code}/doubt` | `{turn}` | state |
| `POST /rooms/{code}/lift` | `{turn, amount}` 0 to 100, roller during `look` | 204 |
| `GET /rooms/{code}/state` | | state |
| `GET /rooms/{code}/events` | | SSE, `event: state` frames; 403 without a seat |

`turn` counts steps; a move for a turn that is over is refused, so a late tap cannot land on
the next step.

The stream carries two kinds of JSON in `event: state` frames:

- a **state** (below), whenever the room's `version` moves;
- a **lift**, `{"lf":turn,"v":version,"a":amount}`: the roller's cup lift. The page sends at
  most every 80 ms, the server publishes at most every 60 ms per room and the trailing value on
  its next 100 ms tick. A lift carries the version last broadcast; one ahead of the page's
  state means a state was missed: the page fetches `/state`.

### State

```json
{
  "code": "4827", "version": 41, "build": "…",
  "avatars": 35,          // animal faces, shared with Schwarzer Peter: /static/peter/img/a<n>.webp
  "you": 0, "host": 0,    // -1 when none
  "phase": "play",        // lobby | play | over
  "game": 3, "turn": 57,
  "lives": 5, "maexDouble": true, "blind": false, "maexFinal": false,
  "step": "decide",       // roll | look | decide | reveal; "" outside play
  "actor": 2,             // who acts this step (in reveal: the doubter)
  "stepLeftMs": 8000, "stepMs": 15000,   // null / 0 outside play
  "claim": 54, "claimBy": 1,             // 0 / -1 before the first claim of a round
  "claims": [ {"seat": 0, "value": 42, "how": "look"}, {"seat": 1, "value": 54, "how": "look"} ],
  "rolled": true,         // dice are under the cup
  "peeked": false,        // the roller has looked (look step only)
  "lift": 0,              // the roller's lift, look step only
  "dice": null,           // [high, low] for the roller after a peek, else null
  "reveal": null,         // {by, doubter, claim, dice, lie, loser, lost, fold} during reveal
  "act": {"turn": 56, "kind": "announce", "seat": 1, "auto": false},
  "seats": [ {"name": "Ana", "avatar": 4, "lives": 3, "wins": 1, "connected": true,
              "away": false, "left": false, "playing": true, "out": false}, null ],
  "winner": -1            // seat that won, when over
}
```

`act` is the last move (roll, announce, believe, doubt) for the page's animation; `auto` means
the server made it. `seats[i].playing`: in the current or last game; `out`: playing and no
lives left.

## Rooms

`MeiernRoom` holds one room behind its own lock; every change bumps `version`. `MeiernRooms`
is the registry and a 100 ms sweep: connection flags, the clocks, broadcasts and pending lifts,
then handing rooms back, the same rule as `PeterRooms`: empty (no present seat) past 2
minutes, or untouched for 30 minutes. `MeiernEvents` is the room kind's own `RoomStreams`; the
sweep closes streams of dropped rooms and orphans. At most 300 rooms.

## Files

| File | What |
|---|---|
| `de/mw/meiern/MeiernRoom.kt` | rules, turns, clocks, views |
| `de/mw/meiern/MeiernRooms.kt` | registry, sweep, `MeiernEvents` |
| `de/mw/meiern/MeiernRouting.kt` | `/api/meiern` |
| `frontend/pages/meiernPage.kt`, `tools/meiern-dev.html` | the page head, kept in step |
| `static/meiern/meiern.js`, `meiern.css` | the page; top clears `var(--top)`; dice are CSS |
| `static/meiern/img/` | generated WebP art (cup, beer mat), precached; source PNGs outside the repo |

The page reuses Schwarzer Peter's QR encoder (`/static/peter/qr.js`) and animal faces by path.
Players pick their name and animal (saved in localStorage `meiern.v1`). The host's lobby
shows a QR code of the join link, the code big, and a share button.

The cup: tap it to shake (roll); drag it up, or tap it, to peek; the others see it tilt. The
picker lists all 21 values in rank order, three rows (the rest, then pairs in gold and
Mäxchen in red with a crown); only values that beat the claim are lit and your own roll is
marked with an eye. Pick one, then the arrow passes the cup to the next player's face.

The page works from the service worker offline and says a room needs a connection.
Dev twin: `GAME=meiern PORT=8141 node tools/game-dev-server.mjs` serves the page with
`static/` from source; the API needs the real server.
