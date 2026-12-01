/**
 * Hookmaw page. Rules live in `hooks-engine.js` (window.HooksEngine); the renderer draws a
 * run in 3D. This file builds the screens (island map, gear, the run, results, help),
 * reads the thumb and the keys, keeps the save in localStorage and runs the fixed-tick loop.
 */
import {createRenderer, STAT_STYLE} from './hooks-render.js';
import * as Models from './hooks-models.js';

const E = window.HooksEngine;
const KEY = 'hooks.v1';
const MAX_LEVEL = E.MAX_LEVEL || 10;
const SLOTS = E.SLOTS || 3;
const MAX_STEPS = 6;                // ticks caught up per frame before the clock is let go

const statName = (s) => E.STAT_INFO[s]?.name || s;
const statColor = (s) => STAT_STYLE[s]?.[1] || '#E07FA0';
const PART_NAMES = {horns: 'Horns', shell: 'Shell', wings: 'Wings', belly: 'Belly', spikes: 'Spikes', tusks: 'Tusks', glow: 'Glow', tail: 'Tail'};
const ROMAN = ['', 'I', 'II', 'III'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const sum = (o) => Object.values(o || {}).reduce((n, v) => n + v, 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// --- save ------------------------------------------------------------------------------------

function fresh() {
    return {v: 1, coins: 0, eaten: {}, gear: {hook: 1, cleaver: 1}, slots: ['cleaver', ...Array(SLOTS - 1).fill(null)], reached: 0, cleared: {}, island: 0, runs: 0, pending: null, tips: {}};
}

function load() {
    const base = fresh();
    try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        if (saved && saved.v === 1) {
            const s = {...base, ...saved, gear: {...base.gear, ...(saved.gear || {})}};
            // A slot keeps only a weapon that is owned and not carried twice.
            const was = Array.isArray(s.slots) ? s.slots : [];
            s.slots = Array.from({length: SLOTS}, (_, i) => {
                const id = was[i];
                return id && s.gear[id] && E.GEAR[id]?.kind === 'weapon' && was.indexOf(id) === i ? id : null;
            });
            if (!s.eaten || typeof s.eaten !== 'object') s.eaten = {};
            if (!s.cleared || typeof s.cleared !== 'object') s.cleared = {};
            if (!s.tips || typeof s.tips !== 'object') s.tips = {};
            delete s.toured;
            s.reached = clamp(s.reached | 0, 0, E.ISLANDS.length - 1);
            s.island = clamp(s.island | 0, 0, s.reached);
            return s;
        }
    } catch (_) { /* private mode or junk */ }
    return base;
}

const store = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) { /* no storage */ } };
/** Another tab may have saved since: take the save as it is now before changing it. */
function reload() {
    const s = load();
    for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, s);
}

/** What a run gained goes into the save, less what was already banked of it (`minus`). */
function bank(gained, minus) {
    for (const [k, n] of Object.entries(gained.eaten || {})) {
        const left = n - ((minus && minus.eaten && minus.eaten[k]) || 0);
        if (left > 0) store.eaten[k] = (store.eaten[k] || 0) + left;
    }
    store.coins += Math.max(0, (gained.coins || 0) - ((minus && minus.coins) || 0));
}
/** Runs settled by another visit, the last few (an older save kept just one, as an object). */
const SETTLED = 4;
const settledList = () => (Array.isArray(store.settled) ? store.settled : store.settled && store.settled.id ? [store.settled] : []);
const settledOf = (id) => settledList().find((x) => x.id === id) || null;
/**
 * A run cut off by a closed tab left its gains in `pending`; the next visit (in any tab)
 * banks them and notes which run it was, so that run, if it comes back, banks only the rest.
 */
function settlePending(mine) {
    const p = store.pending;
    if (!p) return;
    store.pending = null;
    if (mine && p.id === mine) return;
    // A pending entry holds the run's gains so far: bank only what an earlier one of the same
    // run did not, and remember the most banked of each kind.
    const prev = settledOf(p.id);
    bank(p, prev);
    const eaten = {...(prev ? prev.eaten : {})};
    for (const [k, n] of Object.entries(p.eaten || {})) eaten[k] = Math.max(eaten[k] || 0, n);
    const entry = {id: p.id, eaten, coins: Math.max(p.coins || 0, prev ? prev.coins || 0 : 0)};
    store.settled = [...settledList().filter((x) => x.id !== p.id), entry].slice(-SETTLED);
}
settlePending(null);
save();

/** A one-time cue, remembered in the save. True the first time only. */
function firstTime(tip) {
    if (store.tips[tip]) return false;
    reload();
    store.tips[tip] = true;
    save();
    return true;
}

const loadout = () => ({hook: store.gear.hook || 1, weapons: store.slots.filter(Boolean).map((id) => ({id, lvl: store.gear[id]}))});
const weaponIds = () => Object.keys(E.GEAR).filter((id) => E.GEAR[id].kind === 'weapon');
const gearIds = () => ['hook', ...weaponIds()];
const price = (id) => E.levelCost(id, 0);
const clearedCount = () => E.ISLANDS.filter((isle) => store.cleared[isle.id]).length;
/** The shop sells a piece once `shop` islands are cleared; its boss may drop it sooner. */
const inShop = (id) => clearedCount() >= (E.GEAR[id].shop | 0);

/** Where a piece of gear stands: owned (level, next cost), in the shop, or locked. `can`: coins cover the next step. */
function gearState(id) {
    const lvl = store.gear[id] || 0;
    if (lvl) {
        const top = lvl >= MAX_LEVEL, cost = top ? 0 : E.levelCost(id, lvl);
        return {owned: true, lvl, top, cost, can: !top && store.coins >= cost};
    }
    if (inShop(id)) { const cost = price(id); return {shop: true, cost, can: store.coins >= cost}; }
    return {locked: true};
}
const canSpend = () => gearIds().some((id) => gearState(id).can);

// --- pictures -------------------------------------------------------------------------------

