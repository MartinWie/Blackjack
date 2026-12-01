/**
 * Quillby page. Rules live in `quill-engine.js` (window.QuillEngine); the renderer draws a
 * run in 3D. This file builds the screens (garden map, gear, the run, level ups, the owl,
 * results, help), reads the thumb and the keys, keeps the save and runs the fixed-tick loop.
 */
import {createRenderer} from './quill-render.js';
import * as Models from './quill-models.js';

const E = window.QuillEngine;
const KEY = 'quill.v1';
const MAX_LEVEL = E.MAX_LEVEL || 10;
const ROOMS = E.ROOMS_PER_CHAPTER || 15;
const TICK = E.TICK || 1 / 30;
const MAX_STEPS = 6;                // ticks caught up per frame before the clock is let go
const CH = E.CHAPTERS;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const obj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {});
const css = (c, fb) => (typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : typeof c === 'string' ? c : fb);

const gearOf = (slot) => Object.keys(E.GEAR).filter((id) => E.GEAR[id].slot === slot);
const STARTER = {
    weapon: E.START_LOADOUT?.weapon?.id || gearOf('weapon')[0],
    armor: E.START_LOADOUT?.armor?.id || gearOf('armor')[0],
};
const SLOT_NAME = {weapon: 'Weapon', armor: 'Armour', ring: 'Ring', buddy: 'Buddy'};

// --- save ------------------------------------------------------------------------------------

function fresh() {
    return {v: 1, coins: 0, gear: {[STARTER.weapon]: 1, [STARTER.armor]: 1},
        worn: {weapon: STARTER.weapon, armor: STARTER.armor, rings: [null, null], buddy: null},
        best: {}, cleared: {}, reached: 0, chapter: 0, runs: 0, pending: null, settled: [], toured: false};
}

function load() {
    const base = fresh();
    try {
        const saved = JSON.parse(localStorage.getItem(KEY));
        if (saved && saved.v === 1) {
            const s = {...base, ...saved, gear: {...base.gear, ...obj(saved.gear)}};
            for (const id of Object.keys(s.gear)) {
                if (!E.GEAR[id]) delete s.gear[id];
                else s.gear[id] = clamp(s.gear[id] | 0, 1, MAX_LEVEL);
            }
            // Only owned gear of the right slot is worn, and a ring once.
            const w = obj(saved.worn), r = Array.isArray(w.rings) ? w.rings : [];
            const ok = (id, slot) => (id && s.gear[id] && E.GEAR[id].slot === slot ? id : null);
            const r0 = ok(r[0], 'ring'), r1 = ok(r[1], 'ring');
            s.worn = {weapon: ok(w.weapon, 'weapon') || STARTER.weapon, armor: ok(w.armor, 'armor') || STARTER.armor,
                rings: [r0, r1 !== r0 ? r1 : null], buddy: ok(w.buddy, 'buddy')};
            s.best = obj(s.best);
            s.cleared = obj(s.cleared);
            s.coins = Math.max(0, Math.floor(Number(s.coins) || 0));
            s.reached = clamp(s.reached | 0, 0, CH.length - 1);
            s.chapter = clamp(s.chapter | 0, 0, s.reached);
            s.runs = Math.max(0, s.runs | 0);
            s.toured = !!s.toured;
            s.pending = gainsOk(s.pending);
            s.settled = (Array.isArray(s.settled) ? s.settled : []).map(gainsOk).filter(Boolean).slice(-SETTLED);
            return s;
        }
    } catch (_) { /* private mode or junk */ }
    return base;
}

/** A run's gains as saved, or null if they are not that shape. */
function gainsOk(g) {
    if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !Array.isArray(g.drops)) return null;
    return {id: g.id, chapter: typeof g.chapter === 'string' ? g.chapter : '', coins: Math.max(0, g.coins | 0),
        drops: g.drops.filter((d) => typeof d === 'string'), room: g.room | 0};
}
const SETTLED = 4;   // runs remembered as banked from their pending entry

const store = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (_) { /* no storage */ } };
/** Another tab may have saved since: take the save as it is now before changing it. */
function reload() {
    const s = load();
    for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, s);
}

/** New gear goes on if its slot is free. */
function wearIfFree(id) {
    const slot = E.GEAR[id].slot, w = store.worn;
    if (slot === 'ring') { const i = w.rings.indexOf(null); if (i >= 0 && !w.rings.includes(id)) w.rings[i] = id; }
    else if (slot === 'buddy' && !w.buddy) w.buddy = id;
}

/**
 * What a run gained goes into the save, less the coins already banked of it (`minus`).
 * Gear and the best room are kept as sets and maxima, so banking them twice is harmless.
 * Returns the gear that is new.
 */
function bank(g, minus) {
    store.coins += Math.max(0, (g.coins | 0) - ((minus && minus.coins) | 0));
    const got = [];
    for (const id of g.drops || []) {
        if (!E.GEAR[id] || store.gear[id]) continue;
        store.gear[id] = 1;
        wearIfFree(id);
        got.push(id);
    }
    if (g.chapter && g.room) store.best[g.chapter] = Math.max(store.best[g.chapter] | 0, g.room | 0);
    return got;
}
/**
 * A run in progress keeps its gains so far in `pending` (written each room and when the tab
 * hides). Any other tab or visit banks a pending entry that is not its own and remembers it
 * in `settled`, so the run, if it comes back, banks only the rest. `mine` keeps our own entry.
 */
const settledOf = (id) => store.settled.find((x) => x.id === id) || null;
function settlePending(mine) {
    const p = store.pending;
    if (!p || (mine && p.id === mine)) return;
    store.pending = null;
    const prev = settledOf(p.id);
    bank(p, prev);
    const entry = {id: p.id, chapter: p.chapter, coins: Math.max(p.coins, prev ? prev.coins : 0),
        drops: [...new Set([...(prev ? prev.drops : []), ...p.drops])], room: Math.max(p.room, prev ? prev.room : 0)};
    store.settled = [...store.settled.filter((x) => x.id !== p.id), entry].slice(-SETTLED);
}
settlePending(null);
save();

/** Our run's gains so far into `pending`, banking another run's entry first. */
function savePending() {
    reload();
    settlePending(runId);
    store.pending = {id: runId, ...gains()};
    save();
}

const piece = (id) => (id && store.gear[id] ? {id, lvl: store.gear[id]} : null);
const loadout = () => {
    const w = store.worn;
    return {weapon: piece(w.weapon), armor: piece(w.armor), rings: w.rings.map(piece).filter(Boolean), buddy: piece(w.buddy)};
};
const clearedCount = () => CH.filter((c) => store.cleared[c.id]).length;
/** Where a piece not owned yet comes from: the shop once `shop` chapters are cleared (-1: never) or a boss. */
function source(id) {
    const g = E.GEAR[id];
    const shopAt = typeof g.shop === 'number' ? g.shop : -1;
    const open = shopAt >= 0 && clearedCount() >= shopAt;
    let boss = null, bossId = null, chapterNo = 0;
    if (g.drop) {
        const i = CH.findIndex((c) => c.boss === g.drop || c.id === g.drop);
        bossId = i >= 0 ? CH[i].boss : g.drop;
        boss = E.ENEMIES[bossId] || null;
        if (i >= 0) chapterNo = i + 1;
    }
    return {open, shopAt, boss, bossId, chapterNo};
}

// --- pictures -------------------------------------------------------------------------------

/** A thumbnail from the models (they cache it), or '' to draw a letter instead. */
function iconUrl(kind, id) {
    try { return (Models.renderIcon && Models.renderIcon(kind, id, 128)) || ''; } catch (_) { return ''; }
}
const nameOf = (kind, id) => ((kind === 'gear' ? E.GEAR : kind === 'skill' ? E.SKILLS : E.ENEMIES)[id]?.name || id);
function icon(kind, id, cls = 'ic') {
    const url = iconUrl(kind, id);
    return url ? `<img class="${cls}" src="${url}" alt="" draggable="false">` : `<span class="${cls} letter">${esc(nameOf(kind, id)[0])}</span>`;
}

/** Draws the skill cards' pictures in idle moments on the menus, so a level up never waits on them. */
function warmIcons() {
    const todo = Object.keys(E.SKILLS);
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
    const next = () => {
        if (screen === 'run' || !todo.length) { if (todo.length) setTimeout(() => idle(next), 2000); return; }
        iconUrl('skill', todo.pop());
        idle(next);
    };
    idle(next);
}

