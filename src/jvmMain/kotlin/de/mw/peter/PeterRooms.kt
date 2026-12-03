package de.mw.peter

import de.mw.blackjack.realtime.RoomStreams
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import org.slf4j.LoggerFactory
import java.util.concurrent.ConcurrentHashMap
import java.security.SecureRandom

/** Schwarzer Peter rooms' streams; separate from the other kinds, whose codes may collide. */
object PeterEvents : RoomStreams()

/**
 * Every live Schwarzer Peter room and the one loop that drives them: connection flags, the
 * clocks, broadcasts, hovers, and handing rooms back. A room goes when it has stood empty
 * past [EMPTY_TTL_MILLIS] or untouched past [IDLE_MILLIS], like Draft Battle's.
 */
object PeterRooms {

    private val logger = LoggerFactory.getLogger(javaClass)
    private val json = Json { encodeDefaults = true }
    private val rooms = ConcurrentHashMap<String, PeterRoom>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    /** Codes are short, so at least not guessable from earlier ones. */
    private val codes = SecureRandom()

    private const val MAX_ROOMS = 300
    /** Shorter than Draft's: a hover's trailing value goes out on the next tick. */
    private const val TICK_MILLIS = 100L
    const val EMPTY_TTL_MILLIS = 2 * 60_000L
    const val IDLE_MILLIS = 30 * 60_000L
    /** Digits: a code anyone can say, show or type, whatever their language. */
    private const val ALPHABET = "0123456789"

    fun create(now: Long): PeterRoom? {
        if (rooms.size >= MAX_ROOMS) {
            logger.warn("Peter room ceiling reached ({}), refusing to create another", MAX_ROOMS)
            return null
        }
        repeat(20) {
            val code = (1..4).map { ALPHABET[codes.nextInt(ALPHABET.length)] }.joinToString("")
            val room = PeterRoom(code, now)
            if (rooms.putIfAbsent(code, room) == null) return room
        }
        return null
    }

    fun get(code: String): PeterRoom? = rooms[code]

    fun count(): Int = rooms.size

    fun state(room: PeterRoom, playerId: String): String =
        json.encodeToString(PeterState.serializer(), room.snapshot(playerId, System.currentTimeMillis()))

    /** Sends the room's hover frame now if one is due; otherwise the sweep sends it. */
    suspend fun flushHover(room: PeterRoom, now: Long) {
        val frame = room.takeHover(now) ?: return
        PeterEvents.publish(room.code) { frame }
    }

    internal fun reclaimable(room: PeterRoom, now: Long): Boolean {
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
                    logger.error("Peter sweep failed", e)
                }
            }
        }
    }

    internal fun add(room: PeterRoom) {
        rooms[room.code] = room
    }

    internal suspend fun sweep(now: Long) {
        if (rooms.isEmpty()) {
            PeterEvents.closeOrphans { false }
            return
        }
        rooms.values.forEach { room ->
            room.playerIds().forEach { room.setConnected(it, PeterEvents.isOnline(room.code, it), now) }
            room.tick(now)
            if (room.broadcastVersion != room.version) {
                room.broadcastVersion = room.version
                PeterEvents.publish(room.code) { playerId -> state(room, playerId) }
            }
            flushHover(room, now)
        }
        rooms.values.filter { reclaimable(it, now) }.forEach { room ->
            rooms.remove(room.code, room)
            PeterEvents.closeRoom(room.code)
        }
        // A stream that resolved its room just before the drop subscribes after it.
        PeterEvents.closeOrphans { rooms.containsKey(it) }
    }
}
