// Quillby: the tables hold together, every room is passable, a run is the same for the
// same seed, the controls answer as the spec promises, a dodging bot finds the difficulty
// curve (chapter 1 with the starting gear some of the time, chapter 5 never fresh, a greedy
// campaign clears all five in a sensible number of runs, harder chapter by chapter), a
// casual bot that never reads bullets still gets well into chapter 1, and a room full of
// bullets stays cheap to simulate. Run with `npm run check:quill`.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const E = require('../src/jvmMain/resources/static/quill/quill-engine.js');

const HW = E.ROOM_W / 2, HH = E.ROOM_H / 2, W = E.ROOM_W, H = E.ROOM_H;

// --- the bot ---------------------------------------------------------------------------
//
// Each tick it weighs standing still against running one of 16 ways for the next 0.6 s:
// bullets it would meet, bodies and the line of a charge, walls. Like a thumb, it notices a
// bullet a moment after it appears, keeps an eye on the dozen nearest, changes its mind ten
// times a second and points a little off the way it meant. It stands to shoot whenever
// standing is safe, closes in when it cannot see anything to shoot, and walks out through
// the gate once a room is clear.

const NDIR = 16, K = 8, DT = 0.075, REACT = +(process.env.QUILL_REACT || 0.2), EVERY = +(process.env.QUILL_EVERY || 3), ATTN = +(process.env.QUILL_ATTN || 12),
    SLIP = +(process.env.QUILL_SLIP || 0.25);
const DX = new Float64Array(NDIR + 1), DZ = new Float64Array(NDIR + 1);
for (let i = 0; i < NDIR; i++) { DX[i + 1] = Math.sin((i / NDIR) * Math.PI * 2); DZ[i + 1] = Math.cos((i / NDIR) * Math.PI * 2); }
const PX = new Float64Array((NDIR + 1) * (K + 1)), PZ = new Float64Array((NDIR + 1) * (K + 1));
const COST = new Float64Array(NDIR + 1);
const MAXB = 1200;
const BX = new Float64Array(MAXB * (K + 1)), BZ = new Float64Array(MAXB * (K + 1)), BR = new Float64Array(MAXB), BLAND = new Float64Array(MAXB);
const IN = {x: 0, z: 0}, NEAR = new Float64Array(MAXB * 2);
const dist = new Int16Array(W * H), queue = new Int16Array(W * H);

function bfs(grid, from) {
    dist.fill(-1);
    if (grid[from] !== 0) return;
    let qh = 0, qt = 0;
    dist[from] = 0; queue[qt++] = from;
    while (qh < qt) {
        const c = queue[qh++], cc = c % W, cr = (c / W) | 0, d = dist[c] + 1;
        if (cc > 0 && dist[c - 1] < 0 && grid[c - 1] === 0) { dist[c - 1] = d; queue[qt++] = c - 1; }
        if (cc < W - 1 && dist[c + 1] < 0 && grid[c + 1] === 0) { dist[c + 1] = d; queue[qt++] = c + 1; }
        if (cr > 0 && dist[c - W] < 0 && grid[c - W] === 0) { dist[c - W] = d; queue[qt++] = c - W; }
        if (cr < H - 1 && dist[c + W] < 0 && grid[c + W] === 0) { dist[c + W] = d; queue[qt++] = c + W; }
    }
}
const cellOf = (x, z) => {
    const c = Math.max(0, Math.min(W - 1, Math.floor(x + HW))), r = Math.max(0, Math.min(H - 1, Math.floor(z + HH)));
    return r * W + c;
};
const walkable = (grid, x, z, r) => {
    if (x < -HW + r || x > HW - r || z < -HH + r || z > HH - r) return false;
    for (const ox of [-r, r]) for (const oz of [-r, r]) if (grid[cellOf(x + ox * 0.7, z + oz * 0.7)] !== 0) return false;
    return true;
};

/** Steps along a BFS from (tx, tz) toward it, from Quillby. */
function pathTo(run, tx, tz, mem) {
    const h = run.hero, grid = run.room.grid;
    if (E.lineClear(grid, h.x, h.z, tx, tz, 14) && E.lineClear(grid, h.x + 0.3, h.z, tx + 0.3, tz, 14) && E.lineClear(grid, h.x - 0.3, h.z, tx - 0.3, tz, 14)) {
        const dx = tx - h.x, dz = tz - h.z, l = Math.hypot(dx, dz) || 1;
        IN.x = dx / l; IN.z = dz / l; return IN;
    }
    const goal = cellOf(tx, tz);
    if (mem.pathGoal !== goal || mem.pathRoom !== run.room) { bfs(grid, goal); mem.pathDist = Int16Array.from(dist); mem.pathGoal = goal; mem.pathRoom = run.room; }
    const d = mem.pathDist, here = cellOf(h.x, h.z), c = here % W, r = (here / W) | 0;
    let best = -1, bd = d[here] < 0 ? 9999 : d[here];
    for (const [oc, or] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + oc, nr = r + or;
        if (nc < 0 || nc >= W || nr < 0 || nr >= H) continue;
        const v = d[nr * W + nc];
        if (v >= 0 && v < bd) { bd = v; best = nr * W + nc; }
    }
    const gx = best < 0 ? tx : (best % W) - HW + 0.5, gz = best < 0 ? tz : ((best / W) | 0) - HH + 0.5;
    const dx = gx - h.x, dz = gz - h.z, l = Math.hypot(dx, dz) || 1;
    IN.x = dx / l; IN.z = dz / l;
    return IN;
}

