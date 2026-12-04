package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

/**
 * Durak: live rooms of 2 to 6 phones; `durak.js` builds the page and talks to /api/durak.
 * Static, so it loads offline and says a room needs a connection. Same markup as
 * `tools/durak-dev.html`.
 */
fun durakPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#0E2A1F")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Durak")
            link(rel = "icon", href = asset("/static/img/games/durak-192.png"), type = "image/png")
            installable(Apps.durak)
            link(rel = "stylesheet", href = asset("/static/durak/durak.css"))
            script(src = asset("/static/peter/qr.js")) { defer = true }
            script(src = asset("/static/durak/durak.js")) { defer = true }
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
