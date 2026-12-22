// Neatly: every level is seeded and solvable from the start, the rules keep their promises
// (tray overflow loses, a box pulls its items out of the tray, Undo and Extra slot), covering
// follows the sprites' shapes, and difficulty climbs across the 100 track levels, measured by
// two careless bots: one taps any free item, one taps what fits a box when it sees one.
//   npm run check:neat                    check
//   node tools/neat-check.mjs --tune      pick each level's board for the curve, write PICK
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';

import {createHash} from 'node:crypto';
import {availableParallelism} from 'node:os';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
const require = createRequire(import.meta.url);
const PATH = new URL('../src/jvmMain/resources/static/neat/neat-engine.js', import.meta.url).pathname;
const E = require(PATH);
const SHAPES = new URL('../src/jvmMain/resources/static/neat/neat-shapes.js', import.meta.url).pathname;
const TUNE = process.argv.includes('--tune');
const NO_TIMING = !!process.env.NO_TIMING;
// Fingerprint of all 100 track boards. A generator, rules or PICK change moves it: if the move is
// meant, run --tune (it writes PICK) and paste the new value here, knowing every saved board resets.
const GOLDEN = '6eddd50f87a8';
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
 * The curves, as loss rates: hard from the start. Random tapping loses at least 60 percent of
 * level 1, 85 percent by level 20 and nearly always after that (a floor: more is fine). The casual
 * player sets the grade: loses about half of level 1, climbing to over 75 percent late.
 */
const floorR = (n) => (n <= 20 ? 0.6 + 0.25 * (n - 1) / 19 : Math.min(0.97, 0.85 + 0.12 * (n - 20) / 10));
const targetC = (n) => 0.5 + 0.35 * ((n - 1) / 99) ** 0.8;
const misfit = (n, r, c) => 2 * Math.max(0, floorR(n) - r) + Math.abs(c - targetC(n));

/** What the bots say about some levels, spread over worker threads: each worker takes the next level free. */
async function spread(job, levels) {
    const out = new Map(), left = levels.slice().reverse();
    const lanes = Math.max(1, Math.min(8, availableParallelism() - 2));
    await Promise.all(Array.from({length: lanes}, () => new Promise((done, fail) => {
        const w = new Worker(new URL(import.meta.url), {workerData: {job}});
        const next = () => { if (left.length) w.postMessage(left.pop()); else { w.terminate(); done(); } };
        w.on('message', ({n, res}) => { out.set(n, res); next(); });
        w.on('error', fail);
        next();
    })));
    return levels.map((n) => out.get(n));
}
const JOBS = {
    /** The candidate board nearest the curve. */
    tune(n) {
        let best = 0, err = 9;
        for (let v = 0; v < VARIANTS; v++) {
            const L = E.variant(n, v);
            if (!E.solve(E.start(L), 50000).taps) continue;
            const e = misfit(n, lossRate(L, random), lossRate(L, casual));
            if (e < err - 1e-9) { err = e; best = v; }
        }
        return best;
    },
    /** Covering against what the eye sees: the least of an item in sight, pairs in the unclear band, hit tests that disagree. */
    shapes(n) {
        const L = E.level(n), S = require(SHAPES);
        let worst = 1, disagree = 0, unclear = 0;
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
        // How deep the piles are: the longest run of items lying on each other, and in how many
        // places of the room (400 apart) one runs five deep or more.
        const layer = L.items.map(() => 1), deep = [];
        for (const it of L.items.slice().sort((a, b) => a.z - b.z)) {
            L.items.forEach((o) => { if (L.under[it.id].includes(o.id)) layer[it.id] = Math.max(layer[it.id], layer[o.id] + 1); });
            if (layer[it.id] >= 5 && deep.every((x) => Math.abs(x - it.x) > 400)) deep.push(it.x);
        }
        return {worst, disagree, unclear, layers: Math.max(...layer), deep: deep.length};
    },
    /** Every bot's loss rate, and random games that ever show two open boxes of a kind. */
    grade(n) {
        const L = E.level(n);
        const twin = (st) => { const c = st.slots.filter(Boolean).map((b) => b.cat); return new Set(c).size !== c.length; };
        let twins = 0;
        for (let g = 0; g < 12; g++) {
            const st = E.start(L), r = E.rng(n * 977 + g);
            let bad = twin(st);
            while (!st.over && !bad) { const f = E.free(st); E.tap(st, f[r.int(f.length)]); bad = twin(st); }
            if (bad) twins++;
        }
        return {r: lossRate(L, random), c: lossRate(L, casual), twins};
    },
};
if (!isMainThread) {
    parentPort.on('message', (n) => parentPort.postMessage({n, res: JOBS[workerData.job](n)}));
} else await main();

