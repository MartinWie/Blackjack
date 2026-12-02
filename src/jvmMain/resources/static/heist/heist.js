/**
 * Heist Hop, the page: the solo match (box, place, heist, score), the vault builder, raids
 * from links, input, the loop and the canvas. Every rule is in heist-engine.js; this file
 * only feeds it taps and draws what it says.
 */
(() => {
    'use strict';
    const E = window.HeistEngine;
    const {U, COLS, ROWS, S, STATUS, EV, KIND, PIECES} = E;
    const $ = (id) => document.getElementById(id);
    const SAVE = 'heist.v1', MAX_BUILD = 12, TICK_MS = 1000 / E.TPS;

    // Asset URLs carry the build's ?v=, taken from the engine's own script tag.
    const engineTag = document.querySelector('script[src*="heist-engine.js"]');
    const VQ = engineTag && engineTag.src.includes('?') ? engineTag.src.slice(engineTag.src.indexOf('?')) : '';
    const img = (n) => `/static/heist/img/${n}.webp${VQ}`;

    // --- save -------------------------------------------------------------------------------
    function load() {
        try { return Object.assign({name: '', cue: false, match: null, build: null, raids: {}, mine: []}, JSON.parse(localStorage.getItem(SAVE) || '{}')); }
        catch (_) { return {name: '', cue: false, match: null, build: null, raids: {}, mine: []}; }
    }
    const save = load();
    function store() { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch (_) { /* private mode: play on */ } }

    // --- images -----------------------------------------------------------------------------
    const IMG = {};
    const NAMES = ['thief-blue', 'thief-red', 'thief-green', 'thief-gold', 'guard', 'saw', 'spikes', 'turret', 'bolt', 'crumble',
        'spring', 'plank', 'bomb', 'chest', 'chest-open', 'coin', 'box', 'tile', 'bg'];
    const ready = Promise.all(NAMES.map((n) => new Promise((res) => {
        const im = new Image();
        im.onload = im.onerror = () => res();
        im.src = img(n);
        IMG[n] = im;
    })));
    const PIECE_IMG = ['saw', 'spikes', 'guard', 'turret', 'crumble', 'spring', 'plank', 'bomb'];

    // --- the bots' worker -------------------------------------------------------------------
    let worker = null, wid = 0;
    const waits = new Map();
    try {
        worker = new Worker(`/static/heist/heist-bot.js${VQ}`);
        worker.onmessage = (e) => { const w = waits.get(e.data.id); waits.delete(e.data.id); if (w) w(e.data.out); };
        worker.onerror = () => { worker = null; for (const [id, w] of waits) { waits.delete(id); w(undefined); } };
    } catch (_) { worker = null; }
    /** Runs a bot op on a copy of the match, off the thread when it can. */
    function think(op, data) {
        const copy = Object.assign({}, data, {m: JSON.parse(JSON.stringify(data.m))});
        if (!worker) return new Promise((res) => setTimeout(() => res(E.botOp(op, copy)), 0));
        return new Promise((res) => {
            const id = ++wid;
            waits.set(id, (out) => res(out === undefined ? E.botOp(op, copy) : out));
            worker.postMessage({id, op, data: copy});
        });
    }

    // --- DOM --------------------------------------------------------------------------------
    const app = $('app');
    const ICON = {
        back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
        help: '<svg viewBox="0 0 24 24"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><circle cx="12" cy="18.5" r=".6"/></svg>',
        build: '<svg viewBox="0 0 24 24"><path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M10 20v-5h4v5"/></svg>',
        play: '<svg viewBox="0 0 24 24" class="fill"><path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
        turn: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4"/><path d="M20 12a8 8 0 0 1-14 5.3M4 20v-4h4"/></svg>',
        trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>',
        retry: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5"/></svg>',
    };
    app.innerHTML = `
        <canvas id="field" aria-hidden="true"></canvas>
        <header class="hud" id="hud">
            <a class="tool" id="back" href="/games" aria-label="Games">${ICON.back}</a>
            <div class="mid" id="hud-mid"></div>
            <button class="tool" id="help-btn" aria-label="How to play">${ICON.help}</button>
            <button class="tool" id="build-btn" aria-label="Build a vault">${ICON.build}</button>
        </header>
        <div class="sub" id="sub"></div>
        <div class="banner" id="banner" aria-live="polite"></div>
        <div class="cue" id="cue" hidden><span class="finger"></span><b>Tap to jump</b></div>
        <section class="panel" id="panel" hidden></section>
        <div class="overlay" id="overlay" hidden role="dialog" aria-modal="true"></div>
        <div class="sheet" id="sheet" hidden><div class="sheet-card" role="dialog" aria-modal="true">
            <button class="sheet-close" id="sheet-close" aria-label="Close">×</button><div id="sheet-body"></div></div></div>
        <div class="toast" id="toast" role="status"></div>`;
    const field = $('field'), g = field.getContext('2d');
    const els = {hudMid: $('hud-mid'), sub: $('sub'), banner: $('banner'), cue: $('cue'), panel: $('panel'), overlay: $('overlay'),
        sheet: $('sheet'), sheetBody: $('sheet-body'), toast: $('toast'), back: $('back'), help: $('help-btn'), build: $('build-btn')};

    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
    const secs = (t) => (t / E.TPS).toFixed(2);
    const head = (color, cls = '') => `<i class="head ${cls}" style="background-image:url('${img('thief-' + color)}')"></i>`;
    const pieceIcon = (k, cls = '') => `<i class="pi pi-${PIECES[k].id} ${cls}" style="background-image:url('${img(PIECE_IMG[k])}')"></i>`;

    let toastT = 0;
    function toast(msg) {
        els.toast.textContent = msg;
        els.toast.classList.add('on');
        clearTimeout(toastT);
        toastT = setTimeout(() => els.toast.classList.remove('on'), 2200);
    }
    let bannerT = 0;
    function banner(msg, ms = 1100) {
        els.banner.textContent = msg;
        els.banner.classList.remove('on'); void els.banner.offsetWidth; els.banner.classList.add('on');
        clearTimeout(bannerT);
        bannerT = setTimeout(() => els.banner.classList.remove('on'), ms);
    }
    function overlay(html) {
        els.overlay.innerHTML = html;
        els.overlay.hidden = !html;
    }
    function panel(html) {
        els.panel.innerHTML = html;
        els.panel.hidden = !html;
        layout = null;
    }
    function openSheet(html) { els.sheetBody.innerHTML = html; els.sheet.hidden = false; }
    function closeSheet() { els.sheet.hidden = true; }
    $('sheet-close').onclick = closeSheet;
    els.sheet.addEventListener('pointerdown', (e) => { if (e.target === els.sheet) closeSheet(); });

    // --- modes --------------------------------------------------------------------------------
    // mode: 'match' (solo against bots), 'build' (your own vault), 'raid' (a friend's link),
    // 'watch' (a raider's run sent back to you).
    let mode = 'match';
    let m = null;                     // the match
    let vault = {layout: 0, pieces: []};
    let W = null, WV = null;          // world of the vault on screen, and the vault it was made from
    const runs = [];                  // thieves on screen: {st, taps, i, color, me, px, py, done, flip}
    let phaseT = 0;                   // ms in the current screen state
    let heist = null;                 // {t0, running, over, finishAt}
    let cursor = null;                // {c, r, d} while placing
    let busy = false;

    function setVault(v) {
        vault = v;
        W = E.world(v); WV = v;
        baked = null;
    }

    // --- match flow -----------------------------------------------------------------------------
    function newMatch() {
        const seed = (Date.now() ^ ((Math.random() * 0x7fffffff) | 0)) >>> 0;
        m = E.newMatch({seed, name: 'You'});
        save.match = m; store();
        enterMatch();
    }

    function enterMatch() {
        mode = 'match';
        history.replaceState(null, '', location.pathname);
        overlay(''); closeSheet();
        runs.length = 0;
        setVault(E.vaultOf(m));
        els.build.hidden = false;
        if (m.phase === 'heist') m.placed = m.placed.map((p) => p || {k: -1});
        showPhase();
    }

    function hudMatch() {
        els.hudMid.innerHTML = `<div class="scores">${m.players.map((p, i) => `
            <div class="chip ${p.bot ? '' : 'me'}" title="${esc(p.name)}">${head(p.color)}<b>${p.gold}</b></div>`).join('')}</div>`;
        els.sub.innerHTML = `<span>Round ${m.round}</span><span class="dot-sep"></span><span>First to <b>${m.goal}</b>${coinTag()}</span>`;
    }
    const coinTag = () => `<i class="coin" style="background-image:url('${img('coin')}')"></i>`;

    function showPhase() {
        phaseT = 0;
        els.build.hidden = m.phase === 'heist';
        hudMatch();
        cursor = null;
        if (m.over && m.phase === 'score') return showOver();
        if (m.phase === 'box') return showBox();
        if (m.phase === 'place') return showPlace();
        if (m.phase === 'heist') return startHeist();
        if (m.phase === 'score') return showScore(m.last);
    }

    // 1. The party box: whoever trails picks first.
    function showBox() {
        panel('');
        const order = E.pickOrder(m);
        const render = () => {
            const turn = order.find((s) => m.held[s] === -1);
            const mine = turn === 0;
            overlay(`<div class="box-card">
                <img class="box-img" src="${img('box')}" alt="">
                <h2>${mine ? 'Grab a piece' : turn == null ? 'Got it' : `${esc(m.players[turn].name)} is picking`}</h2>
                <div class="items">${m.box.map((k, i) => {
                    const who = m.taken[i];
                    return `<button class="item ${who >= 0 ? 'taken' : ''} ${mine && who < 0 ? 'can' : ''}" data-i="${i}" ${mine && who < 0 ? '' : 'disabled'}>
                        ${pieceIcon(k)}<span>${PIECES[k].name}</span>${who >= 0 ? head(m.players[who].color, 'owner') : ''}</button>`;
                }).join('')}</div>
                <p class="hint">${mine ? 'Tap one. Others grab theirs next.' : ''}</p></div>`);
            els.overlay.querySelectorAll('.item.can').forEach((b) => b.onclick = () => {
                if (E.take(m, 0, +b.dataset.i)) { store(); render(); next(); }
            });
        };
        const next = () => {
            const turn = order.find((s) => m.held[s] === -1);
            if (turn == null) { setTimeout(() => { if (mode === 'match' && m.phase === 'place') { store(); showPhase(); } }, 650); return; }
            if (turn === 0) return;
            setTimeout(() => { if (m.phase === 'box' && mode === 'match') { E.botTake(m, turn); render(); next(); } }, 480);
        };
        render();
        next();
    }

    // 2. Placing: the bots think in the worker while the player picks a cell.
    let botsPlacing = null;
    function showPlace() {
        overlay('');
        if (!m.placed[0]) cursor = null;
        renderPlacePanel();
        if (!botsPlacing) {
            botsPlacing = (async () => {
                for (let s = 1; s < m.players.length; s++) {
                    if (m.placed[s]) continue;
                    const out = await think('place', {m, seat: s});
                    if (mode !== 'match' || m.phase !== 'place') return;
                    const p = out;
                    if (!p || p.k < 0 || E.place(m, s, p.c, p.r, p.d, true)) E.pass(m, s);
                    else dropFx(p, s);
                    setVault(E.vaultOf(m));
                    renderPlacePanel();
                }
            })().finally(() => { botsPlacing = null; store(); if (m.phase === 'heist' && mode === 'match') showPhase(); });
        }
    }

    function renderPlacePanel() {
        const k = m.held[0];
        const mine = m.placed[0];
        const waiting = m.players.filter((p, i) => i > 0 && !m.placed[i]).map((p) => p.name);
        if (mine) {
            panel(`<div class="place-row wait"><p>${waiting.length ? `Waiting for ${esc(waiting.join(', '))}` : 'Here we go'}</p></div>`);
            return;
        }
        const why = cursor ? E.canPlace(vault, k, cursor.c, cursor.r) : 'none';
        const txt = {none: 'Tap a spot in the vault', taken: 'Something is there', floor: 'Needs a floor under it', guard: 'Another guard walks here', outside: 'Not there'}[why] || '';
        panel(`<div class="place-row">
            <div class="held">${pieceIcon(k, 'big')}<div><b>${PIECES[k].name}</b><small>${txt || PIECES[k].desc}</small></div></div>
            <div class="btns">
                ${PIECES[k].turn && cursor ? `<button class="sub-btn" id="turn">${ICON.turn}</button>` : ''}
                <button class="sub-btn ghost" id="skip">Skip</button>
                <button class="big-btn" id="put" ${cursor && !why && !busy ? '' : 'disabled'}>${busy ? 'Checking' : 'Place'}</button>
            </div></div>`);
        const turn = $('turn');
        if (turn) turn.onclick = () => { cursor.d ^= 1; renderPlacePanel(); };
        $('skip').onclick = () => { E.pass(m, 0); store(); renderPlacePanel(); maybeHeist(); };
        $('put').onclick = () => tryPlace();
    }

    async function tryPlace() {
        if (busy || !cursor) return;
        busy = true; renderPlacePanel();
        // Bots go first in the queue so the check sees their pieces.
        while (botsPlacing) await botsPlacing;
        const why = await think('check', {m, seat: 0, c: cursor.c, r: cursor.r, d: cursor.d});
        busy = false;
        if (m.phase !== 'place' || mode !== 'match') return;
        if (why === 'blocks') { toast('That would seal the vault shut'); renderPlacePanel(); return; }
        if (why) { renderPlacePanel(); return; }
        E.place(m, 0, cursor.c, cursor.r, cursor.d, true);
        dropFx(m.placed[0], 0);
        cursor = null;
        setVault(E.vaultOf(m));
        store();
        renderPlacePanel();
        maybeHeist();
    }
    function maybeHeist() { if (m.phase === 'heist' && !botsPlacing) showPhase(); }

    // 3. The heist: everyone at once; the bots are ghosts of runs worked out in the worker.
    async function startHeist() {
        els.build.hidden = true;
        panel('');
        overlay('');
        setVault(E.vaultOf(m));
        runs.length = 0;
        const h = heist = {running: false, over: false, fast: false};
        m.players.forEach((p, i) => runs.push(newRun(p.color, i === 0, p.bot ? [] : null, p.name)));
        // The countdown runs while the bots work out their runs; the heist waits for both.
        const thinking = think('runs', {m});
        await new Promise((res) => countdown(res));
        const taps = await thinking;
        if (mode !== 'match' || m.phase !== 'heist' || heist !== h) return;
        runs.forEach((r, i) => { if (r.taps) r.taps = taps[i] || []; });
        heist.running = true;
        if (!save.cue) showCue();
    }

    function newRun(color, me, taps, name) {
        if (me) presses = 0;
        const st = E.start(W);
        return {st, taps, i: 0, color, me, name, px: st[S.X], py: st[S.Y], ended: 0, land: 0, ev: 0};
    }

    function countdown(go) {
        const steps = ['3', '2', '1', 'Go!'];
        let i = 0;
        const tick = () => {
            if (i < steps.length) { banner(steps[i], 600); i++; setTimeout(tick, i === steps.length ? 260 : 560); }
            else go();
        };
        tick();
    }

    function showCue() {
        els.cue.hidden = false;
        clearTimeout(showCue.t);
        showCue.t = setTimeout(hideCue, 3200);
    }
    function hideCue() {
        if (els.cue.hidden) return;
        els.cue.hidden = true;
        save.cue = true; store();
    }

    function endHeist() {
        heist.running = false; heist.over = true;
        const results = runs.map((r) => ({won: r.st[S.STATUS] === STATUS.WON, t: r.st[S.T], cause: r.st[S.CAUSE]}));
        const last = E.finish(m, results);
        store();
        setTimeout(() => { if (mode === 'match') { hudMatch(); showScore(last); } }, 900);
    }

    // 4. Scoring.
    function showScore(last) {
        hudMatch();
        panel('');
        const title = last.everyone ? 'Too easy! Everyone got out' : last.made === 0 ? 'Nobody got out' : last.results[0].won ? 'You got out!' : 'Caught!';
        const note = last.scoring ? '' : '<p class="note">Gold only goes to thieves who get out while someone else does not.</p>';
        overlay(`<div class="card score">
            <h2>${title}</h2>${note}
            <div class="rows">${m.players.map((p, i) => {
                const gn = last.gains[i], res = last.results[i];
                const tags = [gn.chest && `<em class="t-chest">+${gn.chest}</em>`, gn.first && `<em class="t-first">+${gn.first} first</em>`,
                    gn.trap && `<em class="t-trap">+${gn.trap} trap</em>`].filter(Boolean).join('');
                return `<div class="row ${p.bot ? '' : 'me'}">${head(p.color)}
                    <div class="bar"><div class="fill ${p.color}" style="width:${Math.min(100, (p.gold - gn.total) / m.goal * 100)}%" data-to="${Math.min(100, p.gold / m.goal * 100)}"></div>
                    <span class="nm">${esc(p.name)} <small>${res.won ? secs(res.t) + ' s' : 'caught'}</small></span></div>
                    <b class="gold">${p.gold}</b><div class="tags">${tags}</div></div>`;
            }).join('')}</div>
            <button class="big-btn" id="next">${m.over ? 'See who won' : 'Next round'}</button></div>`);
        requestAnimationFrame(() => setTimeout(() => els.overlay.querySelectorAll('.fill[data-to]').forEach((f) => { f.style.width = f.dataset.to + '%'; }), 120));
        $('next').onclick = () => {
            if (m.over) return showOver();
            E.nextRound(m); store();
            showPhase();
        };
    }

    function showOver() {
        panel('');
        const youWon = m.winners.includes(0);
        const names = m.winners.map((i) => m.players[i].name);
        const ranked = m.players.map((p, i) => i).sort((a, b) => m.players[b].gold - m.players[a].gold);
        overlay(`<div class="card over">
            <img class="trophy" src="${img('chest-open')}" alt="">
            <h2>${youWon ? (names.length > 1 ? 'You share the vault!' : 'You win the heist!') : `${esc(names.join(' and '))} ${names.length > 1 ? 'win' : 'wins'}`}</h2>
            <div class="podium">${ranked.map((i, n) => `<div class="pl ${i === 0 ? 'me' : ''}"><span class="rank">${n + 1}</span>${head(m.players[i].color)}
                <span class="nm">${esc(m.players[i].name)}</span><b>${m.players[i].gold}</b>${coinTag()}</div>`).join('')}</div>
            <button class="big-btn" id="again">${ICON.play}<span>Next heist</span></button>
            <button class="sub-btn wide" id="go-build">${ICON.build}<span>Build your own vault</span></button></div>`);
        $('again').onclick = newMatch;
        $('go-build').onclick = enterBuild;
    }

    // --- build your own vault --------------------------------------------------------------------
    let buildSel = -1, buildRun = null;
    function enterBuild() {
        mode = 'build';
        history.replaceState(null, '', location.pathname);
        overlay(''); closeSheet();
        save.build = save.build || {layout: 0, pieces: [], taps: null};
        setVault({layout: save.build.layout, pieces: save.build.pieces});
        runs.length = 0; heist = null; buildRun = null; buildSel = -1;
        els.build.hidden = true;
        hudBuild();
        buildPanel();
    }
    function hudBuild() {
        const L = E.LAYOUTS[vault.layout];
        els.hudMid.innerHTML = `<div class="title"><button class="arr" id="lay-prev" aria-label="Previous vault">‹</button>
            <b>${esc(L.name)}</b><button class="arr" id="lay-next" aria-label="Next vault">›</button></div>`;
        els.sub.innerHTML = `<span>Your vault</span><span class="dot-sep"></span><span>${vault.pieces.length}/${MAX_BUILD} pieces</span>`;
        const step = (d) => {
            if (heist) return;
            if (vault.pieces.length && !confirmLayout()) return;
            save.build = {layout: (vault.layout + d + E.LAYOUTS.length) % E.LAYOUTS.length, pieces: [], taps: null};
            store(); setVault({layout: save.build.layout, pieces: []}); hudBuild(); buildPanel();
        };
        $('lay-prev').onclick = () => step(-1);
        $('lay-next').onclick = () => step(1);
    }
    const confirmLayout = () => window.confirm('Start over on another vault? Your pieces go.');
    function buildChanged() {
        save.build = {layout: vault.layout, pieces: vault.pieces, taps: null};
        store(); hudBuild(); buildPanel();
    }
    function buildPanel() {
        const cleared = save.build && save.build.taps;
        const kinds = [KIND.SAW, KIND.SPIKES, KIND.GUARD, KIND.CANNON, KIND.CRUMB, KIND.SPRING, KIND.PLANK];
        panel(`<div class="build-row">
            <div class="tray">${kinds.map((k) => `<button class="tray-item ${buildSel === k ? 'sel' : ''}" data-k="${k}" aria-label="${PIECES[k].name}">${pieceIcon(k)}</button>`).join('')}
                <button class="tray-item ${buildSel === -2 ? 'sel' : ''}" data-k="-2" aria-label="Remove">${ICON.trash}</button></div>
            <div class="btns">
                ${cleared ? `<button class="sub-btn" id="b-test">${ICON.retry}</button><button class="big-btn" id="b-share">${ICON.share}<span>Share vault</span></button>`
                    : `<button class="big-btn" id="b-test">${ICON.play}<span>Test run</span></button>`}
            </div>
            <p class="hint">${cleared ? `Cleared in ${secs(cleared.t)} s. Send it to a friend.` : buildSel >= 0 ? PIECES[buildSel].desc : buildSel === -2 ? 'Tap a piece to take it away' : 'Pick a piece, tap the vault. Clear it once to share it.'}</p></div>`);
        els.panel.querySelectorAll('.tray-item').forEach((b) => b.onclick = () => { const k = +b.dataset.k; buildSel = buildSel === k ? -1 : k; buildPanel(); });
        $('b-test').onclick = startTest;
        const sh = $('b-share');
        if (sh) sh.onclick = shareVault;
    }
    function buildTap(c, r) {
        const occ = E.occupancy(vault);
        const at = occ[r * COLS + c];
        if (buildSel === -2 || (buildSel === -1 && at >= 0)) {
            if (at < 0) return;
            const p = vault.pieces[at];
            if (buildSel === -1 && p.k === KIND.CANNON) { p.d ^= 1; setVault({layout: vault.layout, pieces: vault.pieces}); buildChanged(); return; }
            if (buildSel === -1) return;
            setVault(E.settle({layout: vault.layout, pieces: vault.pieces.filter((_, i) => i !== at)}));
            buildChanged();
            return;
        }
        if (buildSel < 0) return;
        if (vault.pieces.length >= MAX_BUILD) { toast(`${MAX_BUILD} pieces is the most`); return; }
        const why = E.canPlace(vault, buildSel, c, r);
        if (why) { toast(why === 'floor' ? 'That one needs a floor under it' : why === 'guard' ? 'Another guard walks here' : 'Something is there'); return; }
        const d = buildSel === KIND.CANNON ? (c * 2 < COLS ? 0 : 1) : 0;
        setVault(E.withPiece(vault, {k: buildSel, c, r, d, o: -1}));
        dropFx({c, r}, 0);
        buildChanged();
    }
    function startTest() {
        panel('');
        buildRun = {tries: 0};
        startSoloRun('blue');
        els.sub.innerHTML = '<span>Test run</span><span class="dot-sep"></span><span>Clear it to share it</span>';
    }

    /** One thief alone in the vault (builder's test, a raid); taps recorded for the link. */
    function startSoloRun(color) {
        runs.length = 0;
        const r = newRun(color, true, null, '');
        r.rec = [];
        runs.push(r);
        heist = {running: false, solo: true, over: false, armed: true};
        overlay('');
        showTapToStart();
    }
    function showTapToStart() {
        els.cue.hidden = false;
        els.cue.querySelector('b').textContent = 'Tap to start';
    }
    function soloEnded(r) {
        heist.running = false; heist.over = true;
        const won = r.st[S.STATUS] === STATUS.WON;
        if (mode === 'build') {
            if (won) {
                save.build = {layout: vault.layout, pieces: vault.pieces, taps: {list: r.rec.slice(), t: r.st[S.T]}};
                store();
                setTimeout(() => { if (mode === 'build') { runs.length = 0; heist = null; hudBuild(); buildPanel(); banner('Cleared!'); } }, 900);
            } else setTimeout(() => { if (mode === 'build') { buildRun.tries++; startSoloRun('blue'); } }, 700);
        } else if (mode === 'raid') raidEnded(r, won);
    }

    async function shareVault() {
        const b = save.build;
        if (!b || !b.taps) return;
        const name = await askName();
        if (!name) return;
        const code = E.encodeVault({layout: b.layout, pieces: b.pieces}, b.taps.list, name);
        const url = `${location.origin}${location.pathname}#v=${code}`;
        if (!save.mine.includes(code)) { save.mine.unshift(code); save.mine.length = Math.min(save.mine.length, 10); store(); }
        share(url, 'Crack my vault in Heist Hop');
    }
    async function share(url, text) {
        try {
            if (navigator.share) { await navigator.share({title: 'Heist Hop', text, url}); return; }
        } catch (e) { if (e && e.name === 'AbortError') return; }
        try { await navigator.clipboard.writeText(url); toast('Link copied'); }
        catch (_) { window.prompt('Copy this link', url); }
    }
    function askName() {
        if (save.name) return Promise.resolve(save.name);
        return new Promise((res) => {
            openSheet(`<h2>Your thief name</h2><p>Friends see it on your vault and results.</p>
                <form id="name-form" class="name-form"><input id="name-in" maxlength="14" autocomplete="nickname" placeholder="Name" required>
                <button class="big-btn" type="submit">Done</button></form>`);
            const input = $('name-in');
            setTimeout(() => input.focus(), 50);
            $('name-form').onsubmit = (e) => {
                e.preventDefault();
                const v = input.value.trim().slice(0, 14);
                if (!v) return;
                save.name = v; store(); closeSheet(); res(v);
            };
            $('sheet-close').onclick = () => { closeSheet(); $('sheet-close').onclick = closeSheet; res(''); };
        });
    }

    // --- raids from a link -------------------------------------------------------------------------
    let raid = null;   // {code, dec, rec: {tries, best, taps}}
    function enterRaid(code, dec) {
        mode = 'raid';
        closeSheet();
        setVault(dec.vault);
        const rec = save.raids[dec.id] || {tries: 0, best: 0, taps: null, code};
        raid = {code, dec, rec};
        els.build.hidden = true;
        hudRaid();
        panel('');
        startSoloRun('red');
    }
    function hudRaid() {
        const r = raid.rec;
        els.hudMid.innerHTML = `<div class="title"><b>${esc(raid.dec.name || 'A friend')}'s vault</b></div>`;
        els.sub.innerHTML = `<span>Try ${r.tries + 1}</span>${r.best ? `<span class="dot-sep"></span><span>Best ${secs(r.best)} s</span>` : ''}<span class="dot-sep"></span><span>Owner ${secs(E.replay(W, raid.dec.taps).t)} s</span>`;
    }
    function raidEnded(r, won) {
        const rec = raid.rec;
        rec.tries++;
        if (won && (!rec.best || r.st[S.T] < rec.best)) { rec.best = r.st[S.T]; rec.taps = r.rec.slice(); }
        rec.at = Date.now();
        save.raids[raid.dec.id] = rec;
        const keys = Object.keys(save.raids);
        if (keys.length > 30) {
            const oldest = keys.filter((k) => k !== String(raid.dec.id)).sort((a, b) => (save.raids[a].at || 0) - (save.raids[b].at || 0))[0];
            delete save.raids[oldest];
        }
        store();
        if (!won) { setTimeout(() => { if (mode === 'raid') { hudRaid(); startSoloRun('red'); } }, 650); return; }
        setTimeout(() => {
            if (mode !== 'raid') return;
            hudRaid();
            overlay(`<div class="card over">
                <img class="trophy" src="${img('chest-open')}" alt="">
                <h2>Cracked in ${secs(r.st[S.T])} s</h2>
                <p class="note">Try ${rec.tries}. Best ${secs(rec.best)} s. Send your result back.</p>
                <button class="big-btn" id="send">${ICON.share}<span>Send result</span></button>
                <button class="sub-btn wide" id="again">${ICON.retry}<span>Go faster</span></button></div>`);
            $('send').onclick = sendResult;
            $('again').onclick = () => { overlay(''); startSoloRun('red'); };
        }, 900);
    }
    async function sendResult() {
        const name = await askName();
        if (!name) return;
        const rec = raid.rec;
        const res = E.encodeResult(raid.dec.id, {cleared: !!rec.taps, tries: rec.tries, taps: rec.taps || [], name});
        share(`${location.origin}${location.pathname}#v=${raid.code}&r=${res}`, rec.taps ? `I cracked your vault in ${secs(rec.best)} s` : `Your vault beat me ${rec.tries} times`);
    }

    // A raider's result sent back: watch their run.
    function enterWatch(code, dec, res) {
        mode = 'watch';
        setVault(dec.vault);
        els.build.hidden = true;
        els.hudMid.innerHTML = `<div class="title"><b>${esc(res.name || 'A friend')} raided ${dec.name ? esc(dec.name) + "'s" : 'your'} vault</b></div>`;
        els.sub.innerHTML = res.cleared ? `<span>Cleared in ${secs(res.t)} s</span><span class="dot-sep"></span><span>Try ${res.tries}</span>` : `<span>Not cracked</span><span class="dot-sep"></span><span>${res.tries} tries</span>`;
        panel('');
        runs.length = 0; heist = null;
        overlay(`<div class="card over">
            <img class="trophy" src="${img(res.cleared ? 'chest-open' : 'chest')}" alt="">
            <h2>${res.cleared ? `${esc(res.name || 'They')} cracked it in ${secs(res.t)} s` : `${esc(res.name || 'They')} could not crack it`}</h2>
            <p class="note">${res.cleared ? `On try ${res.tries}.` : `${res.tries} tries and still locked.`}</p>
            ${res.cleared ? `<button class="big-btn" id="watch">${ICON.play}<span>Watch the run</span></button>` : ''}
            <button class="sub-btn wide" id="raid">${ICON.retry}<span>Run it yourself</span></button>
            <button class="sub-btn wide ghost" id="home">Back to the heist</button></div>`);
        const w = $('watch');
        if (w) w.onclick = () => { overlay(''); runs.length = 0; runs.push(newRun('red', false, res.taps, res.name)); heist = {running: true, watch: true}; };
        $('raid').onclick = () => enterRaid(code, dec);
        $('home').onclick = home;
    }

    function home() {
        history.replaceState(null, '', location.pathname);
        els.cue.hidden = true;
        heist = null;
        if (save.match) { m = save.match; enterMatch(); } else newMatch();
    }

    // --- input -------------------------------------------------------------------------------------
    let presses = 0;
    function press() {
        if (!heist) return;
        if (heist.solo && heist.armed) {           // the first tap starts a solo run, it does not jump
            heist.armed = false; heist.running = true;
            els.cue.hidden = true;
            els.cue.querySelector('b').textContent = 'Tap to jump';
            return;
        }
        const me = runs.find((r) => r.me);
        if (heist.running && !heist.watch && me && me.st[S.STATUS] === STATUS.RUNNING) { presses++; hideCueSoon(); }
    }
    let cueTaps = 0;
    function hideCueSoon() { if (!els.cue.hidden && ++cueTaps >= 1) setTimeout(hideCue, 600); }

    field.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (heist && (heist.running || heist.armed)) { press(); return; }
        const cell = cellAt(e.clientX, e.clientY);
        if (!cell) return;
        if (mode === 'match' && m.phase === 'place' && !m.placed[0] && !busy) {
            if (cursor && cursor.c === cell.c && cursor.r === cell.r && PIECES[m.held[0]].turn) cursor.d ^= 1;
            else cursor = {c: cell.c, r: cell.r, d: m.held[0] === KIND.CANNON ? (cell.c * 2 < COLS ? 0 : 1) : 0};
            renderPlacePanel();
        } else if (mode === 'build' && !heist) buildTap(cell.c, cell.r);
    }, {passive: false});
    // Anywhere off the buttons counts as a tap while running, so a thumb near the edge still jumps.
    document.addEventListener('pointerdown', (e) => {
        if (e.target === field || !heist || !(heist.running || heist.armed)) return;
        if (e.target.closest('button, a, input, .sheet, .overlay:not([hidden])')) return;
        press();
    });
    window.addEventListener('keydown', (e) => {
        if (e.target && e.target.tagName === 'INPUT') return;
        if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
            e.preventDefault();
            if (!e.repeat) press();
        } else if (e.code === 'Enter') {
            const b = els.overlay.hidden ? null : els.overlay.querySelector('.big-btn');
            if (b) { e.preventDefault(); b.click(); }
        }
    });

    // --- the loop ------------------------------------------------------------------------------------
    let acc = 0, lastT = 0, alpha = 0;
    function tickAll() {
        for (let i = 0; i < runs.length; i++) {
            const r = runs[i];
            const st = r.st;
            r.px = st[S.X]; r.py = st[S.Y];
            if (st[S.STATUS] !== STATUS.RUNNING) continue;
            let tap = false;
            if (r.taps) {
                const t = st[S.T];
                while (r.i < r.taps.length && r.taps[r.i] < t) r.i++;
                if (r.i < r.taps.length && r.taps[r.i] === t) { tap = true; r.i++; }
            } else if (presses > 0) { tap = true; presses--; }
            if (tap && r.rec) r.rec.push(st[S.T]);
            E.step(W, st, tap);
            const ev = st[S.EV];
            if (ev) onEvents(r, ev);
            if (st[S.STATUS] !== STATUS.RUNNING) {
                r.ended = performance.now();
                if (heist && heist.solo) soloEnded(r);
            }
        }
        if (heist && !heist.solo && !heist.watch && heist.running && runs.every((r) => r.st[S.STATUS] !== STATUS.RUNNING)) endHeist();
        if (heist && heist.watch && runs.every((r) => r.st[S.STATUS] !== STATUS.RUNNING)) heist.running = false;
    }

    function frame(now) {
        requestAnimationFrame(frame);
        const dt = Math.min(250, lastT ? now - lastT : 16);
        lastT = now;
        phaseT += dt;
        if (heist && heist.running) {
            // Once the player is out, the ghosts finish at double speed.
            const me = runs.find((r) => r.me);
            const fast = heist.fast = !heist.solo && me && me.st[S.STATUS] !== STATUS.RUNNING;
            acc += fast ? dt * 2 : dt;
            let n = 0;
            while (acc >= TICK_MS && n < 40 && heist && heist.running) { tickAll(); acc -= TICK_MS; n++; }
            if (n >= 40) acc = 0;
            alpha = acc / TICK_MS;
        } else { acc = 0; alpha = 1; }
        draw(now, dt);
    }

    // --- effects ---------------------------------------------------------------------------------
    // A fixed pool of particles: x, y, vx, vy, life, max, kind.
    const NP = 220, PX = new Float32Array(NP), PY = new Float32Array(NP), PVX = new Float32Array(NP), PVY = new Float32Array(NP),
        PL = new Float32Array(NP), PM = new Float32Array(NP), PK = new Uint8Array(NP);
    let pNext = 0;
    function particle(x, y, vx, vy, life, kind) {
        const i = pNext; pNext = (pNext + 1) % NP;
        PX[i] = x; PY[i] = y; PVX[i] = vx; PVY[i] = vy; PL[i] = life; PM[i] = life; PK[i] = kind;
    }
    function burst(x, y, n, kind, speed, up) {
        for (let i = 0; i < n; i++) {
            const a = (i / n) * 6.283 + Math.random();
            particle(x, y, Math.cos(a) * speed * (0.4 + Math.random() * 0.6), Math.sin(a) * speed * 0.6 - up, 0.5 + Math.random() * 0.4, kind);
        }
    }
    const springAt = new Float32Array(64);
    function onEvents(r, ev) {
        const st = r.st, x = st[S.X], y = st[S.Y];
        if (ev & (EV.JUMP | EV.WALLJUMP)) { r.jump = performance.now(); if (r.me) burst(x, y, 6, 0, 260, 40); }
        if (ev & EV.LAND) { r.land = performance.now(); if (r.me) burst(x, y, 5, 0, 200, 30); }
        if (ev & EV.BOUNCE) {
            for (let i = 0; i < W.springs.length && i < 64; i++) {
                const s = W.springs[i];
                if (Math.abs(s.x0 + (s.x1 - s.x0) / 2 - x) < U) springAt[i] = performance.now();
            }
        }
        if (ev & EV.CAUGHT) { burst(x, y - E.BH / 2, r.me ? 14 : 6, 1, 420, 120); if (r.me) shake = performance.now(); }
        if (ev & EV.WON) { burst(x, y - E.BH / 2, r.me ? 22 : 8, 2, 520, 300); if (r.me && !(heist && heist.solo)) banner('Out with the gold!', 1000); }
    }
    let shake = 0;
    const drops = [];   // {c, r, t, seat}
    function dropFx(p, seat) { if (p && p.c != null) drops.push({c: p.c, r: p.r, t: performance.now(), seat}); if (drops.length > 8) drops.shift(); }

    // --- layout & drawing ---------------------------------------------------------------------------
    let layout = null, quality = 1, slow = 0, baked = null;
    function measure() {
        const r = field.getBoundingClientRect();
        const dpr = Math.min(3, window.devicePixelRatio || 1) * quality;
        const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
        if (field.width !== w || field.height !== h) { field.width = w; field.height = h; }
        const hud = $('sub').getBoundingClientRect();
        const top = hud.bottom + 6;
        const pr = els.panel.hidden ? null : els.panel.getBoundingClientRect();
        const bottom = pr ? pr.top - 6 : r.height - Math.max(14, safeBottom());
        const availH = Math.max(100, bottom - top), availW = r.width - 8;
        const tile = Math.max(8, Math.floor(Math.min(availW / COLS, availH / ROWS)));
        const vw = tile * COLS, vh = tile * ROWS;
        layout = {dpr, w, h, tile, k: tile / U, x: Math.round((r.width - vw) / 2), y: Math.round(top + (availH - vh) / 2), vw, vh, cw: r.width, ch: r.height};
        baked = null;
    }
    function safeBottom() {
        const v = getComputedStyle(document.documentElement).getPropertyValue('--bottom');
        return parseFloat(v) || 12;
    }
    function cellAt(cx, cy) {
        if (!layout) return null;
        const c = Math.floor((cx - layout.x) / layout.tile), r = Math.floor((cy - layout.y) / layout.tile);
        if (c < 1 || r < 1 || c > COLS - 2 || r > ROWS - 2) return null;
        return {c, r};
    }

    /** The vault's still parts at device pixels: back wall, blocks, planks, spikes, cannons. */
    function bake() {
        const L = layout, d = L.dpr, t = L.tile * d;
        const c = baked && baked.canvas || document.createElement('canvas');
        c.width = Math.ceil(L.vw * d); c.height = Math.ceil(L.vh * d);
        const b = c.getContext('2d');
        b.imageSmoothingQuality = 'high';
        const bg = IMG.bg;
        if (bg.naturalWidth) {
            const s = Math.max(c.width / bg.naturalWidth, c.height / bg.naturalHeight);
            b.drawImage(bg, (c.width - bg.naturalWidth * s) / 2, (c.height - bg.naturalHeight * s) / 2, bg.naturalWidth * s, bg.naturalHeight * s);
        } else { b.fillStyle = '#243049'; b.fillRect(0, 0, c.width, c.height); }
        b.fillStyle = 'rgba(10,14,28,.28)'; b.fillRect(0, 0, c.width, c.height);
        const grid = W.grid;
        const solid = (cc, rr) => cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS || grid[rr * COLS + cc] === E.WALL;
        // soft shadow under every block
        b.fillStyle = 'rgba(0,0,0,.28)';
        for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) if (solid(cc, r) && !solid(cc, r + 1) && r + 1 < ROWS) b.fillRect(cc * t, (r + 1) * t, t, t * 0.16);
        for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) {
            if (!solid(cc, r)) continue;
            const x = cc * t, y = r * t;
            if (IMG.tile.naturalWidth) b.drawImage(IMG.tile, x, y, t + 0.5, t + 0.5); else { b.fillStyle = '#3B4A66'; b.fillRect(x, y, t, t); }
            if (!solid(cc, r - 1)) { b.fillStyle = 'rgba(255,230,170,.32)'; b.fillRect(x, y, t, Math.max(1, t * 0.07)); }
            if (!solid(cc - 1, r)) { b.fillStyle = 'rgba(255,255,255,.08)'; b.fillRect(x, y, Math.max(1, t * 0.05), t); }
            if (!solid(cc + 1, r)) { b.fillStyle = 'rgba(0,0,0,.25)'; b.fillRect(x + t - t * 0.06, y, t * 0.06, t); }
        }
        // the start mark
        const info = W.info;
        b.fillStyle = 'rgba(120,200,255,.22)';
        b.beginPath(); b.ellipse((info.sc + 0.5) * t, (info.sr + 1) * t - t * 0.04, t * 0.42, t * 0.1, 0, 0, 6.283); b.fill();
        for (const p of vault.pieces) {
            if (p.k === KIND.PLANK) drawImg(b, 'plank', p.c * t, p.r * t, t * 2, t);
            else if (p.k === KIND.SPIKES) drawImg(b, 'spikes', p.c * t, p.r * t + t * 0.5, t, t * 0.5);
            else if (p.k === KIND.CANNON) drawFlip(b, 'turret', p.c * t - t * 0.08, p.r * t - t * 0.16, t * 1.16, t * 1.16, p.d === 1);
        }
        baked = {canvas: c, vault: WV};
    }
    function drawImg(ctx, n, x, y, w, h) { const im = IMG[n]; if (im.naturalWidth) ctx.drawImage(im, x, y, w, h); }
    function drawFlip(ctx, n, x, y, w, h, flip) {
        if (!flip) return drawImg(ctx, n, x, y, w, h);
        ctx.save(); ctx.translate(x + w, y); ctx.scale(-1, 1); drawImg(ctx, n, 0, 0, w, h); ctx.restore();
    }

    const COLOR_HEX = {blue: '#4BA3FF', red: '#FF5A5A', green: '#4CD964', gold: '#FFC83D'};
    let fpsT = 0, fpsN = 0;
    function draw(now, dt) {
        if (!layout) measure();
        // A phone that keeps missing frames draws at a lower resolution.
        fpsN++; fpsT += dt;
        if (fpsN >= 90) {
            const ms = fpsT / fpsN; fpsN = 0; fpsT = 0;
            slow = ms > 21 ? slow + 1 : 0;
            if (slow >= 2 && quality > 0.55) { quality -= 0.2; slow = 0; layout = null; measure(); }
        }
        const L = layout, d = L.dpr;
        if (!baked || baked.vault !== WV) bake();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#141B2B';
        g.fillRect(0, 0, L.w, L.h);
        let sx = 0, sy = 0;
        const sh = now - shake;
        if (sh < 260) { const a = (1 - sh / 260) * 5 * d; sx = Math.sin(now * 0.09) * a; sy = Math.cos(now * 0.11) * a; }
        const ox = L.x * d + sx, oy = L.y * d + sy, k = L.k * d, t = L.tile * d;
        g.drawImage(baked.canvas, ox, oy);
        g.imageSmoothingQuality = 'high';
        const me = runs.find((r) => r.me) || runs[0];
        const st = me ? me.st : null;
        const tick = st ? st[S.T] : Math.floor(now / TICK_MS);
        // crumbles (the player's own)
        for (let i = 0; i < W.crumbles.length; i++) {
            const cr = W.crumbles[i], v = st ? st[S.CR + i] : 0;
            const x = ox + cr.c * t, y = oy + cr.r * t;
            if (v > E.CR_FALL) {
                g.globalAlpha = 0.25; g.strokeStyle = '#E8C48A'; g.lineWidth = d; g.setLineDash([4 * d, 4 * d]);
                g.strokeRect(x + 2 * d, y + 2 * d, t - 4 * d, t - 4 * d); g.setLineDash([]); g.globalAlpha = 1;
                continue;
            }
            const j = v > 0 ? ((v * 7) % 5 - 2) * d * 0.8 : 0;
            drawImg(g, 'crumble', x + j, y, t, t);
        }
        // springs
        for (let i = 0; i < W.springs.length; i++) {
            const s = W.springs[i], up = i < 64 && now - springAt[i] < 220;
            const im = IMG.spring;
            if (im.naturalWidth) g.drawImage(im, up ? 256 : 0, 0, 256, 256, ox + s.c * t, oy + s.r * t + (up ? -t * 0.1 : 0), t, t);
        }
        // saws
        for (let i = 0; i < W.saws.length; i++) {
            const s = W.saws[i], x = ox + s.x * k, y = oy + s.y * k, r = E.SAW_R * k * 1.12;
            g.save(); g.translate(x, y); g.rotate(now * 0.012);
            drawImg(g, 'saw', -r, -r, r * 2, r * 2); g.restore();
        }
        // chest
        const info = W.info, won = runs.some((r) => r.st[S.STATUS] === STATUS.WON);
        const cs = t * 1.18, bob = won ? 0 : Math.sin(now * 0.004) * d;
        g.save(); g.globalAlpha = 0.5 + Math.sin(now * 0.003) * 0.15;
        const glow = g.createRadialGradient(ox + (info.cc + 0.5) * t, oy + (info.cr + 0.6) * t, 0, ox + (info.cc + 0.5) * t, oy + (info.cr + 0.6) * t, t);
        glow.addColorStop(0, 'rgba(255,210,90,.55)'); glow.addColorStop(1, 'rgba(255,210,90,0)');
        g.fillStyle = glow; g.fillRect(ox + (info.cc - 0.5) * t, oy + (info.cr - 0.4) * t, t * 2, t * 2); g.restore();
        drawImg(g, won ? 'chest-open' : 'chest', ox + (info.cc + 0.5) * t - cs / 2, oy + (info.cr + 1) * t - cs + bob, cs, cs);
        // guards
        for (let i = 0; i < W.guards.length; i++) {
            const gd = W.guards[i], gx = E.guardX(gd, tick), dir = E.guardDir(gd, tick);
            const sz = t * 1.55, fr = (tick >> 4) & 1, x = ox + gx * k, y = oy + gd.y * k;
            const im = IMG.guard;
            if (!im.naturalWidth) continue;
            g.save(); g.translate(x, y); if (dir < 0) g.scale(-1, 1);
            g.drawImage(im, fr * 192, 0, 192, 192, -sz / 2, -sz * 180 / 192, sz, sz); g.restore();
        }
        // cannon shots
        for (let i = 0; i < W.turrets.length; i++) E.eachBolt(W.turrets[i], tick, boltDraw(ox, oy, k));
        // placing: the grid and where the piece would go
        if (mode === 'match' && m && m.phase === 'place' && !m.placed[0]) drawPlacing(ox, oy, t, now);
        if (mode === 'build' && !heist && buildSel !== -1) drawGrid(ox, oy, t, 0.1);
        for (let i = drops.length - 1; i >= 0; i--) {
            const dr = drops[i], a = (now - dr.t) / 500;
            if (a > 1) { drops.splice(i, 1); continue; }
            g.strokeStyle = m ? COLOR_HEX[m.players[dr.seat] ? m.players[dr.seat].color : 'blue'] : '#fff';
            g.globalAlpha = 1 - a; g.lineWidth = 3 * d;
            g.beginPath(); g.arc(ox + (dr.c + 0.5) * t, oy + (dr.r + 0.5) * t, t * (0.3 + a * 0.6), 0, 6.283); g.stroke(); g.globalAlpha = 1;
        }
        if (!runs.length && mode === 'match' && m) drawIdle(ox, oy, k, t, now);
        // thieves: ghosts first, the player on top
        for (let i = 0; i < runs.length; i++) if (!runs[i].me) drawThief(runs[i], ox, oy, k, t, now, 0.55);
        if (me && me.me) drawThief(me, ox, oy, k, t, now, 1);
        // particles
        const ds = dt / 1000;
        for (let i = 0; i < NP; i++) {
            if (PL[i] <= 0) continue;
            PL[i] -= ds;
            PVY[i] += 900 * ds;
            PX[i] += PVX[i] * ds * 0.5; PY[i] += PVY[i] * ds * 0.5;
            const a = PL[i] / PM[i], x = ox + PX[i] * k, y = oy + PY[i] * k;
            g.globalAlpha = Math.max(0, a);
            if (PK[i] === 2) { const s = t * 0.28; drawImg(g, 'coin', x - s / 2, y - s / 2, s, s); }
            else {
                g.fillStyle = PK[i] === 1 ? '#FFE066' : 'rgba(230,220,200,.8)';
                g.beginPath(); g.arc(x, y, (PK[i] === 1 ? 3.2 : 2.4) * d * (0.5 + a), 0, 6.283); g.fill();
            }
        }
        g.globalAlpha = 1;
        // the heist clock
        if (heist && !heist.watch && st && (heist.running || heist.over) && mode === 'match') {
            const left = Math.max(0, E.LIMIT - st[S.T]) / E.TPS;
            if (left < 10) { g.fillStyle = 'rgba(255,90,90,.9)'; g.font = `900 ${14 * d}px ui-rounded, system-ui`; g.textAlign = 'right'; g.fillText(left.toFixed(1), ox + L.vw * d - t * 0.3, oy + t * 0.72); }
        }
    }
    let boltFn = null, boltOx = 0, boltOy = 0, boltK = 0;
    function boltDraw(ox, oy, k) {
        boltOx = ox; boltOy = oy; boltK = k;
        if (!boltFn) boltFn = (bx, by) => { const r = E.BOLT_R * boltK * 1.5; drawImg(g, 'bolt', boltOx + bx * boltK - r, boltOy + by * boltK - r, r * 2, r * 2); };
        return boltFn;
    }

    function drawGrid(ox, oy, t, a) {
        g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 1;
        g.beginPath();
        for (let c = 1; c < COLS; c++) { g.moveTo(ox + c * t, oy + t); g.lineTo(ox + c * t, oy + (ROWS - 1) * t); }
        for (let r = 1; r < ROWS; r++) { g.moveTo(ox + t, oy + r * t); g.lineTo(ox + (COLS - 1) * t, oy + r * t); }
        g.stroke();
    }
    function drawPlacing(ox, oy, t, now) {
        drawGrid(ox, oy, t, 0.12 + Math.sin(now * 0.005) * 0.04);
        if (!cursor) return;
        const k = m.held[0], ok = !E.canPlace(vault, k, cursor.c, cursor.r);
        const x = ox + cursor.c * t, y = oy + cursor.r * t, w = k === KIND.PLANK ? t * 2 : t;
        g.fillStyle = ok ? 'rgba(90,220,120,.28)' : 'rgba(255,80,80,.3)';
        g.fillRect(x, y, w, t);
        g.globalAlpha = 0.85;
        drawPieceAt(k, x, y, t, cursor.d, now);
        g.globalAlpha = 1;
        g.strokeStyle = ok ? '#7CF29A' : '#FF6B6B'; g.lineWidth = 2.5 * layout.dpr;
        g.strokeRect(x + 1, y + 1, w - 2, t - 2);
        if (k === KIND.BOMB) { g.strokeStyle = 'rgba(255,200,80,.8)'; g.setLineDash([5 * layout.dpr, 4 * layout.dpr]); g.strokeRect(x - t, y - t, t * 3, t * 3); g.setLineDash([]); }
    }
    function drawPieceAt(k, x, y, t, d, now) {
        switch (k) {
            case KIND.SAW: { g.save(); g.translate(x + t / 2, y + t / 2); g.rotate(now * 0.012); drawImg(g, 'saw', -t * 0.44, -t * 0.44, t * 0.88, t * 0.88); g.restore(); break; }
            case KIND.SPIKES: drawImg(g, 'spikes', x, y + t / 2, t, t / 2); break;
            case KIND.GUARD: if (IMG.guard.naturalWidth) g.drawImage(IMG.guard, 0, 0, 192, 192, x - t * 0.25, y - t * 0.45, t * 1.5, t * 1.5); break;
            case KIND.CANNON: drawFlip(g, 'turret', x - t * 0.08, y - t * 0.16, t * 1.16, t * 1.16, d === 1); break;
            case KIND.CRUMB: drawImg(g, 'crumble', x, y, t, t); break;
            case KIND.SPRING: if (IMG.spring.naturalWidth) g.drawImage(IMG.spring, 0, 0, 256, 256, x, y, t, t); break;
            case KIND.PLANK: drawImg(g, 'plank', x, y, t * 2, t); break;
            case KIND.BOMB: drawImg(g, 'bomb', x, y, t, t); break;
        }
    }

    // Frames: stand, run1, run2, jump, fall, wall, caught.
    function drawThief(r, ox, oy, k, t, now, alpha) {
        const st = r.st, im = IMG['thief-' + r.color];
        if (!im || !im.naturalWidth) return;
        const status = st[S.STATUS], fl = st[S.FLAGS];
        let x = st[S.X], y = st[S.Y];
        if (status === STATUS.RUNNING && heist && heist.running) { x = r.px + (x - r.px) * alpha_(); y = r.py + (y - r.py) * alpha_(); }
        let f = 0, flip = st[S.DIR] < 0, sx = 1, sy = 1;
        if (status === STATUS.CAUGHT || status === STATUS.TIMEOUT) f = 6;
        else if (status === STATUS.WON) f = 4;
        else if ((heist && heist.armed) || st[S.T] === 0) f = 0;
        else if (fl & E.F.WALL) { f = 5; flip = st[S.WS] < 0; }
        else if (fl & E.F.GROUND) f = 1 + ((st[S.T] >> 3) & 1);
        else f = st[S.VY] < 0 ? 3 : 4;
        const sinceLand = now - r.land;
        if (sinceLand < 120 && (fl & E.F.GROUND)) { const a = 1 - sinceLand / 120; sx = 1 + 0.14 * a; sy = 1 - 0.14 * a; }
        const sinceJump = now - (r.jump || 0);
        if (sinceJump < 140) { const a = 1 - sinceJump / 140; sx = 1 - 0.1 * a; sy = 1 + 0.12 * a; }
        let fade = alpha;
        if (status !== STATUS.RUNNING && r.ended && !r.me) fade *= Math.max(0, 1 - (now - r.ended - 600) / 700);
        if (status === STATUS.WON && r.ended) fade *= Math.max(0, 1 - (now - r.ended - 500) / 600);
        if (fade <= 0.01) return;
        const sz = t * 1.5, px = ox + x * k, py = oy + y * k;
        g.globalAlpha = fade;
        if (!r.me) { g.fillStyle = COLOR_HEX[r.color]; g.beginPath(); g.ellipse(px, py - t * 0.02, t * 0.3, t * 0.07, 0, 0, 6.283); g.fill(); }
        g.save(); g.translate(px, py);
        g.scale(flip ? -sx : sx, sy);
        if (status === STATUS.WON && r.ended) { const a = Math.min(1, (now - r.ended) / 400); g.translate(0, -a * t * 0.4); }
        g.drawImage(im, f * 192, 0, 192, 192, -sz / 2, -sz * 180 / 192, sz, sz);
        g.restore();
        g.globalAlpha = 1;
    }
    const alpha_ = () => alpha;
    /** Before a heist the four thieves wait at the start, side by side. */
    function drawIdle(ox, oy, k, t, now) {
        const info = W.info, sz = t * 1.5;
        for (let i = m.players.length - 1; i >= 0; i--) {
            const im = IMG['thief-' + m.players[i].color];
            if (!im.naturalWidth) continue;
            const x = ox + (info.sc + 0.5) * t + i * t * 0.3 * info.sd, y = oy + (info.sr + 1) * t;
            const breathe = 1 + Math.sin(now * 0.004 + i) * 0.02;
            g.globalAlpha = i === 0 ? 1 : 0.55;
            g.save(); g.translate(x, y); g.scale(info.sd < 0 ? -1 : 1, breathe);
            g.drawImage(im, 0, 0, 192, 192, -sz / 2, -sz * 180 / 192, sz, sz); g.restore();
        }
        g.globalAlpha = 1;
    }

    // --- help -----------------------------------------------------------------------------------------
    els.help.onclick = () => openSheet(`<h2>How to play</h2>
        <div class="how">
            <div><i class="hw tap"></i><p><b>Tap to jump.</b> Your thief runs by itself and turns at walls. Tap while touching a wall to jump off it.</p></div>
            <div>${pieceIcon(KIND.SAW)}<p><b>Each round</b> everyone grabs a piece from the box and puts it in the vault. Then all thieves run at once.</p></div>
            <div><i class="coin big" style="background-image:url('${img('coin')}')"></i><p><b>Gold</b> goes to thieves who reach the chest while someone else does not: ${E.GOLD_CHEST} each, ${E.GOLD_FIRST} more for the first one, ${E.GOLD_TRAP} for each rival your trap catches. If everyone or nobody gets out, nobody scores.</p></div>
            <div>${pieceIcon(KIND.BOMB)}<p><b>First to ${E.GOAL} gold</b> wins. Dynamite clears pieces when a vault gets stuck.</p></div>
            <div><i class="hw build">${ICON.build}</i><p><b>Build a vault</b>, clear it once, and send it as a link. Friends raid it and send their result back.</p></div>
        </div>`);
    els.build.onclick = () => { if (mode === 'match') enterBuild(); };
    els.back.addEventListener('click', (e) => {
        if (mode === 'build' || mode === 'raid' || mode === 'watch') { e.preventDefault(); home(); }
    });
    els.back.addEventListener('click', () => { if (mode === 'build' && heist) { heist = null; runs.length = 0; } }, true);

    window.addEventListener('resize', () => { layout = null; });

    // --- start --------------------------------------------------------------------------------------
    function route() {
        const h = new URLSearchParams(location.hash.slice(1));
        const v = h.get('v');
        if (v) {
            const dec = E.decodeVault(v);
            if (!dec) { toast('That vault link does not open'); return home(); }
            const r = h.get('r');
            if (r) {
                const res = E.decodeResult(r, dec);
                if (res) return enterWatch(v, dec, res);
                toast('That result does not match the vault');
            }
            return enterRaid(v, dec);
        }
        home();
    }
    window.addEventListener('hashchange', route);
    ready.then(() => { layout = null; baked = null; });
    route();
    requestAnimationFrame(frame);
})();
