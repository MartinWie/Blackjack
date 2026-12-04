package de.mw.meiern

import de.mw.blackjack.BuildInfo
import kotlinx.serialization.Serializable
import java.security.SecureRandom
import kotlin.random.Random
import kotlin.random.asKotlinRandom

/**
 * One live Meiern room: up to 12 seats, the cup, the claims and the clocks. Only the server
 * knows the dice; [snapshot] shows them to the roller after a peek and to everyone when the
 * cup is lifted. Rules and numbers are in `docs/meiern-spec.md`.
 *
 * Every method locks the room; the sweep in [MeiernRooms] broadcasts when [version] moves.
 */
class MeiernRoom(
    val code: String,
    createdAt: Long,
    private val random: Random = SecureRandom().asKotlinRandom(),
) {

    private class Seat(val playerId: String, var name: String, var avatar: Int, now: Long) {
        var connected = false
        /** Since when the phone has no stream; null while it has one. */
        var offlineSince: Long? = now
        /** Gone mid-game: shown until the game is over, then the seat is freed. */
        var left = false
        /** Dealt into the current or last game. */
        var playing = false
        var lives = 0
        var wins = 0
        var misses = 0
        var away = false
        val present get() = !left
        val alive get() = playing && !left && lives > 0
    }

    enum class Phase { LOBBY, PLAY, OVER }

    /** Within a game: roll the cup, look and announce, the next one decides, the cup is lifted. */
    enum class Step { ROLL, LOOK, DECIDE, REVEAL }

    private val seats = arrayOfNulls<Seat>(MAX_SEATS)
    private var phase = Phase.LOBBY
    private var step = Step.ROLL
    private var game = 0
    private var turn = 0
    private var actor = -1
    private var stepSince = 0L
    /** The dice under the cup, null before the first roll of a round. */
    private var dice: IntArray? = null
    private var peeked = false
    private var claim = 0
    private var claimBy = -1
    private val claims = mutableListOf<MeiernClaim>()
    private var act: MeiernAct? = null
    private var reveal: MeiernReveal? = null
    private var winner = -1
    private var lift = 0
    private var liftDirty = false
    private var liftSentAt = 0L

    private var lives = DEFAULT_LIVES
    private var maexDouble = true
    private var blind = false
    private var maexFinal = false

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

    private fun aliveCount() = seats.count { it?.alive == true }

    /** The first seat after [from] in seat order still in the game, or -1. */
    private fun nextAlive(from: Int): Int {
        for (k in 1..MAX_SEATS) {
            val i = (from + k) % MAX_SEATS
            if (seats[i]?.alive == true) return i
        }
        return -1
    }

    private fun avatarTaken(avatar: Int, by: Int) = seats.withIndex().any { (i, s) -> i != by && s?.present == true && s.avatar == avatar }

    private fun freeAvatar(by: Int) = (0 until AVATARS).filter { !avatarTaken(it, by) }.random(random)

    /** [avatar] is used when it is free; otherwise a random free one. */
    @Synchronized
    fun join(playerId: String, name: String, now: Long, avatar: Int? = null): Int? {
        val mine = seatOf(playerId)
        if (mine >= 0) {
            val seat = seats[mine]!!
            seat.name = name
            // Back after leaving mid-game: out of this game, in the next.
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
        val pick = avatar?.takeIf { it in 0 until AVATARS && !avatarTaken(it, free) } ?: freeAvatar(free)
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
        if (avatar != null && (avatar !in 0 until AVATARS || avatarTaken(avatar, s))) return "that animal is taken"
        name?.let { seats[s]!!.name = it }
        avatar?.let { seats[s]!!.avatar = it }
        touch(now)
        return null
    }

    /** The host's settings, outside a game. Null fields stay as they are. */
    @Synchronized
    fun settings(playerId: String, lives: Int?, maexDouble: Boolean?, blind: Boolean?, maexFinal: Boolean?, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (s != host) return "the host sets the table"
        if (phase == Phase.PLAY) return "a game is on"
        if (lives != null && lives !in 1..MAX_LIVES) return "1 to $MAX_LIVES lives"
        lives?.let { this.lives = it }
        maexDouble?.let { this.maexDouble = it }
        blind?.let { this.blind = it }
        maexFinal?.let { this.maexFinal = it }
        touch(now)
        return null
    }

    /** Outside a game the seat is freed; mid-game the seat is out and the round starts over. */
    @Synchronized
    fun leave(playerId: String, now: Long) {
        val s = seatOf(playerId)
        if (s < 0 || seats[s]!!.left) return
        drop(s, now)
        touch(now)
    }

    private fun drop(s: Int, now: Long) {
        val seat = seats[s]!!
        if (phase != Phase.PLAY || !seat.playing) {
            seats[s] = null
            // A newcomer may take this seat; the crown must not pass to them.
            if (s == winner) winner = -1
        } else {
            val involved = seat.alive && (s == actor || (s == claimBy && step == Step.DECIDE))
            seat.left = true
            seat.connected = false
            seat.offlineSince = null
            if (step != Step.REVEAL) {
                if (aliveCount() <= 1) endGame(now)
                else if (involved) newRound(nextAlive(s), now)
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

    /** A new game: from the lobby or after one, by the host, with 2 or more present. */
    @Synchronized
    fun start(playerId: String, game: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase == Phase.PLAY) return "a game is on"
        if (game != this.game) return "that game has started"
        if (s != host) return "the host starts"
        val players = seats.indices.filter { seats[it]?.present == true }
        if (players.size < MIN_PLAYERS) return "waiting for players"
        seats.forEach { it?.apply { playing = false; this.lives = 0; misses = 0; away = false } }
        players.forEach { seats[it]!!.apply { playing = true; this.lives = this@MeiernRoom.lives } }
        this.game++
        phase = Phase.PLAY
        winner = -1
        reveal = null
        act = null
        newRound(nextAlive(s), now)
        touch(now)
        return null
    }

    /** Clears the cup and the claims; [roller] (or the next one still in) rolls first. */
    private fun newRound(roller: Int, now: Long) {
        claim = 0
        claimBy = -1
        claims.clear()
        dice = null
        reveal = null
        setStep(Step.ROLL, if (seats.getOrNull(roller)?.alive == true) roller else nextAlive(roller.coerceAtLeast(0)), now)
    }

    private fun setStep(step: Step, actor: Int, now: Long) {
        this.step = step
        this.actor = actor
        turn++
        stepSince = now
        peeked = false
        lift = 0
        liftDirty = true
    }

    /** The actor of [turn], or the reason they may not act. */
    private fun actorCheck(playerId: String, turn: Int, step: Step): String? {
        val s = seatOf(playerId)
        if (s < 0) return "you are not in this room"
        if (phase != Phase.PLAY || turn != this.turn || this.step != step) return "that turn is over"
        if (s != actor) return "not your turn"
        seats[s]!!.apply { misses = 0; away = false }
        return null
    }

    @Synchronized
    fun roll(playerId: String, turn: Int, now: Long): String? {
        actorCheck(playerId, turn, Step.ROLL)?.let { return it }
        doRoll(auto = false, now)
        touch(now)
        return null
    }

    private fun doRoll(auto: Boolean, now: Long) {
        dice = intArrayOf(random.nextInt(1, 7), random.nextInt(1, 7))
        act = MeiernAct(turn, "roll", actor, auto)
        setStep(Step.LOOK, actor, now)
    }

    /** The roller lifts the cup to look; their view shows the dice from now on. */
    @Synchronized
    fun peek(playerId: String, turn: Int, now: Long): String? {
        actorCheck(playerId, turn, Step.LOOK)?.let { return it }
        if (!peeked) {
            peeked = true
            touch(now)
        }
        return null
    }

    /** May [value] follow the current claim? Only Mäxchen follows Mäxchen, unless it is final. */
    private fun legal(value: Int): Boolean {
        val r = rank(value)
        if (r < 0) return false
        if (claim == 0) return true
        if (claim == MAEX) return value == MAEX && !maexFinal
        return r > rank(claim)
    }

    /**
     * Announces [value] and passes the cup. After a roll the roller must have peeked, unless the
     * host allows announcing without looking; that also lets a believer pass the old dice on
     * unrolled and unseen.
     */
    @Synchronized
    fun announce(playerId: String, turn: Int, value: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (s >= 0 && phase == Phase.PLAY && turn == this.turn && s == actor && step == Step.ROLL) {
            if (!blind || dice == null) return "roll first"
        } else {
            actorCheck(playerId, turn, Step.LOOK)?.let { return it }
            if (!peeked && !blind) return "look first"
        }
        if (!legal(value)) return "say more than that"
        seats[s]!!.apply { misses = 0; away = false }
        doAnnounce(value, auto = false, now)
        touch(now)
        return null
    }

    private fun doAnnounce(value: Int, auto: Boolean, now: Long) {
        claim = value
        claimBy = actor
        claims += MeiernClaim(actor, value, if (step == Step.ROLL) "pass" else if (peeked) "look" else "blind")
        // Timeouts can chain Mäxchen forever; the history only needs its tail.
        if (claims.size > MAX_CLAIMS) claims.removeAt(0)
        act = MeiernAct(turn, "announce", actor, auto)
        setStep(Step.DECIDE, nextAlive(actor), now)
    }

    /**
     * Believing takes the cup and rolls on. When Mäxchen is final there is nothing left to say,
     * so believing it gives a life up and starts the next round.
     */
    @Synchronized
    fun believe(playerId: String, turn: Int, now: Long): String? {
        actorCheck(playerId, turn, Step.DECIDE)?.let { return it }
        doBelieve(auto = false, now)
        touch(now)
        return null
    }

    private fun doBelieve(auto: Boolean, now: Long) {
        act = MeiernAct(turn, "believe", actor, auto)
        if (claim == MAEX && maexFinal) {
            val s = actor
            seats[s]!!.lives = (seats[s]!!.lives - 1).coerceAtLeast(0)
            reveal = MeiernReveal(claimBy, s, claim, null, lie = false, loser = s, lost = 1, fold = true)
            setStep(Step.REVEAL, s, now)
        } else {
            setStep(Step.ROLL, actor, now)
        }
    }

    /** Lifts the cup: a lie costs the announcer a life, a true claim the doubter (two for Mäxchen). */
    @Synchronized
    fun doubt(playerId: String, turn: Int, now: Long): String? {
        actorCheck(playerId, turn, Step.DECIDE)?.let { return it }
        val d = dice!!
        val shown = value(d[0], d[1])
        val lie = rank(shown) < rank(claim)
        val loser = if (lie) claimBy else actor
        val lost = minOf(if (!lie && claim == MAEX && maexDouble) 2 else 1, seats[loser]?.lives ?: 1)
        seats[loser]?.let { it.lives -= lost }
        reveal = MeiernReveal(claimBy, actor, claim, listOf(maxOf(d[0], d[1]), minOf(d[0], d[1])), lie, loser, lost, fold = false)
        act = MeiernAct(turn, "doubt", actor, false)
        setStep(Step.REVEAL, actor, now)
        touch(now)
        return null
    }

    private fun endGame(now: Long) {
        val left = seats.indices.filter { seats[it]?.alive == true }
        winner = if (left.size == 1) left[0] else -1
        if (winner >= 0) seats[winner]!!.wins++
        phase = Phase.OVER
        actor = -1
        turn++
        stepSince = now
        for (i in seats.indices) if (seats[i]?.left == true) seats[i] = null
        if (seats.none { it?.present == true }) emptySince = now
    }

    /** The roller's lift of the cup while peeking, 0 to 100, shown live to the others. */
    @Synchronized
    fun lift(playerId: String, turn: Int, amount: Int, now: Long): String? {
        val s = seatOf(playerId)
        if (phase != Phase.PLAY || turn != this.turn || s < 0 || s != actor || step != Step.LOOK) return "not your turn"
        val a = amount.coerceIn(0, 100)
        if (a != lift) {
            lift = a
            liftDirty = true
        }
        seats[s]!!.away = false
        lastActivity = now
        return null
    }

    /** A lift frame when one is due: changed, and not sent in the last [LIFT_GAP_MILLIS]. */
    @Synchronized
    fun takeLift(now: Long): String? {
        if (!liftDirty || now - liftSentAt < LIFT_GAP_MILLIS) return null
        liftDirty = false
        liftSentAt = now
        // The version last broadcast, so a page behind it knows it missed a state.
        return """{"lf":$turn,"v":$broadcastVersion,"a":$lift}"""
    }

    private fun stepMillis(step: Step) = when (step) {
        Step.ROLL -> ROLL_MILLIS
        Step.LOOK -> LOOK_MILLIS
        Step.DECIDE -> DECIDE_MILLIS
        Step.REVEAL -> REVEAL_MILLIS
    }

    /**
     * The clocks: a long-gone phone leaves, the lifted cup goes down, and a player who lets the
     * clock run out (or is away) gets the fair move: roll, say the truth or the least that beats
     * the claim, believe.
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
        if (phase != Phase.PLAY) return
        val waited = now - stepSince
        if (step == Step.REVEAL) {
            if (waited < REVEAL_MILLIS) return
            val loser = reveal?.loser ?: actor
            if (aliveCount() <= 1) endGame(now) else newRound(if (seats.getOrNull(loser)?.alive == true) loser else nextAlive(loser), now)
            version++
            return
        }
        val seat = seats[actor]!!
        val since = seat.offlineSince
        if (!seat.away && since != null && now - since >= OFFLINE_AWAY_MILLIS) {
            seat.away = true
            version++
        }
        val late = waited >= stepMillis(step)
        if (!(seat.away && waited >= AWAY_ACT_MILLIS) && !late) return
        if (late && !seat.away && ++seat.misses >= AWAY_AFTER_MISSES) seat.away = true
        when (step) {
            Step.ROLL -> doRoll(auto = true, now)
            Step.LOOK -> doAnnounce(fairClaim(), auto = true, now)
            Step.DECIDE -> doBelieve(auto = true, now)
            Step.REVEAL -> Unit
        }
        // Not touch: a table that only plays itself must still fall idle and be handed back.
        version++
    }

    /** The least value that beats the claim: it tells nobody what is under the cup. */
    private fun fairClaim(): Int = ORDER.first { legal(it) }

    /** The room as [playerId] may see it: the dice only after their own peek, or a lifted cup. */
    @Synchronized
    fun snapshot(playerId: String, now: Long): MeiernState {
        val you = seatOf(playerId)
        val playing = phase == Phase.PLAY
        val d = dice
        val mine = playing && step == Step.LOOK && peeked && you == actor && you >= 0 && d != null
        return MeiernState(
            code = code,
            version = version,
            build = BuildInfo.id,
            avatars = AVATARS,
            you = you,
            host = host,
            phase = phase.name.lowercase(),
            game = game,
            turn = turn,
            lives = lives,
            maexDouble = maexDouble,
            blind = blind,
            maexFinal = maexFinal,
            step = if (playing) step.name.lowercase() else "",
            actor = if (playing) actor else -1,
            stepLeftMs = if (playing) (stepMillis(step) - (now - stepSince)).coerceAtLeast(0) else null,
            stepMs = if (playing) stepMillis(step) else 0,
            claim = claim,
            claimBy = claimBy,
            claims = claims.toList(),
            rolled = d != null,
            peeked = playing && step == Step.LOOK && peeked,
            lift = if (playing && step == Step.LOOK) lift else 0,
            dice = if (mine) listOf(maxOf(d!![0], d[1]), minOf(d[0], d[1])) else null,
            reveal = reveal,
            act = act,
            seats = seats.map { s ->
                s?.let { MeiernSeatView(it.name, it.avatar, it.lives, it.wins, it.connected, it.away, it.left, it.playing, it.playing && it.lives == 0) }
            },
            winner = if (phase == Phase.OVER) winner else -1,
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
        /** Animal faces, shared with Schwarzer Peter (`static/peter/img/a<n>.webp`). */
        const val AVATARS = 35
        const val DEFAULT_LIVES = 5
        const val MAX_LIVES = 9
        const val MAX_CLAIMS = 16
        const val MAEX = 21
        /** Every value, weakest first: the rest 31 to 65, the pairs 11 to 66, then Mäxchen. */
        val ORDER = listOf(31, 32, 41, 42, 43, 51, 52, 53, 54, 61, 62, 63, 64, 65, 11, 22, 33, 44, 55, 66, MAEX)

        fun rank(value: Int) = ORDER.indexOf(value)

        /** Two dice as a value: the higher die is the tens. */
        fun value(a: Int, b: Int) = maxOf(a, b) * 10 + minOf(a, b)

        const val ROLL_MILLIS = 10_000L
        const val LOOK_MILLIS = 20_000L
        const val DECIDE_MILLIS = 15_000L
        const val REVEAL_MILLIS = 4_500L
        const val AWAY_ACT_MILLIS = 1_500L
        const val AWAY_AFTER_MISSES = 2
        const val OFFLINE_AWAY_MILLIS = 3_000L
        /** A phone this long without a stream leaves its seat, as if it had tapped leave. */
        const val GONE_MILLIS = 60_000L
        const val LIFT_GAP_MILLIS = 60L
    }
}

/** One announcement this round. [how]: look (after peeking), blind (unlooked) or pass (unrolled). */
@Serializable
data class MeiernClaim(val seat: Int, val value: Int, val how: String)

/** The last move, for the page's animation: roll, announce, believe or doubt. */
@Serializable
data class MeiernAct(val turn: Int, val kind: String, val seat: Int, val auto: Boolean)

/** A lifted cup (or a Mäxchen given up, [fold], with no dice shown) and who paid for it. */
@Serializable
data class MeiernReveal(
    val by: Int,
    val doubter: Int,
    val claim: Int,
    val dice: List<Int>?,
    val lie: Boolean,
    val loser: Int,
    val lost: Int,
    val fold: Boolean,
)

@Serializable
data class MeiernSeatView(
    val name: String,
    val avatar: Int,
    val lives: Int,
    val wins: Int,
    val connected: Boolean,
    val away: Boolean,
    val left: Boolean,
    val playing: Boolean,
    val out: Boolean,
)

@Serializable
data class MeiernState(
    val code: String,
    val version: Long,
    val build: String,
    val avatars: Int,
    val you: Int,
    val host: Int,
    val phase: String,
    val game: Int,
    val turn: Int,
    val lives: Int,
    val maexDouble: Boolean,
    val blind: Boolean,
    val maexFinal: Boolean,
    val step: String,
    val actor: Int,
    val stepLeftMs: Long?,
    val stepMs: Long,
    val claim: Int,
    val claimBy: Int,
    val claims: List<MeiernClaim>,
    val rolled: Boolean,
    val peeked: Boolean,
    val lift: Int,
    val dice: List<Int>?,
    val reveal: MeiernReveal?,
    val act: MeiernAct?,
    val seats: List<MeiernSeatView?>,
    val winner: Int,
)
