package de.mw.durak

import de.mw.blackjack.BuildInfo
import kotlinx.serialization.Serializable
import kotlin.random.Random

/**
 * One live Durak room: up to 6 seats, the deck, the bouts and the clocks. The server is the
 * only one who sees every hand; [snapshot] gives a player their own hand and only counts of
 * the others. Rules and numbers are in `docs/durak-spec.md`.
 *
 * Every method locks the room; the sweep in [DurakRooms] broadcasts when [version] moves.
 */
class DurakRoom(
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
        var duraks = 0
        /** The fool's cap: the last Durak wears it until the next game is over. */
        var cap = false
        var misses = 0
        var away = false
        val present get() = !left
    }

    enum class Phase { LOBBY, DEAL, PLAY, OVER }

    /** Podkidnoy: everyone throws in. Perevodnoy adds passing the attack on with a same-rank card. */
    enum class Mode { PODKIDNOY, PEREVODNOY }

    /** What the bout waits for: the first card, the defender, or more cards and passes. */
    private enum class Wait { LEAD, DEFEND, THROW }

    private val seats = arrayOfNulls<Seat>(MAX_SEATS)
    private var mode = Mode.PODKIDNOY
    private var phase = Phase.LOBBY
    private var game = 0
    /** Undrawn cards; the first is drawn next, the last is the trump card lying face up. */
    private val deck = mutableListOf<Int>()
    private var trumpCard = -1
    private var discard = 0
    private var attacker = -1
    private var defender = -1
    private val attacks = mutableListOf<Int>()
    private val attackBy = mutableListOf<Int>()
    private val defences = mutableListOf<Int>()
    private var taking = false
    private val passed = mutableSetOf<Int>()
    private var limit = 0
    private var bout = 0
    /** Moves on every change to the table, so a pass made for an older table is refused. */
    private var step = 0
    private var clockSince = 0L
    private var dealUntil = 0L
    private var opener: DurakOpener? = null
    private var lastBout: DurakBout? = null
    private val places = mutableListOf<Int>()
    private var loser = -1
    /** The last Durak, attacked first in the next game. */
    private var lastDurak: String? = null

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

    private val gameOn get() = phase == Phase.DEAL || phase == Phase.PLAY

    /** Still in this game: dealt in, not gone, and holding cards or able to draw some. */
    private fun inGame(i: Int): Boolean {
        val s = seats.getOrNull(i) ?: return false
        return s.playing && !s.left && (s.hand.isNotEmpty() || deck.isNotEmpty())
    }

    private fun inGameCount() = seats.indices.count(::inGame)

    private fun nextInGame(from: Int): Int {
        for (k in 1 until MAX_SEATS) {
            val i = (from + k) % MAX_SEATS
            if (inGame(i)) return i
        }
        return -1
    }

    private fun previousInGame(from: Int): Int {
        for (k in 1 until MAX_SEATS) {
            val i = (from - k + MAX_SEATS) % MAX_SEATS
            if (inGame(i)) return i
        }
        return -1
    }

    private fun avatarTaken(avatar: Int, by: Int) = seats.withIndex().any { (i, s) -> i != by && s?.present == true && s.avatar == avatar }

    private fun freeAvatar(by: Int) = (0 until MOTIFS).filter { !avatarTaken(it, by) }.random(random)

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
                if (avatarTaken(seat.avatar, mine)) seat.avatar = freeAvatar(mine)
            }
            emptySince = null
            touch(now)
            return mine
        }
        val free = seats.indexOfFirst { it == null }
        if (free < 0) return null
        val pick = avatar?.takeIf { it in 0 until MOTIFS && !avatarTaken(it, free) } ?: freeAvatar(free)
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

    /** The host picks the rules, outside a game. */
    @Synchronized
    fun setMode(playerId: String, mode: Mode, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (s != host) return "the host picks the rules"
        if (gameOn) return "a game is on"
        this.mode = mode
        touch(now)
        return null
    }

    /**
     * Outside a game the seat is freed. Mid-game the seat is out: its cards go to the discard
     * pile face down, and a bout it defended ends as if beaten.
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
        if (!gameOn || !seat.playing) {
            seats[s] = null
        } else {
            val wasIn = inGame(s)
            discard += seat.hand.size
            seat.hand.clear()
            seat.left = true
            seat.connected = false
            seat.offlineSince = null
            passed -= s
            if (inGameCount() <= 1) {
                discard += attacks.size + defences.count { it >= 0 }
                endGame(now, loser = -1, void = true)
            } else if (phase == Phase.PLAY && wasIn) {
                if (s == defender) {
                    taking = false
                    endBout(now)
                } else if (s == attacker) {
                    attacker = previousInGame(defender)
                    opener = null
                    if (attacks.isEmpty()) beginBout(now)
                }
                settle(now)
            } else if (phase == Phase.DEAL && (s == attacker || s == defender)) {
                pickOpener(-1)
            }
        }
        if (seats.none { it?.present == true }) emptySince = now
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
        if (gameOn) return "a game is on"
        if (game != this.game) return "that game has started"
        if (s != host) return "the host deals"
        val players = seats.indices.filter { seats[it]?.present == true }
        if (players.size < MIN_PLAYERS) return "waiting for players"
        seats.forEach { it?.apply { playing = false; hand.clear(); misses = 0; away = false } }
        deck.clear()
        deck += (0 until DECK).shuffled(random)
        trumpCard = deck.last()
        val first = players.indexOfFirst { it > s }.coerceAtLeast(0)
        repeat(HAND) { players.indices.forEach { k -> seats[players[(first + k) % players.size]]!!.hand += deck.removeAt(0) } }
        players.forEach { seats[it]!!.playing = true }
        discard = 0
        clearTable()
        places.clear()
        lastBout = null
        loser = -1
        bout = 0
        pickOpener(s)
        this.game++
        phase = Phase.DEAL
        dealUntil = now + DEAL_MILLIS
        touch(now)
        return null
    }

    /**
     * The first attacker: the one before the last Durak (so the Durak defends first), else
     * whoever holds the lowest trump, which is shown; with no trump dealt, the dealer's left.
     */
    private fun pickOpener(dealer: Int) {
        opener = null
        val durak = lastDurak?.let(::seatOf)?.takeIf { inGame(it) }
        attacker = if (durak != null) {
            previousInGame(durak)
        } else {
            val low = seats.indices.filter(::inGame)
                .flatMap { i -> seats[i]!!.hand.filter { suit(it) == trump }.map { i to it } }
                .minByOrNull { rank(it.second) }
            if (low != null) opener = DurakOpener(low.first, low.second)
            low?.first ?: nextInGame(dealer.coerceAtLeast(0))
        }
        defender = nextInGame(attacker)
    }

    private val trump get() = if (trumpCard >= 0) suit(trumpCard) else -1

    private fun clearTable() {
        attacks.clear()
        attackBy.clear()
        defences.clear()
        taking = false
        passed.clear()
    }

    private fun beginBout(now: Long) {
        clearTable()
        bout++
        step++
        limit = minOf(MAX_ATTACKS, seats[defender]!!.hand.size)
        clockSince = now
    }

    /** A change to the table: passes no longer stand and the clock starts again. */
    private fun changed(now: Long) {
        step++
        passed.clear()
        clockSince = now
    }

    private fun waiting(): Wait = when {
        attacks.isEmpty() -> Wait.LEAD
        !taking && defences.any { it < 0 } -> Wait.DEFEND
        else -> Wait.THROW
    }

    /** Who may still throw a card in: in the game, not the defender, holding cards, not passed. */
    private fun throwers() = seats.indices.filter { it != defender && inGame(it) && seats[it]!!.hand.isNotEmpty() && it !in passed }

    private fun tableRanks() = (attacks + defences.filter { it >= 0 }).map(::rank).toSet()

    /**
     * Lays [card] from your hand. [on] is the attack card to beat (defender), or -1 to attack,
     * throw in, or (defender, Perevodnoy) pass the attack on.
     */
    @Synchronized
    fun play(playerId: String, card: Int, on: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.PLAY) return "no bout is on"
        val seat = seats[s]!!
        if (card !in seat.hand) return "that is not your card"
        if (s == defender) {
            if (on == -1) return transfer(s, card, now)
            if (taking) return "you are taking"
            if (on !in attacks.indices || defences[on] >= 0) return "that card is beaten"
            if (!beats(card, attacks[on])) return "that does not beat it"
            seat.hand.remove(card)
            defences[on] = card
        } else {
            if (on != -1) return "only the defender beats"
            if (!inGame(s)) return "you are out"
            if (attacks.isEmpty()) {
                if (s != attacker) return "the attacker leads"
            } else {
                if (rank(card) !in tableRanks()) return "that rank is not on the table"
                if (attacks.size >= limit) return "the table is full"
            }
            layAttack(s, card)
        }
        acted(seat)
        changed(now)
        settle(now)
        touch(now)
        return null
    }

    private fun layAttack(s: Int, card: Int) {
        seats[s]!!.hand.remove(card)
        attacks += card
        attackBy += s
        defences += -1
        opener = null
    }

    /** Perevodnoy: before anything is beaten, a card of the same rank passes the attack on. */
    private fun transfer(s: Int, card: Int, now: Long): String? {
        if (mode != Mode.PEREVODNOY) return "beat a card or take"
        if (taking || defences.any { it >= 0 }) return "too late to pass it on"
        if (attacks.isEmpty() || attacks.any { rank(it) != rank(card) }) return "pass it on with the same rank"
        val next = nextInGame(s)
        if (next < 0 || attacks.size + 1 > MAX_ATTACKS || seats[next]!!.hand.size < attacks.size + 1) return "they cannot take that many"
        layAttack(s, card)
        // The one who passed it on now attacks: they draw first after the bout.
        attacker = s
        defender = next
        limit = minOf(MAX_ATTACKS, seats[next]!!.hand.size)
        acted(seats[s]!!)
        changed(now)
        settle(now)
        touch(now)
        return null
    }

    /** The defender gives up: the others may still throw in, then the table goes to them. */
    @Synchronized
    fun take(playerId: String, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.PLAY || s != defender) return "you are not defending"
        if (taking) return null
        if (defences.none { it < 0 }) return "nothing to take"
        acted(seats[s]!!)
        startTaking(now)
        touch(now)
        return null
    }

    private fun startTaking(now: Long) {
        taking = true
        changed(now)
        settle(now)
    }

    /** An attacker is done throwing in for the table at [step]. */
    @Synchronized
    fun pass(playerId: String, step: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.PLAY || waiting() != Wait.THROW) return "not yet"
        if (step != this.step) return "the table changed"
        if (s !in throwers()) return null
        acted(seats[s]!!)
        passed += s
        settle(now)
        touch(now)
        return null
    }

    private fun acted(seat: Seat) {
        seat.misses = 0
        seat.away = false
    }

    /** Ends the bout once nobody can or will throw in any more. */
    private fun settle(now: Long) {
        if (phase != Phase.PLAY || waiting() != Wait.THROW) return
        if (attacks.size >= limit || throwers().isEmpty()) endBout(now)
    }

    private fun endBout(now: Long) {
        val taken = taking
        val cards = attacks + defences.filter { it >= 0 }
        val d = defender
        if (taken) seats[d]!!.hand += cards else discard += cards.size
        clearTable()
        // Refill: the attacker first, round the table, the defender last.
        val draws = IntArray(MAX_SEATS)
        val order = (0 until MAX_SEATS).map { (attacker + it) % MAX_SEATS }.filter { it != d } + d
        for (i in order) {
            val seat = seats[i] ?: continue
            if (!seat.playing || seat.left) continue
            while (seat.hand.size < HAND && deck.isNotEmpty()) {
                seat.hand += deck.removeAt(0)
                draws[i]++
            }
        }
        lastBout = DurakBout(bout, taken, d, cards.size, draws.toList())
        markOut()
        val left = seats.indices.filter(::inGame)
        if (left.size <= 1) {
            endGame(now, loser = left.singleOrNull() ?: -1, void = false)
            return
        }
        attacker = if (!taken && inGame(d)) d else nextInGame(d)
        defender = nextInGame(attacker)
        beginBout(now)
    }

    private fun markOut() {
        for (i in seats.indices) {
            val s = seats[i] ?: continue
            if (s.playing && !s.left && i !in places && !inGame(i)) places += i
        }
    }

    private fun endGame(now: Long, loser: Int, void: Boolean) {
        this.loser = loser
        if (!void) {
            seats.forEach { it?.cap = false }
            if (loser >= 0) {
                seats[loser]!!.apply { duraks++; cap = true }
                lastDurak = seats[loser]!!.playerId
            } else {
                lastDurak = null
            }
        }
        phase = Phase.OVER
        clearTable()
        opener = null
        attacker = -1
        defender = -1
        for (i in seats.indices) if (seats[i]?.left == true) {
            seats[i] = null
            places -= i
        }
        if (seats.none { it?.present == true }) emptySince = now
    }

    /**
     * The clocks: the deal ends, a long-gone phone leaves, and a bout that waits too long
     * moves on by itself: the leader's lowest card is led, the defender takes, throwers pass.
     * An away seat is acted for after [AWAY_ACT_MILLIS].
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
            beginBout(now)
            touch(now)
        }
        if (phase != Phase.PLAY) return
        val wait = waiting()
        val awaited = when (wait) {
            Wait.LEAD -> listOf(attacker)
            Wait.DEFEND -> listOf(defender)
            Wait.THROW -> throwers()
        }
        for (i in awaited) {
            val seat = seats[i]!!
            val since = seat.offlineSince
            if (!seat.away && since != null && now - since >= OFFLINE_AWAY_MILLIS) {
                seat.away = true
                version++
            }
        }
        val waited = now - clockSince
        val late = waited >= clockFor(wait)
        when (wait) {
            Wait.LEAD -> {
                val seat = seats[attacker]!!
                if (late || (seat.away && waited >= AWAY_ACT_MILLIS)) {
                    if (late && !seat.away && ++seat.misses >= AWAY_AFTER_MISSES) seat.away = true
                    val card = seat.hand.minWithOrNull(compareBy({ suit(it) == trump }, { rank(it) })) ?: return
                    layAttack(attacker, card)
                    changed(now)
                    touch(now)
                }
            }
            Wait.DEFEND -> {
                val seat = seats[defender]!!
                if (late || (seat.away && waited >= AWAY_ACT_MILLIS)) {
                    if (late && !seat.away && ++seat.misses >= AWAY_AFTER_MISSES) seat.away = true
                    startTaking(now)
                    touch(now)
                }
            }
            Wait.THROW -> {
                val pass = if (late) awaited else awaited.filter { seats[it]!!.away && waited >= AWAY_ACT_MILLIS }
                if (pass.isNotEmpty()) {
                    passed += pass
                    settle(now)
                    touch(now)
                }
            }
        }
    }

    private fun clockFor(wait: Wait) = when (wait) {
        Wait.LEAD -> LEAD_MILLIS
        Wait.DEFEND -> DEFEND_MILLIS
        Wait.THROW -> THROW_MILLIS
    }

    /** The room as [playerId] may see it: their own hand, and only counts of everyone else's. */
    @Synchronized
    fun snapshot(playerId: String, now: Long): DurakState {
        val you = seatOf(playerId)
        val mine = seats.getOrNull(you)
        val playing = phase == Phase.PLAY
        val wait = if (playing) waiting() else null
        val clock = wait?.let(::clockFor)
        return DurakState(
            code = code,
            version = version,
            build = BuildInfo.id,
            motifs = MOTIFS,
            mode = mode.name.lowercase(),
            you = you,
            host = host,
            phase = phase.name.lowercase(),
            game = game,
            trump = if (game > 0) trump else -1,
            // Once drawn (or dealt, with 6 players) the card is in a hand; only its suit stays public.
            trumpCard = if (game > 0 && deck.isNotEmpty()) trumpCard else -1,
            deck = deck.size,
            discard = discard,
            attacker = if (gameOn) attacker else -1,
            defender = if (gameOn) defender else -1,
            bout = bout,
            step = step,
            attacks = attacks.toList(),
            attackBy = attackBy.toList(),
            defences = defences.toList(),
            taking = taking,
            limit = if (gameOn) limit else 0,
            passed = passed.sorted(),
            wait = wait?.name?.lowercase() ?: "",
            waiting = when (wait) {
                Wait.LEAD -> listOf(attacker)
                Wait.DEFEND -> listOf(defender)
                Wait.THROW -> throwers()
                null -> emptyList()
            },
            clockLeftMs = clock?.let { (it - (now - clockSince)).coerceAtLeast(0) },
            clockMs = clock,
            dealLeftMs = if (phase == Phase.DEAL) (dealUntil - now).coerceAtLeast(0) else 0,
            seats = seats.mapIndexed { i, s ->
                s?.let {
                    DurakSeatView(it.name, it.avatar, it.hand.size, it.duraks, it.cap, it.connected, it.away, it.left, it.playing,
                        it.playing && !it.left && i in places)
                }
            },
            hand = mine?.hand?.toList() ?: emptyList(),
            opener = opener,
            lastBout = lastBout,
            places = places.toList(),
            loser = if (phase == Phase.OVER) loser else -1,
        )
    }

    /** Nobody present: no seat, or only players who left mid-game. */
    val isEmpty: Boolean @Synchronized get() = seats.none { it?.present == true }

    @Synchronized
    fun seated(playerId: String): Boolean = seatOf(playerId) >= 0

    @Synchronized
    fun playerIds(): List<String> = seats.mapNotNull { it?.playerId }

    /** Test hook: hands and deck as dealt, to set up a position. */
    @Synchronized
    internal fun rig(hands: Map<Int, List<Int>>, deck: List<Int>, trumpCard: Int) {
        hands.forEach { (i, h) -> seats[i]!!.hand.apply { clear(); addAll(h) } }
        this.deck.clear()
        this.deck += deck
        this.trumpCard = trumpCard
        if (phase == Phase.PLAY) limit = minOf(MAX_ATTACKS, seats[defender]!!.hand.size)
    }

    companion object {
        const val MAX_SEATS = 6
        const val MIN_PLAYERS = 2
        /** Animal avatars, shared with Schwarzer Peter: `static/peter/img/a<n>.webp`. */
        const val MOTIFS = 35
        const val DECK = 36
        const val HAND = 6
        const val MAX_ATTACKS = 6
        const val DEAL_MILLIS = 3_000L
        const val LEAD_MILLIS = 20_000L
        const val DEFEND_MILLIS = 20_000L
        const val THROW_MILLIS = 7_000L
        const val AWAY_ACT_MILLIS = 1_500L
        const val AWAY_AFTER_MISSES = 2
        const val OFFLINE_AWAY_MILLIS = 3_000L
        /** A phone this long without a stream leaves its seat, as if it had tapped leave. */
        const val GONE_MILLIS = 60_000L

        /** Card ids: suit * 9 + rank - 6. Suits 0 spades, 1 hearts, 2 diamonds, 3 clubs. */
        fun suit(card: Int) = card / 9
        fun rank(card: Int) = card % 9 + 6
        fun card(suit: Int, rank: Int) = suit * 9 + rank - 6

        /** Whether [d] beats [a] with [trump] the trump suit. */
        fun beats(d: Int, a: Int, trump: Int): Boolean =
            (suit(d) == suit(a) && rank(d) > rank(a)) || (suit(d) == trump && suit(a) != trump)
    }

    private fun beats(d: Int, a: Int) = beats(d, a, trump)
}