async function main() {
const TRACK = Array.from({length: E.TRACK}, (_, k) => k + 1);
if (TUNE) {
    const pick = (await spread('tune', TRACK)).map((v) => v.toString(36)).join('');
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
{
    const golden = createHash('sha256').update(Array.from({length: E.TRACK}, (_, k) => E.stamp(E.level(k + 1))).join(',')).digest('hex').slice(0, 12);
    check(golden === GOLDEN, `the 100 boards match the golden fingerprint (${golden})`);
}

// --- covering follows what the eye sees ----------------------------------------------------
{
    const S = require(SHAPES);
    const solid = S.masks.map((m) => [...Buffer.from(m, 'base64')].reduce((n, byte) => { for (; byte; byte &= byte - 1) n++; return n; }, 0));
    check(S.masks.length === E.CATS.length * E.SPRITES && solid.every((n) => n > S.size * S.size / 8),
        `every sprite has a baked shape (${S.masks.length}, the thinnest ${Math.min(...solid)} of ${S.size * S.size} cells)`);
    // Every item shows at least 30 percent of itself at the start; each overlapping pair plainly
    // covers (14 percent or more) or plainly only touches (under 3); hit tests agree with covering.
    const seen = await spread('shapes', TRACK);
    const worst = Math.min(...seen.map((x) => x.worst)), sum = (k) => seen.reduce((n, x) => n + x[k], 0);
    const disagree = sum('disagree'), unclear = sum('unclear');
    check(!unclear, `an item either plainly lies on another or plainly does not${unclear ? ` (${unclear} pairs in between)` : ''}`);
    check(worst >= 0.3, `every item shows at least 30 percent of itself from the start (the least ${(worst * 100).toFixed(0)})`);
    const late = seen.slice(69), most = Math.max(...seen.map((x) => x.layers));
    check(most <= 12 && late.every((x) => x.deep >= 3), `piles run up to ${most} layers deep, and from level 70 at least ${Math.min(...late.map((x) => x.deep))} piles run 5 deep or more`);
    check(!disagree, `a tap finds the same shape the covering rule uses${disagree ? ` (${disagree} levels disagree)` : ''}`);
}

// --- every level: well formed, the same every time, solvable from the start -----------------
const grades = await spread('grade', TRACK);
const randomLoss = grades.map((g) => g.r), casualLoss = grades.map((g) => g.c);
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
    if (!fits || !inside || L.items.length < 150 || L.items.length > 300 || (n >= 70 && L.items.length < 250)) malformed.push(n);
    // The board's own winning order, then the solver on its own.
    const own = E.start(L);
    L.solution.forEach((id) => E.tap(own, id));
    const t0 = performance.now();
    const s = E.solve(E.start(L), 200000);
    slow = Math.max(slow, performance.now() - t0);
    if (own.over !== 'won' || !s.taps) unsolved.push(n);
}
check(!rebuilt.length, `every level is the same board every time${rebuilt.length ? `; not ${rebuilt.join(', ')}` : ''}`);
check(!malformed.length, `every level has 150 to 300 items on the floor (250 and more from level 70), a box for every item${malformed.length ? `; not ${malformed.join(', ')}` : ''}`);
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
    const under = TRACK.filter((n) => randomLoss[n - 1] < floorR(n) - 0.05);
    check(!under.length, `random tapping loses 60 percent of level 1, 85 by level 20, nearly always after (level 1 ${randomLoss[0].toFixed(2)}, the least from 20 on ${Math.min(...randomLoss.slice(19)).toFixed(2)})${under.length ? `; not ${under.join(', ')}` : ''}`);
    const first = mean(casualLoss.slice(0, 5)), late = mean(casualLoss.slice(79));
    check(casualLoss[0] >= 0.4 && casualLoss[0] <= 0.6 && first >= 0.4 && first <= 0.62, `tapping whatever fits loses about half the games from the start (level 1 ${casualLoss[0].toFixed(2)}, levels 1 to 5 ${first.toFixed(2)})`);
    check(late >= 0.75 && late <= 0.92, `and over 75 percent late (levels 80 to 100 ${late.toFixed(2)})`);
    check(cT.every((c, k) => k === 0 || c >= cT[k - 1] - 0.03), 'every ten levels are at least as hard as the ten before');
    const off = TRACK.filter((n) => misfit(n, randomLoss[n - 1], casualLoss[n - 1]) > 0.2);
    check(off.length <= 4, `levels stay near the curve (${off.length} off by more than 0.2${off.length ? `: ${off.join(', ')}` : ''})`);
    const kinds = TRACK.map((n) => E.level(n).cats.length);
    check(Math.min(...kinds) >= 9, `every board mixes ${Math.min(...kinds)} to ${Math.max(...kinds)} categories`);
}

// --- never two open boxes of one kind, whatever the player does ----------------------------
{
    const twins = grades.reduce((n, g) => n + g.twins, 0), games = E.TRACK * 12;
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
    for (const n of [20, 50, 70, 80, 90, 95, 100]) for (let g = 0; g < 3; g++) {
        const L = E.level(n);
        const st = E.start(L), r = E.rng(n + g * 131);
        for (let step = 0; !st.over; step++) {
            const t0 = performance.now();
            const h = E.hint(st);
            worst = Math.max(worst, performance.now() - t0);
            if (step % 5 === 0 && E.solve(st, 5000).taps) {
                const c = E.clone(st);
                E.tap(c, h);
                tried++;
                if (c.over === 'won' || E.solve(c, 20000).taps) kept++;
            }
            const f = E.free(st), fit = f.filter((id) => E.slotFor(st, L.items[id].cat) >= 0);
            E.tap(st, fit.length ? fit[r.int(fit.length)] : f[r.int(f.length)]);
        }
    }
    check(tried > 0 && kept === tried, `the Hint never leads into a dead end (${kept} of ${tried})`);
    const t0 = performance.now();
    for (let n = 1; n <= 100; n++) E.start(E.level(n));
    const build = (performance.now() - t0) / 100;
    const fast = build < 60 && worst < 50;
    if (NO_TIMING) console.log(`     a board builds in ${build.toFixed(1)} ms, the slowest hint took ${worst.toFixed(0)} ms`);
    else check(fast, `a board builds in ${build.toFixed(1)} ms, the slowest hint took ${worst.toFixed(0)} ms`);
}

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nEvery room can be tidied');
}
