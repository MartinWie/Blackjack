package de.mw.durak

import de.mw.durak.DurakRoom.Companion.DEAL_MILLIS
import de.mw.durak.DurakRoom.Companion.card
import de.mw.durak.DurakRoom.Companion.rank
import de.mw.durak.DurakRoom.Companion.suit
import kotlinx.coroutines.runBlocking
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DurakRoomTest {

    private val ids = ('a'..'f').map { it.toString() }

    private fun room(n: Int, seed: Int = 1, mode: DurakRoom.Mode = DurakRoom.Mode.PODKIDNOY): DurakRoom {
        val room = DurakRoom("TEST", 0, Random(seed))
        ids.take(n).forEachIndexed { i, id ->
            assertEquals(i, room.join(id, id.uppercase(), 0))
            room.setConnected(id, true, 0)
        }
        assertNull(room.setMode("a", mode, 0))
        return room
    }

    /** A room with [n] connected players, dealt and past the deal at time [DEAL_MILLIS]. */
    private fun playing(n: Int, seed: Int = 1, mode: DurakRoom.Mode = DurakRoom.Mode.PODKIDNOY): DurakRoom {
        val room = room(n, seed, mode)
        assertNull(room.start("a", 0, 0))
        room.tick(DEAL_MILLIS)
        return room
    }

    private fun view(room: DurakRoom, id: String = "a", now: Long = DEAL_MILLIS) = room.snapshot(id, now)

    /** Every card is somewhere: hands, deck, table, discard. */
    private fun assertConserved(room: DurakRoom, now: Long) {
        val v = view(room, now = now)
        val hands = ids.mapNotNull { id -> room.snapshot(id, now).takeIf { it.you >= 0 }?.hand }.flatten()
        val table = v.attacks + v.defences.filter { it >= 0 }
        assertEquals(hands.size, hands.toSet().size, "no card twice in hands")
        assertTrue(hands.none { it in table })
        assertEquals(36, hands.size + table.size + v.deck + v.discard, "36 cards in play")
    }

    /** One legal move for whoever is awaited, chosen at random; false when nothing was done. */
    private fun step(room: DurakRoom, rnd: Random, now: Long): Boolean {
        val v = view(room, now = now)
        if (v.phase != "play") return false
        val trump = v.trump
        when (v.wait) {
            "lead" -> {
                val me = room.snapshot(ids[v.attacker], now)
                assertNull(room.play(ids[v.attacker], me.hand.random(rnd), -1, now))
            }
            "defend" -> {
                val id = ids[v.defender]
                val me = room.snapshot(id, now)
                val pile = v.defences.indexOfFirst { it < 0 }
                val beat = me.hand.filter { DurakRoom.beats(it, v.attacks[pile], trump) }
                if (beat.isEmpty() || rnd.nextInt(6) == 0) assertNull(room.take(id, now))
                else assertNull(room.play(id, beat.random(rnd), pile, now))
            }
            "throw" -> {
                val who = v.waiting.random(rnd)
                val me = room.snapshot(ids[who], now)
                val ranks = (v.attacks + v.defences.filter { it >= 0 }).map(::rank).toSet()
                val can = me.hand.filter { rank(it) in ranks }
                if (can.isNotEmpty() && rnd.nextInt(3) == 0) assertNull(room.play(ids[who], can.random(rnd), -1, now))
                else assertNull(room.pass(ids[who], v.step, now))
            }
        }
        return true
    }

    private fun playOut(room: DurakRoom, seed: Int, start: Long = DEAL_MILLIS): Long {
        val rnd = Random(seed)
        var now = start
        while (view(room, now = now).phase == "play") {
            assertTrue(step(room, rnd, ++now))
            assertConserved(room, now)
            assertTrue(now < start + 5_000, "the game ends")
        }
        return now
    }

    @Test
    fun `the deal gives six each, the trump lies under the deck and the lowest trump leads`() {
        for (n in 2..6) {
            val room = room(n, seed = n)
            assertNull(room.start("a", 0, 0))
            val v = view(room, now = 0)
            assertEquals("deal", v.phase)
            assertEquals(36 - 6 * n, v.deck)
            ids.take(n).forEach { assertEquals(6, room.snapshot(it, 0).hand.size) }
            assertConserved(room, 0)
            if (n < 6) {
                assertEquals(suit(v.trumpCard), v.trump)
                assertTrue(ids.take(n).none { v.trumpCard in room.snapshot(it, 0).hand }, "the trump card is the deck's last")
            } else {
                assertEquals(-1, v.trumpCard, "dealt into a hand, so only its suit is shown")
                assertTrue(v.trump in 0..3)
            }
            val trumps = ids.take(n).flatMap { id -> room.snapshot(id, 0).hand.filter { suit(it) == v.trump } }
            if (trumps.isNotEmpty()) {
                val low = trumps.minBy(::rank)
                assertEquals(low, v.opener!!.card)
                assertEquals(v.opener!!.seat, v.attacker)
                assertTrue(low in room.snapshot(ids[v.attacker], 0).hand)
            }
            assertEquals((v.attacker + 1) % n, v.defender)
        }
    }

    @Test
    fun `beating needs a higher card of the suit or a trump`() {
        val t = 1
        assertTrue(DurakRoom.beats(card(0, 9), card(0, 7), t))
        assertFalse(DurakRoom.beats(card(0, 7), card(0, 9), t))
        assertFalse(DurakRoom.beats(card(2, 14), card(0, 6), t))
        assertTrue(DurakRoom.beats(card(1, 6), card(0, 14), t))
        assertFalse(DurakRoom.beats(card(0, 14), card(1, 6), t))
        assertTrue(DurakRoom.beats(card(1, 7), card(1, 6), t))
    }

    @Test
    fun `random games from two to six players end with one Durak or a draw and keep every card`() {
        for (n in 2..6) for (seed in 1..15) {
            val room = playing(n, seed)
            playOut(room, seed)
            val v = view(room)
            assertEquals("over", v.phase)
            val holding = v.seats.withIndex().filter { (it.value?.cards ?: 0) > 0 }.map { it.index }
            assertTrue(holding.size <= 1)
            assertEquals(holding.singleOrNull() ?: -1, v.loser)
            if (v.loser >= 0) {
                assertEquals(1, v.seats[v.loser]!!.duraks)
                assertTrue(v.seats[v.loser]!!.cap)
                assertEquals(1, v.seats.count { it?.cap == true })
                assertFalse(v.loser in v.places)
            }
            assertEquals(n - holding.size, v.places.size)
            assertEquals(0, v.deck)
        }
    }

    /** Spades are trump; a starts against b. */
    private fun rigged(n: Int, hands: Map<Int, List<Int>>, deck: List<Int> = emptyList(), mode: DurakRoom.Mode = DurakRoom.Mode.PODKIDNOY): DurakRoom {
        val room = playing(n, mode = mode)
        // Seat a must lead: retry seeds until a is the attacker.
        var r = room
        var seed = 2
        while (view(r).attacker != 0) r = playing(n, seed++, mode)
        r.rig(hands, deck, trumpCard = deck.lastOrNull() ?: card(0, 6))
        return r
    }

    @Test
    fun `throw-ins match ranks on the table and stop at six or the defender's hand`() {
        val h = card(1, 9) // hearts
        val room = rigged(3, mapOf(
            0 to listOf(card(1, 9), card(2, 9), card(3, 9), card(1, 10), card(1, 11), card(2, 12)),
            1 to listOf(card(1, 14), card(1, 13)),
            2 to listOf(card(0, 9), card(2, 10), card(3, 6)),
        ))
        val t = DEAL_MILLIS + 1
        assertEquals("the attacker leads", room.play("c", card(0, 9), -1, t))
        assertNull(room.play("a", h, -1, t))
        assertEquals("that rank is not on the table", room.play("a", card(1, 10), -1, t))
        assertEquals("only the defender beats", room.play("c", card(0, 9), 0, t))
        // c throws in a nine: two cards against a defender holding two.
        assertNull(room.play("c", card(0, 9), -1, t))
        assertEquals("the table is full", room.play("a", card(2, 9), -1, t))
        assertEquals("that does not beat it", room.play("b", card(1, 13), 1, t))
        assertNull(room.play("b", card(1, 13), 0, t))
        assertEquals(2, view(room, now = t).limit)
    }

    @Test
    fun `a beaten bout goes to the discard pile, refills attacker first, and the defender attacks next`() {
        val room = rigged(3, mapOf(
            0 to listOf(card(1, 6), card(2, 7), card(2, 8), card(2, 9), card(2, 10), card(2, 11)),
            1 to listOf(card(1, 7), card(3, 7), card(3, 8), card(3, 9), card(3, 10), card(3, 11)),
            2 to listOf(card(1, 12), card(3, 12), card(3, 13), card(3, 14), card(2, 12), card(2, 13)),
        ), deck = listOf(card(1, 8), card(1, 9), card(0, 6)))
        val t = DEAL_MILLIS + 1
        assertNull(room.play("a", card(1, 6), -1, t))
        assertNull(room.play("b", card(1, 7), 0, t))
        val v = view(room, now = t)
        assertEquals("throw", v.wait)
        assertEquals(listOf(0, 2), v.waiting)
        assertEquals("the table changed", room.pass("a", v.step - 1, t))
        assertNull(room.pass("a", v.step, t))
        assertNull(room.pass("c", v.step, t))
        val after = view(room, now = t)
        assertEquals(2, after.discard)
        assertEquals(1, after.attacker, "the defender who beat it attacks")
        assertEquals(2, after.defender)
        assertEquals(listOf(1, 1, 0, 0, 0, 0), after.lastBout!!.draws, "attacker first, defender last")
        assertEquals(listOf(card(1, 8)), room.snapshot("a", t).hand - listOf(card(2, 7), card(2, 8), card(2, 9), card(2, 10), card(2, 11)).toSet())
        assertEquals(1, after.deck)
    }

    @Test
    fun `taking lets the others throw in, then the defender takes all and is skipped`() {
        val room = rigged(3, mapOf(
            0 to listOf(card(1, 6), card(2, 6), card(2, 8)),
            1 to listOf(card(1, 7), card(3, 7), card(3, 8)),
            2 to listOf(card(3, 6), card(3, 12)),
        ))
        val t = DEAL_MILLIS + 1
        assertNull(room.play("a", card(1, 6), -1, t))
        assertEquals("that card is beaten", room.play("b", card(1, 7), 3, t))
        assertNull(room.take("b", t))
        assertEquals("you are taking", room.play("b", card(1, 7), 0, t))
        assertTrue(view(room, now = t).taking)
        assertNull(room.play("c", card(3, 6), -1, t))
        assertNull(room.play("a", card(2, 6), -1, t))
        // Three on the table against a hand of three: full, so the bout ends at once.
        val v = view(room, now = t)
        assertTrue(v.lastBout!!.taken)
        assertEquals(6, room.snapshot("b", t).hand.size)
        assertEquals(2, v.attacker, "the one after the taker attacks")
        assertEquals(0, v.defender)
        assertEquals(0, v.discard)
    }

    @Test
    fun `Perevodnoy passes the attack on with the same rank, only before a beat and to a big enough hand`() {
        val hands = mapOf(
            0 to listOf(card(1, 9), card(2, 6), card(2, 7)),
            1 to listOf(card(2, 9), card(3, 9), card(3, 8)),
            2 to listOf(card(3, 12), card(3, 13), card(3, 14), card(2, 12)),
        )
        val pod = rigged(3, hands)
        val t = DEAL_MILLIS + 1
        assertNull(pod.play("a", card(1, 9), -1, t))
        assertEquals("beat a card or take", pod.play("b", card(2, 9), -1, t))

        val room = rigged(3, hands, mode = DurakRoom.Mode.PEREVODNOY)
        assertNull(room.play("a", card(1, 9), -1, t))
        assertEquals("pass it on with the same rank", room.play("b", card(3, 8), -1, t))
        assertNull(room.play("b", card(2, 9), -1, t))
        val v = view(room, now = t)
        assertEquals(2, v.defender)
        assertEquals(1, v.attacker, "the one who passed it on attacks")
        assertEquals("defend", v.wait)
        assertEquals(2, v.attacks.size)
        // b now throws in like any attacker.
        assertNull(room.play("b", card(3, 9), -1, t))
        assertEquals(3, view(room, now = t).attacks.size)

        val small = rigged(3, hands + (2 to listOf(card(3, 12))), mode = DurakRoom.Mode.PEREVODNOY)
        assertNull(small.play("a", card(1, 9), -1, t))
        assertEquals("they cannot take that many", small.play("b", card(2, 9), -1, t))
    }

    @Test
    fun `the clock leads the lowest card, makes the defender take, and passes for slow throwers`() {
        val room = rigged(3, mapOf(
            0 to listOf(card(0, 7), card(2, 13), card(3, 8)),
            1 to listOf(card(3, 6), card(1, 6)),
            2 to listOf(card(3, 9), card(2, 9)),
        ), deck = listOf(card(0, 6)))
        var now = DEAL_MILLIS + DurakRoom.LEAD_MILLIS
        room.tick(now)
        val v = view(room, now = now)
        assertEquals(listOf(card(3, 8)), v.attacks, "the lowest card that is not a trump")
        now += DurakRoom.DEFEND_MILLIS
        room.tick(now)
        assertTrue(view(room, now = now).taking)
        now += DurakRoom.THROW_MILLIS
        room.tick(now)
        val after = view(room, now = now)
        assertTrue(after.lastBout!!.taken)
        assertEquals(3, room.snapshot("b", now).hand.size)
        assertFalse(after.seats[1]!!.away, "one miss is not away")
    }

    @Test
    fun `a defender who keeps missing goes away, is acted for quickly, and is back when they act`() {
        val room = playing(2)
        var now = DEAL_MILLIS
        val d = view(room).defender
        val id = ids[d]
        repeat(12) {
            val v = view(room, now = now)
            if (v.phase != "play" || v.seats[d]!!.away) return@repeat
            if (v.wait == "lead" && v.attacker != d) { assertNull(room.play(ids[v.attacker], room.snapshot(ids[v.attacker], now).hand.first(), -1, now)); return@repeat }
            now += if (v.wait == "throw") DurakRoom.THROW_MILLIS else DurakRoom.DEFEND_MILLIS
            room.tick(now)
        }
        assertTrue(view(room, now = now).seats[d]!!.away)
        room.setConnected(id, false, now)
        room.setConnected(id, true, now + 1)
        assertFalse(view(room, now = now + 1).seats[d]!!.away)
    }

    @Test
    fun `an offline defender is away after a few seconds and takes after a moment`() {
        val room = playing(3)
        val v = view(room)
        assertNull(room.play(ids[v.attacker], room.snapshot(ids[v.attacker], DEAL_MILLIS).hand.first(), -1, DEAL_MILLIS))
        room.setConnected(ids[v.defender], false, DEAL_MILLIS)
        val now = DEAL_MILLIS + DurakRoom.OFFLINE_AWAY_MILLIS
        room.tick(now)
        val after = view(room, now = now)
        assertTrue(after.seats[v.defender]!!.away)
        assertTrue(after.taking)
    }

    @Test
    fun `leaving mid-game discards the hand, a defender's bout ends, and two players becomes void`() {
        val room = playing(4)
        val v = view(room)
        assertNull(room.play(ids[v.attacker], room.snapshot(ids[v.attacker], DEAL_MILLIS).hand.first(), -1, DEAL_MILLIS + 1))
        room.leave(ids[v.defender], DEAL_MILLIS + 2)
        val after = view(room, now = DEAL_MILLIS + 2)
        assertTrue(after.seats[v.defender]!!.left)
        assertEquals("lead", after.wait)
        assertNotEquals(v.defender, after.attacker)
        assertNotEquals(v.defender, after.defender)
        assertEquals(7, after.discard)
        assertConserved(room, DEAL_MILLIS + 2)
        // Back mid-game: watching until the next deal.
        room.join(ids[v.defender], "Back", DEAL_MILLIS + 3)
        assertFalse(view(room, now = DEAL_MILLIS + 3).seats[v.defender]!!.playing)
        val end = playOut(room, 3, DEAL_MILLIS + 3)
        assertNull(room.start("a", 1, end + 1))
        assertTrue(view(room, now = end + 1).seats[v.defender]!!.playing)

        val two = playing(2)
        two.leave("b", DEAL_MILLIS + 1)
        val w = view(two, now = DEAL_MILLIS + 1)
        assertEquals("over", w.phase)
        assertEquals(-1, w.loser)
        assertNull(w.seats[1])
        assertEquals(0, w.seats[0]!!.duraks)
    }

    @Test
    fun `a rematch keeps the room, the counts and the cap, and the Durak defends first`() {
        val room = playing(3, seed = 4)
        var end = playOut(room, 4)
        var seed = 5
        while (view(room, now = end).loser < 0) {
            assertNull(room.start("a", view(room, now = end).game, end + 1))
            room.tick(end + 1 + DEAL_MILLIS)
            end = playOut(room, seed++, end + 1 + DEAL_MILLIS)
        }
        val v = view(room, now = end)
        val loser = v.loser
        assertEquals("the host deals", room.start("b", v.game, end + 1))
        assertEquals("that game has started", room.start("a", v.game - 1, end + 1))
        assertNull(room.start("a", v.game, end + 1))
        val next = view(room, now = end + 1)
        assertEquals(loser, next.defender, "the Durak is attacked first")
        assertNull(next.opener)
        assertTrue(next.seats[loser]!!.cap, "the cap stays on through the next game")
        assertEquals(1, next.seats[loser]!!.duraks)
    }

    @Test
    fun `only the host deals and sets the rules, only with two players, and a room holds six`() {
        val room = DurakRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        assertEquals("waiting for players", room.start("a", 0, 0))
        ids.drop(1).forEach { assertNotNull(room.join(it, it, 0)) }
        assertNull(room.join("z", "Z", 0))
        assertEquals("the host picks the rules", room.setMode("b", DurakRoom.Mode.PEREVODNOY, 0))
        assertNull(room.setMode("a", DurakRoom.Mode.PEREVODNOY, 0))
        assertEquals("perevodnoy", room.snapshot("b", 0).mode)
        assertEquals("the host deals", room.start("b", 0, 0))
        room.leave("a", 1)
        assertEquals(1, room.snapshot("b", 1).host)
        assertNull(room.start("b", 0, 1))
        assertEquals("a game is on", room.start("b", 1, 1))
        assertEquals("a game is on", room.setMode("b", DurakRoom.Mode.PODKIDNOY, 1))
    }

    @Test
    fun `players pick their own animal and name, no two present seats alike`() {
        val room = DurakRoom("TEST", 0, Random(1))
        room.join("a", "A", 0, avatar = 5)
        room.join("b", "B", 0, avatar = 5)
        val v = room.snapshot("a", 0)
        assertEquals(5, v.seats[0]!!.avatar)
        assertNotEquals(5, v.seats[1]!!.avatar)
        assertEquals("that animal is taken", room.me("b", null, 5, 1))
        assertNull(room.me("b", "Bea", 7, 1))
        assertEquals("Bea", room.snapshot("a", 1).seats[1]!!.name)
    }

    @Test
    fun `moves are validated`() {
        val room = playing(3)
        val v = view(room)
        val att = ids[v.attacker]
        val def = ids[v.defender]
        val other = ids[3 - v.attacker - v.defender]
        val mine = room.snapshot(att, DEAL_MILLIS).hand
        assertEquals("that is not your card", room.play(att, room.snapshot(def, DEAL_MILLIS).hand.first(), -1, DEAL_MILLIS))
        assertEquals("the attacker leads", room.play(other, room.snapshot(other, DEAL_MILLIS).hand.first(), -1, DEAL_MILLIS))
        assertEquals("you are not defending", room.take(att, DEAL_MILLIS))
        assertEquals("not yet", room.pass(att, v.step, DEAL_MILLIS))
        assertEquals("you are not in this room", room.play("zz", 0, -1, DEAL_MILLIS))
        assertNull(room.play(att, mine.first(), -1, DEAL_MILLIS))
        assertEquals("that card is beaten", room.play(def, room.snapshot(def, DEAL_MILLIS).hand.first(), 5, DEAL_MILLIS))
    }

    @Test
    fun `no view shows another player's cards`() {
        val room = playing(5)
        val rnd = Random(9)
        var now = DEAL_MILLIS
        repeat(60) {
            if (!step(room, rnd, ++now)) return@repeat
            val hands = ids.take(5).map { room.snapshot(it, now).hand }
            ids.take(5).forEachIndexed { seat, id ->
                val v = room.snapshot(id, now)
                assertEquals(seat, v.you)
                assertEquals(hands[seat], v.hand)
                val others = hands.filterIndexed { i, _ -> i != seat }.flatten().toSet()
                // Card ids travel only in hand, the public table, the trump card and the shown lowest trump.
                assertTrue(v.hand.none { it in others })
                v.seats.forEachIndexed { i, s -> if (s != null) assertEquals(hands[i].size, s.cards) }
            }
            // Everything else that names a card is public: the same for every phone.
            val views = ids.take(5).map { room.snapshot(it, now) }
            views.forEach { v ->
                assertEquals(views[0].attacks, v.attacks)
                assertEquals(views[0].defences, v.defences)
                assertEquals(views[0].trumpCard, v.trumpCard)
                assertEquals(views[0].opener, v.opener)
                assertEquals(views[0].lastBout, v.lastBout)
            }
        }
        val outsider = room.snapshot("zz", now)
        assertEquals(-1, outsider.you)
        assertTrue(outsider.hand.isEmpty())
    }

    @Test
    fun `rooms are handed back when empty or abandoned, and the sweep closes their streams`() = runBlocking {
        val fresh = DurakRoom("FRSH", 0)
        assertFalse(DurakRooms.reclaimable(fresh, DurakRooms.EMPTY_TTL_MILLIS))
        assertTrue(DurakRooms.reclaimable(fresh, DurakRooms.EMPTY_TTL_MILLIS + 1))
        val busy = DurakRoom("BUSY", 0).apply { join("a", "A", 0) }
        assertFalse(DurakRooms.reclaimable(busy, DurakRooms.IDLE_MILLIS))
        assertTrue(DurakRooms.reclaimable(busy, DurakRooms.IDLE_MILLIS + 1))

        val now = System.currentTimeMillis()
        val room = DurakRoom("ZZZZ", now)
        DurakRooms.add(room)
        room.join("a", "A", now)
        val sub = DurakEvents.subscribe(room.code, "a")
        val orphan = DurakEvents.subscribe("GONE", "x")
        DurakRooms.sweep(now + 1)
        assertNotNull(DurakRooms.get("ZZZZ"))
        assertTrue("GONE" !in DurakEvents.codes())
        room.leave("a", now + 2)
        DurakRooms.sweep(now + 2 + DurakRooms.EMPTY_TTL_MILLIS + 1)
        assertNull(DurakRooms.get("ZZZZ"))
        assertTrue("ZZZZ" !in DurakEvents.codes())
        assertTrue(sub.channel.isClosedForSend)
        assertTrue(orphan.channel.isClosedForSend)
    }

    @Test
    fun `a phone gone a minute leaves its seat`() {
        val room = DurakRoom("TEST", 0, Random(1))
        room.join("a", "A", 0)
        room.join("b", "B", 0)
        room.setConnected("a", true, 0)
        room.tick(DurakRoom.GONE_MILLIS)
        assertEquals(listOf("a"), room.playerIds())
    }
}