/** How far the worn weapon's shots carry (a leaf turns back). */
const reachOf = (run) => (run.base.weapon === 'leaf' ? E.gearStats('leaf', run.base.weaponLvl).range + 0.6 : run.base.weapon === 'acorn' ? 15 : 21);

/** The floor cell nearest Quillby (by walking) that sees a critter from a safe distance
 *  and within the weapon's reach. */
function vantage(run, mem) {
    const reach = reachOf(run);
    const h = run.hero, grid = run.room.grid;
    bfs(grid, cellOf(h.x, h.z));
    mem.spot = {x: h.x, z: h.z};
    mem.spotRoom = run.room;
    mem.spotT = run.time + 0.5;
    let best = Infinity;
    for (let i = 0; i < grid.length; i++) {
        if (dist[i] <= 0 || dist[i] >= best) continue;
        const x = (i % W) - HW + 0.5, z = ((i / W) | 0) - HH + 0.5;
        for (const m of run.enemies) {
            if (m.hp <= 0 || m.state === 'dying' || m.under) continue;
            const d = Math.hypot(m.x - x, m.z - z);
            if (d < 2.4 + m.radius || d > reach - 0.5 || !run.clearShot(x, z, m.x, m.z)) continue;
            best = dist[i]; mem.spot.x = x; mem.spot.z = z;
            break;
        }
    }
}

function steer(run, mem) {
    if (mem.wait > 0 && !run.room.open) { mem.wait--; return mem.held; }
    mem.wait = EVERY - 1;
    const out = decide(run, mem);
    if (out.x || out.z) {
        const a = Math.atan2(out.x, out.z) + (mem.r() - 0.5) * 2 * SLIP;
        mem.held.x = Math.sin(a); mem.held.z = Math.cos(a);
    } else { mem.held.x = 0; mem.held.z = 0; }
    return mem.held;
}

