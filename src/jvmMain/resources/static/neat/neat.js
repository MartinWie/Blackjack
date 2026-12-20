/**
 * Neatly: the room, the boxes, the tray. Rules and levels are in `neat-engine.js`; this
 * file only draws them and plays the motion. The engine answers a tap at once; the screen
 * catches up. Flights into an open box or the tray run side by side; a box closing, the
 * next one sliding in and the tray emptying into it hold further taps in a short queue.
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
        app: $('app'), level: $('level'), room: $('room'), shelf: $('shelf'), stage: $('stage'), floor: $('floor'), items: $('items'),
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
    // Screen side: the floor item per id, the box element per queue index, the tray as shown.
    let itemEls = [], boxEls = new Map(), trayView = [];
    // The engine takes every tap at once. On screen, a box closing and the next one
    // opening hold back the playback of later taps: `after` resolves once they are done.
    let after = Promise.resolve(), lock = 0;
    // Each slot's latest landing; a closing box waits for every item flying into it.
    let landing = [];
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

    // --- layout -----------------------------------------------------------------------

    /** The floor fills the stage; the engine's 1000 x 1250 unit layer is scaled into its middle. */
    // The pile is fitted by its bounding box. On a floor wider than tall it is laid out
    // transposed (x and y swapped): a mirror, so every distance and every overlap stays the same.
    let view = {x: 0, y: 0, k: 1, t: false};
    const MARGIN = 20, MAX_K = 0.62;
    const at = (it) => (view.t ? {x: it.y, y: it.x} : {x: it.x, y: it.y});
    function fit() {
        const w = els.floor.clientWidth, h = els.floor.clientHeight;
        if (!w || !h || !L) return;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const it of L.items) {
            const r = it.s / 2;
            x0 = Math.min(x0, it.x - r); x1 = Math.max(x1, it.x + r); y0 = Math.min(y0, it.y - r); y1 = Math.max(y1, it.y + r);
        }
        x0 -= MARGIN; y0 -= MARGIN; x1 += MARGIN; y1 += MARGIN;
        const bw = x1 - x0, bh = y1 - y0;
        const kN = Math.min(w / bw, h / bh), kT = Math.min(w / bh, h / bw);
        const t = kT > kN * 1.04;
        const k = Math.min(MAX_K, t ? kT : kN);
        const [lx, ly, lw, lh] = t ? [y0, x0, bh, bw] : [x0, y0, bw, bh];
        const flipped = t !== view.t;
        view = {x: (w - lw * k) / 2 - lx * k, y: (h - lh * k) / 2 - ly * k, k, t};
        els.items.style.transform = `translate(${view.x}px, ${view.y}px) scale(${k})`;
        if (flipped) placeItems();
        els.floor.querySelectorAll('.finger').forEach(placeFinger);
        layoutTray(false);
    }
    function placeItems() {
        for (const it of L.items) {
            const el = itemEls[it.id], p = at(it);
            if (el) el.style.transform = `translate(${p.x - it.s / 2}px,${p.y - it.s / 2}px) rotate(${it.rot}deg)`;
        }
    }
    function placeFinger(f) {
        const p = at(L.items[Number(f.dataset.id)]);
        f.style.left = `${view.x + p.x * view.k}px`;
        f.style.top = `${view.y + p.y * view.k}px`;
    }

    // --- building a board --------------------------------------------------------------

    /** Drops every playback in flight; queued ones see the new `gen` and stop. */
    function resetPlayback() {
        gen++;
        after = Promise.resolve();
        lock = 0;
        landing = [];
        ended = false;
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
        els.room.textContent = L.roomName;
        els.floor.dataset.room = L.roomKey;
        document.body.dataset.room = L.roomKey;
        buildFloor(!actions.length);
        fit();
        renderDock();
        if (st.over === 'won') { ended = true; credit(); showEnd('won', 0); }
        else if (st.over === 'lost') { ended = true; showEnd('lost', 0); }
        else coach();
        save();
    }

    function buildFloor(settle) {
        els.items.innerHTML = '';
        itemEls = [];
        const order = L.items.slice().sort((a, b) => a.z - b.z);
        for (const it of order) {
            const el = document.createElement('div');
            el.className = 'it';
            el.dataset.id = it.id;
            const p = at(it);
            el.style.cssText = `width:${it.s}px;height:${it.s}px;transform:translate(${p.x - it.s / 2}px,${p.y - it.s / 2}px) rotate(${it.rot}deg);z-index:${it.z}`;
            el.appendChild(sprite(it.cat, it.sp));
            itemEls[it.id] = el;
            if (st.gone[it.id]) el.classList.add('gone');
            else if (st.above[it.id] > 0) el.classList.add('covered');
            els.items.appendChild(el);
        }
        if (settle && !REDUCED) {
            // The pile drops in, bottom layer first.
            order.forEach((it, k) => {
                const s = itemEls[it.id].firstChild;
                s.animate([{transform: 'translateY(-60px) scale(1.12)', opacity: 0}, {transform: 'translateY(6px) scale(.97)', opacity: 1, offset: 0.7}, {transform: 'none', opacity: 1}],
                    {duration: 420, delay: 120 + k * 22, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'backwards'});
            });
        }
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
    }

    // --- the dock: shelf, boxes, tray, power-ups ------------------------------------------

    function renderDock() {
        renderShelf();
        renderBoxes();
        renderTray();
        renderPowers();
    }

    function renderShelf() {
        els.shelf.innerHTML = '';
        els.shelf.style.setProperty('--n', L.queue.length);
        L.queue.forEach((cat, q) => {
            const s = document.createElement('div');
            s.className = 'mini';
            s.dataset.q = q;
            s.style.setProperty('--c', COLOURS[catKey(cat)]);
            s.innerHTML = badgeHTML(cat);
            els.shelf.appendChild(s);
        });
        paintShelf(true);
    }
    /** Open marks follow the boxes on screen; done marks are set as a box lands (`toShelf`), or here when redrawn. */
    function paintShelf(redraw) {
        const onScreen = new Set(boxEls.keys());
        [...els.shelf.children].forEach((m, q) => {
            m.classList.toggle('open', redraw ? st.slots.some((s) => s && s.box === q) : onScreen.has(q));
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
        b.count = 0;
        return b;
    }

    /** Where the n-th item sits in a box: evenly side by side across the opening. */
    function insideSpot(n) {
        return {x: ((n + 0.5) * 100) / L.cap, rot: [-6, 4, -3, 6][n]};
    }
    /** An item's size in the box: as tall as the opening allows, never wider than its share. */
    const insideSize = (r) => Math.min(r.height, r.width / L.cap) * 0.94;

    /** Item id lands as the n-th in box b. `b.count` counts landed and incoming items. */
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
        boxEls = new Map();
        els.boxes.style.setProperty('--k', L.open);
        st.slots.forEach((slot, k) => {
            const cell = document.createElement('div');
            cell.className = 'cell';
            cell.dataset.slot = k;
            if (slot) {
                const b = boxEl(slot);
                slot.ids.forEach((id, n) => putInBox(b, id, false, n));
                b.count = slot.ids.length;
                boxEls.set(slot.box, b);
                cell.appendChild(b);
            }
            els.boxes.appendChild(cell);
        });
    }

    function renderTray() {
        els.tray.innerHTML = '<div class="wells"></div><div class="tray-items"></div>';
        const wells = els.tray.querySelector('.wells');
        for (let k = 0; k < st.cap; k++) wells.insertAdjacentHTML('beforeend', `<span class="well${k >= E.TRAY ? ' extra' : ''}"></span>`);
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
    function layoutTray(animate) {
        if (!els.tray.querySelector('.wells') || !trayView.length) return;
        const base = els.tray.querySelector('.tray-items').getBoundingClientRect();
        trayView.forEach((t, k) => {
            if (!t.el) return;
            const r = wellRect(k);
            t.el.style.transition = animate && !REDUCED ? '' : 'none';
            t.el.style.width = `${r.width}px`;
            t.el.style.height = `${r.height}px`;
            t.el.style.transform = `translate(${r.left - base.left}px, ${r.top - base.top}px)`;
        });
    }
    function paintTray() {
        const used = trayView.length, cap = st.cap;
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

    /** Flies a sprite on an arc from one screen rect to another, turning upright; resolves on landing. */
    function fly(cat, sp, from, to, {rot = 0, dur = 430, lift = 0.32} = {}) {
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
        if (REDUCED) { el.remove(); return Promise.resolve(); }
        const anim = el.animate(frames, {duration: dur, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards'});
        return anim.finished.then(() => el.remove(), () => el.remove());
    }

    /** A floor item's rect on screen, upright, without its baked shadow margin. */
    const itemRect = (id) => itemEls[id].getBoundingClientRect();

    function landRect(b, n) {
        const r = b.querySelector('.inside').getBoundingClientRect();
        const spot = insideSpot(Math.min(n, L.cap - 1));
        const size = insideSize(r);
        return new DOMRect(r.left + (r.width * spot.x) / 100 - size / 2, r.bottom - size, size, size);
    }

    // --- playing a tap ------------------------------------------------------------------

    function act(id) {
        if (ended || !st || st.over || moving) return;
        Sound.unlock();
        const ev = E.tap(st, id);
        if (!ev) { nudge(id); return; }
        actions.push({t: 'tap', id});
        persist();
        // Credit at once: a restart or a level picked while the win still plays must not lose it.
        if (st.over === 'won') credit();
        clearHint();
        coachStep();
        renderPowers();
        const g = gen;
        const closes = ev.some((e) => e.t === 'close');
        // Straight into a box already on screen: no need to wait for anything.
        if (!closes && ev[0].t === 'box' && boxEls.has(ev[0].box)) { play(ev, g); return; }
        // Anything else waits for box changes before it (a box still to slide in, a tray about
        // to empty); a tap that closes a box holds back what comes after it.
        if (lock) itemEls[id].classList.add('picked');
        // A playback that throws must not stall the ones queued behind it.
        const run = after.then(() => (g === gen ? play(ev, g) : null)).catch((err) => console.error(err));
        if (closes) {
            lock++;
            after = run.then(() => { if (g === gen) lock--; });
        }
    }

    async function play(ev, g) {
        const first = ev[0], id = first.id, it = L.items[id];
        const el = itemEls[id];
        const from = itemRect(id);
        el.classList.add('gone');
        el.classList.remove('picked');
        updateCovered();
        Sound.pop();
        if (first.t === 'box') {
            const b = boxEls.get(first.box);
            const n = b.count++;
            const done = fly(it.cat, it.sp, from, landRect(b, n), {rot: it.rot}).then(() => {
                if (g !== gen) return;
                putInBox(b, id, true, n);
                Sound.land();
            });
            landing[first.slot] = Promise.all([landing[first.slot], done]);
            const rest = ev.slice(1);
            if (rest.length) {
                await landing[first.slot];
                if (g === gen) await structure(rest, g);
            }
        } else {
            const entry = {id, el: null};
            let landed;
            entry.landed = new Promise((r) => { landed = r; });
            trayView.push(entry);
            paintTray();
            await fly(it.cat, it.sp, from, wellRect(first.at), {rot: it.rot, dur: 380, lift: 0.2});
            if (g !== gen) return;
            entry.el = trayItem(id);
            landed();
            layoutTray(false);
            Sound.tray();
            if (!REDUCED) entry.el.firstChild.animate([{transform: 'scale(1.2, .8)'}, {transform: 'scale(.94, 1.06)'}, {transform: 'none'}], {duration: 240, easing: 'ease-out'});
            // Extra slot may have taken the item in while it flew.
            if (st.over === 'lost') lose();
        }
    }

    /** A box closing, its successor sliding in, the tray emptying into it; repeated while boxes fill. */
    async function structure(ev, g) {
        for (let i = 0; i < ev.length; i++) {
            const e = ev[i];
            if (g !== gen) return;
            if (e.t === 'close') await closeBox(e.box, g);
            else if (e.t === 'open') {
                const flushes = [];
                while (ev[i + 1] && ev[i + 1].t === 'flush') flushes.push(ev[++i]);
                await openBox(e.slot, e.box);
                if (flushes.length) await Promise.all(flushes.map((f, k) => fromTray(f, k * 60, g)));
                compactTray();
            } else if (e.t === 'won') await win(g);
        }
        paintShelf();
    }

    /** The lid snaps shut, then the box leaves for the shelf; resolves when the lid is down. */
    async function closeBox(q, g) {
        const b = boxEls.get(q);
        if (!b) return;
        Sound.chime();
        b.classList.add('closed');
        await sleep(ms(230));
        if (g !== gen) return;
        boxEls.delete(q);
        toShelf(b, q);
    }

    /** A closed box shrinks on its way to its place on the shelf and lands with a bounce. */
    async function toShelf(b, q) {
        const mini = els.shelf.querySelector(`[data-q="${q}"]`);
        const from = b.getBoundingClientRect(), to = mini.getBoundingClientRect();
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
        if (!REDUCED) mini.animate([{transform: 'translateY(-6px) scale(1.25)'}, {transform: 'translateY(2px) scale(.92, 1.08)'}, {transform: 'none'}], {duration: 340, easing: 'cubic-bezier(.3,1.6,.5,1)'});
    }

    async function openBox(k, q) {
        const slot = st.slots[k] && st.slots[k].box === q ? st.slots[k] : {box: q, cat: L.queue[q], ids: []};
        const b = boxEl({box: q, cat: slot.cat});
        boxEls.set(q, b);
        const cell = els.boxes.children[k];
        cell.querySelectorAll('.crate').forEach((old) => old.remove());
        cell.appendChild(b);
        paintShelf();
        Sound.slide();
        if (!REDUCED) await b.animate([{transform: 'translateX(120%) rotate(8deg)', opacity: 0}, {transform: 'translateX(-6%) rotate(-2deg)', opacity: 1, offset: 0.7}, {transform: 'none', opacity: 1}],
            {duration: 320, easing: 'cubic-bezier(.3,.8,.4,1)'}).finished.catch(() => {});
    }

    async function fromTray(f, delay, g) {
        const k = trayView.findIndex((t) => t.id === f.id);
        if (k < 0) return;
        const [entry] = trayView.splice(k, 1);
        await entry.landed;
        await sleep(ms(delay));
        if (g !== gen) return;
        const b = boxEls.get(f.box);
        if (!b || !entry.el) return;
        const it = L.items[f.id];
        const from = entry.el.getBoundingClientRect();
        entry.el.remove();
        const n = b.count++;
        await fly(it.cat, it.sp, from, landRect(b, n), {dur: 380, lift: 0.25});
        if (g !== gen) return;
        putInBox(b, f.id, true, n);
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

    // --- input ------------------------------------------------------------------------

    /** The item under a point on the floor: the top one there, or a free one close by. */
    function itemAt(cx, cy) {
        const r = els.floor.getBoundingClientRect();
        const lx = (cx - r.left - view.x) / view.k, ly = (cy - r.top - view.y) / view.k;
        const [x, y] = view.t ? [ly, lx] : [lx, ly];
        let top = null, freeNear = null;
        for (const it of L.items) {
            if (st.gone[it.id]) continue;
            const dx = it.x - x, dy = it.y - y, d2 = dx * dx + dy * dy;
            if (d2 < (it.s * 0.44) ** 2 && (!top || it.z > top.z)) top = it;
            if (E.isFree(st, it.id) && d2 < (it.s * 0.52) ** 2 && (!freeNear || it.z > freeNear.z)) freeNear = it;
        }
        if (top && !E.isFree(st, top.id) && freeNear) return freeNear;
        return top || freeNear;
    }

    els.floor.addEventListener('pointerdown', (e) => {
        if (e.button > 0 || !els.end.hidden) return;
        const it = itemAt(e.clientX, e.clientY);
        if (it) act(it.id);
    });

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
        const layer = document.createElement('div');
        layer.className = 'shot-items';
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
        const el = itemEls[id];
        if (el && !REDUCED) el.firstChild.animate([{transform: 'translateY(-40px) scale(1.2)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 360, easing: 'cubic-bezier(.3,1.4,.5,1)'});
    }

    function extraSlot() {
        if (st.cap > E.TRAY || lock) return;
        store.items.slot--;
        E.addSlot(st);
        actions.push({t: 'slot'});
        persist();
        const wasLost = ended && !st.over;
        if (wasLost) { ended = false; hideEnd(); }
        const wells = els.tray.querySelector('.wells');
        wells.insertAdjacentHTML('beforeend', '<span class="well extra"></span>');
        if (!REDUCED) wells.lastElementChild.animate([{transform: 'scale(0)'}, {transform: 'scale(1.15)'}, {transform: 'none'}], {duration: 380, easing: 'cubic-bezier(.3,1.5,.5,1)'});
        layoutTray(true);
        paintTray();
        renderPowers();
        toast('+1 slot');
    }

    let hintTimer = 0;
    function showHint() {
        if (lock || ended) return;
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
        els.floor.querySelectorAll('.finger').forEach((f) => f.remove());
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
        els.floor.appendChild(f);
        itemEls[id].classList.add('ring');
    }

    // The first visit: a ghost thumb shows the first two taps, nothing else.
    function coach() {
        if (store.coached || L.mode !== 'track' || L.n !== 1 || actions.length >= 2 || st.over) return;
        const m = E.moves(st);
        const g = gen;
        if (m.length) setTimeout(() => { if (g === gen && !store.coached && !st.over && st.taps < 2 && !lock && E.isFree(st, m[0])) pointAt(m[0], 'coach'); }, REDUCED ? 0 : 900);
    }
    function coachStep() {
        if (store.coached) return;
        if (L.mode === 'track' && L.n === 1 && actions.filter((a) => a.t === 'tap').length >= 2) { store.coached = true; save(); return; }
        setTimeout(() => { if (!ended && !lock) coach(); }, 450);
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

    // Keys: U undo, H hint, R restart, L levels, ? rules, Enter takes the end button.
    document.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'Escape') { closeSheet(); return; }
        if (!els.sheet.hidden) return;
        if ((e.key === 'Enter' || e.key === ' ') && !els.end.hidden) { e.preventDefault(); const g = els.result.querySelector('.go') || els.end.querySelector('.go'); if (g) g.click(); return; }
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
    // Test hook: the engine state and a way to tap by id (used by the screenshot script).
    window.__neat = {state: () => st, level: () => L, tap: (id) => act(id), busy: () => lock !== 0};
})();
