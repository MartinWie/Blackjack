package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

/**
 * The modules a page load pulls in by import, mapped to this build's copies so the service
 * worker serves them as immutable, like every `?v=` asset. `three` is the bare name the
 * game's modules import.
 */
private fun importMap(): String {
    val modules = listOf(
        "/static/vendor/three/three.core.js",
        "/static/hooks/hooks-render.js",
        "/static/hooks/hooks-models.js",
    )
    val entries = listOf("\"three\": \"${asset("/static/vendor/three/three.module.min.js")}\"") +
        modules.map { "\"$it\": \"${asset(it)}\"" }
    return """{"imports": {${entries.joinToString(", ")}}}"""
}

/**
 * Hookmaw: a swamp creature hooks monsters, eats them and grows. Pure client, offline; the
 * page is thin and `hooks.js` builds the DOM. Same head as `tools/hooks-dev.html`.
 */
fun hooksPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#1F2A24")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Hookmaw")
            link(rel = "icon", href = asset("/static/img/games/hooks-192.png"), type = "image/png")
            installable(Apps.hooks)
            link(rel = "stylesheet", href = asset("/static/hooks/hooks.css"))
            script(type = "importmap") { unsafe { +importMap() } }
            script(src = asset("/static/hooks/hooks-engine.js")) { defer = true }
            script(type = "module", src = asset("/static/hooks/hooks.js")) {}
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
