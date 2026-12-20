// Neatly's input in a real browser: eight taps 60 ms apart are all taken, in order, each flight
// starting at its own tap (box closes and the tray never hold one back); a drag carries an item
// to its box, a drop on the floor springs it back, a covered item does not lift.
// Serves the dev twin itself; needs Playwright (from ../MarbleGame).   node tools/neat-taps.mjs
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {chromium} = require(`${process.env.HOME}/Documents/Dev/Git/MarbleGame/node_modules/playwright`);
const PORT = 8139, GAP = 60, TAPS = 8;

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const sleep = (t) => new Promise((r) => setTimeout(r, t));

const server = spawn(process.execPath, [new URL('./game-dev-server.mjs', import.meta.url).pathname], {env: {...process.env, GAME: 'neat', PORT: String(PORT)}, stdio: 'ignore'});
const browser = await chromium.launch();
try {
    await sleep(400);
    const ctx = await browser.newContext({viewport: {width: 430, height: 932}, deviceScaleFactor: 1});
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const open = async (level) => {
        await page.addInitScript((n) => {
            if (sessionStorage.getItem('neat-taps') === String(n)) return;
            sessionStorage.setItem('neat-taps', String(n));
            localStorage.setItem('neat.v1', JSON.stringify({mode: 'track', level: n, unlocked: n, endless: 1, stars: {}, items: {undo: 1, slot: 1, hint: 1}, mute: true, coached: true, game: null}));
        }, level);
        await page.goto(`http://localhost:${PORT}/neat`);
        await page.waitForFunction(() => window.__neat && window.__neat.level());
        await sleep(1500);
    };

    // --- eight fast taps ------------------------------------------------------------------
    // A level whose own first eight taps close a box, park an item in the tray and then tap
    // into the box that slid in for it, at once (that box is still on its way in on screen).
    await page.goto(`http://localhost:${PORT}/neat`);
    await page.waitForFunction(() => window.NeatEngine);
    const pick = await page.evaluate((taps) => {
        const E = window.NeatEngine;
        for (let n = 1; n <= E.TRACK; n++) {
            const L = E.level(n), st = E.start(L);
            const per = L.solution.slice(0, taps).map((id) => E.tap(st, id));
            const ev = per.flat();
            const opened = new Set(), early = per.some((e, i) => { const hit = e[0].t === 'box' && opened.has(e[0].box); e.forEach((x) => x.t === 'open' && opened.add(x.box)); return hit && i > 0; });
            if (early && ev.some((e) => e.t === 'tray') && !st.over) return {n, ids: L.solution.slice(0, taps), closes: ev.filter((e) => e.t === 'close').length, trays: ev.filter((e) => e.t === 'tray').length};
        }
        return null;
    }, TAPS);
    await open(pick.n);
    await page.evaluate(() => { window.__ups = []; addEventListener('pointerup', () => window.__ups.push(performance.now()), true); });
    const t0 = Date.now();
    for (let i = 0; i < TAPS; i++) {
        const pt = await page.evaluate((id) => window.__neat.pointFor(id), pick.ids[i]);
        if (!pt) { check(false, `item ${pick.ids[i]} can be reached on screen`); break; }
        await sleep(Math.max(0, t0 + i * GAP - Date.now()));
        await page.mouse.move(pt.x, pt.y);
        await page.mouse.down();
        await page.mouse.up();
    }
    const spread = Date.now() - t0;
    const got = await page.evaluate(() => ({ups: window.__ups, trace: window.__neat.trace(), actions: JSON.parse(localStorage.getItem('neat.v1')).game.actions}));
    const taken = got.actions.filter((a) => a.t === 'tap').map((a) => a.id);
    check(JSON.stringify(taken) === JSON.stringify(pick.ids), `${TAPS} taps ${GAP} ms apart (${spread} ms in all) on level ${pick.n} are all taken, in order (${pick.closes} box closes, ${pick.trays} into the tray, taps into a box still sliding in)`);
    const lags = got.trace.map((f, i) => f.t - got.ups[i]);
    check(got.trace.length === TAPS && got.trace.every((f, i) => f.id === pick.ids[i]) && lags.every((d) => d >= 0 && d < 20),
        `each flight starts on its own tap, never queued (lag ${lags.map((d) => d.toFixed(0)).join(' ')} ms)`);
    await sleep(2600);
    const settled = await page.evaluate(() => {
        const st = window.__neat.state();
        const open = st.slots.filter(Boolean);
        const shown = open.map((s) => document.querySelector(`.crate[data-q="${s.box}"]`));
        return {flying: document.getElementById('fly').children.length, tray: document.querySelectorAll('.tr-it').length === st.tray.length,
            boxes: open.every((s, k) => shown[k] && shown[k].querySelectorAll('.inside .sp').length === s.fill && !shown[k].classList.contains('waiting')),
            done: document.querySelectorAll('.mini.done').length === st.closed};
    });
    check(!settled.flying && settled.tray && settled.boxes && settled.done, 'then every item sits where the engine put it: boxes, tray and shelf agree');

    // --- drag ---------------------------------------------------------------------------
    await page.evaluate(() => sessionStorage.removeItem('neat-taps'));
    await open(1);
    const plan = await page.evaluate(() => {
        const st = window.__neat.state(), L = window.__neat.level(), E = window.NeatEngine;
        const free = E.free(st);
        const boxed = free.find((id) => E.slotFor(st, L.items[id].cat) >= 0);
        const covered = L.items.find((it) => !E.isFree(st, it.id) && window.__neat.pointFor(it.id));
        const cell = document.querySelectorAll('#boxes .cell')[E.slotFor(st, L.items[boxed].cat)].getBoundingClientRect();
        const other = free.find((id) => id !== boxed);
        return {boxed, at: window.__neat.pointFor(boxed), box: {x: cell.left + cell.width / 2, y: cell.top + cell.height * 0.6},
            other, otherAt: window.__neat.pointFor(other), covered: covered && covered.id, coveredAt: covered && window.__neat.pointFor(covered.id)};
    });
    const actionsNow = () => page.evaluate(() => (JSON.parse(localStorage.getItem('neat.v1')).game || {actions: []}).actions.length);
    // Dropped back on the floor: springs back, nothing taken.
    await page.mouse.move(plan.otherAt.x, plan.otherAt.y);
    await page.mouse.down();
    await page.mouse.move(plan.otherAt.x + 40, plan.otherAt.y + 30, {steps: 4});
    const lifted = await page.evaluate(() => !!document.querySelector('.dragger'));
    await page.mouse.move(plan.otherAt.x + 90, plan.otherAt.y - 60, {steps: 4});
    await page.mouse.up();
    await sleep(500);
    check(lifted && (await actionsNow()) === 0 && !(await page.evaluate(() => document.querySelector('.dragger'))), 'a dragged item follows the finger and, dropped on the floor, springs back untaken');
    // Carried to its box.
    await page.mouse.move(plan.at.x, plan.at.y);
    await page.mouse.down();
    await page.mouse.move((plan.at.x + plan.box.x) / 2, (plan.at.y + plan.box.y) / 2, {steps: 6});
    await page.mouse.move(plan.box.x, plan.box.y, {steps: 6});
    const hot = await page.evaluate(() => !!document.querySelector('.crate.hot'));
    await page.mouse.up();
    await sleep(900);
    const boxedOk = await page.evaluate((id) => window.__neat.state().gone[id] === 1 && window.__neat.state().slots.some((s) => s && s.ids.includes(id)), plan.boxed);
    check(hot && boxedOk, 'dropped on its open box (which lights up), an item goes into it');
    // A covered item does not lift.
    if (plan.coveredAt) {
        await page.mouse.move(plan.coveredAt.x, plan.coveredAt.y);
        await page.mouse.down();
        await page.mouse.move(plan.coveredAt.x + 60, plan.coveredAt.y + 40, {steps: 5});
        const ghost = await page.evaluate(() => !!document.querySelector('.dragger'));
        await page.mouse.up();
        check(!ghost && (await actionsNow()) === 1, 'a covered item cannot be lifted');
    }
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
} finally {
    await browser.close();
    server.kill();
}
if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nEvery tap is taken at once, and items can be carried');
