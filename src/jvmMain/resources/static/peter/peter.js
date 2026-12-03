// Schwarzer Peter: the page. The server deals and judges; this draws its state and sends taps.
// Every action and state reads without words: pictures, numbers, arrows, colour and motion.
// ?mock=N fakes a room in the page for layout work (bottom of the file); it never runs without it.
(() => {
    'use strict';

    const app = document.getElementById('app');
    const Q = new URLSearchParams(location.search);
    const MOCK = Q.has('mock') ? Math.min(12, Math.max(2, parseInt(Q.get('mock'), 10) || 5)) : 0;
    const AT = Q.get('at') || '';
    const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const IMG = '/static/peter/img/';
    const CODE_RE = /^\d{4}$/;
    const TINT = ['#F8D2B8', '#D9CBEF', '#E9D2BC', '#F6D6DE', '#EAD9C4', '#CFEBC8', '#CFE3F2', '#DCE0E4', '#F7E2A8', '#E8E8E8', '#F8D0D8', '#F9E9A8', '#DCE3D2', '#D6DBE4', '#CDEBDD', '#F6DFB5', '#E6DED6', '#F1D9C2'];

    const store = (() => { try { return JSON.parse(localStorage.getItem('peter.v1')) || {}; } catch (_) { return {}; } })();
    const save = () => { try { localStorage.setItem('peter.v1', JSON.stringify(store)); } catch (_) { /* private mode */ } };
    if (!Number.isInteger(store.avatar)) store.avatar = Math.floor(Math.random() * 35);

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const now = () => performance.now();
    const motifs = () => (S && S.motifs) || store.motifs || 18;
    const motifOf = (id) => ((id - 1) >> 1) % motifs();
    const tint = (m) => TINT[m % TINT.length];
    const $ = (sel, root) => (root || document).querySelector(sel);

    const I = {
        exit: '<svg viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>',
        help: '<svg viewBox="0 0 24 24"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.2-1.5 2.3"/><circle cx="12" cy="18" r=".6" class="dot"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
        shuffle: '<svg viewBox="0 0 24 24"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.8l2.4 4.4C14.3 16 15.5 17 17.5 17H21M18 14l3 3-3 3"/><path d="M3 17h3.5c1.3 0 2.3-.5 3-1.3M14.2 8.3c.8-.8 1.8-1.3 3.3-1.3H21M18 4l3 3-3 3"/></svg>',
        check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
        retry: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
        again: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.7L4 15.5"/><path d="M4 20.5v-5h5"/></svg>',
        pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
        person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.2-6.5 8-6.5s7 2 8 6.5"/></svg>',
        cloud: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18z"/><path d="M4 4l16 16"/></svg>',
        back: '<svg viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/></svg>',
        del: '<svg viewBox="0 0 24 24"><path d="M9 5h11v14H9l-6-7 6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>',
        arrow: '<svg viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
        hour: '<svg viewBox="0 0 24 24"><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/></svg>',
        door: '<svg viewBox="0 0 24 24"><path d="M5 21h14M7 21V4h10v17"/><circle cx="14" cy="12.5" r=".8" class="dot"/></svg>',
        hand: '<svg viewBox="0 0 24 24"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5V4a1.5 1.5 0 0 1 3 0v6.5m0-4a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-4.6-2.2L3.5 14.5a1.5 1.5 0 0 1 2.3-1.9L9 15.5V11"/></svg>',
        cat: '<svg viewBox="0 0 24 24" class="cat"><path d="M4 3l4.2 4.3a9 9 0 0 1 7.6 0L20 3v9.5a8 8 0 0 1-16 0V3z"/><circle cx="9" cy="12.5" r="1.4" fill="#FFD84A"/><circle cx="15" cy="12.5" r="1.4" fill="#FFD84A"/></svg>',
        cards: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="10" height="14" rx="2" transform="rotate(-12 8 13)"/><rect x="10" y="4" width="10" height="14" rx="2" transform="rotate(10 15 11)"/></svg>',
        play: '<svg viewBox="0 0 24 24" class="fill"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
        crown: '<svg viewBox="0 0 24 24" class="fill"><path d="M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5L3 8z"/></svg>',
        zz: '<svg viewBox="0 0 24 24"><path d="M5 7h6l-6 7h6M14 4h5l-5 6h5"/></svg>',
        wifi: '<svg viewBox="0 0 24 24"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r=".8" class="dot"/><path d="M3 3l18 18"/></svg>',
        bolt: '<svg viewBox="0 0 24 24" class="fill"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
        keypad: '<svg viewBox="0 0 24 24" class="fill"><circle cx="6" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="11" r="2"/><circle cx="18" cy="11" r="2"/><circle cx="6" cy="17" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="18" cy="17" r="2"/><circle cx="12" cy="22" r="1.6"/></svg>',
    };

    // --- pictures ------------------------------------------------------------------------

    const artUrl = (m) => `${IMG}a${m}.webp`;
    const pip = (url, m) => `<i class="pip" style="--t:${m < 0 ? '#2B2630' : tint(m)};background-image:url(${url})"></i>`;
    function faceHtml(id) {
        if (id == null || id < 0) return '<div class="pf blank"></div>';
        if (id === 0) {
            const u = `${IMG}peter.webp`;
            return `<div class="pf peter">${pip(u, -1)}<i class="art" style="background-image:url(${u})"></i>${pip(u, -1).replace('pip', 'pip br')}</div>`;
        }
        const m = motifOf(id), u = artUrl(m);
        return `<div class="pf" style="--t:${tint(m)}">${pip(u, m)}<i class="art" style="background-image:url(${u})"></i>${pip(u, m).replace('pip', 'pip br')}</div>`;
    }
    const BACK = '<div class="pb"></div>';
    const cardHtml = (id, cls) => `<div class="pc${cls ? ' ' + cls : ''}">${faceHtml(id)}${BACK}</div>`;
    function cardNode(id, down) {
        const d = document.createElement('div');
        d.className = 'pc' + (down ? ' down' : '');
        d.innerHTML = faceHtml(id) + BACK;
        return d;
    }
    const faceOf = (avatar) => `<span class="face" style="--t:${tint(avatar)};background-image:url(${artUrl(avatar)})"></span>`;
    const discHtml = (seat, extra) => `<span class="disc">${faceOf(seat.avatar)}${seat.soot ? '<i class="soot"></i>' : ''}${extra || ''}</span>`;
    const pairId = (m) => m * 2 + 1;

    // --- net -----------------------------------------------------------------------------

    let code = null;
    async function call(method, path, body) {
        if (MOCK) return mock.call(path, body);
        const opt = {method, cache: 'no-store'};
        if (method !== 'GET') { opt.headers = {'Content-Type': 'application/json'}; opt.body = JSON.stringify(body || {}); }
        const r = await fetch(path, opt);
        if (r.status === 204) return null;
        const data = await r.json().catch(() => null);
        if (!r.ok) throw Object.assign(new Error((data && data.error) || 'error'), {status: r.status});
        return data;
    }
    const roomPath = (p, c) => `/api/peter/rooms/${c || code}${p}`;
    const post = (p, body) => call('POST', roomPath(p), body);

    let es = null, esOpened = false, mendTimer = 0, mendTries = 0, refTimer = 0;
    function openStream() {
        closeStream();
        if (MOCK) { mock.listen(onFrame); return; }
        esOpened = false;
        es = new EventSource(roomPath('/events'));
        es.addEventListener('state', (e) => { let d; try { d = JSON.parse(e.data); } catch (_) { return; } onFrame(d); });
        es.onopen = () => { if (esOpened) refetch(0); esOpened = true; mendTries = 0; banner(false); };
        es.onerror = () => {
            if (!es) return;
            banner(true);
            if (es.readyState === EventSource.CLOSED) scheduleMend();
        };
    }
    function closeStream() {
        if (es) { es.close(); es = null; }
        if (MOCK) mock.listen(null);
        clearTimeout(mendTimer);
    }
    function scheduleMend() {
        if (es) { es.close(); es = null; }
        clearTimeout(mendTimer);
        mendTimer = setTimeout(mend, Math.min(5000, 700 * ++mendTries));
    }
    async function mend() {
        if (!code) return;
        try {
            const c = code;
            const st = await call('GET', roomPath('/state'));
            if (code !== c) return;
            banner(false);
            applyState(st);
            openStream();
        } catch (e) {
            if (!code) return;
            if (e.status === 404) { gone(); return; }
            banner(true);
            scheduleMend();
        }
    }
    function refetch(delay) {
        if (refTimer || !code) return;
        refTimer = setTimeout(async () => {
            refTimer = 0;
            if (!code) return;
            try { applyState(await call('GET', roomPath('/state'))); } catch (e) { if (e.status === 404) gone(); }
        }, delay == null ? 150 : delay);
    }
    function onFrame(d) {
        if (!d) return;
        if ('hv' in d) onHover(d); else applyState(d);
    }

    // --- state ---------------------------------------------------------------------------

    let S = null, view = '';
    const HV = {h: -1, r: -1};
    let orderPending = null;

    let rejoining = false;
    function applyState(st) {
        // A late answer for a room already left must not redraw it.
        if (!st || st.code == null || st.code !== code) return;
        if (S && st.code === S.code && st.version <= S.version) return;
        const old = S && S.code === st.code ? S : null;
        S = st;
        if (st.motifs && st.motifs !== store.motifs) { store.motifs = st.motifs; save(); }
        HV.h = st.hover; HV.r = st.raised;
        if (orderPending && !sameSet(orderPending, st.hand || [])) orderPending = null;
        if (st.you < 0 && store.room === code && !rejoining && !MOCK) rejoin();
        if (st.phase === 'lobby') { renderLobby(old); if (picker) picker.refresh(); return; }
        const fresh = view !== 'table';
        if (fresh) buildTable();
        renderTable(fresh ? null : old);
        if (picker) picker.refresh();
    }
    /** The server freed our seat (a long-locked phone): sit down again. */
    async function rejoin() {
        rejoining = true;
        const c = code;
        try {
            const st = await post('/join', {avatar: store.avatar});
            if (code !== c) return;
            applyState(st);
            openStream();
        } catch (e) { if (code === c) failJoin(e, () => joinRoom(c, false)); } finally { rejoining = false; }
    }
    function onHover(d) {
        if (!S) return;
        if (d.v > S.version) refetch();
        if (d.hv !== S.turn) return;
        HV.h = d.h; HV.r = d.r;
        paintHover();
    }
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const seatOf = (i) => (S && i >= 0 ? S.seats[i] : null);
    const present = () => S.seats.filter((x) => x && !x.left).length;

    // --- screens: start, keypad, picker, offline ----------------------------------------

    function linkCode() {
        const c = (Q.get('r') || location.hash.slice(1) || '').trim();
        return CODE_RE.test(c) ? c : null;
    }
    function setUrl(c) {
        const u = new URL(location.href);
        if (c) u.searchParams.set('r', c); else u.searchParams.delete('r');
        u.hash = '';
        history.replaceState(null, '', u);
    }

    function renderStart(note) {
        closeStream(); closeSheets();
        view = 'start'; S = null; code = null; dropTable();
        app.innerHTML = `
        <div class="wrap start">
            <div class="bar"><span class="grow"></span><button class="tool" data-act="help" aria-label="How to play">${I.help}</button></div>
            <div class="hero">
                <div class="hero-cards">${cardHtml(pairId(0), 'h1')}${cardHtml(0, 'h2')}${cardHtml(pairId(1), 'h3')}</div>
                <h1>Schwarzer <span>Peter</span></h1>
            </div>
            ${note ? `<div class="note">${I.door}<span>${esc(note)}</span></div>` : ''}
            <button class="me-btn" data-act="pick" aria-label="Your name and animal">
                <span class="disc lg">${faceOf(store.avatar)}<i class="edit">${I.pencil}</i></span>
                <b>${store.name ? esc(store.name) : I.person}</b>
            </button>
            <div class="dock col">
                <button class="big-btn" data-act="new" aria-label="New room"><span class="ic-stack">${I.cards}<i>${I.plus}</i></span></button>
                <button class="big-btn alt" data-act="keypad" aria-label="Join with a code">${I.keypad}<span class="dots4"><i></i><i></i><i></i><i></i></span></button>
            </div>
        </div>`;
        if (!store.picked) setTimeout(() => view === 'start' && !picker && openPicker(), 350);
    }

    let busy = false;
    async function createRoom() {
        if (busy) return;
        if (!MOCK && !navigator.onLine) { renderOffline(renderStart); return; }
        busy = true;
        try {
            await call('POST', '/api/name', {name: store.name || ''});
            const {code: c} = await call('POST', '/api/peter/rooms', {});
            await enterRoom(c, false);
        } catch (e) { failJoin(e, () => renderStart()); } finally { busy = false; }
    }
    async function joinRoom(c, showPicker) {
        if (busy) return;
        if (!MOCK && !navigator.onLine) { renderOffline(() => joinRoom(c, showPicker)); return; }
        busy = true;
        try {
            await call('POST', '/api/name', {name: store.name || ''});
            await enterRoom(c, showPicker);
        } catch (e) { failJoin(e, () => joinRoom(c, showPicker)); } finally { busy = false; }
    }
    function failJoin(e, retry) {
        if (e.status === 404) { store.room = null; save(); setUrl(null); renderStart('That room has closed.'); } else if (e.status === 409) { setUrl(null); renderStart('That room is full.'); } else if (!e.status) renderOffline(retry);
        else renderStart('Something went wrong.');
    }
    async function enterRoom(c, showPicker) {
        closeSheets();
        code = c;
        const st = await post('/join', {avatar: store.avatar});
        store.room = c; save();
        setUrl(c);
        S = null; view = '';
        applyState(st);
        openStream();
        if (showPicker) setTimeout(() => S && !picker && openPicker(), CALM ? 0 : 450);
    }
    function gone() {
        store.room = null; save(); setUrl(null);
        renderStart('That room has closed.');
    }
    async function leave() {
        const c = code;
        closeStream();
        code = null; store.room = null; save(); setUrl(null);
        renderStart();
        if (c) call('POST', roomPath('/leave', c), {}).catch(() => {});
    }

    let retryFn = null;
    function renderOffline(retry) {
        closeStream(); closeSheets();
        view = 'offline'; dropTable(); retryFn = retry || boot;
        app.innerHTML = `
        <div class="wrap center">
            <div class="sheet-card offline">
                <div class="big-ic">${I.cloud}</div>
                <h2>A room needs a connection</h2>
                <button class="big-btn" data-act="retry" aria-label="Retry">${I.retry}</button>
            </div>
        </div>`;
    }

    // sheets: help, keypad, picker, all on one veil
    let picker = null;
    function sheet(cls, html, onClose) {
        closeSheets();
        const v = document.createElement('div');
        v.className = 'veil';
        v.innerHTML = `<div class="sheet-card ${cls}">${html}</div>`;
        v.addEventListener('pointerdown', (e) => { if (e.target === v) closeSheets(); });
        v.onClose = onClose;
        document.body.appendChild(v);
        return v;
    }
    function closeSheets() {
        document.querySelectorAll('.veil').forEach((v) => { if (v.onClose) v.onClose(); v.remove(); });
        picker = null;
    }

    function openHelp() {
        const step = (n, ill) => `<li><b class="num">${n}</b><div class="ill">${ill}</div></li>`;
        const back = cardHtml(-1, 'down');
        sheet('help', `
            <button class="tool small x" data-act="close" aria-label="Close">${I.back}</button>
            <ol class="steps">
                ${step(1, `<div class="ill-row">${cardHtml(pairId(2))}${cardHtml(pairId(2))}<span class="go">${I.arrow}</span><span class="mini-pile">${cardHtml(pairId(2))}${cardHtml(pairId(2))}</span></div>`)}
                ${step(2, `<div class="ill-row"><span class="disc md">${faceOf(5)}</span><span class="fan3">${back}${back.replace('pc down', 'pc down lift')}${back}</span><span class="go">${I.arrow}</span><span class="disc md">${faceOf(store.avatar)}</span></div>`)}
                ${step(3, `<div class="ill-row"><span class="lose-ill">${cardHtml(0)}</span><span class="disc md sooty">${faceOf(8)}<i class="soot"></i></span><span class="go">${I.arrow}</span>${I.cat}</div>`)}
                ${step(4, `<div class="ill-row"><span class="fan3 mine">${cardHtml(pairId(3))}${cardHtml(pairId(4), 'raise')}${cardHtml(pairId(6))}</span>${I.hand}<span class="tool small">${I.shuffle}</span></div>`)}
            </ol>
            <button class="big-btn" data-act="close" aria-label="Got it">${I.check}</button>`);
    }

    function openKeypad() {
        let digits = '';
        const v = sheet('keypad', `
            <button class="tool small x" data-act="close" aria-label="Close">${I.back}</button>
            <div class="code-boxes">${'<span></span>'.repeat(4)}</div>
            <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-d="${n}">${n}</button>`).join('')}<span></span><button data-d="0">0</button><button data-d="x" aria-label="Delete">${I.del}</button></div>`);
        const boxes = v.querySelectorAll('.code-boxes span');
        const paint = () => boxes.forEach((b, i) => { b.textContent = digits[i] || ''; b.classList.toggle('on', i === digits.length); });
        paint();
        const press = (d) => {
            if (d === 'x') digits = digits.slice(0, -1);
            else if (digits.length < 4) digits += d;
            paint();
            if (digits.length === 4) { v.classList.add('done'); setTimeout(() => { closeSheets(); joinRoom(digits, true); }, 180); }
        };
        v.querySelector('.pad').addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) press(b.dataset.d); });
        v.keydown = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('x'); };
        document.addEventListener('keydown', v.keydown);
        v.onClose = () => document.removeEventListener('keydown', v.keydown);
    }

    function openPicker() {
        let pickAv = S && S.you >= 0 && seatOf(S.you) ? seatOf(S.you).avatar : store.avatar;
        const startName = S && S.you >= 0 && seatOf(S.you) ? seatOf(S.you).name : (store.name || '');
        const v = sheet('picker', `
            <label class="name-field">${I.pencil}<input id="pk-name" maxlength="16" autocomplete="nickname" enterkeyhint="done" spellcheck="false" placeholder="..." value="${esc(startName)}"></label>
            <div class="av-grid"></div>
            <button class="big-btn" data-act="pick-ok" aria-label="Done">${I.check}</button>`);
        const grid = v.querySelector('.av-grid'), input = v.querySelector('#pk-name');
        const draw = () => {
            const taken = new Set();
            if (S) S.seats.forEach((s, i) => { if (s && !s.left && i !== S.you) taken.add(s.avatar); });
            let html = '';
            for (let m = 0; m < motifs(); m++) {
                html += `<button class="av-opt${m === pickAv ? ' on' : ''}${taken.has(m) ? ' taken' : ''}" data-m="${m}" ${taken.has(m) ? 'disabled' : ''}>${faceOf(m)}</button>`;
            }
            grid.innerHTML = html;
        };
        draw();
        grid.addEventListener('click', (e) => {
            const b = e.target.closest('[data-m]');
            if (!b || b.disabled) return;
            pickAv = +b.dataset.m;
            grid.querySelectorAll('.on').forEach((x) => x.classList.remove('on'));
            b.classList.add('on');
        });
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
        picker = {
            refresh: draw,
            async ok(btn) {
                const name = input.value.trim().slice(0, 16);
                store.name = name; store.avatar = pickAv; store.picked = true; save();
                if (!S || !code) { closeSheets(); if (view === 'start') renderStart(); return; }
                btn.disabled = true;
                try {
                    const st = await post('/me', {name, avatar: pickAv});
                    closeSheets();
                    applyState(st);
                } catch (e) {
                    btn.disabled = false;
                    if (e.status === 409) { const t = grid.querySelector(`[data-m="${pickAv}"]`); if (t) { t.classList.add('taken'); shake(t); } } else closeSheets();
                }
            },
        };
    }
    const shake = (el) => { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };

    // --- lobby ---------------------------------------------------------------------------

    function renderLobby() {
        closeOver();
        view = 'lobby'; dropTable();
        const s = S, n = present(), iHost = s.host === s.you && s.you >= 0;
        const url = `${location.origin}/peter?r=${s.code}`;
        let qr = '';
        try { qr = window.QR ? window.QR.svg(url, 'M') : ''; } catch (_) { qr = ''; }
        let seats = '';
        s.seats.forEach((st, i) => {
            if (!st || st.left) return;
            const me = i === s.you;
            seats += `<${me ? 'button data-act="pick"' : 'div'} class="seat${me ? ' me' : ''}${st.connected ? '' : ' off'}">
                ${discHtml(st, `${i === s.host ? `<i class="crown">${I.crown}</i>` : ''}${me ? `<i class="edit">${I.pencil}</i>` : ''}${st.peters ? `<b class="pts">${I.cat}${st.peters}</b>` : ''}`)}
                <span class="nm">${esc(st.name) || '&nbsp;'}</span></${me ? 'button' : 'div'}>`;
        });
        if (n < 12) seats += `<button class="seat empty" data-act="share" aria-label="Invite"><span class="disc">${I.plus}</span><span class="nm">&nbsp;</span></button>`;
        const host = seatOf(s.host);
        app.innerHTML = `
        <div class="wrap lobby">
            <div class="bar">
                <button class="tool small" data-act="leave" aria-label="Leave">${I.exit}</button>
                <span class="grow"></span>
                <button class="tool small" data-act="help" aria-label="How to play">${I.help}</button>
            </div>
            <div class="invite">
                ${qr ? `<div class="qr-box">${qr}</div>` : ''}
                <div class="invite-side">
                    <div class="code">${[...s.code].map((ch) => `<span>${ch}</span>`).join('')}</div>
                    <button class="share-btn" data-act="share" aria-label="Share link">${I.share}</button>
                </div>
            </div>
            <div class="seats">${seats}</div>
            ${deckHtml()}
            <div class="dock">${iHost
                ? `<button class="big-btn" data-act="deal" aria-label="Deal" ${n < 2 ? 'disabled' : ''}>${I.cards}${I.play}<b class="count">${n}</b></button>`
                : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span>${I.cards}</div>`}</div>
        </div>`;
    }

    // the deck: a big fan (classic) or a small fan (short), with the expected minutes
    function deckHtml() {
        const s = S, iHost = s.host === s.you && s.you >= 0, short = !!s.short;
        const fan = (n) => `<span class="mini-fan n${n}">${'<i></i>'.repeat(n)}</span>`;
        const opt = (kind, on) => {
            const auto = on && s.deck === 'auto';
            const inner = `${fan(kind === 'short' ? 3 : 6)}${kind === 'short' ? `<i class="bolt">${I.bolt}</i>` : ''}${auto ? '<b class="auto">A</b>' : ''}`;
            return iHost ? `<button class="deck-opt${on ? ' on' : ''}" data-act="deck" data-deck="${kind}" aria-label="${kind}">${inner}</button>`
                : (on ? `<span class="deck-opt on">${inner}</span>` : '');
        };
        return `<div class="deck-pick${iHost ? '' : ' ro'}">${opt('classic', !short)}${opt('short', short)}
            <span class="mins"><span class="hourglass">${I.hour}</span><b>${s.minutes != null ? s.minutes : '?'}</b></span></div>`;
    }
    async function setDeck(kind) {
        if (!S) return;
        const deck = S.deck === kind ? 'auto' : kind;
        try { applyState(await post('/deck', {deck})); } catch (e) { refetch(0); }
    }

    async function share() {
        if (!S) return;
        const url = `${location.origin}/peter?r=${S.code}`;
        if (navigator.share) {
            try { await navigator.share({title: 'Schwarzer Peter', text: `Schwarzer Peter ${S.code}`, url}); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        try { await navigator.clipboard.writeText(url); toast(I.check + ' ' + S.code); } catch (_) { toast(esc(url)); }
    }

    // --- the table -----------------------------------------------------------------------

    let T = null, theirs = null, mine = null;
    let resizeRaf = 0, tableObserver = null;
    let dealing = false, settleTimer = 0, pileHold = 0, overShown = false, overGame = -1, leaveArmed = 0;

    function buildTable() {
        closeOver();
        view = 'table';
        app.innerHTML = `
        <div class="wrap table">
            <div class="bar">
                <button class="tool small" data-act="leave" aria-label="Leave">${I.exit}</button>
                <button class="chip" data-act="share" aria-label="Share link">${I.share}<b class="code-n"></b></button>
                <span class="grow"></span>
                <button class="tool small" data-act="help" aria-label="How to play">${I.help}</button>
            </div>
            <div class="ring"><div class="avs"></div></div>
            <div class="stage">
                <div class="who"></div>
                <div class="fan theirs" hidden></div>
                <div class="deck" hidden>${cardHtml(-1, 'down')}${cardHtml(-1, 'down')}${cardHtml(-1, 'down')}</div>
                <div class="pile"></div>
            </div>
            <div class="mid">
                <button class="me-chip" data-act="pick" aria-label="You"></button>
                <div class="pill"></div>
                <button class="tool shuffle" data-act="shuffle" aria-label="Shuffle">${I.shuffle}</button>
            </div>
            <div class="hand"><div class="fan mine"></div><div class="safe" hidden></div></div>
            <svg class="links" aria-hidden="true"><defs><marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#FFD84A"/></marker></defs><path class="link"/></svg>
            <div class="token" hidden><svg viewBox="0 0 44 44"><circle class="glow" cx="22" cy="22" r="20"/><circle class="tick" cx="22" cy="22" r="20" pathLength="100"/></svg></div>
            <div class="over-host"></div>
        </div>
        <div class="fly"></div>`;
        const w = $('.wrap.table');
        T = {
            wrap: w, avs: $('.avs', w), stage: $('.stage', w), who: $('.who', w), theirsEl: $('.fan.theirs', w), deck: $('.deck', w), pile: $('.pile', w),
            meChip: $('.me-chip', w), pill: $('.pill', w), shuffle: $('.shuffle', w), hand: $('.hand', w), mineEl: $('.fan.mine', w), safe: $('.safe', w),
            links: $('.links', w), link: $('.link', w), token: $('.token', w), tick: $('.token .tick', w), overHost: $('.over-host', w), fly: $('.fly'),
        };
        theirs = makeFan(T.theirsEl, false);
        mine = makeFan(T.mineEl, true);
        // rows that move the seats without a window resize (fonts, --top, the ring wrapping)
        if (tableObserver) tableObserver.disconnect();
        tableObserver = new ResizeObserver(() => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(relayout); });
        ['.bar', '.ring', '.stage', '.mid'].forEach((q) => tableObserver.observe($(q, w)));
        bindTheirs(); bindMine();
        dealing = false; pileHold = 0; overShown = false; overGame = -1; tokenAt = -2;
    }

    function renderTable(old) {
        const s = S, me = s.you, L = s.last;
        const drew = !!(old && L && L.turn > 0 && old.game === s.game && old.phase !== 'lobby' && (!old.last || old.last.turn !== L.turn));
        const newDeal = s.phase === 'deal' && (!old || old.phase !== 'deal' || old.game !== s.game);
        const newGame = old && old.game !== s.game;
        if (newGame || newDeal) { dealing = false; clearTimeout(settleTimer); pileHold = 0; orderPending = null; }
        if (s.phase !== 'over') closeOver();

        // flight sources, read before the DOM moves
        let src = null, partner = -1, partnerRect = null;
        if (drew) {
            if (L.from === me && me >= 0 && L.card >= 0) src = mine.rectOf(L.card);
            else if (theirs.owner === L.from) src = theirs.rectAt(L.slot);
            if (!src) src = cardRectAt(seatRect(L.from), 40);
            if (L.to === me && L.pair >= 0 && old.hand) {
                partner = old.hand.find((id) => id > 0 && id !== L.card && motifOf(id) === L.pair);
                if (partner != null) partnerRect = mine.rectOf(partner);
            }
        }
        const outBefore = old ? old.seats.map((x) => !!(x && x.out)) : null;

        T.wrap.querySelector('.code-n').textContent = s.code;
        if (newDeal) pileHold = (s.table || []).length;
        if (drew && L.pair >= 0 && !CALM) pileHold++;
        renderRing();
        renderMeChip();
        renderWho();
        renderPill();
        updateTheirs();
        updateMine(newDeal, drew ? {L, src} : null);
        renderPile();
        requestAnimationFrame(() => { placeToken(); drawLink(); });

        if (drew) flyDraw(L, src, partner, partnerRect);
        if (newDeal) dealFlights();
        if (outBefore) s.seats.forEach((x, i) => { if (x && x.out && !outBefore[i] && s.phase === 'play') setTimeout(() => confetti(seatRect(i), 14), drew ? 520 : 0); });

        if (s.phase === 'over') {
            if (overGame !== s.game) {
                overGame = s.game;
                overShown = false;
                setTimeout(() => { if (S && S.phase === 'over' && view === 'table') { overShown = true; renderOver(true); } }, drew && !CALM ? 1000 : 150);
            } else if (overShown) renderOver(false);
        }
    }

    function seatEl(i) {
        if (!T || i < 0) return null;
        if (i === S.you) return T.meChip.querySelector('.disc');
        return T.avs.querySelector(`[data-seat="${i}"] .disc`);
    }
    function seatRect(i) { const e = seatEl(i); return e ? e.getBoundingClientRect() : null; }
    function cardRectAt(r, w) {
        if (!r) return null;
        return {left: r.left + r.width / 2 - w / 2, top: r.top + r.height / 2 - w * .75, width: w, height: w * 1.5};
    }

    function renderRing() {
        const s = S, n = s.seats.length, me = s.you;
        let html = '', count = 0;
        const start = me >= 0 ? me + 1 : 0;
        for (let k = 0; k < n; k++) {
            const i = (start + k) % n, st = s.seats[i];
            if (i === me || !st) continue;
            count++;
            html += avHtml(i, st);
        }
        T.avs.innerHTML = html;
        T.avs.className = 'avs' + (count > 6 ? ' many' : '') + (count > 9 ? ' crowd' : '');
    }
    function badges(i, st) {
        let b = '';
        if (st.playing && !st.out && !st.left && S.phase !== 'lobby') b += `<b class="cnt">${st.cards}</b>`;
        if (st.out && S.phase !== 'over') b += `<b class="ok">${I.check}</b>`;
        if (st.peters) b += `<b class="pts">${I.cat}${st.peters}</b>`;
        if (st.left) b += `<b class="flag">${I.door}</b>`;
        else if (st.away) b += `<b class="flag">${I.zz}</b>`;
        else if (!st.connected) b += `<b class="flag">${I.wifi}</b>`;
        if (i === S.host) b += `<i class="crown">${I.crown}</i>`;
        return b;
    }
    function stateCls(i, st) {
        let c = '';
        if (i === S.drawer) c += ' drawer';
        if (i === S.holder) c += ' holder';
        if (st.left) c += ' left'; else if (!st.connected || st.away) c += ' off';
        if (st.out) c += ' out';
        if (!st.playing) c += ' idle';
        if (i === S.loser && S.phase === 'over') c += ' loser';
        return c;
    }
    const avHtml = (i, st) => `<div class="av${stateCls(i, st)}" data-seat="${i}">${discHtml(st, badges(i, st))}<span class="nm">${esc(st.name) || '&nbsp;'}</span></div>`;

    function renderMeChip() {
        const s = S, st = seatOf(s.you);
        T.meChip.hidden = !st;
        if (!st) return;
        T.meChip.className = 'me-chip' + stateCls(s.you, st);
        T.meChip.innerHTML = `${discHtml(st, badges(s.you, st) + `<i class="edit">${I.pencil}</i>`)}<span class="nm">${esc(st.name) || '&nbsp;'}</span>`;
    }

    function clockStyle() {
        if (S.turnLeftMs == null || !S.turnMs) return '';
        return `animation-duration:${S.turnMs}ms;animation-delay:-${Math.max(0, S.turnMs - S.turnLeftMs)}ms`;
    }

    function renderWho() {
        const s = S, me = s.you;
        T.deck.hidden = !(s.phase === 'deal');
        let html = '', cls = 'who';
        if (s.phase === 'play' && s.drawer >= 0) {
            const d = seatOf(s.drawer), hd = seatOf(s.holder);
            if (s.drawer === me && hd) {
                cls += ' w-draw';
                html = `<div class="who-av">${discHtml(hd)}<span class="nm">${esc(hd.name)}</span></div><span class="down-hint">${I.hand}</span>`;
            } else if (s.holder === me && d) {
                cls += ' w-target';
                html = `<div class="who-av big">${discHtml(d, `<svg class="ring-clock" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" pathLength="100" style="${clockStyle()}"/></svg>${d.away ? `<b class="flag">${I.zz}</b>` : ''}`)}<span class="nm">${esc(d.name)}</span></div>
                    <div class="to-you">${I.hand}<span class="arrow-down">${I.arrow}</span></div>`;
            } else if (d && hd) {
                cls += ' w-watch';
                html = `<div class="who-av">${discHtml(d, d.away ? `<b class="flag">${I.zz}</b>` : '')}<span class="nm">${esc(d.name)}</span></div><span class="go">${I.hand}</span><div class="who-av">${discHtml(hd)}<span class="nm">${esc(hd.name)}</span></div>`;
            }
        }
        T.who.className = cls;
        T.who.innerHTML = html;
        T.stage.className = 'stage' + (s.phase === 'play' && s.holder === me ? ' targeted' : '') + (s.phase === 'deal' ? ' dealing' : '');
    }

    function renderPill() {
        const s = S, me = s.you, st = seatOf(me);
        let html = '', cls = 'pill';
        if (s.phase === 'deal') html = `${I.cards}<span class="hourglass">${I.hour}</span>`;
        else if (s.phase === 'play') {
            const d = seatOf(s.drawer), hd = seatOf(s.holder);
            if (d && hd) {
                if (s.drawer === me) cls += ' go';
                else if (s.holder === me) cls += ' tgt';
                html = `<span class="disc xs">${faceOf(d.avatar)}</span>${I.hand}<span class="disc xs">${faceOf(hd.avatar)}</span>`;
                if (s.drawer === me) html = `<span class="disc xs">${faceOf(hd.avatar)}</span><span class="pull">${I.arrow}</span><span class="disc xs">${faceOf(st.avatar)}</span>`;
            }
            if (st && st.out) { cls = 'pill safe'; html = `${I.check}`; } else if (st && !st.playing) { cls = 'pill'; html = `<span class="hourglass">${I.hour}</span>${I.cards}`; }
        }
        T.pill.className = cls;
        T.pill.innerHTML = html;
        T.pill.hidden = !html;
        const n = (mineList() || []).length;
        T.shuffle.hidden = !(st && n > 1 && (s.phase === 'play' || (s.phase === 'deal' && !dealing)));
    }

    // the turn token: one ring that glides from drawer to drawer and runs the clock
    let tokenAt = -2;
    function placeToken() {
        if (!T) return;
        const s = S, on = s.phase === 'play' && s.drawer >= 0;
        const el = on ? seatEl(s.drawer) : null;
        if (!el) { T.token.hidden = true; tokenAt = -2; return; }
        const wr = T.wrap.getBoundingClientRect(), r = el.getBoundingClientRect();
        const size = r.width + 12;
        const tf = `translate3d(${r.left - wr.left - 6}px,${r.top - wr.top - 6}px,0)`;
        const was = T.token.hidden;
        T.token.hidden = false;
        T.token.style.width = T.token.style.height = size + 'px';
        if (was || CALM) { T.token.style.transition = 'none'; T.token.style.transform = tf; void T.token.offsetWidth; T.token.style.transition = ''; } else T.token.style.transform = tf;
        if (tokenAt !== s.turn) {
            tokenAt = s.turn;
            const t = T.tick;
            t.style.animation = 'none';
            void t.getBoundingClientRect();
            t.style.cssText = clockStyle();
            T.token.classList.remove('hop'); void T.token.offsetWidth; T.token.classList.add('hop');
        }
        T.token.classList.toggle('mine', s.drawer === s.you);
    }
    // the arrow from the drawer to the one they draw from
    function drawLink() {
        if (!T) return;
        const s = S, a = s.phase === 'play' ? seatEl(s.drawer) : null, b = s.phase === 'play' ? seatEl(s.holder) : null;
        if (!a || !b || s.drawer === s.you || s.holder === s.you) { T.link.setAttribute('d', ''); return; }
        const wr = T.wrap.getBoundingClientRect(), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        const ax = ra.left + ra.width / 2 - wr.left, ay = ra.top + ra.height / 2 - wr.top, bx = rb.left + rb.width / 2 - wr.left, by = rb.top + rb.height / 2 - wr.top;
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len, ka = ra.width / 2 + 8, kb = rb.width / 2 + 10;
        const sx = ax + ux * ka, sy = ay + uy * ka, ex = bx - ux * kb, ey = by - uy * kb;
        const bend = Math.min(40, len * .25), cx = (sx + ex) / 2 + uy * bend, cy = (sy + ey) / 2 - ux * bend;
        const d = `M${sx.toFixed(1)} ${sy.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        if (T.link.getAttribute('d') !== d) {
            T.link.setAttribute('d', d);
            T.link.setAttribute('marker-end', 'url(#ah)');
            T.link.classList.remove('in'); void T.link.getBoundingClientRect(); T.link.classList.add('in');
        }
    }

    function renderPile() {
        const t = S.table || [], shown = Math.max(0, t.length - pileHold), from = Math.max(0, shown - 9);
        let html = '';
        for (let i = from; i < shown; i++) html += `<div class="pair">${cardHtml(pairId(t[i]))}${cardHtml(pairId(t[i]))}</div>`;
        T.pile.innerHTML = `<div class="pairs">${html}<i class="land"></i></div>${shown ? `<b class="pile-n">${shown}</b>` : ''}`;
        T.pile.hidden = S.phase === 'lobby';
    }
    function pileTarget() {
        const l = T && T.pile.querySelector('.land');
        const r = l ? l.getBoundingClientRect() : null;
        return r ? {left: r.left, top: r.top, width: r.width, height: r.width * 1.5} : null;
    }

    // --- fans: keyed cards laid out with transforms --------------------------------------

    function makeFan(el, isMine) {
        const f = {el, owner: -1, turn: -1, keys: [], nodes: new Map(), pos: new Map(), geo: null, hov: -1, raise: -1, pick: -1, drag: null, taking: -1};
        f.set = (items, spawn) => {
            const next = new Map();
            let added = false;
            for (const it of items) {
                let n = f.nodes.get(it.key);
                if (!n) { n = cardNode(it.id, it.down); n.dataset.k = it.key; el.appendChild(n); added = true; if (!spawn || !spawn.has(it.key)) n.classList.add('pop'); }
                next.set(it.key, n);
            }
            for (const [k, n] of f.nodes) if (!next.has(k)) n.remove();
            f.nodes = next;
            f.keys = items.map((i) => i.key);
            if (f.drag && !next.has(f.drag.key)) f.drag = null;
            f.layout(spawn, added);
        };
        f.order = () => {
            if (!f.drag) return f.keys;
            const o = f.keys.filter((k) => k !== f.drag.key);
            o.splice(f.drag.idx, 0, f.drag.key);
            return o;
        };
        f.measure = () => {
            const first = f.nodes.get(f.keys[0]);
            if (!first) return null;
            const W = el.clientWidth, cw = first.offsetWidth, ch = first.offsetHeight, n = f.keys.length;
            const gap = n > 1 ? Math.min(cw * (isMine ? .68 : .62), (W - cw - 6) / (n - 1)) : 0;
            f.geo = {W, cw, ch, n, gap, x0: (W - cw - gap * (n - 1)) / 2, top: isMine ? 40 : 30};
            return f.geo;
        };
        f.layout = (spawn) => {
            const g = f.measure();
            if (!g) return;
            const order = f.order(), n = g.n;
            const spread = Math.min(isMine ? 18 : 14, n * 2.6), curve = g.cw * .12;
            let spawned = null;
            for (let i = 0; i < n; i++) {
                const k = order[i], node = f.nodes.get(k);
                node.classList.toggle('hov', i === f.hov);
                node.classList.toggle('raised', i === f.raise);
                node.classList.toggle('pick', i === f.pick);
                if (f.drag && k === f.drag.key) { node.style.zIndex = 60; continue; }
                const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
                let lift = 0;
                if (i === f.pick) lift = 28; else if (i === f.raise) lift = isMine ? 34 : 22; else if (i === f.hov) lift = isMine ? 16 : 14;
                const x = g.x0 + i * g.gap, y = g.top + t * t * curve - lift, a = t * spread;
                f.pos.set(k, {x, y, a});
                node.style.zIndex = i + 1;
                const tf = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${(i === f.pick ? a * .4 : a).toFixed(2)}deg)`;
                const sp = spawn && spawn.get(k);
                if (sp && sp.rect && !CALM) {
                    const cr = el.getBoundingClientRect(), r = sp.rect, s = r.width / g.cw;
                    node.style.transition = 'none';
                    node.style.transform = `translate3d(${(r.left - cr.left + r.width / 2 - g.cw / 2).toFixed(1)}px,${(r.top - cr.top + r.height / 2 - g.ch / 2).toFixed(1)}px,0) scale(${s.toFixed(3)})`;
                    if (sp.flip) node.classList.add('down');
                    (spawned || (spawned = [])).push([node, tf, sp]);
                } else node.style.transform = tf;
            }
            if (spawned) {
                void el.offsetWidth;
                for (const [node, tf, sp] of spawned) {
                    node.style.transition = '';
                    node.style.transitionDelay = (sp.delay || 0) + 'ms';
                    node.style.transform = tf;
                    if (sp.flip) setTimeout(() => node.classList.remove('down'), (sp.delay || 0) + 160);
                    setTimeout(() => { node.style.transitionDelay = ''; }, (sp.delay || 0) + 60);
                }
            }
        };
        f.rectOf = (key) => { const n = f.nodes.get(key); return n ? n.getBoundingClientRect() : null; };
        f.rectAt = (slot) => f.rectOf(f.keys[slot]);
        f.slotAt = (clientX) => {
            const g = f.geo;
            if (!g || !g.n) return -1;
            const x = clientX - el.getBoundingClientRect().left;
            if (g.gap <= 0) return 0;
            return clamp(Math.floor((x - g.x0) / g.gap), 0, g.n - 1);
        };
        f.keyOfNode = (node) => { for (const [k, n] of f.nodes) if (n === node) return k; return null; };
        return f;
    }

    function mineList() {
        if (!S) return [];
        if (dealing && S.dealt) return S.dealt;
        return orderPending || S.hand || [];
    }

    function updateTheirs() {
        const s = S;
        const hId = s.phase === 'play' && s.holder >= 0 && s.holder !== s.you ? s.holder : -1;
        T.theirsEl.hidden = hId < 0;
        if (hId < 0) { theirs.owner = -1; theirs.set([], null); return; }
        T.theirsEl.classList.toggle('big', s.drawer === s.you);
        const n = seatOf(hId).cards, fresh = theirs.owner !== hId;
        if (fresh || theirs.turn !== s.turn) { theirs.pick = -1; theirs.taking = -1; }
        theirs.owner = hId; theirs.turn = s.turn;
        if (fresh) theirs.set([], null);
        const items = [];
        for (let i = 0; i < n; i++) items.push({key: hId + ':' + i, id: -1, down: true});
        let spawn = null;
        if (fresh && !CALM) {
            const r = cardRectAt(seatRect(hId), 30);
            if (r) { spawn = new Map(); items.forEach((it, i) => spawn.set(it.key, {rect: r, delay: 40 + i * 28})); }
        }
        theirs.hov = s.drawer === s.you ? -1 : HV.h;
        theirs.raise = HV.r;
        theirs.set(items, spawn);
    }

    function updateMine(newDeal, draw) {
        const s = S, st = seatOf(s.you), spawn = new Map();
        if (newDeal && s.dealt && s.dealt.length) {
            dealing = true;
            const d = T.deck.getBoundingClientRect(), r = {left: d.left + d.width / 2 - 30, top: d.top, width: 60, height: 90};
            s.dealt.forEach((id, i) => spawn.set(id, {rect: r, delay: 140 + i * 90, flip: true}));
            clearTimeout(settleTimer);
            const total = s.dealt.length * 90 + 800;
            settleTimer = setTimeout(settleDeal, CALM ? 300 : Math.min(total, Math.max(700, (s.dealLeftMs || 2500) - 300)));
        }
        if (draw && draw.L.to === s.you && draw.L.pair < 0 && draw.src) spawn.set(draw.L.card, {rect: draw.src, flip: true, delay: 0});
        const ids = mineList();
        mine.hov = -1; mine.raise = -1;
        if (s.phase === 'play' && s.holder === s.you) { mine.hov = HV.h; mine.raise = HV.r; }
        mine.set(ids.map((id) => ({key: id, id, down: false})), spawn);
        T.hand.classList.toggle('target', s.phase === 'play' && s.holder === s.you);
        T.hand.classList.toggle('turn', s.phase === 'play' && s.drawer === s.you);
        const showSafe = !st || !st.playing || st.out;
        T.safe.hidden = !showSafe || s.phase === 'over';
        if (showSafe) T.safe.innerHTML = !st || !st.playing ? `<span class="hourglass">${I.hour}</span>${I.cards}` : `<span class="safe-badge">${I.check}</span>`;
    }

    function settleDeal() {
        if (!dealing || !S || view !== 'table') { dealing = false; return; }
        dealing = false;
        const gone = (S.dealt || []).filter((id) => !S.hand.includes(id));
        const rects = gone.map((id) => mine.rectOf(id));
        const mineCount = Math.floor(gone.length / 2);
        pileHold = CALM ? 0 : mineCount;
        renderPile();
        mine.set(S.hand.map((id) => ({key: id, id, down: false})), null);
        renderPill();
        if (CALM) return;
        // group pairs so both cards of one land together
        const byMotif = new Map();
        gone.forEach((id, i) => { const m = motifOf(id); if (!byMotif.has(m)) byMotif.set(m, []); byMotif.get(m).push(i); });
        let k = 0;
        for (const list of byMotif.values()) {
            for (let j = 0; j + 1 < list.length; j += 2) {
                const delay = 120 + k++ * 140;
                const a = list[j], b = list[j + 1];
                const tgt = pileTarget();
                fly(gone[a], rects[a], tgt, {delay, lift: -50});
                fly(gone[b], rects[b], tgt, {delay: delay + 50, lift: -50, done: () => { pileHold = Math.max(0, pileHold - 1); if (T) { renderPile(); bump(T.pile); } }});
            }
        }
    }
    const bump = (el) => { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); };

    function dealFlights() {
        if (CALM || !T) return;
        const d = T.deck.getBoundingClientRect(), from = {left: d.left + d.width / 2 - 22, top: d.top + 8, width: 44, height: 66};
        const others = [];
        S.seats.forEach((x, i) => { if (x && x.playing && i !== S.you) others.push(i); });
        const rounds = others.length > 7 ? 2 : 3;
        for (let k = 0; k < rounds; k++) {
            others.forEach((i, j) => {
                const to = cardRectAt(seatRect(i), 26);
                fly(-1, from, to, {down: true, delay: 100 + (k * others.length + j) * 45, dur: 420, fade: true});
            });
        }
        bump(T.deck);
    }

    function flyDraw(L, src, partner, partnerRect) {
        const me = S.you;
        const settle = () => { pileHold = Math.max(0, pileHold - 1); if (T) { renderPile(); bump(T.pile); } };
        if (CALM || !src) { if (L.pair >= 0) settle(); return; }
        if (L.to === me) {
            if (L.pair >= 0) {
                const tgt = pileTarget();
                const mid = cardRectAt(T.mineEl.getBoundingClientRect(), 90);
                // the drawn card slides in and flips, then the pair goes down together
                fly(L.card, src, mid, {flip: true, dur: 460, hold: true, done: (node) => {
                    fly(L.card, mid, tgt, {delay: 200, done: settle, from: node});
                    if (partnerRect) fly(partner, partnerRect, tgt, {delay: 160});
                }});
            }
            return;
        }
        const dst = cardRectAt(seatRect(L.to), 30);
        const known = L.card >= 0;
        fly(known ? L.card : -1, src, dst, {down: !known, dur: 480, fade: L.pair < 0, done: L.pair >= 0 ? () => {
            const tgt = pileTarget(), big = cardRectAt(seatRect(L.to), 46);
            fly(pairId(L.pair), big, tgt, {flip: true, delay: 40});
            fly(pairId(L.pair), big, tgt, {flip: true, delay: 110, done: settle});
        } : null});
    }

    // one card in flight above everything; transform and opacity only
    function fly(id, from, to, o) {
        o = o || {};
        if (o.from) o.from.remove();
        if (!from || !to || CALM || !T) { if (o.done) o.done(); return; }
        const c = cardNode(id, o.down || o.flip || id < 0);
        c.classList.add('flyer');
        const w = to.width;
        c.style.cssText = `width:${w}px;--cw:${w}px;left:${to.left}px;top:${to.top}px`;
        T.fly.appendChild(c);
        const dx = from.left - to.left, dy = from.top - to.top, k = from.width / w;
        const dur = o.dur || 440, delay = o.delay || 0;
        const lift = o.lift == null ? -36 : o.lift;
        if (o.flip) setTimeout(() => c.classList.remove('down'), delay + dur * .3);
        const frames = [
            {transform: `translate(${dx}px,${dy}px) scale(${k})`, opacity: 1},
            {transform: `translate(${dx * .45}px,${dy * .45 + lift}px) scale(${(k + 1) / 2 * 1.12}) rotate(-7deg)`, opacity: 1, offset: .5},
            {transform: 'none', opacity: o.fade ? 0 : 1},
        ];
        const a = c.animate(frames, {duration: dur, delay, easing: 'cubic-bezier(.3,.7,.35,1)', fill: 'both'});
        let ended = false;
        const end = () => { if (ended) return; ended = true; if (o.hold && o.done) o.done(c); else { c.remove(); if (o.done) o.done(); } };
        a.onfinish = end;
        // a hidden tab never finishes its animations; this keeps the layer from filling up
        setTimeout(() => { if (!ended) { a.cancel(); end(); } }, delay + dur + 600);
    }

    function confetti(rect, n) {
        if (CALM || !rect || !T) return;
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const colors = ['#FFD84A', '#4FD1B5', '#FF7A8A', '#7DB7FF', '#FFFFFF', '#B58CFF'];
        for (let i = 0; i < n; i++) {
            const p = document.createElement('i');
            p.className = 'confetti';
            p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]}`;
            T.fly.appendChild(p);
            const ang = (i / n) * Math.PI * 2 + Math.random() * .5, dist = 40 + Math.random() * 50;
            const x = Math.cos(ang) * dist, y = Math.sin(ang) * dist - 30;
            p.animate([
                {transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1},
                {transform: `translate(calc(${x}px - 50%),calc(${y}px - 50%)) scale(1) rotate(${200 + i * 37}deg)`, opacity: 1, offset: .55},
                {transform: `translate(calc(${x * 1.2}px - 50%),calc(${y + 60}px - 50%)) scale(.8) rotate(${360 + i * 50}deg)`, opacity: 0},
            ], {duration: 900 + Math.random() * 300, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both'}).onfinish = () => p.remove();
        }
    }

    function paintHover() {
        if (view !== 'table' || !S || !T) return;
        const s = S;
        if (s.phase === 'play' && s.holder === s.you) { mine.hov = HV.h; mine.raise = HV.r; mine.layout(); }
        if (theirs.owner >= 0) { theirs.hov = s.drawer === s.you ? -1 : HV.h; theirs.raise = HV.r; theirs.layout(); }
    }

    // --- input: drawing from the holder --------------------------------------------------

    let drawing = false, down = null;
    const canDraw = () => !!(S && S.phase === 'play' && S.you >= 0 && S.drawer === S.you && theirs.owner === S.holder && !drawing);
    function setPick(slot) {
        if (slot === theirs.pick) return;
        theirs.pick = slot;
        theirs.layout();
        sendHover(slot);
    }
    function bindTheirs() {
        const el = T.theirsEl;
        const inside = (e) => { const r = el.getBoundingClientRect(); return e.clientY > r.top - 40 && e.clientY < r.bottom + 30 && e.clientX > r.left - 20 && e.clientX < r.right + 20; };
        el.addEventListener('pointerdown', (e) => {
            if (!canDraw()) return;
            e.preventDefault();
            try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            down = {id: e.pointerId, x: e.clientX, y: e.clientY, prev: theirs.pick, moved: false};
            setPick(theirs.slotAt(e.clientX));
        });
        el.addEventListener('pointermove', (e) => {
            if (!canDraw()) return;
            if (down && e.pointerId === down.id) {
                if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 12) down.moved = true;
                setPick(inside(e) ? theirs.slotAt(e.clientX) : -1);
            } else if (!down && e.pointerType === 'mouse') setPick(theirs.slotAt(e.clientX));
        });
        el.addEventListener('pointerup', (e) => {
            if (!down || e.pointerId !== down.id) return;
            const d = down;
            down = null;
            if (!canDraw() || !inside(e)) return;
            const slot = theirs.slotAt(e.clientX);
            if (slot === theirs.pick && slot >= 0 && (d.prev === slot || d.moved || e.pointerType === 'mouse')) drawCard(slot);
        });
        el.addEventListener('pointercancel', () => { down = null; });
        el.addEventListener('pointerleave', (e) => { if (!down && e.pointerType === 'mouse' && canDraw()) setPick(-1); });
    }
    async function drawCard(slot) {
        drawing = true;
        const node = theirs.nodes.get(theirs.keys[slot]);
        if (node) node.classList.add('taking');
        clearTimeout(hvTimer); hvTimer = 0;
        try { applyState(await post('/draw', {turn: S.turn, slot})); } catch (e) { if (node) node.classList.remove('taking'); if (e.status === 404) gone(); else refetch(0); }
        drawing = false;
    }

    let hvTimer = 0, hvLast = 0, hvWant = -1, hvSent = -1, hvSentTurn = -1;
    function sendHover(slot) {
        hvWant = slot;
        if (hvTimer) return;
        hvTimer = setTimeout(flushHover, Math.max(0, 80 - (now() - hvLast)));
    }
    function flushHover() {
        hvTimer = 0;
        if (!S || S.drawer !== S.you || S.phase !== 'play') return;
        if (hvWant === hvSent && hvSentTurn === S.turn) return;
        hvLast = now(); hvSent = hvWant; hvSentTurn = S.turn;
        post('/hover', {turn: S.turn, slot: hvWant}).catch(() => {});
    }

    // --- input: your own hand (drag to reorder, tap to raise) ----------------------------

    let press = null;
    function bindMine() {
        const el = T.mineEl;
        el.addEventListener('pointerdown', (e) => {
            const node = e.target.closest('.pc');
            if (!node || dealing || !S || S.phase === 'lobby') return;
            const key = mine.keyOfNode(node);
            if (key == null) return;
            e.preventDefault();
            try { el.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            press = {id: e.pointerId, key, x: e.clientX, y: e.clientY, drag: false};
        });
        el.addEventListener('pointermove', (e) => {
            if (!press || e.pointerId !== press.id) return;
            const dx = e.clientX - press.x, dy = e.clientY - press.y;
            if (!press.drag && Math.hypot(dx, dy) > 8 && mine.keys.length > 1 && mine.nodes.has(press.key)) {
                press.drag = true;
                const p = mine.pos.get(press.key);
                mine.drag = {key: press.key, idx: mine.keys.indexOf(press.key), bx: p ? p.x : 0, by: p ? p.y : 0};
                mine.nodes.get(press.key).classList.add('dragging');
            }
            if (press.drag && mine.drag) {
                const g = mine.geo, d = mine.drag, node = mine.nodes.get(d.key);
                const x = clamp(d.bx + dx, -g.cw * .3, g.W - g.cw * .7), y = d.by + clamp(dy, -70, 30);
                node.style.transform = `translate3d(${x}px,${y - 14}px,0) scale(1.08)`;
                const idx = clamp(Math.round((x - g.x0) / (g.gap || 1)), 0, g.n - 1);
                if (idx !== d.idx) { d.idx = idx; mine.layout(); }
            }
        });
        const end = (e, cancel) => {
            if (!press || e.pointerId !== press.id) return;
            const p = press;
            press = null;
            if (p.drag && mine.drag) {
                const node = mine.nodes.get(mine.drag.key);
                if (node) node.classList.remove('dragging');
                const order = cancel ? mine.keys : mine.order();
                const raisedKey = mine.raise >= 0 ? mine.keys[mine.raise] : null;
                mine.drag = null;
                const changed = order.some((k, i) => k !== mine.keys[i]);
                mine.keys = order.slice();
                if (raisedKey != null) { HV.r = order.indexOf(raisedKey); mine.raise = HV.r; }
                mine.layout();
                if (changed) sendOrder(order.slice());
            } else if (!cancel) tapMine(p.key);
        };
        el.addEventListener('pointerup', (e) => end(e, false));
        el.addEventListener('pointercancel', (e) => end(e, true));
    }
    function tapMine(key) {
        if (!(S.phase === 'play' && S.holder === S.you)) {
            const n = mine.nodes.get(key);
            if (n) { n.classList.remove('peek'); void n.offsetWidth; n.classList.add('peek'); }
            return;
        }
        const slot = mine.keys.indexOf(key);
        HV.r = HV.r === slot ? -1 : slot;
        mine.raise = HV.r;
        mine.layout();
        sendRaise(HV.r, HV.r >= 0 ? key : -1);
    }
    let raiseBusy = false, raiseWant = null;
    // The card id goes along: an order still on its way would make the slot point elsewhere.
    async function sendRaise(slot, card) {
        raiseWant = {slot, card};
        if (raiseBusy) return;
        raiseBusy = true;
        while (raiseWant != null) {
            const s = raiseWant;
            raiseWant = null;
            try { await post('/raise', s); } catch (_) { /* the next state corrects it */ }
            await new Promise((r) => setTimeout(r, 120));
        }
        raiseBusy = false;
    }
    let orderBusy = false, orderNext = null;
    async function sendOrder(order) {
        orderPending = order;
        orderNext = order;
        if (orderBusy) return;
        orderBusy = true;
        while (orderNext) {
            const o = orderNext;
            orderNext = null;
            try {
                const st = await post('/order', {hand: o});
                if (!orderNext && orderPending === o) orderPending = null;
                applyState(st);
            } catch (e) { orderPending = null; orderNext = null; refetch(0); }
        }
        orderBusy = false;
    }
    let shuffleAt = 0;
    async function doShuffle() {
        if (now() - shuffleAt < 600 || !S) return;
        shuffleAt = now();
        orderPending = null;
        if (T) { bump(T.mineEl); T.shuffle.classList.add('spin'); setTimeout(() => T && T.shuffle.classList.remove('spin'), 500); }
        try { applyState(await post('/shuffle', {})); } catch (e) { refetch(0); }
    }

    // --- game over -----------------------------------------------------------------------

    function renderOver(animate) {
        const s = S, L = s.loser, ls = seatOf(L), iHost = s.host === s.you && s.you >= 0;
        const players = [];
        s.seats.forEach((st, i) => { if (st && st.playing) players.push({i, st}); });
        players.sort((a, b) => b.st.peters - a.st.peters || a.i - b.i);
        const host = seatOf(s.host);
        T.overHost.innerHTML = `
        <div class="over-veil${animate ? ' anim' : ''}">
            <div class="over-card">
                <div class="reveal">
                    <div class="loser-av${ls ? '' : ' nobody'}">
                        ${ls ? discHtml(Object.assign({}, ls, {soot: false}), '<i class="soot land"></i>') : ''}
                        <div class="peter-flip"><div class="pc big">${faceHtml(0)}${BACK}</div></div>
                        ${ls ? `<div class="puffs">${'<i></i>'.repeat(8)}</div><span class="nm">${esc(ls.name)}</span>` : ''}
                    </div>
                </div>
                <div class="scores">${players.map(({i, st}) => `<div class="sc${i === L ? ' lose' : ''}${i === s.you ? ' me' : ''}">${discHtml(st, i !== L ? `<b class="ok">${I.check}</b>` : '')}<b class="pts">${I.cat}${st.peters}</b></div>`).join('')}</div>
                ${deckHtml()}
                <div class="dock">${iHost
                    ? `<button class="big-btn" data-act="again" aria-label="Again" ${present() < 2 ? 'disabled' : ''}>${I.again}</button>`
                    : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span></div>`}</div>
            </div>
        </div>`;
        if (animate && !CALM) {
            setTimeout(() => { if (!T) return; const r = T.overHost.querySelector('.scores'); if (r) r.querySelectorAll('.sc:not(.lose) .disc').forEach((d, k) => setTimeout(() => confetti(d.getBoundingClientRect(), 10), k * 90)); }, 1500);
        }
    }
    function closeOver() {
        if (T && T.overHost) T.overHost.innerHTML = '';
        overShown = false;
    }

    // --- toasts, banner ------------------------------------------------------------------

    let toastEl = null, toastTimer = 0;
    function toast(html) {
        if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; document.body.appendChild(toastEl); }
        toastEl.innerHTML = html;
        toastEl.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
    }
    let bannerEl = null;
    function banner(on) {
        if (!bannerEl) { bannerEl = document.createElement('div'); bannerEl.className = 'banner'; bannerEl.innerHTML = `${I.wifi}<span class="hourglass">${I.hour}</span>`; document.body.appendChild(bannerEl); }
        bannerEl.classList.toggle('show', !!on && !!code);
    }

    // --- wiring --------------------------------------------------------------------------

    app.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        act(b.dataset.act, b);
    });
    document.addEventListener('click', (e) => {
        const b = e.target.closest('.veil [data-act]');
        if (!b || b.disabled) return;
        act(b.dataset.act, b);
    });
    function act(a, b) {
        switch (a) {
            case 'help': openHelp(); break;
            case 'close': closeSheets(); break;
            case 'keypad': openKeypad(); break;
            case 'new': createRoom(); break;
            case 'pick': openPicker(); break;
            case 'pick-ok': if (picker) picker.ok(b); break;
            case 'retry': if (retryFn) retryFn(); break;
            case 'share': share(); break;
            case 'shuffle': doShuffle(); break;
            case 'deck': setDeck(b.dataset.deck); break;
            case 'deal': case 'again':
                b.disabled = true;
                post('/start', {game: S.game}).then(applyState).catch(() => refetch(0)).finally(() => { b.disabled = false; });
                break;
            case 'leave': {
                const st = S && seatOf(S.you);
                const risky = S && (S.phase === 'play' || S.phase === 'deal') && st && st.playing && !st.out;
                if (risky && now() - leaveArmed > 2500) {
                    leaveArmed = now();
                    b.classList.add('armed');
                    setTimeout(() => b.classList.remove('armed'), 2500);
                    break;
                }
                leave();
                break;
            }
            default: break;
        }
    }

    function dropTable() {
        if (tableObserver) { tableObserver.disconnect(); tableObserver = null; }
        T = null;
    }
    function relayout() {
        if (view !== 'table' || !T) return;
        mine.layout(); theirs.layout(); placeToken(); drawLink();
    }
    addEventListener('resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(relayout); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && code) refetch(0); });
    addEventListener('online', () => { if (view === 'offline' && retryFn) retryFn(); else if (code) mend(); });
    addEventListener('offline', () => banner(true));

    function boot() {
        const c = linkCode();
        if (!MOCK && !navigator.onLine) { renderOffline(boot); return; }
        if (MOCK && AT) { joinRoom('4827', false); return; }
        if (c) { joinRoom(c, store.room !== c); return; }
        renderStart();
    }

    // --- ?mock=N: a fake room for layout work, never loaded without the query ----------------

    const mock = MOCK ? (() => {
        const N = MOCK, NAMES = ['You', 'Ana', 'Ben', 'Cleo', 'Dan', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jule', 'Kai'];
        const PAIRS = [0, 0, 7, 9, 12, 14, 17, 20, 23, 26, 29, 32, 35];
        const rnd = (n) => Math.floor(Math.random() * n);
        let listen = null, frozen = !!AT && AT !== 'play', plan = null, joined = false;
        const m = {code: '4827', version: 1, deck: 'auto', phase: 'lobby', game: 0, turn: 0, drawer: -1, holder: -1, table: [], last: null, hover: -1, raised: -1, loser: -1, dealt: null, ends: 0,
            seats: NAMES.slice(0, N).map((name, i) => ({name: i ? name : (store.name || 'You'), avatar: i ? (i * 11 + 4) % 35 : store.avatar, hand: [], peters: i === 2 ? 2 : i === 4 ? 1 : 0, soot: i === 2, connected: i !== 5, away: i === 6, left: false, playing: false}))};
        m.seats.forEach((s, i) => { if (i && s.avatar === store.avatar) s.avatar = (s.avatar + 17) % 35; });
        const holds = (i) => m.seats[i].hand.length > 0;
        const after = (i) => { for (let k = 1; k <= N; k++) { const j = (i + k) % N; if (holds(j)) return j; } return -1; };
        const emit = (d) => { if (listen) setTimeout(() => listen && listen(d), 20); };
        const bumpV = () => { m.version++; emit(viewOf()); };
        const mo = (id) => ((id - 1) >> 1) % 35;
        function strip(hand) {
            const seen = new Map(), out = [], laid = [];
            for (const id of hand) {
                if (!id) { out.push(id); continue; }
                if (seen.has(mo(id))) { out.splice(out.indexOf(seen.get(mo(id))), 1); seen.delete(mo(id)); laid.push(mo(id)); } else { seen.set(mo(id), id); out.push(id); }
            }
            return {out, laid};
        }
        function viewOf() {
            const l = m.last;
            const short = m.deck === 'short' || (m.deck === 'auto' && N >= 6);
            return {code: m.code, version: m.version, deck: m.deck, short, minutes: Math.ceil((short ? [0, 0, 3, 8, 12, 21, 34, 50, 69, 92, 127, 159, 201] : [0, 0, 8, 20, 35, 55, 80, 110, 160, 220, 300, 380, 470])[N] * 3 / 60), motifs: 35, build: 'mock', you: 0, host: 0, phase: m.phase, game: m.game, turn: m.turn, drawer: m.drawer, holder: m.holder,
                turnLeftMs: m.phase === 'play' ? Math.max(0, m.ends - Date.now()) : null, turnMs: 12000, dealLeftMs: m.phase === 'deal' ? Math.max(0, m.ends - Date.now()) : 0,
                seats: m.seats.map((s) => ({name: s.name, avatar: s.avatar, cards: s.hand.length, pairs: 0, peters: s.peters, soot: s.soot, connected: s.connected, away: s.away, left: s.left, playing: s.playing, out: s.playing && !s.hand.length})),
                hand: m.seats[0].hand.slice(), dealt: m.phase === 'deal' ? m.dealt : null, table: m.table.slice(),
                last: l && Object.assign({}, l, {card: l.from === 0 || l.to === 0 ? l.card : -1}), hover: m.hover, raised: m.raised, loser: m.loser};
        }
        function start() {
            const deck = [];
            const P = viewOf().short ? [0, 0, 4, 5, 6, 7, 9, 10, 12, 13, 15, 16, 18][N] : PAIRS[N];
            for (let id = 0; id <= 2 * P; id++) deck.splice(rnd(deck.length + 1), 0, id);
            m.seats.forEach((s) => { s.hand = []; s.playing = true; });
            deck.forEach((id, k) => m.seats[(k + 1) % N].hand.push(id));
            m.table = [];
            m.dealt = m.seats[0].hand.slice();
            m.seats.forEach((s) => { const r = strip(s.hand); s.hand = r.out; m.table.push(...r.laid); });
            Object.assign(m, {phase: 'deal', game: m.game + 1, turn: 0, last: null, loser: -1, hover: -1, raised: -1, drawer: -1, holder: -1, ends: Date.now() + 2600});
        }
        function play(d) { if (!holds(d)) d = after(d); m.phase = 'play'; m.drawer = d; m.holder = after(d); m.ends = Date.now() + 12000; plan = null; }
        function draw(slot, auto) {
            const from = m.holder, to = m.drawer, hand = m.seats[from].hand;
            slot = clamp(slot, 0, hand.length - 1);
            const card = hand.splice(slot, 1)[0], dh = m.seats[to].hand;
            const k = card ? dh.findIndex((x) => x && mo(x) === mo(card)) : -1;
            let pair = -1;
            if (k >= 0) { dh.splice(k, 1); pair = mo(card); m.table.push(pair); } else dh.push(card);
            m.turn++;
            m.last = {turn: m.turn, from, to, slot, card, pair, auto: !!auto};
            m.hover = m.raised = -1;
            const left = m.seats.map((_, i) => i).filter(holds);
            if (left.length <= 1) {
                Object.assign(m, {phase: 'over', loser: left.length ? left[0] : -1, drawer: -1, holder: -1});
                m.seats.forEach((s) => { s.soot = false; });
                if (m.loser >= 0) { m.seats[m.loser].peters++; m.seats[m.loser].soot = true; }
            } else play(after(to));
        }
        function preset() {
            if (!AT || AT === 'lobby') return;
            start();
            if (AT === 'deal') return;
            play(1 % N);
            for (let g = 0; g < N && m.seats.filter((s) => s.hand.length).length > 3; g++) draw(rnd(m.seats[m.holder].hand.length));
            if (AT === 'over') { while (m.phase === 'play') draw(rnd(m.seats[m.holder].hand.length)); return; }
            if (AT === 'play') return;
            if (!holds(0)) m.seats[0].hand.push(m.seats[after(0)].hand.pop());
            if (AT === 'mine') play(0);
            else if (AT === 'holder') { let d = N - 1; while (d > 0 && !holds(d)) d--; play(d); m.holder = 0; m.hover = 1; m.raised = 3; }
            else { play(2 % N); m.hover = 1; }
            if (AT === 'mine') m.raised = 2;
            m.last = null;
        }
        setInterval(() => {
            if (frozen) return;
            const t = Date.now();
            if (m.phase === 'deal' && t >= m.ends) { play(m.game % N); bumpV(); return; }
            if (m.phase !== 'play') return;
            if (t >= m.ends) { draw(rnd(m.seats[m.holder].hand.length), true); bumpV(); return; }
            if (m.drawer === 0) return;
            if (!plan || plan.turn !== m.turn) plan = {turn: m.turn, at: t + 1500 + rnd(1500), next: t + 300};
            const n = m.seats[m.holder].hand.length;
            if (t >= plan.at) { draw(m.raised >= 0 && rnd(3) === 0 ? m.raised : (m.hover >= 0 ? m.hover : rnd(n))); bumpV(); return; }
            if (t >= plan.next) { plan.next = t + 250 + rnd(400); m.hover = rnd(n); emit({hv: m.turn, v: m.version, h: m.hover, r: m.raised}); }
        }, 100);
        return {
            listen(fn) { listen = fn; },
            async call(path, body) {
                await new Promise((r) => setTimeout(r, 30));
                if (path === '/api/name') return null;
                if (path === '/api/peter/rooms') return {code: m.code};
                const a = path.split('/').pop();
                const me = m.seats[0];
                switch (a) {
                    case 'join': if (!joined) { joined = true; if (body && Number.isInteger(body.avatar)) me.avatar = body.avatar; me.name = store.name || 'You'; preset(); } return viewOf();
                    case 'leave': return {error: 'ok'};
                    case 'me':
                        if (body.avatar != null && m.seats.some((s, i) => i && s.avatar === body.avatar)) throw Object.assign(new Error('that animal is taken'), {status: 409});
                        if (body.name != null) me.name = body.name;
                        if (body.avatar != null) me.avatar = body.avatar;
                        break;
                    case 'start': start(); break;
                    case 'deck': m.deck = body.deck; break;
                    case 'draw':
                        if (m.phase !== 'play' || m.drawer !== 0 || body.turn !== m.turn) throw Object.assign(new Error('no'), {status: 409});
                        draw(body.slot); break;
                    case 'order': me.hand = body.hand.slice(); break;
                    case 'shuffle': me.hand.sort(() => Math.random() - .5); break;
                    case 'raise': m.raised = body.slot; emit({hv: m.turn, v: m.version, h: m.hover, r: m.raised}); return null;
                    case 'hover': m.hover = body.slot; return null;
                    default: return viewOf();
                }
                bumpV();
                return viewOf();
            },
        };
    })() : null;

    boot();
})();
