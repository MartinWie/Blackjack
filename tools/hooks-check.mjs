// Hookmaw: the tables hold together, a run is the same for the same seed, a kiting bot
// finds the difficulty curve the game promises (island 1 with the starting gear most of
// the time, island 5 never fresh, a greedy campaign clears all five in a sensible number
// of runs, harder island by island), eating counts as much as gear, and a full crowd
// stays cheap to simulate. Run with `npm run check:hooks`.
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../src/jvmMain/resources/static/hooks/hooks-engine.js');

const started = Date.now();
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
// Speed limits hold on a developer's machine; a busy build server only reports them.
const NO_TIMING = !!process.env.NO_TIMING;
const timed = (ok, what) => (NO_TIMING ? console.log(`info ${what} (not a limit here)`) : check(ok, what));

// 1. Tables: every island's monsters and boss exist, every monster feeds a stat, every
// gear level exists and costs more than the one before.
const bad = [];
for (const isl of E.ISLANDS) {
    for (const k of [...isl.kinds, isl.boss]) if (!E.MONSTERS[k]) bad.push(`${isl.id}: ${k}`);
    if (isl.kinds.length !== isl.weights.length) bad.push(`${isl.id}: weights`);
    if (isl.drop && !E.GEAR[isl.drop]) bad.push(`${isl.id}: drop ${isl.drop}`);
}
for (const [id, m] of Object.entries(E.MONSTERS)) {
    if (!E.STATS.includes(m.feeds) || (m.boss && !E.STATS.includes(m.feeds2))) bad.push(`${id} feeds`);
}
for (const id of Object.keys(E.GEAR)) {
    for (let l = 1; l <= E.MAX_LEVEL; l++) if (!E.GEAR[id].levels[l]) bad.push(`${id} level ${l}`);
    for (let l = 2; l <= E.MAX_LEVEL; l++) if (!E.gains(id, l)) bad.push(`${id} level ${l} adds nothing`);
    for (let l = 2; l < E.MAX_LEVEL; l++) if (!(E.levelCost(id, l - 1) < E.levelCost(id, l))) bad.push(`${id} cost ${l}`);
    if (E.levelCost(id, E.MAX_LEVEL) !== null) bad.push(`${id} levels past ${E.MAX_LEVEL}`);
}
check(!bad.length, `islands, monsters and gear fit together${bad.length ? `: ${bad.join(', ')}` : ''}`);

// Eating: each bite helps a little less than the one before, and never nothing.
// Health per slime, averaged over the bites from n to 2n.
const g = (n) => E.growth({slime: n}).hp;
const steps = [1, 10, 100, 1000, 10000].map((n) => (g(2 * n) - g(n)) / n);
check(steps.every((d, i) => d > 0 && (i === 0 || d <= steps[i - 1])), `bites grow Maw less and less, never by nothing (${steps.map((d) => d.toFixed(2)).join(', ')} health per slime)`);
const tiers = [0, 20, 100, 1000].map((n) => E.mutations({beetle: n}).shell);
check(tiers.join() === '0,1,2,3', `a shell grows through its three tiers (${tiers.join(', ')})`);

