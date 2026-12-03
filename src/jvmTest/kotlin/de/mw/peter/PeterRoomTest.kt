package de.mw.peter

import de.mw.peter.PeterRoom.Companion.DEAL_MILLIS
import de.mw.peter.PeterRoom.Companion.PETER
import de.mw.peter.PeterRoom.Companion.motif
import kotlinx.coroutines.runBlocking
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PeterRoomTest {

    private val ids = ('a'..'l').map { it.toString() }

    /** A room with [n] connected players, dealt and past the deal at time [DEAL_MILLIS]. */
    private fun playing(n: Int, seed: Int = 1): PeterRoom {
        val room = PeterRoom("TEST", 0, Random(seed))
        ids.take(n).forEachIndexed { i, id ->
            assertEquals(i, room.join(id, id.uppercase(), 0))
            room.setConnected(id, true, 0)
        }
        assertNull(room.start("a", 0, 0))
        room.tick(DEAL_MILLIS)
        return room
    }

    private fun view(room: PeterRoom, id: String = "a", now: Long = DEAL_MILLIS) = room.snapshot(id, now)

    /** Every card in play: hands plus two per pair laid down. */
    private fun cardsInPlay(room: PeterRoom): Int {
        val v = view(room)
        return v.seats.sumOf { it?.cards ?: 0 } + v.table.size * 2
    }

    /** Draws a random card for whoever's turn it is until the game ends; returns the time then. */
    private fun playOut(room: PeterRoom, start: Long = DEAL_MILLIS): Long {
        var now = start
        val pick = Random(7)
        while (view(room, now = now).phase == "play") {
            val v = view(room, now = now)
            assertNull(room.draw(ids[v.drawer], v.turn, pick.nextInt(v.seats[v.holder]!!.cards), ++now))
            assertTrue(now < start + 10_000, "the game ends")
        }
        return now
    }

    @Test
    fun `the deck scales with the players and every pair is laid down at the deal`() {
        for (n in 2..12) {
            val room = PeterRoom("TEST", 0, Random(n))
            ids.take(n).forEach { room.join(it, it, 0) }
            assertNull(room.setDeck("a", PeterRoom.Deck.CLASSIC, 0))
            assertNull(room.start("a", 0, 0))
            val pairs = PeterRoom.PAIRS[n]
            val dealt = ids.take(n).map { room.snapshot(it, 0).dealt!! }
            assertEquals((0..2 * pairs).toList(), dealt.flatten().sorted(), "$n players: the whole deck is dealt once")
            val sizes = dealt.map { it.size }
            assertTrue(sizes.max() - sizes.min() <= 1, "$n players: even deal $sizes")
            assertTrue(sizes.min() >= 5 && sizes.max() <= 8, "$n players: 5 to 8 cards each, got $sizes")
            ids.take(n).forEach { id ->
                val hand = room.snapshot(id, 0).hand
                val motifs = hand.filter { it != PETER }.map(::motif)
                assertEquals(motifs.size, motifs.toSet().size, "$n players: no pair left in a hand")
            }
            assertEquals(2 * pairs + 1, cardsInPlay(room))
        }
    }

    @Test
    fun `the short deck deals about three each, auto picks it from six players, the host can switch`() {
        for (n in 2..12) {
            val room = PeterRoom("TEST", 0, Random(n))
            ids.take(n).forEach { room.join(it, it, 0) }
            assertEquals(n >= PeterRoom.SHORT_FROM, room.snapshot("a", 0).short, "$n players: auto")
            assertNull(room.setDeck("a", PeterRoom.Deck.SHORT, 0))
            val v = room.snapshot("a", 0)
            assertTrue(v.short)
            assertEquals("short", v.deck)
            assertTrue(v.minutes <= PeterRoom.minutes(n, false))
            assertNull(room.start("a", 0, 0))
            val sizes = ids.take(n).map { room.snapshot(it, 0).dealt!!.size }
            assertEquals(2 * PeterRoom.SHORT_PAIRS[n] + 1, sizes.sum())
            if (n >= PeterRoom.SHORT_FROM) assertTrue(sizes.all { it in 3..4 }, "$n players: $sizes")
        }
        val room = PeterRoom("TEST", 0, Random(1))
        ids.take(8).forEach { room.join(it, it, 0) }
        assertEquals("the host picks the deck", room.setDeck("b", PeterRoom.Deck.CLASSIC, 0))
        assertNull(room.setDeck("a", PeterRoom.Deck.CLASSIC, 0))
        assertFalse(room.snapshot("a", 0).short)
        assertEquals(PeterRoom.minutes(8, false), room.snapshot("a", 0).minutes)
        assertTrue(PeterRoom.minutes(12, false) > 30 && PeterRoom.minutes(12, true) <= 12)
        assertNull(room.start("a", 0, 0))
        assertEquals(2 * PeterRoom.PAIRS[8] + 1, ids.take(8).sumOf { room.snapshot(it, 0).dealt!!.size })
        assertEquals("a game is on", room.setDeck("a", PeterRoom.Deck.SHORT, 0))
    }

    @Test
    fun `turns skip players without cards and each draws from the next who holds some`() {
        val room = playing(5)
        var now = DEAL_MILLIS
        repeat(40) {
            val v = view(room, now = now)
            if (v.phase != "play") return@repeat
            assertTrue(v.seats[v.drawer]!!.cards > 0)
            assertTrue(v.seats[v.holder]!!.cards > 0)
            // The holder is the first seat after the drawer that holds cards.
            var expect = (v.drawer + 1) % 5
            while (v.seats[expect]!!.cards == 0) expect = (expect + 1) % 5
            assertEquals(expect, v.holder)
            val holderBefore = v.seats[v.holder]!!.cards
            assertEquals("not your turn", room.draw(ids[v.holder], v.turn, 0, now))
            assertNull(room.draw(ids[v.drawer], v.turn, 0, ++now))
            val after = view(room, now = now)
            assertEquals(holderBefore - 1, after.seats[v.holder]!!.cards)
            assertEquals(2 * PeterRoom.PAIRS[5] + 1, cardsInPlay(room))
        }
    }

    @Test
    fun `a drawn card that makes a pair is laid down and the last holder of the Peter loses`() {
        for (seed in 1..20) {
            val room = playing(3, seed)
            playOut(room)
            val v = view(room)
            assertEquals("over", v.phase)
            assertTrue(v.loser >= 0)
            assertEquals(listOf(1), v.seats.mapNotNull { it?.cards }.filter { it > 0 })
            assertEquals(1, v.seats[v.loser]!!.cards)
            assertEquals(listOf(PETER), room.snapshot(ids[v.loser], 0).hand)
            assertEquals(1, v.seats[v.loser]!!.peters)
            assertTrue(v.seats[v.loser]!!.soot)
            assertEquals(1, v.seats.count { it?.soot == true })
            assertEquals(PeterRoom.PAIRS[3], v.table.size)
        }
    }

    @Test
    fun `a rematch keeps the room, the seats and the Peter counts`() {
        val room = playing(2)
        playOut(room)
        val loser = view(room).loser
        assertEquals(0, view(room).host)
        assertEquals("the host deals", room.start("b", 1, 1))
        assertEquals("that game has started", room.start("a", 0, 1))
        assertNull(room.start("a", 1, 1))
        val v = room.snapshot("a", 1)
        assertEquals("deal", v.phase)
        assertEquals(2, v.game)
        assertEquals(1, v.seats[loser]!!.peters)
        assertTrue(v.seats[loser]!!.soot, "soot stays on for the next game")
    }

    @Test
    fun `the clock draws a random card and a drawer who keeps missing turns away`() {
        val room = playing(4)
        val start = view(room)
        val drawer = start.drawer
        room.tick(DEAL_MILLIS + PeterRoom.TURN_MILLIS - 1)
        assertEquals(start.turn, view(room).turn)
        room.tick(DEAL_MILLIS + PeterRoom.TURN_MILLIS)
        val after = view(room, now = DEAL_MILLIS + PeterRoom.TURN_MILLIS)
        assertNotEquals(start.turn, after.turn)
        assertTrue(after.last!!.auto)
        assertEquals(drawer, after.last!!.to)
        assertFalse(after.seats[drawer]!!.away, "one miss is not away")
        // Everyone misses until the turn comes round to the same drawer again.
        var now = DEAL_MILLIS + PeterRoom.TURN_MILLIS
        while (view(room, now = now).phase == "play" && view(room, now = now).drawer != drawer) {
            now += PeterRoom.TURN_MILLIS
            room.tick(now)
        }
        if (view(room, now = now).phase != "play") return
        now += PeterRoom.TURN_MILLIS
        room.tick(now)
        assertTrue(view(room, now = now).seats[drawer]!!.away)
    }

    @Test
    fun `an away drawer is drawn for quickly and is back when they act`() {
        val room = playing(3)
        val drawer = view(room).drawer
        val id = ids[drawer]
        room.setConnected(id, false, DEAL_MILLIS)
        room.tick(DEAL_MILLIS + PeterRoom.OFFLINE_AWAY_MILLIS)
        val v = view(room, now = DEAL_MILLIS + PeterRoom.OFFLINE_AWAY_MILLIS)
        // Away and already late, so the draw is made at once.
        assertTrue(v.seats[drawer]!!.away)
        assertTrue(v.last!!.auto)
        room.setConnected(id, true, DEAL_MILLIS + 5_000)
        assertFalse(view(room).seats[drawer]!!.away)
    }

    @Test
    fun `leaving mid-game deals the hand round the others and rejoining waits for the next deal`() {
        val room = playing(4)
        val total = 2 * PeterRoom.PAIRS[4] + 1
        val v = view(room)
        val leaver = (0 until 4).first { it != v.drawer && v.seats[it]!!.cards > 0 }
        room.leave(ids[leaver], DEAL_MILLIS + 1)
        val after = view(room, now = DEAL_MILLIS + 1)
        assertTrue(after.seats[leaver]!!.left)
        assertEquals(0, after.seats[leaver]!!.cards)
        assertEquals(total, cardsInPlay(room))
        assertNotEquals(leaver, after.holder)
        assertNotEquals(leaver, after.drawer)
        // Back mid-game: a spectator holding nothing.
        assertEquals(leaver, room.join(ids[leaver], "Back", DEAL_MILLIS + 2))
        val back = room.snapshot(ids[leaver], DEAL_MILLIS + 2)
        assertFalse(back.seats[leaver]!!.playing)
        assertTrue(back.hand.isEmpty())
        val end = playOut(room, DEAL_MILLIS + 2)
        assertNull(room.start("a", 1, end + 1))
        assertTrue(room.snapshot(ids[leaver], end + 1).seats[leaver]!!.playing, "dealt in again")
    }

    @Test
    fun `a rejoin that never connects still times out, and gets a free animal back`() {
        val room = playing(4)
        val v = view(room)
        val leaver = if (v.drawer == 3 || v.holder == 3) 2 else 3
        val animal = v.seats[leaver]!!.avatar
        room.leave(ids[leaver], DEAL_MILLIS + 1)
        // A newcomer may take the animal of a seat that left...
        val newcomer = room.join("m", "M", DEAL_MILLIS + 1, avatar = animal)!!
        room.setConnected("m", true, DEAL_MILLIS + 1)
        assertEquals(animal, view(room, now = DEAL_MILLIS + 1).seats[newcomer]!!.avatar)
        // ...so the one coming back wears another.
        room.join(ids[leaver], "Back", DEAL_MILLIS + 2)
        assertNotEquals(animal, view(room, now = DEAL_MILLIS + 2).seats[leaver]!!.avatar)
        room.tick(DEAL_MILLIS + 2 + PeterRoom.GONE_MILLIS)
        assertFalse(ids[leaver] in room.playerIds(), "a seat without a stream is dropped")
    }

    @Test
    fun `hovering brings an away drawer back`() {
        val room = playing(3)
        val v = view(room)
        room.setConnected(ids[v.drawer], false, DEAL_MILLIS)
        room.setConnected(ids[v.drawer], true, DEAL_MILLIS + 1)
        // Two missed turns make the drawer away while connected.
        var now = DEAL_MILLIS
        val drawer = v.drawer
        while (!view(room, now = now).seats[drawer]!!.away && view(room, now = now).phase == "play") {
            now += PeterRoom.TURN_MILLIS
            room.tick(now)
        }
        if (view(room, now = now).phase != "play") return
        while (view(room, now = now).drawer != drawer) {
            now += PeterRoom.AWAY_DRAW_MILLIS
            room.tick(now)
            if (view(room, now = now).phase != "play") return
        }
        assertNull(room.hover(ids[drawer], view(room, now = now).turn, 0, now))
        assertFalse(view(room, now = now).seats[drawer]!!.away)
    }

    @Test
    fun `a leave that leaves one holder ends the game without a loser`() {
        val room = playing(2)
        room.leave("b", DEAL_MILLIS + 1)
        val v = view(room, now = DEAL_MILLIS + 1)
        assertEquals("over", v.phase)
        assertEquals(-1, v.loser)
        assertNull(v.seats[1], "the seat is freed once the game is over")
        assertEquals(0, v.seats[0]!!.peters)
    }

    @Test
    fun `a phone gone a minute leaves its seat`() {
        val room = PeterRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        room.join("b", "B", 0)
        room.setConnected("a", true, 0)
        room.tick(PeterRoom.GONE_MILLIS)
        assertEquals(listOf("a"), room.playerIds())
        assertFalse(room.isEmpty)
    }

    @Test
    fun `only the host deals, only with two players, and a room holds twelve`() {
        val room = PeterRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        assertEquals("waiting for players", room.start("a", 0, 0))
        ids.drop(1).forEach { assertNotNull(room.join(it, it, 0)) }
        assertNull(room.join("m", "M", 0))
        assertEquals("the host deals", room.start("b", 0, 0))
        room.leave("a", 1)
        assertEquals(1, room.snapshot("b", 1).host)
        assertNull(room.start("b", 0, 1))
        assertEquals("a game is on", room.start("b", 1, 1))
    }

    @Test
    fun `players pick their own animal and name, no two present seats alike`() {
        val room = PeterRoom("TEST", 0, Random(1))
        room.join("a", "A", 0, avatar = 5)
        room.join("b", "B", 0, avatar = 5)
        val v = room.snapshot("a", 0)
        assertEquals(5, v.seats[0]!!.avatar)
        assertNotEquals(5, v.seats[1]!!.avatar)
        assertEquals("that animal is taken", room.me("b", null, 5, 1))
        assertEquals("that animal is taken", room.me("b", null, PeterRoom.MOTIFS, 1))
        assertNull(room.me("b", "Bea", 7, 1))
        assertEquals("Bea", room.snapshot("a", 1).seats[1]!!.name)
        assertEquals(7, room.snapshot("a", 1).seats[1]!!.avatar)
        assertEquals("you are not in this room", room.me("z", "Z", null, 1))
    }

    @Test
    fun `moves are validated`() {
        val room = playing(3)
        val v = view(room)
        val drawer = ids[v.drawer]
        assertEquals("that turn is over", room.draw(drawer, v.turn + 1, 0, DEAL_MILLIS))
        assertEquals("pick one of their cards", room.draw(drawer, v.turn, 99, DEAL_MILLIS))
        assertEquals("you are not in this room", room.draw("zz", v.turn, 0, DEAL_MILLIS))
        val hand = room.snapshot("a", 0).hand
        assertEquals("those are not your cards", room.order("a", hand.drop(1) + 999, DEAL_MILLIS))
        assertNull(room.order("a", hand.reversed(), DEAL_MILLIS))
        assertEquals(hand.reversed(), room.snapshot("a", 0).hand)
        assertEquals("nobody is drawing from you", room.raise(drawer, 0, DEAL_MILLIS))
        assertEquals("not your turn", room.hover(ids[v.holder], v.turn, 0, DEAL_MILLIS))
    }

    @Test
    fun `hover and a raised card go out as tiny frames, the raise follows its card`() {
        val room = playing(3)
        val v = view(room)
        val holder = ids[v.holder]
        assertNull(room.takeHover(DEAL_MILLIS))
        assertNull(room.raise(holder, 0, DEAL_MILLIS))
        assertNull(room.hover(ids[v.drawer], v.turn, 1, DEAL_MILLIS))
        // Stamped with the version last broadcast, not one still on its way.
        room.broadcastVersion = v.version - 1
        assertEquals("""{"hv":${v.turn},"v":${v.version - 1},"h":1,"r":0}""", room.takeHover(DEAL_MILLIS + 100))
        // Throttled, then sent once the gap has passed.
        assertNull(room.hover(ids[v.drawer], v.turn, 2, DEAL_MILLIS + 101))
        assertNull(room.takeHover(DEAL_MILLIS + 120))
        assertNotNull(room.takeHover(DEAL_MILLIS + 100 + PeterRoom.HOVER_GAP_MILLIS))
        // Reversing the hand moves the raised card to the last slot.
        val hand = room.snapshot(holder, 0).hand
        assertNull(room.order(holder, hand.reversed(), DEAL_MILLIS + 300))
        assertEquals(hand.size - 1, room.snapshot(holder, DEAL_MILLIS + 300).raised)
        // A raise by card id finds the card wherever it is now.
        assertNull(room.raise(holder, 0, DEAL_MILLIS + 400, card = hand[1]))
        assertEquals(hand.size - 2, room.snapshot(holder, DEAL_MILLIS + 400).raised)
    }

    @Test
    fun `no view shows another player's cards`() {
        val room = playing(5)
        var now = DEAL_MILLIS
        repeat(15) {
            val v = view(room, now = now)
            if (v.phase != "play") return@repeat
            assertNull(room.draw(ids[v.drawer], v.turn, 0, ++now))
            val hands = ids.take(5).map { room.snapshot(it, now).hand }
            ids.take(5).forEachIndexed { seat, id ->
                // Card ids travel only in hand, dealt and last.card; each holds only what is yours.
                val mine = room.snapshot(id, now)
                assertEquals(seat, mine.you)
                assertEquals(hands[seat], mine.hand)
                hands.filterIndexed { i, _ -> i != seat }.flatten().forEach { assertFalse(it in mine.hand) }
                assertNull(mine.dealt)
                val last = mine.last!!
                if (seat != last.from && seat != last.to) assertEquals(-1, last.card) else assertTrue(last.card >= 0)
            }
        }
        // A spectator sees no hand at all.
        val outsider = room.snapshot("zz", now)
        assertEquals(-1, outsider.you)
        assertTrue(outsider.hand.isEmpty())
        assertEquals(-1, outsider.last!!.card)
    }

    @Test
    fun `rooms are handed back when empty or abandoned, and the sweep closes their streams`() = runBlocking {
        val fresh = PeterRoom("FRSH", 0)
        assertFalse(PeterRooms.reclaimable(fresh, PeterRooms.EMPTY_TTL_MILLIS))
        assertTrue(PeterRooms.reclaimable(fresh, PeterRooms.EMPTY_TTL_MILLIS + 1))
        val busy = PeterRoom("BUSY", 0).apply { join("a", "A", 0) }
        assertFalse(PeterRooms.reclaimable(busy, PeterRooms.IDLE_MILLIS))
        assertTrue(PeterRooms.reclaimable(busy, PeterRooms.IDLE_MILLIS + 1))

        val now = System.currentTimeMillis()
        val room = PeterRoom("ZZZZ", now)
        PeterRooms.add(room)
        room.join("a", "A", now)
        val sub = PeterEvents.subscribe(room.code, "a")
        val orphan = PeterEvents.subscribe("GONE", "x")
        PeterRooms.sweep(now + 1)
        assertNotNull(PeterRooms.get("ZZZZ"))
        assertTrue("GONE" !in PeterEvents.codes())
        room.leave("a", now + 2)
        PeterRooms.sweep(now + 2 + PeterRooms.EMPTY_TTL_MILLIS + 1)
        assertNull(PeterRooms.get("ZZZZ"))
        assertTrue("ZZZZ" !in PeterEvents.codes())
        assertTrue(sub.channel.isClosedForSend)
        assertTrue(orphan.channel.isClosedForSend)
    }
}
