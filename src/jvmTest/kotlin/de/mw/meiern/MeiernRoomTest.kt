package de.mw.meiern

import de.mw.meiern.MeiernRoom.Companion.MAEX
import de.mw.meiern.MeiernRoom.Companion.ORDER
import de.mw.meiern.MeiernRoom.Companion.rank
import kotlinx.coroutines.runBlocking
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MeiernRoomTest {

    private val ids = ('a'..'l').map { it.toString() }

    /** A room with [n] connected players and a game started at time 0. */
    private fun playing(n: Int, seed: Int = 1, setup: MeiernRoom.() -> Unit = {}): MeiernRoom {
        val room = MeiernRoom("TEST", 0, Random(seed))
        ids.take(n).forEachIndexed { i, id ->
            assertEquals(i, room.join(id, id.uppercase(), 0))
            room.setConnected(id, true, 0)
        }
        room.setup()
        assertNull(room.start("a", 0, 0))
        return room
    }

    private fun view(room: MeiernRoom, id: String = "a", now: Long = 0) = room.snapshot(id, now)

    private fun actorId(room: MeiernRoom, now: Long = 0) = ids[view(room, now = now).actor]

    /** Rolls and peeks for the actor; returns the value under the cup. */
    private fun rollAndPeek(room: MeiernRoom, now: Long = 0): Int {
        val id = actorId(room, now)
        assertNull(room.roll(id, view(room, now = now).turn, now))
        assertNull(room.peek(id, view(room, now = now).turn, now))
        val d = room.snapshot(id, now).dice!!
        return d[0] * 10 + d[1]
    }

    /** The least legal value after [claim]. */
    private fun next(claim: Int) = if (claim == 0) ORDER[0] else ORDER[rank(claim) + 1]

    @Test
    fun `values rank Maexchen first, then pairs, then the rest`() {
        assertEquals(21, ORDER.size)
        assertTrue(rank(MAEX) > rank(66))
        assertTrue(rank(11) > rank(65))
        assertTrue(rank(66) > rank(11))
        assertTrue(rank(32) > rank(31))
        assertEquals(31, MeiernRoom.value(1, 3))
        assertEquals(21, MeiernRoom.value(1, 2))
        assertEquals(-1, rank(12))
        assertEquals(-1, rank(13))
    }

    @Test
    fun `a turn rolls, peeks, announces higher and passes the cup`() {
        val room = playing(3)
        var v = view(room)
        assertEquals("play", v.phase)
        assertEquals("roll", v.step)
        assertEquals(1, v.actor)
        assertEquals(5, v.seats[0]!!.lives)
        val b = ids[v.actor]
        assertEquals("not your turn", room.roll("a", v.turn, 0))
        assertEquals("roll first", room.announce(b, v.turn, 31, 0))
        assertNull(room.roll(b, v.turn, 0))
        v = view(room)
        assertEquals("look", v.step)
        assertEquals("look first", room.announce(b, v.turn, 31, 0))
        assertNull(room.peek(b, v.turn, 0))
        assertNull(room.announce(b, v.turn, 54, 0))
        v = view(room)
        assertEquals("decide", v.step)
        assertEquals(2, v.actor)
        assertEquals(54, v.claim)
        assertEquals(1, v.claimBy)
        // Believing takes the cup: roll again, and only more than 54 will do.
        assertNull(room.believe("c", v.turn, 0))
        rollAndPeek(room)
        v = view(room)
        assertEquals("say more than that", room.announce("c", v.turn, 53, 0))
        assertEquals("say more than that", room.announce("c", v.turn, 54, 0))
        assertEquals("say more than that", room.announce("c", v.turn, 12, 0))
        assertNull(room.announce("c", v.turn, 61, 0))
        assertEquals(0, view(room).actor)
        assertEquals(listOf(54, 61), view(room).claims.map { it.value })
    }

    @Test
    fun `doubting a lie costs the announcer a life and doubting the truth costs the doubter`() {
        var lies = 0
        var truths = 0
        for (seed in 1..40) {
            val room = playing(3, seed)
            val roller = actorId(room)
            val under = rollAndPeek(room)
            val v0 = view(room)
            val claim = ORDER[(rank(under) + if (seed % 2 == 0) 1 else 0).coerceAtMost(ORDER.size - 2)]
            assertNull(room.announce(roller, v0.turn, claim, 0))
            val v = view(room)
            val doubter = ids[v.actor]
            assertNull(room.doubt(doubter, v.turn, 0))
            val r = view(room).reveal!!
            assertEquals("reveal", view(room).step)
            val lie = rank(claim) > rank(under)
            assertEquals(lie, r.lie)
            assertEquals(under, r.dice!![0] * 10 + r.dice!![1])
            val loser = if (lie) roller else doubter
            assertEquals(ids.indexOf(loser), r.loser)
            assertEquals(4, view(room).seats[r.loser]!!.lives)
            if (lie) lies++ else truths++
            // The loser rolls first in the next round, with a fresh claim.
            room.tick(MeiernRoom.REVEAL_MILLIS)
            val n = view(room, now = MeiernRoom.REVEAL_MILLIS)
            assertEquals("roll", n.step)
            assertEquals(r.loser, n.actor)
            assertEquals(0, n.claim)
            assertTrue(n.claims.isEmpty())
            assertNull(n.reveal)
        }
        assertTrue(lies > 0 && truths > 0)
    }

    @Test
    fun `a wrong doubt of Maexchen costs two, or one when the host turns that off`() {
        for (double in listOf(true, false)) {
            var checked = false
            for (seed in 1..400) {
                val room = playing(2, seed) { assertNull(settings("a", null, double, null, null, 0)) }
                val roller = actorId(room)
                if (rollAndPeek(room) != MAEX) continue
                assertNull(room.announce(roller, view(room).turn, MAEX, 0))
                val v = view(room)
                assertNull(room.doubt(ids[v.actor], v.turn, 0))
                val r = view(room).reveal!!
                assertFalse(r.lie)
                assertEquals(if (double) 2 else 1, r.lost)
                assertEquals(5 - r.lost, view(room).seats[v.actor]!!.lives)
                checked = true
                break
            }
            assertTrue(checked)
        }
    }

    @Test
    fun `only Maexchen follows Maexchen, and when it is final believing gives a life up`() {
        val room = playing(3)
        rollAndPeek(room)
        assertNull(room.announce(actorId(room), view(room).turn, MAEX, 0))
        assertNull(room.believe(actorId(room), view(room).turn, 0))
        rollAndPeek(room)
        assertEquals("say more than that", room.announce(actorId(room), view(room).turn, 66, 0))
        assertNull(room.announce(actorId(room), view(room).turn, MAEX, 0))

        val fin = playing(3) { assertNull(settings("a", null, null, null, true, 0)) }
        assertTrue(view(fin).maexFinal)
        rollAndPeek(fin)
        assertNull(fin.announce(actorId(fin), view(fin).turn, MAEX, 0))
        val v = view(fin)
        assertNull(fin.believe(ids[v.actor], v.turn, 0))
        val r = view(fin).reveal!!
        assertTrue(r.fold)
        assertNull(r.dice)
        assertEquals(v.actor, r.loser)
        assertEquals(4, view(fin).seats[v.actor]!!.lives)
    }

    @Test
    fun `announcing without looking needs the host's option, and lets a believer pass unrolled`() {
        val room = playing(3) { assertNull(settings("a", null, null, true, null, 0)) }
        val b = actorId(room)
        assertNull(room.roll(b, view(room).turn, 0))
        assertNull(room.announce(b, view(room).turn, 41, 0))
        assertEquals("blind", view(room).claims.last().how)
        assertNull(room.believe(actorId(room), view(room).turn, 0))
        // Straight from the roll step: the old dice go on, unseen.
        val c = actorId(room)
        assertNull(room.announce(c, view(room).turn, 42, 0))
        assertEquals("pass", view(room).claims.last().how)
        assertNull(room.snapshot(c, 0).dice)
        // The first roll of a round cannot be passed on.
        val fresh = playing(2) { assertNull(settings("a", null, null, true, null, 0)) }
        assertEquals("roll first", fresh.announce(actorId(fresh), view(fresh).turn, 31, 0))
    }

    @Test
    fun `the clock rolls, says a fair value and believes, and a player who keeps missing is away`() {
        val room = playing(3)
        val first = view(room).actor
        room.tick(MeiernRoom.ROLL_MILLIS)
        var v = view(room, now = MeiernRoom.ROLL_MILLIS)
        assertEquals("look", v.step)
        assertTrue(v.act!!.auto)
        var t = MeiernRoom.ROLL_MILLIS + MeiernRoom.LOOK_MILLIS
        room.tick(t)
        v = view(room, now = t)
        assertEquals("decide", v.step)
        assertTrue(v.claim > 0)
        assertTrue(v.seats[first]!!.away, "two misses in a row")
        t += MeiernRoom.DECIDE_MILLIS
        room.tick(t)
        v = view(room, now = t)
        assertEquals("roll", v.step)
        assertEquals("believe", v.act!!.kind)
        // An away player is acted for quickly, and is back when they act.
        val away = playing(2)
        val id = actorId(away)
        away.setConnected(id, false, 0)
        away.tick(MeiernRoom.OFFLINE_AWAY_MILLIS)
        assertTrue(view(away, now = MeiernRoom.OFFLINE_AWAY_MILLIS).seats[ids.indexOf(id)]!!.away)
        away.tick(MeiernRoom.OFFLINE_AWAY_MILLIS + 1)
        assertEquals("look", view(away).step)
    }

    @Test
    fun `a timed out claim is the least that beats, so it gives nothing away`() {
        for (seed in 1..30) {
            val room = playing(2, seed)
            val roller = actorId(room)
            rollAndPeek(room)
            assertNull(room.announce(roller, view(room).turn, 64, 0))
            assertNull(room.believe(actorId(room), view(room).turn, 0))
            rollAndPeek(room)
            room.tick(MeiernRoom.LOOK_MILLIS)
            assertEquals(65, view(room, now = MeiernRoom.LOOK_MILLIS).claim)
        }
    }

    @Test
    fun `a table that only plays itself falls idle and is handed back`() {
        val room = playing(2)
        val t0 = room.lastActivity
        var now = 0L
        while (now < MeiernRooms.IDLE_MILLIS + 1) {
            now += 1_000
            room.tick(now)
        }
        assertEquals(t0, room.lastActivity)
        assertTrue(MeiernRooms.reclaimable(room, now))
    }

    @Test
    fun `leaving after your claim was believed does not undo the round`() {
        val room = playing(3)
        val a = actorId(room)
        rollAndPeek(room)
        assertNull(room.announce(a, view(room).turn, 54, 0))
        assertNull(room.believe(actorId(room), view(room).turn, 0))
        val b = view(room).actor
        room.leave(a, 1)
        val v = view(room, now = 1)
        assertEquals(54, v.claim)
        assertEquals(b, v.actor)
        assertEquals("roll", v.step)
    }

    @Test
    fun `losing every life puts a player out and the last one standing wins`() {
        val room = playing(3) { assertNull(settings("a", 1, null, null, null, 0)) }
        var now = 0L
        val pick = Random(3)
        while (view(room, now = now).phase == "play") {
            val v = view(room, now = now)
            val id = ids[v.actor]
            when (v.step) {
                "roll" -> assertNull(room.roll(id, v.turn, now))
                "look" -> {
                    assertNull(room.peek(id, v.turn, now))
                    assertNull(room.announce(id, v.turn, if (v.claim == MAEX) MAEX else next(v.claim), now))
                }
                "decide" -> if (pick.nextBoolean()) assertNull(room.doubt(id, v.turn, now)) else assertNull(room.believe(id, v.turn, now))
                "reveal" -> { now += MeiernRoom.REVEAL_MILLIS; room.tick(now) }
            }
            assertTrue(now < 10 * 60_000L)
        }
        val v = view(room, now = now)
        assertEquals("over", v.phase)
        assertTrue(v.winner >= 0)
        assertEquals(1, v.seats.count { it != null && !it.out })
        assertEquals(1, v.seats[v.winner]!!.wins)
        assertEquals(2, v.seats.count { it?.out == true })
        // A rematch keeps the room, the seats and the wins.
        assertEquals("that game has started", room.start("a", 0, now))
        assertEquals("the host starts", room.start("b", 1, now))
        assertNull(room.start("a", 1, now))
        assertEquals(1, view(room, now = now).seats[v.winner]!!.wins)
        assertTrue(view(room, now = now).seats.filterNotNull().all { it.lives == 1 })
    }

    @Test
    fun `leaving mid-game starts the round over, and a lone player left wins`() {
        val room = playing(3)
        rollAndPeek(room)
        val roller = view(room).actor
        room.leave(ids[roller], 1)
        val v = view(room, now = 1)
        assertTrue(v.seats[roller]!!.left)
        assertEquals("roll", v.step)
        assertNotEquals(roller, v.actor)
        assertEquals(0, v.claim)
        room.leave(ids[v.actor], 2)
        val w = view(room, now = 2)
        assertEquals("over", w.phase)
        assertTrue(w.winner >= 0)
        assertEquals(1, w.seats.count { it != null })
        // Back after leaving mid-game: a seat that waits for the next game.
        val again = playing(3)
        again.leave("c", 1)
        assertNotNull(again.join("c", "C", 2))
        assertFalse(view(again, "c", 2).seats[2]!!.playing)
        assertEquals("a game is on", again.start("a", 1, 2))
    }

    @Test
    fun `only the host starts and sets the table, with two players, and a room holds twelve`() {
        val room = MeiernRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        assertEquals("waiting for players", room.start("a", 0, 0))
        ids.drop(1).forEach { assertNotNull(room.join(it, it, 0)) }
        assertNull(room.join("m", "M", 0))
        assertEquals("the host starts", room.start("b", 0, 0))
        assertEquals("the host sets the table", room.settings("b", 3, null, null, null, 0))
        assertEquals("1 to 9 lives", room.settings("a", 10, null, null, null, 0))
        assertNull(room.settings("a", 3, false, true, true, 0))
        val v = room.snapshot("b", 0)
        assertEquals(3, v.lives)
        assertFalse(v.maexDouble)
        assertTrue(v.blind && v.maexFinal)
        room.leave("a", 1)
        assertEquals(1, room.snapshot("b", 1).host)
        assertNull(room.start("b", 0, 1))
        assertEquals("a game is on", room.settings("b", 4, null, null, null, 1))
        assertEquals(3, room.snapshot("c", 1).seats[2]!!.lives)
    }

    @Test
    fun `players pick their own animal and name, no two present seats alike`() {
        val room = MeiernRoom("TEST", 0, Random(1))
        room.join("a", "A", 0, avatar = 5)
        room.join("b", "B", 0, avatar = 5)
        assertNotEquals(5, room.snapshot("a", 0).seats[1]!!.avatar)
        assertEquals("that animal is taken", room.me("b", null, 5, 1))
        assertEquals("that animal is taken", room.me("b", null, MeiernRoom.AVATARS, 1))
        assertNull(room.me("b", "Bea", 7, 1))
        assertEquals("Bea", room.snapshot("a", 1).seats[1]!!.name)
    }

    @Test
    fun `a phone gone a minute leaves its seat`() {
        val room = MeiernRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        room.join("b", "B", 0)
        room.setConnected("a", true, 0)
        room.tick(MeiernRoom.GONE_MILLIS)
        assertEquals(listOf("a"), room.playerIds())
    }

    @Test
    fun `the cup lift goes out as tiny frames, only from the roller`() {
        val room = playing(3)
        val id = actorId(room)
        assertEquals("not your turn", room.lift(id, view(room).turn, 50, 0))
        assertNull(room.roll(id, view(room).turn, 0))
        assertNotNull(room.takeLift(100))
        val v = view(room)
        assertEquals("not your turn", room.lift("a", v.turn, 50, 0))
        assertNull(room.lift(id, v.turn, 40, 200))
        room.broadcastVersion = v.version
        assertEquals("""{"lf":${v.turn},"v":${v.version},"a":40}""", room.takeLift(200))
        assertNull(room.lift(id, v.turn, 60, 210))
        assertNull(room.takeLift(220))
        assertNotNull(room.takeLift(200 + MeiernRoom.LIFT_GAP_MILLIS))
    }

    @Test
    fun `no view shows the dice before they may be seen`() {
        val room = playing(5)
        var now = 0L
        repeat(60) {
            val v = view(room, now = now)
            if (v.phase != "play") return@repeat
            val id = ids[v.actor]
            ids.take(5).forEach { other ->
                val o = room.snapshot(other, now)
                val mayLook = o.step == "look" && o.peeked && other == id
                if (o.step == "reveal") assertTrue(o.reveal!!.fold || o.reveal!!.dice != null)
                else {
                    assertEquals(mayLook, o.dice != null, "step ${o.step}, ${if (other == id) "roller" else "other"}")
                    assertTrue(o.reveal == null)
                }
            }
            assertNull(room.snapshot("zz", now).dice)
            when (v.step) {
                "roll" -> assertNull(room.roll(id, v.turn, now))
                "look" -> {
                    assertNull(room.snapshot(id, now).dice, "not before the peek")
                    assertNull(room.peek(id, v.turn, now))
                    ids.take(5).filter { it != id }.forEach { assertNull(room.snapshot(it, now).dice) }
                    assertNull(room.announce(id, v.turn, if (v.claim == MAEX) MAEX else next(v.claim), now))
                }
                "decide" -> if (v.claims.size >= 3) assertNull(room.doubt(id, v.turn, now)) else assertNull(room.believe(id, v.turn, now))
                "reveal" -> { now += MeiernRoom.REVEAL_MILLIS; room.tick(now) }
            }
        }
    }

    @Test
    fun `rooms are handed back when empty or abandoned, and the sweep closes their streams`() = runBlocking {
        val fresh = MeiernRoom("FRSH", 0)
        assertFalse(MeiernRooms.reclaimable(fresh, MeiernRooms.EMPTY_TTL_MILLIS))
        assertTrue(MeiernRooms.reclaimable(fresh, MeiernRooms.EMPTY_TTL_MILLIS + 1))
        val busy = MeiernRoom("BUSY", 0).apply { join("a", "A", 0) }
        assertFalse(MeiernRooms.reclaimable(busy, MeiernRooms.IDLE_MILLIS))
        assertTrue(MeiernRooms.reclaimable(busy, MeiernRooms.IDLE_MILLIS + 1))

        val now = System.currentTimeMillis()
        val room = MeiernRoom("ZZZZ", now)
        MeiernRooms.add(room)
        room.join("a", "A", now)
        val sub = MeiernEvents.subscribe(room.code, "a")
        val orphan = MeiernEvents.subscribe("GONE", "x")
        MeiernRooms.sweep(now + 1)
        assertNotNull(MeiernRooms.get("ZZZZ"))
        assertTrue("GONE" !in MeiernEvents.codes())
        room.leave("a", now + 2)
        MeiernRooms.sweep(now + 2 + MeiernRooms.EMPTY_TTL_MILLIS + 1)
        assertNull(MeiernRooms.get("ZZZZ"))
        assertTrue("ZZZZ" !in MeiernEvents.codes())
        assertTrue(sub.channel.isClosedForSend)
        assertTrue(orphan.channel.isClosedForSend)
    }
}