const icons = new Map();
function iconUrl(kind, id) {
    const key = `${kind}:${id}`;
    if (!icons.has(key)) {
        let url = '';
        try { url = (Models.renderIcon && Models.renderIcon(kind, id, 128)) || ''; } catch (_) { /* drawn as a letter */ }
        icons.set(key, url);
    }
    return icons.get(key);
}
function icon(kind, id, cls = 'ic') {
    const url = iconUrl(kind, id);
    const name = (kind === 'gear' ? E.GEAR[id] : E.MONSTERS[id])?.name || id;
    return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : `<span class="${cls} letter">${esc(name[0])}</span>`;
}

const S = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const SVG = {
    home: S('<path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/>'),
    gear: S('<path d="M14 4a4 4 0 1 1-4 4"/><path d="M10 8v5a5 5 0 1 0 10 0"/><path d="M17 13l3-1"/>'),
    help: S('<path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><circle cx="12" cy="18.5" r=".6"/>'),
    pause: S('<path d="M9 6v12M15 6v12"/>'),
    back: S('<path d="M15 5l-7 7 7 7"/>'),
    lock: S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    up: S('<path d="M12 19V6"/><path d="M6 11l6-6 6 6"/>'),
    clock: S('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M10 2.5h4"/>'),
    map: S('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>'),
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5z"/></svg>',
    spark: S('<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>'),
};
const MEAT = '<svg class="meat" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 2.5c3 0 5 2.2 5 5 0 3.4-3.2 5.6-6.2 5.4l-2.6 2.6a2 2 0 1 1-2.6 2.4 2 2 0 1 1 1.1-3.5l2.6-2.6C9.5 8.6 9.5 2.5 12.5 2.5z" fill="#C8642F" stroke="#2B2A1F" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 5.5c1.6-.6 3 .2 3.4 1.4" fill="none" stroke="#F2B08A" stroke-width="1.4" stroke-linecap="round"/></svg>';
const LOGO = `<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M6 27c0-10 7-17 16-17s16 7 16 17c0 7-7 11-16 11S6 34 6 27z" fill="#8DB24A" stroke="#2B2A1F" stroke-width="2"/>
<circle cx="15" cy="13" r="5" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="2"/><circle cx="29" cy="13" r="5" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="2"/>
<circle cx="16" cy="14" r="2" fill="#2B2A1F"/><circle cx="28" cy="14" r="2" fill="#2B2A1F"/>
<path d="M9 26q13 12 26 0" fill="#7A2E2A" stroke="#2B2A1F" stroke-width="2" stroke-linejoin="round"/><path d="M14 27l2 3 2-2.5 2 3 2-3 2 3 2-3 2 2.5 2-3" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="1"/>
<path d="M36 10q5 2 4 8" fill="none" stroke="#B8612E" stroke-width="2.4" stroke-dasharray="2.6 1.6" stroke-linecap="round"/><path d="M40 18q1 4-2 4" fill="none" stroke="#5A5A55" stroke-width="2.4" stroke-linecap="round"/></svg>`;
const COINS = '<strong data-coins>0</strong>';

// --- the page ---------------------------------------------------------------------------------

const app = $('app');
app.innerHTML = `
<div class="wrap" id="wrap">
  <section class="screen" id="home">
    <header class="bar">
      <a href="/games" class="tool" aria-label="All games">${SVG.home}</a>
      <div class="logo">${LOGO}<h1>Hook<span>maw</span></h1></div>
      <div class="wallet" aria-label="Coins"><span class="coin"></span>${COINS}</div>
      <button class="tool" data-act="help" aria-label="How to play">${SVG.help}</button>
    </header>
    <div class="map-card">
      <svg class="map" id="map" viewBox="0 0 360 440" role="group" aria-label="Islands"></svg>
    </div>
    <div class="isle" id="isle" aria-live="polite"></div>
    <div class="dock">
      <button class="side-btn" data-act="gear" aria-label="Gear"><span class="side-ic" id="gear-ic"></span><small>Gear</small><i class="badge" hidden></i></button>
      <button class="big-btn" data-act="play"><span>${SVG.play}Play</span><small id="play-sub"></small></button>
    </div>
  </section>
  <section class="screen" id="gear" hidden>
    <header class="bar">
      <button class="tool" data-act="home" aria-label="Map">${SVG.back}</button>
      <h2 class="bar-title">Gear</h2>
      <div class="wallet" aria-label="Coins"><span class="coin"></span>${COINS}</div>
    </header>
    <div class="stage">
      <div class="preview-host" id="preview-host"></div>
      <span class="stage-tag" id="stage-tag"></span>
      <div class="slots" id="slots"></div>
    </div>
    <div class="seg" role="tablist">
      <button role="tab" data-tab="gear">Gear</button>
      <button role="tab" data-tab="maw">Maw</button>
    </div>
    <div class="panel" id="panel"></div>
    <div class="dock">
      <button class="big-btn" data-act="play"><span>${SVG.play}Play</span><small id="gear-sub"></small></button>
    </div>
  </section>
</div>
<section class="run" id="run" hidden>
  <div class="view-host" id="run-host"></div>
  <div class="hud" id="hud">
    <div class="hud-row">
      <div class="hp" role="progressbar" aria-label="Health" aria-valuemin="0"><i class="hp-fill" id="hp-fill"></i><b id="hp-text"></b></div>
      <button class="tool glass" id="pause-btn" data-act="pause" aria-label="Pause">${SVG.pause}</button>
    </div>
    <div class="hud-row chips">
      <span class="chip clock" id="clock-chip" aria-label="Boss in"><span class="boss-ic" id="clock-ic"></span><b id="clock">0:00</b></span>
      <span class="chip" aria-label="Eaten">${MEAT}<b id="food">0</b></span>
      <span class="chip" id="coin-chip" aria-label="Coins"><span class="coin"></span><b id="run-coins">0</b></span>
    </div>
    <div class="boss" id="boss" hidden><span id="boss-name"></span><div class="boss-bar"><i id="boss-fill"></i></div></div>
  </div>
  <div class="banner" id="banner" aria-live="polite"></div>
  <div class="cue" id="cue" hidden aria-hidden="true"><span class="cue-pad"><i class="cue-knob"></i></span><b id="cue-text">Drag to move</b></div>
  <div class="stick" id="stick" hidden><i class="knob" id="knob"></i></div>
  <div class="overlay" id="overlay" hidden role="dialog" aria-modal="true"></div>
</section>
<div class="sheet" id="sheet" hidden>
  <div class="sheet-card" role="dialog" aria-modal="true">
    <button class="sheet-close" data-act="close-sheet" aria-label="Close">×</button>
    <div id="sheet-body"></div>
  </div>
</div>
<div class="toast" id="toast" role="status"></div>`;