// 2. The bot: kites away from the crowd, round the island, back from the shore; walks up
// to lone monsters so the hook and the cleaver have work; dances around a boss.
const IN = {x: 0, z: 0};
function steer(run) {
    const h = run.hero, R = E.ISLAND_R, brave = h.hp / h.maxHp;
    let fx = 0, fz = 0, near = Infinity, nx = 0, nz = 0;
    for (const m of run.monsters) {
        if (m.state === 'dying' || m.state === 'chomped' || m.state === 'hooked') continue;
        const dx = h.x - m.x, dz = h.z - m.z, d = Math.hypot(dx, dz) || 1e-3, gap = d - m.radius - h.radius;
        if (!m.boss && gap < near) { near = gap; nx = -dx / d; nz = -dz / d; }
        let w = 0;
        if (m.boss) {
            const mv = m.move, telling = m.state === 'attack' && m.mode === 1;
            if ((telling && mv && mv.kind === 'charge') || (m.state === 'attack' && m.mode === 2)) {
                // Step out of the line of a charge.
                const s = m.dx * dz - m.dz * dx > 0 ? 1 : -1;
                fx += -m.dz * s * 3; fz += m.dx * s * 3;
            } else if (telling && mv) {
                if (gap < (mv.kind === 'slam' ? mv.r - m.radius : mv.r) + 1.5) w = 6;
            } else if (gap > 1.2 && brave > 0.25) w = -4 / Math.max(1, gap);
            else if (gap < 0.8) w = 2;
        } else if (gap < 1.6) w = (m.state === 'attack' ? 2 : 1) / Math.max(0.15, gap * gap);
        else if (gap < 4) w = 0.08 / (gap * gap);
        fx += (dx / d) * w; fz += (dz / d) * w;
    }
    const r = Math.hypot(h.x, h.z) || 1e-3, pull = Math.max(0, (r - R * 0.6) / (R * 0.4));
    let x = fx - (h.z / r) * 0.35 - (h.x / r) * pull * 1.2;
    let z = fz + (h.x / r) * 0.35 - (h.z / r) * pull * 1.2;
    if (near > 2 && near < Infinity && brave > 0.4) { x += nx * 0.6; z += nz * 0.6; }
    const l = Math.hypot(x, z) || 1;
    IN.x = x / l; IN.z = z / l;
    return IN;
}

// A boss fight the bot cannot finish in this long counts as lost.
const OVERTIME = 200;
let stepCount = 0, stepMs = 0, worstStep = 0;
const stepTimes = new Float32Array(2_000_000);
function play(opts) {
    const run = new E.Run({quiet: true, ...opts}), cap = Math.round((run.duration + OVERTIME) / E.TICK);
    for (let i = 0; i < cap && !run.over; i++) {
        const t = performance.now();
        run.step(steer(run));
        const d = performance.now() - t;
        if (stepCount < stepTimes.length) stepTimes[stepCount] = d;
        stepMs += d; stepCount++;
        if (d > worstStep) worstStep = d;
    }
    return run;
}

const START = {hook: 1, weapons: [{id: 'cleaver', lvl: 1}]};
const wins = (island, loadout, eaten, seeds) => seeds.filter((seed) => play({island, loadout, eaten, seed}).won).length;
const range = (a, n) => Array.from({length: n}, (_, i) => a + i);

// 3. The same seed plays the same run; quiet only drops events.
function digest(run) {
    let s = `${run.time.toFixed(4)}|${run.hero.x}|${run.hero.z}|${run.hero.hp}|${run.gained.coins}|${run.kills}`;
    for (const m of run.monsters) s += `|${m.id}:${m.kind}:${m.x}:${m.z}:${m.hp}:${m.state}`;
    return s;
}
function trace(seed, quiet, loadout = START, island = 0) {
    const run = new E.Run({island, loadout, seed, quiet});
    let hits = 0, h = '';
    for (let i = 0; i < 4000 && !run.over; i++) {
        run.step(steer(run));
        for (const e of run.events) if (e.t === 'hit') hits++;
        if (i % 500 === 0) h += digest(run).length + ':' + digest(run).slice(-40);
    }
    return {d: digest(run) + h, hits};
}
const busy = {hook: 6, weapons: [{id: 'spit', lvl: 6}, {id: 'boomerang', lvl: 6}, {id: 'stink', lvl: 6}]};
const a = trace(7, false, busy, 2), b = trace(7, false, busy, 2), q = trace(7, true, busy, 2), c = trace(8, false, busy, 2);
check(a.d === b.d, 'a seed plays the same run every time');
check(a.d === q.d && q.hits === 0 && a.hits > 0, `a quiet run is the same run without hit events (${a.hits} hits loud, ${q.hits} quiet)`);
check(a.d !== c.d, 'another seed plays another run');

