// Durak: the page. The server deals and judges; this draws its state and sends moves.
// Every action and state reads without words: cards, icons, numbers, colour and motion.
(() => {
    'use strict';

    const app = document.getElementById('app');
    const Q = new URLSearchParams(location.search);
    const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const AV = '/static/peter/img/a';
    const CODE_RE = /^\d{4}$/;
    const TINT = ['#F8D2B8', '#D9CBEF', '#E9D2BC', '#F6D6DE', '#EAD9C4', '#CFEBC8', '#CFE3F2', '#DCE0E4', '#F7E2A8', '#E8E8E8', '#F8D0D8', '#F9E9A8', '#DCE3D2', '#D6DBE4', '#CDEBDD', '#F6DFB5', '#E6DED6', '#F1D9C2'];
    const MOTIFS = 35;

    // Name and animal: our own key, seeded from Schwarzer Peter's so a player keeps their animal.
    const store = (() => {
        const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || null; } catch (_) { return null; } };
        const own = read('durak.v1');
        if (own) return own;
        const p = read('peter.v1') || {};
        return {name: p.name || '', avatar: p.avatar, picked: !!p.picked};
    })();
    const save = () => { try { localStorage.setItem('durak.v1', JSON.stringify(store)); } catch (_) { /* private mode */ } };
    if (!Number.isInteger(store.avatar) || store.avatar < 0 || store.avatar >= MOTIFS) store.avatar = Math.floor(Math.random() * MOTIFS);

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
    const now = () => performance.now();
    const $ = (sel, root) => (root || document).querySelector(sel);
    const tint = (m) => TINT[m % TINT.length];

    // cards: id = suit * 9 + rank - 6; suits 0 spades, 1 hearts, 2 diamonds, 3 clubs
    const suit = (c) => Math.floor(c / 9);
    const rank = (c) => (c % 9) + 6;
    const RANKS = {6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A'};
    const beats = (d, a, t) => (suit(d) === suit(a) && rank(d) > rank(a)) || (suit(d) === t && suit(a) !== t);

    const SUIT = [
        'M12 2C9 6.2 3 9.6 3 14.2a4.6 4.6 0 0 0 7.7 3.4c-.3 1.8-1.2 3.3-2.7 4.4h8c-1.5-1.1-2.4-2.6-2.7-4.4a4.6 4.6 0 0 0 7.7-3.4C21 9.6 15 6.2 12 2z',
        'M12 21.6C5.4 16.3 2 12.7 2 8.6 2 5.5 4.4 3 7.4 3c2 0 3.6 1 4.6 2.7C13 4 14.6 3 16.6 3 19.6 3 22 5.5 22 8.6c0 4.1-3.4 7.7-10 13z',
        'M12 1.6 19.6 12 12 22.4 4.4 12z',
        'M12 2.4a4.4 4.4 0 0 0-3.7 6.8 4.4 4.4 0 1 0 2.4 8c-.3 1.9-1.2 3.6-2.7 4.8h8c-1.5-1.2-2.4-2.9-2.7-4.8a4.4 4.4 0 1 0 2.4-8A4.4 4.4 0 0 0 12 2.4z',
    ];
    const suitSvg = (s, cls) => `<svg viewBox="0 0 24 24" class="su${cls ? ' ' + cls : ''}"><path d="${SUIT[s]}"/></svg>`;

    const I = {
        exit: '<svg viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/></svg>',
        help: '<svg viewBox="0 0 24 24"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.5-1.5 1.2-1.5 2.3"/><circle cx="12" cy="18" r=".6" class="dot"/></svg>',
        share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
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
        curve: '<svg viewBox="0 0 24 24"><path d="M4 16c2-7 9-10 15-6"/><path d="M15 6.5l4.3 3.6-4.4 3.2"/></svg>',
        hour: '<svg viewBox="0 0 24 24"><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/></svg>',
        door: '<svg viewBox="0 0 24 24"><path d="M5 21h14M7 21V4h10v17"/><circle cx="14" cy="12.5" r=".8" class="dot"/></svg>',
        cards: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="10" height="14" rx="2" transform="rotate(-12 8 13)"/><rect x="10" y="4" width="10" height="14" rx="2" transform="rotate(10 15 11)"/></svg>',
        play: '<svg viewBox="0 0 24 24" class="fill"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
        crown: '<svg viewBox="0 0 24 24" class="fill"><path d="M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5L3 8z"/></svg>',
        zz: '<svg viewBox="0 0 24 24"><path d="M5 7h6l-6 7h6M14 4h5l-5 6h5"/></svg>',
        wifi: '<svg viewBox="0 0 24 24"><path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r=".8" class="dot"/><path d="M3 3l18 18"/></svg>',
        keypad: '<svg viewBox="0 0 24 24" class="fill"><circle cx="6" cy="5" r="2"/><circle cx="12" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="11" r="2"/><circle cx="18" cy="11" r="2"/><circle cx="6" cy="17" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="18" cy="17" r="2"/><circle cx="12" cy="22" r="1.6"/></svg>',
        sword: '<svg viewBox="0 0 24 24" class="fill"><path d="M20.5 2.5l-.6 4.3-9.3 9.3-2.7-2.7 9.3-9.3z"/><path d="M5.2 13.3l5.5 5.5-1.4 1.4-1.6-1.6-2.6 2.6a1.3 1.3 0 0 1-1.9-1.9l2.6-2.6-1.6-1.6z"/></svg>',
        shield: '<svg viewBox="0 0 24 24" class="fill"><path d="M12 2l8 3v6.2c0 5-3.4 9.3-8 10.8-4.6-1.5-8-5.8-8-10.8V5z"/></svg>',
        // take: cards sliding down into an open hand
        take: '<svg viewBox="0 0 24 24"><rect x="4" y="2.5" width="8" height="11" rx="1.5" transform="rotate(-12 8 8)"/><rect x="11" y="2.5" width="8" height="11" rx="1.5" transform="rotate(10 15 8)"/><path d="M12 11.5v8M8.5 16.5 12 20l3.5-3.5"/></svg>',
        // done: the beaten pile swept off the table
        done: '<svg viewBox="0 0 24 24"><rect x="5" y="6" width="9" height="12" rx="1.5" transform="rotate(-14 9.5 12)"/><rect x="10" y="5" width="9" height="12" rx="1.5" transform="rotate(12 14.5 11)"/><path d="M8 20.5l3 2 5-6" class="tick"/></svg>',
        eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
        equal: '<svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg>',
        deck: '<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="17" rx="2"/><path d="M8 21h10a2 2 0 0 0 2-2V6"/></svg>',
    };

    // --- pictures ------------------------------------------------------------------------

    function cardHtml(id, cls, trump) {
        if (id == null || id < 0) return `<div class="card down${cls ? ' ' + cls : ''}"></div>`;
        const s = suit(id), r = rank(id), t = trump != null ? trump : (S ? S.trump : -1);
        const red = s === 1 || s === 2;
        const corner = `<b>${RANKS[r]}</b>${suitSvg(s)}`;
        const mid = r > 10 && r < 14 ? `<span class="face-l">${RANKS[r]}</span>${suitSvg(s, 'fs')}` : suitSvg(s, r === 14 ? 'ace' : 'pip');
        return `<div class="card${red ? ' red' : ''}${s === t ? ' trump' : ''}${cls ? ' ' + cls : ''}" data-id="${id}"><i class="cor tl">${corner}</i><i class="ctr">${mid}</i><i class="cor br">${corner}</i></div>`;
    }
    const faceOf = (avatar) => `<span class="face" style="--t:${tint(avatar)};background-image:url(${AV}${avatar}.webp)"></span>`;
    const discHtml = (seat, extra) => `<span class="disc">${faceOf(seat.avatar)}${seat.cap ? '<i class="cap"></i>' : ''}${extra || ''}</span>`;
    const capCount = (n) => `<b class="pts"><i class="cap-ic"></i>${n}</b>`;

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
    const roomPath = (p, c) => `/api/durak/rooms/${c || code}${p}`;
    const post = (p, body) => call('POST', roomPath(p), body);

    let es = null, esOpened = false, mendTimer = 0, mendTries = 0, refTimer = 0;
    function openStream() {
        closeStream();
        esOpened = false;
        es = new EventSource(roomPath('/events'));
        es.addEventListener('state', (e) => { let d; try { d = JSON.parse(e.data); } catch (_) { return; } applyState(d); });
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

    // --- state ---------------------------------------------------------------------------

    let S = null, view = '', stateAt = 0, pending = null, rejoining = false;
    function applyState(st) {
        // A late answer for a room already left must not redraw it.
        if (!st || st.code == null || st.code !== code) return;
        const base = pending || S;
        if (base && st.code === base.code && st.version <= base.version) return;
        // A card in a finger waits: redrawing would drop it.
        if (drag) { pending = st; return; }
        pending = null;
        const old = S && S.code === st.code ? S : null;
        S = st;
        stateAt = now();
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
    const seatOf = (i) => (S && i >= 0 ? S.seats[i] : null);
    const present = () => S.seats.filter((x) => x && !x.left).length;
    const inGame = (i) => { const x = seatOf(i); return !!(x && x.playing && !x.left && (x.cards > 0 || S.deck > 0)); };
    function nextInGame(from) {
        for (let k = 1; k < S.seats.length; k++) { const i = (from + k) % S.seats.length; if (inGame(i)) return i; }
        return -1;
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
                <div class="hero-cards">${cardHtml(9 + 8, 'h1', 1)}${cardHtml(27 + 8, 'h2', 1)}${cardHtml(18 + 8, 'h3', 1)}<i class="hero-cap"></i></div>
                <h1>Durak</h1>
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
        if (!navigator.onLine) { renderOffline(renderStart); return; }
        busy = true;
        try {
            await call('POST', '/api/name', {name: store.name || ''});
            const {code: c} = await call('POST', '/api/durak/rooms', {});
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
        S = null; view = ''; pending = null;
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
        const c = (s, r, cls) => cardHtml(s * 9 + r - 6, cls, 0);
        const step = (n, ill) => `<li><b class="num">${n}</b><div class="ill">${ill}</div></li>`;
        const ok = `<b class="ok">${I.check}</b>`, no = `<b class="ok no">${I.plus}</b>`;
        sheet('help', `
            <button class="tool small x" data-act="close" aria-label="Close">${I.back}</button>
            <ol class="steps">
                ${step(1, `<div class="ill-row"><span class="trump-badge">${suitSvg(0)}</span><span class="pair">${c(1, 7)}${c(1, 10, 'on')}</span>${ok}<span class="pair">${c(2, 13)}${c(0, 6, 'on')}</span>${ok}<span class="pair">${c(3, 9)}${c(3, 7, 'on')}</span>${no}</div>`)}
                ${step(2, `<div class="ill-row"><span class="role sw">${I.sword}</span><span class="pair">${c(2, 8)}${c(2, 12, 'on')}</span><span class="go">${I.plus}</span>${c(1, 8, 'lift')}${c(3, 12, 'lift')}<b class="six">6</b></div>`)}
                ${step(3, `<div class="ill-row"><span class="role sh">${I.shield}</span><span class="pair">${c(2, 11)}</span><span class="act-ic take">${I.take}</span><span class="go">${I.arrow}</span><span class="fan-ill">${c(2, 11)}${cardHtml(-1)}${cardHtml(-1)}</span></div>`)}
                ${step(4, `<div class="ill-row"><span class="pair">${c(1, 9)}${c(1, 12, 'on')}</span><span class="act-ic done">${I.done}</span><span class="go">${I.arrow}</span><span class="deck-ill">${cardHtml(-1)}<b>6</b></span></div>`)}
                ${step(5, `<div class="ill-row"><span class="disc md">${faceOf(17)}<b class="ok">${I.check}</b></span><span class="disc md">${faceOf(4)}<b class="ok">${I.check}</b></span><span class="go">${I.arrow}</span><span class="disc md sad">${faceOf(8)}<i class="cap"></i></span><span class="fan-ill">${cardHtml(-1)}${cardHtml(-1)}</span></div>`)}
                ${step(6, `<div class="ill-row per"><span class="pair">${c(2, 9)}</span>${c(3, 9, 'lift')}<span class="go curve">${I.curve}</span><span class="disc md">${faceOf(12)}<i class="sh-badge">${I.shield}</i></span></div>`)}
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
            if (v.classList.contains('done')) return;
            if (d === 'x') digits = digits.slice(0, -1);
            else if (digits.length < 4) digits += d;
            paint();
            if (digits.length === 4) { const c = digits; v.classList.add('done'); setTimeout(() => { closeSheets(); joinRoom(c, true); }, 180); }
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
            for (let m = 0; m < MOTIFS; m++) {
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
    const shake = (el) => { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };

    // --- lobby ---------------------------------------------------------------------------

    // The rules as pictures: Podkidnoy, everyone throws in; Perevodnoy, the attack is passed on.
    function modeArt(kind, small) {
        const c = (s, r, cls) => cardHtml(s * 9 + r - 6, cls, -1);
        if (kind === 'podkidnoy') {
            return `<span class="ma pod${small ? ' sm' : ''}">${c(0, 7, 'm0')}${c(1, 7, 'm1')}${c(2, 7, 'm2')}<i class="ma-ar l">${I.arrow}</i><i class="ma-ar r">${I.arrow}</i></span>`;
        }
        return `<span class="ma per${small ? ' sm' : ''}">${c(3, 9, 'm0')}${c(1, 9, 'm1')}<i class="ma-curve">${I.curve}</i><i class="ma-sh a">${I.shield}</i><i class="ma-sh b">${I.shield}</i></span>`;
    }
    function modeHtml() {
        const s = S, iHost = s.host === s.you && s.you >= 0;
        const opt = (kind) => {
            const on = s.mode === kind;
            return iHost ? `<button class="mode-opt${on ? ' on' : ''}" data-act="mode" data-mode="${kind}" aria-label="${kind}">${modeArt(kind)}${on ? `<b class="ok">${I.check}</b>` : ''}</button>`
                : (on ? `<span class="mode-opt on ro">${modeArt(kind)}</span>` : '');
        };
        return `<div class="mode-pick${iHost ? '' : ' ro'}">${opt('podkidnoy')}${opt('perevodnoy')}</div>`;
    }
    async function setMode(kind) {
        if (!S || S.mode === kind) return;
        try { applyState(await post('/mode', {mode: kind})); } catch (e) { refetch(0); }
    }

    function renderLobby() {
        closeOver();
        view = 'lobby'; dropTable();
        const s = S, n = present(), iHost = s.host === s.you && s.you >= 0;
        const url = `${location.origin}/durak?r=${s.code}`;
        let qr = '';
        try { qr = window.QR ? window.QR.svg(url, 'M') : ''; } catch (_) { qr = ''; }
        let seats = '';
        s.seats.forEach((st, i) => {
            if (!st || st.left) return;
            const me = i === s.you;
            seats += `<${me ? 'button data-act="pick"' : 'div'} class="seat${me ? ' me' : ''}${st.connected ? '' : ' off'}">
                ${discHtml(st, `${i === s.host ? `<i class="crown">${I.crown}</i>` : ''}${me ? `<i class="edit">${I.pencil}</i>` : ''}${st.duraks ? capCount(st.duraks) : ''}`)}
                <span class="nm">${esc(st.name) || '&nbsp;'}</span></${me ? 'button' : 'div'}>`;
        });
        if (n < 6) seats += `<button class="seat empty" data-act="share" aria-label="Invite"><span class="disc">${I.plus}</span><span class="nm">&nbsp;</span></button>`;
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
            ${modeHtml()}
            <div class="dock">${iHost
                ? `<button class="big-btn" data-act="deal" aria-label="Deal" ${n < 2 ? 'disabled' : ''}>${I.cards}${I.play}<b class="count">${n}</b></button>`
                : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span>${I.cards}</div>`}</div>
        </div>`;
    }

    async function share() {
        if (!S) return;
        const url = `${location.origin}/durak?r=${S.code}`;
        if (navigator.share) {
            try { await navigator.share({title: 'Durak', text: `Durak ${S.code}`, url}); return; } catch (e) { if (e && e.name === 'AbortError') return; }
        }
        try { await navigator.clipboard.writeText(url); toast(I.check + ' ' + S.code); } catch (_) { toast(esc(url)); }
    }

    // --- the table -----------------------------------------------------------------------

    let T = null, overGame = -1, overShown = false, leaveArmed = 0, selected = -1, autoPassTimer = 0, resizeRaf = 0;
    const handNodes = new Map(), tableNodes = new Map();

    function buildTable() {
        closeOver();
        view = 'table';
        handNodes.clear(); tableNodes.clear();
        app.innerHTML = `
        <div class="wrap table">
            <div class="bar">
                <button class="tool small" data-act="leave" aria-label="Leave">${I.exit}</button>
                <button class="chip" data-act="share" aria-label="Share link">${I.share}<b class="code-n"></b></button>
                <span class="grow"></span>
                <span class="mode-chip"></span>
                <button class="tool small" data-act="help" aria-label="How to play">${I.help}</button>
            </div>
            <div class="opps"></div>
            <div class="felt">
                <div class="stock"><div class="trump-card"></div><div class="deck-stack"></div><b class="deck-n"></b><span class="trump-badge"></span></div>
                <div class="bita"></div>
                <div class="piles"></div>
                <div class="opener" hidden></div>
            </div>
            <div class="mid">
                <button class="me-chip" data-act="pick" aria-label="You"></button>
                <div class="status"></div>
                <div class="acts">
                    <button class="act take" data-act="take" aria-label="Take" hidden>${I.take}</button>
                    <button class="act done" data-act="pass" aria-label="Done" hidden>${I.done}<svg class="clock" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" pathLength="100"/></svg></button>
                </div>
            </div>
            <div class="hand"></div>
            <div class="over-host"></div>
        </div>
        <div class="fly"></div>`;
        const w = $('.wrap.table');
        T = {
            wrap: w, opps: $('.opps', w), felt: $('.felt', w), stock: $('.stock', w), trumpCard: $('.trump-card', w), deckStack: $('.deck-stack', w),
            deckN: $('.deck-n', w), trumpBadge: $('.trump-badge', w), bita: $('.bita', w), piles: $('.piles', w), opener: $('.opener', w),
            meChip: $('.me-chip', w), status: $('.status', w), take: $('.act.take', w), done: $('.act.done', w), hand: $('.hand', w),
            overHost: $('.over-host', w), modeChip: $('.mode-chip', w), fly: $('.fly'),
        };
        bindHand();
        overGame = -1; overShown = false; selected = -1;
    }

    // Geometry of a card as laid out (centre, unrotated size, rotation), for flights.
    function geo(el) {
        const b = el.getBoundingClientRect();
        return {x: b.left + b.width / 2, y: b.top + b.height / 2, w: el.offsetWidth || b.width, h: el.offsetHeight || b.height, rot: +(el.dataset.rot || 0)};
    }
    function discGeo(i, scale) {
        const el = seatDisc(i);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const w = (scale || .55) * b.width;
        return {x: b.left + b.width / 2, y: b.top + b.height / 2, w, h: w * 1.4, rot: 0};
    }
    function seatDisc(i) {
        if (!T || i < 0) return null;
        if (S && i === S.you) return T.meChip.querySelector('.disc');
        return T.opps.querySelector(`[data-seat="${i}"] .disc`);
    }
    const deckGeo = () => { const el = T.deckStack.lastElementChild || T.stock; return geo(el); };
    const bitaGeo = () => { const b = T.bita.getBoundingClientRect(); return {x: b.left + b.width / 2, y: b.top + b.height / 2, w: 50, h: 70, rot: 12}; };

    function renderTable(old) {
        const s = S;
        const newDeal = s.phase === 'deal' && (!old || old.phase !== 'deal' || old.game !== s.game);
        if (s.phase !== 'over') closeOver();
        if (newDeal || (old && old.game !== s.game)) { selected = -1; }
        // where every visible card is now, before anything moves
        const prev = new Map();
        T.wrap.querySelectorAll('.hand .card[data-id], .piles .card[data-id]').forEach((el) => prev.set(+el.dataset.id, geo(el)));
        if (dropAt) { prev.set(dropAt.id, dropAt.g); dropAt = null; }
        const goneTable = [];
        tableNodes.forEach((el, id) => { if (!onTable(s, id)) goneTable.push({id, el, g: prev.get(id)}); });

        T.wrap.querySelector('.code-n').textContent = s.code;
        T.modeChip.innerHTML = s.mode === 'perevodnoy' ? modeArt('perevodnoy', true) : '';
        renderOpps();
        renderMe();
        renderStock(old);
        const newBout = !!(old && s.lastBout && (!old.lastBout || old.lastBout.n !== s.lastBout.n) && old.game === s.game);
        renderPiles(old, prev);
        flyGone(goneTable, s, newBout);
        renderHand(prev, old, newDeal, newBout);
        renderActs();
        renderStatus();
        renderOpener();
        if (newBout && !CALM) refillFlights(s);
        if (newDeal && !CALM) dealFlights(s);
        if (old) s.seats.forEach((x, i) => { if (x && x.out && !(old.seats[i] && old.seats[i].out) && s.phase === 'play') setTimeout(() => confetti(seatDisc(i), 14), 450); });

        if (s.phase === 'over') {
            if (overGame !== s.game) {
                overGame = s.game;
                overShown = false;
                setTimeout(() => { if (S && S.phase === 'over' && view === 'table') { overShown = true; renderOver(true); } }, CALM ? 100 : 1100);
            } else if (overShown) renderOver(false);
        }
    }
    const onTable = (s, id) => s.attacks.includes(id) || s.defences.includes(id);

    // opponents, in seat order after you
    function renderOpps() {
        const s = S, n = s.seats.length, me = s.you;
        let html = '', count = 0;
        const start = me >= 0 ? me + 1 : 0;
        for (let k = 0; k < n; k++) {
            const i = (start + k) % n, st = s.seats[i];
            if (i === me || !st) continue;
            count++;
            html += `<div class="opp${seatCls(i, st)}" data-seat="${i}">${discHtml(st, badges(i, st) + clockRing(i))}${miniFan(st)}<span class="nm">${esc(st.name) || '&nbsp;'}</span></div>`;
        }
        T.opps.innerHTML = html;
        T.opps.className = 'opps n' + count;
    }
    function miniFan(st) {
        if (!st.playing || st.left || S.phase === 'lobby') return '<span class="mfan"></span>';
        const k = Math.min(st.cards, 7);
        let f = '';
        for (let j = 0; j < k; j++) f += `<i style="--r:${(j - (k - 1) / 2) * 9}deg"></i>`;
        return `<span class="mfan">${f}${st.cards ? `<b>${st.cards}</b>` : ''}</span>`;
    }
    function seatCls(i, st) {
        const s = S;
        let c = '';
        if (s.phase === 'play' || s.phase === 'deal') {
            if (i === s.defender) c += ' def';
            else if (i === s.attacker) c += ' att';
        }
        if (s.waiting.includes(i)) c += ' waiting';
        if (st.left) c += ' left'; else if (!st.connected || st.away) c += ' off';
        if (st.out) c += ' out';
        if (!st.playing) c += ' idle';
        if (s.phase === 'over' && i === s.loser) c += ' loser';
        return c;
    }
    function badges(i, st) {
        const s = S;
        let b = '';
        const live = s.phase === 'play' || s.phase === 'deal';
        if (live && i === s.defender) b += `<i class="role sh">${I.shield}</i>`;
        else if (live && i === s.attacker) b += `<i class="role sw">${I.sword}</i>`;
        if (s.passed.includes(i)) b += `<b class="ok">${I.check}</b>`;
        if (st.out && s.phase !== 'over') b += `<b class="place">${s.places.indexOf(i) + 1}</b>`;
        if (st.duraks) b += capCount(st.duraks);
        if (st.left) b += `<b class="flag">${I.door}</b>`;
        else if (st.away) b += `<b class="flag">${I.zz}</b>`;
        else if (!st.connected) b += `<b class="flag">${I.wifi}</b>`;
        else if (!st.playing && live) b += `<b class="flag">${I.eye}</b>`;
        if (i === s.host && s.phase !== 'play' && s.phase !== 'deal') b += `<i class="crown">${I.crown}</i>`;
        return b;
    }
    function clockStyle() {
        if (S.clockLeftMs == null || !S.clockMs) return '';
        const spent = Math.max(0, S.clockMs - S.clockLeftMs + (now() - stateAt));
        return `animation-duration:${S.clockMs}ms;animation-delay:-${Math.round(spent)}ms`;
    }
    const clockRing = (i) => (S.phase === 'play' && S.waiting.includes(i) ? `<svg class="clock" viewBox="0 0 44 44"><circle cx="22" cy="22" r="20" pathLength="100" style="${clockStyle()}"/></svg>` : '');

    function renderMe() {
        const s = S, st = seatOf(s.you);
        T.meChip.hidden = !st;
        if (!st) return;
        T.meChip.className = 'me-chip' + seatCls(s.you, st);
        T.meChip.innerHTML = discHtml(st, badges(s.you, st) + clockRing(s.you) + `<i class="edit">${I.pencil}</i>`);
    }

    function renderStock(old) {
        const s = S;
        const tc = s.trumpCard;
        T.trumpBadge.innerHTML = s.trump >= 0 ? suitSvg(s.trump) : '';
        T.trumpBadge.className = 'trump-badge' + (s.trump === 1 || s.trump === 2 ? ' red' : '');
        T.trumpCard.innerHTML = s.deck > 0 && tc >= 0 ? cardHtml(tc, 'tc') : '';
        const n = Math.max(0, s.deck - 1);
        const k = Math.min(n, 4);
        let stack = '';
        for (let j = 0; j < k; j++) stack += `<div class="card down" style="--j:${j}"></div>`;
        T.deckStack.innerHTML = stack;
        T.deckN.textContent = s.deck > 0 ? s.deck : '';
        T.stock.classList.toggle('empty', s.deck === 0);
        const b = Math.min(5, Math.ceil(s.discard / 4));
        let bita = '';
        for (let j = 0; j < b; j++) bita += `<div class="card down" style="--r:${[14, -8, 22, 4, -16][j]}deg;--x:${[0, 6, -4, 3, -6][j]}px;--y:${[0, -3, 4, 2, -2][j]}px"></div>`;
        T.bita.innerHTML = bita;
    }

    function renderOpener() {
        const s = S, o = s.opener;
        const show = o && (s.phase === 'deal' || (s.phase === 'play' && !s.attacks.length));
        T.opener.hidden = !show;
        if (!show) return;
        const st = seatOf(o.seat);
        T.opener.innerHTML = `${st ? `<span class="disc xs">${faceOf(st.avatar)}</span>` : ''}${cardHtml(o.card, 'sm')}<i class="role sw">${I.sword}</i>`;
    }

    // --- the piles on the felt -------------------------------------------------------------

    function renderPiles(old, prev) {
        const s = S, acts = myActs();
        const sel = selected >= 0 ? playable(selected, acts) : null;
        const n = s.attacks.length;
        // the free slot comes off first, so children are piles only
        let slot = $('.slot', T.felt);
        if (slot) slot.remove();
        // pile slots, kept by index; card nodes, kept by id
        while (T.piles.children.length > n) T.piles.lastElementChild.remove();
        for (let i = 0; i < n; i++) {
            let p = T.piles.children[i];
            if (!p) { p = document.createElement('div'); p.className = 'pile'; p.dataset.i = i; T.piles.appendChild(p); }
            const a = s.attacks[i], d = s.defences[i];
            placeTableCard(p, a, 'a', prev, s.attackBy[i], !!old);
            if (d >= 0) placeTableCard(p, d, 'd', prev, s.defender, !!old);
            p.className = 'pile' + (d >= 0 ? ' beaten' : '') + (sel && sel.targets.includes(i) ? ' target' : '') + (s.taking && d < 0 ? ' lost' : '');
        }
        // a free slot: where a card can go
        const wantSlot = acts.lead || (acts.throwIn && hasThrow(acts)) || acts.transfer;
        if (wantSlot && n < 6) {
            if (!slot) slot = document.createElement('div');
            const tr = acts.transfer && !acts.lead && !acts.throwIn;
            const nx = tr ? seatOf(nextInGame(s.you)) : null;
            slot.className = 'slot' + (tr ? ' transfer' : '') + (sel && (sel.attack || sel.transfer) ? ' target' : '');
            slot.innerHTML = tr ? `<i class="slot-ic">${I.curve}</i>${nx ? `<span class="disc xs">${faceOf(nx.avatar)}</span>` : ''}` : `<i class="slot-ic">${I.plus}</i>`;
            // put the slot in the grid after the piles
            T.piles.appendChild(slot);
        }
        T.piles.className = 'piles n' + (n + (wantSlot && n < 6 ? 1 : 0)) + (s.taking ? ' taking' : '');
        T.felt.classList.toggle('taking', !!s.taking);
    }
    function placeTableCard(pile, id, role, prev, by, animate) {
        let el = tableNodes.get(id);
        const fresh = !el;
        if (!el) {
            const box = document.createElement('div');
            box.innerHTML = cardHtml(id);
            el = box.firstChild;
            tableNodes.set(id, el);
        }
        el.classList.toggle('a', role === 'a');
        el.classList.toggle('d', role === 'd');
        const rot = role === 'd' ? 9 : (id % 5) - 2;
        el.dataset.rot = rot;
        el.style.setProperty('--r', rot + 'deg');
        if (el.parentNode !== pile) pile.appendChild(el);
        if (fresh && animate) {
            const from = prev.get(id) || discGeo(by, .55);
            if (from) flyInto(el, from, {cover: !prev.get(id)});
        }
    }

    // --- flights: a clone travels, the real card waits hidden -----------------------------

    function flyInto(el, from, opt) {
        if (CALM || !T) return;
        const o = opt || {};
        requestAnimationFrame(() => {
            if (!el.isConnected || !T) return;
            const to = geo(el);
            if (Math.hypot(from.x - to.x, from.y - to.y) < 3 && !o.cover) return;
            const ghost = el.cloneNode(true);
            ghost.classList.add('ghost');
            ghost.classList.remove('dim', 'sel', 'pick');
            if (o.cover) ghost.insertAdjacentHTML('beforeend', '<i class="cover"></i>');
            ghost.style.cssText = `left:${to.x - to.w / 2}px;top:${to.y - to.h / 2}px;width:${to.w}px;height:${to.h}px;--cw:${to.w}px`;
            T.fly.appendChild(ghost);
            el.style.visibility = 'hidden';
            const sx = from.w / to.w;
            const dur = o.dur || 420;
            const a = ghost.animate([
                {transform: `translate(${from.x - to.x}px,${from.y - to.y}px) rotate(${from.rot}deg) scale(${sx})`},
                {transform: `translate(${(from.x - to.x) * .35}px,${(from.y - to.y) * .35 - 18}px) rotate(${(from.rot + to.rot) / 2}deg) scale(${(sx + 1) / 2 * 1.06})`, offset: .55},
                {transform: `rotate(${to.rot}deg)`},
            ], {duration: dur, delay: o.delay || 0, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards'});
            if (o.cover) {
                const c = ghost.lastElementChild;
                c.animate([{opacity: 1}, {opacity: 1, offset: .45}, {opacity: 0, offset: .7}, {opacity: 0}], {duration: dur, delay: o.delay || 0, fill: 'both'});
            }
            const done = () => { ghost.remove(); el.style.visibility = ''; };
            a.onfinish = done; a.oncancel = done;
        });
    }
    // a card that has left the felt or a hand, flying to a point (the discard pile, a seat)
    function flyAway(el, from, to, opt) {
        if (CALM || !T || !from || !to) return;
        const o = opt || {};
        const ghost = el.cloneNode(true);
        ghost.classList.add('ghost');
        ghost.style.cssText = `left:${from.x - from.w / 2}px;top:${from.y - from.h / 2}px;width:${from.w}px;height:${from.h}px;--cw:${from.w}px;visibility:visible`;
        if (o.cover) ghost.insertAdjacentHTML('beforeend', '<i class="cover"></i>');
        T.fly.appendChild(ghost);
        const dur = o.dur || 480;
        const a = ghost.animate([
            {transform: `rotate(${from.rot}deg)`},
            {transform: `translate(${to.x - from.x}px,${to.y - from.y}px) rotate(${to.rot}deg) scale(${to.w / from.w})`, opacity: o.fade ? 0 : 1},
        ], {duration: dur, delay: o.delay || 0, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both'});
        if (o.cover) ghost.lastElementChild.animate([{opacity: 0}, {opacity: 0, offset: .3}, {opacity: 1, offset: .6}, {opacity: 1}], {duration: dur, delay: o.delay || 0, fill: 'both'});
        a.onfinish = () => ghost.remove();
    }
    function flyBack(fromG, toG, delay) {
        if (CALM || !T || !fromG || !toG) return;
        const box = document.createElement('div');
        box.innerHTML = '<div class="card down"></div>';
        flyAway(box.firstChild, fromG, toG, {delay, dur: 380});
    }

    function flyGone(gone, s, newBout) {
        if (!gone.length) return;
        const lb = s.lastBout;
        gone.forEach(({id, el, g}, k) => {
            tableNodes.delete(id);
            el.remove();
            if (s.hand.includes(id)) return; // into my hand: the hand flies it
            if (!g) return;
            let to = null, cover = false;
            if (newBout && lb && lb.taken) to = discGeo(lb.defender, .5);
            else { to = bitaGeo(); to.rot = [14, -8, 22, 4, -16][k % 5]; cover = true; }
            flyAway(el, g, to, {delay: k * 45 + 160, cover, fade: !cover});
        });
        if (newBout && lb && !lb.taken && !CALM) setTimeout(() => T && bump(T.bita), 700);
    }

    function refillFlights(s) {
        const lb = s.lastBout;
        if (!lb || !lb.draws) return;
        let k = 0;
        const base = 600;
        lb.draws.forEach((n, i) => {
            if (!n || i === s.you) return;
            for (let j = 0; j < n; j++) flyBack(deckGeo(), discGeo(i, .45), base + (k++) * 70);
        });
    }
    function dealFlights(s) {
        let k = 0;
        for (let r = 0; r < 6; r++) {
            s.seats.forEach((x, i) => {
                if (!x || !x.playing || i === s.you) return;
                flyBack(deckGeo(), discGeo(i, .45), (k++) * 55 + r * 40);
            });
        }
    }

    // --- my hand -------------------------------------------------------------------------

    function sortedHand() {
        const t = S.trump;
        const order = (c) => (suit(c) === t ? 100 : [0, 2, 1, 3].indexOf(suit(c)) * 20) + rank(c);
        return S.hand.slice().sort((a, b) => order(a) - order(b));
    }
    function myActs() {
        const s = S, me = s.you, st = seatOf(me);
        const r = {lead: false, defend: false, throwIn: false, take: false, pass: false, transfer: false};
        if (s.phase !== 'play' || !st || !inGame(me) || !s.hand.length && me !== s.defender) return r;
        const undef = s.defences.some((d) => d < 0);
        if (me === s.defender) {
            r.defend = !s.taking && undef;
            r.take = !s.taking && undef;
            const n = s.attacks.length;
            if (s.mode === 'perevodnoy' && !s.taking && n > 0 && s.defences.every((d) => d < 0) && s.attacks.every((a) => rank(a) === rank(s.attacks[0]))) {
                const nx = nextInGame(me);
                r.transfer = nx >= 0 && n + 1 <= 6 && seatOf(nx).cards >= n + 1;
            }
        } else if (s.wait === 'lead') {
            r.lead = me === s.attacker;
        } else {
            r.throwIn = s.attacks.length < s.limit && s.hand.length > 0;
            r.pass = s.wait === 'throw' && s.waiting.includes(me);
        }
        return r;
    }
    function playable(id, acts) {
        const s = S, r = {targets: [], attack: false, transfer: false};
        if (acts.lead) r.attack = true;
        else if (acts.throwIn) {
            const ranks = new Set([...s.attacks, ...s.defences.filter((d) => d >= 0)].map(rank));
            r.attack = ranks.has(rank(id));
        }
        if (acts.defend) s.attacks.forEach((a, i) => { if (s.defences[i] < 0 && beats(id, a, s.trump)) r.targets.push(i); });
        if (acts.transfer) r.transfer = rank(id) === rank(s.attacks[0]);
        r.ok = r.attack || r.transfer || r.targets.length > 0;
        return r;
    }
    const hasThrow = (acts) => S.hand.some((id) => playable(id, acts).attack);

    function renderHand(prev, old, newDeal, newBout) {
        const s = S, ids = sortedHand(), acts = myActs();
        const canAct = acts.lead || acts.defend || acts.throwIn || acts.transfer;
        if (selected >= 0 && (!ids.includes(selected) || !playable(selected, acts).ok)) selected = -1;
        // gone from the hand
        handNodes.forEach((el, id) => { if (!ids.includes(id)) { el.remove(); handNodes.delete(id); } });
        ids.forEach((id) => {
            if (handNodes.has(id)) return;
            const box = document.createElement('div');
            box.innerHTML = cardHtml(id);
            handNodes.set(id, box.firstChild);
            T.hand.appendChild(box.firstChild);
        });
        const W = T.hand.clientWidth || 400;
        const probe = T.hand.querySelector('.card');
        const cw = (probe && probe.offsetWidth) || 86;
        const n = ids.length;
        const gap = n > 1 ? Math.min(cw * .64, (W - cw - 8) / (n - 1)) : 0;
        const span = gap * (n - 1) + cw;
        const x0 = (W - span) / 2;
        let fresh = 0;
        ids.forEach((id, k) => {
            let el = handNodes.get(id);
            const isNew = !el.dataset.placed;
            el.dataset.placed = '1';
            const mid = (n - 1) / 2, off = n > 1 ? (k - mid) / Math.max(mid, 1) : 0;
            const rot = off * Math.min(10, 2 + n * .7);
            const lift = Math.abs(off) * Math.abs(off) * 14;
            const p = canAct ? playable(id, acts) : null;
            el.className = el.className.replace(/\s(dim|sel|can)\b/g, '') + (canAct && !p.ok ? ' dim' : '') + (canAct && p.ok ? ' can' : '') + (id === selected ? ' sel' : '');
            el.dataset.rot = rot.toFixed(1);
            el.style.zIndex = k + 1;
            el.style.transform = `translate3d(${(x0 + k * gap).toFixed(1)}px,${(lift - (id === selected ? 26 : 0)).toFixed(1)}px,0) rotate(${rot.toFixed(1)}deg)`;
            if (isNew) {
                const from = prev.get(id);
                el.style.transition = 'none';
                void el.offsetWidth;
                el.style.transition = '';
                if (from) flyInto(el, from, {});
                else if (old || newDeal) flyInto(el, deckGeo(), {cover: true, delay: newDeal ? 260 + fresh * 110 : (newBout ? 500 : 0) + fresh * 90, dur: 460});
                fresh++;
            }
        });
        T.hand.classList.toggle('turn', canAct);
        T.hand.classList.toggle('watch', !seatOf(s.you) || !seatOf(s.you).playing);
        scheduleAutoPass(acts);
    }

    // A thrower who holds nothing that fits passes by themselves, so the table never waits on them.
    function scheduleAutoPass(acts) {
        clearTimeout(autoPassTimer);
        if (!acts.pass || hasThrow(acts)) return;
        const step = S.step, c = code;
        autoPassTimer = setTimeout(() => { if (S && code === c && S.step === step && S.waiting.includes(S.you)) sendPass(); }, 700 + Math.random() * 700);
    }

    function renderActs() {
        const acts = myActs();
        T.take.hidden = !acts.take;
        const passing = acts.pass;
        T.done.hidden = !passing;
        if (passing) {
            const c = T.done.querySelector('.clock circle');
            c.style.animation = 'none'; void c.getBoundingClientRect(); c.style.cssText = clockStyle();
        }
        if (acts.take) {
            const t = T.take;
            t.classList.toggle('urgent', !S.hand.some((id) => playable(id, acts).targets.length));
        }
    }

    function renderStatus() {
        const s = S, me = s.you, st = seatOf(me);
        let html = '', cls = 'status';
        const a = seatOf(s.attacker), d = seatOf(s.defender);
        if (s.phase === 'deal') html = `${I.cards}<span class="hourglass">${I.hour}</span>`;
        else if (s.phase === 'play' && a && d) {
            const fight = `<span class="disc xs">${faceOf(a.avatar)}</span><i class="role sw">${I.sword}</i><span class="vs">${I.arrow}</span><i class="role sh">${I.shield}</i><span class="disc xs">${faceOf(d.avatar)}</span>`;
            html = fight;
            if (s.taking) { cls += ' taking'; html = `<span class="disc xs">${faceOf(d.avatar)}</span><i class="act-mini">${I.take}</i>`; }
            else if (s.wait === 'throw') { cls += ' beaten'; html = `${fight}<b class="ok">${I.check}</b>`; }
            if (me === s.defender && s.wait === 'defend') cls += ' me-def';
            if (me === s.attacker && s.wait === 'lead') cls += ' me-att';
            if (st && st.out) { cls = 'status safe'; html = `<b class="place big">${s.places.indexOf(me) + 1}</b>${I.check}`; }
            else if (st && !st.playing) { cls = 'status'; html = `${I.eye}<span class="hourglass">${I.hour}</span>`; }
        } else if (s.phase === 'play' && !st) html = `${I.eye}`;
        T.status.className = cls;
        T.status.innerHTML = html;
    }

    // --- input: tap or drag a card ----------------------------------------------------------

    let drag = null, dropAt = null, playBusy = false;
    function bindHand() {
        const el = T.hand;
        el.addEventListener('pointerdown', (e) => {
            const card = e.target.closest('.card[data-id]');
            if (!card || !S || e.button > 0 || drag) return;
            const id = +card.dataset.id;
            const acts = myActs();
            const p = playable(id, acts);
            drag = {id, card, x: e.clientX, y: e.clientY, moved: false, ok: p.ok, p, pid: e.pointerId, ghost: null};
            try { el.setPointerCapture(e.pointerId); } catch (_) { /* gone */ }
        });
        el.addEventListener('pointermove', (e) => {
            if (!drag || e.pointerId !== drag.pid) return;
            const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) > 9 && drag.ok) startDrag();
            if (drag.moved) moveDrag(e.clientX, e.clientY);
        });
        const end = (e, cancel) => {
            if (!drag || e.pointerId !== drag.pid) return;
            const d = drag;
            if (d.moved) finishDrag(e.clientX, e.clientY, cancel);
            else if (!cancel) { drag = null; tapCard(d.id, d.p); }
            drag = null;
            if (pending) { const p = pending; pending = null; applyState(p); }
        };
        el.addEventListener('pointerup', (e) => end(e, false));
        el.addEventListener('pointercancel', (e) => end(e, true));
        el.addEventListener('lostpointercapture', (e) => end(e, true));
        T.felt.addEventListener('click', (e) => {
            if (selected < 0) return;
            const pile = e.target.closest('.pile.target'), slot = e.target.closest('.slot.target');
            if (pile) playSelected(+pile.dataset.i);
            else if (slot) playSelected(-1);
            else { selected = -1; renderTable(S); }
        });
    }
    function startDrag() {
        drag.moved = true;
        const g = geo(drag.card);
        const ghost = drag.card.cloneNode(true);
        ghost.classList.add('ghost', 'lifted');
        ghost.classList.remove('dim', 'sel');
        ghost.style.cssText = `left:${g.x - g.w / 2}px;top:${g.y - g.h / 2}px;width:${g.w}px;height:${g.h}px;--cw:${g.w}px`;
        T.fly.appendChild(ghost);
        drag.ghost = ghost;
        drag.g = g;
        drag.card.style.visibility = 'hidden';
        selected = drag.id;
        markTargets(drag.p);
    }
    function markTargets(p) {
        T.piles.querySelectorAll('.pile').forEach((el) => el.classList.toggle('target', p.targets.includes(+el.dataset.i)));
        const slot = $('.slot', T.felt);
        if (slot) slot.classList.toggle('target', p.attack || p.transfer);
        T.felt.classList.toggle('drop', p.attack || p.transfer);
    }
    function moveDrag(x, y) {
        const d = drag;
        d.ghost.style.transform = `translate3d(${x - d.x}px,${y - d.y}px,0) rotate(${(x - d.x) * .03}deg) scale(1.08)`;
        const hit = targetAt(x, y, d.p);
        T.piles.querySelectorAll('.pile').forEach((el) => el.classList.toggle('hot', hit && hit.on === +el.dataset.i));
        const slot = $('.slot', T.felt);
        if (slot) slot.classList.toggle('hot', !!hit && hit.on === -1);
    }
    // what a drop at (x, y) would do: a pile it beats, or the felt for an attack or a pass-on
    function targetAt(x, y, p) {
        let best = null, bd = 1e9;
        T.piles.querySelectorAll('.pile').forEach((el) => {
            const i = +el.dataset.i;
            if (!p.targets.includes(i)) return;
            const b = el.getBoundingClientRect();
            const dx = Math.max(b.left - x, 0, x - b.right), dy = Math.max(b.top - y, 0, y - b.bottom);
            const dist = Math.hypot(dx, dy);
            if (dist < 36 && dist < bd) { bd = dist; best = {on: i}; }
        });
        if (best) return best;
        const f = T.felt.getBoundingClientRect();
        const onFelt = x >= f.left && x <= f.right && y >= f.top && y <= f.bottom + 20;
        if (!onFelt) return null;
        if (p.attack || p.transfer) return {on: -1};
        if (p.targets.length === 1) return {on: p.targets[0]};
        return null;
    }
    function finishDrag(x, y, cancel) {
        const d = drag;
        const hit = cancel ? null : targetAt(x, y, d.p);
        T.piles.querySelectorAll('.hot,.target').forEach((el) => el.classList.remove('hot', 'target'));
        T.felt.classList.remove('drop');
        const gb = d.ghost.getBoundingClientRect();
        const at = {x: gb.left + gb.width / 2, y: gb.top + gb.height / 2, w: d.g.w * 1.08, h: d.g.h * 1.08, rot: (x - d.x) * .03};
        d.ghost.remove();
        if (!hit) {
            d.card.style.visibility = '';
            flyInto(d.card, at, {dur: 260});
            selected = -1;
            renderTable(S);
            return;
        }
        selected = -1;
        dropAt = {id: d.id, g: at};
        play(d.id, hit.on);
    }
    function tapCard(id, p) {
        if (!p.ok) {
            const el = handNodes.get(id);
            if (el) { el.classList.remove('peek'); void el.offsetWidth; el.classList.add('peek'); }
            return;
        }
        if (selected === id) { selected = -1; renderTable(S); return; }
        // one clear choice plays at once; otherwise the card lifts and its targets light up
        const choices = p.targets.length + (p.attack || p.transfer ? 1 : 0);
        if (choices === 1) { play(id, p.targets.length ? p.targets[0] : -1); return; }
        selected = id;
        renderTable(S);
    }
    function playSelected(on) {
        const id = selected;
        selected = -1;
        if (id >= 0) play(id, on);
    }
    async function play(id, on) {
        if (playBusy) return;
        playBusy = true;
        const el = handNodes.get(id);
        if (el && !dropAt) dropAt = {id, g: geo(el)};
        try { applyState(await post('/play', {card: id, on})); } catch (e) {
            dropAt = null;
            const n = handNodes.get(id);
            if (n) { n.style.visibility = ''; shake(n); }
            refetch(0);
        } finally { playBusy = false; }
    }
    async function sendTake() {
        if (!S) return;
        try { applyState(await post('/take', {})); } catch (e) { refetch(0); }
    }
    async function sendPass() {
        if (!S) return;
        clearTimeout(autoPassTimer);
        try { applyState(await post('/pass', {step: S.step})); } catch (e) { refetch(0); }
    }

    // --- game over -----------------------------------------------------------------------

    function renderOver(animate) {
        const s = S, L = s.loser, ls = seatOf(L), iHost = s.host === s.you && s.you >= 0;
        const order = s.places.filter((i) => seatOf(i));
        s.seats.forEach((x, i) => { if (x && x.playing && !order.includes(i) && i !== L) order.push(i); });
        const host = seatOf(s.host);
        const rows = order.map((i, k) => {
            const st = seatOf(i);
            return `<div class="sc${i === s.you ? ' me' : ''}" style="--k:${k}">${discHtml(st, `<b class="place">${k + 1}</b>`)}${st.duraks ? capCount(st.duraks) : ''}</div>`;
        }).join('');
        T.overHost.innerHTML = `
        <div class="over-veil${animate ? ' anim' : ''}">
            <div class="over-card">
                <div class="reveal">${ls
                    ? `<div class="loser-av"><span class="disc">${faceOf(ls.avatar)}<i class="cap land"></i></span><span class="nm">${esc(ls.name)}</span><b class="big-count">${capCount(ls.duraks)}</b></div>`
                    : `<div class="loser-av nobody"><span class="eq">${I.equal}</span></div>`}
                </div>
                <div class="scores">${rows}${ls ? `<div class="sc lose" style="--k:${order.length}">${discHtml(ls)}</div>` : ''}</div>
                ${modeHtml()}
                <div class="dock">${iHost
                    ? `<button class="big-btn" data-act="again" aria-label="Again" ${present() < 2 ? 'disabled' : ''}>${I.again}</button>`
                    : `<div class="wait">${host ? `<span class="disc md">${faceOf(host.avatar)}<i class="crown">${I.crown}</i></span>` : ''}<span class="hourglass">${I.hour}</span></div>`}</div>
            </div>
        </div>`;
        if (animate && !CALM) {
            setTimeout(() => { if (!T) return; T.overHost.querySelectorAll('.scores .sc:not(.lose) .disc').forEach((d, k) => setTimeout(() => confetti(d, 10), k * 90)); }, 1300);
        }
    }
    function closeOver() {
        if (T && T.overHost) T.overHost.innerHTML = '';
        overShown = false;
    }

    // --- effects -------------------------------------------------------------------------

    function bump(el) { if (!el || CALM) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    function confetti(el, n) {
        if (CALM || !el || !T) return;
        const rect = el.getBoundingClientRect();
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
            case 'mode': setMode(b.dataset.mode); break;
            case 'take': sendTake(); break;
            case 'pass': sendPass(); break;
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
        if (drag) {
            if (drag.ghost) drag.ghost.remove();
            drag = null;
        }
        pending = null;
        T = null;
        handNodes.clear(); tableNodes.clear();
        clearTimeout(autoPassTimer);
    }
    addEventListener('resize', () => {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => { if (view === 'table' && T && S && !drag) renderTable(S); });
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && code) refetch(0); });

    function boot() {
        const c = linkCode();
        if (c) { joinRoom(c, !store.picked); return; }
        if (store.room && CODE_RE.test(store.room)) { joinRoom(store.room, false); return; }
        renderStart();
    }
    boot();
})();
