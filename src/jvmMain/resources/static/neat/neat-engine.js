/**
 * Neatly: rules, level generator and solver. No DOM, no Math.random: a level is its
 * number, so every phone gets the same room. Integers only in generation.
 *
 * A level is a pile of items on a W x H floor, each with a layer `z`. An item is free
 * when nothing above it hides a fair part of it, judged on the sprites' real shapes
 * (`neat-shapes.js`). Boxes come from a queue, `open` at a time, each taking `cap` items
 * of one category. A tapped item goes to the open box of its category, else to the tray;
 * one item more than the tray holds loses the level. A full box closes, the next one in
 * the queue opens in its place and pulls its category out of the tray. Every board is
 * built from a winning order, so it is always solvable from the start (`npm run
 * check:neat` proves it with the solver).
 */
(function (root) {
    'use strict';

    const W = 1000, H = 1000;
    const TRAY = 5;
    const SLOT_MAX = TRAY + 1;
    const TRACK = 100;
    const CATS = ['books', 'dishes', 'toys', 'clothes', 'plants', 'tools', 'stationery', 'bath', 'food', 'shoes'];
    const C = Object.fromEntries(CATS.map((c, i) => [c, i]));
    const SPRITES = 8;
    // Each room lists its categories, most at home first.
    const ROOMS = [
        {key: 'bedroom', name: 'Bedroom', levels: 12, cats: ['clothes', 'books', 'shoes', 'toys', 'plants', 'stationery', 'bath']},
        {key: 'kitchen', name: 'Kitchen', levels: 13, cats: ['dishes', 'food', 'plants', 'tools', 'books', 'bath', 'stationery']},
        {key: 'study', name: 'Study', levels: 12, cats: ['books', 'stationery', 'dishes', 'plants', 'tools', 'food', 'toys']},
        {key: 'bathroom', name: 'Bathroom', levels: 13, cats: ['bath', 'clothes', 'plants', 'shoes', 'toys', 'books', 'dishes']},
        {key: 'kids', name: 'Kids room', levels: 12, cats: ['toys', 'clothes', 'books', 'stationery', 'shoes', 'food', 'bath']},
        {key: 'garage', name: 'Garage', levels: 13, cats: ['tools', 'shoes', 'toys', 'plants', 'food', 'books', 'clothes']},
        {key: 'shed', name: 'Garden shed', levels: 12, cats: ['plants', 'tools', 'shoes', 'food', 'dishes', 'clothes', 'toys']},
        {key: 'attic', name: 'Attic', levels: 13, cats: ['books', 'toys', 'clothes', 'dishes', 'shoes', 'tools', 'stationery']},
    ];

    // --- shapes ---------------------------------------------------------------------------

    // Each sprite's opaque cells on a SHAPE x SHAPE grid over its square (`neat-shapes.js`).
    const SHAPES = root.NeatShapes || (typeof require === 'function' ? require('./neat-shapes.js') : null);
    const SHAPE = SHAPES.size;
    const SPRITE_SHAPES = SHAPES.masks.map((b64) => {
        const raw = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
        const bits = new Uint8Array(SHAPE * SHAPE), cells = [];
        for (let k = 0; k < bits.length; k++) {
            if (!((raw.charCodeAt(k >> 3) >> (k & 7)) & 1)) continue;
            bits[k] = 1;
            cells.push(k % SHAPE, (k / SHAPE) | 0);
        }
        return {bits, cells: Int16Array.from(cells), n: cells.length / 2};
    });
    const shapeOf = (it) => SPRITE_SHAPES[it.cat * SPRITES + it.sp];

    // sin of 0 to 90 degrees in 1/16384ths: rotation without float maths.
    const SIN = [0, 286, 572, 857, 1143, 1428, 1713, 1997, 2280, 2563, 2845, 3126, 3406, 3686, 3964, 4240, 4516, 4790, 5063, 5334,
        5604, 5872, 6138, 6402, 6664, 6924, 7182, 7438, 7692, 7943, 8192, 8438, 8682, 8923, 9162, 9397, 9630, 9860, 10087, 10311,
        10531, 10749, 10963, 11174, 11381, 11585, 11786, 11982, 12176, 12365, 12551, 12733, 12911, 13085, 13255, 13421, 13583, 13741,
        13894, 14044, 14189, 14330, 14466, 14598, 14726, 14849, 14968, 15082, 15191, 15296, 15396, 15491, 15582, 15668, 15749, 15826,
        15897, 15964, 16026, 16083, 16135, 16182, 16225, 16262, 16294, 16322, 16344, 16362, 16374, 16382, 16384];
    function sinDeg(d) {
        d = ((d % 360) + 360) % 360;
        return d <= 90 ? SIN[d] : d <= 180 ? SIN[180 - d] : d <= 270 ? -SIN[d - 180] : -SIN[360 - d];
    }
    const cosDeg = (d) => sinDeg(d + 90);

    /** Is floor point (x, y) on an opaque part of the item? Rotation and size as drawn (CSS rotate about the centre). */
    function contains(it, x, y) {
        // Far points out first: keeps the products below inside 32 bits.
        if (Math.abs(x - it.x) > it.s || Math.abs(y - it.y) > it.s) return false;
        const N = SHAPE, sn = sinDeg(it.rot), cs = cosDeg(it.rot);
        const dx = Math.round((x - it.x) * 2 * N), dy = Math.round((y - it.y) * 2 * N);
        const ax = (dx * cs + dy * sn) >> 14, ay = (dy * cs - dx * sn) >> 14;
        const i = Math.floor((ax + N * it.s) / (2 * it.s)), j = Math.floor((ay + N * it.s) / (2 * it.s));
        return i >= 0 && j >= 0 && i < N && j < N && shapeOf(it).bits[j * N + i] === 1;
    }

    /**
     * How many of b's opaque cells a's opaque cells hide (a lying above b), or, with `mark`,
     * only cells not marked yet, marking them. Cell centres of b go to the floor and into a's grid.
     */
    function hides(a, b, mark) {
        const dx0 = a.x - b.x, dy0 = a.y - b.y, reach = ((a.s + b.s) * 181) >> 8;
        if (dx0 * dx0 + dy0 * dy0 >= reach * reach) return 0;
        const N = SHAPE, sb = shapeOf(b), bitsA = shapeOf(a).bits;
        const snB = sinDeg(b.rot), csB = cosDeg(b.rot), snA = sinDeg(a.rot), csA = cosDeg(a.rot);
        // Everything in floor units times 2N, so cell centres stay integers.
        const ox = (b.x - a.x) * 2 * N, oy = (b.y - a.y) * 2 * N;
        let hit = 0;
        for (let c = 0; c < sb.n; c++) {
            if (mark && mark[c]) continue;
            const lx = (2 * sb.cells[2 * c] + 1 - N) * b.s, ly = (2 * sb.cells[2 * c + 1] + 1 - N) * b.s;
            const wx = ox + ((lx * csB - ly * snB) >> 14), wy = oy + ((lx * snB + ly * csB) >> 14);
            const ax = (wx * csA + wy * snA) >> 14, ay = (wy * csA - wx * snA) >> 14;
            const i = Math.floor((ax + N * a.s) / (2 * a.s)), j = Math.floor((ay + N * a.s) / (2 * a.s));
            if (i < 0 || j < 0 || i >= N || j >= N || !bitsA[j * N + i]) continue;
            hit++;
            if (mark) mark[c] = 1;
        }
        return hit;
    }

    // A covers B when it hides at least COVER percent of B; less is a touch, and B stays free.
    // Boards keep every pair out of the band between TOUCH and CLEAR, so an item either plainly
    // lies on another or plainly does not, whatever the screen.
    const COVER = 8, TOUCH = 3, CLEAR = 14;
    const covers = (a, b) => a.z > b.z && hides(a, b) * 100 >= COVER * shapeOf(b).n;

    /** mulberry32: a seeded stream of 32 bit integers; `int(n)` is uniform in [0, n). */
    function rng(seed) {
        let a = seed >>> 0;
        const next = () => {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return (t ^ (t >>> 14)) >>> 0;
        };
        return {next, int: (n) => next() % n};
    }
    const hash = (n, salt) => Math.imul((n + 1) ^ Math.imul(salt, 0x9E3779B1), 0x85EBCA6B) ^ 0x5BD1E995;

    /** Which room a track level sits in, and its place in that room (1 based). */
    function roomOf(n) {
        let first = 1;
        for (let r = 0; r < ROOMS.length; r++) {
            if (n < first + ROOMS[r].levels) return {room: r, index: n - first + 1, first};
            first += ROOMS[r].levels;
        }
        return {room: ROOMS.length - 1, index: ROOMS[ROOMS.length - 1].levels, first: first - ROOMS[ROOMS.length - 1].levels};
    }

    /**
     * The knobs of a level, t from 0 (level 1) to 1000 (level 100), in thousandths.
     * items: how many; cap: per box; one: chance in 1000 of a single open box (else two);
     * cats: categories; detour/par: how often and how deep the winning order parks items in
     * the tray; pile: how often an item lands on another; deep: how often on one of the
     * latest, which builds stacks; peek: the share of every item (percent) left in sight.
     */
    function knobs(t) {
        const cap = t >= 450 ? 4 : 3;
        const items = 21 + Math.floor(24 * t / 1000);
        return {
            cap,
            items: items - (items % cap),
            one: t < 120 ? 0 : 250 + Math.floor(550 * (t - 120) / 880),
            cats: t < 10 ? 3 : t < 255 ? 4 : t < 600 ? 5 : t < 850 ? 6 : 7,
            detour: 80 + Math.floor(520 * t / 1000),
            par: 1 + Math.floor((2 * t + 400) / 1000),
            pile: 550 + Math.floor(400 * t / 1000),
            deep: 150 + Math.floor(600 * t / 1000),
            peek: 45 - Math.floor(15 * t / 1000),
        };
    }

    // The board each track level uses out of a few drawn from its seed, picked by the
    // calibration bot so difficulty climbs smoothly. Written by `node tools/neat-check.mjs --tune`.
    const PICK = 'w055jsl8l22l91djc927knfp2gghiyelmabkqv6020lbt392v0cyq4vfi8bbdx46ep7iu4v11lxuuxmrpfh9baeu14e0u2hwk62j';

    function level(n) {
        n = Math.max(1, Math.min(TRACK, n | 0));
        return variant(n, PICK ? parseInt(PICK[n - 1], 36) : 0);
    }

    /** Track level n drawn with another seed: the boards calibration chooses from. */
    function variant(n, v) {
        const {room, index} = roomOf(n);
        const t = Math.floor((n - 1) * 1000 / (TRACK - 1));
        return build(hash(n * 64 + v, 7), room, knobs(t), {mode: 'track', n, index, variant: v});
    }

    /** Endless rooms cycle through the house at the top of the track's difficulty. */
    function endless(n) {
        n = Math.max(1, n | 0);
        const r = rng(hash(n, 31));
        const t = 820 + r.int(181);
        return build(hash(n, 53), (n - 1) % ROOMS.length, knobs(t), {mode: 'endless', n, index: n});
    }

    // --- building a board ----------------------------------------------------------------

    function build(seed, roomIndex, k0, meta) {
        const r = rng(seed);
        const room = ROOMS[roomIndex];
        const open = k0.one && r.int(1000) < k0.one ? 1 : 2;
        // A single open box is the harder board: it mixes fewer kinds.
        const k = {...k0, open, cats: open === 1 ? (k0.cats >= 7 ? 4 : 3) : k0.cats};
        const cats = room.cats.slice(0, Math.min(k.cats, room.cats.length)).map((c) => C[c]);
        const boxes = k.items / k.cap;
        // Boxes per category, as even as the count allows; the room's own categories get the extras.
        const per = cats.map((_, i) => Math.floor(boxes / cats.length) + (i < boxes % cats.length ? 1 : 0));
        const queue = order(r, cats, per, k.open);
        const plan = route(r, queue, k);
        const items = plan.cats.map((cat, id) => ({id, cat, sp: 0, x: 0, y: 0, s: 0, rot: 0, z: 0}));
        // Sprites first: where an item may lie depends on its shape.
        dress(rng(seed ^ 0x5A17E), items);
        place(r, items, k);
        const L = {...meta, room: roomIndex, roomKey: room.key, roomName: room.name, cap: k.cap, open: k.open, tray: TRAY, queue, items, cats};
        prepare(L);
        // The par: the deepest tray the winning order needed.
        const st = start(L);
        for (const id of plan.ids) tap(st, id);
        L.par = st.peak;
        L.solution = plan.ids;
        return L;
    }

    /** A level's fingerprint (FNV-1a over its queue, every item and who covers whom): saves and the check's golden use it. */
    function stamp(L) {
        let h = 0x811C9DC5;
        const mix = (v) => { h = Math.imul(h ^ (v & 0xFFFF), 0x01000193); h = Math.imul(h ^ (v >>> 16), 0x01000193); };
        L.queue.forEach((c) => mix(c + 1));
        for (const it of L.items) { mix(it.x); mix(it.y); mix(it.s); mix(it.rot + 50); mix(it.z); mix(it.cat); mix(it.sp); }
        L.under.forEach((u) => { mix(u.length); u.forEach(mix); });
        return (h >>> 0).toString(36);
    }

    /** The box queue: each category's boxes spread out, so a box rarely has to wait for its kind to close. */
    function order(r, cats, per, open) {
        const left = per.slice();
        const q = [];
        const total = per.reduce((a, b) => a + b, 0);
        for (let i = 0; i < total; i++) {
            const recent = q.slice(Math.max(0, q.length - open + 1));
            let pick = -1, best = -1;
            for (let c = 0; c < cats.length; c++) {
                if (!left[c]) continue;
                // Weighted by what is left, so no category bunches up at the end.
                const w = left[c] * 8 + r.int(9) - (recent.includes(cats[c]) ? 1000 : 0);
                if (w > best) { best = w; pick = c; }
            }
            q.push(cats[pick]);
            left[pick]--;
        }
        return q;
    }

    /**
     * The winning order: categories in the order they are taken. Mostly an open box's
     * category, sometimes (detour) one whose box is still to come, which then waits in
     * the tray, never more than `par` deep. Played on the real rules.
     */
    function route(r, queue, k) {
        const left = new Map();
        queue.forEach((c) => left.set(c, (left.get(c) || 0) + k.cap));
        const L = {cap: k.cap, open: k.open, tray: TRAY, queue, items: []};
        const st = {L, gone: [], above: [], slots: [], opened: [], tray: [], cap: TRAY, peak: 0, over: null, closed: 0};
        openFirst(st);
        const cats = [];
        while (st.closed < queue.length) {
            const open = st.slots.filter((s) => s && s.fill < k.cap).map((s) => s.cat);
            const inTray = (c) => st.tray.filter((id) => L.items[id].cat === c).length;
            // Categories whose boxes are not open, with items still to take.
            const later = [...left.keys()].filter((c) => left.get(c) > 0 && !st.slots.some((s) => s && s.cat === c));
            let cat;
            if (later.length && st.tray.length < k.par && r.int(1000) < k.detour) {
                // Never park more of a category than its next box takes.
                const fits = later.filter((c) => inTray(c) < k.cap);
                cat = fits.length ? fits[r.int(fits.length)] : null;
            }
            if (cat == null) {
                const can = open.filter((c) => left.get(c) > 0);
                cat = can.length ? can[r.int(can.length)] : later[r.int(later.length)];
            }
            left.set(cat, left.get(cat) - 1);
            const id = L.items.length;
            L.items.push({cat});
            st.gone.push(0);
            st.above.push(0);
            cats.push(cat);
            tap(st, id);
            if (st.over === 'lost') throw new Error('route lost');
        }
        return {cats, ids: cats.map((_, i) => i), par: st.peak};
    }

    /**
     * Where each item lies. Placed bottom up (last taken first), each one either on top of
     * what is there (pile; on one of the latest few when deep, which stacks them) or
     * anywhere, and only where every item below keeps `peek` percent of itself in sight, so
     * a buried item always shows what it is, and each one it overlaps it plainly covers or
     * plainly only touches.
     */
    function place(r, items, k) {
        const n = items.length;
        const placed = [];
        // Per placed item: which of its cells something above hides, and how many.
        const hid = new Map();
        const fair = (a, b) => { const pct = Math.floor(hides(a, b) * 100 / shapeOf(b).n); return pct < TOUCH || pct >= CLEAR; };
        const keeps = (a, b) => { const h = hid.get(b); return (h.n + hides(a, b, h.mark.slice())) * 100 <= (100 - k.peek) * shapeOf(b).n; };
        for (let i = n - 1; i >= 0; i--) {
            const it = items[i];
            it.z = n - i;
            let ok = false;
            for (let tries = 0; tries < 80 && !ok; tries++) {
                it.s = 200 + 2 * r.int(21);
                it.rot = r.int(51) - 25;
                const half = it.s >> 1;
                if (placed.length && r.int(1000) < k.pile) {
                    const pool = r.int(1000) < k.deep ? Math.min(3, placed.length) : placed.length;
                    const o = placed[placed.length - 1 - r.int(pool)];
                    const dx = r.int(2 * it.s + 1) - it.s, dy = r.int(2 * it.s + 1) - it.s;
                    const d2 = dx * dx + dy * dy, near = Math.floor(it.s * 30 / 100), far = Math.floor(it.s * 80 / 100);
                    if (d2 < near * near || d2 > far * far) continue;
                    it.x = o.x + dx; it.y = o.y + dy;
                } else {
                    it.x = half + r.int(W - it.s); it.y = half + r.int(H - it.s);
                }
                if (it.x < half || it.x > W - half || it.y < half || it.y > H - half) continue;
                ok = placed.every((p) => fair(it, p) && keeps(it, p));
            }
            if (!ok) {
                // Nowhere on the pile: the spot of a coarse sweep that hides least of what lies below, clear of the band.
                let best = -1;
                for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) {
                    const half = it.s >> 1;
                    const at = {...it, x: half + Math.floor((W - it.s) * gx / 7), y: half + Math.floor((H - it.s) * gy / 7)};
                    let lost = 0;
                    for (const p of placed) lost += hides(at, p, hid.get(p).mark.slice()) + (fair(at, p) && keeps(at, p) ? 0 : 100000);
                    if (best < 0 || lost < best) { best = lost; it.x = at.x; it.y = at.y; }
                }
            }
            for (const p of placed) { const h = hid.get(p); h.n += hides(it, p, h.mark); }
            hid.set(it, {mark: new Uint8Array(shapeOf(it).n), n: 0});
            placed.push(it);
        }
        return items;
    }

    /**
     * Which picture each item wears: per category a shuffled run through all its sprites,
     * so a level shows as many different items as it can. A stream of its own, so the art
     * can grow without moving a single board.
     */
    function dress(r, items) {
        const runs = new Map();
        for (const it of items) {
            if (!runs.has(it.cat)) {
                const order = Array.from({length: SPRITES}, (_, k) => k);
                for (let k = SPRITES - 1; k > 0; k--) { const j = r.int(k + 1); [order[k], order[j]] = [order[j], order[k]]; }
                runs.set(it.cat, {order, next: 0});
            }
            const run = runs.get(it.cat);
            it.sp = run.order[run.next++ % SPRITES];
        }
    }

    /** Who lies on whom: `under[i]` are the items i covers, `over[i]` how many cover i. */
    function prepare(L) {
        const n = L.items.length;
        L.under = L.items.map(() => []);
        L.over = new Array(n).fill(0);
        for (let a = 0; a < n; a++) {
            for (let b = 0; b < n; b++) {
                if (a === b || !covers(L.items[a], L.items[b])) continue;
                L.under[a].push(b);
                L.over[b]++;
            }
        }
    }

    // --- playing --------------------------------------------------------------------------

    function openFirst(st) {
        st.slots = new Array(st.L.open).fill(null);
        st.opened = new Array(st.L.queue.length).fill(0);
        settle(st, []);
    }

    function start(L) {
        const st = {L, gone: new Array(L.items.length).fill(0), above: L.over.slice(), slots: [], opened: [], tray: [],
            cap: L.tray, peak: 0, over: null, closed: 0, taps: 0};
        openFirst(st);
        return st;
    }

    /** The box an empty slot gets: the first waiting one whose kind is not open already, or -1. */
    function nextBox(st) {
        const q = st.L.queue;
        for (let b = 0; b < q.length; b++) if (!st.opened[b] && !st.slots.some((s) => s && s.cat === q[b])) return b;
        return -1;
    }

    const isFree = (st, id) => !st.gone[id] && st.above[id] === 0;
    const free = (st) => st.L.items.filter((it) => isFree(st, it.id)).map((it) => it.id);
    const slotFor = (st, cat) => st.slots.findIndex((s) => s && s.cat === cat && s.fill < st.L.cap);

    /**
     * Takes a free item. Returns what happened, in order, for the screen to play:
     *   box {id, slot}  tray {id, at}  close {slot, box}  open {slot, box}
     *   flush {id, slot, from}  lost  won
     * or null when the item cannot be taken.
     */
    function tap(st, id) {
        if (st.over || !(id >= 0 && id < st.L.items.length) || !isFree(st, id)) return null;
        const L = st.L, cat = L.items[id].cat, ev = [];
        st.gone[id] = 1;
        st.taps = (st.taps || 0) + 1;
        if (L.under) for (const j of L.under[id]) st.above[j]--;
        const k = slotFor(st, cat);
        if (k >= 0) {
            st.slots[k].fill++;
            st.slots[k].ids.push(id);
            ev.push({t: 'box', id, slot: k, box: st.slots[k].box});
            settle(st, ev);
        } else {
            st.tray.push(id);
            ev.push({t: 'tray', id, at: st.tray.length - 1});
            st.peak = Math.max(st.peak, Math.min(st.tray.length, st.cap));
            if (st.tray.length > st.cap) { st.over = 'lost'; ev.push({t: 'lost'}); }
        }
        return ev;
    }

    /**
     * Closes full boxes and fills empty slots, each with the first waiting box of a kind not
     * open yet (never two open boxes of one kind; a slot waits when only open kinds are left),
     * emptying the tray into it. Repeats while that fills a box again.
     */
    function settle(st, ev) {
        const L = st.L;
        for (let changed = true; changed;) {
            changed = false;
            for (let k = 0; k < st.slots.length; k++) {
                const b = st.slots[k];
                if (!b || b.fill < L.cap) continue;
                ev.push({t: 'close', slot: k, box: b.box});
                st.closed++;
                st.slots[k] = null;
                changed = true;
            }
            for (let k = 0; k < st.slots.length; k++) {
                if (st.slots[k]) continue;
                const q = nextBox(st);
                if (q < 0) break;
                const nb = {box: q, cat: L.queue[q], fill: 0, ids: []};
                st.opened[q] = 1;
                st.slots[k] = nb;
                ev.push({t: 'open', slot: k, box: q});
                for (let i = 0; i < st.tray.length && nb.fill < L.cap;) {
                    const id = st.tray[i];
                    if (L.items[id].cat === nb.cat) { st.tray.splice(i, 1); nb.fill++; nb.ids.push(id); ev.push({t: 'flush', id, slot: k, box: q, from: i}); } else i++;
                }
                changed = true;
            }
        }
        if (st.closed === L.queue.length && !st.over) { st.over = 'won'; ev.push({t: 'won'}); }
    }

    /** The Extra slot power-up: one more tray slot; an item that overflowed fits again. */
    function addSlot(st) {
        if (st.cap >= SLOT_MAX || st.over === 'won') return false;
        st.cap++;
        if (st.over === 'lost' && st.tray.length <= st.cap) st.over = null;
        return true;
    }

    /** A board after these actions: {t: 'tap', id} or {t: 'slot'}. Undo is a replay. */
    function replay(L, actions) {
        const st = start(L);
        for (const a of actions) {
            if (a.t === 'tap') tap(st, a.id);
            else if (a.t === 'slot') addSlot(st);
        }
        return st;
    }

    function clone(st) {
        return {L: st.L, gone: st.gone.slice(), above: st.above.slice(), slots: st.slots.map((s) => s && {...s, ids: s.ids.slice()}), opened: st.opened.slice(),
            tray: st.tray.slice(), cap: st.cap, peak: st.peak, over: st.over, closed: st.closed, taps: st.taps};
    }

    // --- solving --------------------------------------------------------------------------

    /**
     * Free items in the order worth trying: into a box first, then the soonest box's category.
     * Eager: while anything fits a box, only boxing is tried (it costs no tray and only uncovers).
     */
    function moves(st, eager) {
        const L = st.L;
        const ids = free(st);
        const soon = (cat) => { for (let q = 0; q < L.queue.length; q++) if (!st.opened[q] && L.queue[q] === cat) return q; return 1e6; };
        const uncovers = (id) => L.under[id].reduce((n, j) => n + (st.above[j] === 1 && !st.gone[j] ? 1 : 0), 0);
        const boxed = [], parked = [];
        for (const id of ids) {
            const k = slotFor(st, L.items[id].cat);
            if (k >= 0) boxed.push({id, score: (st.slots[k].fill + 1 === L.cap ? 100 : 0) + uncovers(id)});
            else if (st.tray.length < st.cap) parked.push({id, score: -soon(L.items[id].cat) * 10 + uncovers(id)});
        }
        boxed.sort((a, b) => b.score - a.score || a.id - b.id);
        if (eager && boxed.length) return boxed.map((m) => m.id);
        parked.sort((a, b) => b.score - a.score || a.id - b.id);
        // Parking two items of one category that uncover nothing is the same move twice.
        const seen = new Set();
        const out = boxed.map((m) => m.id);
        for (const m of parked) {
            const key = `${L.items[m.id].cat}:${L.under[m.id].join(',')}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(m.id);
        }
        return out;
    }

    function keyOf(st) {
        let k = '';
        for (let i = 0; i < st.gone.length; i += 30) {
            let v = 0;
            for (let j = i; j < Math.min(i + 30, st.gone.length); j++) v = v * 2 + st.gone[j];
            k += v.toString(36) + '.';
        }
        return `${k}|${st.tray.slice().sort((a, b) => a - b).join(',')}|${st.slots.map((s) => (s ? `${s.box}:${s.fill}` : '-')).join(',')}|${st.opened.join('')}|${st.cap}`;
    }

    /**
     * A winning list of taps from this state, or null (none, or the budget ran out first).
     * Eager search first (almost always enough, and fast), then every move with what is left.
     */
    function solve(st0, budget = 200000) {
        const first = search(st0, budget >> 2, true);
        if (first.taps) return first;
        const full = search(st0, budget - first.nodes, false);
        return {...full, nodes: full.nodes + first.nodes};
    }

    function search(st0, budget, eager) {
        const memo = new Set();
        const path = [];
        let nodes = 0, out = false;
        function rec(st) {
            if (st.over === 'won') return true;
            if (st.over) return false;
            if (++nodes > budget) { out = true; return false; }
            const key = keyOf(st);
            if (memo.has(key)) return false;
            memo.add(key);
            for (const id of moves(st, eager)) {
                const c = clone(st);
                tap(c, id);
                path.push(id);
                if (rec(c)) return true;
                path.pop();
                if (out) return false;
            }
            return false;
        }
        const ok = rec(clone(st0));
        return ok ? {taps: path.slice(), nodes} : {taps: null, nodes, exhausted: out};
    }

    /** The Hint: the first tap of a win from here, else the best looking tap. */
    function hint(st) {
        if (st.over) return -1;
        const s = solve(st, 25000);
        if (s.taps && s.taps.length) return s.taps[0];
        const m = moves(st);
        return m.length ? m[0] : (free(st)[0] ?? -1);
    }

    /** Stars from the deepest the tray got, against the winning order's own. */
    const stars = (L, peak) => (peak <= L.par ? 3 : peak <= L.par + 2 ? 2 : 1);

    const api = {stamp, contains, hides, W, H, TRAY, SLOT_MAX, TRACK, CATS, SPRITES, ROOMS, roomOf, knobs, level, variant, endless, start, tap, addSlot, replay,
        clone, free, isFree, slotFor, solve, hint, moves, stars, rng};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.NeatEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
