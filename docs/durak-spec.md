# Durak: spec

The contract between the server (`de.mw.durak`) and the page (`static/durak/`). Change an
interface here first.

## The game

The Russian card game, live only: 2 to 6 phones in one room, joined by QR code, link or a
4-digit code. No bots, no solo, no teams.

- **No language needed.** Cards, icons, numbers, colour, arrows and motion carry every action
  and state (who attacks, who defends, what beats what, take, done, the clock, who lost,
  rematch, invite, join). Words are decoration; help is a picture sequence behind "?".
  Opening a room link (`/durak?r=4827`) joins at once; a name is optional.
- **Deck.** 36 cards, 6 to ace in four suits. The server shuffles; the last card of the deck
  lies face up under it and sets the trump suit. It is drawn last. With 6 players the deal
  uses all 36 cards, so the trump card ends in a hand. Once the trump card is in a hand, only
  its suit stays shown (`trumpCard` is -1).
- **Deal.** 6 cards each, from the host's left.
- **First attack.** In a room's first game (or when the last Durak is gone), whoever holds the
  lowest trump attacks and that card is shown to everyone during the deal (`opener`); with no
  trump dealt, the host's left. In later games the player before the last Durak attacks, so
  the Durak defends first.
- **Bout.** The attacker leads any card at the next player in seat order, the defender. Once a
  card is down, every other player still in the game may throw in cards of a rank already on
  the table (Podkidnoy). A bout holds at most 6 attack cards and never more than the
  defender held when it began (`limit`).
- **Beating.** A higher card of the same suit, or any trump on a card that is not a trump.
- **Take.** The defender may take while a card stands unbeaten. The others may still throw
  in up to the limit; then the defender takes every table card and is skipped: the next
  player attacks.
- **Done.** When every card is beaten, the attackers throw in more or pass. Once all have
  passed (or nobody can add a card: the limit is reached or no thrower holds cards), the
  table goes to the discard pile and the defender attacks next. A pass counts for the table
  it was made on (`step`); any new card asks everyone again.
- **Refill.** After a bout everyone draws back to 6 while the deck lasts: the attacker first,
  round the table, the defender last.
- **Out and the Durak.** With the deck empty, a player without cards is out (`places`). The
  last one holding cards is the Durak: their Durak count goes up and they wear the fool's cap
  until the next game is over. If the last cards go out together, nobody loses.
- **Perevodnoy** (host option, shown as a picture): before any card is beaten, the defender may
  lay a card of the same rank as all attack cards and pass the whole attack on to the next
  player, who must hold at least as many cards as the table then has. It can be passed on
  again. The one who passed it on becomes the attacker, so they draw first after the bout.
- **Host.** The first present seat starts a game (from `lobby` or `over`, 2 or more present)
  and picks the rules outside a game. Rematch is another start: room, seats, counts stay.

## Clock and timeouts

One clock runs for whatever the bout waits on, and starts again on every change to the table.

| waiting for | who | clock | when it runs out |
|---|---|---|---|
| `lead` | the attacker | 20 s | their lowest card is led (lowest non-trump, else lowest trump) |
| `defend` | the defender | 20 s | they take |
| `throw` | everyone who may still throw in | 7 s | they pass |

Each default is the move that hurts the table least: a slow attacker gives away only their
weakest card, a slow defender takes as if they had chosen to, a slow thrower adds nothing.
Two missed lead or defend clocks in a row, or a phone without a stream for 3 s, make a seat
*away*: the server makes its default move after 1.5 s until they act or reconnect. A phone
gone 60 s leaves its seat. The page passes for you by itself, after a short random pause,
when you hold nothing you could throw in, so the table never waits on an empty hand.

## Leaving

Leaving in the lobby or after a game frees the seat. Leaving mid-game puts the seat out
(`left`, no Durak counted): its hand goes to the discard pile face down. If it was defending,
the bout ends as if beaten (refill, the next player attacks). If fewer than 2 players are left
in the game, it ends with no loser. Coming back mid-game, or joining one, gives a seat that
waits for the next deal.

## Hidden information

The server holds the deck and deals with its own RNG. A player's view holds their own hand and,
of everyone else, only card counts. The table, the trump card, the shown lowest trump and the
counts of deck and discard pile are public. Nothing else about a hand leaves the server.

## Cards

