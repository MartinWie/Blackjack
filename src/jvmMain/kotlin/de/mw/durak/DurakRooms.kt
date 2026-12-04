package de.mw.durak

import de.mw.blackjack.realtime.RoomStreams
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import org.slf4j.LoggerFactory
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import kotlin.random.asKotlinRandom

/** Durak rooms' streams; separate from the other kinds, whose codes may collide. */
object DurakEvents : RoomStreams()

/**
 * Every live Durak room and the one loop that drives them: connection flags, the clocks,
 * broadcasts, and handing rooms back. A room goes when it has stood empty past
 * [EMPTY_TTL_MILLIS] or untouched past [IDLE_MILLIS], like Schwarzer Peter's.
 */
object DurakRooms {

    private val logger = LoggerFactory.getLogger(javaClass)
    private val json = Json { encodeDefaults = true }
    private val rooms = ConcurrentHashMap<String, DurakRoom>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    /** Codes are short, so at least not guessable from earlier ones; it shuffles the decks too. */
    private val codes = SecureRandom()
    private val shuffles = codes.asKotlinRandom()

    private const val MAX_ROOMS = 300
    private const val TICK_MILLIS = 100L
    const val EMPTY_TTL_MILLIS = 2 * 60_000L
    const val IDLE_MILLIS = 30 * 60_000L

    fun create(now: Long): DurakRoom? {
        if (rooms.size >= MAX_ROOMS) {
            logger.warn("Durak room ceiling reached ({}), refusing to create another", MAX_ROOMS)
            return null
        }
        repeat(20) {
            val code = (1..4).map { '0' + codes.nextInt(10) }.joinToString("")
            val room = DurakRoom(code, now, shuffles)
            if (rooms.putIfAbsent(code, room) == null) return room
        }
        return null
    }

    fun get(code: String): DurakRoom? = rooms[code]

    fun count(): Int = rooms.size

    fun state(room: DurakRoom, playerId: String): String =
        json.encodeToString(DurakState.serializer(), room.snapshot(playerId, System.currentTimeMillis()))

    internal fun reclaimable(room: DurakRoom, now: Long): Boolean {
        val empty = room.isEmpty && (room.emptySince ?: now) < now - EMPTY_TTL_MILLIS
        val abandoned = room.lastActivity < now - IDLE_MILLIS
        return empty || abandoned
    }

    fun start() {
        scope.launch {
            while (isActive) {
                delay(TICK_MILLIS)
                try {
                    sweep(System.currentTimeMillis())
                } catch (e: Exception) {
                    logger.error("Durak sweep failed", e)
                }
            }
        }
    }

    internal fun add(room: DurakRoom) {
        rooms[room.code] = room
    }

    internal suspend fun sweep(now: Long) {
        if (rooms.isEmpty()) {
            DurakEvents.closeOrphans { false }
            return
        }
        rooms.values.forEach { room ->
            room.playerIds().forEach { room.setConnected(it, DurakEvents.isOnline(room.code, it), now) }
            room.tick(now)
            if (room.broadcastVersion != room.version) {
                room.broadcastVersion = room.version
                DurakEvents.publish(room.code) { playerId -> state(room, playerId) }
            }
        }
        rooms.values.filter { reclaimable(it, now) }.forEach { room ->
            rooms.remove(room.code, room)
            DurakEvents.closeRoom(room.code)
        }
        // A stream that resolved its room just before the drop subscribes after it.
        DurakEvents.closeOrphans { rooms.containsKey(it) }
    }
}