const els = {
    wrap: $('wrap'), home: $('home'), gear: $('gear'), map: $('map'), isle: $('isle'), playSub: $('play-sub'), gearIc: $('gear-ic'),
    previewHost: $('preview-host'), stageTag: $('stage-tag'), slots: $('slots'), panel: $('panel'), gearSub: $('gear-sub'),
    run: $('run'), runHost: $('run-host'), coinChip: $('coin-chip'), hpFill: $('hp-fill'), hpText: $('hp-text'), clock: $('clock'), clockChip: $('clock-chip'), clockIc: $('clock-ic'),
    food: $('food'), runCoins: $('run-coins'), boss: $('boss'), bossName: $('boss-name'), bossFill: $('boss-fill'),
    banner: $('banner'), cue: $('cue'), cueText: $('cue-text'), stick: $('stick'), knob: $('knob'), overlay: $('overlay'),
    sheet: $('sheet'), sheetBody: $('sheet-body'), toast: $('toast'),
    coins: [...document.querySelectorAll('[data-coins]')],
};
if (matchMedia('(hover: hover) and (pointer: fine)').matches) els.cueText.textContent = 'Drag or WASD to move';

// --- renderer: one WebGL canvas, moved between the gear preview and the run -----------------------

const canvas = document.createElement('canvas');
canvas.className = 'view';
canvas.setAttribute('aria-hidden', 'true');
let renderer = null;
let coinsLanded = 0, coinT = 0, coinBumps = 0, bumpAnim = null;
const BUMP_KF = [{transform: 'scale(1)'}, {transform: 'scale(1.18)', offset: 0.4}, {transform: 'scale(1)'}];
function gl(host) {
    if (canvas.parentNode !== host) host.appendChild(canvas);
    if (!renderer) {
        renderer = createRenderer(canvas);
        // Coins fly from a kill to the HUD's counter, which counts them as they land;
        // drawHud bumps the chip once per frame however many landed.
        renderer.onCoin = (n) => { coinsLanded += n || 1; coinBumps++; };
    }
    renderer.resize();
    return renderer;
}
function aimCoins() {
    const r = els.coinChip.getBoundingClientRect(), v = canvas.getBoundingClientRect();
    if (r.width && v.width) renderer.setCoinTarget((r.left + r.width / 2 - v.left) / v.width, (r.top + r.height / 2 - v.top) / v.height);
}

let screen = 'home';
function show(name) {
    screen = name;
    els.home.hidden = name !== 'home';
    els.gear.hidden = name !== 'gear';
    els.run.hidden = name !== 'run';
    els.wrap.hidden = name === 'run';
    document.body.classList.toggle('running', name === 'run');
    if (name === 'home') renderHome();
    if (name === 'gear') { dressed = ''; renderGear(); }
    loop();
}

function renderWallet() { for (const el of els.coins) el.textContent = store.coins; }
/** A dot on every Gear button while the coins cover a level up or a purchase. */
function renderBadges() {
    const on = canSpend();
    for (const b of document.querySelectorAll('.badge')) b.hidden = !on;
}

// --- home: the island map ---------------------------------------------------------------------

const SPOTS = [[92, 368, 50], [258, 316, 46], [116, 226, 46], [258, 142, 46], [124, 64, 50]];

/** A lumpy island outline, the same every time for an index. */
function blob(cx, cy, r, seed) {
    const pts = [];
    const n = 11;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = 0.82 + 0.18 * Math.sin(seed * 7.1 + i * 2.3) * Math.cos(seed * 3.7 + i * 1.3);
        pts.push([cx + Math.cos(a) * r * k * 1.12, cy + Math.sin(a) * r * k * 0.8]);
    }
    // Through the midpoints, each point a curve's control: a smooth closed outline.
    const mid = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
    let d = `M${mid(pts[0], pts[1])}`;
    for (let i = 1; i <= n; i++) {
        const q = pts[i % n];
        d += ` Q${q[0].toFixed(1)} ${q[1].toFixed(1)} ${mid(q, pts[(i + 1) % n])}`;
    }
    return `${d}Z`;
}

/** A small picture of an island, in its own colours. */
function isleBadge(i) {
    const isle = E.ISLANDS[i];
    return `<svg class="isle-pic" viewBox="0 0 64 48" aria-hidden="true"><path d="${blob(32, 26, 22, i + 1)}" fill="${isle.palette?.ground || '#9DB86A'}" stroke="rgba(30,30,20,.55)" stroke-width="2"/>
<path d="${blob(30, 23, 12, i + 4)}" fill="${isle.palette?.accent || '#E8D7A0'}" opacity=".6"/></svg>`;
}

