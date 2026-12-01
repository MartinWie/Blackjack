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
        "/static/quill/quill-render.js",
        "/static/quill/quill-models.js",
    )
    val entries = listOf("\"three\": \"${asset("/static/vendor/three/three.module.min.js")}\"") +
        modules.map { "\"$it\": \"${asset(it)}\"" }
    return """{"imports": {${entries.joinToString(", ")}}}"""
}

/**
 * Quillby: a hedgehog clears garden rooms of pests, dodging on the move and shooting quills
 * when he stands. Pure client, offline; the page is thin and `quill.js` builds the DOM.
 * Same head as `tools/quill-dev.html`.
 */
fun quillPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#2B3A22")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Quillby")
            link(rel = "icon", href = asset("/static/img/games/quill-192.png"), type = "image/png")
            installable(Apps.quill)
            link(rel = "stylesheet", href = asset("/static/quill/quill.css"))
            script(type = "importmap") { unsafe { +importMap() } }
            script(src = asset("/static/quill/quill-engine.js")) { defer = true }
            script(type = "module", src = asset("/static/quill/quill.js")) {}
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
