// Neatly: every level is seeded and solvable from the start, the rules keep their promises
// (tray overflow loses, a box pulls its items out of the tray, Undo and Extra slot), covering
// follows the sprites' shapes, and difficulty climbs across the 100 track levels, measured by
// two careless bots: one taps any free item, one taps what fits a box when it sees one.
//   npm run check:neat                    check
//   node tools/neat-check.mjs --tune      pick each level's board for the curve, write PICK
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';

import {createHash} from 'node:crypto';
const require = createRequire(import.meta.url);
const PATH = new URL('../src/jvmMain/resources/static/neat/neat-engine.js', import.meta.url).pathname;
const E = require(PATH);
const TUNE = process.argv.includes('--tune');
const NO_TIMING = !!process.env.NO_TIMING;
// Fingerprint of all 100 track boards. A generator, rules or PICK change moves it: if the move is
// meant, run --tune (it writes PICK) and paste the new value here, knowing every saved board resets.
const GOLDEN = '522c9ffbf55c';
const RUNS = 48;
const VARIANTS = 36;

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

/** A random tapper: any free item. */
function random(L, seed) {
    const r = E.rng(seed), st = E.start(L);
    while (!st.over) { const f = E.free(st); E.tap(st, f[r.int(f.length)]); }
    return st.over === 'won';
}
/** A casual player: any item that fits an open box, else any free item. */
function casual(L, seed) {
    const r = E.rng(seed), st = E.start(L);
    while (!st.over) {
        const f = E.free(st);
        const fit = f.filter((id) => E.slotFor(st, L.items[id].cat) >= 0);
        E.tap(st, fit.length ? fit[r.int(fit.length)] : f[r.int(f.length)]);
    }
    return st.over === 'won';
}
const lossRate = (L, bot) => { let l = 0; for (let k = 0; k < RUNS; k++) if (!bot(L, k * 7919 + L.n * 31 + 1)) l++; return l / RUNS; };

/**
 * The curves, as loss rates. Random tapping loses a tenth of the first five levels, about half
 * by level 30 and most of them from 80. Late on, where random tapping always loses, the casual
 * player sets the grade: never loses the first five, a tenth by 30, about two thirds at the end.
 */
const targetR = (n) => (n <= 5 ? 0.1 : 0.1 + 0.8 * ((n - 5) / 95) ** 0.6);
const targetC = (n) => (n <= 5 ? 0 : 0.7 * ((n - 5) / 95) ** 1.3);
const misfit = (n, r, c) => Math.abs(r - targetR(n)) + 0.6 * Math.abs(c - targetC(n));

if (TUNE) {
    let pick = '';
    for (let n = 1; n <= E.TRACK; n++) {
        let best = 0, err = 9;
        for (let v = 0; v < VARIANTS; v++) {
            const L = E.variant(n, v);
            if (!E.solve(E.start(L), 50000).taps) continue;
            const e = misfit(n, lossRate(L, random), lossRate(L, casual));
            if (e < err - 1e-9) { err = e; best = v; }
        }
        pick += best.toString(36);
        if (n % 10 === 0) console.log(`tuned to level ${n}`);
    }
    const src = readFileSync(PATH, 'utf8').replace(/const PICK = '[0-9a-z]*';/, `const PICK = '${pick}';`);
    writeFileSync(PATH, src);
    console.log(`PICK written: ${pick}`);
    process.exit(0);
}