function renderMap() {
    const path = SPOTS.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    let out = `<g class="waves">${[[30, 140], [300, 40], [20, 300], [320, 236], [200, 420], [36, 430], [190, 190], [210, 64]].map(([x, y]) => `<path d="M${x} ${y}q6-5 12 0t12 0"/>`).join('')}</g>
<path class="route" d="${path}"/>`;
    E.ISLANDS.forEach((isle, i) => {
        const [x, y, r] = SPOTS[i] || [180, 150, 40];
        const locked = i > store.reached, cleared = !!store.cleared[isle.id], picked = i === store.island;
        const ground = isle.palette?.ground || '#9DB86A', accent = isle.palette?.accent || '#E8D7A0';
        out += `<g class="spot${locked ? ' locked' : ''}${picked ? ' picked' : ''}${cleared ? ' cleared' : ''}" data-isle="${i}" role="button" tabindex="${locked ? -1 : 0}" aria-label="${esc(isle.name)}${locked ? ', locked' : cleared ? ', cleared' : ''}">
<path class="shore" d="${blob(x, y + 3, r + 6, i + 1)}"/>
<path class="land" d="${blob(x, y, r, i + 1)}" fill="${ground}"/>
<path class="lip" d="${blob(x - 2, y - 4, r * 0.55, i + 4)}" fill="${accent}"/>
${picked ? `<ellipse class="ring" cx="${x}" cy="${y + 2}" rx="${r * 1.35}" ry="${r}"/>` : ''}
<circle class="num-bg" cx="${x}" cy="${y + r * 0.85}" r="12"/>${cleared && !picked
            ? `<path class="num-check" d="M${x - 5} ${y + r * 0.85}l3.5 3.5 6.5-7"/>`
            : `<text class="num" x="${x}" y="${y + r * 0.85 + 4.5}">${i + 1}</text>`}
${locked ? `<g class="lock" transform="translate(${x - 11} ${y - 18}) scale(.92)">${SVG.lock.replace(/<\/?svg[^>]*>/g, '')}</g>` : ''}
${cleared ? `<g class="flag" transform="translate(${x + r * 0.55} ${y - r * 0.7})"><path d="M0 0v22"/><path class="cloth" d="M1 1h13l-4 5 4 5H1z"/></g>` : ''}
</g>`;
    });
    const [mx, my] = SPOTS[store.island];
    out += `<g class="me" transform="translate(${mx - 16} ${my - 44})"><g class="bob">${LOGO.replace('<svg', '<svg width="32" height="32"')}</g></g>`;
    els.map.innerHTML = out;
}

function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What the big Play button plays, under its label. */
const playsLine = () => `${store.island + 1} · ${E.ISLANDS[store.island].name}`;

function renderHome() {
    renderWallet();
    renderMap();
    const i = store.island, isle = E.ISLANDS[i];
    const times = store.cleared[isle.id] || 0;
    els.isle.innerHTML = `<div class="isle-top"><span class="isle-n">${i + 1}</span><h2>${esc(isle.name)}</h2>${times ? `<span class="tag" aria-label="Cleared">${SVG.check}${times > 1 ? `<b>×${times}</b>` : ''}</span>` : ''}</div>
<div class="isle-row"><div class="foes">${isle.kinds.map((k) => `<button class="foe" data-foe="${k}" aria-label="${esc(E.MONSTERS[k].name)}">${icon('monster', k)}</button>`).join('')}</div>
<button class="boss-at" data-foe="${isle.boss}" aria-label="Boss after ${fmtTime(isle.duration)}">${SVG.clock}<b>${fmtTime(isle.duration)}</b>${icon('monster', isle.boss)}</button></div>`;
    els.playSub.textContent = playsLine();
    if (!els.gearIc.firstChild) els.gearIc.innerHTML = icon('gear', 'cleaver');
    renderBadges();
}

els.home.addEventListener('click', (e) => {
    const foe = e.target.closest('[data-foe]');
    if (foe) {
        const m = E.MONSTERS[foe.dataset.foe];
        toast(m.boss ? `${m.name} comes when the clock runs out` : `${m.name} feeds ${statName(m.feeds)}`);
        return;
    }
    const spot = e.target.closest('[data-isle]');
    if (!spot) return;
    const i = Number(spot.dataset.isle);
    reload();
    if (i > store.reached) { toast(`Clear island ${store.reached + 1} first`); return; }
    store.island = i;
    save();
    renderHome();
});
els.map.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.isle) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', {bubbles: true})); } });

// --- gear ---------------------------------------------------------------------------------------

let tab = 'gear', sel = '', flash = '';

function pips(lvl) {
    let out = '<span class="pips" aria-hidden="true">';
    for (let i = 1; i <= MAX_LEVEL; i++) out += `<i class="${i <= lvl ? 'on' : ''}"></i>`;
    return `${out}</span>`;
}

function renderSlots() {
    const tile = (id, cls) => `<button class="slot${cls}${sel === id ? ' sel' : ''}${flash === id ? ' pop' : ''}" data-pick="${id}" aria-label="${esc(E.GEAR[id].name)}, level ${store.gear[id]}">${icon('gear', id)}<b class="lv">${store.gear[id]}</b></button>`;
    els.slots.innerHTML = tile('hook', ' hook') + store.slots.map((id) => (id ? tile(id, '') : '<span class="slot empty" aria-label="Empty slot">+</span>')).join('');
}

function renderArmory() {
    const tiles = gearIds().map((id) => {
        const s = gearState(id), on = s.owned && (id === 'hook' || store.slots.includes(id));
        const foot = s.owned ? `Lv ${s.lvl}` : s.shop ? `<span class="coin"></span>${s.cost}` : SVG.lock;
        const cls = `${s.owned ? '' : s.shop ? ' shop' : ' locked'}${on ? ' on' : ''}${sel === id ? ' sel' : ''}${flash === id ? ' pop' : ''}${s.shop && !s.can ? ' poor' : ''}`;
        return `<button class="tile${cls}" data-pick="${id}" aria-label="${esc(E.GEAR[id].name)}">${icon('gear', id)}<span class="foot">${foot}</span>${on ? `<i class="check">${SVG.check}</i>` : ''}${s.can ? `<i class="up">${SVG.up}</i>` : ''}</button>`;
    }).join('');
    return `<div class="armory">${tiles}</div>${detailHtml(sel)}`;
}

