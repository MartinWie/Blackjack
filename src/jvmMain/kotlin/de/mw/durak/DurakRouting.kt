package de.mw.durak

import de.mw.blackjack.models.Names
import de.mw.blackjack.plugins.ApiError
import de.mw.blackjack.plugins.CreatedRoom
import de.mw.blackjack.plugins.PlayerSession
import de.mw.blackjack.plugins.player
import de.mw.blackjack.plugins.streamRoom
import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.plugins.*
import io.ktor.server.request.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import io.ktor.server.sessions.*
import kotlinx.serialization.Serializable

@Serializable
private data class JoinRequest(val avatar: Int? = null)

@Serializable
private data class MeRequest(val name: String? = null, val avatar: Int? = null)

@Serializable
private data class ModeRequest(val mode: String)

@Serializable
private data class StartRequest(val game: Int)

@Serializable
private data class PlayRequest(val card: Int, val on: Int = -1)

@Serializable
private data class PassRequest(val step: Int)

/**
 * Durak's live rooms, under /api/durak. Identity is the signed player cookie shared with the
 * other rooms. A move answers with the mover's state; the sweep pushes everyone else's.
 */
fun Route.durakApi() {
    route("/api/durak") {
        post("/rooms") {
            call.player()
            val room = DurakRooms.create(System.currentTimeMillis())
                ?: return@post call.respond(HttpStatusCode.ServiceUnavailable, ApiError("no free rooms right now"))
            call.respond(CreatedRoom(room.code))
        }

        route("/rooms/{code}") {
            post("/join") {
                val (room, player) = call.durakRoom() ?: return@post
                // The body is optional: an empty join takes any free animal.
                val body = runCatching { call.receive<JoinRequest>() }.getOrNull()
                room.join(player.playerId, player.name, System.currentTimeMillis(), body?.avatar)
                    ?: return@post call.respond(HttpStatusCode.Conflict, ApiError("that room is full"))
                call.respondState(room, player)
            }

            post("/me") {
                val (room, player) = call.durakRoom() ?: return@post
                val body = call.body<MeRequest>() ?: return@post
                val name = body.name?.let(Names::clean)
                if (name != null) call.sessions.set(player.copy(name = name))
                call.answer(room, player, room.me(player.playerId, name, body.avatar, System.currentTimeMillis()))
            }

            post("/mode") {
                val (room, player) = call.durakRoom() ?: return@post
                val body = call.body<ModeRequest>() ?: return@post
                val mode = DurakRoom.Mode.entries.firstOrNull { it.name.equals(body.mode, ignoreCase = true) }
                    ?: return@post call.respond(HttpStatusCode.BadRequest, ApiError("podkidnoy or perevodnoy"))
                call.answer(room, player, room.setMode(player.playerId, mode, System.currentTimeMillis()))
            }

            post("/leave") {
                val (room, player) = call.durakRoom() ?: return@post
                room.leave(player.playerId, System.currentTimeMillis())
                call.respond(HttpStatusCode.OK, ApiError("ok"))
            }

            post("/start") {
                val (room, player) = call.durakRoom() ?: return@post
                val body = call.body<StartRequest>() ?: return@post
                call.answer(room, player, room.start(player.playerId, body.game, System.currentTimeMillis()))
            }

            post("/play") {
                val (room, player) = call.durakRoom() ?: return@post
                val body = call.body<PlayRequest>() ?: return@post
                call.answer(room, player, room.play(player.playerId, body.card, body.on, System.currentTimeMillis()))
            }

            post("/take") {
                val (room, player) = call.durakRoom() ?: return@post
                call.answer(room, player, room.take(player.playerId, System.currentTimeMillis()))
            }

            post("/pass") {
                val (room, player) = call.durakRoom() ?: return@post
                val body = call.body<PassRequest>() ?: return@post
                call.answer(room, player, room.pass(player.playerId, body.step, System.currentTimeMillis()))
            }

            get("/state") {
                val (room, player) = call.durakRoom() ?: return@get
                call.respondState(room, player)
            }

            get("/events") {
                val (room, player) = call.durakRoom() ?: return@get
                // Seated players only: a stream without a seat could rotate the players' streams out.
                if (!room.seated(player.playerId)) return@get call.respond(HttpStatusCode.Forbidden, ApiError("join the room first"))
                val sub = DurakEvents.subscribe(room.code, player.playerId)
                room.setConnected(player.playerId, true, System.currentTimeMillis())
                try {
                    call.streamRoom(sub, DurakRooms.state(room, player.playerId))
                } finally {
                    DurakEvents.unsubscribe(sub)
                    room.setConnected(player.playerId, DurakEvents.isOnline(room.code, player.playerId), System.currentTimeMillis())
                }
            }
        }
    }
}

private suspend fun ApplicationCall.respondState(room: DurakRoom, player: PlayerSession) =
    respondText(DurakRooms.state(room, player.playerId), ContentType.Application.Json)

/** The mover's state, or the reason the move was refused. */
private suspend fun ApplicationCall.answer(room: DurakRoom, player: PlayerSession, error: String?) =
    if (error != null) respond(HttpStatusCode.Conflict, ApiError(error)) else respondState(room, player)

/** The request body, or null with a 400 already answered. */
private suspend inline fun <reified T : Any> ApplicationCall.body(): T? = try {
    receive<T>()
} catch (e: BadRequestException) {
    respond(HttpStatusCode.BadRequest, ApiError("that request is not valid"))
    null
}

/** The room in the path and the caller, or a 404 already answered. */
private suspend fun ApplicationCall.durakRoom(): Pair<DurakRoom, PlayerSession>? {
    val room = DurakRooms.get(parameters["code"].orEmpty())
    if (room == null) {
        respond(HttpStatusCode.NotFound, ApiError("that room is gone"))
        return null
    }
    return room to player()
}