// --- the engine stays integer and seeded -----------------------------------------------
const src = readFileSync(PATH, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const banned = ['Math.random', 'Math.sin', 'Math.cos', 'Math.pow', 'Math.hypot', 'Math.sqrt', 'Math.atan', '**', 'Date.'].filter((w) => src.includes(w));
check(!banned.length, `the engine uses no float maths, clocks or randomness${banned.length ? `: ${banned.join(', ')}` : ''}`);
const pickSrc = /const PICK = '([0-9a-z]*)';/.exec(readFileSync(PATH, 'utf8'));
check(pickSrc && pickSrc[1].length === E.TRACK, `every track level has a calibrated board (${pickSrc ? pickSrc[1].length : 0} of ${E.TRACK})`);
check(E.ROOMS.reduce((a, r) => a + r.levels, 0) === E.TRACK, `the ${E.ROOMS.length} rooms hold the ${E.TRACK} levels`);
if (!TUNE) {
    const golden = createHash('sha256').update(Array.from({length: E.TRACK}, (_, k) => E.stamp(E.level(k + 1))).join(',')).digest('hex').slice(0, 12);
    check(golden === GOLDEN, `the 100 boards match the golden fingerprint (${golden})`);
}

// --- covering follows what the eye sees ----------------------------------------------------
{
    const S = require(new URL('../src/jvmMain/resources/static/neat/neat-shapes.js', import.meta.url).pathname);
    const solid = S.masks.map((m) => [...Buffer.from(m, 'base64')].reduce((n, byte) => { for (; byte; byte &= byte - 1) n++; return n; }, 0));
    check(S.masks.length === E.CATS.length * E.SPRITES && solid.every((n) => n > S.size * S.size / 8),
        `every sprite has a baked shape (${S.masks.length}, the thinnest ${Math.min(...solid)} of ${S.size * S.size} cells)`);
    // Every item shows at least 30 percent of itself at the start; each overlapping pair plainly
    // covers (14 percent or more) or plainly only touches (under 3); hit tests agree with covering.
    let worst = 1, disagree = 0, unclear = 0;
    for (let n = 1; n <= E.TRACK; n++) {
        const L = E.level(n);
        for (const a of L.items) for (const b of L.items) {
            if (a.z <= b.z) continue;
            const pct = (E.hides(a, b) * 100) / E.hides(b, b);
            if (pct >= 3 && pct < 14) unclear++;
        }
        for (const b of L.items) {
            const mark = new Uint8Array(S.size * S.size);
            let hid = 0;
            for (const a of L.items) if (a.z > b.z) hid += E.hides(a, b, mark);
            worst = Math.min(worst, 1 - hid / E.hides(b, b));
        }
        // A few pairs that overlap: the shape a tap finds is the shape covering counts.
        const pairs = [];
        for (const a of L.items) for (const b of L.items) if (pairs.length < 4 && a !== b && E.hides(a, b) > 0) pairs.push([a, b]);
        for (const [a, b] of pairs) {
            const N = S.size, bits = Buffer.from(S.masks[b.cat * E.SPRITES + b.sp], 'base64');
            let inside = 0;
            const r = (b.rot * Math.PI) / 180;
            for (let q = 0; q < N * N; q++) {
                if (!((bits[q >> 3] >> (q & 7)) & 1)) continue;
                const lx = (((2 * (q % N) + 1 - N) / (2 * N)) * b.s), ly = (((2 * Math.floor(q / N) + 1 - N) / (2 * N)) * b.s);
                if (E.contains(a, b.x + lx * Math.cos(r) - ly * Math.sin(r), b.y + lx * Math.sin(r) + ly * Math.cos(r))) inside++;
            }
            if (Math.abs(inside - E.hides(a, b)) > Math.max(3, inside / 10)) disagree++;
        }
        // Far from an item is never on it, however far (no 32 bit wrap).
        const it = L.items[0];
        for (let d = 300; d <= 20000; d += 97) if (E.contains(it, it.x + d, it.y) || E.contains(it, it.x, it.y - d)) { disagree++; break; }
    }
    check(!unclear, `an item either plainly lies on another or plainly does not${unclear ? ` (${unclear} pairs in between)` : ''}`);
    check(worst >= 0.3, `every item shows at least 30 percent of itself from the start (the least ${(worst * 100).toFixed(0)})`);
    check(!disagree, `a tap finds the same shape the covering rule uses${disagree ? ` (${disagree} levels disagree)` : ''}`);
}

// --- every level: well formed, the same every time, solvable from the start -----------------
const randomLoss = [], casualLoss = [];
let unsolved = [], malformed = [], rebuilt = [], slow = 0;
for (let n = 1; n <= E.TRACK; n++) {
    const L = E.level(n);
    if (JSON.stringify(E.level(n).items) !== JSON.stringify(L.items)) rebuilt.push(n);
    const per = new Map();
    L.items.forEach((it) => per.set(it.cat, (per.get(it.cat) || 0) + 1));
    const boxes = new Map();
    L.queue.forEach((c) => boxes.set(c, (boxes.get(c) || 0) + 1));
    const fits = [...per].every(([c, k]) => k === boxes.get(c) * L.cap);
    const inside = L.items.every((it) => it.x >= it.s / 2 && it.x <= E.W - it.s / 2 && it.y >= it.s / 2 && it.y <= E.H - it.s / 2);
    if (!fits || !inside || L.items.length < 20 || L.items.length > 45) malformed.push(n);
    // The board's own winning order, then the solver on its own.
    const own = E.start(L);
    L.solution.forEach((id) => E.tap(own, id));
    const t0 = performance.now();
    const s = E.solve(E.start(L), 200000);
    slow = Math.max(slow, performance.now() - t0);
    if (own.over !== 'won' || !s.taps) unsolved.push(n);
    randomLoss.push(lossRate(L, random));
    casualLoss.push(lossRate(L, casual));
}
check(!rebuilt.length, `every level is the same board every time${rebuilt.length ? `; not ${rebuilt.join(', ')}` : ''}`);
check(!malformed.length, `every level has 20 to 45 items on the floor, a box for every item${malformed.length ? `; not ${malformed.join(', ')}` : ''}`);
check(!unsolved.length, `every track level is solvable from the start, by its own order and by the solver (slowest ${slow.toFixed(0)} ms)${unsolved.length ? `; not ${unsolved.join(', ')}` : ''}`);
{
    const bad = [];
    for (let n = 1; n <= 40; n++) { const L = E.endless(n); const s = E.solve(E.start(L), 200000); if (!s.taps) bad.push(n); }
    check(!bad.length, `endless rooms 1 to 40 are solvable${bad.length ? `; not ${bad.join(', ')}` : ''}`);
}

// --- the curve -------------------------------------------------------------------------
{
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const tens = (a) => Array.from({length: 10}, (_, k) => mean(a.slice(k * 10, k * 10 + 10)));
    const rT = tens(randomLoss), cT = tens(casualLoss);
    console.log(`     random tapper loses, by tens: ${rT.map((b) => b.toFixed(2)).join(' ')}`);
    console.log(`     casual player loses, by tens: ${cT.map((b) => b.toFixed(2)).join(' ')}`);
    console.log(`     random tapper loses levels 1 to 5: ${randomLoss.slice(0, 5).map((b) => b.toFixed(2)).join(' ')}; 26 to 35: ${mean(randomLoss.slice(25, 35)).toFixed(2)}; 80 to 100: ${mean(randomLoss.slice(79)).toFixed(2)}`);
    check(randomLoss.slice(0, 5).every((r) => r < 0.2), 'random tapping loses under a fifth of levels 1 to 5');
    check(casualLoss.slice(0, 5).every((r) => r === 0), 'the first five levels cannot be lost by tapping what fits');
    const mid = mean(randomLoss.slice(25, 35));
    check(mid >= 0.35 && mid <= 0.65, `random tapping loses about half of levels 26 to 35 (${mid.toFixed(2)})`);
    const late = mean(randomLoss.slice(79));
    check(late >= 0.75, `random tapping loses most of levels 80 to 100 (${late.toFixed(2)})`);
    const grade = rT.map((r, k) => r + cT[k]);
    check(grade.every((b, k) => k === 0 || b >= grade[k - 1] - 0.03), 'every ten levels are at least as hard as the ten before');
    const off = [];
    for (let n = 1; n <= E.TRACK; n++) if (misfit(n, randomLoss[n - 1], casualLoss[n - 1]) > 0.3) off.push(n);
    check(off.length <= 4, `levels stay near the curve (${off.length} off by more than 0.3${off.length ? `: ${off.join(', ')}` : ''})`);
    check(cT[9] >= 0.4 && cT[9] <= 0.85, `the last ten are hard but fair for a casual player (loses ${cT[9].toFixed(2)})`);
}

// --- never two open boxes of one kind, whatever the player does ----------------------------
{
    let twins = 0, games = 0;
    const twin = (st) => { const c = st.slots.filter(Boolean).map((b) => b.cat); return new Set(c).size !== c.length; };
    for (let n = 1; n <= E.TRACK; n++) {
        const L = E.level(n);
        for (let g = 0; g < 12; g++) {
            const st = E.start(L), r = E.rng(n * 977 + g);
            games++;
            if (twin(st)) { twins++; continue; }
            while (!st.over) {
                const f = E.free(st);
                E.tap(st, f[r.int(f.length)]);
                if (twin(st)) { twins++; break; }
            }
        }
    }
    check(twins === 0, `no two open boxes share a kind (${games} random games, every level)`);
}

// --- the rules ---------------------------------------------------------------------------
{
    // A tray overflow loses; Extra slot takes the item back in and play goes on.
    const L = E.level(60);
    let st = E.start(L), lost = null;
    const acts = [];
    for (let g = 0; g < 400 && !lost; g++) {
        st = E.start(L); acts.length = 0;
        const rr = E.rng(g);
        while (!st.over) { const f = E.free(st); const id = f[rr.int(f.length)]; acts.push({t: 'tap', id}); E.tap(st, id); }
        if (st.over === 'lost') lost = st;
    }
    check(lost && lost.tray.length === lost.cap + 1, 'one item more than the tray holds loses the level');
    const before = E.replay(L, acts.slice(0, -1));
    check(!before.over && before.tray.length === before.cap, 'Undo is the same board without the last tap');
    const saved = E.replay(L, acts);
    check(E.addSlot(saved) && !saved.over && saved.cap === E.TRAY + 1, 'Extra slot takes the overflowing item in and play goes on');
}
{
    // A box that opens pulls its category out of the tray.
    let pulled = false;
    for (let n = 30; n <= 100 && !pulled; n++) {
        const L = E.level(n), st = E.start(L);
        for (const id of L.solution) { const ev = E.tap(st, id); if (ev.some((e) => e.t === 'flush')) pulled = true; }
    }
    check(pulled, 'a box that opens takes its items out of the tray');
    const L = E.level(1), st = E.start(L);
    const covered = L.items.find((it) => !E.isFree(st, it.id));
    check(!covered || E.tap(st, covered.id) === null, 'a covered item cannot be taken');
}
{
    // The Hint keeps a solvable board solvable, from anywhere along a casual game.
    let kept = 0, tried = 0, worst = 0;
    for (const n of [20, 50, 80, 100]) {
        const L = E.level(n);
        const st = E.start(L), r = E.rng(n);
        for (let step = 0; step < 12 && !st.over; step++) {
            if (step % 3 === 0 && E.solve(st, 50000).taps) {
                const t0 = performance.now();
                const h = E.hint(st);
                worst = Math.max(worst, performance.now() - t0);
                const c = E.clone(st);
                E.tap(c, h);
                tried++;
                if (c.over === 'won' || E.solve(c, 50000).taps) kept++;
            }
            const f = E.free(st), fit = f.filter((id) => E.slotFor(st, L.items[id].cat) >= 0);
            E.tap(st, fit.length ? fit[r.int(fit.length)] : f[r.int(f.length)]);
        }
    }
    check(tried > 0 && kept === tried, `the Hint never leads into a dead end (${kept} of ${tried})`);
    const t0 = performance.now();
    for (let n = 1; n <= 100; n++) E.start(E.level(n));
    const build = (performance.now() - t0) / 100;
    const fast = build < 15 && worst < 150;
    if (NO_TIMING) console.log(`     a board builds in ${build.toFixed(1)} ms, the slowest hint took ${worst.toFixed(0)} ms`);
    else check(fast, `a board builds in ${build.toFixed(1)} ms, the slowest hint took ${worst.toFixed(0)} ms`);
}

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nEvery room can be tidied');
