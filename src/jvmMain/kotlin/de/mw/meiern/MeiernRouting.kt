package de.mw.meiern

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
private data class SettingsRequest(
    val lives: Int? = null,
    val maexDouble: Boolean? = null,
    val blind: Boolean? = null,
    val maexFinal: Boolean? = null,
)

@Serializable
private data class StartRequest(val game: Int)

@Serializable
private data class TurnRequest(val turn: Int)

@Serializable
private data class AnnounceRequest(val turn: Int, val value: Int)

@Serializable
private data class LiftRequest(val turn: Int, val amount: Int)

/**
 * Meiern's live rooms, under /api/meiern. Identity is the signed player cookie shared with
 * the other rooms. A move answers with the mover's state; the sweep pushes everyone else's.
 * A cup lift answers 204 and goes out as a tiny lift frame.
 */
fun Route.meiernApi() {
    route("/api/meiern") {
        post("/rooms") {
            call.player()
            val room = MeiernRooms.create(System.currentTimeMillis())
                ?: return@post call.respond(HttpStatusCode.ServiceUnavailable, ApiError("no free rooms right now"))
            call.respond(CreatedRoom(room.code))
        }

        route("/rooms/{code}") {
            post("/join") {
                val (room, player) = call.meiernRoom() ?: return@post
                // The body is optional: an empty join takes any free animal.
                val body = runCatching { call.receive<JoinRequest>() }.getOrNull()
                room.join(player.playerId, player.name, System.currentTimeMillis(), body?.avatar)
                    ?: return@post call.respond(HttpStatusCode.Conflict, ApiError("that room is full"))
                call.respondState(room, player)
            }

            post("/me") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<MeRequest>() ?: return@post
                val name = body.name?.let(Names::clean)
                val error = room.me(player.playerId, name, body.avatar, System.currentTimeMillis())
                // The cookie takes the name only when the seat did.
                if (error == null && name != null) call.sessions.set(player.copy(name = name))
                call.answer(room, player, error)
            }

            post("/settings") {
                val (room, player) = call.meiernRoom() ?: return@post
                val b = call.body<SettingsRequest>() ?: return@post
                call.answer(room, player, room.settings(player.playerId, b.lives, b.maexDouble, b.blind, b.maexFinal, System.currentTimeMillis()))
            }

            post("/leave") {
                val (room, player) = call.meiernRoom() ?: return@post
                room.leave(player.playerId, System.currentTimeMillis())
                call.respond(HttpStatusCode.OK, ApiError("ok"))
            }

            post("/start") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<StartRequest>() ?: return@post
                call.answer(room, player, room.start(player.playerId, body.game, System.currentTimeMillis()))
            }

            post("/roll") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<TurnRequest>() ?: return@post
                call.answer(room, player, room.roll(player.playerId, body.turn, System.currentTimeMillis()))
            }

            post("/peek") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<TurnRequest>() ?: return@post
                call.answer(room, player, room.peek(player.playerId, body.turn, System.currentTimeMillis()))
            }

            post("/announce") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<AnnounceRequest>() ?: return@post
                call.answer(room, player, room.announce(player.playerId, body.turn, body.value, System.currentTimeMillis()))
            }

            post("/believe") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<TurnRequest>() ?: return@post
                call.answer(room, player, room.believe(player.playerId, body.turn, System.currentTimeMillis()))
            }

            post("/doubt") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<TurnRequest>() ?: return@post
                call.answer(room, player, room.doubt(player.playerId, body.turn, System.currentTimeMillis()))
            }

            post("/lift") {
                val (room, player) = call.meiernRoom() ?: return@post
                val body = call.body<LiftRequest>() ?: return@post
                val now = System.currentTimeMillis()
                room.lift(player.playerId, body.turn, body.amount, now)
                    ?.let { return@post call.respond(HttpStatusCode.Conflict, ApiError(it)) }
                MeiernRooms.flushLift(room, now)
                call.respond(HttpStatusCode.NoContent)
            }

            get("/state") {
                val (room, player) = call.meiernRoom() ?: return@get
                call.respondState(room, player)
            }

            get("/events") {
                val (room, player) = call.meiernRoom() ?: return@get
                // Seated players only: a stream without a seat could rotate the players' streams out.
                if (!room.seated(player.playerId)) return@get call.respond(HttpStatusCode.Forbidden, ApiError("join the room first"))
                val sub = MeiernEvents.subscribe(room.code, player.playerId)
                room.setConnected(player.playerId, true, System.currentTimeMillis())
                try {
                    call.streamRoom(sub, MeiernRooms.state(room, player.playerId))
                } finally {
                    MeiernEvents.unsubscribe(sub)
                    room.setConnected(player.playerId, MeiernEvents.isOnline(room.code, player.playerId), System.currentTimeMillis())
                }
            }
        }
    }
}

private suspend fun ApplicationCall.respondState(room: MeiernRoom, player: PlayerSession) =
    respondText(MeiernRooms.state(room, player.playerId), ContentType.Application.Json)

/** The mover's state, or the reason the move was refused. */
private suspend fun ApplicationCall.answer(room: MeiernRoom, player: PlayerSession, error: String?) =
    if (error != null) respond(HttpStatusCode.Conflict, ApiError(error)) else respondState(room, player)

/** The request body, or null with a 400 already answered. */
private suspend inline fun <reified T : Any> ApplicationCall.body(): T? = try {
    receive<T>()
} catch (e: BadRequestException) {
    respond(HttpStatusCode.BadRequest, ApiError("that request is not valid"))
    null
}

/** The room in the path and the caller, or a 404 already answered. */
private suspend fun ApplicationCall.meiernRoom(): Pair<MeiernRoom, PlayerSession>? {
    val room = MeiernRooms.get(parameters["code"].orEmpty())
    if (room == null) {
        respond(HttpStatusCode.NotFound, ApiError("that room is gone"))
        return null
    }
    return room to player()
}
