/**
 * Offline shell. The launcher, solo blackjack and the client games (Hide & Meow, Sweet
 * Swap, Ant Picnic, solo Draft Battle, Cell Survivor, Hookmaw, Quillby, Heist Hop, Neatly) run with no network; shared
 * tables, Draft Battle, Schwarzer Peter, Meiern and Durak rooms and marbles need the server, but everything the browser needs to *be*
 * the app — stylesheet, scripts, anime.js, three.js — is cached here, so a cold
 * start on a bad connection is instant and a dropped one lands on /offline instead
 * of the browser's error page.
 */
const VERSION = 'bj-v8';
const SHELL = [
    '/',
    '/blackjack',
    '/games',
    '/meow',
    '/sweets',
    '/picnic',
    '/draft',
    '/cells',
    '/hooks',
    '/quill',
    '/heist',
    '/neat',
    '/peter',
    '/meiern',
    '/durak',
    '/offline',
    '/solo',
    '/static/hub.js',
    '/static/gift.js',
    '/static/meow/meow-engine.js',
    '/static/meow/meow-cats.js',
    '/static/meow/meow.js',
    '/static/meow/meow.css',
    '/static/meow/cat.svg',
    '/static/sweets/sweets-engine.js',
    '/static/sweets/sweets.js',
    '/static/sweets/sweets.css',
    '/static/picnic/picnic-pics.js',
    '/static/picnic/picnic-engine.js',
    '/static/picnic/picnic.js',
    '/static/picnic/picnic.css',
    '/static/draft/draft-engine.js',
    '/static/draft/draft-bot.js',
    '/static/draft/img/archer-blue-anim.webp',
    '/static/draft/img/archer-red-anim.webp',
    '/static/draft/img/dragon-blue-anim.webp',
    '/static/draft/img/dragon-red-anim.webp',
    '/static/draft/img/giant-blue-anim.webp',
    '/static/draft/img/giant-red-anim.webp',
    '/static/draft/img/goblin-blue-anim.webp',
    '/static/draft/img/goblin-red-anim.webp',
    '/static/draft/img/knight-blue-anim.webp',
    '/static/draft/img/knight-red-anim.webp',
    '/static/draft/img/mage-blue-anim.webp',
    '/static/draft/img/mage-red-anim.webp',
    '/static/draft/img/spear-blue-anim.webp',
    '/static/draft/img/spear-red-anim.webp',
    '/static/draft/img/catapult-blue-anim.webp',
    '/static/draft/img/catapult-red-anim.webp',
    '/static/draft/img/tower-blue-anim.webp',
    '/static/draft/img/tower-red-anim.webp',
    '/static/draft/img/archer-blue.webp',
    '/static/draft/img/archer-red.webp',
    '/static/draft/img/armor.webp',
    '/static/draft/img/arms.webp',
    '/static/draft/img/berserk.webp',
    '/static/draft/img/bomb.webp',
    '/static/draft/img/catapult-blue.webp',
    '/static/draft/img/catapult-red.webp',
    '/static/draft/img/dragon-blue.webp',
    '/static/draft/img/dragon-red.webp',
    '/static/draft/img/fireball.webp',
    '/static/draft/img/poison.webp',
    '/static/draft/img/quake.webp',
    '/static/draft/img/cry.webp',
    '/static/draft/img/vortex.webp',
    '/static/draft/img/giant-blue.webp',
    '/static/draft/img/giant-red.webp',
    '/static/draft/img/goblin-blue.webp',
    '/static/draft/img/goblin-red.webp',
    '/static/draft/img/ground.webp',
    '/static/draft/img/haste.webp',
    '/static/draft/img/knight-blue.webp',
    '/static/draft/img/knight-red.webp',
    '/static/draft/img/lightning.webp',
    '/static/draft/img/mage-blue.webp',
    '/static/draft/img/mage-red.webp',
    '/static/draft/img/medics.webp',
    '/static/draft/img/meteor.webp',
    '/static/draft/img/rage.webp',
    '/static/draft/img/rally.webp',
    '/static/draft/img/shields.webp',
    '/static/draft/img/spear-blue.webp',
    '/static/draft/img/spear-red.webp',
    '/static/draft/img/tower-blue.webp',
    '/static/draft/img/tower-red.webp',
    '/static/draft/img/vampire.webp',
    '/static/draft/img/wall.webp',
    '/static/draft/draft.js',
    '/static/draft/draft.css',
    '/static/cells/cells-engine.js',
    '/static/cells/cells.js',
    '/static/cells/cells.css',
    '/static/cells/img/body-boss.webp',
    '/static/cells/img/body-green.webp',
    '/static/cells/img/body-orange.webp',
    '/static/cells/img/body-purple.webp',
    '/static/cells/img/body-red.webp',
    '/static/cells/img/bubble.webp',
    '/static/cells/img/chain.webp',
    '/static/cells/img/chest.webp',
    '/static/cells/img/crit.webp',
    '/static/cells/img/dish.webp',
    '/static/cells/img/dna.webp',
    '/static/cells/img/evolve.webp',
    '/static/cells/img/haste.webp',
    '/static/cells/img/heart.webp',
    '/static/cells/img/hero-breathe.webp',
    '/static/cells/img/hero-blink.webp',
    '/static/cells/img/virus-boss-bite.webp',
    '/static/cells/img/virus-green-bite.webp',
    '/static/cells/img/virus-orange-bite.webp',
    '/static/cells/img/virus-purple-bite.webp',
    '/static/cells/img/virus-red-bite.webp',
    '/static/cells/img/heart-beat.webp',
    '/static/cells/img/heart-scared.webp',
    '/static/cells/img/hero-hurt.webp',
    '/static/cells/img/satellite-zap.webp',
    '/static/cells/img/tower-fire.webp',
    '/static/cells/img/virus-boss-half.webp',
    '/static/cells/img/virus-boss-hurt.webp',
    '/static/cells/img/virus-green-half.webp',
    '/static/cells/img/virus-green-hurt.webp',
    '/static/cells/img/virus-orange-half.webp',
    '/static/cells/img/virus-orange-hurt.webp',
    '/static/cells/img/virus-purple-half.webp',
    '/static/cells/img/virus-purple-hurt.webp',
    '/static/cells/img/virus-red-half.webp',
    '/static/cells/img/virus-red-hurt.webp',
    '/static/cells/img/hero.webp',
    '/static/cells/img/learn.webp',
    '/static/cells/img/maw.webp',
    '/static/cells/img/mend.webp',
    '/static/cells/img/might.webp',
    '/static/cells/img/needles.webp',
    '/static/cells/img/pill.webp',
    '/static/cells/img/reach.webp',
    '/static/cells/img/ricochet.webp',
    '/static/cells/img/satellite.webp',
    '/static/cells/img/scalpel.webp',
    '/static/cells/img/shock.webp',
    '/static/cells/img/swab.webp',
    '/static/cells/img/tower.webp',
    '/static/cells/img/twin.webp',
    '/static/cells/img/virus-boss.webp',
    '/static/cells/img/virus-green.webp',
    '/static/cells/img/virus-orange.webp',
    '/static/cells/img/virus-purple.webp',
    '/static/cells/img/virus-red.webp',
    '/static/hooks/hooks-engine.js',
    '/static/hooks/hooks-models.js',
    '/static/hooks/hooks-render.js',
    '/static/hooks/hooks.js',
    '/static/hooks/hooks.css',
    '/static/quill/quill-engine.js',
    '/static/quill/quill-models.js',
    '/static/quill/quill-render.js',
    '/static/quill/quill.js',
    '/static/quill/quill.css',
    '/static/heist/heist-engine.js',
    '/static/heist/heist-bot.js',
    '/static/heist/heist.js',
    '/static/heist/heist.css',
    '/static/heist/img/bg.webp',
    '/static/heist/img/bolt.webp',
    '/static/heist/img/bomb.webp',
    '/static/heist/img/box.webp',
    '/static/heist/img/chest-open.webp',
    '/static/heist/img/chest.webp',
    '/static/heist/img/coin.webp',
    '/static/heist/img/crumble.webp',
    '/static/heist/img/guard.webp',
    '/static/heist/img/plank.webp',
    '/static/heist/img/saw.webp',
    '/static/heist/img/spikes.webp',
    '/static/heist/img/spring.webp',
    '/static/heist/img/thief-blue.webp',
    '/static/heist/img/thief-gold.webp',
    '/static/heist/img/thief-green.webp',
    '/static/heist/img/thief-red.webp',
    '/static/heist/img/tile.webp',
    '/static/heist/img/turret.webp',
    '/static/neat/neat-shapes.js',
    '/static/neat/neat-engine.js',
    '/static/neat/neat.js',
    '/static/neat/neat.css',
    '/static/neat/img/items.webp',
    '/static/neat/img/room-bedroom.webp',
    '/static/neat/img/room-kitchen.webp',
    '/static/neat/img/room-study.webp',
    '/static/neat/img/room-bathroom.webp',
    '/static/neat/img/room-kids.webp',
    '/static/neat/img/room-garage.webp',
    '/static/neat/img/room-shed.webp',
    '/static/neat/img/room-attic.webp',
    '/static/peter/qr.js',
    '/static/peter/peter.js',
    '/static/peter/peter.css',
    '/static/peter/img/a0.webp',
    '/static/peter/img/a1.webp',
    '/static/peter/img/a2.webp',
    '/static/peter/img/a3.webp',
    '/static/peter/img/a4.webp',
    '/static/peter/img/a5.webp',
    '/static/peter/img/a6.webp',
    '/static/peter/img/a7.webp',
    '/static/peter/img/a8.webp',
    '/static/peter/img/a9.webp',
    '/static/peter/img/a10.webp',
    '/static/peter/img/a11.webp',
    '/static/peter/img/a12.webp',
    '/static/peter/img/a13.webp',
    '/static/peter/img/a14.webp',
    '/static/peter/img/a15.webp',
    '/static/peter/img/a16.webp',
    '/static/peter/img/a17.webp',
    '/static/peter/img/a18.webp',
    '/static/peter/img/a19.webp',
    '/static/peter/img/a20.webp',
    '/static/peter/img/a21.webp',
    '/static/peter/img/a22.webp',
    '/static/peter/img/a23.webp',
    '/static/peter/img/a24.webp',
    '/static/peter/img/a25.webp',
    '/static/peter/img/a26.webp',
    '/static/peter/img/a27.webp',
    '/static/peter/img/a28.webp',
    '/static/peter/img/a29.webp',
    '/static/peter/img/a30.webp',
    '/static/peter/img/a31.webp',
    '/static/peter/img/a32.webp',
    '/static/peter/img/a33.webp',
    '/static/peter/img/a34.webp',
    '/static/peter/img/back.webp',
    '/static/peter/img/peter.webp',
    '/static/peter/img/soot.webp',
    '/static/meiern/meiern.js',
    '/static/meiern/meiern.css',
    '/static/meiern/img/cup.webp',
    '/static/meiern/img/mat.webp',
    '/static/durak/durak.js',
    '/static/durak/durak.css',
    '/static/durak/img/back.webp',
    '/static/durak/img/cap.webp',
    '/static/durak/img/felt.webp',
    '/static/vendor/three/three.module.min.js',
    '/static/vendor/three/three.core.js',
    '/static/vendor/engine.js',
    '/static/output.css',
    '/static/vendor/anime.umd.min.js',
    '/static/bank.js',
    '/static/lobby.js',
    '/static/table.js',
    '/static/sw-register.js',
    '/static/img/favicon-32.png',
    '/static/img/icon-192.png',
    '/static/img/games/hub-32.png',
    '/static/img/games/hub-180.png',
    '/static/img/games/hub-192.png',
    '/static/img/games/hub-512.png',
    '/static/img/games/meow-192.png',
    '/static/img/games/sweets-192.png',
    '/static/img/games/picnic-192.png',
    '/static/img/games/draft-192.png',
    '/static/img/games/cells-192.png',
    '/static/img/games/hooks-192.png',
    '/static/img/games/quill-192.png',
    '/static/img/games/heist-192.png',
    '/static/img/games/neat-192.png',
    '/static/img/games/peter-192.png',
    '/static/img/games/meiern-192.png',
    '/static/img/games/durak-192.png',
    '/static/img/games/marbles-192.png',
    '/static/install.js',
    // Home-screen icons and manifests, so an installed game opens with no network at all.
    '/static/img/games/blackjack-180.png',
    '/static/img/games/meow-180.png',
    '/static/img/games/sweets-180.png',
    '/static/img/games/picnic-180.png',
    '/static/img/games/draft-180.png',
    '/static/img/games/cells-180.png',
    '/static/img/games/hooks-180.png',
    '/static/img/games/quill-180.png',
    '/static/img/games/heist-180.png',
    '/static/img/games/neat-180.png',
    '/static/img/games/peter-180.png',
    '/static/img/games/meiern-180.png',
    '/static/img/games/durak-180.png',
    '/manifest/games.webmanifest',
    '/manifest/blackjack.webmanifest',
    '/manifest/meow.webmanifest',
    '/manifest/sweets.webmanifest',
    '/manifest/picnic.webmanifest',
    '/manifest/draft.webmanifest',
    '/manifest/cells.webmanifest',
    '/manifest/hooks.webmanifest',
    '/manifest/quill.webmanifest',
    '/manifest/heist.webmanifest',
    '/manifest/neat.webmanifest',
    '/manifest/peter.webmanifest',
    '/manifest/meiern.webmanifest',
    '/manifest/durak.webmanifest',
];