function decide(run, mem) {
    const h = run.hero, room = run.room, grid = room.grid;
    if (room.kind === 'owl' && !room.open) return pathTo(run, room.owl.x, room.owl.z, mem);
    if (room.open) {
        if (Math.abs(h.x) < 0.9 && h.z < -HH + 2) { IN.x = -h.x; IN.z = -1; return IN; }
        return pathTo(run, 0, -HH + 0.6, mem);
    }
    // Threats: the nearest bullets, where they will be at each look-ahead step.
    let nb = 0, cut = 49;
    if (run.bullets.length > ATTN) {
        let n = 0;
        for (const b of run.bullets) if (b.t >= REACT) NEAR[n++] = (b.lob ? (b.tx - h.x) ** 2 + (b.tz - h.z) ** 2 : (b.x - h.x) ** 2 + (b.z - h.z) ** 2);
        if (n > ATTN) cut = Math.min(cut, NEAR.subarray(0, n).sort()[ATTN - 1]);
    }
    for (const b of run.bullets) {
        if (b.t < REACT || nb >= MAXB) continue;
        const dx = b.x - h.x, dz = b.z - h.z;
        if ((b.lob ? (b.tx - h.x) ** 2 + (b.tz - h.z) ** 2 : dx * dx + dz * dz) > cut) continue;
        if (b.lob) {
            const land = b.life - b.t;
            if (land > K * DT + DT || (b.tx - h.x) ** 2 + (b.tz - h.z) ** 2 > 16) continue;
            BLAND[nb] = land; BR[nb] = b.r + E.HIT_R + 0.2;
            BX[nb * (K + 1)] = b.tx; BZ[nb * (K + 1)] = b.tz;
            nb++;
            continue;
        }
        if (dx * dx + dz * dz > 49) continue;
        BLAND[nb] = -1; BR[nb] = b.r + E.HIT_R + 0.22;
        for (let k = 0; k <= K; k++) { BX[nb * (K + 1) + k] = b.x + b.vx * k * DT; BZ[nb * (K + 1) + k] = b.z + b.vz * k * DT; }
        nb++;
    }
    // Where each choice takes Quillby (a blocked step ends the run of that choice).
    for (let c = 0; c <= NDIR; c++) {
        let x = h.x, z = h.z;
        PX[c * (K + 1)] = x; PZ[c * (K + 1)] = z;
        COST[c] = 0;
        for (let k = 1; k <= K; k++) {
            if (c > 0) {
                const nx = x + DX[c] * h.speed * DT, nz = z + DZ[c] * h.speed * DT;
                if (walkable(grid, nx, nz, h.radius)) { x = nx; z = nz; } else if (k === 1) COST[c] += 3;
            }
            PX[c * (K + 1) + k] = x; PZ[c * (K + 1) + k] = z;
        }
    }
    for (let c = 0; c <= NDIR; c++) {
        let cost = COST[c];
        for (let i = 0; i < nb; i++) {
            const rr = BR[i] * BR[i];
            if (BLAND[i] >= 0) {
                const k = Math.min(K, Math.max(1, Math.round(BLAND[i] / DT)));
                const dx = PX[c * (K + 1) + k] - BX[i * (K + 1)], dz = PZ[c * (K + 1) + k] - BZ[i * (K + 1)];
                if (dx * dx + dz * dz < rr) cost += 10;
                continue;
            }
            for (let k = 1; k <= K; k++) {
                const dx = PX[c * (K + 1) + k] - BX[i * (K + 1) + k], dz = PZ[c * (K + 1) + k] - BZ[i * (K + 1) + k];
                if (dx * dx + dz * dz < rr) { cost += 12 - k; break; }
            }
        }
        COST[c] = cost;
    }
    // Bodies, charges and dashes.
    let near = null, nd = Infinity, seen = false;
    const reach = reachOf(run);
    for (const m of run.enemies) {
        if (m.hp <= 0 || m.state === 'dying') continue;
        const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz);
        if (d > reach) { if (!m.under && d < nd) { nd = d; near = m; } continue; }
        if (!m.under && d < nd) { nd = d; near = m; }
        if (!m.under && !seen && run.clearShot(h.x, h.z, m.x, m.z)) seen = true;
        if (m.under || m.state === 'idle') continue;
        const lineUp = (m.state === 'windup' && (m.move === 'dash' || m.move === 'charge')) || m.state === 'dash' || m.state === 'charge';
        const ax = Math.sin(m.aim), az = Math.cos(m.aim), mx = m.state === 'dash' || m.state === 'charge' ? m.vx : 0, mz = m.state === 'dash' || m.state === 'charge' ? m.vz : 0;
        const sp = m.state === 'charge' ? m.mv.speed : 1;
        for (let c = 0; c <= NDIR; c++) {
            for (let k = 2; k <= K; k += 3) {
                const px = PX[c * (K + 1) + k], pz = PZ[c * (K + 1) + k];
                const ex = px - m.x - mx * sp * k * DT, ez = pz - m.z - mz * sp * k * DT, rr = m.radius + h.radius + 0.4;
                if (ex * ex + ez * ez < rr * rr) { COST[c] += 4 + k; break; }
            }
            if (lineUp) {
                // Off the line by the time it comes.
                const ex = PX[c * (K + 1) + K] - m.x, ez = PZ[c * (K + 1) + K] - m.z, along = ex * ax + ez * az, side = Math.abs(ex * az - ez * ax);
                if (along > -0.5 && along < 9 && side < m.radius + h.radius + 0.5) COST[c] += 7;
            }
        }
    }
    const danger = COST[0];
    // Room to move: walls and corners are traps.
    for (let c = 0; c <= NDIR; c++) {
        const px = PX[c * (K + 1) + K], pz = PZ[c * (K + 1) + K];
        const edge = Math.min(HW - Math.abs(px), HH - Math.abs(pz));
        if (edge < 1.2) COST[c] += (1.2 - edge) * 0.8;
        if (near) {
            const d = Math.hypot(near.x - px, near.z - pz) - near.radius;
            if (d < 2.6) COST[c] += (2.6 - d) * 0.5;
        }
    }
    if (danger < 0.01 && (seen || !near)) { IN.x = 0; IN.z = 0; mem.last = 0; return IN; }
    // Nothing in sight: walk to the nearest spot that sees something, still dodging.
    if (!seen && near && danger < 0.01) {
        if (!mem.spot || mem.spotRoom !== run.room || run.time > mem.spotT) vantage(run, mem);
        const p = pathTo(run, mem.spot.x, mem.spot.z, mem), px = p.x, pz = p.z;
        for (let c = 1; c <= NDIR; c++) COST[c] -= (DX[c] * px + DZ[c] * pz) * 1.5;
        COST[0] += 2;
    }
    COST[0] -= 0.6;
    if (mem.last > 0) COST[mem.last] -= 0.4;
    let best = 0;
    for (let c = 1; c <= NDIR; c++) if (COST[c] < COST[best]) best = c;
    mem.last = best;
    IN.x = DX[best]; IN.z = DZ[best];
    return IN;
}

const newMem = (seed = 1) => ({last: 0, wait: 0, held: {x: 0, z: 0}, r: E.rng(seed * 7919 + 13)});

// Shape first, then damage, then the rest; health when low.
const PRIO = ['front', 'multi', 'ricochet', 'diagonal', 'power', 'rapid', 'bolt', 'pierce', 'fire', 'crit', 'poison', 'vigor', 'side', 'leaves',
    'buddy', 'frost', 'shield', 'thirst', 'rage', 'dodge', 'swift', 'bounce', 'rear', 'magnet'];
