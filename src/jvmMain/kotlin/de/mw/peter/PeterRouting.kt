package de.mw.peter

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
private data class DeckRequest(val deck: String)

@Serializable
private data class StartRequest(val game: Int)

@Serializable
private data class DrawRequest(val turn: Int, val slot: Int)

@Serializable
private data class OrderRequest(val hand: List<Int>)

@Serializable
private data class RaiseRequest(val slot: Int = -1, val card: Int? = null)

/**
 * Schwarzer Peter's live rooms, under /api/peter. Identity is the signed player cookie
 * shared with the other rooms. A move answers with the mover's state; the sweep pushes
 * everyone else's. Hover and raise answer 204 and go out as tiny hover frames.
 */
fun Route.peterApi() {
    route("/api/peter") {
        post("/rooms") {
            call.player()
            val room = PeterRooms.create(System.currentTimeMillis())
                ?: return@post call.respond(HttpStatusCode.ServiceUnavailable, ApiError("no free rooms right now"))
            call.respond(CreatedRoom(room.code))
        }

        route("/rooms/{code}") {
            post("/join") {
                val (room, player) = call.peterRoom() ?: return@post
                // The body is optional: an empty join takes any free animal.
                val body = runCatching { call.receive<JoinRequest>() }.getOrNull()
                room.join(player.playerId, player.name, System.currentTimeMillis(), body?.avatar)
                    ?: return@post call.respond(HttpStatusCode.Conflict, ApiError("that room is full"))
                call.respondState(room, player)
            }

            post("/me") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<MeRequest>() ?: return@post
                val name = body.name?.let(Names::clean)
                if (name != null) call.sessions.set(player.copy(name = name))
                call.answer(room, player, room.me(player.playerId, name, body.avatar, System.currentTimeMillis()))
            }

            post("/deck") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<DeckRequest>() ?: return@post
                val deck = PeterRoom.Deck.entries.firstOrNull { it.name.equals(body.deck, ignoreCase = true) }
                    ?: return@post call.respond(HttpStatusCode.BadRequest, ApiError("auto, classic or short"))
                call.answer(room, player, room.setDeck(player.playerId, deck, System.currentTimeMillis()))
            }

            post("/leave") {
                val (room, player) = call.peterRoom() ?: return@post
                room.leave(player.playerId, System.currentTimeMillis())
                call.respond(HttpStatusCode.OK, ApiError("ok"))
            }

            post("/start") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<StartRequest>() ?: return@post
                call.answer(room, player, room.start(player.playerId, body.game, System.currentTimeMillis()))
            }

            post("/draw") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<DrawRequest>() ?: return@post
                call.answer(room, player, room.draw(player.playerId, body.turn, body.slot, System.currentTimeMillis()))
            }

            post("/order") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<OrderRequest>() ?: return@post
                call.answer(room, player, room.order(player.playerId, body.hand, System.currentTimeMillis()))
            }

            post("/shuffle") {
                val (room, player) = call.peterRoom() ?: return@post
                call.answer(room, player, room.shuffle(player.playerId, System.currentTimeMillis()))
            }

            post("/raise") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<RaiseRequest>() ?: return@post
                val now = System.currentTimeMillis()
                room.raise(player.playerId, body.slot, now, body.card)
                    ?.let { return@post call.respond(HttpStatusCode.Conflict, ApiError(it)) }
                PeterRooms.flushHover(room, now)
                call.respond(HttpStatusCode.NoContent)
            }

            post("/hover") {
                val (room, player) = call.peterRoom() ?: return@post
                val body = call.body<DrawRequest>() ?: return@post
                val now = System.currentTimeMillis()
                room.hover(player.playerId, body.turn, body.slot, now)
                    ?.let { return@post call.respond(HttpStatusCode.Conflict, ApiError(it)) }
                PeterRooms.flushHover(room, now)
                call.respond(HttpStatusCode.NoContent)
            }

            get("/state") {
                val (room, player) = call.peterRoom() ?: return@get
                call.respondState(room, player)
            }

            get("/events") {
                val (room, player) = call.peterRoom() ?: return@get
                // Seated players only: a stream without a seat could rotate the players' streams out.
                if (!room.seated(player.playerId)) return@get call.respond(HttpStatusCode.Forbidden, ApiError("join the room first"))
                val sub = PeterEvents.subscribe(room.code, player.playerId)
                room.setConnected(player.playerId, true, System.currentTimeMillis())
                try {
                    call.streamRoom(sub, PeterRooms.state(room, player.playerId))
                } finally {
                    PeterEvents.unsubscribe(sub)
                    room.setConnected(player.playerId, PeterEvents.isOnline(room.code, player.playerId), System.currentTimeMillis())
                }
            }
        }
    }
}

private suspend fun ApplicationCall.respondState(room: PeterRoom, player: PlayerSession) =
    respondText(PeterRooms.state(room, player.playerId), ContentType.Application.Json)

/** The mover's state, or the reason the move was refused. */
private suspend fun ApplicationCall.answer(room: PeterRoom, player: PlayerSession, error: String?) =
    if (error != null) respond(HttpStatusCode.Conflict, ApiError(error)) else respondState(room, player)

/** The request body, or null with a 400 already answered. */
private suspend inline fun <reified T : Any> ApplicationCall.body(): T? = try {
    receive<T>()
} catch (e: BadRequestException) {
    respond(HttpStatusCode.BadRequest, ApiError("that request is not valid"))
    null
}

/** The room in the path and the caller, or a 404 already answered. */
private suspend fun ApplicationCall.peterRoom(): Pair<PeterRoom, PlayerSession>? {
    val room = PeterRooms.get(parameters["code"].orEmpty())
    if (room == null) {
        respond(HttpStatusCode.NotFound, ApiError("that room is gone"))
        return null
    }
    return room to player()
}
