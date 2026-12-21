package de.mw.blackjack.frontend.pages

import de.mw.blackjack.BuildInfo.asset
import de.mw.blackjack.frontend.utils.Apps
import de.mw.blackjack.frontend.utils.installable
import kotlinx.html.*
import kotlinx.html.stream.appendHTML

private const val NEAT_LEVELS =
    """<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8"/></svg>"""
private const val NEAT_RESTART =
    """<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg>"""
private const val NEAT_RULES =
    """<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><circle cx="12" cy="18.5" r=".6"/></svg>"""
private const val NEAT_LOGO =
    """<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 16h26l-2 18a3 3 0 0 1-3 2.6H12A3 3 0 0 1 9 34z" fill="#DCAA6E" stroke="#4A3426" stroke-width="2" stroke-linejoin="round"/><path d="M7 16 4 10l13 1 3 5M33 16l3-6-13 1-3 5" fill="#E8BC82" stroke="#4A3426" stroke-width="2" stroke-linejoin="round"/><circle cx="20" cy="26" r="5" fill="#3F9468" stroke="#4A3426" stroke-width="1.6"/><path d="M17.8 26.2l1.6 1.6 3-3.4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>"""

private fun DIV.neatButton(id: String, label: String, icon: String) {
    button(classes = "hud-btn") {
        this.id = id
        attributes["aria-label"] = label
        attributes["data-label"] = label
        unsafe { +icon }
    }
}

/**
 * Neatly: a cozy tidy-up puzzle. Pure client, offline; `neat.js` draws it.
 * Same markup as `tools/neat-dev.html` (keep the two in step).
 */
fun neatPage(): String = buildString {
    append("<!DOCTYPE html>")
    appendHTML().html {
        attributes["lang"] = "en"
        head {
            meta(charset = "utf-8")
            meta(name = "viewport", content = "width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no")
            meta(name = "theme-color", content = "#F7F0E5")
            meta(name = "apple-mobile-web-app-capable", content = "yes")
            title("Neatly")
            link(rel = "icon", href = asset("/static/img/games/neat-192.png"), type = "image/png")
            installable(Apps.neat)
            link(rel = "stylesheet", href = asset("/static/neat/neat.css"))
            script(src = asset("/static/neat/neat-shapes.js")) { defer = true }
            script(src = asset("/static/neat/neat-engine.js")) { defer = true }
            script(src = asset("/static/gift.js")) { defer = true }
            script(src = asset("/static/neat/neat.js")) { defer = true }
        }
        body {
            div(classes = "app") {
                id = "app"
                div(classes = "hud") {
                    neatButton("levels-btn", "Levels", NEAT_LEVELS)
                    div(classes = "title") {
                        unsafe { +NEAT_LOGO }
                        strong { id = "level"; +"Level 1" }
                        span(classes = "room-chip") { id = "room"; +"Bedroom" }
                    }
                    neatButton("restart-btn", "Restart", NEAT_RESTART)
                    neatButton("help-btn", "Rules", NEAT_RULES)
                }
                // Every box of the level; closed ones land here.
                div(classes = "shelf") { id = "shelf" }
                div(classes = "stage") {
                    id = "stage"
                    div(classes = "floor") {
                        id = "floor"
                        // The wide room, panned sideways as one layer.
                        div(classes = "pan") {
                            id = "pan"
                            div(classes = "items") { id = "items" }
                        }
                        div(classes = "side l") { id = "side-l" }
                        div(classes = "side r") { id = "side-r" }
                        div(classes = "where") { id = "where"; attributes["aria-hidden"] = "true"; i {} }
                        div(classes = "end") { id = "end"; hidden = true }
                        div(classes = "toast") { id = "toast"; attributes["aria-live"] = "polite" }
                    }
                }
                div(classes = "dock") {
                    div(classes = "boxes") { id = "boxes" }
                    div(classes = "tray") { id = "tray"; attributes["aria-label"] = "Tray" }
                    div(classes = "powers") { id = "powers" }
                }
            }
            div(classes = "fly") { id = "fly" }
            div(classes = "sheet") {
                id = "sheet"
                hidden = true
                div(classes = "sheet-card") {
                    button(classes = "sheet-close") { id = "sheet-close"; attributes["aria-label"] = "Close" }
                    div { id = "sheet-body" }
                }
            }
            script(src = asset("/static/sw-register.js")) { defer = true }
        }
    }
}
