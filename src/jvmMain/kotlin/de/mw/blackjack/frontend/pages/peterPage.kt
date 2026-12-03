package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

/**
 * Schwarzer Peter: live rooms of 2 to 12 phones; `peter.js` builds the page and talks to
 * /api/peter. Static, so it loads offline and says a room needs a connection. Same markup
 * as `tools/peter-dev.html`.
 */
fun peterPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#1B2433")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Schwarzer Peter")
            link(rel = "icon", href = asset("/static/img/games/peter-192.png"), type = "image/png")
            installable(Apps.peter)
            link(rel = "stylesheet", href = asset("/static/peter/peter.css"))
            script(src = asset("/static/peter/qr.js")) { defer = true }
            script(src = asset("/static/peter/peter.js")) { defer = true }
        }
        body {
            div { id = "app" }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
