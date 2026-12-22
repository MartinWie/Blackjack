// Neatly's input in a real browser: eight taps 60 ms apart are all taken, in order, each flight
// starting at its own tap (box closes and the tray never hold one back); a drag carries an item
// to its box, a drop on the floor springs it back, a covered item does not lift; a sideways swipe
// from the floor or a covered item pans the room and takes nothing, with momentum and soft edges,
// and a full room pans without layout work.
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
        // The opening pan across the room, then still.
        await sleep(600);
        await page.waitForFunction(() => window.__neat.view().still);
        await sleep(150);
    };

    // --- eight fast taps ------------------------------------------------------------------
    // Eight taps within one screen of a level that close a box, park an item in the tray and tap
    // into the box that slid in for it, at once (that box is still on its way in on screen).
    await page.goto(`http://localhost:${PORT}/neat`);
    await page.waitForFunction(() => window.__neat && window.__neat.view().w);
    const pick = await page.evaluate((taps) => {
        const E = window.NeatEngine, v = window.__neat.view(), wide = v.w / v.k;
        for (let n = 1; n <= E.TRACK; n++) {
            const L = E.level(n);
            for (let x0 = 0; x0 <= E.W - wide; x0 += 200) for (let g = 0; g < 6; g++) {
                const st = E.start(L), r = E.rng(n * 100 + g), ids = [], ev = [], opened = new Set();
                let early = false;
                while (ids.length < taps && !st.over) {
                    const near = E.free(st).filter((id) => L.items[id].x > x0 + 70 && L.items[id].x < x0 + wide - 70);
                    const fit = near.filter((id) => E.slotFor(st, L.items[id].cat) >= 0), from = fit.length && r.int(5) ? fit : near;
                    if (!from.length) break;
                    const id = from[r.int(from.length)], e = E.tap(st, id);
                    ids.push(id);
                    if (e[0].t === 'box' && opened.has(e[0].box)) early = true;
                    e.forEach((x) => x.t === 'open' && opened.add(x.box));
                    ev.push(...e);
                }
                if (ids.length === taps && early && !st.over && ev.some((e) => e.t === 'tray')) return {n, x0, ids, closes: ev.filter((e) => e.t === 'close').length, trays: ev.filter((e) => e.t === 'tray').length};
            }
        }
        return null;
    }, TAPS);
    await open(pick.n);
    await page.evaluate((x0) => window.__neat.panTo(x0 * window.__neat.view().k), pick.x0);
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
        const free = E.free(st).filter((id) => window.__neat.pointFor(id));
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
    // --- pan ----------------------------------------------------------------------------
    const view = () => page.evaluate(() => window.__neat.view());
    const still = () => page.waitForFunction(() => window.__neat.view().still);
    const tapsBefore = await actionsNow();
    // A point on the bare floor and one on a covered item, both away from the edges.
    await page.evaluate(() => { const v = window.__neat.view(); window.__neat.panTo(v.hi / 2); });
    const spots = await page.evaluate(() => {
        const f = document.getElementById('floor').getBoundingClientRect(), st = window.__neat.state(), E = window.NeatEngine;
        let bare = null, covered = null;
        for (let y = f.top + 80; y < f.bottom - 20; y += 9) for (let x = f.left + 120; x < f.right - 120; x += 9) {
            const id = window.__neat.itemAt(x, y);
            if (id < 0 && !bare) bare = {x, y};
            if (id >= 0 && !E.isFree(st, id) && !covered) covered = {x, y};
        }
        return {bare, covered};
    });
    const swipe = async (at, dx, dy, steps = 6, rest = 0) => {
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        for (let k = 1; k <= steps; k++) { await page.mouse.move(at.x + (dx * k) / steps, at.y + (dy * k) / steps); await sleep(12); }
        if (rest) await sleep(rest);
        const mid = await view(), ghost = await page.evaluate(() => !!document.querySelector('.dragger'));
        await page.mouse.up();
        return {mid, ghost};
    };
    for (const [name, at] of [['empty floor', spots.bare], ['a covered item', spots.covered]]) {
        if (!at) { check(false, `${name} is on screen to swipe from`); continue; }
        await page.evaluate(() => { const v = window.__neat.view(); window.__neat.panTo(v.hi / 2); });
        const a = await view(), s = await swipe(at, -110, 6);
        await still();
        const b = await view();
        check(!s.ghost && s.mid.x - a.x > 80 && b.x > s.mid.x + 15 && (await actionsNow()) === tapsBefore, `a swipe on ${name} pans (${(s.mid.x - a.x).toFixed(0)} px under the finger, ${(b.x - s.mid.x).toFixed(0)} more coasting) and takes nothing`);
    }
    await page.evaluate(() => { const v = window.__neat.view(); window.__neat.panTo(v.hi / 2); });
    {
        const a = await view(), s = await swipe(spots.bare, 4, 90);
        check(s.mid.x === a.x && (await actionsNow()) === tapsBefore, 'a swipe up or down on the floor does nothing');
    }
    {
        // A free item in view: the same sideways swipe carries it and the room stays.
        await page.evaluate(() => { const s = window.__neat.state(), L = window.__neat.level(), v = window.__neat.view(); const id = window.NeatEngine.free(s)[0]; window.__neat.panTo(L.items[id].x * v.k - v.w / 2); });
        const at = await page.evaluate(() => window.__neat.pointFor(window.NeatEngine.free(window.__neat.state())[0]));
        const a = await view(), s = await swipe(at, -70, 4), b = await view();
        await sleep(400);
        check(s.ghost && b.x === a.x && (await actionsNow()) === tapsBefore, 'the same swipe from a free item lifts it, and the room stays put');
    }
    {
        await page.evaluate(() => window.__neat.panTo(0));
        const at = await page.evaluate(() => { const f = document.getElementById('floor').getBoundingClientRect(); for (let y = f.top + 80; y < f.bottom - 20; y += 9) for (let x = f.left + 40; x < f.right - 200; x += 9) if (window.__neat.itemAt(x, y) < 0) return {x, y}; return null; });
        const s = await swipe(at, 160, 0, 6, 120);
        await still();
        const b = await view();
        check(s.mid.x < -20 && s.mid.x > -110 && b.x === 0, `past its end the room gives softly (${(-s.mid.x).toFixed(0)} px for 160) and springs back`);
    }
    {
        // A resize during the opening pan still ends where play starts, in the new size.
        await page.evaluate(() => sessionStorage.removeItem('neat-taps'));
        await open(60);
        const home = [];
        for (const wait of [200, 900]) {
            await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('neat.v1')); s.game = null; localStorage.setItem('neat.v1', JSON.stringify(s)); });
            await page.setViewportSize({width: 430, height: 932});
            await page.reload();
            await page.waitForFunction(() => window.__neat);
            await sleep(wait);
            await page.setViewportSize({width: 430, height: 860});
            await sleep(500);
            await still();
            home.push(await page.evaluate(() => { const v = window.__neat.view(), E = window.NeatEngine, s = window.__neat.state(), L = window.__neat.level(); return E.free(s).filter((id) => E.slotFor(s, L.items[id].cat) >= 0 && Math.abs(L.items[id].x * v.k - v.x - v.w / 2) < v.w / 2).length; }));
        }
        check(home[0] > 0 && home[0] === home[1], `a resize during the opening pan still ends where play starts (${home.join(' and ')} fitting items in view)`);
        await page.setViewportSize({width: 430, height: 932});
        // Extra slot after a loss: the edges show the way again.
        const lit = await page.evaluate(async () => {
            const E = window.NeatEngine, s = () => window.__neat.state(), L = window.__neat.level();
            while (!s().over) { const f = E.free(s()), out = f.filter((id) => E.slotFor(s(), L.items[id].cat) < 0); window.__neat.tap((out.length ? out : f)[0]); }
            await new Promise((r) => setTimeout(r, 1600));
            document.querySelector('.rescue[data-act="slot"]').click();
            const v = window.__neat.view(), off = E.free(s()).filter((id) => E.slotFor(s(), L.items[id].cat) >= 0).some((id) => { const x = L.items[id].x * v.k - v.x, r = L.items[id].s * v.k * 0.25; return x + r < 0 || x - r > v.w; });
            return {off, lit: !!document.querySelector('.side.lit')};
        });
        check(lit.off && lit.lit, 'an edge glows for a fitting item off screen, also after Extra slot rescues a lost board');
    }
    {
        // The fullest room, on a processor slowed four times: a swipe back and forth, then coasting.
        await page.evaluate(() => sessionStorage.removeItem('neat-taps'));
        await open(100);
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4});
        await cdp.send('Performance.enable');
        const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
        const at = await page.evaluate(() => { const v = window.__neat.view(); window.__neat.panTo(v.hi / 2); const f = document.getElementById('floor').getBoundingClientRect(); for (let y = f.top + 80; y < f.bottom - 20; y += 7) for (let x = f.left + 150; x < f.right - 60; x += 7) { const id = window.__neat.itemAt(x, y); if (id < 0 || !window.NeatEngine.isFree(window.__neat.state(), id)) return {x, y}; } return null; });
        await page.evaluate(() => { window.__fr = []; let last = 0; const f = (t) => { if (!window.__fr) return; if (last) window.__fr.push(t - last); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); });
        const l0 = await layouts();
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        for (let k = 1; k <= 60; k++) { await page.mouse.move(at.x - 120 * Math.sin(k / 8), at.y); await sleep(8); }
        await page.mouse.up();
        await still();
        const l1 = await layouts();
        const fr = await page.evaluate(() => { const a = window.__fr; window.__fr = null; return a; });
        const slow = fr.filter((d) => d > 25).length, mean = fr.reduce((a, b) => a + b, 0) / fr.length;
        check(l1 - l0 <= 2 && mean < 18.5 && slow <= fr.length * 0.05, `${await page.evaluate(() => window.__neat.level().items.length)} items pan at ${(1000 / mean).toFixed(0)} frames a second on a 4x slowed processor (${slow} of ${fr.length} frames late, ${l1 - l0} layouts)`);
        check(await page.evaluate(() => { const e = document.querySelector('.it.covered .sp'); return getComputedStyle(e).filter === 'none' && getComputedStyle(e).backgroundImage.startsWith('url("blob:'); }), 'covered items are dimmed by a baked sheet, not a live filter');
    }
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join('; ')}` : ''}`);
} finally {
    await browser.close();
    server.kill();
}
if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nEvery tap is taken at once, items can be carried and the room pans');
