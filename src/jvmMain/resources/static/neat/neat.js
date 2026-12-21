/**
 * Neatly: the room, the boxes, the tray. Rules and levels are in `neat-engine.js`; this
 * file only draws them and plays the motion. The engine answers a tap at once and its flight
 * starts at once; a box closing, the next one sliding in and the tray emptying into it play on
 * a track per slot that never holds a tap back (and hurries when it falls behind). A free item can also be dragged to its box
 * or the tray; anywhere else it springs back. The room is wider than the screen: a sideways swipe
 * from the floor or a covered item pans it.
 *
 * Progress is one localStorage key: the track level, the endless count, stars per level,
 * the power-up pouch, sound, and the board in progress as its list of actions (the
 * engine is deterministic, so replaying them rebuilds the board; Undo is a replay too).
 */
(function () {
    'use strict';

    const E = window.NeatEngine;
    const STORE_KEY = 'neat.v1';
    const DROP_CHANCE = 1 / 7;
    const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const NAMES = {books: 'Books', dishes: 'Dishes', toys: 'Toys', clothes: 'Clothes', plants: 'Plants', tools: 'Tools',
        stationery: 'Stationery', bath: 'Bath', food: 'Food', shoes: 'Shoes'};
    const COLOURS = {books: '#C9564A', dishes: '#5B8DB8', toys: '#E2A23B', clothes: '#7FA36B', plants: '#3F9468', tools: '#7E8794',
        stationery: '#DB7D45', bath: '#4FB0C2', food: '#D9667A', shoes: '#8F6446'};
    // The sprite that stands for its category on a box.
    const BADGE = {books: 1, dishes: 3, toys: 0, clothes: 0, plants: 1, tools: 0, stationery: 0, bath: 0, food: 0, shoes: 0};
    const ms = (n) => (REDUCED ? 1 : n);
    // The position bar's length, as in the stylesheet.
    const WHERE_PX = 96;
    const DPR = window.devicePixelRatio || 1;

    const ICON = {
        play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
        restart: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></g></svg>',
        lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
        star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="currentColor" stroke-linejoin="round"/></svg>',
        sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    };
    const FINGER = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M19 7a4 4 0 0 1 8 0v13.5l8.6 1.7a5 5 0 0 1 4 5.6l-1.5 10A8 8 0 0 1 30.2 45h-8a8 8 0 0 1-6.6-3.4l-7.2-10.3a3.6 3.6 0 0 1 5.4-4.7L19 30.5z" fill="#fff" stroke="#4A3426" stroke-width="2.6" stroke-linejoin="round"/></svg>';
    const POWERS = {
        undo: {name: 'Undo', what: 'Last item back',
            icon: '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19" fill="#6FA9D6"/><path d="M16 21h13a7 7 0 0 1 0 14h-7" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M21 15l-6 6 6 6" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>'},
        slot: {name: 'Extra slot', what: '6th tray slot',
            icon: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="17" width="38" height="20" rx="7" fill="#E9C79A" stroke="#A9794B" stroke-width="2.5"/><rect x="10" y="21" width="12" height="12" rx="3.5" fill="#C9A275"/><rect x="26" y="21" width="12" height="12" rx="3.5" fill="#fff" stroke="#5DBB63" stroke-width="2.5" stroke-dasharray="3 2.4"/><circle cx="36" cy="13" r="8.5" fill="#5DBB63"/><path d="M36 8.5v9M31.5 13h9" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>'},
        hint: {name: 'Hint', what: 'Shows the best tap',
            icon: '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 6a13 13 0 0 0-7.5 23.6c1.4 1 2.2 2.4 2.2 4V35h10.6v-1.4c0-1.6.8-3 2.2-4A13 13 0 0 0 24 6z" fill="#F6C344" stroke="#C48A1C" stroke-width="2.5" stroke-linejoin="round"/><rect x="18.5" y="37" width="11" height="5" rx="2.5" fill="#A9B4C2"/><path d="M19 22.5c1.5-3 3-4 5-4" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none" opacity=".8"/></svg>'},
    };
    const POWER_KEYS = Object.keys(POWERS);

    const $ = (id) => document.getElementById(id);
    const els = {
        app: $('app'), level: $('level'), bar: $('bar'), hud: document.querySelector('.hud'), shelf: $('shelf'), stage: $('stage'), floor: $('floor'), pan: $('pan'), items: $('items'),
        sideL: $('side-l'), sideR: $('side-r'), where: $('where'),
        boxes: $('boxes'), tray: $('tray'), powers: $('powers'), fly: $('fly'), toast: $('toast'), end: $('end'),
        levelsBtn: $('levels-btn'), restartBtn: $('restart-btn'), helpBtn: $('help-btn'),
        sheet: $('sheet'), sheetBody: $('sheet-body'), sheetClose: $('sheet-close'),
        dock: document.querySelector('.dock'), result: document.createElement('div'),
    };
    // A finished board's card takes the dock's place; the floor keeps the room (and, won, the before photo).
    els.result.className = 'result';
    els.result.hidden = true;
    els.dock.appendChild(els.result);

    // --- persistence ------------------------------------------------------------------

    function load() {
        const fresh = {mode: 'track', level: 1, unlocked: 1, endless: 1, stars: {}, items: {undo: 1, slot: 1, hint: 1}, mute: false, coached: false, game: null};
        try {
            const saved = JSON.parse(localStorage.getItem(STORE_KEY));
            if (saved && saved.unlocked >= 1) {
                const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
                saved.items = {...fresh.items, ...obj(saved.items)};
                for (const k of Object.keys(fresh.items)) saved.items[k] = Math.max(0, Math.floor(Number(saved.items[k]) || 0));
                saved.stars = obj(saved.stars);
                saved.mode = saved.mode === 'endless' && saved.unlocked > E.TRACK ? 'endless' : 'track';
                saved.level = Math.min(Math.max(1, Number(saved.level) || 1), Math.min(saved.unlocked, E.TRACK));
                saved.endless = Math.max(1, Number(saved.endless) || 1);
                return {...fresh, ...saved};
            }
        } catch (_) { /* private mode or junk */ }
        return fresh;
    }
    const store = load();
    function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) { /* no storage */ } }

    // --- sound: tiny synthesized blips, no files ---------------------------------------

    const Sound = (() => {
        let ctx = null;
        function ac() {
            if (store.mute) return null;
            if (!ctx) {
                const A = window.AudioContext || window.webkitAudioContext;
                if (!A) return null;
                ctx = new A();
            }
            if (ctx.state === 'suspended') ctx.resume();
            return ctx;
        }
        function tone(f, f2, dur, {type = 'sine', vol = 0.12, at = 0} = {}) {
            const c = ac();
            if (!c) return;
            const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
            o.type = type;
            o.frequency.setValueAtTime(f, t);
            o.frequency.exponentialRampToValueAtTime(f2, t + dur);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            o.connect(g).connect(c.destination);
            o.start(t);
            o.stop(t + dur + 0.02);
        }
        return {
            unlock: () => ac(),
            pop: () => tone(540, 900, 0.09, {type: 'triangle', vol: 0.1}),
            land: () => tone(320, 170, 0.09, {vol: 0.14}),
            tray: () => tone(260, 200, 0.07, {type: 'triangle', vol: 0.08}),
            nudge: () => tone(180, 150, 0.08, {type: 'triangle', vol: 0.06}),
            chime: () => { tone(784, 784, 0.22, {vol: 0.09}); tone(988, 988, 0.24, {vol: 0.08, at: 0.07}); tone(1319, 1319, 0.34, {vol: 0.07, at: 0.14}); },
            slide: () => tone(420, 620, 0.12, {type: 'triangle', vol: 0.05}),
            lose: () => { tone(392, 330, 0.25, {vol: 0.08}); tone(330, 262, 0.4, {vol: 0.08, at: 0.2}); },
            win: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, f, 0.3, {vol: 0.08, at: k * 0.09})),
            star: (k) => tone(880 + k * 220, 880 + k * 220, 0.18, {type: 'triangle', vol: 0.07}),
        };
    })();

    // --- state ------------------------------------------------------------------------

    let L = null, st = null, actions = [], gen = 0, ended = false;
    // Screen side: the floor item per id, items top layer first, the tray as shown.
    let itemEls = [], byZ = [], trayView = [];
    // Every box element by queue index, from the tap that opens it: `seats` counts the items
    // promised to it, `inbound` the flights still on their way, `shown` resolves once it stands.
    let crates = new Map();
    // Box changes play in order on a track per slot; `trackAt[k]` is when slot k should be idle.
    let tracks = [], trackAt = [];
    let credited = false;

    const sleep = (t) => new Promise((r) => setTimeout(r, t));
    const sig = () => `${L.mode}:${L.n}:${E.stamp(L)}`;
    function persist() {
        store.game = {mode: L.mode, n: L.n, sig: sig(), actions};
        save();
    }

    // --- sprites -----------------------------------------------------------------------

    const catKey = (c) => E.CATS[c];
    function sprite(cat, sp, cls = 'sp') {
        const s = document.createElement('i');
        s.className = cls;
        s.style.backgroundPosition = `${(sp * 100) / (E.SPRITES - 1)}% ${(cat * 100) / (E.CATS.length - 1)}%`;
        return s;
    }
    const spriteHTML = (cat, sp, cls = 'sp') => `<i class="${cls}" style="background-position:${(sp * 100) / (E.SPRITES - 1)}% ${(cat * 100) / (E.CATS.length - 1)}%"></i>`;
    const badgeHTML = (cat) => spriteHTML(cat, BADGE[catKey(cat)]);

    /** Draws the dimmed copy of the sheet that covered items use; until it is there a filter dims them. */
    function bakeDim() {
        const img = new Image();
        img.onload = () => {
            const c = document.createElement('canvas'), g = c.getContext('2d');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            const wash = (mode, alpha, fill) => { g.globalCompositeOperation = mode; g.globalAlpha = alpha; g.fillStyle = fill; g.fillRect(0, 0, c.width, c.height); };
            g.drawImage(img, 0, 0);
            wash('saturation', 0.58, '#808080');
            wash('source-over', 0.2, '#000');
            // The washes cover the gaps too: keep only what the sheet itself has.
            g.globalCompositeOperation = 'destination-in';
            g.globalAlpha = 1;
            g.drawImage(img, 0, 0);
            c.toBlob((blob) => {
                c.width = c.height = 0;
                if (!blob) return;
                const url = URL.createObjectURL(blob), dim = new Image();
                dim.src = url;
                dim.decode().then(() => {
                    els.items.style.setProperty('--dim', `url(${url})`);
                    els.items.classList.add('dimmed');
                }).catch(() => { /* the filter stays */ });
            });
        };
        img.src = getComputedStyle(els.boxes.querySelector('.sp')).backgroundImage.slice(5, -2);
    }

    // --- layout -----------------------------------------------------------------------

    /**
     * The room fills the stage from its top edge; its items start at `view.y`, below the status bar
     * (the buttons float over the free strip above the items). It is as wide as its height makes it,
     * so it runs past the screen sideways. `view.k` is the scale, `view.w` the visible width,
     * `view.x` the room's pixel at the left edge of the screen, between `lo` and `hi`. Only
     * `paintPan` moves the room.
     */
    const view = {k: 1, w: 0, h: 0, x: 0, y: 0, lo: 0, hi: 0};
    els.items.style.width = `${E.W}px`;
    els.items.style.height = `${E.H}px`;
    const clampX = (x) => Math.max(view.lo, Math.min(view.hi, x));
    function fit() {
        const w = els.floor.clientWidth, h = els.floor.clientHeight;
        if (!w || !h || !L) return;
        const over = getComputedStyle(els.hud).position === 'absolute', y = over ? els.hud.offsetTop : 0;
        if (w !== view.w || h !== view.h || y !== view.y) {
            const mid = view.w ? (view.x + view.w / 2) / view.k : E.W / 2;
            const k = Math.max((h - y) / E.H, w / E.W);
            Object.assign(view, {k, w, h, y, lo: 0, hi: Math.max(0, E.W * k - w)});
            els.pan.style.width = `${E.W * k}px`;
            els.pan.style.height = `${E.H * k + y}px`;
            els.items.style.top = `${y}px`;
            els.items.style.transform = `scale(${k})`;
            els.where.style.setProperty('--w', w / (E.W * k));
            els.where.hidden = view.hi < 1;
            const toured = touring;
            stopPan();
            view.x = clampX(mid * k - w / 2);
            els.pan.querySelectorAll('.finger').forEach(placeFinger);
            markFits();
            // Resized during the opening pan: straight to where play starts.
            if (toured) { view.x = homeX(); paintPan(); }
        }
        placeShelf(false);
        layoutTray(false);
    }
    function placeFinger(f) {
        const it = L.items[Number(f.dataset.id)];
        f.style.left = `${it.x * view.k}px`;
        f.style.top = `${view.y + it.y * view.k}px`;
    }
    /** An item's square on screen, upright (its rotation is `it.rot`). */
    function squareOf(it) {
        const r = els.floor.getBoundingClientRect(), size = it.s * view.k;
        return new DOMRect(r.left - view.x + it.x * view.k - size / 2, r.top + view.y + it.y * view.k - size / 2, size, size);
    }

    // --- panning ------------------------------------------------------------------------

    // One loop moves the room: `drag` follows a finger, `glide` coasts and springs back from an
    // edge, `tween` travels to a spot. It reads no layout and writes one transform on the room.
    const TRAIL_MS = 70, GLIDE_MS = 325, SPRING = 0.014, CATCH = 0.5;
    const motion = {kind: null, raf: 0, last: 0, v: 0, from: 0, to: 0, t0: 0, dur: 0, then: null};
    // Free items that fit an open box, as room pixels, for the glow at the edges.
    let fits = [];
    // The opening pan is waiting or running; anything else that moves the room ends it.
    let touring = false;
    const shown = {l: null, r: null, ml: null, mr: null};

    function markFits() {
        fits = [];
        if (st && !st.over) {
            for (const it of L.items) {
                if (!E.isFree(st, it.id) || E.slotFor(st, it.cat) < 0) continue;
                fits.push({x0: (it.x - it.s * 0.25) * view.k, x1: (it.x + it.s * 0.25) * view.k, c: COLOURS[catKey(it.cat)]});
            }
        }
        paintPan();
    }

    /** Puts the room, the position bar and the edges where `view.x` says. */
    function paintPan() {
        // On whole device pixels: between them the sprites shimmer as the room slows.
        els.pan.style.transform = `translate3d(${-Math.round(view.x * DPR) / DPR}px, 0, 0)`;
        const span = view.hi || 1, at = Math.max(0, Math.min(1, view.x / span));
        els.where.firstElementChild.style.transform = `translate3d(${at * (view.hi / (view.hi + view.w || 1)) * WHERE_PX}px, 0, 0)`;
        // The nearest fitting item off each side lights that edge in its box's colour.
        let l = '', r = '', dl = 1e9, dr = 1e9;
        for (let i = 0; i < fits.length; i++) {
            const f = fits[i], a = view.x - f.x1, b = f.x0 - view.x - view.w;
            if (a > 0 && a < dl) { dl = a; l = f.c; }
            if (b > 0 && b < dr) { dr = b; r = f.c; }
        }
        const ml = view.x > view.lo + 3, mr = view.x < view.hi - 3;
        if (ml !== shown.ml) { shown.ml = ml; els.sideL.classList.toggle('more', ml); }
        if (mr !== shown.mr) { shown.mr = mr; els.sideR.classList.toggle('more', mr); }
        if (l !== shown.l) { shown.l = l; if (l) els.sideL.style.setProperty('--c', l); els.sideL.classList.toggle('lit', !!l); }
        if (r !== shown.r) { shown.r = r; if (r) els.sideR.style.setProperty('--c', r); els.sideR.classList.toggle('lit', !!r); }
    }

    function run(kind) {
        motion.kind = kind;
        if (!motion.raf) { motion.last = 0; motion.raf = requestAnimationFrame(step); }
    }
    /** Stops the room where it is; returns how fast it was going, in pixels a millisecond. */
    function stopPan() {
        const v = motion.kind === 'tween' ? 9 : motion.kind === 'glide' ? Math.abs(motion.v) : 0;
        cancelAnimationFrame(motion.raf);
        Object.assign(motion, {kind: null, raf: 0, v: 0, then: null});
        touring = false;
        return v;
    }
    function step(now) {
        // The first frame counts as a whole one: a frame's own clock may read earlier than the event that asked for it.
        const dt = motion.last ? Math.min(34, Math.max(1, now - motion.last)) : 1000 / 60;
        motion.last = now;
        motion.raf = 0;
        let going = true;
        if (motion.kind === 'glide') {
            const edge = clampX(view.x), d = view.x - edge;
            if (d) {
                // Past an edge: a critically damped spring home.
                const a = motion.v + SPRING * d, e = Math.exp(-SPRING * dt), rest = (d + a * dt) * e;
                motion.v = (motion.v - SPRING * a * dt) * e;
                view.x = edge + rest;
                if (Math.abs(rest) < 0.4 && Math.abs(motion.v) < 0.02) { view.x = edge; going = false; }
            } else {
                view.x += motion.v * dt;
                motion.v *= Math.exp(-dt / GLIDE_MS);
                going = Math.abs(motion.v) >= 0.02 || view.x !== clampX(view.x);
            }
        } else if (motion.kind === 'tween') {
            const t = Math.min(1, Math.max(0, (now - motion.t0) / motion.dur));
            view.x = motion.from + (motion.to - motion.from) * (t < 0.5 ? 4 * t * t * t : 1 - 4 * (1 - t) ** 3);
            going = t < 1;
        }
        paintPan();
        if (motion.kind === 'drag') return;
        if (going) { motion.raf = requestAnimationFrame(step); return; }
        const then = motion.then;
        stopPan();
        if (then) then();
    }
    /** Travels to x, then calls `then`; a finger on the floor ends it early. */
    function panTo(x, dur, then = null) {
        stopPan();
        x = clampX(x);
        if (REDUCED || Math.abs(x - view.x) < 1) { view.x = x; paintPan(); if (then) then(); return; }
        Object.assign(motion, {from: view.x, to: x, t0: performance.now(), dur, then});
        run('tween');
    }
    /** Stops the room, and brings an item into view if it is not plainly there. */
    function show(id) {
        stopPan();
        const it = L.items[id], x = it.x * view.k, r = (it.s / 2) * view.k;
        if (x - r < view.x || x + r > view.x + view.w) panTo(x - view.w / 2, 480);
        else if (view.x !== clampX(view.x)) panTo(view.x, 200);
    }

    /** Follows the finger; past an edge the room gives less and less. */
    function dragPan(p, x, t) {
        // Its speed over the last moments, not the last event: single events come unevenly.
        while (p.trail.length > 1 && t - p.trail[0].t > TRAIL_MS) p.trail.shift();
        p.trail.push({x, t});
        const first = p.trail[0];
        if (t > first.t) p.v = (first.x - x) / (t - first.t);
        p.t = t;
        const raw = p.from - (x - p.x0), edge = clampX(raw), d = raw - edge;
        view.x = edge + (d ? (d * 0.55 * view.w) / (view.w + 0.55 * Math.abs(d)) : 0);
        run('drag');
    }
    function startPan(p, x, t) {
        if (p.id >= 0) itemEls[p.id].classList.remove('pressed');
        p.id = -1;
        // One finger pans at a time.
        for (const o of presses.values()) if (o.pan) return;
        Object.assign(p, {pan: true, x0: x, t, v: 0, trail: [{x, t}], from: view.x});
        run('drag');
    }
    function endPan(p, t) {
        stopPan();
        // A finger that rested before letting go leaves the room where it is.
        motion.v = t - p.t > 70 ? 0 : Math.max(-4, Math.min(4, p.v));
        if (REDUCED) { motion.v = 0; view.x = clampX(view.x); paintPan(); return; }
        run('glide');
    }

    /** Where play starts: the view with the most items that fit a box; the first visit starts at the tap it teaches. */
    function homeX() {
        const mid = (f) => clampX((f.x0 + f.x1) / 2 - view.w / 2);
        if (!store.coached && L.mode === 'track' && L.n === 1) {
            const m = E.moves(st);
            if (m.length) return clampX(L.items[m[0]].x * view.k - view.w / 2);
        }
        let best = view.hi / 2, most = 0;
        for (const f of fits) {
            const x = mid(f), n = fits.filter((o) => o.x0 >= x && o.x1 <= x + view.w).length;
            if (n > most) { most = n; best = x; }
        }
        return best;
    }
    /** Opening a level: across the whole room to its nearer end, then to where play starts. */
    function tour() {
        const home = homeX();
        const far = home < view.hi / 2 ? view.hi : view.lo, near = view.hi - far;
        view.x = far;
        paintPan();
        const g = gen;
        touring = true;
        setTimeout(() => {
            if (g !== gen || !touring) return;
            panTo(near, 1150, () => { panTo(home, 520); touring = !!motion.kind; });
            touring = true;
        }, 380);
    }

    // --- building a board --------------------------------------------------------------

    /** Drops every playback in flight; queued ones see the new `gen` and stop. */
    function resetPlayback() {
        gen++;
        tracks = [];
        trackAt = [];
        ended = false;
        dropPresses();
        els.fly.innerHTML = '';
        hideEnd();
        clearHint();
    }

    function open(mode, n, fresh = false) {
        resetPlayback();
        credited = false;
        untoast();
        if (mode === 'endless' && store.unlocked <= E.TRACK) mode = 'track';
        store.mode = mode;
        if (mode === 'track') { store.level = Math.max(1, Math.min(n, store.unlocked, E.TRACK)); L = E.level(store.level); }
        else { store.endless = Math.max(1, n); L = E.endless(store.endless); }
        actions = [];
        const saved = store.game;
        if (!fresh && saved && saved.sig === sig() && Array.isArray(saved.actions)) actions = saved.actions.filter((a) => a && (a.t === 'tap' || a.t === 'slot'));
        st = E.replay(L, actions);
        persist();
        els.level.textContent = mode === 'track' ? `Level ${L.n}` : `Endless ${L.n}`;
        els.floor.dataset.room = L.roomKey;
        document.body.dataset.room = L.roomKey;
        stopPan();
        buildFloor(!actions.length);
        fit();
        renderDock();
        markFits();
        if (REDUCED || fresh || actions.length || view.hi < 1) { view.x = homeX(); paintPan(); } else tour();
        if (st.over === 'won') { ended = true; credit(); showEnd('won', 0); }
        else if (st.over === 'lost') { ended = true; showEnd('lost', 0); }
        else coach();
        save();
    }

    function buildFloor(settle) {
        els.items.innerHTML = '';
        itemEls = [];
        const order = L.items.slice().sort((a, b) => a.z - b.z);
        byZ = order.slice().reverse();
        for (const it of order) {
            const el = document.createElement('div');
            el.className = 'it';
            el.dataset.id = it.id;
            el.style.cssText = `width:${it.s}px;height:${it.s}px;transform:translate(${it.x - it.s / 2}px,${it.y - it.s / 2}px) rotate(${it.rot}deg);z-index:${it.z}`;
            el.appendChild(sprite(it.cat, it.sp));
            itemEls[it.id] = el;
            if (st.gone[it.id]) el.classList.add('gone');
            else if (st.above[it.id] > 0) el.classList.add('covered');
            els.items.appendChild(el);
        }
        // The whole room settles in as one layer: a sprite each would be too many for a phone.
        if (settle && !REDUCED) els.items.animate([{opacity: 0}, {opacity: 1}], {duration: 320, easing: 'ease-out'});
    }

    /** Dims what is covered; what just came free lifts a little. */
    function updateCovered() {
        for (const it of L.items) {
            const el = itemEls[it.id];
            if (!el || st.gone[it.id]) continue;
            const covered = st.above[it.id] > 0;
            if (el.classList.contains('covered') && !covered) {
                el.classList.remove('covered');
                if (!REDUCED) el.firstChild.animate([{transform: 'none'}, {transform: 'translateY(-14px) scale(1.07)'}, {transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.3,1.4,.5,1)'});
            } else if (covered) el.classList.add('covered');
        }
        markFits();
    }

    // --- the dock: shelf, boxes, tray, power-ups ------------------------------------------

    function renderDock() {
        renderShelf();
        renderBoxes();
        renderTray();
        renderPowers();
    }

    // Boxes on their way to the shelf (the row holds still for them), and where the row rests.
    let shelving = 0, rowX = 0;
    function renderShelf() {
        shelving = 0;
        els.shelf.innerHTML = '<div class="rail"><div class="row"></div></div>';
        const row = els.shelf.querySelector('.row');
        L.queue.forEach((cat, q) => {
            const s = document.createElement('div');
            s.className = 'mini';
            s.dataset.q = q;
            s.style.setProperty('--c', COLOURS[catKey(cat)]);
            s.innerHTML = badgeHTML(cat);
            row.appendChild(s);
        });
        paintShelf(true);
        placeShelf(false);
    }
    /** Centred while every box fits; a longer row slides along with the open boxes. The level's bar fills as boxes close. */
    function placeShelf(animate) {
        const rail = els.shelf.querySelector('.rail');
        if (!rail || !L) return;
        const row = rail.firstChild, w = rail.clientWidth, full = row.offsetWidth, pitch = full / L.queue.length;
        const at = st.slots.reduce((m, s) => (s ? Math.min(m, s.box) : m), L.queue.length);
        const x = full <= w ? (full - w) / 2 : Math.max(0, Math.min(full - w, (at - 2) * pitch));
        row.style.transition = animate && !REDUCED ? '' : 'none';
        rowX = x;
        row.style.transform = `translateX(${-x}px)`;
        els.bar.style.transform = `scaleX(${st.closed / L.queue.length})`;
    }
    /** Open marks follow the boxes standing on screen; done marks are set as a box lands (`toShelf`), or here when redrawn. */
    function paintShelf(redraw) {
        els.shelf.querySelectorAll('.mini').forEach((m, q) => {
            const b = crates.get(q);
            m.classList.toggle('open', redraw ? st.slots.some((s) => s && s.box === q) : !!(b && b.up));
            if (redraw) m.classList.toggle('done', !!st.opened[q] && !st.slots.some((s) => s && s.box === q));
        });
    }

    function boxEl(slot) {
        const cat = slot.cat, key = catKey(cat);
        const b = document.createElement('div');
        b.className = 'crate';
        b.dataset.q = slot.box;
        b.style.setProperty('--c', COLOURS[key]);
        b.style.setProperty('--cap', L.cap);
        b.innerHTML = `<div class="flap b"></div><div class="flap l"></div><div class="flap r"></div><div class="back"></div><div class="inside"></div><div class="front"><span class="badge">${badgeHTML(cat)}</span><b>${NAMES[key]}</b><span class="pips">${'<i></i>'.repeat(L.cap)}</span></div><div class="lid"><span></span></div>`;
        // seats: items promised to it; inbound: flights on their way; up: standing in its slot.
        b.seats = 0;
        b.inbound = [];
        b.landsAt = 0;
        b.readyAt = 0;
        b.up = false;
        b.shown = new Promise((r) => { b.show = () => { b.up = true; r(); }; });
        return b;
    }

    /** Where the n-th item sits in a box: evenly side by side across the opening. */
    function insideSpot(n) {
        return {x: ((n + 0.5) * 100) / L.cap, rot: [-6, 4, -3, 6][n]};
    }
    /** An item's size in the box: as tall as the opening allows, never wider than its share. */
    const insideSize = (r) => Math.min(r.height, r.width / L.cap) * 0.94;

    /** Item id lands as the n-th in box b. */
    function putInBox(b, id, animate, n) {
        const it = L.items[id];
        const spot = insideSpot(Math.min(n, L.cap - 1));
        const s = sprite(it.cat, it.sp, 'sp in');
        s.style.left = `${spot.x}%`;
        s.style.setProperty('--r', `${spot.rot}deg`);
        b.querySelector('.inside').appendChild(s);
        const pip = b.querySelectorAll('.pips i')[n];
        if (pip) pip.classList.add('on');
        if (animate && !REDUCED) {
            s.animate([{transform: 'translate(-50%, 0) rotate(var(--r)) scale(1.25, .72)'}, {transform: 'translate(-50%, 0) rotate(var(--r)) scale(.9, 1.1)'}, {transform: 'translate(-50%, 0) rotate(var(--r))'}], {duration: 280, easing: 'ease-out'});
            b.animate([{transform: 'none'}, {transform: 'translateY(4px) scale(1.03, .96)'}, {transform: 'none'}], {duration: 240, easing: 'ease-out'});
        }
    }

    function renderBoxes() {
        els.boxes.innerHTML = '';
        crates = new Map();
        els.boxes.style.setProperty('--k', L.open);
        st.slots.forEach((slot, k) => {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.slot = k;
            if (slot) {
                const b = boxEl(slot);
                slot.ids.forEach((id, n) => putInBox(b, id, false, n));
                b.seats = slot.ids.length;
                b.show();
                crates.set(slot.box, b);
                cell.appendChild(b);
            }
            els.boxes.appendChild(cell);
        });
    }

    function renderTray() {
        els.tray.innerHTML = '<div class="wells"></div><div class="tray-items"></div>';
        els.tray.classList.remove('shake', 'hot');
        const wells = els.tray.querySelector('.wells');
        for (let k = 0; k < st.cap; k++) wells.insertAdjacentHTML('beforeend', `<span class="well${k >= E.TRAY ? ' extra' : ''}"></span>`);
        els.tray.style.setProperty('--n', st.cap);
        trayView = [];
        st.tray.forEach((id) => trayView.push({id, el: trayItem(id), landed: Promise.resolve()}));
        layoutTray(false);
        paintTray();
    }
    function trayItem(id) {
        const it = L.items[id];
        const el = document.createElement('div');
        el.className = 'tr-it';
        el.appendChild(sprite(it.cat, it.sp));
        els.tray.querySelector('.tray-items').appendChild(el);
        return el;
    }
    /** The k-th tray spot; past the last well, the item that did not fit sits centred on the tray's rim. */
    function wellRect(k) {
        const wells = els.tray.querySelectorAll('.well');
        // Layout box, not the painted one: a well growing in (scale 0) must not shrink what lands in it.
        const el = wells[Math.min(k, wells.length - 1)], box = el.offsetParent.getBoundingClientRect();
        const w = new DOMRect(box.left + el.offsetLeft, box.top + el.offsetTop, el.offsetWidth, el.offsetHeight);
        if (k < wells.length) return w;
        const t = els.tray.getBoundingClientRect();
        return new DOMRect(t.left + (t.width - w.width) / 2, t.top - w.height * 0.62, w.width, w.height);
    }
    /** Tray items to their wells; one already promised to a box stays where it is until it flies. */
    function layoutTray(animate, still = null) {
        if (!els.tray.querySelector('.wells') || !trayView.length) return;
        const base = els.tray.querySelector('.tray-items').getBoundingClientRect();
        trayView.filter((t) => !t.leaving).forEach((t, k) => {
            if (!t.el) return;
            const r = wellRect(k);
            t.el.style.transition = animate && !REDUCED && t !== still ? '' : 'none';
            t.el.style.width = `${r.width}px`;
            t.el.style.height = `${r.height}px`;
            t.el.style.transform = `translate(${r.left - base.left}px, ${r.top - base.top}px)`;
        });
    }
    function paintTray() {
        const used = st.tray.length, cap = st.cap;
        els.tray.classList.toggle('tight', !st.over && used === cap - 1 && cap > 1);
        els.tray.classList.toggle('full', !st.over && used >= cap);
    }

    function renderPowers() {
        if (!els.powers.children.length) {
            els.powers.innerHTML = POWER_KEYS.map((k) => `<button class="power" data-power="${k}" aria-label="${POWERS[k].name}"><span class="disc">${POWERS[k].icon}<b></b></span></button>`).join('');
        }
        for (const k of POWER_KEYS) {
            const b = els.powers.querySelector(`[data-power="${k}"]`);
            const n = have(k);
            b.querySelector('b').textContent = n;
            const usable = n > 0 && !(k === 'slot' && st.cap > E.TRAY) && !(k === 'undo' && !actions.some((a) => a.t === 'tap')) && st.over !== 'won';
            b.disabled = !usable;
        }
    }

    // --- flights ----------------------------------------------------------------------

    /**
     * Flies a sprite on an arc from one screen rect to another, turning upright. Resolves on
     * landing; given `until`, the sprite waits where it arrived until that resolves too.
     */
    function fly(cat, sp, from, to, {rot = 0, dur = 430, lift = 0.32, until = null} = {}) {
        if (REDUCED) return Promise.resolve(until);
        const el = document.createElement('div');
        el.className = 'flyer';
        el.appendChild(sprite(cat, sp));
        Object.assign(el.style, {left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`});
        els.fly.appendChild(el);
        const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
        const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2;
        const k1 = to.width / from.width;
        // Higher arcs for longer trips; the top of the arc sits a little toward the start.
        const peak = Math.min(y0, y1) - Math.max(40, Math.abs(x1 - x0) * lift + 30);
        const frames = [];
        for (let i = 0; i <= 10; i++) {
            const t = i / 10, u = 1 - t;
            const x = u * u * x0 + 2 * u * t * ((x0 + x1) / 2) + t * t * x1;
            const y = u * u * y0 + 2 * u * t * peak + t * t * y1;
            const sc = 1 + (k1 - 1) * t + Math.sin(Math.PI * t) * 0.18;
            frames.push({transform: `translate(${x - x0}px, ${y - y0}px) rotate(${rot * u}deg) scale(${sc})`});
        }
        const anim = el.animate(frames, {duration: dur, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards'});
        return anim.finished.catch(() => {}).then(() => until).then(() => el.remove());
    }

    /** Where the n-th item lands in box b, from layout boxes: right even while the box slides in. */
    function landRect(b, n) {
        const cell = b.parentElement.getBoundingClientRect(), inside = b.querySelector('.inside');
        const r = new DOMRect(cell.left + b.offsetLeft + inside.offsetLeft, cell.top + b.offsetTop + inside.offsetTop, inside.offsetWidth, inside.offsetHeight);
        const spot = insideSpot(Math.min(n, L.cap - 1));
        const size = insideSize(r);
        return new DOMRect(r.left + (r.width * spot.x) / 100 - size / 2, r.bottom - size, size, size);
    }

    // --- playing a tap ------------------------------------------------------------------

    const LID_MS = 230, SLIDE_MS = 320, FLIGHT_MS = 430;
    // The last few flight starts, for the tap test.
    const trace = [];

    /** The engine takes the item and its flight starts now, from `from` ({rect, rot}) or the floor. False when it cannot go. */
    function act(id, from = null) {
        if (ended || !st || st.over || moving) return false;
        Sound.unlock();
        const ev = E.tap(st, id);
        if (!ev) { nudge(id); return false; }
        actions.push({t: 'tap', id});
        persist();
        // Credit at once: a restart or a level picked while the win still plays must not lose it.
        if (st.over === 'won') credit();
        clearHint();
        coachStep();
        renderPowers();
        play(ev, from, gen);
        return true;
    }

    function play(ev, from, g) {
        const first = ev[0], id = first.id, it = L.items[id];
        const el = itemEls[id];
        const start = from ? from.rect : squareOf(it), rot = from ? from.rot : it.rot;
        el.classList.add('gone');
        el.classList.remove('pressed', 'lifted');
        updateCovered();
        Sound.pop();
        trace.push({id, t: performance.now()});
        if (trace.length > 64) trace.shift();
        if (first.t === 'box') toBox(crates.get(first.box), id, start, rot, g);
        else toTray(id, start, rot, g);
        if (ev.length > 1) schedule(ev.slice(1), g);
    }

    /** Into a box: one already standing, or one still to slide in (then the flight takes as long as that). */
    function toBox(b, id, from, rot, g) {
        const it = L.items[id], n = b.seats++, now = performance.now();
        const dur = b.up ? FLIGHT_MS : Math.min(1100, Math.max(FLIGHT_MS, b.readyAt - now + 60));
        const landed = fly(it.cat, it.sp, from, landRect(b, n), {rot, dur, until: b.shown}).then(() => {
            if (g !== gen) return;
            putInBox(b, id, true, n);
            Sound.land();
        });
        b.inbound.push(landed);
        b.landsAt = Math.max(b.landsAt, now + dur);
    }

    /** Into the tray: after every item shown there, sliding left as others leave. */
    function toTray(id, from, rot, g) {
        const it = L.items[id];
        const entry = {id, el: null};
        let landed;
        entry.landed = new Promise((r) => { landed = r; });
        trayView.push(entry);
        paintTray();
        fly(it.cat, it.sp, from, wellRect(trayView.filter((t) => !t.leaving).length - 1), {rot, dur: 380, lift: 0.2}).then(() => {
            if (g !== gen) return;
            entry.el = trayItem(id);
            landed();
            layoutTray(true, entry);
            Sound.tray();
            if (!REDUCED) entry.el.firstChild.animate([{transform: 'scale(1.2, .8)'}, {transform: 'scale(.94, 1.06)'}, {transform: 'none'}], {duration: 240, easing: 'ease-out'});
            // Extra slot may have taken the item in while it flew.
            if (st.over === 'lost' && !ended) lose();
        });
    }

    /**
     * A tap's box changes: closes, the boxes that slide in (their elements exist from now on, so
     * later taps can fly to them), the tray emptying into them, the win. Seats are counted now,
     * in the engine's order; the motion plays on its slot's track, never holding a tap back. A
     * slot that has fallen behind plays its changes quicker.
     */
    function schedule(ev, g) {
        const now = performance.now();
        let prev = null;
        for (let i = 0; i < ev.length; i++) {
            const e = ev[i];
            let step;
            if (e.t === 'close' || e.t === 'open') {
                const k = e.slot;
                let at = Math.max(trackAt[k] || 0, now);
                const fast = at > now + 150;
                if (e.t === 'close') {
                    const b = crates.get(e.box);
                    at = Math.max(at, b.landsAt) + ms(fast ? LID_MS / 2 : LID_MS);
                    step = {t: 'close', k, b, q: e.box, fast};
                } else {
                    const b = boxEl({box: e.box, cat: L.queue[e.box]});
                    b.classList.add('waiting');
                    els.boxes.children[k].appendChild(b);
                    crates.set(e.box, b);
                    at += ms(fast ? SLIDE_MS / 2 : SLIDE_MS);
                    b.readyAt = at;
                    const flushes = [];
                    while (ev[i + 1] && ev[i + 1].t === 'flush') {
                        const f = {id: ev[++i].id, n: b.seats++};
                        // Out of the tray already for the engine: later items land past it.
                        const t = trayView.find((x) => x.id === f.id);
                        if (t) t.leaving = true;
                        flushes.push(f);
                    }
                    if (flushes.length) b.landsAt = at + ms(380 + 60 * flushes.length);
                    step = {t: 'open', k, b, flushes, fast};
                }
                trackAt[k] = at;
            } else if (e.t === 'won') {
                // The last tap: once every track has played out and every item has landed.
                Promise.all(tracks).then(() => runStep({t: 'won'}, g)).catch((err) => console.error(err));
                continue;
            } else continue;
            // A step waits for its slot's track and for the step before it in this tap.
            const after = prev;
            const run = (tracks[step.k] || Promise.resolve()).then(() => after).then(() => runStep(step, g)).catch((err) => console.error(err));
            tracks[step.k] = run;
            prev = run;
        }
    }

    async function runStep(s, g) {
        if (g !== gen) return;
        if (s.t === 'close') {
            await Promise.all(s.b.inbound);
            if (g === gen) await closeBox(s.b, s.q, g, s.fast);
        } else if (s.t === 'open') {
            await openBox(s.b, s.fast);
            if (g !== gen) return;
            s.flushes.forEach((f, k) => s.b.inbound.push(fromTray(f, s.b, k * 60, g)));
        } else {
            await Promise.all([...crates.values()].flatMap((b) => b.inbound));
            if (g === gen) await win(g);
        }
        if (g === gen) paintShelf();
    }

    /** The lid snaps shut, then the box leaves for the shelf; resolves when the lid is down. */
    async function closeBox(b, q, g, fast) {
        Sound.chime();
        b.classList.add('closed');
        b.up = false;
        await sleep(ms(fast ? LID_MS / 2 : LID_MS));
        if (g !== gen) return;
        if (crates.get(q) === b) crates.delete(q);
        toShelf(b, q);
    }

    /** A closed box shrinks on its way to its place on the shelf and lands with a bounce. */
    async function toShelf(b, q) {
        const mini = els.shelf.querySelector(`[data-q="${q}"]`);
        const from = b.getBoundingClientRect(), to = mini.getBoundingClientRect(), g = gen;
        // The row may still be sliding: aim where it comes to rest.
        const rail = els.shelf.querySelector('.rail');
        to.x += rail.getBoundingClientRect().left - rowX - rail.firstChild.getBoundingClientRect().left;
        shelving++;
        mini.classList.add('pending');
        Object.assign(b.style, {position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: 0});
        els.fly.appendChild(b);
        const dx = to.left + to.width / 2 - (from.left + from.width / 2), dy = to.top + to.height / 2 - (from.top + from.height / 2);
        const k = to.width / from.width;
        if (!REDUCED) {
            await b.animate([{transform: 'none'}, {transform: `translate(${dx * 0.4}px, ${dy * 0.4 - 30}px) scale(${(1 + k) / 2}) rotate(-6deg)`, offset: 0.45},
                {transform: `translate(${dx}px, ${dy}px) scale(${k})`}], {duration: 420, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards'}).finished.catch(() => {});
        }
        b.remove();
        mini.classList.remove('pending');
        mini.classList.add('done');
        if (g === gen && --shelving === 0) placeShelf(true);
        if (!REDUCED) mini.animate([{transform: 'translateY(-6px) scale(1.25)'}, {transform: 'translateY(2px) scale(.92, 1.08)'}, {transform: 'none'}], {duration: 340, easing: 'cubic-bezier(.3,1.6,.5,1)'});
    }

    /** A waiting box slides into its slot; items already flying to it land once it stands. */
    async function openBox(b, fast) {
        try {
            b.classList.remove('waiting');
            Sound.slide();
            if (!REDUCED) await b.animate([{transform: 'translateX(120%) rotate(8deg)', opacity: 0}, {transform: 'translateX(-6%) rotate(-2deg)', opacity: 1, offset: 0.7}, {transform: 'none', opacity: 1}],
                {duration: fast ? SLIDE_MS / 2 : SLIDE_MS, easing: 'cubic-bezier(.3,.8,.4,1)'}).finished.catch(() => {});
        } finally {
            // Whatever happens, items waiting for this box land.
            b.show();
        }
        paintShelf();
    }

    /** A tray item flies into the box that opened for it, once it has landed in the tray itself. */
    async function fromTray(f, b, delay, g) {
        const k = trayView.findIndex((t) => t.id === f.id);
        if (k < 0) return;
        const [entry] = trayView.splice(k, 1);
        await entry.landed;
        await sleep(ms(delay));
        if (g !== gen || !entry.el) return;
        const it = L.items[f.id];
        const from = entry.el.getBoundingClientRect();
        entry.el.remove();
        compactTray();
        await fly(it.cat, it.sp, from, landRect(b, f.n), {dur: 380, lift: 0.25});
        if (g !== gen) return;
        putInBox(b, f.id, true, f.n);
        Sound.land();
    }

    function compactTray() {
        layoutTray(true);
        paintTray();
    }

    function nudge(id) {
        const el = itemEls[id];
        if (!el || el.classList.contains('gone')) return;
        Sound.nudge();
        if (!REDUCED) el.firstChild.animate([{transform: 'none'}, {transform: 'translateX(-8px) rotate(-4deg)'}, {transform: 'translateX(7px) rotate(3deg)'}, {transform: 'none'}], {duration: 300});
        // Point at what lies on top of it.
        L.items.forEach((o) => { if (!st.gone[o.id] && L.under[o.id].includes(id)) flash(o.id); });
    }
    function flash(id) {
        const el = itemEls[id];
        if (!el || REDUCED) return;
        el.firstChild.animate([{transform: 'none'}, {transform: 'translateY(-10px) scale(1.06)'}, {transform: 'none'}], {duration: 360, easing: 'ease-out'});
    }

    // --- input: a tap takes an item, a drag carries it ---------------------------------

    const RING = [[1, 0], [0.71, 0.71], [0, 1], [-0.71, 0.71], [-1, 0], [-0.71, -0.71], [0, -1], [0.71, -0.71]];
    const DRAG_PX = 9, RAISE_PX = 26, REACH_PX = 14;
    // Fingers on the floor by pointer id: {id, x0, y0, ghost, ...}; one item per finger.
    const presses = new Map();
    const held = (id) => { for (const p of presses.values()) if (p.id === id) return true; return false; };

    // Whether `itemAt` last found its item beside the point rather than under it.
    let beside = false;
    /** The item under a point: the top one whose shape is there; in a gap, a free one within a fingertip. */
    function itemAt(cx, cy) {
        const r = els.floor.getBoundingClientRect();
        const x = (cx - r.left + view.x) / view.k, y = (cy - r.top - view.y) / view.k;
        beside = false;
        for (const it of byZ) if (!st.gone[it.id] && !held(it.id) && E.contains(it, x, y)) return it;
        const reach = REACH_PX / view.k;
        beside = true;
        for (const it of byZ) {
            if (st.gone[it.id] || held(it.id) || !E.isFree(st, it.id)) continue;
            if (RING.some(([ox, oy]) => E.contains(it, x + ox * reach, y + oy * reach))) return it;
        }
        return null;
    }

    /**
     * A press is one finger's: `id` the free item it may take (-1 for none), `under` a covered one.
     * What it becomes is decided as it moves: from a free item it lifts it; from the floor or a
     * covered item a sideways move pans; from a gap beside a free item, sideways pans, else it lifts.
     */
    els.floor.addEventListener('pointerdown', (e) => {
        if (e.button > 0 || !els.end.hidden || ended || moving || !st || st.over) return;
        Sound.unlock();
        const v = stopPan();
        try { els.floor.setPointerCapture(e.pointerId); } catch (_) { /* a pointer already gone */ }
        // A finger that catches a fast moving room only stops it.
        const it = v > CATCH ? null : itemAt(e.clientX, e.clientY);
        const free = !!it && E.isFree(st, it.id);
        presses.set(e.pointerId, {id: free ? it.id : -1, under: it && !free ? it.id : -1, beside: free && beside, x0: e.clientX, y0: e.clientY, moved: false, pan: false, ghost: null});
        if (free) itemEls[it.id].classList.add('pressed');
    });
    els.floor.addEventListener('pointermove', (e) => {
        const p = presses.get(e.pointerId);
        if (!p) return;
        if (p.pan) { dragPan(p, e.clientX, e.timeStamp); return; }
        if (!p.ghost) {
            const dx = Math.abs(e.clientX - p.x0), dy = Math.abs(e.clientY - p.y0);
            if (dx + dy < DRAG_PX) return;
            p.moved = true;
            if (p.id < 0 || (p.beside && dx > dy)) { if (dx > dy) startPan(p, e.clientX, e.timeStamp); return; }
            lift(p);
        }
        drag(p, e.clientX, e.clientY);
    });
    els.floor.addEventListener('pointerup', (e) => {
        const p = presses.get(e.pointerId);
        if (!p) return;
        presses.delete(e.pointerId);
        if (p.pan) { endPan(p, e.timeStamp); return; }
        // Caught mid spring: let the room finish its way back.
        if (view.x !== clampX(view.x)) endPan({t: 0}, 1e9);
        if (p.ghost) { drop(p, e.clientX, e.clientY); return; }
        if (p.id >= 0) { itemEls[p.id].classList.remove('pressed'); act(p.id); }
        else if (p.under >= 0 && !p.moved) nudge(p.under);
    });
    els.floor.addEventListener('pointercancel', (e) => {
        const p = presses.get(e.pointerId);
        if (!p) return;
        presses.delete(e.pointerId);
        if (p.pan) endPan(p, 1e9);
        else if (p.id >= 0) springBack(p);
    });
    // Trackpads and wheels pan too.
    els.floor.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (!els.end.hidden || presses.size) return;
        stopPan();
        view.x = clampX(view.x + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
        paintPan();
    }, {passive: false});

    /** The finger left its press: the item comes up off the floor, a ghost in its place. */
    function lift(p) {
        const it = L.items[p.id];
        p.sq = squareOf(it);
        p.rot = it.rot;
        const g = document.createElement('div');
        g.className = 'dragger';
        g.appendChild(sprite(it.cat, it.sp));
        Object.assign(g.style, {left: `${p.sq.left}px`, top: `${p.sq.top}px`, width: `${p.sq.width}px`, height: `${p.sq.height}px`});
        els.fly.appendChild(g);
        p.ghost = g;
        itemEls[p.id].classList.remove('pressed');
        itemEls[p.id].classList.add('lifted');
        clearHint();
    }

    /** The item rides with the finger, raised a little so the finger never hides it. */
    function drag(p, x, y) {
        const tx = x - p.x0, ty = y - p.y0 - Math.min(RAISE_PX, Math.abs(x - p.x0) + Math.abs(y - p.y0));
        p.ghost.style.transform = `translate(${tx}px, ${ty}px) rotate(${p.rot}deg) scale(1.12)`;
        const w = p.sq.width * 1.12, h = p.sq.height * 1.12;
        p.at = new DOMRect(p.sq.left + tx - (w - p.sq.width) / 2, p.sq.top + ty - (h - p.sq.height) / 2, w, h);
        const t = target(p.id, x, y);
        const hot = t && t.ok ? t.el : null;
        if (hot !== p.hot) {
            if (p.hot) p.hot.classList.remove('hot');
            if (hot) hot.classList.add('hot');
            p.hot = hot;
        }
    }

    /**
     * What lies under a dragged item: its own open box or the tray take it, and it goes where a
     * tap would send it (so over the tray its box lights up when one is open); another box does not.
     */
    function target(id, x, y) {
        const cat = L.items[id].cat, k = E.slotFor(st, cat);
        const box = k >= 0 ? crates.get(st.slots[k].box) : null;
        const lit = (b) => (b && b.up ? b : null);
        for (const cell of els.boxes.children) {
            const r = cell.getBoundingClientRect();
            if (x < r.left || x > r.right || y < r.top - 12 || y > r.bottom) continue;
            const ok = k >= 0 && Number(cell.dataset.slot) === k;
            return {ok, el: ok ? lit(box) : null};
        }
        const t = els.tray.getBoundingClientRect();
        if (x >= t.left - 12 && x <= t.right + 12 && y >= t.top - 16 && y <= t.bottom + 12) return {ok: true, el: k >= 0 ? lit(box) : els.tray};
        return null;
    }

    function drop(p, x, y) {
        if (p.hot) p.hot.classList.remove('hot');
        const t = target(p.id, x, y);
        if (t && t.ok && act(p.id, {rect: p.at, rot: p.rot})) { p.ghost.remove(); return; }
        springBack(p);
    }

    /** Back to its place on the floor, landing with a small bounce. */
    function springBack(p) {
        const el = itemEls[p.id], g = p.ghost;
        if (p.hot) p.hot.classList.remove('hot');
        if (!g) { el.classList.remove('pressed'); return; }
        Sound.nudge();
        const home = squareOf(L.items[p.id]);
        const done = () => { g.remove(); el.classList.remove('lifted'); };
        if (REDUCED) { done(); return; }
        g.animate([{transform: g.style.transform}, {transform: `translate(${home.left - p.sq.left}px, ${home.top - p.sq.top}px) rotate(${p.rot}deg) scale(1)`}],
            {duration: 280, easing: 'cubic-bezier(.3,1.35,.5,1)', fill: 'forwards'}).finished.then(done, done);
    }

    /** Lets go of every finger (a board change): ghosts vanish, items lie where they were. */
    function dropPresses() {
        for (const p of presses.values()) {
            if (p.ghost) p.ghost.remove();
            if (p.hot) p.hot.classList.remove('hot');
            const el = itemEls[p.id];
            if (el) el.classList.remove('pressed', 'lifted');
            if (p.pan) endPan(p, 1e9);
        }
        presses.clear();
    }

    // --- end of a board -----------------------------------------------------------------

    function credit() {
        if (credited) return;
        credited = true;
        if (L.mode === 'track') {
            const k = String(L.n);
            store.stars[k] = Math.max(store.stars[k] || 0, E.stars(L, st.peak));
            store.unlocked = Math.max(store.unlocked, L.n + 1);
            if (L.n < E.TRACK) store.level = L.n + 1;
            else store.mode = 'endless';
        } else {
            store.endless = L.n + 1;
        }
        store.game = null;
        save();
    }

    async function win(g) {
        ended = true;
        credit();
        renderPowers();
        await sleep(ms(250));
        if (g !== gen) return;
        Sound.win();
        sparkle();
        showEnd('won', REDUCED ? 100 : 700);
        maybeGift();
    }

    function lose() {
        ended = true;
        Sound.lose();
        els.tray.classList.remove('shake');
        void els.tray.offsetWidth;
        els.tray.classList.add('shake');
        renderPowers();
        showEnd('lost', 700);
    }

    /** The floor gleams: a sweep of light and a few sparkles over the empty room. */
    function sparkle() {
        if (REDUCED) return;
        const sweep = document.createElement('div');
        sweep.className = 'sweep';
        els.floor.appendChild(sweep);
        setTimeout(() => sweep.remove(), 1300);
        for (let k = 0; k < 14; k++) {
            const s = document.createElement('div');
            s.className = 'glint';
            s.style.left = `${8 + ((k * 37) % 84)}%`;
            s.style.top = `${10 + ((k * 53) % 78)}%`;
            s.style.animationDelay = `${120 + k * 60}ms`;
            els.floor.appendChild(s);
            setTimeout(() => s.remove(), 1800);
        }
    }

    /** The room as it was: every item back in its place, small, for the before shot. */
    function beforeShot() {
        const wrap = document.createElement('div');
        wrap.className = 'shot';
        wrap.dataset.room = L.roomKey;
        wrap.style.aspectRatio = `${E.W} / ${E.H}`;
        const layer = document.createElement('div');
        layer.className = 'shot-items';
        Object.assign(layer.style, {width: `${E.W}px`, height: `${E.H}px`});
        for (const it of L.items.slice().sort((a, b) => a.z - b.z)) {
            const el = document.createElement('div');
            el.className = 'it';
            el.style.cssText = `width:${it.s}px;height:${it.s}px;transform:translate(${it.x - it.s / 2}px,${it.y - it.s / 2}px) rotate(${it.rot}deg)`;
            el.appendChild(sprite(it.cat, it.sp));
            layer.appendChild(el);
        }
        wrap.appendChild(layer);
        return wrap;
    }

    let endTimer = 0;
    function showEnd(kind, delay) {
        clearTimeout(endTimer);
        endTimer = setTimeout(() => endCard(kind), delay);
    }
    function hideEnd() {
        clearTimeout(endTimer);
        els.end.hidden = true;
        els.end.innerHTML = '';
        els.result.hidden = true;
        els.result.innerHTML = '';
        document.body.classList.remove('ended', 'finished');
    }

    function endCard(kind) {
        if (!st || (st.over !== kind)) return;
        const won = kind === 'won';
        els.end.className = `end ${kind}`;
        if (won) {
            const stars = L.mode === 'track' ? E.stars(L, st.peak) : 3;
            const last = L.mode === 'track' && L.n === E.TRACK;
            els.end.innerHTML = '<div class="polaroid"><span class="tag">Before</span></div>';
            els.end.querySelector('.polaroid').prepend(beforeShot());
            els.result.innerHTML = `<div class="end-card">
                    <div class="stars">${[0, 1, 2].map((k) => `<span class="star${k < stars ? ' on' : ''}" style="--d:${k}">${ICON.star}</span>`).join('')}</div>
                    <h2>${last ? 'The whole house!' : 'All tidy!'}</h2>
                    <button class="go" data-act="next">${last ? 'Endless rooms' : 'Next level'} ${ICON.play}</button>
                </div>`;

            if (!REDUCED) for (let k = 0; k < stars; k++) setTimeout(() => Sound.star(k), 450 + k * 180);
        } else {
            const rescue = [];
            if (have('undo') > 0) rescue.push(`<button class="rescue" data-act="undo">${POWERS.undo.icon}<b>${have('undo')}</b></button>`);
            if (have('slot') > 0 && st.cap === E.TRAY) rescue.push(`<button class="rescue" data-act="slot">${POWERS.slot.icon}<b>${have('slot')}</b></button>`);
            els.end.innerHTML = '';
            els.result.innerHTML = `<div class="end-card">
                    <div class="full-tray">${'<i></i>'.repeat(st.cap)}</div>
                    <h2>Out of room</h2>
                    <div class="end-row"><button class="go" data-act="retry">${ICON.restart} Try again</button>${rescue.join('')}</div>
                </div>`;
        }
        els.result.className = `result ${kind}`;
        els.result.hidden = false;
        document.body.classList.add('finished');
        els.end.hidden = false;
        document.body.classList.add('ended');
        fitShot();
    }
    function fitShot() {
        const shot = els.end.querySelector('.shot');
        if (!shot) return;
        const w = shot.offsetWidth;
        shot.querySelector('.shot-items').style.transform = `scale(${w / E.W})`;
    }

    // --- moving between boards ------------------------------------------------------------

    let moving = false;
    async function go(mode, n, fresh = false) {
        if (moving) return;
        moving = true;
        gen++;
        closeSheet();
        hideEnd();
        try {
            if (!REDUCED) {
                els.floor.classList.add('wipe');
                await sleep(260);
            }
            open(mode, n, fresh);
            els.floor.classList.remove('wipe');
        } finally {
            moving = false;
        }
        flushGift(1100);
    }
    function next() {
        if (L.mode === 'track' && L.n < E.TRACK) go('track', L.n + 1);
        else go('endless', store.endless);
    }
    const restart = () => go(L.mode, L.n, true);

    // --- power-ups --------------------------------------------------------------------

    // A gift drops after a win now and then; it is shown once its button is in view.
    let gift = null, gifting = false, giftTimer = 0;
    const have = (k) => Math.max(0, store.items[k] - (gift === k ? 1 : 0));
    function maybeGift() {
        if (Math.random() >= DROP_CHANCE) return;
        const key = POWER_KEYS[Math.floor(Math.random() * POWER_KEYS.length)];
        store.items[key]++;
        save();
        gift = key;
    }
    function flushGift(delay) {
        clearTimeout(giftTimer);
        if (!gift || gifting) return;
        giftTimer = setTimeout(() => {
            if (!gift || gifting || !els.end.hidden || !els.sheet.hidden) return;
            const key = gift;
            gifting = true;
            window.Gift.show({
                icon: POWERS[key].icon, name: POWERS[key].name,
                target: () => els.powers.querySelector(`[data-power="${key}"] .disc`),
                done: () => {
                    gift = null;
                    gifting = false;
                    renderPowers();
                    const b = els.powers.querySelector(`[data-power="${key}"]`);
                    if (b) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
                },
            });
        }, delay);
    }

    function usePower(key) {
        if (moving || !have(key) || !st || st.over === 'won') return;
        if (key === 'undo') undo();
        else if (key === 'slot') extraSlot();
        else if (key === 'hint') showHint();
    }

    function undo() {
        let k = actions.length - 1;
        while (k >= 0 && actions[k].t !== 'tap') k--;
        if (k < 0) return;
        const id = actions[k].id;
        store.items.undo--;
        actions.splice(k, 1);
        resetPlayback();
        st = E.replay(L, actions);
        persist();
        buildFloor(false);
        renderDock();
        toast(POWERS.undo.name);
        markFits();
        show(id);
        const el = itemEls[id];
        if (el && !REDUCED) el.firstChild.animate([{transform: 'translateY(-40px) scale(1.2)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 360, easing: 'cubic-bezier(.3,1.4,.5,1)'});
    }

    function extraSlot() {
        if (st.cap > E.TRAY) return;
        store.items.slot--;
        E.addSlot(st);
        markFits();
        actions.push({t: 'slot'});
        persist();
        const wasLost = ended && !st.over;
        if (wasLost) { ended = false; hideEnd(); els.tray.classList.remove('shake'); }
        const wells = els.tray.querySelector('.wells');
        wells.insertAdjacentHTML('beforeend', '<span class="well extra"></span>');
        els.tray.style.setProperty('--n', st.cap);
        if (!REDUCED) wells.lastElementChild.animate([{transform: 'scale(0)'}, {transform: 'scale(1.15)'}, {transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.3,1.5,.5,1)'});
        layoutTray(true);
        paintTray();
        renderPowers();
        toast('+1 slot');
    }

    let hintTimer = 0;
    function showHint() {
        if (ended) return;
        const id = E.hint(st);
        if (id < 0) return;
        store.items.hint--;
        save();
        renderPowers();
        pointAt(id, 'hint');
        hintTimer = setTimeout(clearHint, 4000);
    }
    function clearHint() {
        clearTimeout(hintTimer);
        els.pan.querySelectorAll('.finger').forEach((f) => f.remove());
        els.items.querySelectorAll('.it.ring').forEach((e) => e.classList.remove('ring'));
    }

    /** A ghost thumb over an item, and a ring around it. */
    function pointAt(id, kind) {
        clearHint();
        const f = document.createElement('div');
        f.className = `finger ${kind}`;
        f.innerHTML = FINGER;
        f.dataset.id = id;
        placeFinger(f);
        els.pan.appendChild(f);
        show(id);
        itemEls[id].classList.add('ring');
    }

    // The first visit: a ghost thumb shows the first two taps, nothing else.
    function coach() {
        if (store.coached || L.mode !== 'track' || L.n !== 1 || actions.length >= 2 || st.over) return;
        const m = E.moves(st);
        const g = gen;
        if (m.length) setTimeout(() => { if (motion.kind) coach(); else if (g === gen && !store.coached && !st.over && st.taps < 2 && E.isFree(st, m[0])) pointAt(m[0], 'coach'); }, REDUCED ? 0 : 900);
    }
    function coachStep() {
        if (store.coached) return;
        if (L.mode === 'track' && L.n === 1 && actions.filter((a) => a.t === 'tap').length >= 2) { store.coached = true; save(); return; }
        setTimeout(() => { if (!ended) coach(); }, 450);
    }

    // --- toast ------------------------------------------------------------------------

    let toastTimer = 0;
    function toast(text, t = 1400) {
        els.toast.textContent = text;
        els.toast.classList.add('on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(untoast, t);
    }
    function untoast() { clearTimeout(toastTimer); els.toast.classList.remove('on'); }

    // --- sheets -----------------------------------------------------------------------

    let sheetTimer = 0;
    function openSheet(html, cls = '') {
        clearTimeout(sheetTimer);
        els.sheet.classList.remove('closing');
        els.sheetBody.innerHTML = html;
        els.sheet.className = `sheet ${cls}`;
        els.sheet.hidden = false;
    }
    function closeSheet() {
        if (els.sheet.hidden || els.sheet.classList.contains('closing')) return;
        els.sheet.classList.add('closing');
        sheetTimer = setTimeout(() => { els.sheet.hidden = true; els.sheet.classList.remove('closing'); flushGift(300); }, REDUCED ? 0 : 260);
    }

    function showLevels() {
        const frontier = Math.min(store.unlocked, E.TRACK);
        const here = L.mode === 'track' && !st.over ? L.n : 0;
        let html = '<h2>Rooms</h2><div class="scroll">';
        const endlessOpen = store.unlocked > E.TRACK;
        html += endlessOpen
            ? `<button class="endless" data-endless="1"><span class="inf">∞</span><span><b>Endless rooms</b><small>Room ${store.endless}</small></span>${ICON.play}</button>`
            : `<div class="endless locked"><span class="inf">∞</span><span><b>Endless rooms</b><small>After level ${E.TRACK}</small></span>${ICON.lock}</div>`;
        let first = 1;
        for (const room of E.ROOMS) {
            const last = first + room.levels - 1;
            const got = Array.from({length: room.levels}, (_, k) => store.stars[first + k] || 0).reduce((a, b) => a + b, 0);
            const reached = frontier >= first;
            html += `<section class="room-card${reached ? '' : ' locked'}"><header data-room="${room.key}"><b>${room.name}</b><span class="tally">${ICON.star}${got}/${room.levels * 3}</span></header><div class="level-grid">`;
            for (let n = first; n <= last; n++) {
                const s = store.stars[n] || 0;
                const cls = n < store.unlocked ? 'solved' : n === frontier ? 'next' : 'locked';
                html += `<button data-level="${n}" class="${cls}${n === here ? ' here' : ''}" ${n > frontier ? 'disabled' : ''}><span class="num">${n}</span>${n < store.unlocked ? `<span class="mini-stars">${'<i></i>'.repeat(s)}</span>` : ''}</button>`;
            }
            html += '</div></section>';
            first = last + 1;
        }
        html += '</div>';
        const target = store.unlocked > E.TRACK ? 0 : frontier;
        if (target) html += `<div class="sheet-foot"><button class="go" data-level="${target}">${here === target ? 'Resume' : 'Play'} level ${target} ${ICON.play}</button></div>`;
        openSheet(html, 'levels');
        const scroll = els.sheetBody.querySelector('.scroll');
        const mark = scroll.querySelector('.here') || scroll.querySelector('.next');
        // Scroll only when the mark is out of view, and then to the top of its room, never mid row.
        if (mark && mark.offsetTop + mark.offsetHeight > scroll.clientHeight - 12) {
            const card = mark.closest('.room-card') || mark;
            scroll.scrollTop = card.offsetTop - 4;
        }
    }

    function showRules() {
        const book = E.CATS.indexOf('books'), toy = E.CATS.indexOf('toys');
        const mini = (cat, sp) => `<span class="demo-it">${spriteHTML(cat, sp)}</span>`;
        const demoBox = (cat) => `<span class="demo-box" style="--c:${COLOURS[catKey(cat)]}"><span class="badge">${badgeHTML(cat)}</span></span>`;
        const tray = (n, slots, cls = '') => `<span class="demo-tray ${cls}">${Array.from({length: slots}, (_, k) => `<i>${k < n ? spriteHTML(k % 2 ? toy : book, k % 4) : ''}</i>`).join('')}</span>`;
        const powers = POWER_KEYS.map((k) => `<div>${POWERS[k].icon}<p><b>${POWERS[k].name}</b><span>${POWERS[k].what}</span></p></div>`).join('');
        openSheet(`<h2>How to tidy</h2><div class="scroll">
            <div class="steps">
                <div class="step"><div class="art">${mini(book, 0)}<span class="arrow">›</span>${demoBox(book)}<span class="demo-finger">${FINGER}</span></div><b>Tap to box it</b></div>
                <div class="step"><div class="art">${mini(toy, 2)}<span class="arrow">›</span>${tray(1, 3)}</div><b>No box yet? Tray</b></div>
                <div class="step"><div class="art">${tray(5, 5, 'full')}</div><b>Full tray: try again</b></div>
            </div>
            <h3>Help</h3><div class="power-help">${powers}</div>
            <button class="toggle ${store.mute ? '' : 'on'}" id="sound-toggle">${ICON.sound}<em>Sound</em><span></span></button>
        </div>`, 'help');
    }

    // --- wiring -----------------------------------------------------------------------

    els.powers.addEventListener('click', (e) => {
        const b = e.target.closest('[data-power]');
        if (b && !b.disabled) usePower(b.dataset.power);
    });
    const onEndClick = (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const a = b.dataset.act;
        if (a === 'next') next();
        else if (a === 'retry') restart();
        else if (a === 'undo' || a === 'slot') usePower(a);
    };
    els.end.addEventListener('click', onEndClick);
    els.result.addEventListener('click', onEndClick);
    els.levelsBtn.addEventListener('click', showLevels);
    els.restartBtn.addEventListener('click', restart);
    els.helpBtn.addEventListener('click', showRules);
    els.sheetClose.addEventListener('click', closeSheet);
    els.sheet.addEventListener('click', (e) => {
        if (e.target === els.sheet) { closeSheet(); return; }
        const t = e.target.closest('#sound-toggle');
        if (t) { store.mute = !store.mute; save(); t.classList.toggle('on', !store.mute); if (!store.mute) Sound.pop(); return; }
        const b = e.target.closest('[data-level]');
        if (b && !b.disabled) {
            const n = Number(b.dataset.level);
            if (L.mode === 'track' && L.n === n && !st.over) closeSheet();
            else go('track', n, L.mode === 'track' && L.n === n);
            return;
        }
        if (e.target.closest('[data-endless]')) go('endless', store.endless);
    });

    // Keys: arrows pan, U undo, H hint, R restart, L levels, ? rules, Enter takes the end button.
    document.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'Escape') { closeSheet(); return; }
        if (!els.sheet.hidden) return;
        if ((e.key === 'Enter' || e.key === ' ') && !els.end.hidden) { e.preventDefault(); const g = els.result.querySelector('.go') || els.end.querySelector('.go'); if (g) g.click(); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { panTo((motion.kind === 'tween' ? motion.to : view.x) + (e.key === 'ArrowLeft' ? -0.6 : 0.6) * view.w, 320); return; }
        const k = e.key.toLowerCase();
        if (k === 'u') usePower('undo');
        else if (k === 'h') usePower('hint');
        else if (k === 'r') restart();
        else if (k === 'l') showLevels();
        else if (k === '?') showRules();
    });

    if (window.ResizeObserver) new ResizeObserver(() => { fit(); fitShot(); }).observe(els.stage);
    else window.addEventListener('resize', () => { fit(); fitShot(); });

    open(store.mode, store.mode === 'track' ? store.level : store.endless);
    bakeDim();
    // Test hook: the engine state, a tap by id, the item under a screen point, a point that hits
    // an item, recent flight starts (used by tools/neat-taps.mjs and the screenshot script).
    window.__neat = {state: () => st, level: () => L, tap: (id) => act(id), busy: () => els.fly.children.length > 0,
        view: () => ({...view, still: !motion.kind}), panTo: (x) => { stopPan(); view.x = clampX(x); paintPan(); },
        itemAt: (x, y) => { const it = itemAt(x, y); return it ? it.id : -1; }, trace: () => trace.slice(),
        pointFor: (id) => {
            const sq = squareOf(L.items[id]), f = els.floor.getBoundingClientRect();
            let best = null;
            for (let j = 1; j < 12; j++) for (let i = 1; i < 12; i++) {
                const x = sq.left + (sq.width * i) / 12, y = sq.top + (sq.height * j) / 12;
                if (x < f.left || x > f.right || y < f.top || y > f.bottom) continue;
                const hit = itemAt(x, y), d = Math.abs(i - 6) + Math.abs(j - 6) + (beside ? 20 : 0);
                if (hit && hit.id === id && (!best || d < best.d)) best = {x, y, d};
            }
            return best && {x: best.x, y: best.y};
        }};
})();
