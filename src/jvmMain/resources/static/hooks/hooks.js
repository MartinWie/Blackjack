/**
 * Hookmaw page. Rules live in `hooks-engine.js` (window.HooksEngine); the renderer draws a
 * run in 3D. This file builds the screens (island map, gear, the run, results, rules),
 * reads the thumb and the keys, keeps the save in localStorage and runs the fixed-tick loop.
 */
import {createRenderer} from './hooks-render.js';
import * as Models from './hooks-models.js';

const E = window.HooksEngine;
const KEY = 'hooks.v1';
const MAX_LEVEL = E.MAX_LEVEL || 10;
const SLOTS = E.SLOTS || 3;
const MAX_STEPS = 6;                // ticks caught up per frame before the clock is let go

const statName = (s) => E.STAT_INFO[s]?.name || s;
const PART_NAMES = {horns: 'Horns', shell: 'Shell plates', wings: 'Bat wings', belly: 'Fat belly', spikes: 'Spikes', tusks: 'Tusks', glow: 'Glow', tail: 'Tail'};
const ROMAN = ['', 'I', 'II', 'III'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const sum = (o) => Object.values(o || {}).reduce((n, v) => n + v, 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// --- save ------------------------------------------------------------------------------------

function fresh() {
    return {v: 1, coins: 0, eaten: {}, gear: {hook: 1, cleaver: 1}, slots: ['cleaver', ...Array(SLOTS - 1).fill(null)], reached: 0, cleared: {}, island: 0, runs: 0, pending: null, toured: false};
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

const loadout = () => ({hook: store.gear.hook || 1, weapons: store.slots.filter(Boolean).map((id) => ({id, lvl: store.gear[id]}))});
const weaponIds = () => Object.keys(E.GEAR).filter((id) => E.GEAR[id].kind === 'weapon');
const price = (id) => E.levelCost(id, 0);
const clearedCount = () => E.ISLANDS.filter((isle) => store.cleared[isle.id]).length;
/** The shop sells a piece once `shop` islands are cleared; its boss may drop it sooner. */
const inShop = (id) => clearedCount() >= (E.GEAR[id].shop | 0);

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

const SVG = {
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/></svg>',
    gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4a4 4 0 1 1-4 4"/><path d="M10 8v5a5 5 0 1 0 10 0"/><path d="M17 13l3-1"/></svg>',
    help: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.2-1.5 2.3v.5"/><circle cx="12" cy="18.5" r=".6"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>',
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};
const LOGO = `<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M6 27c0-10 7-17 16-17s16 7 16 17c0 7-7 11-16 11S6 34 6 27z" fill="#8DB24A" stroke="#2B2A1F" stroke-width="2"/>
<circle cx="15" cy="13" r="5" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="2"/><circle cx="29" cy="13" r="5" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="2"/>
<circle cx="16" cy="14" r="2" fill="#2B2A1F"/><circle cx="28" cy="14" r="2" fill="#2B2A1F"/>
<path d="M9 26q13 12 26 0" fill="#7A2E2A" stroke="#2B2A1F" stroke-width="2" stroke-linejoin="round"/><path d="M14 27l2 3 2-2.5 2 3 2-3 2 3 2-3 2 2.5 2-3" fill="#FFF8E6" stroke="#2B2A1F" stroke-width="1"/>
<path d="M36 10q5 2 4 8" fill="none" stroke="#B8612E" stroke-width="2.4" stroke-dasharray="2.6 1.6" stroke-linecap="round"/><path d="M40 18q1 4-2 4" fill="none" stroke="#5A5A55" stroke-width="2.4" stroke-linecap="round"/></svg>`;

// --- the page ---------------------------------------------------------------------------------

const app = $('app');
app.innerHTML = `
<div class="wrap" id="wrap">
  <header class="top">
    <div class="logo">${LOGO}<h1>Hook<span>maw</span></h1></div>
    <div class="wallet" aria-label="Coins"><span class="coin"></span><strong id="coins">0</strong></div>
  </header>
  <section class="screen" id="home">
    <div class="card map-card">
      <svg class="map" id="map" viewBox="0 0 360 440" role="group" aria-label="Islands"></svg>
    </div>
    <div class="card isle" id="isle" aria-live="polite"></div>
    <button class="big-btn" id="play" data-act="play"><span>Play</span><small id="play-sub"></small></button>
    <nav class="toolbar">
      <a href="/games" class="tool" aria-label="Games" data-label="Games">${SVG.home}</a>
      <button class="tool" data-act="gear" aria-label="Gear" data-label="Gear">${SVG.gear}</button>
      <button class="tool" data-act="rules" aria-label="Rules" data-label="Rules">${SVG.help}</button>
    </nav>
  </section>
  <section class="screen" id="gear" hidden>
    <div class="card preview" id="preview-box">
      <div class="preview-host" id="preview-host"></div>
      <div class="preview-tag" id="preview-tag"></div>
    </div>
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="loadout">Loadout</button>
      <button role="tab" data-tab="shop">Shop</button>
      <button role="tab" data-tab="body">Body</button>
    </div>
    <div class="panel" id="panel"></div>
    <nav class="toolbar">
      <button class="tool" data-act="home" aria-label="Islands" data-label="Islands">${SVG.back}</button>
      <button class="mid-btn go" data-act="play">Play island <span id="gear-isle"></span></button>
      <button class="tool" data-act="rules" aria-label="Rules" data-label="Rules">${SVG.help}</button>
    </nav>
  </section>
</div>
<section class="run" id="run" hidden>
  <div class="view-host" id="run-host"></div>
  <div class="hud" id="hud">
    <div class="hud-row">
      <div class="hp" role="progressbar" aria-label="Health" aria-valuemin="0"><i class="hp-fill" id="hp-fill"></i><b id="hp-text"></b></div>
      <button class="tool small" id="pause-btn" data-act="pause" aria-label="Pause" data-label="Pause">${SVG.pause}</button>
    </div>
    <div class="hud-row chips">
      <span class="chip clock" id="clock-chip"><i class="skull"></i><b id="clock">0:00</b></span>
      <span class="chip" aria-label="Food eaten"><svg class="meat" viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 2.5c3 0 5 2.2 5 5 0 3.4-3.2 5.6-6.2 5.4l-2.6 2.6a2 2 0 1 1-2.6 2.4 2 2 0 1 1 1.1-3.5l2.6-2.6C9.5 8.6 9.5 2.5 12.5 2.5z" fill="#C8642F" stroke="#2B2A1F" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 5.5c1.6-.6 3 .2 3.4 1.4" fill="none" stroke="#F2B08A" stroke-width="1.4" stroke-linecap="round"/></svg><b id="food">0</b></span>
      <span class="chip" id="coin-chip" aria-label="Coins"><span class="coin"></span><b id="run-coins">0</b></span>
    </div>
    <div class="boss" id="boss" hidden><span id="boss-name"></span><div class="boss-bar"><i id="boss-fill"></i></div></div>
  </div>
  <div class="banner" id="banner" aria-live="polite"></div>
  <div class="hint" id="hint">Drag anywhere to move</div>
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
    wrap: $('wrap'), coins: $('coins'), home: $('home'), gear: $('gear'), map: $('map'), isle: $('isle'), playSub: $('play-sub'),
    previewHost: $('preview-host'), previewTag: $('preview-tag'), panel: $('panel'), gearIsle: $('gear-isle'),
    run: $('run'), runHost: $('run-host'), coinChip: $('coin-chip'), hpFill: $('hp-fill'), hpText: $('hp-text'), clock: $('clock'), clockChip: $('clock-chip'),
    food: $('food'), runCoins: $('run-coins'), boss: $('boss'), bossName: $('boss-name'), bossFill: $('boss-fill'),
    banner: $('banner'), hint: $('hint'), stick: $('stick'), knob: $('knob'), overlay: $('overlay'),
    sheet: $('sheet'), sheetBody: $('sheet-body'), toast: $('toast'),
};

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

function renderWallet() { els.coins.textContent = store.coins; }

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

function renderMap() {
    const path = SPOTS.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    let out = `<g class="waves">${[[30, 140], [300, 40], [20, 300], [320, 236], [200, 420], [36, 430], [190, 190], [210, 64]].map(([x, y]) => `<path d="M${x} ${y}q6-5 12 0t12 0"/>`).join('')}</g>
<path class="route" d="${path}"/>`;
    E.ISLANDS.forEach((isle, i) => {
        const [x, y, r] = SPOTS[i] || [180, 150, 40];
        const locked = i > store.reached, cleared = !!store.cleared[isle.id], picked = i === store.island;
        const ground = isle.palette?.ground || '#9DB86A', accent = isle.palette?.accent || '#E8D7A0';
        const outline = blob(x, y, r, i + 1);
        out += `<g class="spot${locked ? ' locked' : ''}${picked ? ' picked' : ''}${cleared ? ' cleared' : ''}" data-isle="${i}" role="button" tabindex="${locked ? -1 : 0}" aria-label="${esc(isle.name)}${locked ? ', locked' : cleared ? ', cleared' : ''}">
<path class="shore" d="${blob(x, y + 3, r + 6, i + 1)}"/>
<path class="land" d="${outline}" fill="${ground}"/>
<path class="lip" d="${blob(x - 2, y - 4, r * 0.55, i + 4)}" fill="${accent}"/>
${picked ? `<ellipse class="ring" cx="${x}" cy="${y + 2}" rx="${r * 1.35}" ry="${r}"/>` : ''}
<circle class="num-bg" cx="${x}" cy="${y + r * 0.85}" r="11"/><text class="num" x="${x}" y="${y + r * 0.85 + 4.5}">${i + 1}</text>
${locked ? `<g class="lock" transform="translate(${x - 11} ${y - 18}) scale(.92)">${SVG.lock.replace(/<\/?svg[^>]*>/g, '')}</g>` : ''}
${cleared ? `<g class="flag" transform="translate(${x + r * 0.55} ${y - r * 0.7})"><path d="M0 0v22"/><path class="cloth" d="M1 1h13l-4 5 4 5H1z"/></g>` : ''}
</g>`;
    });
    const [mx, my] = SPOTS[store.island];
    out += `<g class="me" transform="translate(${mx - 14} ${my - 40})"><g class="bob">${LOGO.replace('<svg', '<svg width="28" height="28"')}</g></g>`;
    els.map.innerHTML = out;
}

function fmtTime(s) {
    s = Math.max(0, Math.ceil(s));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderHome() {
    renderWallet();
    renderMap();
    const isle = E.ISLANDS[store.island];
    const boss = E.MONSTERS[isle.boss];
    const times = store.cleared[isle.id] || 0;
    els.isle.innerHTML = `<div class="isle-head"><h2>${esc(isle.name)}</h2><span class="tag ${times ? 'done' : ''}">${times ? `Cleared${times > 1 ? ` ×${times}` : ''}` : `Island ${store.island + 1}`}</span></div>
<p>Hold out ${fmtTime(isle.duration)}, then ${esc(boss?.name || 'the boss')} comes.</p>
<div class="foes">${isle.kinds.map((k) => `<span class="foe" title="${esc(E.MONSTERS[k].name)}">${icon('monster', k)}<small>${esc(statName(E.MONSTERS[k].feeds))}</small></span>`).join('')}<span class="foe boss-foe">${icon('monster', isle.boss)}<small>Boss</small></span></div>`;
    els.playSub.textContent = `${store.slots.filter(Boolean).length + 1} of 4 gear · ${sum(store.eaten)} eaten`;
}

els.map.addEventListener('click', (e) => {
    const spot = e.target.closest('[data-isle]');
    if (!spot) return;
    const i = Number(spot.dataset.isle);
    if (i > store.reached) { toast(`Clear ${E.ISLANDS[store.reached].name} first`); return; }
    store.island = i;
    save();
    renderHome();
});
els.map.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.isle) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', {bubbles: true})); } });

// --- gear ---------------------------------------------------------------------------------------

let tab = 'loadout';

function levelRow(id) {
    const g = E.GEAR[id], lvl = store.gear[id];
    const top = lvl >= MAX_LEVEL, cost = top ? 0 : E.levelCost(id, lvl);
    return `<button class="mini-btn up" data-up="${id}" ${top || store.coins < cost ? 'disabled' : ''} aria-label="Level up ${esc(g.name)}">${top ? 'Max' : `<span class="up-arrow">▲</span><span class="coin"></span>${cost}`}</button>`;
}

/** What the next level adds, under the level pips. */
function nextLine(id) {
    const lvl = store.gear[id];
    if (lvl >= MAX_LEVEL) return '<small class="next">Top level</small>';
    const what = E.gains ? E.gains(id, lvl + 1) : '';
    return what ? `<small class="next">Next: ${esc(what)}</small>` : '';
}

function pips(lvl) {
    let out = '<span class="pips" aria-hidden="true">';
    for (let i = 1; i <= MAX_LEVEL; i++) out += `<i class="${i <= lvl ? 'on' : ''}"></i>`;
    return `${out}</span>`;
}

function renderLoadout() {
    const slotHtml = (id, i) => (id
        ? `<button class="slot full" data-unequip="${i}" aria-label="Take off ${esc(E.GEAR[id].name)}">${icon('gear', id)}<b>Lv ${store.gear[id]}</b><small>${esc(E.GEAR[id].name)}</small></button>`
        : `<div class="slot empty"><span>+</span><small>Empty</small></div>`);
    const owned = weaponIds().filter((id) => store.gear[id]);
    return `<div class="slots">
  <div class="slot hook">${icon('gear', 'hook')}<b>Lv ${store.gear.hook}</b><small>Hook</small></div>
  ${store.slots.map(slotHtml).join('')}
</div>
<div class="list">
  <div class="row-card hook-card">${icon('gear', 'hook')}<div class="txt"><b>${esc(E.GEAR.hook.name)} <em>Lv ${store.gear.hook}</em></b><small>${esc(E.GEAR.hook.desc || '')}</small>${pips(store.gear.hook)}${nextLine('hook')}</div>${levelRow('hook')}</div>
  ${owned.map((id) => {
        const on = store.slots.includes(id);
        return `<div class="row-card${on ? ' on' : ''}">${icon('gear', id)}<div class="txt"><b>${esc(E.GEAR[id].name)} <em>Lv ${store.gear[id]}</em></b><small>${esc(E.GEAR[id].desc || '')}</small>${pips(store.gear[id])}${nextLine(id)}</div>
  <div class="btns"><button class="mini-btn ${on ? 'off' : 'equip'}" data-equip="${id}">${on ? 'Take off' : 'Carry'}</button>${levelRow(id)}</div></div>`;
    }).join('')}
</div>`;
}

function renderShop() {
    const all = weaponIds().filter((id) => !store.gear[id]);
    if (!all.length) return '<p class="empty-note">You own every piece of gear. Level it up in Loadout.</p>';
    return `<div class="list">${all.map((id) => {
        const g = E.GEAR[id];
        if (!inShop(id)) {
            const boss = g.drop && E.MONSTERS[g.drop];
            const where = `In the shop once ${g.shop} island${g.shop > 1 ? 's are' : ' is'} cleared${boss ? `, or beat ${boss.name} for it` : ''}`;
            return `<div class="row-card locked">${icon('gear', id)}<div class="txt"><b>${esc(g.name)}</b><small>${esc(g.desc || '')}</small><small class="where">${esc(where)}</small></div></div>`;
        }
        const cost = price(id);
        return `<div class="row-card">${icon('gear', id)}<div class="txt"><b>${esc(g.name)}</b><small>${esc(g.desc || '')}</small></div>
<button class="mini-btn buy" data-buy="${id}" ${store.coins < cost ? 'disabled' : ''}><span class="coin"></span>${cost}</button></div>`;
    }).join('')}</div>`;
}

const feeders = (stat) => Object.keys(E.MONSTERS).filter((k) => E.MONSTERS[k].feeds === stat && !E.MONSTERS[k].boss);

/** A bonus as the engine words it, e.g. "+12% damage". */
function fmtBonus(stat, v) {
    const n = Math.round(v * 10) / 10;
    const fmt = E.STAT_INFO[stat]?.fmt || '+{n}';
    return fmt.replace('{n}', n);
}

function renderBody() {
    const grow = E.growth(store.eaten), muts = E.mutations(store.eaten);
    const top = Math.max(1e-6, ...E.STATS.map((s) => grow[s] || 0));
    const stats = E.STATS.map((s) => `<div class="stat"><span class="who">${feeders(s).slice(0, 2).map((k) => icon('monster', k)).join('')}</span>
<div class="txt"><b>${esc(statName(s))} <em>${esc(fmtBonus(s, grow[s] || 0).split(' ')[0])}</em></b><div class="bar"><i style="width:${((grow[s] || 0) / top) * 100}%"></i></div><small>${esc(E.STAT_INFO[s]?.desc || '')}</small></div></div>`).join('');
    const parts = Object.keys(PART_NAMES).map((p) => {
        const t = muts[p] || 0;
        const from = (E.PARTS?.[p]?.stats || []).map(statName).join(' and ');
        return `<div class="mut${t ? ' has' : ''}"><span><b>${PART_NAMES[p]}</b><small>${esc(from)}</small></span><span class="tiers">${[1, 2, 3].map((n) => `<i class="${n <= t ? 'on' : ''}"></i>`).join('')}</span></div>`;
    }).join('');
    return `<h3>Grown from eating <small>${sum(store.eaten)} eaten</small></h3><div class="stats">${stats}</div>
<h3>Mutations</h3><p class="note">Eat enough of one kind and Maw grows a new part. Three steps each.</p><div class="muts">${parts}</div>`;
}

function renderGear() {
    renderWallet();
    for (const b of els.gear.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    els.panel.innerHTML = tab === 'loadout' ? renderLoadout() : tab === 'shop' ? renderShop() : renderBody();
    els.gearIsle.textContent = String(store.island + 1);
    const muts = E.mutations(store.eaten), grown = Object.values(muts).filter(Boolean).length;
    els.previewTag.innerHTML = `<b>Maw</b> <small>${sum(store.eaten)} eaten · ${grown ? `${grown} mutation${grown > 1 ? 's' : ''}` : 'no mutations yet'}</small>`;
    // Maw is dressed again only when what it carries changed, so the turntable keeps turning.
    const worn = JSON.stringify(store.slots);
    if (screen === 'gear' && worn !== dressed) {
        dressed = worn;
        try {
            const r = gl(els.previewHost);
            r.setHero(store.eaten, loadout());
            r.preview('hero');
        } catch (err) { console.error(err); }
    }
}
let dressed = '';

function equip(id) {
    const i = store.slots.indexOf(null);
    if (i < 0) { toast('Every slot is full: take one off first'); return; }
    store.slots[i] = id;
    save();
    renderGear();
}

function levelUp(id) {
    const lvl = store.gear[id], cost = E.levelCost(id, lvl);
    if (lvl >= MAX_LEVEL || store.coins < cost) return;
    store.coins -= cost;
    store.gear[id] = lvl + 1;
    save();
    renderGear();
    toast(`${E.GEAR[id].name} is level ${lvl + 1}`);
}

function buy(id) {
    const cost = price(id);
    if (store.gear[id] || store.coins < cost) return;
    store.coins -= cost;
    store.gear[id] = 1;
    if (store.slots.includes(null)) store.slots[store.slots.indexOf(null)] = id;
    save();
    tab = 'loadout';
    renderGear();
    toast(`${E.GEAR[id].name} is yours`);
}

els.gear.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; renderGear(); els.panel.scrollTop = 0; }
    else if (t.dataset.equip) { const i = store.slots.indexOf(t.dataset.equip); if (i >= 0) { store.slots[i] = null; save(); renderGear(); } else equip(t.dataset.equip); }
    else if (t.dataset.unequip) { store.slots[Number(t.dataset.unequip)] = null; save(); renderGear(); }
    else if (t.dataset.up) levelUp(t.dataset.up);
    else if (t.dataset.buy) buy(t.dataset.buy);
});

// --- the run -------------------------------------------------------------------------------------

let run = null, raf = 0, last = 0, acc = 0, paused = false, ended = 0, before = null, runId = '', banked = false;
const input = {x: 0, z: 0};
const hud = {hp: -1, max: -1, clock: '', food: -1, coins: -1, bossHp: -1};
let food = 0, bossRef = null, moved = false, hintTimer = 0;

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
    acc = 0; paused = false; ended = 0; food = 0; bossRef = null; moved = false; coinsLanded = 0; coinT = 0; coinBumps = 0;
    for (const k of Object.keys(hud)) hud[k] = typeof hud[k] === 'string' ? '' : -1;
    els.overlay.hidden = true;
    els.boss.hidden = true;
    els.clockChip.classList.remove('due');
    els.hint.classList.add('show');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => els.hint.classList.remove('show'), 6000);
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
        els.hpText.textContent = `${hp} / ${max}`;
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

/** Banks the run and shows what it brought. */
function finish() {
    if (!run || banked) return;
    banked = true;
    reload();
    const isle = run.island && run.island.id ? run.island : E.ISLANDS[store.island];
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
        const free = store.slots.indexOf(null);
        if (free >= 0) store.slots[free] = id;
    }
    if (won) {
        const n = E.ISLANDS.indexOf(isle);
        store.cleared[isle.id] = (store.cleared[isle.id] || 0) + 1;
        if (n + 1 < E.ISLANDS.length) store.reached = Math.max(store.reached, n + 1);
    }
    save();
    showResults(won, gained, got, isle);
}

function showResults(won, gained, got, isle) {
    const g0 = E.growth(before.eaten), g1 = E.growth(store.eaten);
    const m0 = E.mutations(before.eaten), m1 = E.mutations(store.eaten);
    const eaten = Object.entries(gained.eaten || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const grew = E.STATS.filter((s) => (g1[s] || 0) - (g0[s] || 0) > 1e-9);
    const muts = Object.keys(m1).filter((p) => (m1[p] || 0) > (m0[p] || 0));
    const unlocked = store.reached > before.reached ? E.ISLANDS[store.reached] : null;
    const total = sum(gained.eaten);
    const delay = (i) => `style="animation-delay:${(0.15 + i * 0.06).toFixed(2)}s"`;
    els.overlay.innerHTML = `<div class="end ${won ? 'won' : run.quit ? 'quit' : 'lost'}">
  <h2>${won ? 'Island cleared!' : run.quit ? 'Back to shore' : 'Maw is down'}</h2>
  <p>${won ? esc(isle.name) : 'Everything eaten and every coin is kept.'}</p>
  <div class="coins-won"><span class="coin"></span>+${gained.coins | 0}</div>
  ${eaten.length ? `<h3>Eaten <small>${total}</small></h3><div class="eaten">${eaten.map(([k, n], i) => `<span class="foe" ${delay(i)}>${icon('monster', k)}<b>×${n}</b></span>`).join('')}</div>` : '<p class="note">Nothing eaten this time. The hook bites, Maw chomps.</p>'}
  ${grew.length ? `<h3>Grew</h3><div class="grew">${grew.map((s) => `<span>${esc(statName(s))} <b>${esc(fmtBonus(s, (g1[s] || 0) - (g0[s] || 0)).split(' ')[0])}</b></span>`).join('')}</div>` : ''}
  ${muts.length ? `<div class="unlock grow">New on Maw: ${muts.map((p) => `${PART_NAMES[p]} ${ROMAN[m1[p]]}`).join(', ')}</div>` : ''}
  ${got.map((id) => `<div class="drop">${icon('gear', id)}<span>New gear<b>${esc(E.GEAR[id].name)}</b></span></div>`).join('')}
  ${unlocked ? `<div class="unlock">Unlocked: <b>${esc(unlocked.name)}</b></div>` : ''}
  <div class="end-btns">
    <button class="mid-btn ghost" data-act="to-gear">Gear</button>
    <button class="big-btn" data-act="${unlocked ? 'next' : 'again'}"><span>${unlocked ? 'Next island' : 'Again'}</span></button>
  </div>
  <button class="text-btn" data-act="home">Islands</button>
</div>`;
    els.overlay.hidden = false;
    els.boss.hidden = true;
    stick.id = null;
    els.stick.hidden = true;
}

function pause() {
    if (!run || run.over || paused) return;
    paused = true;
    els.overlay.innerHTML = `<div class="end paused">
  <h2>Paused</h2>
  <p>${esc(E.ISLANDS[store.island].name)} · ${fmtTime(run.time)} in, ${food} eaten</p>
  <button class="big-btn" data-act="resume"><span>Resume</span></button>
  <div class="end-btns"><button class="mid-btn ghost" data-act="rules">Rules</button><button class="mid-btn warn" data-act="quit">Give up</button></div>
  <p class="note">Giving up keeps what Maw ate and the coins.</p>
</div>`;
    els.overlay.hidden = false;
    stick.id = null;
    els.stick.hidden = true;
    input.x = input.z = 0;
}

function resume() {
    if (!run || !paused) return;
    paused = false;
    els.overlay.hidden = true;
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
    if (!dead && !moved) { moved = true; els.hint.classList.remove('show'); }
});
const release = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = null; stick.x = stick.z = 0;
    els.stick.hidden = true;
};
els.run.addEventListener('pointerup', release);
els.run.addEventListener('pointercancel', release);

const KEYMAP = {KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r'};
addEventListener('keydown', (e) => {
    // A held key repeats: it may keep moving Maw, but never flips pause again.
    if (e.repeat && !KEYMAP[e.code]) return;
    if (e.key === 'Escape') {
        if (!els.sheet.hidden) closeSheet();
        else if (screen === 'run' && run && !run.over) (paused ? resume() : pause());
        return;
    }
    if (screen === 'run' && KEYMAP[e.code]) {
        keys.add(KEYMAP[e.code]);
        if (!moved) { moved = true; els.hint.classList.remove('show'); }
        e.preventDefault();
    }
    if (screen === 'run' && e.code === 'KeyP') (paused ? resume() : pause());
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

// --- sheets, toasts, buttons ---------------------------------------------------------------------

function rulesHtml() {
    const kinds = Object.keys(E.MONSTERS).filter((k) => !E.MONSTERS[k].boss);
    return `<h2>How Hookmaw works</h2>
<p>You only move: drag anywhere on the screen, or use WASD or the arrow keys. Maw fights on its own.</p>
<p>The hook flies at the nearest monster in reach, bites in and reels it to Maw, and Maw chomps. A monster that dies in Maw's mouth is eaten. The gear you carry swings, throws and pulses on its own too.</p>
<h3>Eating</h3>
<p>Every monster Maw eats makes it a little stronger for good, in the stat that monster feeds. Eat enough of one kind and Maw grows a mutation you can see.</p>
<div class="legend">${kinds.map((k) => `<div>${icon('monster', k)}<p><b>${esc(E.MONSTERS[k].name)}</b> feeds ${esc(statName(E.MONSTERS[k].feeds))}</p></div>`).join('')}</div>
<h3>Islands</h3>
<p>Survive the waves until the timer runs out, then the island's boss comes. Beat it to clear the island and open the next. A boss drops new gear the first time it falls.</p>
<p>If Maw goes down the run ends, but everything eaten and every coin is kept. Cleared islands can be played again for coins and food.</p>
<h3>Gear</h3>
<p>The hook is always on. Pick up to three more to carry, buy new gear in the shop and level each piece up to ${MAX_LEVEL} with coins.</p>`;
}

function openSheet(html) {
    els.sheetBody.innerHTML = html;
    els.sheet.classList.remove('closing');
    els.sheet.hidden = false;
    els.sheet.querySelector('.sheet-close').focus();
}
function closeSheet() {
    if (els.sheet.hidden || els.sheet.classList.contains('closing')) return;
    els.sheet.classList.add('closing');
    setTimeout(() => { els.sheet.hidden = true; els.sheet.classList.remove('closing'); }, 280);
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
        case 'play':
            if (!store.toured) { store.toured = true; save(); }
            startRun();
            break;
        case 'gear': show('gear'); break;
        case 'home': if (screen === 'run') leaveRun('home'); else show('home'); break;
        case 'rules': openSheet(rulesHtml()); break;
        case 'close-sheet': closeSheet(); break;
        case 'pause': pause(); break;
        case 'resume': resume(); break;
        case 'quit': quit(); break;
        case 'again': startRun(); break;
        case 'next': store.island = store.reached; save(); startRun(); break;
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

addEventListener('resize', () => { if (renderer) { renderer.resize(); if (screen === 'run') aimCoins(); } });

show('home');
if (!store.toured && !store.runs) openSheet(rulesHtml());