function detailHtml(id) {
    const g = E.GEAR[id], s = gearState(id);
    let acts;
    if (s.owned) {
        const carried = store.slots.includes(id), room = store.slots.includes(null);
        const carry = id === 'hook' ? ''
            : carried ? `<button class="mid-btn ghost" data-off="${id}">Take off</button>`
                : `<button class="mid-btn" data-carry="${id}" ${room ? '' : 'disabled'}>${room ? 'Carry' : 'Slots full'}</button>`;
        const up = s.top ? '<span class="maxed">Top level</span>'
            : `<button class="mid-btn up" data-up="${id}" ${s.can ? '' : 'disabled'}>${SVG.up}Lv ${s.lvl + 1}<span class="cost"><span class="coin"></span>${s.cost}</span></button>`;
        const gain = !s.top && E.gains ? E.gains(id, s.lvl + 1) : '';
        acts = `${gain ? `<p class="gains">${SVG.up}${esc(gain)}</p>` : ''}<div class="d-acts">${carry}${up}</div>`;
    } else if (s.shop) {
        acts = `<div class="d-acts"><button class="mid-btn buy" data-buy="${id}" ${s.can ? '' : 'disabled'}>Buy<span class="cost"><span class="coin"></span>${s.cost}</span></button></div>`;
    } else {
        const boss = g.drop && E.MONSTERS[g.drop];
        acts = `<div class="d-lock">${SVG.lock}<span>In the shop after island ${g.shop}</span></div>${boss ? `<div class="d-lock">${icon('monster', g.drop)}<span>${esc(boss.name)} drops it</span></div>` : ''}`;
    }
    return `<div class="detail" id="detail"><div class="d-head">${icon('gear', id)}<div class="d-name"><b>${esc(g.name)}</b>${s.owned ? pips(s.lvl) : ''}</div>${s.owned ? `<span class="d-lv">Lv ${s.lvl}</span>` : ''}</div>
<p class="d-desc">${esc(g.desc || '')}</p>${acts}</div>`;
}

const feeders = (stat) => Object.keys(E.MONSTERS).filter((k) => E.MONSTERS[k].feeds === stat && !E.MONSTERS[k].boss);

/** A bonus as the engine words it, cut to its number: "+12%". */
function fmtBonus(stat, v) {
    const n = Math.round(v * 10) / 10;
    const fmt = E.STAT_INFO[stat]?.fmt || '+{n}';
    return fmt.replace('{n}', n).split(' ')[0];
}

function renderMaw() {
    const grow = E.growth(store.eaten), muts = E.mutations(store.eaten);
    const stats = E.STATS.map((s) => {
        const v = grow[s] || 0, who = feeders(s)[0];
        return `<button class="stat-t${v >= 0.05 ? '' : ' zero'}" data-stat="${s}" style="--c:${statColor(s)}">${who ? icon('monster', who) : ''}<b>${esc(fmtBonus(s, v))}</b><small>${esc(statName(s))}</small></button>`;
    }).join('');
    const parts = Object.keys(PART_NAMES).map((p) => {
        const t = muts[p] || 0, st = E.PARTS?.[p]?.stats || [];
        return `<button class="part${t ? ' has' : ''}" data-part="${p}" style="--c:${statColor(st[0])}"><small>${PART_NAMES[p]}</small><span class="tiers">${[1, 2, 3].map((n) => `<i class="${n <= t ? 'on' : ''}"></i>`).join('')}</span></button>`;
    }).join('');
    return `<div class="statgrid">${stats}</div><h3 class="sub">Mutations</h3><div class="partgrid">${parts}</div>`;
}

function renderGear() {
    renderWallet();
    if (!E.GEAR[sel]) sel = store.slots.find(Boolean) || 'hook';
    for (const b of els.gear.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    renderSlots();
    els.panel.innerHTML = tab === 'gear' ? renderArmory() : renderMaw();
    flash = '';
    els.stageTag.innerHTML = `${MEAT}<b>${sum(store.eaten)}</b>`;
    els.gearSub.textContent = playsLine();
    // Maw is dressed again only when what it carries changed, so the turntable keeps turning.
    const worn = JSON.stringify(store.slots);
    if (screen === 'gear' && worn !== dressed) {
        const first = !dressed;
        dressed = worn;
        try {
            const r = gl(els.previewHost);
            r.setHero(store.eaten, loadout());
            // Entering frames Maw at once; a change of gear after that eases the frame.
            if (first) r.preview('hero');
        } catch (err) { console.error(err); }
    }
}
let dressed = '';

function equip(id) {
    reload();
    const i = store.slots.indexOf(null);
    if (i < 0 || store.slots.includes(id)) return;
    store.slots[i] = id;
    flash = id;
    save();
    renderGear();
}

function unequip(id) {
    reload();
    const i = store.slots.indexOf(id);
    if (i < 0) return;
    store.slots[i] = null;
    save();
    renderGear();
}

function levelUp(id) {
    reload();
    const lvl = store.gear[id], cost = E.levelCost(id, lvl);
    if (lvl >= MAX_LEVEL || store.coins < cost) return;
    store.coins -= cost;
    store.gear[id] = lvl + 1;
    flash = id;
    save();
    renderGear();
    spent();
}

function buy(id) {
    reload();
    const cost = price(id);
    if (store.gear[id] || store.coins < cost) return;
    store.coins -= cost;
    store.gear[id] = 1;
    if (store.slots.includes(null)) store.slots[store.slots.indexOf(null)] = id;
    flash = id;
    save();
    renderGear();
    spent();
}

/** The wallet dips when coins are spent; the tile that got them pops (flash). */
const SPEND_KF = [{transform: 'scale(1)'}, {transform: 'scale(.86)', offset: 0.35}, {transform: 'scale(1)'}];
function spent() {
    for (const el of els.coins) el.parentNode.animate(SPEND_KF, {duration: 280, easing: 'ease-out'});
}

els.gear.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.tab) { tab = d.tab; renderGear(); els.panel.scrollTop = 0; }
    else if (d.pick) {
        sel = d.pick;
        tab = 'gear';
        renderGear();
        $('detail')?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    }
    else if (d.carry) equip(d.carry);
    else if (d.off) unequip(d.off);
    else if (d.up) levelUp(d.up);
    else if (d.buy) buy(d.buy);
    else if (d.stat) toast(`${statName(d.stat)}: ${E.STAT_INFO[d.stat]?.desc || ''}`);
    else if (d.part) toast(`${PART_NAMES[d.part]}: from ${(E.PARTS?.[d.part]?.stats || []).map(statName).join(' and ')}`);
});

// --- the run -------------------------------------------------------------------------------------

let run = null, raf = 0, last = 0, acc = 0, paused = false, ended = 0, before = null, runId = '', banked = false;
const input = {x: 0, z: 0};
const hud = {hp: -1, max: -1, clock: '', food: -1, coins: -1, bossHp: -1};
let food = 0, bossRef = null, moved = false;