// 4. Fresh: island 1 with the starting gear is won most of the time; island 5 never.
const firstSeeds = range(1, 12);
const first = wins(0, START, {}, firstSeeds);
check(first >= 9, `island 1 is won with the starting gear most of the time (${first} of ${firstSeeds.length})`);
const lastFresh = wins(4, START, {}, range(1, 4));
check(lastFresh === 0, `island 5 is not won fresh (${lastFresh} of 4)`);
const midFresh = wins(2, START, {}, range(1, 4));
check(midFresh === 0, `island 3 is not won fresh either (${midFresh} of 4)`);

// 5. A greedy campaign: buy a weapon while a slot is free, carry the three highest, level
// the cheapest of the hook and those; always try the next island, and after two losses
// there replay the last one cleared for coins and food.
const PREF = ['slam', 'stink', 'thorns', 'boomerang', 'spit', 'cleaver'];
function campaign(seed) {
    const s = {coins: 0, eaten: {}, owned: {cleaver: 1}, hook: 1, cleared: 0};
    const tries = [0, 0, 0, 0, 0];
    let runs = 0, streak = 0;
    const equip = () => Object.entries(s.owned).sort((x, y) => y[1] - x[1] || PREF.indexOf(x[0]) - PREF.indexOf(y[0])).slice(0, E.SLOTS).map(([id, lvl]) => ({id, lvl}));
    while (s.cleared < 5 && runs < 60) {
        const farm = streak >= 2 && s.cleared > 0;
        const island = farm ? s.cleared - 1 : s.cleared;
        if (farm) streak = 0;
        const run = play({island, loadout: {hook: s.hook, weapons: equip()}, eaten: s.eaten, seed: seed * 1000 + runs, owned: Object.keys(s.owned)});
        runs++;
        if (!farm) tries[island]++;
        s.coins += run.gained.coins;
        for (const [k, n] of Object.entries(run.gained.eaten)) s.eaten[k] = (s.eaten[k] || 0) + n;
        for (const d of run.gained.drops) if (!s.owned[d]) s.owned[d] = 1;
        if (run.won && island === s.cleared) { s.cleared++; streak = 0; } else if (!farm) streak++;
        for (;;) {
            const offers = [];
            if (Object.keys(s.owned).length < E.SLOTS) {
                for (const [id, gear] of Object.entries(E.GEAR)) {
                    if (gear.kind === 'weapon' && !s.owned[id] && gear.shop <= s.cleared) offers.push({cost: E.levelCost(id, 0), buy: () => { s.owned[id] = 1; }});
                }
            }
            const hc = E.levelCost('hook', s.hook);
            if (hc != null) offers.push({cost: hc, buy: () => { s.hook++; }});
            for (const w of equip()) {
                const wc = E.levelCost(w.id, w.lvl);
                if (wc != null) offers.push({cost: wc, buy: () => { s.owned[w.id]++; }});
            }
            offers.sort((x, y) => x.cost - y.cost);
            if (!offers.length || offers[0].cost > s.coins) break;
            s.coins -= offers[0].cost;
            offers[0].buy();
        }
    }
    return {runs, tries, s, gear: {hook: s.hook, weapons: equip()}};
}

