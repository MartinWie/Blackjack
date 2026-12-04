package de.mw.meiern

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

/** Meiern rooms' streams; separate from the other kinds, whose codes may collide. */
object MeiernEvents : RoomStreams()

/**
 * Every live Meiern room and the one loop that drives them: connection flags, the
 * clocks, broadcasts, cup lifts, and handing rooms back. A room goes when it has stood empty
 * past [EMPTY_TTL_MILLIS] or untouched past [IDLE_MILLIS], like Draft Battle's.
 */
object MeiernRooms {

    private val logger = LoggerFactory.getLogger(javaClass)
    private val json = Json { encodeDefaults = true }
    private val rooms = ConcurrentHashMap<String, MeiernRoom>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    /** Codes are short, so at least not guessable from earlier ones. */
    private val codes = SecureRandom()

    private const val MAX_ROOMS = 300
    /** Shorter than Draft's: a lift's trailing value goes out on the next tick. */
    private const val TICK_MILLIS = 100L
    const val EMPTY_TTL_MILLIS = 2 * 60_000L
    const val IDLE_MILLIS = 30 * 60_000L
    /** Digits: a code anyone can say, show or type, whatever their language. */
    private const val ALPHABET = "0123456789"

    fun create(now: Long): MeiernRoom? {
        if (rooms.size >= MAX_ROOMS) {
            logger.warn("Meiern room ceiling reached ({}), refusing to create another", MAX_ROOMS)
            return null
        }
        repeat(20) {
            val code = (1..4).map { ALPHABET[codes.nextInt(ALPHABET.length)] }.joinToString("")
            val room = MeiernRoom(code, now)
            if (rooms.putIfAbsent(code, room) == null) return room
        }
        return null
    }

    fun get(code: String): MeiernRoom? = rooms[code]

    fun count(): Int = rooms.size

    fun state(room: MeiernRoom, playerId: String): String =
        json.encodeToString(MeiernState.serializer(), room.snapshot(playerId, System.currentTimeMillis()))

    /** Sends the room's lift frame now if one is due; otherwise the sweep sends it. */
    suspend fun flushLift(room: MeiernRoom, now: Long) {
        val frame = room.takeLift(now) ?: return
        MeiernEvents.publish(room.code) { frame }
    }

    internal fun reclaimable(room: MeiernRoom, now: Long): Boolean {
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
                    logger.error("Meiern sweep failed", e)
                }
            }
        }
    }

    internal fun add(room: MeiernRoom) {
        rooms[room.code] = room
    }

    internal suspend fun sweep(now: Long) {
        if (rooms.isEmpty()) {
            MeiernEvents.closeOrphans { false }
            return
        }
        rooms.values.forEach { room ->
            // One broken room must not stop the others or the hand-back below.
            try {
                room.playerIds().forEach { room.setConnected(it, MeiernEvents.isOnline(room.code, it), now) }
                room.tick(now)
                if (room.broadcastVersion != room.version) {
                    room.broadcastVersion = room.version
                    MeiernEvents.publish(room.code) { playerId -> state(room, playerId) }
                }
                flushLift(room, now)
            } catch (e: Exception) {
                logger.error("Meiern room {} failed its tick", room.code, e)
            }
        }
        rooms.values.filter { reclaimable(it, now) }.forEach { room ->
            rooms.remove(room.code, room)
            MeiernEvents.closeRoom(room.code)
        }
        // A stream that resolved its room just before the drop subscribes after it.
        MeiernEvents.closeOrphans { rooms.containsKey(it) }
    }
}