function answer(run) {
    const p = run.pending;
    if (p.kind === 'owl') return run.owl(run.hero.hp < run.hero.maxHp * 0.6 ? 'heal' : 'skill');
    if (run.hero.hp < run.hero.maxHp * 0.45 && p.options.includes('vigor')) return run.choose('vigor');
    const pick = [...p.options].sort((a, b) => PRIO.indexOf(a) - PRIO.indexOf(b))[0];
    return run.choose(pick);
}

// --- the casual bot --------------------------------------------------------------------
//
// A player who has not learned to read bullets: runs about a third of a second in a
// direction that keeps turning, then stands most of a second to shoot, and again. It closes
// in when nothing is in sight, walks to the owl, out through an open gate, and picks skills
// as they come.

const ZERO = {x: 0, z: 0}, CIN = {x: 0, z: 0};
function casual(run, mem) {
    const h = run.hero, room = run.room;
    if ((room.kind === 'owl' && !room.open) || room.open) return decide(run, mem);
    mem.ct += E.TICK;
    if (!mem.moving) {
        if (mem.ct < mem.standT) return ZERO;
        mem.moving = true; mem.ct = 0; mem.moveT = 0.3 + mem.r() * 0.1;
        // Turn a good way from the last run; away from walls when close to one.
        let a = mem.a + (mem.r() < 0.5 ? 1 : -1) * (1.3 + mem.r() * 1.2);
        const step = h.speed * mem.moveT;
        for (let k = 0; k < 6; k++) {
            const x = h.x + Math.sin(a) * step, z = h.z + Math.cos(a) * step;
            if (walkable(room.grid, x, z, h.radius + 0.4)) break;
            a += 1.1;
        }
        mem.a = a;
        let seen = false;
        for (const m of run.enemies) if (m.hp > 0 && m.state !== 'dying' && !m.under && run.clearShot(h.x, h.z, m.x, m.z)) { seen = true; break; }
        if (seen) { CIN.x = Math.sin(a); CIN.z = Math.cos(a); } else {
            if (!mem.spot || mem.spotRoom !== run.room || run.time > mem.spotT) vantage(run, mem);
            const p = pathTo(run, mem.spot.x, mem.spot.z, mem);
            CIN.x = p.x; CIN.z = p.z;
        }
    }
    if (mem.ct < mem.moveT) return CIN;
    mem.moving = false; mem.ct = 0; mem.standT = 0.8 + mem.r() * 0.2;
    return ZERO;
}
const newCasual = (seed = 1) => ({...newMem(seed), ct: 0, moving: false, standT: 0.9, moveT: 0.35, a: 0});
function answerCasual(run, mem) {
    const p = run.pending;
    if (p.kind === 'owl') return run.owl(run.hero.hp < run.hero.maxHp * 0.6 ? 'heal' : 'skill');
    return run.choose(p.options[Math.floor(mem.r() * p.options.length)]);
}
function playCasual(opts) {
    const run = new E.Run({quiet: true, ...opts}), mem = newCasual(opts.seed);
    for (let i = 0; i < CAP && !run.over; i++) {
        if (run.pending) { answerCasual(run, mem); continue; }
        run.step(casual(run, mem));
    }
    if (!run.over) stalled.push(`casual chapter ${run.chapterIndex + 1} seed ${run.seed} stage ${run.stage}`);
    return run;
}

// A chapter run that has not ended in this long counts as lost.
const CAP = Math.round(1200 / E.TICK);
let stepCount = 0, stepMs = 0;
const stepTimes = new Float32Array(3_000_000);
function play(opts, timing = true) {
    const run = new E.Run({quiet: true, ...opts}), mem = newMem(opts.seed);
    for (let i = 0; i < CAP && !run.over; i++) {
        if (run.pending) { answer(run); continue; }
        const t = timing ? performance.now() : 0;
        const input = steer(run, mem);
        if (timing) {
            const t1 = performance.now();
            run.step(input);
            const d = performance.now() - t1;
            if (stepCount < stepTimes.length) stepTimes[stepCount] = d;
            stepMs += d; stepCount++;
            void t;
        } else run.step(input);
    }
    if (!run.over) stalled.push(`chapter ${run.chapterIndex + 1} seed ${run.seed} ${run.base.weapon} stage ${run.stage}`);
    return run;
}
// Runs that hit CAP without ending: a stuck critter or a stuck bot, never fine.
const stalled = [];

// --- the campaign ----------------------------------------------------------------------
//
// Greedy, as a player who does not read numbers: wear the best of each slot, buy whatever is
// cheapest among what is for sale and the level ups of what is worn, try the next chapter,
// and after two losses there play the last one cleared again for coins.

const WEAPON_PREF = ['acorn', 'leaf', 'burr', 'quills'], ARMOR_PREF = ['bark', 'petal', 'moss'], RING_PREF = ['ember', 'dew', 'clover', 'stone'],
    BUDDY_PREF = ['sparrow', 'bee', 'ladybug'];