A card is an int id `suit * 9 + rank - 6`: suits 0 spades, 1 hearts, 2 diamonds, 3 clubs;
ranks 6 to 14 (11 J, 12 Q, 13 K, 14 A). Faces are drawn in the page (SVG suits, CSS);
trumps get a gold edge and star. The back `img/back.webp`, the table `img/felt.webp` and the
cap `img/cap.webp` are generated art; their source PNGs live outside the repo. Avatars are
Schwarzer Peter's animals, `/static/peter/img/a<n>.webp`, 35 of them.

## API

Everything under `/api/durak`, identity is the signed `bj-player` cookie (`POST /api/name
{name}` sets the name). Errors are `{error}` with 404 (room gone), 409 (move refused) or 400.

| call | body | answer |
|---|---|---|
| `POST /rooms` | | `{code}`, 4 digits |
| `POST /rooms/{code}/join` | optional `{avatar}`, used when free | state; 409 when 6 seats are taken |
| `POST /rooms/{code}/me` | `{name?, avatar?}` | state; 409 when another seat wears that animal |
| `POST /rooms/{code}/mode` | `{mode}`: podkidnoy or perevodnoy; host, outside a game | state |
| `POST /rooms/{code}/leave` | | `{error:"ok"}` |
| `POST /rooms/{code}/start` | `{game}` the game number you saw | state |
| `POST /rooms/{code}/play` | `{card, on}`: `on` the attack index to beat, or -1 to attack, throw in or pass on | state |
| `POST /rooms/{code}/take` | | state |
| `POST /rooms/{code}/pass` | `{step}` the table you saw | state |
| `GET /rooms/{code}/state` | | state |
| `GET /rooms/{code}/events` | | SSE, `event: state` frames whenever `version` moves; 403 without a seat |

### State

```json
{
  "code": "4827", "version": 41, "build": "…", "motifs": 35,
  "mode": "podkidnoy",     // podkidnoy | perevodnoy
  "you": 0, "host": 0,     // -1 when none
  "phase": "play",         // lobby | deal | play | over
  "game": 3,
  "trump": 1, "trumpCard": 13,   // trumpCard -1 once the deck is empty; both -1 before the first game
  "deck": 12, "discard": 8,      // counts
  "attacker": 2, "defender": 3,  // -1 outside deal and play
  "bout": 5, "step": 17,
  "attacks": [4, 22], "attackBy": [2, 0], "defences": [8, -1],  // -1 unbeaten
  "taking": false, "limit": 6, "passed": [0],
  "wait": "defend",        // lead | defend | throw, "" outside play
  "waiting": [3],          // seats the clock waits on
  "clockLeftMs": 14200, "clockMs": 20000,  // null outside play
  "dealLeftMs": 0,
  "seats": [ { "name": "Ana", "avatar": 4, "cards": 5, "duraks": 1, "cap": true,
               "connected": true, "away": false, "left": false, "playing": true, "out": false }, null ],
  "hand": [3, 12, 30],     // your cards; the page sorts them
  "opener": { "seat": 2, "card": 10 },   // the shown lowest trump, until the first card
  "lastBout": { "n": 4, "taken": true, "defender": 1, "cards": 4, "draws": [1, 0, 2, 0, 0, 0] },
  "places": [5, 0],        // seats in the order they went out
  "loser": -1              // the Durak once over; -1 none
}
```

## Rooms

`DurakRoom` holds one room behind its own lock; every change bumps `version`. `DurakRooms` is
the registry and a 100 ms sweep: connection flags, the deal and bout clocks, away moves,
broadcasts, then handing rooms back like Peter's: empty (no present seat) past 2 minutes, or
untouched for 30 minutes. `DurakEvents` is the room kind's own `RoomStreams`; the sweep closes
streams of dropped rooms and orphans. At most 300 rooms.

## Files

| File | What |
|---|---|
| `de/mw/durak/DurakRoom.kt` | rules, deal, bouts, clocks, views |
| `de/mw/durak/DurakRooms.kt` | registry, sweep, `DurakEvents` |
| `de/mw/durak/DurakRouting.kt` | `/api/durak` |
| `frontend/pages/durakPage.kt`, `tools/durak-dev.html` | the page head, kept in step |
| `static/durak/durak.js`, `durak.css` | the page; top clears `var(--top)` |
| `static/durak/img/` | generated WebP art, precached |

The page reuses `static/peter/qr.js` for the join QR code and Peter's animal art. Name and animal
are saved in localStorage `durak.v1` (seeded from Peter's `peter.v1`). `durak.js` mirrors the
beating rule only to grey out cards and light up targets; the server decides every move.
Dev twin: `GAME=durak PORT=8150 node tools/game-dev-server.mjs`; the API needs the real server.