const camps = range(1, 8).map(campaign);
for (const [i, cp] of camps.entries()) {
    console.log(`     campaign ${i + 1}: ${cp.s.cleared === 5 ? `all five in ${cp.runs} runs` : `stuck after ${cp.runs} runs on island ${cp.s.cleared + 1}`}, tries per island ${cp.tries.join(', ')}, ` +
        `hook ${cp.gear.hook}, ${cp.gear.weapons.map((w) => `${w.id} ${w.lvl}`).join(', ')}`);
}
const allClear = camps.every((cp) => cp.s.cleared === 5);
const runs = camps.map((cp) => cp.runs);
check(allClear && runs.every((n) => n >= 10 && n <= 30), `a greedy campaign clears all five islands in 10 to 30 runs (${runs.join(', ')})`);
const mean = (i) => camps.reduce((sum, cp) => sum + cp.tries[i], 0) / camps.length;
const tryMeans = range(0, 5).map(mean);
// Islands 1 and 2 fall at the first go or nearly; 3 and 4 take a few; 5 is the wall.
check(tryMeans[0] <= 1.25 && tryMeans[1] <= 1.5 && tryMeans[2] >= 1.75 && tryMeans[3] >= 1.75 && tryMeans[4] >= Math.max(tryMeans[2], tryMeans[3]) && tryMeans[4] >= 3,
    `islands get harder one by one (tries on average ${tryMeans.map((x) => x.toFixed(1)).join(', ')})`);

// 6. Eating counts as much as gear: at the end of a campaign, island 4 is a sure thing;
// take away the food, or put the gear back to level 1, and it is lost either way.
const end = camps[0];
const plain = {hook: 1, weapons: end.gear.weapons.map((w) => ({id: w.id, lvl: 1}))};
const SIX = range(900, 6);
const full = wins(3, end.gear, end.s.eaten, SIX), starved = wins(3, end.gear, {}, SIX), unarmed = wins(3, plain, end.s.eaten, SIX);
check(full >= 5 && starved <= 2 && unarmed <= 2,
    `island 4 at a campaign's end needs both food and gear (${full} of 6 with both, ${starved} without the food, ${unarmed} with level 1 gear)`);
const grown = E.heroStats(end.s.eaten);
console.log(`     after the campaign Maw has ${Math.round(grown.maxHp)} health, ${Math.round(grown.armor * 100)}% armor, ` +
    `x${grown.dmg.toFixed(2)} damage, weapons x${(1 / grown.cd).toFixed(2)} as often, size x${grown.size.toFixed(2)}`);

// The very worst step is usually a garbage collection somewhere else; hold the 99.9th percentile.
const sorted = stepTimes.slice(0, Math.min(stepCount, stepTimes.length)).sort();
const p999 = sorted[Math.floor(sorted.length * 0.999)];
timed(p999 < 1, `a campaign step takes ${((stepMs * 1000) / stepCount).toFixed(0)} µs on average, ${p999.toFixed(2)} ms at the 99.9th percentile, ${worstStep.toFixed(2)} ms at worst (${stepCount} steps)`);

// 7. A full crowd: 150 monsters on top of Maw, every weapon at level 10, two loadouts.
let crowdWorst = 0, crowdSum = 0, crowdN = 0;
for (const set of [['cleaver', 'boomerang', 'spit'], ['thorns', 'stink', 'slam']]) {
    const run = new E.Run({island: 4, loadout: {hook: 10, weapons: set.map((id) => ({id, lvl: 10}))}, seed: 3});
    run.hero.hp = run.hero.maxHp = 1e9;
    for (let i = 0; i < 1500; i++) {
        for (const m of run.monsters) if (!m.boss && m.hp > 0) m.hp = m.maxHp;
        for (let k = run.monsters.length; k < E.MAX_ALIVE; k++) {
            const ang = k * 2.4 + i, R = 3 + (k % 20);
            run.spawn(['bat', 'golem', 'wisp'][k % 3], Math.sin(ang) * R, Math.cos(ang) * R);
        }
        const t = performance.now();
        run.step(steer(run));
        const d = performance.now() - t;
        if (i < 60) continue;   // let the JIT warm up
        crowdWorst = Math.max(crowdWorst, d); crowdSum += d; crowdN++;
    }
}
timed(crowdWorst < 2, `a full crowd steps in ${((crowdSum * 1000) / crowdN).toFixed(0)} µs on average, ${crowdWorst.toFixed(2)} ms at worst`);

const secs = (Date.now() - started) / 1000;
timed(secs < 60, `the whole check runs in ${secs.toFixed(1)} s`);

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nHookmaw islands are fair');