@Serializable
data class DurakOpener(val seat: Int, val card: Int)

@Serializable
data class DurakBout(
    val n: Int,
    val taken: Boolean,
    val defender: Int,
    /** Cards that went to the discard pile or to the defender. */
    val cards: Int,
    /** Cards each seat drew from the deck afterwards. */
    val draws: List<Int>,
)

@Serializable
data class DurakSeatView(
    val name: String,
    val avatar: Int,
    val cards: Int,
    val duraks: Int,
    val cap: Boolean,
    val connected: Boolean,
    val away: Boolean,
    val left: Boolean,
    val playing: Boolean,
    val out: Boolean,
)

@Serializable
data class DurakState(
    val code: String,
    val version: Long,
    val build: String,
    val motifs: Int,
    val mode: String,
    val you: Int,
    val host: Int,
    val phase: String,
    val game: Int,
    val trump: Int,
    val trumpCard: Int,
    val deck: Int,
    val discard: Int,
    val attacker: Int,
    val defender: Int,
    val bout: Int,
    val step: Int,
    val attacks: List<Int>,
    val attackBy: List<Int>,
    val defences: List<Int>,
    val taking: Boolean,
    val limit: Int,
    val passed: List<Int>,
    val wait: String,
    val waiting: List<Int>,
    val clockLeftMs: Long?,
    val clockMs: Long?,
    val dealLeftMs: Long,
    val seats: List<DurakSeatView?>,
    val hand: List<Int>,
    val opener: DurakOpener?,
    val lastBout: DurakBout?,
    val places: List<Int>,
    val loser: Int,
)