function startRun() {
    reload();
    const i = store.island, isle = E.ISLANDS[i];
    before = {eaten: {...store.eaten}, reached: store.reached};
    store.runs++;
    save();
    const seed = (Date.now() ^ (store.runs * 2654435761)) >>> 0;
    runId = `${seed.toString(36)}-${Date.now().toString(36)}`;
    banked = false;
    run = new E.Run({island: i, loadout: loadout(), eaten: {...store.eaten}, seed, owned: Object.keys(store.gear)});
    acc = 0; paused = false; ended = 0; food = 0; bossRef = null; coinsLanded = 0; coinT = 0; coinBumps = 0;
    for (const k of Object.keys(hud)) hud[k] = typeof hud[k] === 'string' ? '' : -1;
    els.overlay.hidden = true;
    els.boss.hidden = true;
    els.clockChip.classList.remove('due');
    els.clockIc.innerHTML = icon('monster', isle.boss);
    // The thumb cue shows until Maw has been moved once, ever.
    moved = !!store.tips.move;
    els.cue.hidden = moved;
    els.cue.classList.remove('gone');
    show('run');
    let r;
    try {
        r = gl(els.runHost);
        r.preview(null);
        // The loadout first: the island builds and compiles what that loadout will draw.
        r.setHero(store.eaten, loadout());
        r.setIsland(isle);
    } catch (e) {
        console.error(e);
        run = null;
        show('home');
        toast('This device cannot draw the 3D game.');
        return;
    }
    aimCoins();
    last = performance.now();
}

function movedOnce() {
    moved = true;
    els.cue.classList.add('gone');
    firstTime('move');
}

function loop() {
    if (!raf && (screen === 'run' || screen === 'gear')) { last = performance.now(); raf = requestAnimationFrame(frame); }
}

function frame(now) {
    raf = 0;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (screen === 'gear') {
        if (renderer && !document.hidden) renderer.frame(null, 1, dt);
        loop();
        return;
    }
    if (screen !== 'run' || !run) return;
    // A paused run stays on screen as drawn; nothing ticks until it resumes.
    if (paused || document.hidden) return;
    // After the end the run keeps stepping a moment, so the last bites and falls play out.
    if (run.over) {
        ended += dt;
        if (ended > 1.6) { finish(); return; }
    }
    acc += dt;
    let n = 0;
    while (acc >= E.TICK && n < MAX_STEPS) {
        readKeys();
        run.step(input);
        renderer.consume(run.events, run);
        onEvents(run.events);
        acc -= E.TICK;
        n++;
    }
    if (n === MAX_STEPS) acc = 0;
    renderer.frame(run, acc / E.TICK, dt);
    drawHud();
    loop();
}

function drawHud() {
    const h = run.hero;
    const hp = Math.max(0, Math.ceil(h.hp)), max = Math.ceil(h.maxHp);
    if (hp !== hud.hp || max !== hud.max) {
        hud.hp = hp; hud.max = max;
        els.hpFill.style.transform = `scaleX(${clamp(h.hp / h.maxHp, 0, 1)})`;
        els.hpText.textContent = hp;
        els.hpFill.parentNode.classList.toggle('low', h.hp < h.maxHp * 0.3);
    }
    const left = run.duration - run.time;
    const clock = run.bossDue ? 'Boss!' : fmtTime(left);
    if (clock !== hud.clock) { hud.clock = clock; els.clock.textContent = clock; els.clockChip.classList.toggle('due', run.bossDue || left < 10); }
    if (food !== hud.food) { hud.food = food; els.food.textContent = food; }
    // Counted as they land; a coin that never flies (low quality, the end) is caught up.
    const real = run.gained.coins | 0;
    if (coinsLanded > real || run.time - coinT > 1.2 || run.over) coinsLanded = real;
    if (coinsLanded !== hud.coins) { hud.coins = coinsLanded; els.runCoins.textContent = coinsLanded; }
    if (coinBumps) {
        coinBumps = 0;
        // One reused animation, restarted without a forced layout.
        if (bumpAnim) { bumpAnim.cancel(); bumpAnim.play(); } else bumpAnim = els.coinChip.animate(BUMP_KF, {duration: 250, easing: 'ease-out'});
    }
    if (bossRef) {
        const f = Math.round(clamp(bossRef.hp / bossRef.maxHp, 0, 1) * 200);
        if (f !== hud.bossHp) { hud.bossHp = f; els.bossFill.style.transform = `scaleX(${f / 200})`; }
    }
}

let bannerTimer = 0;
function banner(text, kind = '') {
    els.banner.textContent = text;
    els.banner.className = `banner ${kind}`;
    void els.banner.offsetWidth;
    els.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => els.banner.classList.remove('show'), 1800);
}

function onEvents(events) {
    for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        switch (ev.t) {
            case 'eat': food++; break;
            case 'coin': coinT = run.time; break;
            case 'boss': {
                const m = run.boss || run.monsters.find((x) => x.id === ev.id);
                if (m) {
                    bossRef = m;
                    els.bossName.textContent = E.MONSTERS[m.kind]?.name || 'Boss';
                    els.boss.hidden = false;
                    banner(`${E.MONSTERS[m.kind]?.name || 'The boss'} is here!`, 'warn');
                    if (firstTime('boss')) setTimeout(() => { if (screen === 'run' && run && !run.over) toast('Beat it to clear the island'); }, 1900);
                }
                break;
            }
            case 'die': case 'chomp': if (bossRef && ev.id === bossRef.id && bossRef.hp <= 0) els.boss.hidden = true; break;
            case 'clear': banner('Island cleared!', 'grow'); break;
            case 'dead': banner('Maw is down', 'warn'); break;
            default: break;
        }
    }
}

/** The index of the island this run is on. */
const runIsland = () => { const i = run ? E.ISLANDS.indexOf(run.island) : -1; return i >= 0 ? i : store.island; };

