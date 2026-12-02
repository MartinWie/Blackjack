package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

/**
 * Heist Hop: a party platformer of mouse thieves against bots, plus vaults shared as links.
 * Pure client, offline; `heist.js` builds the page. Same markup as `tools/heist-dev.html`.
 */
fun heistPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#141B2B")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Heist Hop")
            link(rel = "icon", href = asset("/static/img/games/heist-192.png"), type = "image/png")
            installable(Apps.heist)
            link(rel = "stylesheet", href = asset("/static/heist/heist.css"))
            script(src = asset("/static/heist/heist-engine.js")) { defer = true }
            script(src = asset("/static/heist/heist.js")) { defer = true }
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
