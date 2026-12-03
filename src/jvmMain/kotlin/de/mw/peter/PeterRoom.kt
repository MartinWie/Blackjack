package de.mw.peter

import de.mw.blackjack.BuildInfo
import kotlinx.serialization.Serializable
import kotlin.random.Random

/**
 * One live Schwarzer Peter room: up to 12 seats, the deck, the turns and the clocks. The
 * server is the only one who sees every hand; [snapshot] gives a player their own hand and
 * only counts of the others. Rules and numbers are in `docs/peter-spec.md`.
 *
 * Every method locks the room; the sweep in [PeterRooms] broadcasts when [version] moves.
 */
class PeterRoom(
    val code: String,
    createdAt: Long,
    private val random: Random = Random.Default,
) {

    private class Seat(val playerId: String, var name: String, var avatar: Int, now: Long) {
        var connected = false
        /** Since when the phone has no stream; null while it has one. */
        var offlineSince: Long? = now
        /** Gone mid-game: out of it, shown until the game is over, then the seat is freed. */
        var left = false
        /** Dealt into the current or last game. */
        var playing = false
        val hand = mutableListOf<Int>()
        var pairs = 0
        var peters = 0
        var soot = false
        var misses = 0
        var away = false
        val present get() = !left
        val active get() = playing && !left && hand.isNotEmpty()
    }

    enum class Phase { LOBBY, DEAL, PLAY, OVER }

    /** The deck the host chose; AUTO is classic up to 5 players and short from 6. */
    enum class Deck { AUTO, CLASSIC, SHORT }

    private val seats = arrayOfNulls<Seat>(MAX_SEATS)
    private var deck = Deck.AUTO
    private var phase = Phase.LOBBY
    private var game = 0
    private var turn = 0
    private var drawer = -1
    private var holder = -1
    private var turnSince = 0L
    private var dealUntil = 0L
    private var dealer = 0
    private val dealt = arrayOfNulls<List<Int>>(MAX_SEATS)
    private val table = mutableListOf<Int>()
    private var last: PeterLast? = null
    private var loser = -1
    private var hoverSlot = -1
    /** The holder's raised card (an id, so it follows the card through a reorder). */
    private var raisedCard: Int? = null
    private var hoverDirty = false
    private var hoverSentAt = 0L

    var version = 0L
        private set
    @Volatile
    var broadcastVersion = -1L
    var lastActivity = createdAt
        private set
    /** Since when nobody is present; a room nobody joins is empty from the start. */
    var emptySince: Long? = createdAt
        private set

    private fun touch(now: Long) {
        version++
        lastActivity = now
    }

    private fun seatOf(playerId: String) = seats.indexOfFirst { it?.playerId == playerId }

    private val host get() = seats.indexOfFirst { it?.present == true }

    private fun activeCount() = seats.count { it?.active == true }

    /** The first seat after [from] in seat order that still holds cards, or -1. */
    private fun nextActive(from: Int): Int {
        for (k in 1 until MAX_SEATS) {
            val i = (from + k) % MAX_SEATS
            if (seats[i]?.active == true) return i
        }
        return -1
    }

    /** The seat before [from] that holds cards: the one who draws from [from]. */
    private fun previousActive(from: Int): Int {
        for (k in 1 until MAX_SEATS) {
            val i = (from - k + MAX_SEATS) % MAX_SEATS
            if (seats[i]?.active == true) return i
        }
        return -1
    }

    private val raisedSlot get() = raisedCard?.let { c -> seats.getOrNull(holder)?.hand?.indexOf(c) } ?: -1

    private fun avatarTaken(avatar: Int, by: Int) = seats.withIndex().any { (i, s) -> i != by && s?.present == true && s.avatar == avatar }

    /** [avatar] is used when it is free; otherwise a random free one. */
    @Synchronized
    fun join(playerId: String, name: String, now: Long, avatar: Int? = null): Int? {
        val mine = seatOf(playerId)
        if (mine >= 0) {
            val seat = seats[mine]!!
            seat.name = name
            // Back after leaving mid-game: their cards are gone, so they watch until the next deal.
            if (seat.left) {
                seat.left = false
                seat.playing = false
                seat.offlineSince = if (seat.connected) null else now
                if (avatarTaken(seat.avatar, mine)) seat.avatar = (0 until MOTIFS).filter { !avatarTaken(it, mine) }.random(random)
            }
            emptySince = null
            touch(now)
            return mine
        }
        val free = seats.indexOfFirst { it == null }
        if (free < 0) return null
        val pick = avatar?.takeIf { it in 0 until MOTIFS && !avatarTaken(it, free) }
            ?: (0 until MOTIFS).filter { !avatarTaken(it, free) }.random(random)
        seats[free] = Seat(playerId, name, pick, now)
        emptySince = null
        touch(now)
        return free
    }

    /** A new name or animal for your seat; an animal another present seat wears is refused. */
    @Synchronized
    fun me(playerId: String, name: String?, avatar: Int?, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (avatar != null && (avatar !in 0 until MOTIFS || avatarTaken(avatar, s))) return "that animal is taken"
        name?.let { seats[s]!!.name = it }
        avatar?.let { seats[s]!!.avatar = it }
        touch(now)
        return null
    }

    /**
     * Outside a game the seat is freed. Mid-game the seat is out and its hand is dealt,
     * shuffled, round the players still holding cards, starting with the one who would
     * have drawn from it.
     */
    @Synchronized
    fun leave(playerId: String, now: Long) {
        val s = seatOf(playerId)
        if (s < 0 || seats[s]!!.left) return
        drop(s, now)
        touch(now)
    }

    private fun drop(s: Int, now: Long) {
        val seat = seats[s]!!
        val inGame = (phase == Phase.DEAL || phase == Phase.PLAY) && seat.playing
        if (!inGame) {
            seats[s] = null
        } else {
            val cards = seat.hand.shuffled(random)
            val from = previousActive(s)
            seat.hand.clear()
            seat.left = true
            seat.connected = false
            seat.offlineSince = null
            if (from >= 0) {
                val order = mutableListOf(from)
                var i = nextActive(from)
                while (i >= 0 && i != from) {
                    order += i
                    i = nextActive(i)
                }
                cards.forEachIndexed { k, c -> seats[order[k % order.size]]!!.hand += c }
                order.forEach { layPairs(it) }
            }
            if (activeCount() <= 1) endGame(now, void = true)
            else if (phase == Phase.PLAY) seatTurn(drawer, now)
        }
        if (seats.none { it?.present == true }) emptySince = now
    }

    /**
     * Makes [from] (or the next one who still holds cards) the drawer, drawing from the next
     * player after them. A changed pair of seats is a new turn, so a stale draw is refused.
     */
    private fun seatTurn(from: Int, now: Long) {
        val d = if (from >= 0 && seats[from]?.active == true) from else nextActive(from.coerceAtLeast(0))
        val h = nextActive(d)
        if (d == drawer && h == holder) return
        drawer = d
        holder = h
        turn++
        turnSince = now
        hoverSlot = -1
        raisedCard = null
    }

    @Synchronized
    fun setConnected(playerId: String, connected: Boolean, now: Long) {
        val seat = seats.getOrNull(seatOf(playerId)) ?: return
        if (seat.connected == connected || seat.left) return
        seat.connected = connected
        seat.offlineSince = if (connected) null else now
        if (connected) seat.away = false
        version++
    }

    /** Deals a new game: from the lobby or after one, by the host, with 2 or more present. */
    @Synchronized
    fun start(playerId: String, game: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.LOBBY && phase != Phase.OVER) return "a game is on"
        if (game != this.game) return "that game has started"
        if (s != host) return "the host deals"
        val players = seats.indices.filter { seats[it]?.present == true }
        if (players.size < MIN_PLAYERS) return "waiting for players"
        seats.forEach { it?.apply { playing = false; hand.clear(); pairs = 0; misses = 0; away = false } }
        val n = players.size
        val deck = (0..2 * (if (shortFor(n)) SHORT_PAIRS else PAIRS)[n]).shuffled(random)
        dealer = s
        val first = players.indexOfFirst { it > s }.coerceAtLeast(0)
        deck.forEachIndexed { k, c -> seats[players[(first + k) % players.size]]!!.hand += c }
        table.clear()
        dealt.fill(null)
        players.forEach {
            seats[it]!!.playing = true
            dealt[it] = seats[it]!!.hand.toList()
            layPairs(it)
        }
        this.game++
        turn = 0
        drawer = -1
        holder = -1
        last = null
        loser = -1
        hoverSlot = -1
        raisedCard = null
        phase = Phase.DEAL
        dealUntil = now + DEAL_MILLIS
        touch(now)
        return null
    }

    /** Classic or short for [players] dealt in, after AUTO is resolved. */
    private fun shortFor(players: Int) = when (deck) {
        Deck.AUTO -> players >= SHORT_FROM
        Deck.CLASSIC -> false
        Deck.SHORT -> true
    }

    private fun presentCount() = seats.count { it?.present == true }

    /** The host picks the deck, outside a game. */
    @Synchronized
    fun setDeck(playerId: String, deck: Deck, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (s != host) return "the host picks the deck"
        if (phase == Phase.DEAL || phase == Phase.PLAY) return "a game is on"
        this.deck = deck
        touch(now)
        return null
    }

    /** Lays down every pair in seat [s]'s hand, keeping the order of the rest. */
    private fun layPairs(s: Int) {
        val seat = seats[s]!!
        val counts = seat.hand.filter { it != PETER }.groupingBy(::motif).eachCount()
        counts.forEach { (m, n) ->
            repeat(n / 2) { table += m }
            var drop = n / 2 * 2
            val cards = seat.hand.iterator()
            while (drop > 0 && cards.hasNext()) {
                val c = cards.next()
                if (c != PETER && motif(c) == m) { cards.remove(); drop-- }
            }
            seat.pairs += n / 2
        }
    }

    @Synchronized
    fun draw(playerId: String, turn: Int, slot: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.PLAY || turn != this.turn) return "that turn is over"
        if (s != drawer) return "not your turn"
        if (slot !in seats[holder]!!.hand.indices) return "pick one of their cards"
        seats[s]!!.apply { misses = 0; away = false }
        take(slot, auto = false, now)
        return null
    }

    private fun take(slot: Int, auto: Boolean, now: Long) {
        val d = drawer
        val h = holder
        val card = seats[h]!!.hand.removeAt(slot)
        val hand = seats[d]!!.hand
        var pair = -1
        val partner = if (card == PETER) -1 else hand.indexOfFirst { it != PETER && motif(it) == motif(card) }
        if (partner >= 0) {
            hand.removeAt(partner)
            pair = motif(card)
            table += pair
            seats[d]!!.pairs++
        } else {
            hand += card
        }
        last = PeterLast(turn, h, d, slot, card, pair, auto)
        if (activeCount() <= 1) endGame(now, void = false) else seatTurn(nextActive(d), now)
        touch(now)
    }

    private fun endGame(now: Long, void: Boolean) {
        val holders = seats.indices.filter { seats[it]?.active == true }
        loser = if (!void && holders.size == 1) holders[0] else -1
        if (loser >= 0) {
            seats.forEach { it?.soot = false }
            seats[loser]!!.apply { peters++; soot = true }
        }
        phase = Phase.OVER
        drawer = -1
        holder = -1
        hoverSlot = -1
        raisedCard = null
        for (i in seats.indices) if (seats[i]?.left == true) seats[i] = null
        if (seats.none { it?.present == true }) emptySince = now
    }

    /** Your own cards in a new order: a permutation of your hand. */
    @Synchronized
    fun order(playerId: String, hand: List<Int>, now: Long): String? {
        val seat = seats.getOrNull(seatOf(playerId)) ?: return "you are not in this room"
        if (hand.size != seat.hand.size || hand.sorted() != seat.hand.sorted()) return "those are not your cards"
        seat.hand.clear()
        seat.hand += hand
        seat.away = false
        touch(now)
        return null
    }

    @Synchronized
    fun shuffle(playerId: String, now: Long): String? {
        val seat = seats.getOrNull(seatOf(playerId)) ?: return "you are not in this room"
        seat.hand.shuffle(random)
        seat.away = false
        touch(now)
        return null
    }

    /**
     * The holder raises card [slot] of their hand to tempt the drawer; -1 lowers it. A [card]
     * id wins over the slot: the page's order may not have reached the server yet.
     */
    @Synchronized
    fun raise(playerId: String, slot: Int, now: Long, card: Int? = null): String? {
        val s = seatOf(playerId)
        if (phase != Phase.PLAY || s < 0 || s != holder) return "nobody is drawing from you"
        val hand = seats[s]!!.hand
        val pick = card?.takeIf { it >= 0 }?.let { hand.indexOf(it) } ?: slot
        if (pick != -1 && pick !in hand.indices) return "that is not a card"
        raisedCard = if (pick == -1) null else hand[pick]
        seats[s]!!.away = false
        hoverDirty = true
        lastActivity = now
        return null
    }

    /** The drawer's finger over slot [slot] of the holder's hand; -1 for none. */
    @Synchronized
    fun hover(playerId: String, turn: Int, slot: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (phase != Phase.PLAY || turn != this.turn || s < 0 || s != drawer) return "not your turn"
        if (slot != -1 && slot !in seats[holder]!!.hand.indices) return "that is not a card"
        seats[s]!!.apply { away = false; misses = 0 }
        if (slot != hoverSlot) {
            hoverSlot = slot
            hoverDirty = true
        }
        lastActivity = now
        return null
    }

    /** A hover frame when one is due: changed, and not sent in the last [HOVER_GAP_MILLIS]. */
    @Synchronized
    fun takeHover(now: Long): String? {
        if (!hoverDirty || now - hoverSentAt < HOVER_GAP_MILLIS) return null
        hoverDirty = false
        hoverSentAt = now
        // The version last broadcast, so a page behind it knows it missed a state.
        return """{"hv":$turn,"v":$broadcastVersion,"h":$hoverSlot,"r":$raisedSlot}"""
    }

    /**
     * The clocks: the deal ends, a long-gone phone leaves, an away drawer is drawn for after
     * [AWAY_DRAW_MILLIS] and anyone else after [TURN_MILLIS].
     */
    @Synchronized
    fun tick(now: Long) {
        for (i in seats.indices) {
            val since = seats[i]?.offlineSince ?: continue
            if (seats[i]!!.left) continue
            if (now - since >= GONE_MILLIS) {
                drop(i, now)
                touch(now)
            }
        }
        if (phase == Phase.DEAL && now >= dealUntil) {
            phase = Phase.PLAY
            dealt.fill(null)
            if (activeCount() <= 1) endGame(now, void = false)
            else seatTurn(seats.indices.map { (dealer + 1 + it) % MAX_SEATS }.first { seats[it]?.active == true }, now)
            touch(now)
        }
        if (phase != Phase.PLAY) return
        val seat = seats[drawer]!!
        val since = seat.offlineSince
        if (!seat.away && since != null && now - since >= OFFLINE_AWAY_MILLIS) {
            seat.away = true
            version++
        }
        val waited = now - turnSince
        if (seat.away && waited >= AWAY_DRAW_MILLIS) {
            take(random.nextInt(seats[holder]!!.hand.size), auto = true, now)
        } else if (waited >= TURN_MILLIS) {
            if (++seat.misses >= AWAY_AFTER_MISSES) seat.away = true
            take(random.nextInt(seats[holder]!!.hand.size), auto = true, now)
        }
    }

    /** The room as [playerId] may see it: their own hand, and only counts of everyone else's. */
    @Synchronized
    fun snapshot(playerId: String, now: Long): PeterState {
        val you = seatOf(playerId)
        val mine = seats.getOrNull(you)
        val playing = phase == Phase.PLAY
        val players = presentCount().coerceIn(MIN_PLAYERS, MAX_SEATS)
        val short = shortFor(players)
        return PeterState(
            code = code,
            version = version,
            motifs = MOTIFS,
            deck = deck.name.lowercase(),
            short = short,
            minutes = minutes(players, short),
            build = BuildInfo.id,
            you = you,
            host = host,
            phase = phase.name.lowercase(),
            game = game,
            turn = turn,
            drawer = if (playing) drawer else -1,
            holder = if (playing) holder else -1,
            turnLeftMs = if (playing) (TURN_MILLIS - (now - turnSince)).coerceAtLeast(0) else null,
            turnMs = TURN_MILLIS,
            dealLeftMs = if (phase == Phase.DEAL) (dealUntil - now).coerceAtLeast(0) else 0,
            seats = seats.map { s ->
                s?.let {
                    PeterSeatView(it.name, it.avatar, it.hand.size, it.pairs, it.peters, it.soot, it.connected, it.away,
                        it.left, it.playing, it.playing && it.hand.isEmpty())
                }
            },
            hand = mine?.hand?.toList() ?: emptyList(),
            dealt = if (phase == Phase.DEAL && you >= 0) dealt[you] else null,
            table = table.toList(),
            last = last?.let { if (you == it.from || you == it.to) it else it.copy(card = -1) },
            hover = if (playing) hoverSlot else -1,
            raised = if (playing) raisedSlot else -1,
            loser = if (phase == Phase.OVER) loser else -1,
        )
    }

    /** Nobody present: no seat, or only players who left mid-game. */
    val isEmpty: Boolean @Synchronized get() = seats.none { it?.present == true }

    @Synchronized
    fun seated(playerId: String): Boolean = seatOf(playerId) >= 0

    @Synchronized
    fun playerIds(): List<String> = seats.mapNotNull { it?.playerId }

    companion object {
        const val MAX_SEATS = 12
        const val MIN_PLAYERS = 2
        /** Animal images in `static/peter/img`; one per pair up to 12 players, so no motif repeats. */
        const val MOTIFS = 35
        const val PETER = 0
        /** Pairs in the deck by players dealt in (index); hands start at 5 to 8 cards. */
        val PAIRS = intArrayOf(0, 0, 7, 9, 12, 14, 17, 20, 23, 26, 29, 32, 35)
        /** The short deck: about 3 cards each in big rooms. */
        val SHORT_PAIRS = intArrayOf(0, 0, 4, 5, 6, 7, 9, 10, 12, 13, 15, 16, 18)
        /** AUTO deals the short deck from this many players. */
        const val SHORT_FROM = 6
        /** Mean draws a game takes, simulated with random draws (`docs/peter-spec.md`). */
        private val DRAWS = intArrayOf(0, 0, 4, 16, 38, 57, 97, 154, 225, 323, 435, 585, 769)
        private val SHORT_DRAWS = intArrayOf(0, 0, 3, 8, 12, 21, 34, 50, 69, 92, 127, 159, 201)
        /** Seconds a draw takes at a lively table, for the length shown before a deal. */
        private const val DRAW_SECONDS = 3

        /** Expected minutes of a game, at least 1. */
        fun minutes(players: Int, short: Boolean): Int =
            maxOf(1, ((if (short) SHORT_DRAWS else DRAWS)[players] * DRAW_SECONDS + 59) / 60)
        const val DEAL_MILLIS = 3_500L
        const val TURN_MILLIS = 12_000L
        const val AWAY_DRAW_MILLIS = 1_500L
        const val AWAY_AFTER_MISSES = 2
        const val OFFLINE_AWAY_MILLIS = 3_000L
        /** A phone this long without a stream leaves its seat, as if it had tapped leave. */
        const val GONE_MILLIS = 60_000L
        const val HOVER_GAP_MILLIS = 60L

        fun motif(card: Int) = (card - 1) / 2 % MOTIFS
    }
}

