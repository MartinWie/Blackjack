# syntax=docker/dockerfile:1

# Stage 1 — the stylesheet. Tailwind scans the Kotlin sources for class names, so the
# .kt files have to be here too; output.css is generated, never committed.
FROM node:20-alpine AS css
WORKDIR /app
COPY package.json tailwind.config.js ./
RUN npm install --silent --no-audit --no-fund
COPY src ./src
RUN npx tailwindcss --minify -i ./src/jvmMain/resources/static/input.css \
                    -o ./src/jvmMain/resources/static/output.css

# Stage 1b — the game checks. Draft Battle's battles, troop ring and card balance (no card
# the obvious pick of its rarity), Cell Survivor's difficulty curve and the campaigns of
# Hookmaw and Quillby, Heist Hop's bot matches and Neatly's solvable, calibrated rooms must pass, or the image does not build and nothing ships. The jar stage below copies the
# marker, so this stage always runs.
FROM node:20-alpine AS checks
WORKDIR /app
COPY tools ./tools
COPY src/jvmMain/resources/static/draft ./src/jvmMain/resources/static/draft
COPY src/jvmMain/resources/static/cells ./src/jvmMain/resources/static/cells
COPY src/jvmMain/resources/static/hooks ./src/jvmMain/resources/static/hooks
COPY src/jvmMain/resources/static/quill ./src/jvmMain/resources/static/quill
COPY src/jvmMain/resources/static/heist ./src/jvmMain/resources/static/heist
COPY src/jvmMain/resources/static/neat ./src/jvmMain/resources/static/neat
COPY src/jvmMain/kotlin/de/mw/draft/DraftRoom.kt ./src/jvmMain/kotlin/de/mw/draft/DraftRoom.kt
# Speed limits depend on the machine; here they are reported, not enforced.
ENV NO_TIMING=1
RUN node tools/draft-check.mjs && node tools/draft-cards.mjs && node tools/cells-check.mjs && node tools/hooks-check.mjs && node tools/quill-check.mjs && node tools/heist-check.mjs && node tools/neat-check.mjs && touch /app/checked

# Offline play: every file the service worker precaches exists. A stage of its own, so a
# static change elsewhere does not rerun the battle checks above.
FROM node:20-alpine AS offline
WORKDIR /app
COPY tools/offline-check.mjs ./tools/offline-check.mjs
COPY src/jvmMain/resources/static ./src/jvmMain/resources/static
COPY src/jvmMain/kotlin/de/mw/blackjack/frontend/utils/Apps.kt ./src/jvmMain/kotlin/de/mw/blackjack/frontend/utils/Apps.kt
RUN node tools/offline-check.mjs && touch /app/offline-checked

# Stage 2 — the jar, and the engine bundle that goes in it.
#
# glibc, not alpine: this stage compiles the shared rules to JavaScript too, and the
# Kotlin/JS plugin downloads a Node distribution that musl will not run. Temurin
# rather than Corretto because Amazon Linux ships without xargs, which gradlew needs.
FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY gradle ./gradle
COPY gradlew gradle.properties settings.gradle.kts build.gradle.kts ./
COPY src ./src
COPY --from=css /app/src/jvmMain/resources/static/output.css ./src/jvmMain/resources/static/output.css
COPY --from=checks /app/checked /tmp/checked
COPY --from=offline /app/offline-checked /tmp/offline-checked
# shadowJar rather than `build`: it pulls in the JS bundle through
# jvmProcessResources and skips the test tasks entirely.
RUN chmod +x ./gradlew && ./gradlew shadowJar --no-daemon

# Stage 3 — what actually ships: a JRE and one jar, no Gradle, no node_modules.
FROM amazoncorretto:21-alpine
WORKDIR /app
RUN apk add --no-cache curl

COPY --from=build /app/build/libs/de.mw.blackjack-all.jar ./blackjack.jar

# Fixed at image build time on purpose. `BuildInfo` otherwise derives it from the
# clock, so every restart would rename every asset URL and every client would
# re-download the app for no reason.
ARG BUILD_ID=docker
ENV BJ_BUILD_ID=$BUILD_ID
ENV APP_PORT=8090

# Memory, for a process meant to stay up for months on a small box:
#   MaxRAMPercentage  the JVM defaults to a quarter of the container; this app is the
#                     only thing in it.
#   SerialGC          one collector thread and the smallest footprint of the lot. The
#                     heap here is a few tens of MB — there is nothing for a parallel
#                     collector to earn back.
#   Netty unpooled    the pooled allocator reserves arenas per core and never gives
#                     them back. At this traffic the pool is all reservation.
#   Metaspace/direct  ceilings, so a leak in either shows up as an error rather than
#                     as the kernel killing the container.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -XX:MaxMetaspaceSize=128m -XX:MaxDirectMemorySize=128m -Dio.netty.allocator.type=unpooled"


# Rooms and their SSE subscribers live in this process's memory. Run ONE replica:
# a second one is a second set of tables that cannot see the first, and no amount of
# sticky sessions fixes a player joining a table code that exists on the other node.
EXPOSE 8090
HEALTHCHECK --interval=20s --timeout=5s --retries=3 CMD curl -f http://localhost:8090/health || exit 1

CMD ["java", "-jar", "/app/blackjack.jar"]