self.addEventListener('install', (event) => {
    // Fetched one by one so a redirect (`/` on a marbles.* host) is skipped, not cached.
    event.waitUntil(
        caches.open(VERSION)
            // `reload`: straight from the server, never a copy the browser kept from another build.
            .then((cache) => Promise.all(SHELL.map((path) => fetch(path, {cache: 'reload'}).then((response) => {
                if (!response.ok) throw new Error(`precache ${path}: ${response.status}`);
                if (!response.redirected) return cache.put(path, response);
            }))))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

// The build this worker was installed for (VERSION is `games-<build id>` when served).
const BUILD = VERSION.startsWith('games-') ? VERSION.slice('games-'.length) : '';
// How long a request waits for the network before a cached copy answers instead: a weak
// signal must not hold a game up when everything it needs is already here.
const NET_WAIT = 3500;

/**
 * The network's answer, or `cached()` once it fails or keeps us waiting past NET_WAIT
 * (if that finds nothing the network keeps its chance). `last()` answers a failure with
 * nothing cached.
 */
function patient(fetching, cached, last = () => Promise.resolve(undefined)) {
    return new Promise((resolve, reject) => {
        let done = false;
        const answer = (r) => { if (!done) { done = true; resolve(r); } };
        const timer = setTimeout(() => cached().then((hit) => { if (hit) answer(hit); }), NET_WAIT);
        fetching.then((r) => { clearTimeout(timer); answer(r); }, () => {
            clearTimeout(timer);
            if (done) return;
            cached().then((hit) => hit || last()).then((r) => (r ? answer(r) : reject(new Error('offline'))));
        });
    });
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);

    if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

    if (request.mode === 'navigate') {
        // Network first so a deploy is picked up, then this page from the cache, and
        // only then the apology. `/solo` is in the shell, so a plane still deals.
        // A shell page is re-cached on every online visit, so offline never runs
        // yesterday's HTML against today's scripts. Redirects are never cached: a
        // navigation cannot be answered with one.
        const fetching = fetch(request).then((response) => {
            if (response.ok && !response.redirected && SHELL.includes(url.pathname)) {
                const copy = response.clone();
                caches.open(VERSION).then((cache) => cache.put(url.pathname, copy));
            }
            return response;
        });
        const cached = () => caches.match(request, {ignoreSearch: true});
        // A game page that runs in the browser does not wait out a weak signal; the lobby,
        // drawn by the server for this player, does.
        const wait = SHELL.includes(url.pathname) && url.pathname !== '/blackjack';
        event.respondWith(wait ? patient(fetching, cached, () => caches.match('/offline'))
            : fetching.catch(() => cached().then((hit) => hit || caches.match('/offline'))));
        return;
    }

    // Live games are never cached: /api carries live state, and an SSE stream put
    // through a cache would hang forever. Marbles is online only — its pages and QR
    // codes pass straight through; its assets under /static/marbles cache as usual.
    if (url.pathname.startsWith('/marbles')) return;

    // Cached under the path alone. Assets carry a `?v=<build id>` that changes on
    // every restart, so keying on the full URL would both serve yesterday's script
    // to today's page and grow the cache by a full copy per deploy.
    const key = new Request(url.origin + url.pathname);
    const v = url.searchParams.get('v');
    const fromNetwork = () => fetch(request).then((response) => {
        // Another build's file never replaces this build's copy.
        if (response.ok && (!v || v === BUILD)) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(key, copy));
        }
        return response;
    });
    // This build's own files were cached when the worker installed and never change:
    // they come straight from the cache, with no trip to the network.
    if (BUILD && v === BUILD) {
        event.respondWith(caches.match(key).then((hit) => hit || fromNetwork()));
        return;
    }
    // Files and manifests wait a few seconds at most; anything else only falls back offline.
    const steady = url.pathname.startsWith('/static/') || url.pathname.startsWith('/manifest/');
    event.respondWith(steady ? patient(fromNetwork(), () => caches.match(key)) : fromNetwork().catch(() => caches.match(key)));
});