/** Banks the run and shows what it brought. */
function finish() {
    if (!run || banked) return;
    banked = true;
    reload();
    const played = runIsland();
    const isle = E.ISLANDS[played];
    const gained = run.gained, won = !!run.won;
    settlePending(runId);
    // Another tab may have banked part of this run from its pending save.
    bank(gained, settledOf(runId));
    const got = [];
    // The engine drops a boss's gear only when it is not owned yet.
    for (const id of gained.drops || []) {
        if (!E.GEAR[id] || store.gear[id]) continue;
        store.gear[id] = 1;
        got.push(id);
        sel = id;
        const free = store.slots.indexOf(null);
        if (free >= 0) store.slots[free] = id;
    }
    if (won) {
        store.cleared[isle.id] = (store.cleared[isle.id] || 0) + 1;
        const next = Math.min(played + 1, E.ISLANDS.length - 1);
        store.reached = Math.max(store.reached, next);
        // Forward: every way back to Play (results, gear, map) now plays the next island.
        store.island = next;
    }
    save();
    showResults(won, gained, got, played);
}

/** The bottom of an overlay: one big button and the small ones under it. */
function endActs(primary, small) {
    return `<div class="end-acts">${primary}<div class="end-row">${small}</div></div>`;
}
const gearBtn = () => `<button class="mid-btn ghost" data-act="to-gear">${SVG.gear}Gear<i class="badge"${canSpend() ? '' : ' hidden'}></i></button>`;