// The best of each slot by the numbers the gear screen shows: damage a second for the
// weapon, health counting armour and dodge for the armour, both for the two rings.
const ehp = (st) => st.maxHp / (1 - st.armor) / (1 - st.dodge);
function wear(owned) {
    const have = (pref) => pref.filter((id) => owned[id]).map((id) => ({id, lvl: owned[id]}));
    const top = (list, score) => list.reduce((b, x) => (b == null || score(x) > score(b) ? x : b), null);
    const weapon = top(have(WEAPON_PREF), (w) => E.heroStats({weapon: w}).dps) || {id: 'quills', lvl: 1};
    const armor = top(have(ARMOR_PREF), (a) => ehp(E.heroStats({weapon, armor: a})));
    const rs = have(RING_PREF), pairs = rs.length < 2 ? [rs] : rs.flatMap((a, i) => rs.slice(i + 1).map((b) => [a, b]));
    const rings = top(pairs, (p) => { const st = E.heroStats({weapon, armor, rings: p}); return st.dps * ehp(st); }) || [];
    const buddy = have(BUDDY_PREF).sort((a, b) => b.lvl - a.lvl || BUDDY_PREF.indexOf(a.id) - BUDDY_PREF.indexOf(b.id))[0] || null;
    return {weapon, armor, rings, buddy};
}
function campaign(seed, maxRuns = 60) {
    const s = {coins: 0, owned: {quills: 1, moss: 1}, cleared: 0};
    const tries = [0, 0, 0, 0, 0], rooms = [[], [], [], [], []];
    let runs = 0, streak = 0;
    while (s.cleared < 5 && runs < maxRuns) {
        // Two losses in a row: a round of the last chapter cleared, for coins.
        const farm = streak >= 2 && s.cleared > 0, ch = farm ? s.cleared - 1 : s.cleared;
        if (farm) streak = 0;
        const lo = wear(s.owned);
        const run = play({chapter: ch, loadout: lo, seed: seed * 1000 + runs, owned: Object.keys(s.owned)});
        runs++;
        if (!farm) { tries[ch]++; rooms[ch].push(run.gained.rooms); }
        s.coins += run.gained.coins;
        for (const d of run.gained.drops) if (!s.owned[d]) s.owned[d] = 1;
        if (run.won && ch === s.cleared) { s.cleared++; streak = 0; } else if (!farm) streak++;
        for (;;) {
            const offers = [], worn = wear(s.owned);
            for (const [id, g] of Object.entries(E.GEAR)) if (!s.owned[id] && g.shop >= 0 && g.shop <= s.cleared && g.price > 0) offers.push({cost: g.price, buy: () => { s.owned[id] = 1; }});
            for (const p of [worn.weapon, worn.armor, ...worn.rings, worn.buddy]) {
                if (!p) continue;
                const c = E.levelCost(p.id, p.lvl);
                if (c != null) offers.push({cost: c, buy: () => { s.owned[p.id]++; }});
            }
            offers.sort((a, b) => a.cost - b.cost);
            if (!offers.length || offers[0].cost > s.coins) break;
            s.coins -= offers[0].cost;
            offers[0].buy();
        }
    }
    return {runs, tries, rooms, s, gear: wear(s.owned)};
}

export {steer, answer, play, playCasual, casual as casualStep, campaign, wear, newMem};

// --- the checks ------------------------------------------------------------------------

