package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

/**
 * Meiern: live rooms of 2 to 12 phones; `meiern.js` builds the page and talks to
 * /api/meiern. Static, so it loads offline and says a room needs a connection. Same markup
 * as `tools/meiern-dev.html`.
 */
fun meiernPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#1E1712")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Meiern")
            link(rel = "icon", href = asset("/static/img/games/meiern-192.png"), type = "image/png")
            installable(Apps.meiern)
            link(rel = "stylesheet", href = asset("/static/meiern/meiern.css"))
            script(src = asset("/static/peter/qr.js")) { defer = true }
            script(src = asset("/static/meiern/meiern.js")) { defer = true }
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