@Serializable
data class PeterLast(
    val turn: Int,
    val from: Int,
    val to: Int,
    val slot: Int,
    /** The drawn id for drawer and holder, -1 for everyone else. */
    val card: Int,
    /** The motif laid down by this draw, or -1. */
    val pair: Int,
    /** The server drew: the clock ran out or the drawer is away. */
    val auto: Boolean,
)

@Serializable
data class PeterSeatView(
    val name: String,
    val avatar: Int,
    val cards: Int,
    val pairs: Int,
    val peters: Int,
    val soot: Boolean,
    val connected: Boolean,
    val away: Boolean,
    val left: Boolean,
    val playing: Boolean,
    val out: Boolean,
)

@Serializable
data class PeterState(
    val code: String,
    val version: Long,
    /** Animal motifs in the deck: `img/a0.webp` up to this, exclusive. */
    val motifs: Int,
    /** The host's deck setting: auto, classic or short. */
    val deck: String,
    /** Whether the next (or current) deal uses the short deck for the players present. */
    val short: Boolean,
    /** Expected length of a game for the players present and that deck. */
    val minutes: Int,
    val build: String,
    val you: Int,
    val host: Int,
    val phase: String,
    val game: Int,
    val turn: Int,
    val drawer: Int,
    val holder: Int,
    val turnLeftMs: Long?,
    val turnMs: Long,
    val dealLeftMs: Long,
    val seats: List<PeterSeatView?>,
    val hand: List<Int>,
    val dealt: List<Int>?,
    val table: List<Int>,
    val last: PeterLast?,
    val hover: Int,
    val raised: Int,
    val loser: Int,
)