function showResults(won, gained, got, played) {
    const g0 = E.growth(before.eaten), g1 = E.growth(store.eaten);
    const m0 = E.mutations(before.eaten), m1 = E.mutations(store.eaten);
    const eaten = Object.entries(gained.eaten || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const grew = E.STATS.filter((s) => (g1[s] || 0) - (g0[s] || 0) >= 0.05);
    const muts = Object.keys(m1).filter((p) => (m1[p] || 0) > (m0[p] || 0));
    const unlocked = store.reached > before.reached ? store.reached : -1;
    const kind = won ? 'won' : run.quit ? 'quit' : 'lost';
    const title = won ? 'Island cleared!' : run.quit ? 'Back to shore' : 'Maw is down';
    const label = won ? (store.island !== played ? 'Next island' : 'Play again') : run.quit ? 'Play again' : 'Try again';
    const delay = (i) => `style="animation-delay:${(0.25 + i * 0.05).toFixed(2)}s"`;
    els.overlay.innerHTML = `<div class="end ${kind}">
  <div class="end-card">
    <p class="end-isle">${played + 1} · ${esc(E.ISLANDS[played].name)}</p>
    <h2>${title}</h2>
    <div class="haul"><span class="haul-c"><span class="coin"></span>+${gained.coins | 0}</span><span class="haul-f">${MEAT}+${sum(gained.eaten)}</span></div>
    ${eaten.length ? `<div class="eaten">${eaten.map(([k, n], i) => `<span class="foe" ${delay(i)}>${icon('monster', k)}<b>${n}</b></span>`).join('')}</div>` : ''}
    ${grew.length ? `<div class="grew">${grew.map((s) => `<span style="--c:${statColor(s)}">${esc(statName(s))}<b>${esc(fmtBonus(s, (g1[s] || 0) - (g0[s] || 0)))}</b></span>`).join('')}</div>` : ''}
    ${muts.map((p) => `<div class="news grow">${SVG.spark}<span><small>Maw grew</small><b>${PART_NAMES[p]} ${ROMAN[m1[p]]}</b></span></div>`).join('')}
    ${got.map((id) => `<div class="news drop">${icon('gear', id)}<span><small>New gear</small><b>${esc(E.GEAR[id].name)}</b></span></div>`).join('')}
    ${unlocked >= 0 ? `<div class="news unlock">${isleBadge(unlocked)}<span><small>Unlocked</small><b>${esc(E.ISLANDS[unlocked].name)}</b></span></div>` : ''}
  </div>
  ${endActs(`<button class="big-btn" data-act="play" data-primary><span>${SVG.play}${label}</span><small>${esc(playsLine())}</small></button>`,
        `${gearBtn()}<button class="mid-btn ghost" data-act="home">${SVG.map}Map</button>`)}
</div>`;
    els.overlay.hidden = false;
    els.boss.hidden = true;
    els.cue.hidden = true;
    dropStick();
}

function pause() {
    if (!run || run.over || paused) return;
    paused = true;
    // A clicked pause button keeps focus, and its own Enter would beat the overlay's.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    els.overlay.innerHTML = `<div class="end paused">
  <div class="end-card">
    <p class="end-isle">${runIsland() + 1} · ${esc(E.ISLANDS[runIsland()].name)}</p>
    <h2>Paused</h2>
    <div class="haul"><span class="haul-c"><span class="coin"></span>${run.gained.coins | 0}</span><span class="haul-f">${MEAT}${food}</span></div>
  </div>
  ${endActs('<button class="big-btn" data-act="resume" data-primary><span>Resume</span></button>',
        `<button class="mid-btn ghost" data-act="help">${SVG.help}Help</button><button class="mid-btn ghost warn" data-act="quit">Give up</button>`)}
</div>`;
    els.overlay.hidden = false;
    els.cue.hidden = true;
    dropStick();
}

function resume() {
    if (!run || !paused) return;
    paused = false;
    els.overlay.hidden = true;
    els.cue.hidden = moved;
    last = performance.now();
    loop();
}

function quit() {
    if (!run) return;
    paused = false;
    run.over = true;
    run.won = false;
    run.quit = true;
    els.overlay.hidden = true;
    finish();
}

function leaveRun(to) {
    els.overlay.hidden = true;
    run = null;
    paused = false;
    show(to);
}

// --- input: a floating stick wherever the thumb lands, and the keys -----------------------------

const STICK_R = 54, DEAD = 0.1, FULL = 0.75;
const stick = {id: null, ox: 0, oy: 0, x: 0, z: 0};
const keys = new Set();

els.run.addEventListener('pointerdown', (e) => {
    if (!run || paused || run.over || stick.id !== null) return;
    if (e.target.closest('button, .overlay')) return;
    stick.id = e.pointerId;
    stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.z = 0;
    els.stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    els.knob.style.transform = 'translate(0px, 0px)';
    els.stick.hidden = false;
    try { els.run.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
    e.preventDefault();
});
els.run.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stick.id) return;
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const d = Math.hypot(dx, dy);
    if (d > STICK_R) {
        // The base follows a thumb that runs past the rim, so turning back is instant.
        const k = (d - STICK_R) / d;
        stick.ox += dx * k; stick.oy += dy * k;
        dx = e.clientX - stick.ox; dy = e.clientY - stick.oy;
        els.stick.style.transform = `translate(${stick.ox}px, ${stick.oy}px)`;
    }
    // A small dead zone, then speed rising smoothly to full at three quarters of the
    // rim: a thumb never has to stretch, and a nudge is a slow step, not a jump.
    const d2 = Math.hypot(dx, dy), m = Math.min(1, d2 / STICK_R);
    const dead = m < DEAD;
    const speed = dead ? 0 : Math.min(1, (m - DEAD) / (FULL - DEAD));
    stick.x = dead ? 0 : (dx / d2) * speed;
    stick.z = dead ? 0 : (dy / d2) * speed;
    els.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    if (!dead && !moved) movedOnce();
});
/** Lets go of the stick: Maw stops, and a thumb still down is ignored until it lands again. */
function dropStick() {
    stick.id = null; stick.x = stick.z = 0;
    input.x = input.z = 0;
    els.stick.hidden = true;
}
const release = (e) => { if (e.pointerId === stick.id) dropStick(); };
els.run.addEventListener('pointerup', release);
els.run.addEventListener('pointercancel', release);
// Older iOS scrolls or bounces the page on a drag despite touch-action.
els.run.addEventListener('touchmove', (e) => { if (e.cancelable && !e.target.closest('.overlay')) e.preventDefault(); }, {passive: false});

const KEYMAP = {KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r'};
addEventListener('keydown', (e) => {
    // A held key repeats: it may keep moving Maw, but never flips pause again.
    if (e.repeat && !KEYMAP[e.code]) return;
    if (e.key === 'Escape') {
        if (!els.sheet.hidden) closeSheet();
        else if (screen === 'run' && run && !run.over) (paused ? resume() : pause());
        return;
    }
    if (screen === 'run' && KEYMAP[e.code] && run && !paused && !run.over) {
        keys.add(KEYMAP[e.code]);
        if (!moved) movedOnce();
        e.preventDefault();
    }
    if (screen === 'run' && e.code === 'KeyP' && els.sheet.hidden) (paused ? resume() : pause());
    // Enter takes an overlay's big button, unless a button has the focus.
    if (e.key === 'Enter' && screen === 'run' && !els.overlay.hidden && els.sheet.hidden && !e.target.closest?.('button, a')) {
        els.overlay.querySelector('[data-primary]')?.click();
    }
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]); });
addEventListener('blur', () => keys.clear());

function readKeys() {
    let x = stick.x, z = stick.z;
    if (keys.size) {
        x = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0);
        z = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
        if (x && z) { x *= Math.SQRT1_2; z *= Math.SQRT1_2; }
    }
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    input.x = x; input.z = z;
}

// --- help, toasts, buttons ---------------------------------------------------------------------

function helpHtml() {
    const kinds = Object.keys(E.MONSTERS).filter((k) => !E.MONSTERS[k].boss);
    const row = (pic, text) => `<div class="how">${pic}<p>${text}</p></div>`;
    return `<h2>How to play</h2>
${row('<span class="how-pad"><i></i></span>', '<b>Drag to move.</b> Maw fights on its own.')}
${row(icon('gear', 'hook'), '<b>The hook reels monsters in.</b> Maw eats them.')}
${row(icon('monster', 'crabking'), `<b>Beat the clock,</b> then the boss.`)}
${row(`<span class="how-coin"><span class="coin"></span></span>`, '<b>Coins</b> buy and level gear.')}
<h3>Each bite makes Maw stronger</h3>
<div class="feeds">${kinds.map((k) => `<div style="--c:${statColor(E.MONSTERS[k].feeds)}">${icon('monster', k)}<small>${esc(statName(E.MONSTERS[k].feeds))}</small></div>`).join('')}</div>
<p class="fine">Lose and you keep all you ate and every coin. Keys: WASD or arrows, P pauses.</p>`;
}

function openSheet(html) {
    els.sheetBody.innerHTML = html;
    els.sheet.classList.remove('closing');
    els.sheet.hidden = false;
    els.sheet.querySelector('.sheet-close').focus({preventScroll: true});
}
function closeSheet() {
    if (els.sheet.hidden || els.sheet.classList.contains('closing')) return;
    els.sheet.classList.add('closing');
    setTimeout(() => { els.sheet.hidden = true; els.sheet.classList.remove('closing'); }, 240);
}
els.sheet.addEventListener('click', (e) => { if (e.target === els.sheet) closeSheet(); });

let toastTimer = 0;
function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
}

document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    switch (t.dataset.act) {
        case 'play': startRun(); break;
        case 'gear': show('gear'); break;
        case 'home': if (screen === 'run') leaveRun('home'); else show('home'); break;
        case 'help': openSheet(helpHtml()); break;
        case 'close-sheet': closeSheet(); break;
        case 'pause': pause(); break;
        case 'resume': resume(); break;
        case 'quit': quit(); break;
        case 'to-gear': leaveRun('gear'); break;
        default: break;
    }
});

// A hidden tab pauses the run and banks what it has so far, in case it is never opened again.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (screen === 'run' && run && !run.over) {
            pause();
            reload();
            settlePending(runId);
            store.pending = {id: runId, eaten: {...run.gained.eaten}, coins: run.gained.coins | 0};
            save();
        } else if (screen === 'run' && run && run.over) {
            // Ended but not banked yet (the closing beat): bank it now, the app may be killed.
            finish();
        }
    } else {
        reload();
        settlePending(run && !run.over ? runId : null);
        save();
        if (screen === 'home' || screen === 'gear') show(screen);
        loop();
    }
});

addEventListener('resize', () => {
    if (!renderer) return;
    renderer.resize();
    if (screen !== 'run' || !run) return;
    aimCoins();
    // A paused or finished run gets no frames: draw it once at the new size.
    if (paused || banked) renderer.frame(run, acc / E.TICK, 0);
});

// A first visit goes straight into island 1; the map comes after the first run.
if (store.runs) show('home');
else startRun();
