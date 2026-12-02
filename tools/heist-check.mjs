// Heist Hop: every base vault can be cleared, a run is the same for the same taps, the
// controls keep their promises (coyote time, a buffered tap, wall jumps), the scoring rule,
// links survive a round trip and only open when their own run clears them, every bot
// match finishes, and a heist stays cheap. Run with `npm run check:heist`.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';

const require = createRequire(import.meta.url);
const PATH = '../src/jvmMain/resources/static/heist/heist-engine.js';
const E = require(PATH);
const {S, KIND} = E;
const NO_TIMING = !!process.env.NO_TIMING;
const MATCHES = +(process.env.HEIST_MATCHES || 4);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const timed = (fn) => { const t0 = performance.now(); const v = fn(); return [v, performance.now() - t0]; };

// --- the engine stays integer and seeded -------------------------------------------------
const src = readFileSync(new URL(PATH, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
const banned = ['Math.random', 'Math.sin', 'Math.cos', 'Math.pow', 'Math.hypot', 'Math.sqrt', 'Math.atan', '**'].filter((w) => src.includes(w));
check(!banned.length, `the engine uses no float maths or randomness${banned.length ? `: ${banned.join(', ')}` : ''}`);

// --- base vaults -------------------------------------------------------------------------
for (let i = 0; i < E.LAYOUTS.length; i++) {
    const L = E.LAYOUTS[i];
    const shape = L.rows.length === E.ROWS && L.rows.every((r) => r.length === E.COLS && r[0] === '#' && r[E.COLS - 1] === '#');
    const [plan, ms] = timed(() => E.planFor({layout: i, pieces: []}));
    const run = plan && E.replay(E.world({layout: i, pieces: []}), plan.taps);
    check(shape && run && run.won, `${L.name}: ${shape ? '' : 'bad shape, '}cleared in ${run ? (run.t / 60).toFixed(1) : '-'} s (${plan ? plan.taps.length : 0} taps, solved in ${ms.toFixed(0)} ms)`);
}

// --- determinism -------------------------------------------------------------------------
{
    const v = {layout: 1, pieces: [{k: KIND.SAW, c: 5, r: 9, d: 0, o: 1}, {k: KIND.CANNON, c: 8, r: 11, d: 1, o: 2}, {k: KIND.GUARD, c: 7, r: 12, d: 0, o: 3}, {k: KIND.CRUMB, c: 3, r: 7, d: 0, o: 1}]};
    const taps = [20, 70, 95, 130, 180, 230, 260, 300, 340];
    const a = E.replay(E.world(v), taps), b = E.replay(E.world(v), taps);
    check(a.t === b.t && a.status === b.status && a.cause === b.cause, 'the same taps make the same run');
    const m1 = playMatch(7), m2 = playMatch(7);
    check(JSON.stringify(m1) === JSON.stringify(m2), 'the same seed makes the same bot match');
}

// --- controls ----------------------------------------------------------------------------
{
    // A flat corridor: run right along the floor of the start.
    const W = E.world({layout: 0, pieces: []});
    const st = E.start(W);
    E.step(W, st, true);
    check(st[S.VY] < 0 && (st[S.EV] & E.EV.JUMP), 'a tap on the ground jumps that tick');
    // Coyote: walk off a ledge, tap a few ticks late.
    const ledge = (late) => {
        const s = E.start(W);
        s[S.X] = 4 * E.U; s[S.Y] = 10 * E.U; s[S.DIR] = -1; // on the slab of row 10, heading for its gap
        let off = -1;
        for (let t = 0; t < 120; t++) {
            const tap = off >= 0 && t === off + late;
            E.step(W, s, tap);
            if (tap) return (s[S.EV] & E.EV.JUMP) !== 0;
            if (off < 0 && !(s[S.FLAGS] & E.F.GROUND)) off = t + 1;
        }
        return false;
    };
    check(ledge(E.COYOTE - 2) && !ledge(E.COYOTE + 2), `a tap ${E.COYOTE - 2} ticks after running off a floor still jumps, ${E.COYOTE + 2} does not`);
    // Buffer: tap just before landing; the jump happens on the landing tick.
    const buffered = (early) => {
        const s = E.start(W);
        E.step(W, s, true);
        let t = 0;
        while (!(s[S.FLAGS] & E.F.GROUND) && t++ < 200) {
            const probe = Int32Array.from(s);
            let land = 0;
            while (!(probe[S.FLAGS] & E.F.GROUND) && land < 200) { E.step(W, probe, false); land++; }
            if (land === early) {
                E.step(W, s, true);
                for (let k = 0; k < early + 2; k++) { E.step(W, s, false); if (s[S.EV] & E.EV.JUMP) return true; }
                return false;
            }
            E.step(W, s, false);
        }
        return false;
    };
    check(buffered(3) && buffered(E.BUFFER - 1), `a tap up to ${E.BUFFER - 1} ticks before landing jumps on landing`);
    // Wall: run into the right wall in the air, cling, tap: away and up.
    const s = E.start(W);
    let wall = false, wj = false;
    for (let t = 0; t < 200 && !wj; t++) {
        const tap = t === 98 || (wall && !wj);
        E.step(W, s, tap);
        if (s[S.FLAGS] & E.F.WALL) wall = true;
        if (s[S.EV] & E.EV.WALLJUMP) wj = s[S.DIR] === -1 && s[S.VY] < 0;
    }
    check(wall && wj, 'a tap against a wall jumps off it, the other way');
    const r = E.start(W);
    for (let t = 0; t < 140; t++) E.step(W, r, false);
    check(r[S.DIR] === -1 && (r[S.FLAGS] & E.F.GROUND), 'on the ground the thief turns at a wall');
}

// --- scoring -----------------------------------------------------------------------------
{
    const mk = () => {
        const m = E.newMatch({seed: 3});
        m.phase = 'heist';
        m.pieces = [{k: KIND.SAW, c: 4, r: 8, d: 0, o: 1}, {k: KIND.SPIKES, c: 4, r: 15, d: 0, o: 2}];
        return m;
    };
    const won = (t) => ({won: true, t, cause: -1}), caught = (cause) => ({won: false, t: 99, cause});
    let m = mk(), l = E.finish(m, [won(300), won(310), won(320), won(330)]);
    check(!l.scoring && m.players.every((p) => p.gold === 0), 'everyone out: nobody scores');
    m = mk(); l = E.finish(m, [caught(0), caught(1), caught(-1), caught(0)]);
    check(!l.scoring && m.players.every((p) => p.gold === 0), 'nobody out: nobody scores, traps included');
    m = mk(); l = E.finish(m, [won(300), won(250), caught(0), caught(1)]);
    const g = m.players.map((p) => p.gold);
    check(g[0] === E.GOLD_CHEST && g[1] === E.GOLD_CHEST + E.GOLD_FIRST + E.GOLD_TRAP && g[2] === E.GOLD_TRAP && g[3] === 0,
        `some out: ${E.GOLD_CHEST} each, ${E.GOLD_FIRST} for the first, ${E.GOLD_TRAP} to a trap's owner per rival caught (${g.join(', ')})`);
    m = mk(); E.finish(m, [won(300), caught(0), caught(0), caught(0)]);
    check(m.players[0].gold === E.GOLD_CHEST && m.players[1].gold === 2 * E.GOLD_TRAP, 'one out alone: no first bonus; your own trap pays nothing for you');
    m = mk(); m.players[2].gold = E.GOAL - 5; E.finish(m, [won(300), caught(0), won(400), caught(1)]);
    check(m.over && m.winners.length === 1 && m.winners[0] === 2, 'reaching the goal ends the match');
}

// --- links -------------------------------------------------------------------------------
{
    let v = {layout: 3, pieces: []};
    for (const p of [{k: KIND.SAW, c: 5, r: 11}, {k: KIND.SPIKES, c: 4, r: 15}, {k: KIND.SPRING, c: 1, r: 9}, {k: KIND.PLANK, c: 6, r: 5}, {k: KIND.CANNON, c: 9, r: 8, d: 1}]) {
        const next = E.withPiece(v, {...p, d: p.d | 0, o: -1});
        if (!E.canPlace(v, p.k, p.c, p.r) && E.planFor(next)) v = next;
    }
    const plan = E.planFor(v);
    const code = E.encodeVault(v, plan.taps, 'Zoë');
    const dec = E.decodeVault(code);
    check(dec && dec.name === 'Zoë' && JSON.stringify(dec.vault.pieces.map(({k, c, r, d}) => [k, c, r, d])) === JSON.stringify(v.pieces.map(({k, c, r, d}) => [k, c, r, d])) && dec.taps.join() === plan.taps.join(),
        `a vault link round trips (${v.pieces.length} pieces, ${code.length} characters)`);
    check(dec && E.replay(E.world(dec.vault), dec.taps).won, 'a vault from a link is cleared by its own recorded run');
    const late = plan.taps.map((t, i) => (i === 1 ? t + 40 : t));
    check(!E.decodeVault(E.encodeVault(v, late, 'x')) && !E.decodeVault(E.encodeVault(v, [], 'x')), 'a vault whose run does not clear it does not open');
    const bad = code.slice(0, 10) + (code[10] === 'A' ? 'B' : 'A') + code.slice(11);
    check(!E.decodeVault(bad) && !E.decodeVault('') && !E.decodeVault('%%%'), 'a damaged link does not open');
    // A spike listed before the plank it stands on (a plank removed and placed again) still opens.
    let swapped = null, sp = null;
    for (let r = 2; r < E.ROWS - 2 && !sp; r++) for (let c = 1; c < E.COLS - 2 && !sp; c++) {
        const t = {layout: 2, pieces: [{k: KIND.SPIKES, c, r, d: 0, o: -1}, {k: KIND.PLANK, c, r: r + 1, d: 0, o: -1}]};
        if (E.validVault(t)) { swapped = t; sp = E.planFor(t); }
    }
    check(sp && E.decodeVault(E.encodeVault(swapped, sp.taps, 'x')), 'a vault link opens whatever order its pieces were placed in');
    check(E.settle({layout: 0, pieces: [swapped.pieces[0]]}).pieces.length === 0, 'taking a plank away takes the spikes on it too');
    const res = E.encodeResult(dec.id, {cleared: true, tries: 7, taps: plan.taps, name: 'Ari'});
    const back = E.decodeResult(res, dec);
    check(back && back.cleared && back.tries === 7 && back.name === 'Ari' && back.t === E.replay(E.world(v), plan.taps).t, 'a result link round trips and its run replays');
    const lie = E.encodeResult(dec.id, {cleared: true, tries: 1, taps: [3], name: 'Cheat'});
    check(!E.decodeResult(lie, dec), 'a claimed clear that does not replay is refused');
    check(!E.decodeResult(res, {...dec, id: dec.id ^ 1}), 'a result only opens with its own vault');
}

// --- bot matches -------------------------------------------------------------------------
function playMatch(seed, stats) {
    const m = E.newMatch({seed});
    m.players[0].skill = 1;
    while (!m.over) {
        for (const seat of E.pickOrder(m)) E.botTake(m, seat);
        for (let seat = 0; seat < m.players.length; seat++) E.botPlace(m, seat);
        if (m.phase !== 'heist') throw new Error('placing did not finish');
        const v = E.vaultOf(m), W = E.world(v), plan = E.planFor(v);
        if (!plan) throw new Error(`seed ${seed} round ${m.round}: an unbeatable vault`);
        const res = m.players.map((_, s) => E.replay(W, E.botRun(m, s, plan)));
        const last = E.finish(m, res);
        if (stats) { stats.heists++; stats.dry += last.made === 0; stats.all += last.everyone; res.forEach((r, i) => { stats.made[i] += r.won; }); stats.pieces = Math.max(stats.pieces, m.pieces.length); }
        if (!m.over) E.nextRound(m);
    }
    return {round: m.round, gold: m.players.map((p) => p.gold), winners: m.winners, pieces: m.pieces};
}
{
    const stats = {heists: 0, dry: 0, all: 0, made: [0, 0, 0, 0], pieces: 0};
    const rounds = [], wins = [0, 0, 0, 0];
    let ok = true;
    const [, ms] = timed(() => {
        for (let s = 1; s <= MATCHES; s++) {
            try {
                const r = playMatch(1000 + s, stats);
                rounds.push(r.round);
                r.winners.forEach((w) => wins[w]++);
                if (!r.winners.length || r.round > E.MAX_ROUNDS) ok = false;
            } catch (e) { console.log(`     ${e.message}`); ok = false; }
        }
    });
    const avg = rounds.reduce((a, b) => a + b, 0) / Math.max(1, rounds.length);
    check(ok, `${MATCHES} bot matches finish with a winner, every vault beatable (avg ${avg.toFixed(1)} rounds, wins ${wins.join('/')}, up to ${stats.pieces} pieces, ${(ms / MATCHES / 1000).toFixed(1)} s a match)`);
    const madePct = stats.made.map((x) => Math.round((100 * x) / stats.heists));
    check(avg >= 4 && avg <= E.MAX_ROUNDS && stats.dry < stats.heists * 0.6, `the heists are winnable and losable (made it ${madePct.join('/')}%, nobody out ${stats.dry}, everyone out ${stats.all} of ${stats.heists})`);
}

// --- performance -------------------------------------------------------------------------
{
    let v = {layout: 1, pieces: []};
    const add = [[KIND.SAW, 5, 9], [KIND.CANNON, 8, 11, 1], [KIND.CANNON, 1, 5], [KIND.GUARD, 7, 12], [KIND.GUARD, 3, 2], [KIND.CRUMB, 3, 7], [KIND.SPRING, 8, 2], [KIND.SAW, 6, 4], [KIND.SPIKES, 2, 9], [KIND.CRUMB, 6, 7]];
    for (const [k, c, r, d] of add) if (!E.canPlace(v, k, c, r)) v = E.withPiece(v, {k, c, r, d: d | 0, o: 1});
    const W = E.world(v), sts = [0, 1, 2, 3].map(() => E.start(W));
    const [, ms] = timed(() => {
        for (let n = 0; n < 50; n++) {
            for (const st of sts) E.start(W, st);
            // a thief that is out starts again, so four are always running
            for (let t = 0; t < E.LIMIT; t++) for (const st of sts) { if (st[S.STATUS]) E.start(W, st); E.step(W, st, t % 37 === 0); }
        }
    });
    const per = ms / 50;
    check(NO_TIMING || per < 40, `a full 30 s heist of four thieves in a crowded vault takes ${per.toFixed(1)} ms to simulate${NO_TIMING ? ' (not enforced)' : ''}`);
    const [, sm] = timed(() => { for (let i = 0; i < 5; i++) E.planFor(v); });
    check(NO_TIMING || sm / 5 < 600, `finding a path through it takes ${(sm / 5).toFixed(0)} ms${NO_TIMING ? ' (not enforced)' : ''}`);
}

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nHeist Hop holds together');