function main() {
    const started = Date.now();
    let failed = 0;
    const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
    const NO_TIMING = !!process.env.NO_TIMING;
    const timed = (ok, what) => (NO_TIMING ? console.log(`info ${what} (not a limit here)`) : check(ok, what));
    const range = (a, n) => Array.from({length: n}, (_, i) => a + i);

    // 1. Tables.
    const bad = [];
    for (const ch of E.CHAPTERS) {
        for (const k of [...ch.enemies, ...ch.mini, ch.boss]) if (!E.ENEMIES[k]) bad.push(`${ch.id}: ${k}`);
        for (const k of ch.first) if (!ch.enemies.includes(k)) bad.push(`${ch.id}: first room ${k}`);
        if (ch.enemies.length !== ch.weights.length) bad.push(`${ch.id}: weights`);
        for (const t of ch.rooms) if (!E.TEMPLATES[t]) bad.push(`${ch.id}: room ${t}`);
    }
    for (const [id, m] of Object.entries(E.ENEMIES)) {
        for (const ph of m.phases) for (const mv of ph.moves) {
            for (const pt of [mv, mv.then, mv.sub, ph.bg]) if (pt && pt.b && !(pt.b in E.BULLETS)) bad.push(`${id}: bullet ${pt.b}`);
            if (mv.p === 'summon') for (const k of mv.kinds) if (!E.ENEMIES[k]) bad.push(`${id}: summons ${k}`);
        }
    }
    for (const id of Object.keys(E.GEAR)) {
        const g = E.GEAR[id];
        for (let l = 1; l <= E.MAX_LEVEL; l++) if (!g.levels[l]) bad.push(`${id} level ${l}`);
        for (let l = 2; l <= E.MAX_LEVEL; l++) if (!E.gains(id, l)) bad.push(`${id} level ${l} adds nothing`);
        for (let l = 2; l < E.MAX_LEVEL; l++) if (!(E.levelCost(id, l - 1) < E.levelCost(id, l))) bad.push(`${id} cost ${l}`);
        if (E.levelCost(id, E.MAX_LEVEL) !== null) bad.push(`${id} levels past ${E.MAX_LEVEL}`);
        if (!g.start && g.shop < 0 && !E.CHAPTERS.some((c) => c.drop === id)) bad.push(`${id} can never be had`);
    }
    for (const [id, s] of Object.entries(E.SKILLS)) if (!(s.max >= 1 && s.w > 0)) bad.push(`skill ${id}`);
    check(!bad.length, `chapters, critters, skills and gear fit together${bad.length ? `: ${bad.join(', ')}` : ''}`);

    // 2. Rooms: every stage of every chapter over many seeds is passable, safe to enter, and
    // its critters stand on floor they can reach (or fly).
    const roomBad = [];
    let roomsMade = 0;
    for (let c = 0; c < E.CHAPTERS.length; c++) {
        for (let seed = 1; seed <= 40; seed++) {
            for (let st = 0; st < E.STAGES.length; st++) {
                const r = E.makeRoom(c, st, seed);
                roomsMade++;
                bfs(r.grid, (H - 1) * W + 5);
                if (dist[5] < 0) roomBad.push(`${c}/${seed}/${st} gate`);
                for (let i = 0; i < r.grid.length; i++) if (r.grid[i] === 0 && dist[i] < 0) { roomBad.push(`${c}/${seed}/${st} pocket`); break; }
            }
        }
        for (let seed = 1; seed <= 6; seed++) {
            const run = new E.Run({chapter: c, seed, quiet: true});
            for (let st = 0; st < E.STAGES.length; st++) {
                if (st > 0) run.enter(st);
                const h = run.hero;
                for (const m of run.enemies) {
                    const cell = cellOf(m.x, m.z);
                    if (!m.fly && run.room.grid[cell] !== 0) roomBad.push(`${c}/${seed}/${st} ${m.kind} in a wall`);
                    if (Math.hypot(m.x - h.x, m.z - h.z) < 5.5) roomBad.push(`${c}/${seed}/${st} ${m.kind} at the door`);
                }
            }
        }
    }
    check(!roomBad.length, `${roomsMade} rooms: the gate is always reachable, no cut-off pockets, critters on floor and away from the door${roomBad.length ? `: ${roomBad.slice(0, 6).join(', ')}` : ''}`);

    // 3. Controls: stopping is instant, the first volley comes about 0.12 s later, starting
    // reaches full pace within 0.08 s, and he aims at what he can see before what is nearer.
    {
        const run = new E.Run({chapter: 0, seed: 11, quiet: true});
        run.enemies.length = 0;
        const h = run.hero;
        const target = run.spawn('snail', 0, -2, 0, false);
        target.hp = target.maxHp = 1e6;
        const go = {x: 1, z: 0};
        const pos = [];
        for (let i = 0; i < 6; i++) { run.step(go); pos.push(h.x); }
        const v = pos.slice(1).map((x, i) => (x - pos[i]) / E.TICK);
        const full = h.speed, rampOk = v[1] >= full * 0.99 || v[2] >= full * 0.99;
        const x0 = h.x;
        run.step(null);
        const stopOk = h.x === x0 && !h.moving;
        let first = -1;
        for (let i = 1; i <= 10 && first < 0; i++) { run.step(null); if (run.shots.some((s) => s.kind === 'quill')) first = (i + 1) * E.TICK; }
        // A nearer snail behind a rock, a farther one in the open.
        const r2 = new E.Run({chapter: 0, seed: 11, quiet: true});
        r2.enemies.length = 0;
        r2.room.grid.fill(0);
        r2.room.grid[(H - 4) * W + 5] = E.ROCK;
        r2.hero.x = 0.5; r2.hero.z = HH - 1;
        const hidden = r2.spawn('snail', 0.5, HH - 5.5, 0, false), open = r2.spawn('snail', 4.6, HH - 7, 0, false);
        hidden.hp = open.hp = 1e6;
        r2.step(null);
        const aimOk = r2.hero.target === open.id;
        check(rampOk && stopOk && first > 0.1 && first < 0.15 && aimOk,
            `controls: full pace after ${v.findIndex((x) => x >= full * 0.99) + 1} ticks, stops dead, first quill ${(first * 1000).toFixed(0)} ms after stopping, aims at the critter in sight`);
    }

    // 4. The same seed plays the same run; quiet only drops events.
    function trace(seed, quiet, chapter = 1) {
        const run = new E.Run({chapter, seed, quiet, loadout: {weapon: {id: 'burr', lvl: 5}, armor: {id: 'bark', lvl: 5}, rings: [{id: 'ember', lvl: 5}], buddy: {id: 'sparrow', lvl: 3}}});
        const mem = newMem(seed);
        let hits = 0, d = '';
        for (let i = 0; i < 6000 && !run.over; i++) {
            if (run.pending) { answer(run); continue; }
            run.step(steer(run, mem));
            for (const e of run.events) if (e.t === 'hit') hits++;
            if (i % 600 === 0) d += `|${run.time.toFixed(3)}:${run.hero.x.toFixed(6)}:${run.hero.z.toFixed(6)}:${run.hero.hp.toFixed(4)}:${run.enemies.length}:${run.bullets.length}`;
        }
        d += `|${run.gained.coins}:${run.gained.kills}:${run.stage}:${Object.entries(run.skills).join()}`;
        for (const m of run.enemies) d += `|${m.id}:${m.kind}:${m.x.toFixed(5)}:${m.z.toFixed(5)}:${m.hp}`;
        return {d, hits};
    }
    const a = trace(7, false), b = trace(7, false), q = trace(7, true), c = trace(8, false);
    check(a.d === b.d, 'a seed plays the same run every time');
    check(a.d === q.d && q.hits === 0 && a.hits > 0, `a quiet run is the same run without hit events (${a.hits} hits loud, ${q.hits} quiet)`);
    check(a.d !== c.d, 'another seed plays another run');

    // 5. Fresh: chapter 1 with the starting gear is won some of the time, not always;
    // chapter 5 never. A won run grows into a power fantasy: many skills, many quills.
    const fresh = range(1, 48).map((seed) => play({chapter: 0, seed}));
    const won1 = fresh.filter((r) => r.won);
    const deaths = {};
    for (const r of fresh) if (!r.won) { const k = r.room.kind === 'fight' ? 'rooms' : r.room.kind; deaths[k] = (deaths[k] || 0) + 1; }
    check(won1.length >= 14 && won1.length <= 43, `chapter 1 is cleared with the starting gear some of the time but not always (${won1.length} of ${fresh.length}; ` +
        `lost in ${Object.entries(deaths).map(([k, n]) => `${k} ${n}`).join(', ')})`);
    const power = (r) => {
        const s = r.skills, k = (id) => s[id] || 0;
        const quills = (1 + k('front')) * (1 - 0.08 * k('front')) + (k('diagonal') ? 2 * k('diagonal') : 0) + 2 * k('side') + k('rear');
        return (quills * (1 + k('multi')) * (1 - 0.1 * k('multi')) * r.st.dmg) / r.st.interval / (r.base.dmg / r.base.interval);
    };
    const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
    const skills = avg(won1.map((r) => r.order.length)), mult = avg(won1.map(power));
    check(skills >= 8 && mult >= 4, `a won chapter 1 builds up: ${skills.toFixed(1)} skills and x${mult.toFixed(1)} damage a second over the start, on average`);
    // A casual player (no eye for bullets) gets well into chapter 1 on the first go: the
    // opening rooms nearly always, room 5 most times; finishing it is another matter.
    const cas = range(1, 48).map((seed) => playCasual({chapter: 0, seed}));
    const casRooms = cas.map((r) => r.gained.rooms), casWon = cas.filter((r) => r.won).length;
    const past3 = casRooms.filter((n) => n >= 3).length, reach5 = casRooms.filter((n) => n >= 4).length;
    const casDeaths = {};
    for (const r of cas) if (!r.won) { const k = r.room.kind === 'fight' ? `room ${r.room.index + 1}` : `${r.room.kind} ${r.room.index + 1}`; casDeaths[k] = (casDeaths[k] || 0) + 1; }
    check(past3 >= 40 && reach5 >= 29 && casWon <= 12, `a casual player clears chapter 1's first three rooms in ${past3} of 48, reaches room 5 in ${reach5}, wins ${casWon} ` +
        `(down in ${Object.entries(casDeaths).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${k}: ${n}`).join(', ')})`);
    const last = range(1, 8).map((seed) => play({chapter: 4, seed}));
    check(last.every((r) => !r.won), `chapter 5 is not cleared fresh (${last.filter((r) => r.won).length} of 8, rooms ${last.map((r) => r.gained.rooms).join(' ')})`);

    // 6. The campaign.
    const camps = range(1, 24).map((s) => campaign(s));
    const gearOf = (g) => `${g.weapon.id} ${g.weapon.lvl}, ${g.armor ? `${g.armor.id} ${g.armor.lvl}` : '-'}, ${g.rings.map((r) => `${r.id} ${r.lvl}`).join(' ') || '-'}, ${g.buddy ? `${g.buddy.id} ${g.buddy.lvl}` : '-'}`;
    for (const [i, cp] of camps.entries()) {
        if (i >= 4) break;
        console.log(`     campaign ${i + 1}: ${cp.s.cleared === 5 ? `all five in ${cp.runs} runs` : `stuck after ${cp.runs} runs in chapter ${cp.s.cleared + 1}`}, tries ${cp.tries.join(' ')}, ends with ${gearOf(cp.gear)}`);
    }
    const runs = camps.map((cp) => (cp.s.cleared === 5 ? cp.runs : Infinity)).sort((a, b) => a - b);
    check(runs.every((n) => n >= 12 && n <= 45), `a greedy campaign clears all five chapters in 12 to 45 runs (${camps.length} campaigns: ${runs[0]} to ${runs[runs.length - 1]}, median ${runs[runs.length >> 1]})`);
    const mean = (i) => avg(camps.map((cp) => cp.tries[i]));
    const tm = range(0, 5).map(mean);
    check(tm[0] <= 2.5 && tm.every((t, i) => i === 0 || t >= tm[i - 1] - 0.3) && tm[4] >= 5, `chapters get harder one by one (tries on average ${tm.map((x) => x.toFixed(1)).join(', ')})`);

    // 7. Every piece of gear earns its place and none is the obvious pick: at level 3 in
    // chapter 2, each wins some runs, and the weakest of a slot wins at least 40% as often
    // as the strongest.
    {
        const L = 3, base = {weapon: {id: 'quills', lvl: L}, armor: {id: 'moss', lvl: L}, rings: [{id: 'ember', lvl: L}], buddy: null};
        const slots = {weapon: WEAPON_PREF, armor: ARMOR_PREF, rings: RING_PREF, buddy: BUDDY_PREF};
        const SEEDS = range(201, 24), lines = [], weak = [];
        for (const [slot, ids] of Object.entries(slots)) {
            const wins = ids.map((id) => {
                const lo = {...base, [slot]: slot === 'rings' ? [{id, lvl: L}] : {id, lvl: L}};
                return SEEDS.filter((seed) => play({chapter: 1, seed, loadout: lo}, false).won).length;
            });
            const best = Math.max(...wins), worst = Math.min(...wins);
            lines.push(`${slot} ${ids.map((id, i) => `${id} ${wins[i]}`).join(' ')}`);
            if (worst < 2 || worst < best * 0.4) weak.push(slot);
        }
        check(!weak.length, `gear at level ${L} in chapter 2, wins of ${SEEDS.length}: ${lines.join('; ')}${weak.length ? ` (lopsided: ${weak.join(', ')})` : ''}`);
    }
    check(!stalled.length, `no run gets stuck (${stalled.length ? stalled.slice(0, 4).join('; ') : 'every run ended in a win or a loss'})`);

    const sorted = stepTimes.slice(0, Math.min(stepCount, stepTimes.length)).sort();
    const p999 = sorted[Math.floor(sorted.length * 0.999)];
    timed(p999 < 1, `a campaign step takes ${((stepMs * 1000) / stepCount).toFixed(0)} µs on average, ${p999.toFixed(2)} ms at the 99.9th percentile (${stepCount} steps)`);

    // 7. A room full of bullets and a full build: 300 enemy bullets, 14 critters, every shot skill.
    {
        const run = new E.Run({chapter: 4, seed: 5, quiet: true, loadout: {weapon: {id: 'burr', lvl: 10}, armor: {id: 'bark', lvl: 10}, rings: [{id: 'ember', lvl: 10}, {id: 'dew', lvl: 10}], buddy: {id: 'bee', lvl: 10}}});
        for (const id of ['front', 'front', 'front', 'multi', 'multi', 'diagonal', 'diagonal', 'side', 'side', 'rear', 'rear', 'pierce', 'ricochet', 'ricochet', 'bounce', 'fire', 'frost', 'poison', 'bolt', 'bolt', 'leaves', 'leaves', 'buddy', 'buddy', 'rapid', 'rapid']) run.learn(id);
        run.hero.hp = run.hero.maxHp = 1e9;
        let worst = 0, sum = 0, n = 0;
        for (let i = 0; i < 1800; i++) {
            for (const m of run.enemies) if (m.hp > 0) m.hp = m.maxHp;
            while (run.enemies.length < 14) { const k = run.enemies.length; run.spawn(['moth', 'spider', 'wasp'][k % 3], -4 + (k % 5) * 2, -6 + Math.floor(k / 5) * 2, 0, false); }
            for (let k = run.bullets.length; k < 300; k++) {
                const ang = k * 2.4 + i * 0.1;
                run.bulletAt(Math.sin(ang) * 4, Math.cos(ang) * 6, ang + 1.5, 2.5, 'dust', 1);
            }
            run.pending = null;
            const t = performance.now();
            run.step(i % 40 < 30 ? null : {x: Math.sin(i), z: Math.cos(i)});
            const d = performance.now() - t;
            if (i < 120) continue;
            worst = Math.max(worst, d); sum += d; n++;
        }
        timed(worst < 1, `300 bullets and a full build step in ${((sum * 1000) / n).toFixed(0)} µs on average, ${worst.toFixed(2)} ms at worst (${run.shots.length} quills in the air)`);
    }

    const secs = (Date.now() - started) / 1000;
    timed(secs < 90, `the whole check runs in ${secs.toFixed(1)} s`);
    if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
    console.log('\nQuillby chapters are fair');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
