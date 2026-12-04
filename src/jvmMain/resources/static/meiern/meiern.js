// Meiern: the page. The server rolls and judges; this draws its state and sends taps.
// Every action and state reads without words: dice, numbers, icons, colour and motion.
(() => {
    'use strict';

    const app = document.getElementById('app');
    const Q = new URLSearchParams(location.search);
    const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const AV = '/static/peter/img/';
    const IMG = '/static/meiern/img/';
    const CODE_RE = /^\d{4}$/;
    const TINT = ['#F8D2B8', '#D9CBEF', '#E9D2BC', '#F6D6DE', '#EAD9C4', '#CFEBC8', '#CFE3F2', '#DCE0E4', '#F7E2A8', '#E8E8E8', '#F8D0D8', '#F9E9A8', '#DCE3D2', '#D6DBE4', '#CDEBDD', '#F6DFB5', '#E6DED6', '#F1D9C2'];
    /** Every value, weakest first; the server's `MeiernRoom.ORDER`. Only for greying out the picker. */
    const ORDER = [31, 32, 41, 42, 43, 51, 52, 53, 54, 61, 62, 63, 64, 65, 11, 22, 33, 44, 55, 66, 21];
    const MAEX = 21;

    const store = (() => { try { return JSON.parse(localStorage.getItem('meiern.v1')) || {}; } catch (_) { return {}; } })();
    const save = () => { try { localStorage.setItem('meiern.v1', JSON.stringify(store)); } catch (_) { /* private mode */ } };
    if (!Number.isInteger(store.avatar)) store.avatar = Math.floor(Math.random() * 35);

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    const now = () => performance.now();
    const $ = (sel, root) => (root || document).querySelector(sel);
    const avatars = () => (S && S.avatars) || 35;
    const tint = (m) => TINT[m % TINT.length];
    const rank = (v) => ORDER.indexOf(v);
    const isPair = (v) => v % 11 === 0;

    const I = {
        exit: '<svg viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>',
        help: '<svg viewBox="0 0 24 24"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.2-1.5 2.3"/><circle cx="12" cy="18" r=".6" class="dot"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
        check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
        cross: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
        minus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
        retry: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
        again: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 13.7-5.7L20 8.5"/><path d="M20 3.5v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.7L4 15.5"/><path d="M4 20.5v-5h5"/></svg>',
        pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
        person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.2-6.5 8-6.5s7 2 8 6.5"/></svg>',
        cloud: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18z"/><path d="M4 4l16 16"/></svg>',
        back: '<svg viewBox="0 0 24 24"><path d="M14 6l-6 6 6 6"/></svg>',
        del: '<svg viewBox="0 0 24 24"><path d="M9 5h11v14H9l-6-7 6-7z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>',
        arrow: '<svg viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6"/></svg>',
        up: '<svg viewBox="0 0 24 24"><path d="M12 20V5M6 11l6-6 6 6"/></svg>',
        hour: '<svg viewBox="0 0 24 24"><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/></svg>',
        door: '<svg viewBox="0 0 24 24"><path d="M5 21h14M7 21V4h10v17"/><circle cx="14" cy="12.5" r=".8" class="dot"/></svg>',
        eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
        eyeOff: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/></svg>',
        thumb: '<svg viewBox="0 0 24 24"><path d="M7 10v11H4V10h3z"/><path d="M7 10l4-7c1.4 0 2.5 1.1 2.3 2.5L12.8 9H19a2 2 0 0 1 2 2.3l-1.3 7.5A2.5 2.5 0 0 1 17.2 21H7"/></svg>',
        glass: '<svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21"/></svg>',
        lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
        crown: '<svg viewBox="0 0 24 24" class="fill"><path d="M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5L3 8z"/></svg>',
        play: '<svg viewBox="0 0 24 24" class="fill"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
        wifi: '<svg viewBox="0 0 24 24"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r=".8" class="dot"/><path d="M3 3l18 18"/></svg>',
        zz: '<svg viewBox="0 0 24 24"><path d="M5 7h6l-6 7h6M14 4h5l-5 6h5"/></svg>',
        keypad: '<svg viewBox="0 0 24 24" class="fill"><circle cx="6" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="11" r="2"/><circle cx="18" cy="11" r="2"/><circle cx="6" cy="17" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="18" cy="17" r="2"/><circle cx="12" cy="22" r="1.6"/></svg>',
        shakeL: '<svg viewBox="0 0 24 24" class="motion"><path d="M4 7c-1.5 3-1.5 7 0 10M7.5 9c-.8 2-.8 4 0 6"/></svg>',
        shakeR: '<svg viewBox="0 0 24 24" class="motion"><path d="M20 7c1.5 3 1.5 7 0 10M16.5 9c.8 2 .8 4 0 6"/></svg>',
    };

    // --- pictures ------------------------------------------------------------------------

    const PIPS = {1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};
    const dieHtml = (n, cls) => `<i class="die${cls ? ' ' + cls : ''}" data-n="${n || 0}">${n ? PIPS[n].map((p) => `<b class="p${p}"></b>`).join('') : ''}</i>`;
    const pairHtml = (v, cls) => `<span class="dpair${cls ? ' ' + cls : ''}">${dieHtml(Math.floor(v / 10))}${dieHtml(v % 10)}</span>`;
    const kindOf = (v) => (v === MAEX ? 'maex' : isPair(v) ? 'pair' : '');
    const valHtml = (v, cls) => `<span class="val ${kindOf(v)}${cls ? ' ' + cls : ''}">${v === MAEX ? `<i class="vc">${I.crown}</i>` : ''}<b>${v}</b></span>`;
    const cupImg = (cls) => `<img class="cup-img${cls ? ' ' + cls : ''}" src="${IMG}cup.webp" alt="" draggable="false">`;
    const matImg = (cls) => `<img class="mat${cls ? ' ' + cls : ''}" src="${IMG}mat.webp" alt="" draggable="false">`;
    const faceOf = (avatar) => `<span class="face" style="--t:${tint(avatar)};background-image:url(${AV}a${avatar}.webp)"></span>`;
    const discHtml = (seat, extra, cls) => `<span class="disc${cls ? ' ' + cls : ''}">${faceOf(seat.avatar)}${extra || ''}</span>`;
    const livesHtml = (n) => `<b class="lv">${matImg()}<em>${n}</em></b>`;

    // --- net -----------------------------------------------------------------------------

    let code = null;
    async function call(method, path, body) {
        const opt = {method, cache: 'no-store'};
        if (method !== 'GET') { opt.headers = {'Content-Type': 'application/json'}; opt.body = JSON.stringify(body || {}); }
        const r = await fetch(path, opt);
        if (r.status === 204) return null;
        const data = await r.json().catch(() => null);
        if (!r.ok) throw Object.assign(new Error((data && data.error) || 'error'), {status: r.status});
        return data;
    }
    const roomPath = (p, c) => `/api/meiern/rooms/${c || code}${p}`;
    const post = (p, body) => call('POST', roomPath(p), body);

    let es = null, esOpened = false, mendTimer = 0, mendTries = 0, refTimer = 0;
    function openStream() {
        closeStream();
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
        if ('lf' in d) onLift(d); else applyState(d);
    }

    // --- state ---------------------------------------------------------------------------

    let S = null, view = '';
    let rejoining = false;
    function applyState(st) {
        // A late answer for a room already left must not redraw it.
        if (!st || st.code == null || st.code !== code) return;
        if (S && st.version <= S.version) return;
        const old = S;
        S = st;
        if (st.you < 0 && store.room === code && !rejoining) rejoin();
        if (st.phase === 'lobby') { renderLobby(); if (picker) picker.refresh(); return; }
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
    function onLift(d) {
        if (!S) return;
        if (d.v > S.version) refetch();
        if (d.lf !== S.turn || S.actor === S.you) return;
        setLift(d.a, true);
    }
    const seatOf = (i) => (S && i >= 0 ? S.seats[i] : null);
    const present = () => S.seats.filter((x) => x && !x.left).length;
    const alive = (st) => st && st.playing && !st.left && st.lives > 0;
    function nextAlive(from) {
        for (let k = 1; k <= S.seats.length; k++) { const i = (from + k) % S.seats.length; if (alive(S.seats[i])) return i; }
        return -1;
    }
    function legal(v) {
        if (!S.claim) return true;
        if (S.claim === MAEX) return v === MAEX && !S.maexFinal;
        return rank(v) > rank(S.claim);
    }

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
                <div class="hero-art">
                    <span class="hero-dice">${dieHtml(2, 'h1')}${dieHtml(1, 'h2')}</span>
                    ${cupImg('hero-cup')}
                </div>
                <h1>Meiern</h1>
                <div class="hero-sub">${valHtml(MAEX)}</div>
            </div>
            ${note ? `<div class="note">${I.door}<span>${esc(note)}</span></div>` : ''}
            <button class="me-btn" data-act="pick" aria-label="Your name and animal">
                <span class="disc lg">${faceOf(store.avatar)}<i class="edit">${I.pencil}</i></span>
                <b>${store.name ? esc(store.name) : I.person}</b>
            </button>
            <div class="dock col">
                <button class="big-btn" data-act="new" aria-label="New room"><span class="ic-stack">${cupImg('btn-cup')}<i>${I.plus}</i></span></button>
                <button class="big-btn alt" data-act="keypad" aria-label="Join with a code">${I.keypad}<span class="dots4"><i></i><i></i><i></i><i></i></span></button>
            </div>
        </div>`;
        if (!store.picked) setTimeout(() => view === 'start' && !picker && openPicker(), 350);
    }

    let busy = false;
    async function createRoom() {
        if (busy) return;
        if (!navigator.onLine) { renderOffline(renderStart); return; }
        busy = true;
        try {
            await call('POST', '/api/name', {name: store.name || ''});
            const {code: c} = await call('POST', '/api/meiern/rooms', {});
            await enterRoom(c, false);
        } catch (e) { failJoin(e, () => renderStart()); } finally { busy = false; }
    }
    async function joinRoom(c, showPicker) {
        if (busy) return;
        if (!navigator.onLine) { renderOffline(() => joinRoom(c, showPicker)); return; }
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
        const go = `<span class="go">${I.arrow}</span>`;
        const av = (m, cls) => `<span class="disc sm${cls ? ' ' + cls : ''}">${faceOf(m)}</span>`;
        sheet('help', `
            <button class="tool small x" data-act="close" aria-label="Close">${I.back}</button>
            <ol class="steps">
                ${step(1, `<div class="ill-row"><span class="mini-cup shaking">${cupImg()}</span>${go}<span class="mini-cup lifted">${pairHtml(53)}${cupImg()}</span><span class="ic gold">${I.eye}</span></div>`)}
                ${step(2, `<div class="ill-row">${av(8)}${valHtml(42, 'sm')}<span class="ic">${I.up}</span>${valHtml(54, 'sm hot')}${go}${av(5)}</div>`)}
                ${step(3, `<div class="ill-row col"><div class="ill-row">${av(5)}<span class="mini-btn yes">${I.thumb}</span>${go}<span class="mini-cup shaking">${cupImg()}</span></div><div class="ill-row">${av(5)}<span class="mini-btn no">${I.glass}</span>${go}<span class="mini-cup lifted">${pairHtml(32)}${cupImg()}</span></div></div>`)}
                ${step(4, `<div class="ill-row col"><div class="ill-row">${valHtml(54, 'sm')}<span class="ic">&gt;</span>${pairHtml(32, 'sm')}<span class="ic red">${I.cross}</span>${av(8)}${matImg('fly-mat')}<b class="minus">-1</b></div><div class="ill-row">${valHtml(54, 'sm')}<span class="ic">&le;</span>${pairHtml(61, 'sm')}<span class="ic green">${I.check}</span>${av(5)}${matImg('fly-mat')}<b class="minus">-1</b></div></div>`)}
                ${step(5, `<div class="ill-row rank">${valHtml(MAEX, 'sm')}<span class="gt">&gt;</span>${valHtml(66, 'sm')}<span class="gt">&gt;</span><span class="dots">&middot;&middot;</span>${valHtml(11, 'sm')}<span class="gt">&gt;</span>${valHtml(65, 'sm')}<span class="gt">&gt;</span><span class="dots">&middot;&middot;</span>${valHtml(31, 'sm')}</div>`)}
                ${step(6, `<div class="ill-row">${av(8, 'out')}<span class="lv zero">${matImg()}<em>0</em></span>${go}${av(3, 'win')}<span class="ic gold crown-ic">${I.crown}</span></div>`)}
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
        const mine = S && S.you >= 0 ? seatOf(S.you) : null;
        let pickAv = mine ? mine.avatar : store.avatar;
        const v = sheet('picker', `
            <label class="name-field">${I.pencil}<input id="pk-name" maxlength="16" autocomplete="nickname" enterkeyhint="done" spellcheck="false" placeholder="..." value="${esc(mine ? mine.name : (store.name || ''))}"></label>
            <div class="av-grid"></div>
            <button class="big-btn" data-act="pick-ok" aria-label="Done">${I.check}</button>`);
        const grid = v.querySelector('.av-grid'), input = v.querySelector('#pk-name');
        const draw = () => {
            const taken = new Set();
            if (S) S.seats.forEach((s, i) => { if (s && !s.left && i !== S.you) taken.add(s.avatar); });
            let html = '';
            for (let m = 0; m < avatars(); m++) html += `<button class="av-opt${m === pickAv ? ' on' : ''}${taken.has(m) ? ' taken' : ''}" data-m="${m}" ${taken.has(m) ? 'disabled' : ''}>${faceOf(m)}</button>`;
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
        const url = `${location.origin}/meiern?r=${s.code}`;
        let qr = '';
        try { qr = window.QR ? window.QR.svg(url, 'M') : ''; } catch (_) { qr = ''; }
        let seats = '';
        s.seats.forEach((st, i) => {
            if (!st || st.left) return;
            const me = i === s.you;
            seats += `<${me ? 'button data-act="pick"' : 'div'} class="seat${me ? ' me' : ''}${st.connected ? '' : ' off'}">
                ${discHtml(st, `${i === s.host ? `<i class="crown">${I.crown}</i>` : ''}${me ? `<i class="edit">${I.pencil}</i>` : ''}${st.wins ? `<b class="wins">${I.crown}${st.wins}</b>` : ''}`)}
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
            ${settingsHtml(iHost)}
            <div class="dock">${iHost
                ? `<button class="big-btn" data-act="start" aria-label="Start" ${n < 2 ? 'disabled' : ''}>${cupImg('btn-cup')}${I.play}<b class="count">${n}</b></button>`
                : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span>${cupImg('btn-cup')}</div>`}</div>
        </div>`;
    }

    // the host's table: lives as beer mats, and the variants as picture tiles
    function settingsHtml(iHost) {
        const s = S;
        const mats = `<span class="mat-row n${s.lives}">${matImg().repeat(s.lives)}</span><b class="lives-n">${s.lives}</b>`;
        const lives = iHost
            ? `<div class="lives-pick"><button class="tool small" data-act="lives" data-d="-1" aria-label="Fewer" ${s.lives <= 1 ? 'disabled' : ''}>${I.minus}</button><div class="lives-show">${mats}</div><button class="tool small" data-act="lives" data-d="1" aria-label="More" ${s.lives >= 9 ? 'disabled' : ''}>${I.plus}</button></div>`
            : `<div class="lives-pick ro"><div class="lives-show">${mats}</div></div>`;
        const opt = (key, on, inner, label) => iHost
            ? `<button class="opt${on ? ' on' : ''}" data-act="opt" data-k="${key}" aria-label="${label}" aria-pressed="${on}">${inner}<i class="tick">${on ? I.check : I.cross}</i></button>`
            : (on ? `<span class="opt on">${inner}</span>` : '');
        const opts = [
            opt('maexDouble', s.maexDouble, `${valHtml(MAEX, 'xs')}<span class="o-ic">${I.glass}</span><span class="o-mats">${matImg()}${matImg()}</span>`, 'Wrong doubt of 21 costs two'),
            opt('blind', s.blind, `<span class="o-cup">${cupImg()}</span><span class="o-ic">${I.eyeOff}</span>`, 'Announce without looking'),
            opt('maexFinal', s.maexFinal, `${valHtml(MAEX, 'xs')}<span class="o-ic">${I.lock}</span>`, '21 cannot be beaten'),
        ].join('');
        return `<div class="setup${iHost ? '' : ' ro'}">${lives}${opts ? `<div class="opts">${opts}</div>` : ''}</div>`;
    }
    async function setting(body) {
        try { applyState(await post('/settings', body)); } catch (e) { refetch(0); }
    }

    async function share() {
        if (!S) return;
        const url = `${location.origin}/meiern?r=${S.code}`;
        if (navigator.share) {
            try { await navigator.share({title: 'Meiern', text: `Meiern ${S.code}`, url}); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        try { await navigator.clipboard.writeText(url); toast(I.check + ' ' + S.code); } catch (_) { toast(esc(url)); }
    }

    // --- the table -----------------------------------------------------------------------

    let T = null, tableObserver = null, resizeRaf = 0, leaveArmed = 0;
    let lastAct = -1, overGame = -1, overShown = false, chosen = 0, chosenTurn = -1, revealTurn = -1, cupBusy = 0;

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
                <div class="claim"></div>
                <div class="cupzone">
                    <div class="felt"></div>
                    <div class="dice">${dieHtml(0)}${dieHtml(0)}</div>
                    <div class="cup">${cupImg()}<span class="owner"></span></div>
                    <div class="cup-hint"></div>
                    <div class="verdict"></div>
                </div>
            </div>
            <div class="panel"></div>
            <svg class="links" aria-hidden="true"><defs><marker id="ah" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#FFC53D"/></marker></defs><path class="link"/></svg>
            <div class="over-host"></div>
        </div>
        <div class="fly"></div>`;
        const w = $('.wrap.table');
        T = {
            wrap: w, avs: $('.avs', w), claim: $('.claim', w), zone: $('.cupzone', w), dice: $('.dice', w), cup: $('.cup', w), owner: $('.owner', w),
            hint: $('.cup-hint', w), verdict: $('.verdict', w), panel: $('.panel', w), link: $('.link', w), overHost: $('.over-host', w), fly: $('.fly'),
            panelKey: '',
        };
        if (tableObserver) tableObserver.disconnect();
        tableObserver = new ResizeObserver(() => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(relayout); });
        ['.bar', '.ring', '.stage', '.panel'].forEach((q) => tableObserver.observe($(q, w)));
        bindCup();
        lastAct = S && S.act ? S.act.turn : -1;
        overGame = S && S.phase === 'over' ? S.game : -1;
        overShown = false;
        revealTurn = S && S.step === 'reveal' ? S.turn : -1;
    }

    function renderTable(old) {
        const s = S;
        T.wrap.querySelector('.code-n').textContent = s.code;
        const newAct = s.act && s.act.turn !== lastAct && old;
        if (s.act) lastAct = s.act.turn;
        if (s.phase !== 'over') closeOver();
        renderRing(old);
        renderClaim(old);
        renderCup(newAct ? s.act : null);
        renderPanel();
        requestAnimationFrame(drawLink);
        if (newAct) playAct(s.act, old);
        if (s.step === 'reveal' && revealTurn !== s.turn) { revealTurn = s.turn; playReveal(); }
        if (s.step !== 'reveal') T.verdict.innerHTML = '';
        if (s.phase === 'over' && overGame !== s.game) {
            overGame = s.game;
            overShown = false;
            setTimeout(() => { if (S && S.phase === 'over' && view === 'table') { overShown = true; renderOver(true); } }, old && old.phase === 'play' && !CALM ? 900 : 100);
        } else if (s.phase === 'over' && overShown) renderOver(false);
    }

    function seatDisc(i) {
        if (!T || i < 0) return null;
        return T.avs.querySelector(`[data-seat="${i}"] .disc`);
    }
    function rectOf(el) { return el ? el.getBoundingClientRect() : null; }

    function renderRing(old) {
        const s = S, list = [];
        s.seats.forEach((st, i) => { if (st) list.push(i); });
        const crowd = list.length > 8, many = list.length > 5;
        T.avs.className = `avs${many ? ' many' : ''}${crowd ? ' crowd' : ''}`;
        const clock = s.stepLeftMs != null && s.actor >= 0 && s.step !== 'reveal';
        let html = '';
        for (const i of list) {
            const st = s.seats[i];
            const cls = ['av'];
            if (i === s.you) cls.push('me');
            if (i === s.actor && s.step !== 'reveal') cls.push('actor');
            if (i === s.claimBy && s.step === 'decide') cls.push('claimer');
            if (st.out) cls.push('out');
            if (!st.playing && !st.left) cls.push('idle');
            if (st.left) cls.push('left');
            if (!st.connected && !st.left) cls.push('off');
            const ring = clock && i === s.actor ? `<svg class="ring-clock" data-t="${s.turn}" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" pathLength="100" style="animation-duration:${s.stepMs}ms;animation-delay:-${s.stepMs - s.stepLeftMs}ms"/></svg>` : '';
            const badges = `${ring}${st.playing ? livesHtml(st.lives) : ''}${st.wins ? `<b class="wins">${I.crown}${st.wins}</b>` : ''}${st.away || (!st.connected && !st.left) ? `<i class="flag">${st.away ? I.zz : I.wifi}</i>` : ''}${st.out ? `<i class="x-out">${I.cross}</i>` : ''}`;
            html += `<div class="${cls.join(' ')}" data-seat="${i}">${discHtml(st, badges)}<span class="nm">${esc(st.name) || '&nbsp;'}</span></div>`;
        }
        // Keep the clock running smoothly: only rewrite when something visible changed.
        const key = html.replace(/animation-delay:-\d+ms/g, '');
        if (key !== T.ringKey) { T.ringKey = key; T.avs.innerHTML = html; }
        if (old) {
            s.seats.forEach((st, i) => {
                const was = old.seats[i];
                if (st && was && st.playing && was.playing && st.lives < was.lives && s.step === 'reveal') {
                    const d = seatDisc(i);
                    if (d) { d.closest('.av').classList.add('hurt'); setTimeout(() => d.closest('.av') && d.closest('.av').classList.remove('hurt'), 900); }
                }
            });
        }
    }

    function renderClaim(old) {
        const s = S;
        const by = seatOf(s.claimBy);
        const key = `${s.claim}|${s.claimBy}|${s.claims.length}|${s.game}`;
        if (key === T.claimKey) return;
        T.claimKey = key;
        if (!s.claim || !by) { T.claim.innerHTML = s.phase === 'play' ? '<div class="claim-empty"><span class="val ghost"><b>?</b></span></div>' : ''; return; }
        const hist = s.claims.slice(0, -1).slice(-4).map((c) => `<span class="h-claim">${valHtml(c.value, 'xs')}</span>`).join('');
        const how = s.claims.length && s.claims[s.claims.length - 1].how !== 'look' ? `<i class="how">${I.eyeOff}</i>` : '';
        const fresh = old && old.claim !== s.claim || old && old.claimBy !== s.claimBy;
        T.claim.innerHTML = `
            <div class="ladder">${hist}</div>
            <div class="claim-now${fresh ? ' stamp' : ''}">
                ${discHtml(by, '', 'sm')}
                ${valHtml(s.claim, 'big')}
                ${pairHtml(s.claim, 'claim-dice')}
                ${how}
            </div>`;
    }

    // --- the cup -------------------------------------------------------------------------

    let lift = 0, liftSent = -1, liftAt = 0, liftTimer = 0, drag = null, peekBusy = false, autoPeek = 0;

    function renderCup(act) {
        const s = S, mineTurn = s.actor === s.you && s.you >= 0;
        const owner = seatOf(s.actor);
        T.owner.innerHTML = owner && s.phase === 'play' ? faceOf(owner.avatar) : '';
        const z = T.zone;
        z.classList.toggle('mine', mineTurn && (s.step === 'roll' || s.step === 'look'));
        z.classList.toggle('can-roll', mineTurn && s.step === 'roll');
        z.classList.toggle('can-peek', mineTurn && s.step === 'look');
        z.classList.toggle('peeked', !!s.dice);
        z.classList.toggle('hidden-dice', !s.dice && s.step !== 'reveal');
        z.classList.toggle('none', s.phase !== 'play' && s.step !== 'reveal');
        if (s.step !== 'reveal') z.classList.remove('revealing');
        // dice: mine after the peek, everyone's when the cup is lifted, blanks otherwise
        const shown = s.dice || (s.step === 'reveal' && s.reveal && s.reveal.dice) || null;
        const dk = shown ? shown.join('') : (s.rolled ? 'x' : '');
        if (dk !== T.diceKey) {
            T.diceKey = dk;
            T.dice.innerHTML = shown ? dieHtml(shown[0], 'd1') + dieHtml(shown[1], 'd2') : dieHtml(0, 'd1 blank') + dieHtml(0, 'd2 blank');
        }
        if (s.step !== 'look' && !drag && !autoPeek) setLift(0, false);
        if (s.step === 'look' && !mineTurn && !drag) setLift(s.lift, true);
        let hint = '';
        if (mineTurn && s.step === 'roll' && !cupBusy) hint = `<span class="h-tap">${I.shakeL}${I.shakeR}</span>`;
        else if (mineTurn && s.step === 'look' && !s.peeked) hint = `<span class="h-up">${I.up}</span>`;
        if (hint !== T.hintKey) { T.hintKey = hint; T.hint.innerHTML = hint; }
        if (!act) return;
        if (act.kind === 'roll' && !(act.seat === s.you && cupBusy)) shakeCup();
        if (act.kind === 'announce') passCup();
        if (act.kind === 'believe' && !(s.step === 'reveal')) pullCup();
    }

    function shakeCup() {
        if (CALM) return;
        const c = T.cup;
        c.classList.remove('shaking', 'passing', 'pulling'); void c.offsetWidth; c.classList.add('shaking');
        clearTimeout(cupBusy);
        cupBusy = setTimeout(() => { cupBusy = 0; if (T) { T.cup.classList.remove('shaking'); renderCup(null); renderPanel(); } }, 950);
    }
    function passCup() {
        if (CALM) return;
        const c = T.cup;
        c.classList.remove('shaking', 'passing', 'pulling'); void c.offsetWidth; c.classList.add('passing');
        setTimeout(() => T && T.cup.classList.remove('passing'), 800);
    }
    function pullCup() {
        if (CALM) return;
        const c = T.cup;
        c.classList.remove('shaking', 'passing', 'pulling'); void c.offsetWidth; c.classList.add('pulling');
        setTimeout(() => T && T.cup.classList.remove('pulling'), 600);
    }

    /** The cup lifted 0..100: up and tilted back, as a hand peeks under it. */
    function setLift(a, smooth) {
        lift = clamp(a | 0, 0, 100);
        if (!T) return;
        T.cup.classList.toggle('smooth', !!smooth);
        T.cup.style.setProperty('--lift', lift);
        T.zone.classList.toggle('lifting', lift > 8);
    }
    function sendLift(force) {
        if (!S || S.actor !== S.you || S.step !== 'look') return;
        const t = now();
        if (!force && t - liftAt < 80) { clearTimeout(liftTimer); liftTimer = setTimeout(() => sendLift(true), 90); return; }
        if (lift === liftSent) return;
        liftAt = t; liftSent = lift;
        post('/lift', {turn: S.turn, amount: lift}).catch(() => {});
    }
    async function peek() {
        if (peekBusy || !S || S.peeked || S.step !== 'look' || S.actor !== S.you) return;
        peekBusy = true;
        try { applyState(await post('/peek', {turn: S.turn})); } catch (_) { refetch(0); } finally { peekBusy = false; }
    }
    function bindCup() {
        const c = T.cup;
        c.addEventListener('pointerdown', (e) => {
            if (!S || S.actor !== S.you) return;
            if (S.step === 'roll') { e.preventDefault(); doRoll(); return; }
            if (S.step !== 'look') return;
            e.preventDefault();
            c.setPointerCapture(e.pointerId);
            drag = {id: e.pointerId, y: e.clientY, moved: false};
            autoPeek = 0;
        });
        c.addEventListener('pointermove', (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const dy = drag.y - e.clientY;
            if (Math.abs(dy) > 6) drag.moved = true;
            setLift(dy / 1.1, false);
            if (lift > 30) peek();
            sendLift(false);
        });
        const end = (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            const tapped = !drag.moved;
            drag = null;
            if (tapped) { tapPeek(); return; }
            setLift(0, true);
            sendLift(true);
        };
        c.addEventListener('pointerup', end);
        c.addEventListener('pointercancel', end);
    }
    /** A tap on the cup peeks for a moment: up, hold, down. */
    function tapPeek() {
        const id = ++autoPeek;
        setLift(72, true); sendLift(true); peek();
        setTimeout(() => {
            if (autoPeek !== id) return;
            autoPeek = 0;
            setLift(0, true); sendLift(true);
        }, 1500);
    }

    // --- moves ---------------------------------------------------------------------------

    function doRoll() {
        if (!S || S.step !== 'roll' || S.actor !== S.you || cupBusy) return;
        shakeCup();
        renderCup(null);
        renderPanel();
        post('/roll', {turn: S.turn}).then(applyState).catch(moveFailed);
    }
    function announce(v) {
        if (!S) return;
        const turn = S.turn;
        chosen = 0;
        post('/announce', {turn, value: v}).then(applyState).catch(() => { toast(I.cross); moveFailed(); });
    }
    /** A refused or lost move: redraw the panel (a refetch of the same version would not). */
    function moveFailed() {
        if (T) { T.panelKey = ''; renderPanel(); }
        refetch(0);
    }
    function decide(kind) {
        if (!S || S.step !== 'decide' || S.actor !== S.you) return;
        post('/' + kind, {turn: S.turn}).then(applyState).catch(moveFailed);
        T.panel.querySelectorAll('.choice').forEach((b) => { b.disabled = true; });
    }

    // --- the panel: what you can do now --------------------------------------------------

    function renderPanel() {
        const s = S, me = s.you, mine = s.actor === me && me >= 0, st = seatOf(me);
        if (chosenTurn !== s.turn) { chosen = 0; chosenTurn = s.turn; T.passOpen = false; }
        let key, html;
        if (s.phase !== 'play') { key = 'none'; html = ''; }
        else if (s.step === 'reveal') { key = `rev${s.turn}`; html = revealPanel(); }
        else if (mine && s.step === 'roll') {
            key = `roll${s.turn}${cupBusy ? 'b' : ''}`;
            const pass = s.blind && s.rolled && s.claim;
            html = `<div class="act-row">
                <button class="big-btn roll" data-act="roll" aria-label="Shake the cup" ${cupBusy ? 'disabled' : ''}>${I.shakeL}${cupImg('btn-cup')}${I.shakeR}</button>
                ${pass ? `<button class="big-btn ghost" data-act="pass" aria-label="Pass unseen">${I.eyeOff}${I.arrow}</button>` : ''}
            </div>${myMats(st)}`;
            if (T.passOpen && pass) { key += 'p'; html = pickerHtml(true) + myMats(st); }
        } else if (mine && s.step === 'look') {
            key = `look${s.turn}|${s.peeked}|${chosen}`;
            html = pickerHtml(false) + myMats(st);
        } else if (mine && s.step === 'decide') {
            key = `dec${s.turn}`;
            const fold = s.claim === MAEX && s.maexFinal;
            const two = s.claim === MAEX && s.maexDouble;
            html = `<div class="decide">
                <button class="choice yes" data-act="believe" aria-label="Believe">${I.thumb}${fold ? `<b class="stake">${matImg()}-1</b>` : `<span class="then">${cupImg()}</span>`}</button>
                <button class="choice no" data-act="doubt" aria-label="Doubt">${I.glass}<b class="stake">${matImg()}${two ? '-2' : '-1'}</b></button>
            </div>${myMats(st)}`;
        } else {
            const a = seatOf(s.actor);
            key = `watch${s.turn}|${s.actor}|${st ? st.lives : ''}|${s.peeked}`;
            const icon = s.step === 'roll' ? `<span class="w-ic shaky">${cupImg()}</span>` : s.step === 'look' ? `<span class="w-ic">${s.peeked ? I.eye : I.up}</span>` : `<span class="w-ic duo">${I.thumb}${I.glass}</span>`;
            const next = st && alive(st) && s.step === 'look' && nextAlive(s.actor) === me ? `<span class="you-next">${I.arrow}${discHtml(st, '', 'xs')}</span>` : '';
            html = `<div class="watch">${a ? discHtml(a, '', 'md') : ''}${icon}<span class="hourglass">${I.hour}</span>${next}</div>${st && st.playing ? myMats(st) : `<div class="spect">${I.eye}</div>`}`;
        }
        if (key === T.panelKey) { if (s.step === 'look' && mine) paintPicker(); return; }
        T.panelKey = key;
        T.panel.className = `panel p-${key.replace(/\d.*$/, '')}`;
        T.panel.innerHTML = html;
        if (mine && (s.step === 'look' || T.passOpen)) paintPicker();
    }

    function myMats(st) {
        if (!st || !st.playing) return '';
        const total = Math.max(S.lives, st.lives);
        let h = '';
        for (let k = 0; k < total; k++) h += matImg(k < st.lives ? '' : 'gone');
        return `<div class="my-mats">${discHtml(st, '', 'xs')}<span class="row">${h}</span></div>`;
    }

    /** All 21 values in rank order; only those that beat the claim are lit. */
    function pickerHtml(pass) {
        const s = S, rows = [ORDER.slice(0, 7), ORDER.slice(7, 14), ORDER.slice(14)];
        const truth = s.dice ? s.dice[0] * 10 + s.dice[1] : 0;
        const locked = !pass && !s.peeked && !s.blind;
        const cells = rows.map((r) => `<div class="pk-row">${r.map((v) => `<button class="pk ${kindOf(v)}" data-v="${v}">${v === MAEX ? `<i class="vc">${I.crown}</i>` : ''}<b>${v}</b>${pairHtml(v, 'pk-dice')}${v === truth ? `<i class="truth">${I.eye}</i>` : ''}</button>`).join('')}</div>`).join('');
        const nxt = seatOf(nextAlive(s.you));
        const memo = s.dice ? `<span class="memo">${I.eye}${pairHtml(truth, 'sm')}</span>` : (pass ? `<span class="memo">${I.eyeOff}</span>` : '');
        return `<div class="pick${locked ? ' locked' : ''}${pass ? ' pass' : ''}">
            <div class="pk-grid">${cells}</div>
            <div class="pk-go">${memo}
                <button class="big-btn send" data-act="send" aria-label="Pass the cup" disabled><span class="sel"></span>${I.arrow}${nxt ? discHtml(nxt, '', 'xs') : ''}</button>
                ${pass ? `<button class="tool small" data-act="pass-close" aria-label="Back">${I.back}</button>` : ''}
            </div>
            ${locked ? `<div class="pk-lock"><span>${I.up}${cupImg()}</span></div>` : ''}
        </div>`;
    }
    function paintPicker() {
        const s = S, truth = s.dice ? s.dice[0] * 10 + s.dice[1] : 0;
        T.panel.querySelectorAll('.pk').forEach((b) => {
            const v = +b.dataset.v, ok = legal(v);
            b.disabled = !ok;
            b.classList.toggle('on', v === chosen);
            b.classList.toggle('truth-on', v === truth);
        });
        const send = T.panel.querySelector('.send');
        if (send) {
            send.disabled = !chosen;
            send.querySelector('.sel').innerHTML = chosen ? valHtml(chosen, 'xs') : '';
        }
    }

    function revealPanel() {
        const s = S, r = s.reveal;
        if (!r) return '';
        const loser = seatOf(r.loser);
        return `<div class="rev-panel">${loser ? discHtml(loser, '', 'md') : ''}<span class="lost">${matImg()}<b>-${r.lost}</b></span>${loser && loser.lives === 0 ? `<i class="x-big">${I.cross}</i>` : ''}</div>`;
    }

    // --- acts: what just happened --------------------------------------------------------

    function playAct(a, old) {
        const d = seatDisc(a.seat);
        if (a.kind === 'believe') popOver(d, `<span class="pop yes">${I.thumb}</span>`);
        if (a.kind === 'doubt') popOver(d, `<span class="pop no">${I.glass}</span>`);
        if (a.kind === 'announce' && old) popOver(d, valHtml(S.claim, 'xs pop-val'));
        if (a.auto) popOver(d, `<span class="pop auto">${I.zz}</span>`, 300);
    }
    function popOver(el, html, delay) {
        if (!el || !T || CALM) return;
        const r = el.getBoundingClientRect();
        const p = document.createElement('div');
        p.className = 'pop-over';
        p.innerHTML = html;
        p.style.left = `${r.left + r.width / 2}px`;
        p.style.top = `${r.top}px`;
        if (delay) p.style.animationDelay = `${delay}ms`;
        T.fly.appendChild(p);
        setTimeout(() => p.remove(), 1500 + (delay || 0));
    }

    function playReveal() {
        const s = S, r = s.reveal;
        if (!r) return;
        const z = T.zone;
        if (!r.fold) {
            z.classList.remove('revealing'); void z.offsetWidth; z.classList.add('revealing');
            const ok = !r.lie;
            T.verdict.innerHTML = `<div class="vd ${ok ? 'true' : 'lie'}">
                ${valHtml(r.claim, 'sm')}<span class="vs">${ok ? '&le;' : '&gt;'}</span>${valHtml(r.dice[0] * 10 + r.dice[1], 'sm')}
                <i class="mark">${ok ? I.check : I.cross}</i></div>`;
        } else {
            T.verdict.innerHTML = `<div class="vd fold">${valHtml(MAEX, 'sm')}<i class="mark">${I.thumb}</i></div>`;
        }
        setTimeout(() => { if (S && S.step === 'reveal') flyMats(r.loser, r.lost); }, r.fold || CALM ? 100 : 900);
    }
    function flyMats(seat, n) {
        if (CALM || !T) return;
        const d = seatDisc(seat), r = rectOf(d);
        if (!r) return;
        for (let k = 0; k < n; k++) {
            const m = document.createElement('img');
            m.className = 'fly-mat';
            m.src = `${IMG}mat.webp`;
            m.style.left = `${r.left + r.width / 2}px`;
            m.style.top = `${r.top + r.height / 2}px`;
            T.fly.appendChild(m);
            const x = (k ? 40 : -30) + Math.random() * 20, y = -70 - Math.random() * 30;
            m.animate([
                {transform: 'translate(-50%,-50%) scale(.6) rotate(0)', opacity: 1},
                {transform: `translate(calc(-50% + ${x * .6}px),calc(-50% + ${y}px)) scale(1.2) rotate(${180 + k * 90}deg)`, opacity: 1, offset: .45},
                {transform: `translate(calc(-50% + ${x}px),calc(-50% + ${y + 140}px)) scale(.7) rotate(${400 + k * 90}deg)`, opacity: 0},
            ], {duration: 1300, delay: k * 160, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'both'}).onfinish = () => m.remove();
        }
        const minus = document.createElement('b');
        minus.className = 'minus-fly';
        minus.textContent = `-${n}`;
        minus.style.left = `${r.left + r.width / 2}px`;
        minus.style.top = `${r.top}px`;
        T.fly.appendChild(minus);
        setTimeout(() => minus.remove(), 1600);
    }

    function confetti(rect, n) {
        if (CALM || !rect || !T) return;
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        const colors = ['#FFC53D', '#4FD1B5', '#FF7A8A', '#7DB7FF', '#FFFFFF', '#E0483E'];
        for (let i = 0; i < n; i++) {
            const p = document.createElement('i');
            p.className = 'confetti';
            p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]}`;
            T.fly.appendChild(p);
            const ang = (i / n) * Math.PI * 2 + Math.random() * .5, dist = 60 + Math.random() * 80;
            const x = Math.cos(ang) * dist, y = Math.sin(ang) * dist - 40;
            p.animate([
                {transform: 'translate(-50%,-50%) scale(.4) rotate(0deg)', opacity: 1},
                {transform: `translate(calc(${x}px - 50%),calc(${y}px - 50%)) scale(1) rotate(${200 + i * 37}deg)`, opacity: 1, offset: .55},
                {transform: `translate(calc(${x * 1.2}px - 50%),calc(${y + 90}px - 50%)) scale(.8) rotate(${360 + i * 50}deg)`, opacity: 0},
            ], {duration: 1400 + Math.random() * 400, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both'}).onfinish = () => p.remove();
        }
    }

    /** The dotted arrow from the one who said it to the one who decides. */
    function drawLink() {
        if (!T) return;
        const s = S;
        if (s.phase !== 'play' || s.step !== 'decide' || s.claimBy < 0) { T.link.setAttribute('d', ''); T.link.removeAttribute('marker-end'); return; }
        const a = rectOf(seatDisc(s.claimBy)), b = rectOf(seatDisc(s.actor)), w = T.wrap.getBoundingClientRect();
        if (!a || !b) { T.link.setAttribute('d', ''); return; }
        const ax = a.left + a.width / 2 - w.left, ay = a.bottom - w.top + 2, bx = b.left + b.width / 2 - w.left, by = b.bottom - w.top + 2;
        const sag = Math.min(46, 16 + Math.abs(bx - ax) * .18);
        T.link.setAttribute('d', `M${ax} ${ay} Q${(ax + bx) / 2} ${Math.max(ay, by) + sag} ${bx} ${by}`);
        T.link.setAttribute('marker-end', 'url(#ah)');
    }

    // --- game over -----------------------------------------------------------------------

    function renderOver(animate) {
        const s = S, w = seatOf(s.winner), iHost = s.host === s.you && s.you >= 0;
        const players = [];
        s.seats.forEach((st, i) => { if (st && st.playing) players.push({i, st}); });
        players.sort((a, b) => (b.i === s.winner) - (a.i === s.winner) || b.st.wins - a.st.wins || a.i - b.i);
        const host = seatOf(s.host);
        T.overHost.innerHTML = `
        <div class="over-veil${animate ? ' anim' : ''}">
            <div class="over-card">
                <div class="winner">
                    ${w ? `<span class="crown-big">${I.crown}</span>${discHtml(w, '', 'xl')}<span class="nm">${esc(w.name)}</span>` : `<span class="disc xl nobody">${cupImg()}</span>`}
                </div>
                <div class="board${players.length > 6 ? ' many' : ''}">${players.map(({i, st}) => `<div class="b-row${i === s.you ? ' me' : ''}${i === s.winner ? ' win' : ''}">${discHtml(st, '', 'xs')}<span class="b-nm">${esc(st.name) || '&nbsp;'}</span><b class="wins-n">${I.crown}${st.wins}</b></div>`).join('')}</div>
                <div class="dock">${iHost
                    ? `<button class="big-btn" data-act="start" aria-label="Play again">${I.again}<b class="count">${present()}</b></button>`
                    : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span></div>`}</div>
            </div>
        </div>`;
        if (animate) setTimeout(() => confetti(rectOf($('.winner .disc', T.overHost)), 36), 350);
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
        const pk = e.target.closest('.pk');
        if (pk && !pk.disabled) {
            chosen = +pk.dataset.v;
            chosenTurn = S.turn;
            paintPicker();
            return;
        }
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
            case 'lives': setting({lives: clamp(S.lives + +b.dataset.d, 1, 9)}); break;
            case 'opt': setting({[b.dataset.k]: !S[b.dataset.k]}); break;
            case 'roll': doRoll(); break;
            case 'pass': T.passOpen = true; renderPanel(); break;
            case 'pass-close': T.passOpen = false; renderPanel(); break;
            case 'send': if (chosen) { b.disabled = true; T.passOpen = false; announce(chosen); } break;
            case 'believe': case 'doubt': decide(a); break;
            case 'start':
                b.disabled = true;
                post('/start', {game: S.game}).then(applyState).catch(() => refetch(0)).finally(() => { b.disabled = false; });
                break;
            case 'leave': {
                const st = S && seatOf(S.you);
                const risky = S && S.phase === 'play' && st && alive(st);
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
        clearTimeout(cupBusy); cupBusy = 0;
        drag = null; autoPeek = 0;
        T = null;
    }
    function relayout() {
        if (view !== 'table' || !T) return;
        drawLink();
    }
    addEventListener('resize', () => { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(relayout); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && code) refetch(0); });
    addEventListener('online', () => { if (view === 'offline' && retryFn) retryFn(); else if (code) mend(); });
    addEventListener('offline', () => banner(true));

    function boot() {
        const c = linkCode();
        if (!navigator.onLine) { renderOffline(boot); return; }
        if (c) { joinRoom(c, store.room !== c); return; }
        renderStart();
    }

    boot();
})();
