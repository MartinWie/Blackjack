/**
 * Neatly: rules, level generator and solver. No DOM, no Math.random: a level is its
 * number, so every phone gets the same room. Integers only in generation.
 *
 * A level is a pile of items on a W x H floor, each with a layer `z`. An item is free
 * when nothing above it overlaps it. Boxes come from a queue, `open` at a time, each
 * taking `cap` items of one category. A tapped item goes to the leftmost open box of
 * its category, else to the tray; one item more than the tray holds loses the level.
 * A full box closes, the next one in the queue opens in its place and pulls its
 * category out of the tray. Every board is built from a winning order, so it is
 * always solvable from the start (`npm run check:neat` proves it with the solver).
 */
(function (root) {
    'use strict';

    const W = 1000, H = 1250;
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
     * items: how many; cap: per box; open: boxes at once; cats: categories;
     * detour/par: how often and how deep the winning order parks items in the tray;
     * pile: how much items heap on each other.
     */
    function knobs(t) {
        const cap = t >= 450 ? 4 : 3;
        const items = 21 + Math.floor(24 * t / 1000);
        return {
            cap,
            items: items - (items % cap),
            open: t < 45 ? 3 : 2,
            cats: 3 + Math.floor((4 * t + 500) / 1000),
            detour: 80 + Math.floor(520 * t / 1000),
            par: 1 + Math.floor((2 * t + 400) / 1000),
            pile: 450 + Math.floor(450 * t / 1000),
        };
    }

    // The board each track level uses out of a few drawn from its seed, picked by the
    // calibration bot so difficulty climbs smoothly. Written by `node tools/neat-check.mjs --tune`.
    const PICK = '0000000000000219pu02ltn3r2lvkfwbrge8bgmy6959natkqoz6634vcy46qg47csygs02h2cwjjvpcwcae096d518dyn1j8492';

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

    function build(seed, roomIndex, k, meta) {
        const r = rng(seed);
        const room = ROOMS[roomIndex];
        const cats = room.cats.slice(0, Math.min(k.cats, room.cats.length)).map((c) => C[c]);
        const boxes = k.items / k.cap;
        // Boxes per category, as even as the count allows; the room's own categories get the extras.
        const per = cats.map((_, i) => Math.floor(boxes / cats.length) + (i < boxes % cats.length ? 1 : 0));
        const queue = order(r, cats, per, k.open);
        const plan = route(r, queue, k);
        const items = place(r, plan, k);
        dress(rng(seed ^ 0x5A17E), items);
        const L = {...meta, room: roomIndex, roomKey: room.key, roomName: room.name, cap: k.cap, open: k.open, tray: TRAY, queue, items, cats};
        prepare(L);
        // The par: the deepest tray the winning order needed.
        const st = start(L);
        for (const id of plan.ids) tap(st, id);
        L.par = st.peak;
        L.solution = plan.ids;
        return L;
    }

    /** A level's fingerprint (FNV-1a over its queue and every item): saves and the check's golden use it. */
    function stamp(L) {
        let h = 0x811C9DC5;
        const mix = (v) => { h = Math.imul(h ^ (v & 0xFFFF), 0x01000193); h = Math.imul(h ^ (v >>> 16), 0x01000193); };
        L.queue.forEach((c) => mix(c + 1));
        for (const it of L.items) { mix(it.x); mix(it.y); mix(it.s); mix(it.rot + 50); mix(it.z); mix(it.cat); mix(it.sp); }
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
     * Where each item lies. Placed bottom up (last taken first), each one either on
     * top of what is there (pile) or anywhere; never right on top of another, so a
     * buried item always peeks out.
     */
    function place(r, plan, k) {
        const n = plan.cats.length;
        const out = new Array(n);
        const placed = [];
        for (let i = n - 1; i >= 0; i--) {
            const s = 210 + 2 * r.int(21);
            const half = s >> 1;
            let x = 0, y = 0, ok = false;
            for (let tries = 0; tries < 60 && !ok; tries++) {
                if (placed.length && r.int(1000) < k.pile) {
                    const o = placed[r.int(placed.length)];
                    const dx = r.int(2 * s + 1) - s, dy = r.int(2 * s + 1) - s;
                    const d2 = dx * dx + dy * dy, near = Math.floor(s * 45 / 100), far = Math.floor(s * 90 / 100);
                    if (d2 < near * near || d2 > far * far) continue;
                    x = o.x + dx; y = o.y + dy;
                } else {
                    x = half + r.int(W - s); y = half + r.int(H - s);
                }
                if (x < half || x > W - half || y < half || y > H - half) continue;
                const gap = Math.floor(s * 40 / 100);
                ok = placed.every((p) => { const ex = p.x - x, ey = p.y - y; return ex * ex + ey * ey >= gap * gap; });
            }
            if (!ok) { x = half + r.int(W - s); y = half + r.int(H - s); }
            const it = {id: i, cat: plan.cats[i], sp: 0, x, y, s, rot: r.int(51) - 25, z: n - i};
            out[i] = it;
            placed.push(it);
        }
        return out;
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

    /** Footprints overlap: the circles a little inside each picture touch. */
    function overlaps(a, b) {
        const dx = a.x - b.x, dy = a.y - b.y, reach = Math.floor((a.s + b.s) * 39 / 100);
        return dx * dx + dy * dy < reach * reach;
    }

    /** Who lies on whom: `under[i]` are the items i covers, `over[i]` how many cover i. */
    function prepare(L) {
        const n = L.items.length;
        L.under = L.items.map(() => []);
        L.over = new Array(n).fill(0);
        for (let a = 0; a < n; a++) {
            for (let b = 0; b < n; b++) {
                if (a === b || L.items[a].z <= L.items[b].z || !overlaps(L.items[a], L.items[b])) continue;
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

    /** Free items in the order worth trying: into a box first, then the soonest box's category. */
    function moves(st) {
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

    /** A winning list of taps from this state, or null (none, or the budget ran out first). */
    function solve(st0, budget = 200000) {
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
            for (const id of moves(st)) {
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

    const api = {stamp, W, H, TRAY, SLOT_MAX, TRACK, CATS, SPRITES, ROOMS, roomOf, knobs, level, variant, endless, start, tap, addSlot, replay,
        clone, free, isFree, slotFor, solve, hint, moves, stars, rng};
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.NeatEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