const svg = (body, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const SVG = {
    help: svg('<path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><circle cx="12" cy="18.5" r=".6"/>'),
    pause: svg('<path d="M9 6v12M15 6v12"/>'),
    back: svg('<path d="M15 5l-7 7 7 7"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    bag: svg('<path d="M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8"/><path d="M5 10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z"/><path d="M9 13.5h6"/>'),
    map: svg('<path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z"/><path d="M9 4.5v13M15 6.5v13"/>'),
    replay: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4.5 4.5v4h4"/>'),
    flag: svg('<path d="M6 21V4"/><path d="M6 4.5h11l-2.5 4 2.5 4H6"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7"/>'),
    up: svg('<path d="M12 19V6M6 11.5 12 5.5l6 6"/>'),
    swap: svg('<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>'),
    bug: svg('<ellipse cx="12" cy="14.5" rx="5" ry="6"/><path d="M12 8.5v12M9.5 6.5 8 4.5M14.5 6.5 16 4.5M7 12H3.5M20.5 12H17M7 17.5l-3 1.5M17 17.5l3 1.5"/>'),
    clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
    star: svg('<path d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.5l-5.1 2.8 1.1-5.8-4.3-4 5.8-.7z"/>'),
};
const PLAY = '<svg class="play-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 0 0 1.5.9l10.6-6.8a1 1 0 0 0 0-1.7L9.5 4.3A1 1 0 0 0 8 5.2z"/></svg>';
// Stat chips: one picture per number.
const STAT = {
    hp: svg('<path d="M12 20C6 15.5 3 12.4 3 8.6A4.6 4.6 0 0 1 12 6.4a4.6 4.6 0 0 1 9 2.2C21 12.4 18 15.5 12 20z"/>', 'st-hp'),
    dmg: svg('<path d="M4.5 19.5 17 7"/><path d="M13 5.5l6.5-1.5L18 10.5z"/><path d="M4.5 16v3.5H8"/>', 'st-dmg'),
    rate: svg('<path d="M13.5 3 6 13.5h5.5L10.5 21 18 10.5h-5.5z"/>', 'st-rate'),
    crit: svg('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>', 'st-crit'),
    guard: svg('<path d="M12 3.5l7 2.8v5.5c0 4.4-2.9 7.4-7 8.9-4.1-1.5-7-4.5-7-8.9V6.3z"/>', 'st-guard'),
    dodge: svg('<path d="M20 4C11 5 6.5 9.5 5.5 18.5L4 20.5"/><path d="M20 4c-1 8-6 12.5-14 14.5"/><path d="M9.5 13.5 14 9"/>', 'st-dodge'),
};
const HEART = '<svg class="heart" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 21C5 15.6 1.5 12 1.5 7.4A5.4 5.4 0 0 1 12 4.6a5.4 5.4 0 0 1 10.5 2.8C22.5 12 19 15.6 12 21z"/><path class="shine" d="M5.2 6.6a2.4 2.4 0 0 1 2.6-2"/></svg>';
const FEATHER = '<svg class="feather" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 3C11 4 6 9 5 18l-2 3"/><path d="M20 3c-1 8-6 13-14 15"/><path d="M9 13l5-5M8 16l3-1"/></svg>';
const GATE = '<svg class="gate-ic" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 18V8a7 7 0 0 1 14 0v10"/><path d="M7 18v-8M10 18V6.5M13 18v-8"/></svg>';
const OWL_FACE = `<svg class="owl-face" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 9 4.5 3.5l3.8 2.7h7.4l3.8-2.7-1 5.5v5.5a7 7 0 0 1-13 0z" fill="#9C8466" stroke="#3B2718" stroke-width="1.5" stroke-linejoin="round"/>
<circle cx="9" cy="11" r="3.1" fill="#FFF5DC"/><circle cx="15" cy="11" r="3.1" fill="#FFF5DC"/><circle cx="9.2" cy="11.2" r="1.5" fill="#2A1C12"/><circle cx="14.8" cy="11.2" r="1.5" fill="#2A1C12"/><path d="M11 14.2l1 2 1-2z" fill="#F2B544"/></svg>`;
const LOGO = `<svg viewBox="0 0 48 48" aria-hidden="true">
<path d="M5 31 2 24l6-2.5L5.5 15l7 .5L12 8l6.5 3.5L21 4l4.5 6L31 5l1.5 7.5 7-1-1 7.5 6.5 2.5-4 6.5z" fill="#8A5A36" stroke="#3B2718" stroke-width="2" stroke-linejoin="round"/>
<path d="M12 15l3 4M21 10l1 5M31 11l-2 5M39 18l-4 3" stroke="#5E3B22" stroke-width="1.6" stroke-linecap="round"/>
<ellipse cx="24" cy="31" rx="15" ry="12.5" fill="#F7DFB4" stroke="#3B2718" stroke-width="2"/>
<path d="M13.5 24.5l6.5 1.6M34.5 24.5 28 26.1" stroke="#3B2718" stroke-width="2.2" stroke-linecap="round"/>
<ellipse cx="18.5" cy="29.5" rx="3" ry="3.6" fill="#24170D"/><ellipse cx="29.5" cy="29.5" rx="3" ry="3.6" fill="#24170D"/>
<circle cx="19.6" cy="28" r="1.2" fill="#fff"/><circle cx="30.6" cy="28" r="1.2" fill="#fff"/>
<ellipse cx="13.5" cy="35" rx="2.8" ry="1.7" fill="#F09AB0" opacity=".85"/><ellipse cx="34.5" cy="35" rx="2.8" ry="1.7" fill="#F09AB0" opacity=".85"/>
<ellipse cx="24" cy="34.3" rx="2.6" ry="2" fill="#3B2718"/><path d="M21 38.2q3 2.2 6 0" fill="none" stroke="#3B2718" stroke-width="1.7" stroke-linecap="round"/></svg>`;
const OWL = `<svg class="owl" viewBox="0 0 120 120" aria-hidden="true">
<path d="M8 104q52-10 104 0" stroke="#6B4A2E" stroke-width="7" stroke-linecap="round" fill="none"/>
<path d="M84 100q10 3 18-4" stroke="#6B4A2E" stroke-width="4" stroke-linecap="round" fill="none"/><ellipse cx="100" cy="94" rx="6" ry="3.4" fill="#7FB04A" transform="rotate(-30 100 94)"/>
<path d="M30 52q0-30 30-30t30 30v28q0 22-30 22T30 80z" fill="#9C8466" stroke="#3B2718" stroke-width="3"/>
<path d="M30 40 26 18l16 12M90 40l4-22-16 12" fill="#9C8466" stroke="#3B2718" stroke-width="3" stroke-linejoin="round"/>
<path d="M42 70q18 10 36 0v12q-18 12-36 0z" fill="#E9D9B8"/>
<path d="M46 76l4 3 4-3 4 3 4-3 4 3 4-3 4 3" stroke="#B59C78" stroke-width="2" fill="none" stroke-linecap="round"/>
<path d="M30 60q-8 14 2 32M90 60q8 14-2 32" stroke="#7D6649" stroke-width="5" fill="none" stroke-linecap="round"/>
<circle cx="46" cy="50" r="13" fill="#FFF5DC" stroke="#3B2718" stroke-width="3"/><circle cx="74" cy="50" r="13" fill="#FFF5DC" stroke="#3B2718" stroke-width="3"/>
<path d="M59 50h2" stroke="#3B2718" stroke-width="3"/>
<g class="owl-eyes"><circle cx="47" cy="51" r="6" fill="#2A1C12"/><circle cx="73" cy="51" r="6" fill="#2A1C12"/><circle cx="49" cy="49" r="2" fill="#fff"/><circle cx="75" cy="49" r="2" fill="#fff"/></g>
<path class="owl-lids" d="M33 50a13 13 0 0 1 26 0zM61 50a13 13 0 0 1 26 0z" fill="#9C8466"/>
<path d="M56 60l4 8 4-8z" fill="#F2B544" stroke="#3B2718" stroke-width="2" stroke-linejoin="round"/>
<path d="M48 101l-3 6M54 102v6M66 102v6M72 101l3 6" stroke="#E09A3A" stroke-width="3" stroke-linecap="round"/></svg>`;

const coinTag = (n) => `<span class="coin"></span>${n}`;
/** The big button of a screen: a play triangle, a word and what it plays. */
const bigBtn = (act, word, sub, extra = '') => `<button class="big-btn" ${act}>${PLAY}<span class="bb-txt"><b>${word}</b>${sub === null ? '<small data-play-sub></small>' : sub ? `<small>${esc(sub)}</small>` : ''}</span>${extra}</button>`;
const chapLine = (i) => `Chapter ${i + 1} · ${CH[i].name}`;

// --- the page ---------------------------------------------------------------------------------

const app = $('app');
app.innerHTML = `
<div class="wrap" id="wrap">
  <section class="screen" id="home">
    <header class="bar">
      <a href="/games" class="tool" aria-label="All games">${SVG.back}</a>
      <div class="logo">${LOGO}<h1>Quill<span>by</span></h1></div>
      <div class="wallet" aria-label="Coins"><span class="coin"></span><strong data-coins>0</strong></div>
      <button class="tool" data-act="rules" aria-label="How to play">${SVG.help}</button>
    </header>
    <div class="map-card"><svg class="map" id="map" viewBox="0 0 360 440" role="group" aria-label="Chapters"></svg></div>
    <div class="card chap" id="chap" aria-live="polite"></div>
    <div class="dock">
      <button class="side-btn" data-act="gear" aria-label="Gear">${SVG.bag}<small>Gear</small><i class="badge" data-gear-dot hidden></i></button>
      ${bigBtn('data-act="play"', 'Play', null)}
    </div>
  </section>
  <section class="screen" id="gear" hidden>
    <header class="bar">
      <button class="tool" data-act="home" aria-label="Back to the map">${SVG.back}</button>
      <h1 class="bar-title">Gear</h1>
      <div class="wallet" aria-label="Coins"><span class="coin"></span><strong data-coins>0</strong></div>
    </header>
    <div class="card preview" id="preview-box">
      <div class="preview-host" id="preview-host"></div>
      <div class="statline" id="statline"></div>
    </div>
    <div class="slots" id="slots"></div>
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="bag">${SVG.bag}<span>Bag</span></button>
      <button role="tab" data-tab="shop"><span class="coin"></span><span>Shop</span><i class="badge" data-shop-dot hidden></i></button>
    </div>
    <div class="panel" id="panel"></div>
    <div class="dock">${bigBtn('data-act="play"', 'Play', null)}</div>
  </section>
</div>
<section class="run" id="run" hidden>
  <div class="view-host" id="run-host"></div>
  <div class="hurt" id="hurt"></div>
  <div class="hud" id="hud">
    <div class="hud-row">
      <div class="hp" id="hp" role="progressbar" aria-label="Health">${HEART}<div class="hp-bar" id="hp-bar"><i class="hp-fill" id="hp-fill"></i><b id="hp-text"></b></div></div>
      <span class="chip" id="coin-chip" aria-label="Coins"><span class="coin"></span><b id="run-coins">0</b></span>
      <button class="tool small" id="pause-btn" data-act="pause" aria-label="Pause">${SVG.pause}</button>
    </div>
    <div class="hud-row">
      <div class="lv" id="lv" aria-label="Level"><b id="lv-n">1</b></div>
      <div class="xp" role="progressbar" aria-label="Experience"><i id="xp-fill"></i></div>
      <span class="chip room" id="room-chip" aria-label="Room">${GATE}<b id="room">1</b><small>/${ROOMS}</small></span>
    </div>
    <div class="boss" id="boss" hidden><span id="boss-name"></span><div class="boss-bar"><i id="boss-fill"></i></div></div>
  </div>
  <div class="way" id="way" hidden><span id="way-ic"></span><b id="way-text"></b></div>
  <div class="banner" id="banner" aria-live="polite"></div>
  <div class="coach" id="coach" hidden>
    <span class="ghost" aria-hidden="true"><i class="g-ring"></i><i class="g-thumb"></i>
      <span class="g-keys"><i>W</i><i>A</i><i>S</i><i>D</i></span><span class="g-quills"><i></i><i></i><i></i></span></span>
    <b id="coach-text"></b>
  </div>
  <div class="stick" id="stick" hidden><i class="knob" id="knob"></i></div>
  <div class="overlay" id="overlay" hidden></div>
</section>
<div class="sheet" id="sheet" hidden>
  <div class="sheet-card" role="dialog" aria-modal="true">
    <button class="sheet-close" data-act="close-sheet" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <div id="sheet-body"></div>
  </div>
</div>
<div class="toast" id="toast" role="status"></div>`;

const els = {
    wrap: $('wrap'), home: $('home'), gear: $('gear'), map: $('map'), chap: $('chap'),
    previewHost: $('preview-host'), statline: $('statline'), slots: $('slots'), panel: $('panel'),
    run: $('run'), runHost: $('run-host'), hurt: $('hurt'), lvN: $('lv-n'), lv: $('lv'), xpFill: $('xp-fill'), coinChip: $('coin-chip'), runCoins: $('run-coins'),
    hp: $('hp'), hpBar: $('hp-bar'), hpFill: $('hp-fill'), hpText: $('hp-text'), room: $('room'), roomChip: $('room-chip'),
    boss: $('boss'), bossName: $('boss-name'), bossFill: $('boss-fill'), way: $('way'), wayIc: $('way-ic'), wayText: $('way-text'),
    banner: $('banner'), coach: $('coach'), coachText: $('coach-text'), stick: $('stick'), knob: $('knob'), overlay: $('overlay'),
    sheet: $('sheet'), sheetBody: $('sheet-body'), toast: $('toast'),
};
const all = (sel) => document.querySelectorAll(sel);

// --- renderer: one WebGL canvas, moved between the gear preview and the run -----------------------

const canvas = document.createElement('canvas');
canvas.className = 'view';
canvas.setAttribute('aria-hidden', 'true');
let renderer = null;
let coinsLanded = 0, coinT = 0, coinBumps = 0;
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
/** A drawing error is reported once and never stops the run: the rules go on ticking. */
let faulted = false;
function fault(e) { if (!faulted) { faulted = true; console.error(e); } }

function aimCoins() {
    if (!renderer || !renderer.setCoinTarget) return;
    const r = els.coinChip.getBoundingClientRect(), v = canvas.getBoundingClientRect();
    if (r.width && v.width) renderer.setCoinTarget((r.left + r.width / 2 - v.left) / v.width, (r.top + r.height / 2 - v.top) / v.height);
}

let screen = 'home';
function show(name) {
    if (screen !== name && !els.sheet.hidden) closeSheet(true);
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

/** Something in the shop or a level up of worn gear the coins pay for. */
function shopAffords() {
    return Object.keys(E.GEAR).some((id) => !store.gear[id] && source(id).open && E.levelCost(id, 0) <= store.coins);
}
function gearAffords() {
    const w = store.worn;
    const up = [w.weapon, w.armor, ...w.rings, w.buddy].some((id) => id && store.gear[id] < MAX_LEVEL && E.levelCost(id, store.gear[id]) <= store.coins);
    return up || shopAffords();
}

/** Coins, the play buttons' chapter and the gear dots, wherever they show. */
function renderChrome() {
    for (const el of all('[data-coins]')) el.textContent = store.coins;
    for (const el of all('[data-play-sub]')) el.textContent = chapLine(store.chapter);
    const dot = gearAffords();
    for (const el of all('[data-gear-dot]')) el.hidden = !dot;
    for (const el of all('[data-shop-dot]')) el.hidden = !shopAffords();
}

// --- home: the garden map ------------------------------------------------------------------------

// Plot centres and sizes on the 360 x 440 map, chapter 1 at the bottom.
const SPOTS = [[96, 372, 50], [256, 318, 46], [110, 222, 46], [254, 138, 46], [130, 62, 48]];
const BURROW = [252, 414];

/** A lumpy round outline, the same every time for a seed. */
function blob(cx, cy, r, seed, sx = 1.15, sy = 0.78) {
    const pts = [];
    const n = 12;
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = 0.86 + 0.14 * Math.sin(seed * 7.1 + i * 2.3) * Math.cos(seed * 3.7 + i * 1.3);
        pts.push([cx + Math.cos(a) * r * k * sx, cy + Math.sin(a) * r * k * sy]);
    }
    const mid = (a, b) => `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
    let d = `M${mid(pts[0], pts[1])}`;
    for (let i = 1; i <= n; i++) {
        const q = pts[i % n];
        d += ` Q${q[0].toFixed(1)} ${q[1].toFixed(1)} ${mid(q, pts[(i + 1) % n])}`;
    }
    return `${d}Z`;
}

/** A little picture of what grows in each chapter, drawn on its plot. */
function plotArt(i, x, y, r, pal) {
    const a = css(pal.accent, '#F2B544');
    switch (i) {
        case 0: return [[-22, -6], [18, -10], [-4, 8], [26, 6]].map(([dx, dy], k) => `<g transform="translate(${x + dx} ${y + dy})"><path d="M0 0v8" stroke="#3E6B26" stroke-width="2"/>${[0, 72, 144, 216, 288].map((d) => `<ellipse rx="3" ry="4.6" cy="-4" fill="${k % 2 ? '#FFF6E0' : a}" transform="rotate(${d})"/>`).join('')}<circle r="2.6" fill="#F2B544"/></g>`).join('')
            + `<path d="M${x - 34} ${y + 14}q10-16 22-4q8-12 18 2" fill="none" stroke="#6B3E2A" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="1 5"/>`;
        case 1: return [[-20, 4, 1], [10, -6, 1.3], [26, 10, 0.9]].map(([dx, dy, s]) => `<g transform="translate(${x + dx} ${y + dy}) scale(${s})"><rect x="-3" y="-2" width="6" height="11" rx="3" fill="#F3E7CC"/><path d="M-11 0a11 9 0 0 1 22 0z" fill="${a}" stroke="#2B2234" stroke-width="1.6"/><circle cx="-4" cy="-4" r="1.6" fill="#FFF8E6"/><circle cx="4" cy="-2.6" r="1.2" fill="#FFF8E6"/></g>`).join('');
        case 2: return `<ellipse cx="${x + 2}" cy="${y + 2}" rx="${r * 0.62}" ry="${r * 0.32}" fill="${css(pal.water, '#4F9FB8')}" stroke="rgba(30,40,30,.35)" stroke-width="1.5"/>
<ellipse cx="${x - 8}" cy="${y}" rx="7" ry="4" fill="#7FB04A"/><circle cx="${x + 12}" cy="${y + 4}" r="3" fill="#F29AB5"/>
${[-34, -28, 30, 36].map((dx, k) => `<path d="M${x + dx} ${y + 12}v-${14 + k * 3}" stroke="#5E7F33" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="${x + dx}" cy="${y - 4 - k * 3}" rx="2" ry="4" fill="#7A4E2D"/>`).join('')}`;
        case 3: return `<path d="M${x - 26} ${y + 10}v-18l26-14 26 14v18z" fill="rgba(220,240,240,.45)" stroke="#E8F4F2" stroke-width="2"/><path d="M${x} ${y - 22}v32M${x - 26} ${y - 2}h52" stroke="#E8F4F2" stroke-width="1.6"/>
${[-14, 14].map((dx) => `<path d="M${x + dx - 6} ${y + 4}h12l-2 9h-8z" fill="${a}" stroke="#5A3220" stroke-width="1.4"/><path d="M${x + dx} ${y + 4}q-5-8 0-12q5 4 0 12" fill="#6FA840"/>`).join('')}`;
        default: return `<circle cx="${x + 20}" cy="${y - 14}" r="9" fill="#FFF4C8"/><circle cx="${x + 24}" cy="${y - 17}" r="8" fill="${css(pal.floor, '#4A3B5C')}"/>
${[-22, -8].map((dx, k) => `<rect x="${x + dx}" y="${y - 4 + k * 6}" width="14" height="12" rx="1.5" fill="${a}" stroke="#3B2718" stroke-width="1.5"/><path d="M${x + dx} ${y + 2 + k * 6}h14" stroke="#3B2718" stroke-width="1"/>`).join('')}
<path d="M${x + 6} ${y + 14}l14-12M${x + 10} ${y + 14}l10-8M${x + 6} ${y + 10}l12 4" stroke="rgba(255,255,255,.6)" stroke-width="1"/>`;
    }
}

function renderMap() {
    const pts = [BURROW, ...SPOTS];
    let path = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        path += ` C${x0} ${(y0 + y1) / 2} ${x1} ${(y0 + y1) / 2} ${x1} ${y1}`;
    }
    let out = `<g class="tufts">${[[30, 140], [320, 40], [24, 300], [330, 236], [190, 420], [36, 430], [196, 180], [210, 70], [320, 400], [40, 40], [180, 300]].map(([x, y]) => `<path d="M${x} ${y}l-3-7M${x + 3} ${y}v-9M${x + 6} ${y}l3-7"/>`).join('')}</g>
<g class="blooms">${[[60, 120], [300, 210], [28, 220], [340, 120], [200, 250], [306, 380], [160, 410]].map(([x, y], k) => `<circle cx="${x}" cy="${y}" r="3" fill="${['#FFF6E0', '#F29AB5', '#F2B544'][k % 3]}"/>`).join('')}</g>
<path class="route-edge" d="${path}"/><path class="route" d="${path}"/>
<g class="burrow" transform="translate(${BURROW[0]} ${BURROW[1]})"><path d="M-22 4a22 18 0 0 1 44 0z" fill="#6B4A2E"/><path d="M-13 4a13 11 0 0 1 26 0z" fill="#2E1E12"/></g>`;
    CH.forEach((ch, i) => {
        const [x, y, r] = SPOTS[i] || [180, 150, 40];
        const pal = ch.palette || {};
        const locked = i > store.reached, cleared = !!store.cleared[ch.id], picked = i === store.chapter;
        const best = cleared ? ROOMS : store.best[ch.id] | 0;
        const arc = 2 * Math.PI * 13;
        out += `<g class="spot${locked ? ' locked' : ''}${picked ? ' picked' : ''}${cleared ? ' cleared' : ''}" data-chap="${i}" role="button" tabindex="${locked ? -1 : 0}" aria-label="${esc(ch.name)}${locked ? ', locked' : cleared ? ', cleared' : best ? `, best room ${best}` : ''}">
<path class="hedge" d="${blob(x, y + 2, r + 7, i + 1)}" fill="${css(pal.wall, '#3E6B26')}"/>
<path class="bed" d="${blob(x, y, r, i + 1)}" fill="${css(pal.floor, '#9DB86A')}"/>
<g class="art">${plotArt(i, x, y, r, pal)}</g>
${locked ? `<path class="fog" d="${blob(x, y + 2, r + 7, i + 1)}"/>` : ''}
${picked ? `<path class="ring" d="${blob(x, y + 2, r + 15, i + 1)}"/>` : ''}
<g transform="translate(${x} ${y + r * 0.78})"><circle class="num-bg" r="13"/>${best && !locked ? `<circle class="best-arc" r="13" stroke-dasharray="${(arc * best / ROOMS).toFixed(1)} ${arc.toFixed(1)}" transform="rotate(-90)"/>` : ''}<text class="num" y="5">${i + 1}</text></g>
${locked ? `<g class="lock" transform="translate(${x - 11} ${y - 14}) scale(.92)">${SVG.lock.replace(/<\/?svg[^>]*>/g, '')}</g>` : ''}
${cleared ? `<g class="flag" transform="translate(${x + r * 0.62} ${y - r * 0.82})"><path d="M0 0v22"/><path class="cloth" d="M1 1h13l-4 5 4 5H1z"/></g>` : ''}
</g>`;
    });
    const [mx, my] = SPOTS[store.chapter];
    out += `<g class="me" transform="translate(${mx - 17} ${my - 52})"><g class="bob">${LOGO.replace('<svg', '<svg width="34" height="34"')}</g></g>`;
    els.map.innerHTML = out;
}

/** Fifteen steps from the gate to the boss, the rooms reached lit; `at` rings one of them. */
function trail(best, cleared, at = cleared ? 0 : best) {
    let out = '<div class="trail" aria-hidden="true">';
    for (let n = 1; n <= ROOMS; n++) {
        const kind = n === ROOMS ? 'boss' : n % 5 === 0 ? 'mini' : '';
        out += `<i class="${kind}${n <= best || cleared ? ' on' : ''}${n === at ? ' at' : ''}"></i>`;
    }
    return `${out}</div>`;
}

function renderHome() {
    renderChrome();
    renderMap();
    const i = store.chapter, ch = CH[i];
    const times = store.cleared[ch.id] | 0, best = store.best[ch.id] | 0;
    els.chap.innerHTML = `<div class="chap-main">
  <div class="chap-head"><span class="chap-no${times ? ' done' : ''}">${times ? SVG.check : i + 1}</span><h2>${esc(ch.name)}</h2></div>
  ${trail(best, times > 0)}
  <div class="foes">${(ch.enemies || []).map((k) => `<span class="foe" title="${esc(nameOf('enemy', k))}">${icon('enemy', k)}</span>`).join('')}</div>
</div>
<div class="chap-boss" title="${esc(nameOf('enemy', ch.boss))}">${icon('enemy', ch.boss)}<small>Boss</small></div>`;
}

els.map.addEventListener('click', (e) => {
    const spot = e.target.closest('[data-chap]');
    if (!spot) return;
    const i = Number(spot.dataset.chap);
    if (i > store.reached) { toast(`Clear chapter ${store.reached + 1} first`); return; }
    reload();
    store.chapter = i;
    save();
    renderHome();
});
els.map.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.chap) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', {bubbles: true})); }
});

// --- gear ---------------------------------------------------------------------------------------

let tab = 'bag', dressed = '', picked = null;

/** The engine's base stats for what Quillby wears: a picture and a number each. */
function statChips() {
    let st = null;
    try { st = E.heroStats(loadout()); } catch (_) { st = null; }
    if (!st) return '';
    const pct = (v) => `${Math.round(v * 100)}%`;
    const chips = [[STAT.hp, Math.round(st.maxHp), 'Health'], [STAT.dmg, Math.round(st.dmg), 'Damage'], [STAT.rate, `${(Math.round(10 / st.interval) / 10).toFixed(1)}/s`, 'Shots a second'],
        st.armor > 0 ? [STAT.guard, pct(st.armor), 'Guard'] : st.dodge > 0 ? [STAT.dodge, pct(st.dodge), 'Dodge'] : [STAT.crit, pct(st.crit), 'Crit chance']];
    return chips.map(([pic, v, label]) => `<span aria-label="${label} ${v}" title="${label}">${pic}<b>${v}</b></span>`).join('');
}

function pips(lvl) {
    let out = '<span class="pips" aria-hidden="true">';
    for (let i = 1; i <= MAX_LEVEL; i++) out += `<i class="${i <= lvl ? 'on' : ''}"></i>`;
    return `${out}</span>`;
}

/** What the next level of a piece adds, in the engine's words. */
function nextGain(id, lvl) {
    try { return (E.gains && E.gains(id, lvl + 1)) || ''; } catch (_) { return ''; }
}
/** What a piece does at a level, in numbers, or its description. */
function gearNow(id, lvl) {
    try { return (E.gearText && E.gearText(id, lvl)) || E.GEAR[id].desc || ''; } catch (_) { return E.GEAR[id].desc || ''; }
}

const isWorn = (id) => {
    const w = store.worn;
    return w.weapon === id || w.armor === id || w.buddy === id || w.rings.includes(id);
};

function renderSlots() {
    const w = store.worn;
    const tile = (slot, id) => {
        const label = SLOT_NAME[slot];
        if (!id) return `<button class="slot empty s-${slot}" data-slot="${slot}" aria-label="${label}: empty"><span>+</span><small>${label}</small></button>`;
        return `<button class="slot s-${slot}" data-slot="${slot}" data-item="${id}" aria-label="${label}: ${esc(E.GEAR[id].name)}, level ${store.gear[id]}">${icon('gear', id)}<b>${store.gear[id]}</b></button>`;
    };
    els.slots.innerHTML = tile('weapon', w.weapon) + tile('armor', w.armor) + tile('ring', w.rings[0]) + tile('ring', w.rings[1]) + tile('buddy', w.buddy);
}

/** One piece in the bag or the shop: its picture, its name and the one thing to do with it. */
function itemTile(id) {
    const g = E.GEAR[id], lvl = store.gear[id] | 0;
    let foot = '', badge = '', cls = '';
    if (lvl) {
        if (isWorn(id)) { cls = ' worn'; badge = `<i class="worn-ic">${SVG.check}</i>`; }
        if (lvl >= MAX_LEVEL) foot = '<span class="foot max">Max</span>';
        else { const c = E.levelCost(id, lvl); foot = `<span class="foot up${store.coins < c ? ' poor' : ''}">${SVG.up}${coinTag(c)}</span>`; }
        badge += `<i class="lvl">${lvl}</i>`;
    } else {
        const src = source(id);
        if (src.open) { const c = E.levelCost(id, 0); foot = `<span class="foot buy${store.coins < c ? ' poor' : ''}">${coinTag(c)}</span>`; }
        else {
            cls = ' locked';
            foot = src.boss ? `<span class="foot where">${icon('enemy', src.bossId, 'mini-ic')}${src.chapterNo ? `Ch ${src.chapterNo}` : ''}</span>`
                : `<span class="foot where">${SVG.lock}${src.shopAt > 0 ? `Ch ${src.shopAt}` : ''}</span>`;
        }
    }
    return `<button class="item s-${g.slot}${cls}" data-item="${id}" aria-label="${esc(g.name)}${lvl ? `, level ${lvl}` : ''}">${badge}${icon('gear', id)}<span class="nm">${esc(g.name)}</span>${foot}</button>`;
}

const SLOTS = ['weapon', 'armor', 'ring', 'buddy'];
function renderBag() {
    const ids = SLOTS.flatMap((slot) => gearOf(slot).filter((id) => store.gear[id]));
    return `<div class="grid">${ids.map(itemTile).join('')}</div>`;
}

function renderShop() {
    const left = Object.keys(E.GEAR).filter((id) => !store.gear[id]);
    if (!left.length) return `<p class="empty-note">${SVG.check}All gear owned</p>`;
    const open = left.filter((id) => source(id).open).sort((a, b) => E.levelCost(a, 0) - E.levelCost(b, 0));
    const shut = left.filter((id) => !source(id).open);
    return `<div class="grid">${open.map(itemTile).join('')}${shut.map(itemTile).join('')}</div>`;
}

function renderGear() {
    renderChrome();
    renderSlots();
    for (const b of els.gear.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    els.panel.innerHTML = tab === 'bag' ? renderBag() : renderShop();
    els.statline.innerHTML = statChips();
    // Quillby is dressed again only when what he wears changed, so the turntable keeps turning.
    const worn = JSON.stringify(loadout());
    if (screen === 'gear' && worn !== dressed) {
        dressed = worn;
        try {
            const r = gl(els.previewHost);
            r.setHero(loadout());
            r.preview(picked ? 'gear' : 'hero', picked || undefined);
        } catch (err) { console.error(err); }
    }
}

/** A piece up close: what it does now and next, and its buttons. Quillby tries it on above. */
function itemHtml(id) {
    const g = E.GEAR[id], lvl = store.gear[id] | 0, src = source(id), w = store.worn;
    let fx, btns = '';
    if (lvl) {
        const top = lvl >= MAX_LEVEL, cost = top ? 0 : E.levelCost(id, lvl), next = top ? '' : nextGain(id, lvl);
        fx = `<p class="fx-now">${esc(gearNow(id, lvl))}</p>${next ? `<p class="fx-next">${SVG.up}<span>${esc(next)}</span></p>` : ''}`;
        let wear;
        if (isWorn(id)) wear = g.slot === 'weapon' || g.slot === 'armor' ? `<span class="act on">${SVG.check}Worn</span>` : `<button class="act ghost" data-off="${id}">Take off</button>`;
        else if (g.slot === 'ring' && w.rings[0] && w.rings[1]) wear = w.rings.map((r, i) => `<button class="act wear swap" data-swap="${i}" aria-label="Swap for ${esc(E.GEAR[r].name)}">${SVG.swap}${icon('gear', r, 'mini-ic')}</button>`).join('');
        else wear = `<button class="act wear" data-wear="${id}">Wear</button>`;
        const up = top ? '<span class="act on">Max level</span>'
            : `<button class="act up" data-up="${id}" ${store.coins < cost ? 'disabled' : ''}>${SVG.up}<span>Lv ${lvl + 1}</span><span class="cost">${coinTag(cost)}</span></button>`;
        btns = `<div class="acts">${wear}${up}</div>`;
    } else {
        fx = `<p class="fx-now">${esc(gearNow(id, 1))}</p>`;
        if (src.open) {
            const cost = E.levelCost(id, 0);
            btns = `<div class="acts"><button class="act buy" data-buy="${id}" ${store.coins < cost ? 'disabled' : ''}><span>Buy</span><span class="cost">${coinTag(cost)}</span></button></div>`;
        } else {
            const ways = [];
            if (src.boss) ways.push(`<span>${icon('enemy', src.bossId, 'mini-ic')}${esc(src.boss.name)} drops it${src.chapterNo ? ` (chapter ${src.chapterNo})` : ''}</span>`);
            if (src.shopAt > 0) ways.push(`<span>${SVG.lock}In the shop after chapter ${src.shopAt}</span>`);
            btns = `<div class="where-list">${ways.join('') || `<span>${SVG.lock}Not sold</span>`}</div>`;
        }
    }
    return `<div class="item-head s-${g.slot}">${icon('gear', id, 'ic big')}<div><h2>${esc(g.name)}</h2><span class="slot-tag">${SLOT_NAME[g.slot]}${lvl ? ` · Lv ${lvl}` : ''}</span>${lvl ? pips(lvl) : ''}</div></div>
${fx}${btns}`;
}

function openItem(id) {
    if (!E.GEAR[id]) return;
    picked = id;
    openSheet(itemHtml(id), 'item');
    try { gl(els.previewHost).preview('gear', id); } catch (_) { /* no 3D: the sheet still works */ }
}
/** After a change: the screen behind and the open piece. */
function refreshGear() {
    renderGear();
    if (picked && !els.sheet.hidden) els.sheetBody.innerHTML = itemHtml(picked);
}

function wear(id, ring) {
    reload();
    const g = E.GEAR[id], w = store.worn;
    if (!g || !store.gear[id]) return;
    if (g.slot === 'ring') {
        if (w.rings.includes(id)) return;
        const i = ring != null ? ring : w.rings.indexOf(null);
        if (i < 0) return;
        w.rings[i] = id;
    } else w[g.slot] = id;
    save();
    refreshGear();
}

function takeOff(id) {
    reload();
    const w = store.worn;
    if (w.buddy === id) w.buddy = null;
    const i = w.rings.indexOf(id);
    if (i >= 0) w.rings[i] = null;
    save();
    refreshGear();
}

function levelUp(id) {
    reload();
    const lvl = store.gear[id];
    if (!lvl || lvl >= MAX_LEVEL) return;
    const cost = E.levelCost(id, lvl);
    if (store.coins < cost) return;
    store.coins -= cost;
    store.gear[id] = lvl + 1;
    save();
    refreshGear();
    const head = els.sheetBody.querySelector('.item-head .ic');
    if (head) bump(head, POP_KF, 400);
}

function buy(id) {
    reload();
    const cost = E.levelCost(id, 0);
    if (store.gear[id] || store.coins < cost || !source(id).open) return;
    store.coins -= cost;
    store.gear[id] = 1;
    wearIfFree(id);
    save();
    tab = 'bag';
    refreshGear();
    const head = els.sheetBody.querySelector('.item-head .ic');
    if (head) bump(head, POP_KF, 400);
}

els.gear.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; renderGear(); els.panel.scrollTop = 0; }
    else if (t.dataset.item) openItem(t.dataset.item);
    else if (t.dataset.slot) {
        // An empty slot shows what could fill it: the bag if something fits, else the shop.
        const slot = t.dataset.slot;
        const owned = gearOf(slot).some((id) => store.gear[id] && !isWorn(id));
        tab = owned ? 'bag' : 'shop';
        renderGear();
        const fits = els.panel.querySelectorAll(`.item.s-${slot}`);
        if (fits.length) {
            fits[0].scrollIntoView({block: 'nearest', behavior: 'smooth'});
            for (const f of fits) bump(f, POP_KF, 500);
        } else toast(`No ${SLOT_NAME[slot].toLowerCase()} yet`);
    }
});
els.sheet.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || !picked) return;
    if (t.dataset.wear) wear(t.dataset.wear);
    else if (t.dataset.swap) wear(picked, Number(t.dataset.swap));
    else if (t.dataset.off) takeOff(t.dataset.off);
    else if (t.dataset.up) levelUp(t.dataset.up);
    else if (t.dataset.buy) buy(t.dataset.buy);
});

// --- the run -------------------------------------------------------------------------------------

let run = null, raf = 0, last = 0, acc = 0, paused = false, ended = 0, runId = '', banked = false, chapterAt = 0;
let offered = null, armedAt = 0, before = null, bossRef = null, reachedRoom = 1, moved = false;
const input = {x: 0, z: 0};
const hud = {hp: -1, max: -1, lv: -1, xp: -1, coins: -1, room: null, bossHp: -1, low: null};

/** The room number the player sees, 1..15; an owl room repeats the number before it. */
const roomNo = (room) => (room ? (room.index | 0) + 1 : 1);

const touchy = matchMedia('(pointer: coarse)').matches;

// The first run teaches the one control in the world: a ghost thumb drags, then lets go.
// It leaves for good once Quillby has moved and then stood still long enough to shoot.
let coachStep = 0, coachStill = 0, coachTimer = 0;
function setCoach(step) {
    coachStep = step;
    clearTimeout(coachTimer);
    els.coach.classList.remove('done');
    els.coach.hidden = !step;
    if (!step) return;
    els.coach.classList.toggle('keys', !touchy);
    els.coach.classList.toggle('shoot', step === 2);
    els.coachText.textContent = step === 1 ? (touchy ? 'Drag to move' : 'WASD to move') : 'Let go to shoot';
}
function coachMoved() {
    if (coachStep !== 1) return;
    setCoach(2);
    coachStill = run ? run.time : 0;
}
function coachDone() {
    coachStep = 0;
    els.coach.classList.add('done');
    coachTimer = setTimeout(() => { els.coach.hidden = true; }, 500);
    reload();
    store.toured = true;
    save();
}

function startRun() {
    reload();
    const i = store.chapter, ch = CH[i];
    before = {best: store.best[ch.id] | 0, reached: store.reached};
    store.runs++;
    save();
    const seed = (Date.now() ^ (store.runs * 2654435761)) >>> 0;
    runId = `${seed.toString(36)}-${Date.now().toString(36)}`;
    banked = false;
    chapterAt = i;
    run = new E.Run({chapter: i, loadout: loadout(), seed, owned: Object.keys(store.gear)});
    acc = 0; paused = false; ended = 0; offered = null; bossRef = null; reachedRoom = 1; moved = false;
    coinsLanded = 0; coinT = 0; coinBumps = 0;
    for (const k of Object.keys(hud)) hud[k] = typeof hud[k] === 'number' ? -1 : null;
    els.hp.classList.remove('low');
    els.hurt.classList.remove('low');
    els.overlay.hidden = true;
    els.boss.hidden = true;
    els.way.hidden = true;
    keys.clear();
    cancelStick();
    show('run');
    try {
        const r = gl(els.runHost);
        r.preview(null);
        // The loadout first: the chapter builds and compiles what that loadout will draw.
        r.setHero(loadout());
        r.setChapter(ch);
    } catch (e) {
        console.error(e);
        run = null;
        store.runs = Math.max(0, store.runs - 1);
        save();
        show('home');
        toast('This device cannot draw the 3D game.');
        return;
    }
    aimCoins();
    banner(ch.name, 'title');
    setCoach(store.toured ? 0 : 1);
    last = performance.now();
}

function loop() {
    if (!raf && (screen === 'run' || screen === 'gear')) { last = performance.now(); raf = requestAnimationFrame(frame); }
}

function frame(now) {
    raf = 0;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (screen === 'gear') {
        if (renderer && !document.hidden) { try { renderer.frame(null, 1, dt); } catch (e) { fault(e); } }
        loop();
        return;
    }
    if (screen !== 'run' || !run) return;
    // A paused run stays on screen as drawn; nothing ticks until it resumes.
    if (paused || document.hidden) return;
    // After the end the run keeps stepping a moment, so the last hits and falls play out.
    if (run.over) {
        ended += dt;
        if (ended > (run.won ? 1 : 1.6)) { finish(); return; }
    }
    if (!run.pending) {
        acc += dt;
        let n = 0;
        while (acc >= TICK && n < MAX_STEPS) {
            readInput();
            run.step(input);
            try { renderer.consume(run.events, run); } catch (e) { fault(e); }
            onEvents(run.events);
            // Read once: a choice made before the next step must not replay them.
            run.events.length = 0;
            acc -= TICK;
            n++;
            // A level up or the owl stops the clock the tick it happens.
            if (run.pending) { acc = 0; break; }
        }
        if (n === MAX_STEPS) acc = 0;
    }
    if (run.pending && !run.over && offered !== run.pending) offer(run.pending);
    try { renderer.frame(run, run.pending ? 1 : acc / TICK, dt); } catch (e) { fault(e); }
    drawHud();
    loop();
}

function showBoss(m) {
    if (!m) return;
    bossRef = m;
    els.bossName.textContent = E.ENEMIES[m.kind]?.name || 'Boss';
    els.boss.classList.toggle('mini', !!m.mini && !m.boss);
    els.boss.hidden = false;
    hud.bossHp = -1;
}

function drawHud() {
    const h = run.hero;
    const hp = Math.max(0, Math.ceil(h.hp)), max = Math.ceil(h.maxHp);
    if (hp !== hud.hp || max !== hud.max) {
        if (hp < hud.hp) bump(els.hpBar, SHAKE_KF, 300);
        hud.hp = hp; hud.max = max;
        els.hpFill.style.transform = `scaleX(${clamp(h.hp / h.maxHp, 0, 1)})`;
        els.hpText.textContent = `${hp}`;
        const low = h.hp < h.maxHp * 0.3;
        if (low !== hud.low) { hud.low = low; els.hp.classList.toggle('low', low); els.hurt.classList.toggle('low', low); }
    }
    if (h.level !== hud.lv) { hud.lv = h.level; els.lvN.textContent = h.level; }
    const xp = Math.round(clamp(h.need ? h.xp / h.need : 0, 0, 1) * 200);
    if (xp !== hud.xp) { hud.xp = xp; els.xpFill.style.transform = `scaleX(${xp / 200})`; }
    // Counted as they land; a coin that never flies (low quality, the end) is caught up.
    const real = run.gained.coins | 0;
    if (coinsLanded > real || run.time - coinT > 1.2 || run.over) coinsLanded = real;
    if (coinsLanded !== hud.coins) { hud.coins = coinsLanded; els.runCoins.textContent = coinsLanded; }
    if (coinBumps) { coinBumps = 0; bump(els.coinChip); }
    // Every room is a new object, so identity tells a new one (an owl room repeats the index).
    if (run.room !== hud.room) {
        hud.room = run.room;
        const owl = run.room.kind === 'owl';
        els.room.textContent = owl ? 'Owl' : `${roomNo(run.room)}`;
        els.roomChip.classList.toggle('at-owl', owl);
        if (!owl) reachedRoom = Math.max(reachedRoom, roomNo(run.room));
    }
    if (!bossRef && run.boss && run.boss.hp > 0 && !run.over) showBoss(run.boss);
    if (bossRef) {
        const f = Math.round(clamp(bossRef.hp / bossRef.maxHp, 0, 1) * 200);
        if (f !== hud.bossHp) { hud.bossHp = f; els.bossFill.style.transform = `scaleX(${f / 200})`; }
        if (bossRef.hp <= 0 || !run.enemies.includes(bossRef)) { bossRef = null; els.boss.hidden = true; }
    }
}

const BUMP_KF = [{transform: 'scale(1)'}, {transform: 'scale(1.18)', offset: 0.4}, {transform: 'scale(1)'}];
const POP_KF = [{transform: 'scale(1)'}, {transform: 'scale(1.12)', offset: 0.35}, {transform: 'scale(1)'}];
const SHAKE_KF = [{transform: 'none'}, {transform: 'translateX(-4px)'}, {transform: 'translateX(4px)'}, {transform: 'translateX(-2px)'}, {transform: 'none'}];
const FLASH_KF = [{opacity: 1}, {opacity: 0}];
// One reused animation per element; a WeakMap, so elements rebuilt with a screen take theirs with them.
const bumps = new WeakMap();
function bump(el, kf = BUMP_KF, ms = 250) {
    const a = bumps.get(el);
    if (a) { a.cancel(); a.play(); } else bumps.set(el, el.animate(kf, {duration: ms, easing: 'ease-out'}));
}

/** The pill under the HUD for the first runs: where to go next. */
function wayHint(kind) {
    els.way.className = `way way-${kind}`;
    els.wayIc.innerHTML = kind === 'owl' ? OWL_FACE : SVG.up;
    els.wayText.textContent = kind === 'owl' ? 'Visit the owl' : 'Gate open';
    els.way.hidden = false;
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
            case 'coin': coinT = run.time; break;
            case 'hurt':
                bump(els.hurt, FLASH_KF, 450);
                if (navigator.vibrate && touchy) try { navigator.vibrate(18); } catch (_) { /* not allowed */ }
                break;
            case 'open':
                // The renderer marks the gate; the pill is for the first runs only.
                if (!run.over && run.room.kind !== 'boss' && store.runs <= 3) wayHint('gate');
                break;
            case 'room': {
                els.way.hidden = true;
                const r = run.room;
                if (r.kind !== 'owl') reachedRoom = Math.max(reachedRoom, roomNo(r));
                // A tab that crashes or is killed still banks the run up to this room.
                savePending();
                if (r.kind === 'owl') {
                    banner('The Old Owl', 'calm');
                    // The owl only speaks to a hedgehog who comes close; say so on the first runs.
                    if (store.runs <= 3) wayHint('owl');
                }
                else if (r.kind === 'mini') banner('Mini boss!', 'warn');
                else if (r.kind === 'boss') banner(`${CH[chapterAt].bossName || 'The boss'}!`, 'warn');
                else banner(`Room ${roomNo(r)}`, 'small');
                break;
            }
            case 'boss': showBoss(run.enemies.find((x) => x.id === ev.id)); break;
            case 'phase': if (bossRef && ev.id === bossRef.id) bump(els.boss); break;
            case 'bossdown': bossRef = null; els.boss.hidden = true; break;
            case 'clear': banner('Chapter cleared!', 'grow'); break;
            case 'dead': banner('Quillby is down', 'warn'); break;
            default: break;
        }
    }
    // The coach's second step: done once he has stood still a moment after moving.
    if (coachStep === 2) {
        if (run.hero.moving) coachStill = run.time;
        else if (run.time - coachStill > 1.2) coachDone();
    }
}

// --- level ups and the owl ------------------------------------------------------------------

function offer(p) {
    offered = p;
    cancelStick();
    if (p.kind === 'level') showPicker(p.options || [], !!p.owl);
    else if (p.kind === 'owl') { els.way.hidden = true; showOwl(); }
}

function skillPips(id, have) {
    const max = E.SKILLS[id]?.max || 1;
    if (max <= 1) return '';
    let out = '<span class="stack" aria-hidden="true">';
    for (let i = 1; i <= max; i++) out += `<i class="${i <= have ? 'on' : i === have + 1 ? 'new' : ''}"></i>`;
    return `${out}</span>`;
}

function showPicker(options, owl) {
    const lvl = run.hero.level;
    els.overlay.className = 'overlay pick-mode';
    els.overlay.innerHTML = `<div class="pick" role="dialog" aria-modal="true" aria-label="Pick a skill">
  <div class="pick-head">${owl ? OWL_FACE : ''}<h2>${owl ? 'A gift' : `Level ${lvl}!`}</h2>${run.queued > 0 ? `<span class="more">+${run.queued}</span>` : ''}</div>
  <div class="cards">${options.map((id, i) => {
        const s = E.SKILLS[id] || {name: id, desc: ''}, have = run.skills[id] | 0;
        return `<button class="skill-card k-${esc(s.kind || 'stat')}" data-skill="${esc(id)}" style="--d:${(0.08 + i * 0.07).toFixed(2)}s" aria-label="${esc(s.name)}: ${esc(s.desc)}">
    <span class="key" aria-hidden="true">${i + 1}</span>
    <span class="sic-wrap">${icon('skill', id, 'sic')}</span>
    <b>${esc(s.name)}</b>
    <small>${esc(s.desc)}</small>
    ${skillPips(id, have)}
    <em class="${have ? 'lvl' : 'new'}">${have ? (have + 1 >= (s.max || 1) ? 'Max' : `Lv ${have + 1}`) : 'New'}</em>
  </button>`;
    }).join('')}</div>
</div>`;
    els.overlay.hidden = false;
    armedAt = performance.now() + 420;
}

function showOwl() {
    const h = run.hero;
    els.overlay.className = 'overlay owl-mode';
    els.overlay.innerHTML = `<div class="owl-box" role="dialog" aria-modal="true" aria-label="The Old Owl">
  ${OWL}
  <h2>The Old Owl</h2>
  <div class="owl-opts">
    <button class="owl-opt rest" data-owl="heal" aria-label="Rest: heal"><span class="key" aria-hidden="true">1</span>${HEART}<b>Rest</b><span class="mini-hp" aria-hidden="true"><i style="transform:scaleX(${clamp(h.hp / h.maxHp, 0, 1).toFixed(3)})"></i></span></button>
    <button class="owl-opt learn" data-owl="skill" aria-label="Learn a skill"><span class="key" aria-hidden="true">2</span>${FEATHER}<b>Learn</b><small>+1 skill</small></button>
  </div>
</div>`;
    els.overlay.hidden = false;
    armedAt = performance.now() + 420;
}

/** Answers what the run waits for, then lets it go on (or offers the next). */
function answer(fn) {
    if (!run || !run.pending || performance.now() < armedAt) return;
    fn();
    offered = null;
    // Whatever the answer raised (a skill, a heal) is drawn now.
    if (run.events && run.events.length) {
        try { renderer.consume(run.events, run); } catch (e) { fault(e); }
        onEvents(run.events);
        run.events.length = 0;
    }
    if (run.pending) { offer(run.pending); return; }
    els.overlay.hidden = true;
    els.overlay.className = 'overlay';
    acc = 0;
    last = performance.now();
}

els.overlay.addEventListener('click', (e) => {
    const card = e.target.closest('[data-skill]');
    if (card) { answer(() => run.choose(card.dataset.skill)); return; }
    const opt = e.target.closest('[data-owl]');
    if (opt) answer(() => run.owl(opt.dataset.owl));
});

// --- the end ----------------------------------------------------------------------------------

function gains() {
    const ch = CH[chapterAt];
    const room = run.won ? ROOMS : reachedRoom;
    return {chapter: ch.id, coins: run.gained.coins | 0, drops: [...(run.gained.drops || [])], room};
}

/** Banks the run and shows what it brought. A win moves the selected chapter on to the next. */
function finish() {
    if (!run || banked) return;
    banked = true;
    reload();
    const ch = CH[chapterAt];
    const won = !!run.won;
    settlePending(runId);
    if (store.pending && store.pending.id === runId) store.pending = null;
    // Another tab may have banked part of this run from its pending entry.
    const settled = settledOf(runId);
    const got = bank(gains(), settled);
    if (settled) for (const id of settled.drops) if (!got.includes(id) && store.gear[id]) got.push(id);
    if (won) {
        store.cleared[ch.id] = (store.cleared[ch.id] | 0) + 1;
        if (chapterAt + 1 < CH.length) {
            store.reached = Math.max(store.reached, chapterAt + 1);
            store.chapter = chapterAt + 1;
        }
    }
    save();
    setCoach(0);
    showResults(won, got, ch);
}

function skillStrip() {
    const ids = Object.keys(run.skills || {}).filter((id) => run.skills[id] > 0);
    if (!ids.length) return '';
    return `<div class="skills">${ids.map((id, i) => `<span class="sk k-${esc(E.SKILLS[id]?.kind || 'stat')}" title="${esc(nameOf('skill', id))}" style="animation-delay:${(0.2 + i * 0.04).toFixed(2)}s">${icon('skill', id, 'ic')}${run.skills[id] > 1 ? `<b>${run.skills[id]}</b>` : ''}</span>`).join('')}</div>`;
}

function fmtTime(s) {
    s = Math.max(0, Math.round(s));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Small round buttons under a card's big one. */
const sideBtns = (list) => `<div class="end-row">${list.map(([attrs, pic, word, dot, cls]) => `<button class="pill-btn${cls ? ` ${cls}` : ''}" ${attrs}>${pic}<span>${word}</span>${dot ? '<i class="badge" data-gear-dot></i>' : ''}</button>`).join('')}</div>`;

function showResults(won, got, ch) {
    const g = run.gained, quit = !!run.quit;
    const unlocked = store.reached > before.reached;
    const room = won ? ROOMS : reachedRoom;
    const newBest = !won && room > 1 && room > before.best;
    const next = won && chapterAt + 1 < CH.length ? chapterAt + 1 : -1;
    const goTo = next >= 0 ? next : chapterAt;
    const head = won ? 'Cleared!' : quit ? 'Run over' : `Down in room ${room}`;
    const word = next >= 0 ? 'Next' : won ? 'Play again' : 'Try again';
    const skills = skillStrip();
    els.overlay.className = 'overlay end-mode';
    els.overlay.innerHTML = `<div class="end ${won ? 'won' : quit ? 'quit' : 'lost'}" role="dialog" aria-modal="true" aria-label="${esc(head)}">
  ${won ? `<div class="end-art" aria-hidden="true">${LOGO}<i class="cf c1"></i><i class="cf c2"></i><i class="cf c3"></i><i class="cf c4"></i><i class="cf c5"></i></div>` : ''}
  <h2>${head}</h2>
  <p class="end-sub">${esc(ch.name)}${newBest ? ' <span class="best">New best</span>' : ''}</p>
  ${trail(room, won)}
  <div class="coins-won"><span class="coin"></span>+${g.coins | 0}</div>
  <div class="facts"><span title="Pests">${SVG.bug}<b>${g.kills | 0}</b></span><span title="Level">${SVG.star}<b>${run.hero.level}</b></span><span title="Time">${SVG.clock}<b>${fmtTime(run.time)}</b></span></div>
  ${skills}
  ${got.length ? `<div class="drops">${got.map((id) => `<div class="drop">${icon('gear', id)}<span><small>New gear</small><b>${esc(E.GEAR[id].name)}</b></span></div>`).join('')}</div>` : ''}
  ${bigBtn(`data-act="go" data-chap="${goTo}"`, word, chapLine(goTo), unlocked && next >= 0 ? '<em class="new-tag">New</em>' : '')}
  ${sideBtns([['data-act="to-gear"', SVG.bag, 'Gear', true], ['data-act="home"', SVG.map, 'Map'], ...(next >= 0 ? [[`data-act="go" data-chap="${chapterAt}"`, SVG.replay, 'Replay']] : [])])}
</div>`;
    renderChrome();
    els.overlay.hidden = false;
    els.boss.hidden = true;
    els.way.hidden = true;
    cancelStick();
    const go = els.overlay.querySelector('.big-btn');
    if (go && !touchy) go.focus({preventScroll: true});
}

function pause() {
    if (!run || run.over || paused) return;
    paused = true;
    cancelStick();
    input.x = input.z = 0;
    const ch = CH[chapterAt], skills = skillStrip();
    const owl = run.room.kind === 'owl';
    els.overlay.className = 'overlay end-mode';
    els.overlay.innerHTML = `<div class="end paused" role="dialog" aria-modal="true" aria-label="Paused">
  <h2>Paused</h2>
  <p class="end-sub">${esc(ch.name)} · ${owl ? 'the owl' : `room ${roomNo(run.room)}`}</p>
  ${trail(reachedRoom, false, owl ? 0 : roomNo(run.room))}
  ${skills}
  ${bigBtn('data-act="resume"', 'Resume', '')}
  ${sideBtns([['data-act="rules"', SVG.help, 'Help'], ['data-act="quit"', SVG.flag, 'Give up', false, 'warn']])}
</div>`;
    els.overlay.hidden = false;
}

function resume() {
    if (!run || !paused) return;
    paused = false;
    // Back to a waiting level up or owl, if one was open.
    if (run.pending) offer(run.pending);
    else { els.overlay.hidden = true; els.overlay.className = 'overlay'; }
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
    offered = null;
    cancelStick();
    setCoach(0);
    show(to);
}

// --- input: a floating stick wherever the thumb lands, and the keys -----------------------------

const STICK_R = 54, DEAD = 0.14, FULL = 0.75;
const stick = {id: null, ox: 0, oy: 0, x: 0, z: 0};
const keys = new Set();

/** Lets go of the thumb: no input until it touches again. */
function cancelStick() {
    if (stick.id !== null) { try { els.run.releasePointerCapture(stick.id); } catch (_) { /* gone */ } }
    stick.id = null; stick.x = stick.z = 0;
    els.stick.hidden = true;
    els.stick.classList.remove('live');
}

const blocked = () => !run || paused || run.over || !!run.pending || !els.overlay.hidden;

els.run.addEventListener('pointerdown', (e) => {
    if (blocked() || stick.id !== null) return;
    if (e.target.closest('button, .overlay')) return;
    stick.id = e.pointerId;
    stick.ox = e.clientX; stick.oy = e.clientY; stick.x = stick.z = 0;
    els.stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    els.knob.style.transform = 'translate(0px, 0px)';
    els.stick.hidden = false;
    els.stick.classList.remove('live');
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
    // A dead zone a resting or tapping thumb stays inside, then speed rising smoothly to full
    // at three quarters of the rim: a thumb never has to stretch, a nudge is a slow step.
    const d2 = Math.hypot(dx, dy), m = Math.min(1, d2 / STICK_R);
    const dead = m < DEAD;
    const speed = dead ? 0 : Math.min(1, (m - DEAD) / (FULL - DEAD));
    stick.x = dead ? 0 : (dx / d2) * speed;
    stick.z = dead ? 0 : (dy / d2) * speed;
    els.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    els.stick.classList.toggle('live', !dead);
    if (!dead && !moved) { moved = true; coachMoved(); }
});
const release = (e) => { if (e.pointerId === stick.id) cancelStick(); };
els.run.addEventListener('pointerup', release);
els.run.addEventListener('pointercancel', release);
els.run.addEventListener('lostpointercapture', release);
els.run.addEventListener('contextmenu', (e) => e.preventDefault());

const KEYMAP = {KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r'};
addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // A held key repeats: it may keep moving him, but never picks a card or flips pause again.
    if (e.repeat && !KEYMAP[e.code]) return;
    if (e.key === 'Escape') {
        if (!els.sheet.hidden) closeSheet();
        else if (screen === 'run' && run && !run.over) (paused ? resume() : pause());
        return;
    }
    if (screen !== 'run' || !run) return;
    if (KEYMAP[e.code]) {
        keys.add(KEYMAP[e.code]);
        if (!moved && !blocked()) { moved = true; coachMoved(); }
        e.preventDefault();
        return;
    }
    if (e.code === 'KeyP') { if (els.sheet.hidden) (paused ? resume() : pause()); return; }
    // 1, 2, 3 pick a card; the owl takes 1 and 2.
    const n = e.key >= '1' && e.key <= '3' ? Number(e.key) : 0;
    if (n && !paused && run.pending && els.sheet.hidden) {
        const opt = els.overlay.querySelectorAll('[data-skill], [data-owl]')[n - 1];
        if (opt && performance.now() >= armedAt) { opt.classList.add('pressed'); opt.click(); }
    }
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]); });
// A window that loses focus pauses: nobody stands in a bullet storm by accident.
addEventListener('blur', () => { keys.clear(); cancelStick(); if (screen === 'run') pause(); });

/** The input for the next tick, read right before it: a released thumb or key stops him that tick. */
function readInput() {
    let x = stick.x, z = stick.z;
    if (keys.size) {
        x = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0);
        z = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
        if (x && z) { x *= Math.SQRT1_2; z *= Math.SQRT1_2; }
    }
    if (run.over || run.pending) x = z = 0;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    input.x = x; input.z = z;
}

// --- sheets, toasts, buttons ---------------------------------------------------------------------

function rulesHtml() {
    const hog = LOGO.replace('<svg', '<svg class="hog"');
    const row = (pic, big, small) => `<li><span class="how-ic">${pic}</span><span><b>${big}</b><small>${small}</small></span></li>`;
    return `<h2>How to play</h2>
<div class="rhythm" aria-hidden="true">
  <div class="beat move"><span class="pic"><i class="ring"></i><i class="dot"></i>${hog}<i class="dash"></i></span><b>${touchy ? 'Drag' : 'WASD'}</b><small>move and dodge</small></div>
  <div class="beat stop"><span class="pic">${hog}<i class="q q1"></i><i class="q q2"></i><i class="q q3"></i></span><b>Let go</b><small>stand and shoot</small></div>
</div>
<ul class="how">
  ${row(GATE, 'Clear the room', 'the gate opens')}
  ${row('<span class="spark"></span>', 'Fill the bar', 'pick a skill')}
  ${row(OWL_FACE, 'The owl', 'rest or learn')}
  ${row(SVG.star, 'Bosses', `rooms 5, 10 and ${ROOMS}`)}
  ${row(SVG.bag, 'Coins', 'buy gear')}
</ul>
${touchy ? '' : '<p class="keys-note"><kbd>P</kbd> pause · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> pick</p>'}`;
}

let sheetFrom = null, sheetTimer = 0;
function openSheet(html, kind = '') {
    clearTimeout(sheetTimer);
    if (els.sheet.hidden) sheetFrom = document.activeElement;
    els.sheetBody.innerHTML = html;
    els.sheet.className = `sheet${kind ? ` ${kind}` : ''}`;
    els.sheet.hidden = false;
    if (!touchy) els.sheet.querySelector('.sheet-close').focus({preventScroll: true});
}
function closeSheet(now) {
    if (els.sheet.hidden || (els.sheet.classList.contains('closing') && !now)) return;
    if (picked) {
        picked = null;
        if (screen === 'gear' && renderer) { try { renderer.preview('hero'); } catch (_) { /* fine */ } }
    }
    const done = () => {
        els.sheet.hidden = true; els.sheet.classList.remove('closing');
        if (sheetFrom && sheetFrom.focus && document.contains(sheetFrom) && !touchy) sheetFrom.focus({preventScroll: true});
    };
    clearTimeout(sheetTimer);
    if (now) { done(); return; }
    els.sheet.classList.add('closing');
    sheetTimer = setTimeout(done, 280);
}
els.sheet.addEventListener('click', (e) => { if (e.target === els.sheet) closeSheet(); });

let toastTimer = 0;
function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2000);
}

document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    switch (t.dataset.act) {
        case 'play': startRun(); break;
        case 'gear': show('gear'); break;
        case 'home': if (screen === 'run') leaveRun('home'); else show('home'); break;
        case 'rules': openSheet(rulesHtml()); break;
        case 'close-sheet': closeSheet(); break;
        case 'pause': pause(); break;
        case 'resume': resume(); break;
        case 'quit': quit(); break;
        // The results' buttons play exactly the chapter they name.
        case 'go': reload(); store.chapter = clamp(Number(t.dataset.chap) | 0, 0, store.reached); save(); startRun(); break;
        case 'to-gear': leaveRun('gear'); break;
        default: break;
    }
});

// A hidden tab pauses the run and banks what it has so far, in case it is never opened again.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        keys.clear();
        cancelStick();
        if (screen === 'run' && run && !run.over) {
            pause();
            savePending();
        } else if (screen === 'run' && run && run.over) {
            // Ended but not banked yet (the closing beat): bank it now, the app may be killed.
            finish();
        }
    } else {
        reload();
        settlePending(run && !run.over ? runId : null);
        save();
        if (screen === 'home') show(screen);
        else if (screen === 'gear') refreshGear();
        loop();
    }
});

addEventListener('resize', () => { if (renderer) { renderer.resize(); if (screen === 'run') aimCoins(); } });

// A new player lands in chapter 1, room 1: the first run teaches the controls in the world.
if (!store.runs && !clearedCount()) startRun();
else show('home');
warmIcons();
