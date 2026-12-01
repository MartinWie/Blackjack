// Quillby renderer: rooms, Quillby, critters, bullets, quills, effects and the gear preview,
// in one WebGL context. quill.js drives it: consume(run.events, run) after every step,
// frame(run, alpha, dt) every animation frame (run null: the room idles behind the menus).
// The camera looks toward -Z: screen right is +X, screen down is +Z.
import * as THREE from 'three';
import * as Models from './quill-models.js';

const TAU = Math.PI * 2;
const TILT = 60 * Math.PI / 180;
const FOV = 30;
const PR_STEPS = [2, 1.5, 1.25, 1, 0.8];
const WT = 1;              // wall thickness, outside the grid
const PATH = 8;            // garden path between two rooms
const SCROLL_T = 1.15;     // seconds to scroll to the next room
const MIN_PPM = 24;        // below this many CSS px per metre the camera follows instead of fitting
const TOP_FRAC = 0.1, BOT_FRAC = 0.03;  // screen kept free for the HUD (top) and the thumb (bottom)
const BULLET_Y = 0.48, SHOT_Y = 0.5;
const HERO_LOOK = 1.65;     // Quillby drawn larger than his body (bullets judge a smaller one anyway), so his face reads on a phone
// Critters drawn larger than their hit radius for the same reason; bosses are big already.
const ENEMY_LOOK = 1.35, MINI_LOOK = 1.2, BOSS_LOOK = 1.05;

// Per chapter: floor and wall style, light, motes, which prop kinds stand for obstacles.
const STYLES = [
    {floor: 'grass', wall: 'stone', floorCol: 0x8cc152, wallCol: 0xb2a48c, waterCol: 0x4fb0dc, accent: 0xffd84a, wood: 0x9a6a3e, out: 0x5e9a3a,
        sun: 0xfff1d6, sunI: 2.2, sky: 0xfff8ea, gnd: 0x5a7040, hemiI: 1.35, bg: 0x4c7a30, motes: 'pollen', mote: 0xfff6c8,
        outside: ['bramble', 'tuft', 'daisy', 'clover', 'stone', 'pebbles']},
    {floor: 'soil', wall: 'roots', floorCol: 0x6a5240, wallCol: 0x6e5444, waterCol: 0x3e7aa8, accent: 0x8affd8, wood: 0x7a5236, out: 0x3e3046,
        sun: 0xd8c8ff, sunI: 1.6, sky: 0xc8bce8, gnd: 0x3a2c40, hemiI: 1.6, bg: 0x2a2236, motes: 'spores', mote: 0x9affd8,
        outside: ['toadstools', 'glowcap', 'fern', 'spores', 'capstone', 'hollowlog']},
    {floor: 'mud', wall: 'stakes', floorCol: 0x8a7a50, wallCol: 0x7a6040, waterCol: 0x3a96aa, accent: 0xc4e870, wood: 0x84603a, out: 0x5a6a3a,
        sun: 0xfff0d0, sunI: 2.1, sky: 0xe8f4e0, gnd: 0x4a5034, hemiI: 1.4, bg: 0x40562e, motes: 'flies', mote: 0xd8ffb0,
        outside: ['reeds', 'cattail', 'mossrock', 'stump', 'driftwood', 'reeds']},
    {floor: 'tiles', wall: 'brick', floorCol: 0xd6b48e, wallCol: 0xc0745a, waterCol: 0x5ab8d0, accent: 0xff8a5a, wood: 0xf0ece0, out: 0x8a7a64,
        sun: 0xfffaf0, sunI: 2.3, sky: 0xf0faff, gnd: 0x7a6a58, hemiI: 1.35, bg: 0x6a6050, motes: 'dust', mote: 0xfff8e0,
        outside: ['pot', 'pottedshrub', 'potlet', 'planter', 'leaves', 'trowel']},
    {floor: 'planks', wall: 'beams', floorCol: 0x96704c, wallCol: 0x5e4632, waterCol: 0x4a72a8, accent: 0xc8d8ff, wood: 0x6a4a30, out: 0x3c2e26,
        sun: 0xb8ccff, sunI: 1.7, sky: 0xaabce8, gnd: 0x3a2c24, hemiI: 1.55, bg: 0x1e1a24, motes: 'dust', mote: 0xd8e4ff,
        outside: ['crate', 'books', 'trunk', 'cobweb', 'candle', 'spool']},
];

// How each enemy shot kind is drawn: colour and shape (0 round, 1 web, 2 bubble, 3 star, 4 thorn).
// Colours avoid every chapter floor (no greens or browns); the dark rim and white core do the rest.
const BULLET_LOOK = {
    slime: [0xff4fb4, 0], blob: [0xff4fb4, 0], web: [0xf4eeff, 1], bubble: [0x46e6ff, 2], dust: [0xd884ff, 0],
    thorn: [0xff3a5e, 4], sting: [0xffb020, 4], spark: [0xffe04a, 3], ember: [0xffe04a, 3], clod: [0xff8a24, 0], shear: [0xff3a5e, 4],
    moon: [0xbfd0ff, 2], orb: [0xff4060, 0],
};
const ELEMENT_COL = {fire: 0xff8a2a, frost: 0x8fe4ff, poison: 0x9cff3a, bolt: 0xfff27a};
const SHOT_KINDS = {quills: 'quill', burr: 'burr', acorn: 'acorn', leaf: 'leaf', orbit: 'leaf', seed: 'seed'};
const GLYPHS = '0123456789+-!ABCDEFGHIJKLMNOPQRSTUVWXYZ ';

// ---------------------------------------------------------------- small helpers

function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = t => t * t * (3 - 2 * t);
function lerpAngle(a, b, t) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    return a + d * t;
}
const damp = (cur, target, rate, dt) => target + (cur - target) * Math.exp(-rate * dt);
const engine = () => globalThis.QuillEngine;
const roomW = () => engine()?.ROOM_W ?? 11;
const roomH = () => engine()?.ROOM_H ?? 17;
const gateW = () => (engine()?.GATE_HALF ?? 1.5) * 2;
const tick = () => engine()?.TICK ?? 1 / 30;
const css = c => '#' + c.getHexString();

// Writes T(x,y,z)·Ry(a)·S(s) into a column-major array.
function writeTRS(arr, o, x, y, z, a, s) {
    const c = Math.cos(a) * s, n = Math.sin(a) * s;
    arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -n; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = n; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}
// Uploads the first n items; one range object per attribute, reused (addUpdateRange allocates).
function upload(attr, n) {
    const r = attr.qlRange || (attr.qlRange = {start: 0, count: 0});
    r.count = n * attr.itemSize;
    attr.updateRanges.length = 0;
    attr.updateRanges.push(r);
    attr.needsUpdate = true;
}
function writeZero(arr, o) { for (let k = 0; k < 16; k++) arr[o + k] = 0; }
function dynAttr(cap, size) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
}

function call(fn, ...args) {
    if (typeof fn !== 'function') return null;
    try { return fn(...args) || null; } catch (e) { console.warn('quill-render:', e); return null; }
}
const OK_KIND = new Map();
// The first kind the models know; unknown kinds are remembered so they are not retried.
function firstOf(make, kinds, list, ...args) {
    for (const k of kinds) {
        if (OK_KIND.get(make.name + k) === false) continue;
        if (list && !list.includes(k)) { OK_KIND.set(make.name + k, false); continue; }
        let o = null;
        try { o = make(k, ...args); } catch (_) { o = null; }
        OK_KIND.set(make.name + k, !!o);
        if (o) return o;
    }
    return null;
}
const propOf = (kinds, r, ch) => typeof Models.createProp === 'function' ? firstOf(Models.createProp, kinds, Models.PROP_KINDS, r, ch) : null;
const shotOf = (kinds, element) => typeof Models.createShot === 'function' ? firstOf(Models.createShot, kinds, Models.SHOT_KINDS, element || undefined) : null;

// Per-instance flash and a status tint through an `fx` attribute:
// x flash (white), y unused, z tint amount, w tint (0 warn, 1 frost, 2 poison, 3 fire).
const FX_CACHE = new Map();
const TINT_GLSL = 'vec3 qTint(float k){ return k < 0.5 ? vec3(1.0,0.32,0.12) : k < 1.5 ? vec3(0.35,0.7,1.0) : k < 2.5 ? vec3(0.5,1.0,0.25) : vec3(1.0,0.5,0.08); }\n';
function fxMaterial(src) {
    let m = FX_CACHE.get(src);
    if (m) return m;
    m = src.clone();
    FX_CACHE.set(src, m);
    m.onBeforeCompile = sh => {
        sh.vertexShader = 'attribute vec4 fx;\nvarying vec4 vFx;\n' +
            sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = fx;');
        let f = 'varying vec4 vFx;\n' + TINT_GLSL + sh.fragmentShader.replace('#include <color_fragment>',
            '#include <color_fragment>\nvec3 qtc = qTint(vFx.w);\ndiffuseColor.rgb = mix(diffuseColor.rgb, qtc, vFx.z * 0.55);' +
            '\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.97, 0.92), vFx.x * 0.7);');
        f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.45) * vFx.x + qtc * vFx.z * 0.4;');
        sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'qlfx' + (src.customProgramCacheKey ? src.customProgramCacheKey() : '');
    return m;
}
function addFx(geo, cap) {
    const a = dynAttr(cap, 4);
    geo.setAttribute('fx', a);
    return a;
}

// Hero materials share one uniform: rgb tint, a strength.
function heroMaterial(src, uni) {
    const m = src.clone();
    m.onBeforeCompile = sh => {
        sh.uniforms.uHeroFx = uni;
        let f = 'uniform vec4 uHeroFx;\n' + sh.fragmentShader.replace('#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uHeroFx.rgb, uHeroFx.a);');
        f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHeroFx.rgb * uHeroFx.a * 0.5;');
        sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'qlhero';
    m.userData.qlHero = true;
    return m;
}

// ---------------------------------------------------------------- textures

function canvas2d(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return [c, c.getContext('2d')];
}
function blobTexture() {
    const [c, g] = canvas2d(64, 64);
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.65)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
// The ring under Quillby, with a notch where he faces (+Z of the texture is down).
function heroRingTexture() {
    const [c, g] = canvas2d(128, 128);
    g.translate(64, 64);
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 6;
    g.beginPath(); g.arc(0, 0, 50, 0.5 + Math.PI / 2, Math.PI / 2 - 0.5 + TAU); g.stroke();
    g.fillStyle = 'rgba(255,255,255,1)';
    g.beginPath(); g.moveTo(0, 63); g.lineTo(-13, 46); g.lineTo(13, 46); g.closePath(); g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
}
// Chevrons pointing -Z, for the open gate and charge lanes.
function chevronTexture() {
    const [c, g] = canvas2d(64, 128);
    g.strokeStyle = '#fff';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < 2; i++) {
        const y = 28 + i * 56;
        g.beginPath(); g.moveTo(10, y + 22); g.lineTo(32, y); g.lineTo(54, y + 22); g.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapT = THREE.RepeatWrapping;
    return t;
}

// One metre of a charge lane: a red band, soft at the sides, with a chevron pointing ahead.
function laneTexture() {
    const [c, g] = canvas2d(64, 64);
    const gr = g.createLinearGradient(0, 0, 64, 0);
    gr.addColorStop(0, 'rgba(255,40,30,0)');
    gr.addColorStop(0.2, 'rgba(255,40,30,0.32)');
    gr.addColorStop(0.8, 'rgba(255,40,30,0.32)');
    gr.addColorStop(1, 'rgba(255,40,30,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(120,10,10,0.8)';
    g.lineWidth = 12;
    g.beginPath(); g.moveTo(14, 44); g.lineTo(32, 22); g.lineTo(50, 44); g.stroke();
    g.strokeStyle = 'rgba(255,170,140,1)';
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(14, 44); g.lineTo(32, 22); g.lineTo(50, 44); g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapT = THREE.RepeatWrapping;
    return t;
}

function boxBlur(src, w, h, r) {
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let s = 0, n = 0;
            for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
            tmp[y * w + x] = s / n;
        }
    }
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let s = 0, n = 0;
            for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
            out[y * w + x] = s / n;
        }
    }
    return out;
}

// Water as a soft mask (8 px per metre, blurred twice): rounded pools from square cells.
function waterMask(grid, W, H) {
    const S = 8, w = W * S, h = H * S;
    let m = new Float32Array(w * h);
    let any = false;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        if (grid[j * W + i] !== 3) continue;
        any = true;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) m[(j * S + y) * w + i * S + x] = 1;
    }
    if (!any) return null;
    m = boxBlur(boxBlur(m, w, h, 3), w, h, 2);
    return {data: m, w, h, S};
}

// A chapter's floor pattern with the shade at the foot of the walls; rooms copy it.
function paintFloor(st, pal, W, H, seed, ppm) {
    const [c, g] = canvas2d(W * ppm, H * ppm);
    const r = rng(seed);
    const base = new THREE.Color(pal.floor ?? st.floorCol);
    const tmp = new THREE.Color();
    const shade = (k, l = 0) => css(tmp.copy(base).multiplyScalar(k).offsetHSL(0, 0, l));
    const PX = ppm;
    g.fillStyle = css(base);
    g.fillRect(0, 0, c.width, c.height);
    const blot = (x, y, rad, color, a) => {
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        gr.addColorStop(0, color.replace('A', a));
        gr.addColorStop(1, color.replace('A', 0));
        g.fillStyle = gr;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    };
    const rgbaOf = (k, l = 0) => { tmp.copy(base).multiplyScalar(k).offsetHSL(0, 0, l); return `rgba(${tmp.r * 255 | 0},${tmp.g * 255 | 0},${tmp.b * 255 | 0},A)`; };

    if (st.floor === 'grass') {
        // A lawn mowed in squares, soft patches, blades and a few clover flowers.
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            if ((i + j) & 1) { g.fillStyle = shade(1, 0.022); g.fillRect(i * PX, j * PX, PX, PX); }
        }
        for (let k = 0; k < 26; k++) blot(r() * c.width, r() * c.height, (0.8 + r() * 1.8) * PX, r() < 0.5 ? rgbaOf(0.86) : rgbaOf(1.08, 0.02), 0.5);
        g.lineCap = 'round';
        for (let k = 0; k < W * H * 26; k++) {
            const x = r() * c.width, y = r() * c.height, l = (0.05 + r() * 0.07) * PX;
            g.strokeStyle = r() < 0.5 ? shade(0.82) : shade(1.1, 0.04);
            g.lineWidth = 1 + r() * 1.2;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * l * 0.6, y - l); g.stroke();
        }
        for (let k = 0; k < W * H * 0.16; k++) {
            const x = r() * c.width, y = r() * c.height;
            g.fillStyle = r() < 0.7 ? '#fffbea' : '#ffd8ec';
            for (let p = 0; p < 4; p++) { g.beginPath(); g.arc(x + Math.cos(p * 1.57) * 2.2, y + Math.sin(p * 1.57) * 2.2, 1.9, 0, TAU); g.fill(); }
            g.fillStyle = '#ffd23a';
            g.beginPath(); g.arc(x, y, 1.4, 0, TAU); g.fill();
        }
    } else if (st.floor === 'soil') {
        for (let k = 0; k < 30; k++) blot(r() * c.width, r() * c.height, (0.8 + r() * 2) * PX, r() < 0.5 ? rgbaOf(0.82) : rgbaOf(1.12), 0.5);
        // Moss patches.
        for (let k = 0; k < 7; k++) blot(r() * c.width, r() * c.height, (0.6 + r() * 1.2) * PX, 'rgba(70,128,84,A)', 0.4);
        for (let k = 0; k < W * H * 10; k++) {
            g.fillStyle = r() < 0.5 ? shade(0.84) : shade(1.12, 0.02);
            g.fillRect(r() * c.width, r() * c.height, 1 + r() * 2.5, 1 + r() * 2);
        }
        for (let k = 0; k < W * H * 0.15; k++) {
            const x = r() * c.width, y = r() * c.height;
            blot(x, y, 4, 'rgba(150,255,220,A)', 0.55);
            g.fillStyle = '#d8fff0'; g.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
        }
    } else if (st.floor === 'mud') {
        for (let k = 0; k < 34; k++) blot(r() * c.width, r() * c.height, (0.7 + r() * 2) * PX, r() < 0.55 ? rgbaOf(0.78) : rgbaOf(1.1, 0.03), 0.55);
        g.lineCap = 'round';
        for (let k = 0; k < W * H * 1.2; k++) {
            let x = r() * c.width, y = r() * c.height;
            g.strokeStyle = shade(0.72);
            g.lineWidth = 1.2;
            g.beginPath(); g.moveTo(x, y);
            for (let s = 0; s < 3; s++) { x += (r() - 0.5) * 0.3 * PX; y += (r() - 0.5) * 0.3 * PX; g.lineTo(x, y); }
            g.stroke();
        }
        for (let k = 0; k < W * H * 2; k++) {
            const x = r() * c.width, y = r() * c.height, s = 1.5 + r() * 2.5;
            g.fillStyle = shade(0.68); g.beginPath(); g.ellipse(x + 1, y + 1, s, s * 0.8, 0, 0, TAU); g.fill();
            g.fillStyle = shade(1.28, 0.06); g.beginPath(); g.ellipse(x, y, s, s * 0.8, 0, 0, TAU); g.fill();
        }
        for (let k = 0; k < W * H * 8; k++) {
            g.strokeStyle = r() < 0.5 ? 'rgba(110,140,60,0.8)' : 'rgba(150,170,80,0.8)';
            const x = r() * c.width, y = r() * c.height;
            g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - 4 - r() * 3); g.stroke();
        }
    } else if (st.floor === 'tiles') {
        // Terracotta tiles, 1 m, each a little different; grout, cracks and moss in the joints.
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const k = 0.9 + r() * 0.16;
            g.fillStyle = shade(k);
            g.fillRect(i * PX, j * PX, PX, PX);
            const gr = g.createLinearGradient(i * PX, j * PX, (i + 1) * PX, (j + 1) * PX);
            gr.addColorStop(0, 'rgba(255,255,255,0.10)');
            gr.addColorStop(1, 'rgba(0,0,0,0.08)');
            g.fillStyle = gr;
            g.fillRect(i * PX, j * PX, PX, PX);
            if (r() < 0.12) {
                g.strokeStyle = shade(0.66); g.lineWidth = 1.2;
                let x = (i + 0.2 + r() * 0.6) * PX, y = j * PX + 2;
                g.beginPath(); g.moveTo(x, y);
                for (let s = 0; s < 4; s++) { x += (r() - 0.5) * 0.25 * PX; y += 0.22 * PX; g.lineTo(x, y); }
                g.stroke();
            }
        }
        g.fillStyle = shade(0.62);
        for (let j = 0; j <= H; j++) g.fillRect(0, j * PX - 1.5, c.width, 3);
        for (let i = 0; i <= W; i++) g.fillRect(i * PX - 1.5, 0, 3, c.height);
        for (let k = 0; k < W * H * 0.6; k++) {
            const i = (r() * (W + 1)) | 0, j = (r() * (H + 1)) | 0;
            blot(i * PX, j * PX, 0.12 * PX, 'rgba(110,150,70,A)', 0.8);
        }
    } else {
        // Floorboards along Z, seams staggered, nails, grain, and two patches of moonlight.
        const bw = PX / 2;
        for (let b = 0; b * bw < c.width; b++) {
            let y = -r() * PX * 3;
            while (y < c.height) {
                const len = (2 + r() * 3) * PX, k = 0.86 + r() * 0.22;
                g.fillStyle = shade(k);
                g.fillRect(b * bw, y, bw, len);
                g.strokeStyle = shade(k * 0.88);
                g.lineWidth = 1;
                for (let s = 0; s < 3; s++) {
                    const x = b * bw + (0.2 + r() * 0.6) * bw;
                    g.beginPath(); g.moveTo(x, y + 2); g.bezierCurveTo(x + 3, y + len * 0.3, x - 3, y + len * 0.6, x + 1, y + len - 2); g.stroke();
                }
                g.fillStyle = shade(0.55);
                g.fillRect(b * bw, y, bw, 2);
                g.fillStyle = shade(0.5);
                g.fillRect(b * bw + 4, y + 5, 2, 2); g.fillRect(b * bw + bw - 6, y + 5, 2, 2);
                y += len;
            }
            g.fillStyle = shade(0.58);
            g.fillRect(b * bw - 1, 0, 2, c.height);
        }
        for (let w = 0; w < 2; w++) {
            const cx = (0.28 + w * 0.44) * c.width, cy = (0.3 + w * 0.32) * c.height, ww = 2.6 * PX, hh = 2.2 * PX;
            g.save(); g.translate(cx, cy); g.transform(1, 0, -0.35, 1, 0, 0);
            g.fillStyle = 'rgba(190,210,255,0.16)';
            g.fillRect(-ww / 2, -hh / 2, ww, hh);
            g.fillStyle = 'rgba(190,210,255,0.14)';
            for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.fillRect(x < 0 ? -ww / 2 + 4 : 4, y < 0 ? -hh / 2 + 4 : 4, ww / 2 - 8, hh / 2 - 8);
            g.restore();
        }
    }

    // Soft shade at the foot of the walls.
    const edge = 0.7 * PX;
    const lin = (x0, y0, x1, y1, a) => {
        const gr = g.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, `rgba(20,12,8,${a})`);
        gr.addColorStop(1, 'rgba(20,12,8,0)');
        g.fillStyle = gr;
    };
    lin(0, 0, 0, edge * 1.4, 0.42); g.fillRect(0, 0, c.width, edge * 1.4);
    lin(0, c.height, 0, c.height - edge, 0.28); g.fillRect(0, c.height - edge, c.width, edge);
    lin(0, 0, edge, 0, 0.36); g.fillRect(0, 0, edge, c.height);
    lin(c.width, 0, c.width - edge, 0, 0.36); g.fillRect(c.width - edge, 0, edge, c.height);
    return c;
}

// One room's floor: the chapter's paint, wet banks round the pools, shade under obstacles.
function floorFor(base, grid, W, H) {
    const [c, g] = canvas2d(base.width, base.height);
    const PX = base.width / W;
    g.drawImage(base, 0, 0);
    const blot = (x, y, r0, r1, col) => {
        const gr = g.createRadialGradient(x, y, r0, x, y, r1);
        gr.addColorStop(0, col);
        gr.addColorStop(1, 'rgba(16,10,6,0)');
        g.fillStyle = gr;
        g.fillRect(x - r1, y - r1, r1 * 2, r1 * 2);
    };
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const v = grid[j * W + i];
        // Contact shade a little toward the back right (the sun is front left).
        if (v === 1 || v === 2) blot((i + 0.6) * PX, (j + 0.42) * PX, 0.1 * PX, 0.85 * PX, 'rgba(16,10,6,0.5)');
        else if (v === 3) blot((i + 0.5) * PX, (j + 0.5) * PX, 0.3 * PX, 1.05 * PX, 'rgba(28,18,8,0.4)');
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
}

// A repeating 4 m tile for the ground outside the walls.
function paintOutside(st, pal) {
    const N = 256, [c, g] = canvas2d(N, N);
    const r = rng(hashStr(st.floor + 'out'));
    const base = new THREE.Color(st.out);
    if (pal.floor !== undefined && st.floor !== 'planks') base.lerp(new THREE.Color(pal.floor), 0.35).multiplyScalar(0.82);
    const tmp = new THREE.Color();
    const shade = (k, l = 0) => css(tmp.copy(base).multiplyScalar(k).offsetHSL(0, 0, l));
    g.fillStyle = css(base);
    g.fillRect(0, 0, N, N);
    // Wrapped blots so the tile repeats without seams.
    const blot = (x, y, rad, col, a) => {
        for (let ox = -N; ox <= N; ox += N) for (let oy = -N; oy <= N; oy += N) {
            const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
            gr.addColorStop(0, col.replace('A', a));
            gr.addColorStop(1, col.replace('A', 0));
            g.fillStyle = gr;
            g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
        }
    };
    const rgba = (k, l = 0) => { tmp.copy(base).multiplyScalar(k).offsetHSL(0, 0, l); return `rgba(${tmp.r * 255 | 0},${tmp.g * 255 | 0},${tmp.b * 255 | 0},A)`; };
    for (let k = 0; k < 14; k++) blot(r() * N, r() * N, 30 + r() * 50, r() < 0.5 ? rgba(0.8) : rgba(1.15, 0.02), 0.6);
    if (st.floor === 'planks') {
        for (let b = 0; b < 8; b++) { g.fillStyle = shade(0.8 + r() * 0.2); g.fillRect(b * 32, 0, 32, N); g.fillStyle = shade(0.5); g.fillRect(b * 32, 0, 2, N); }
    } else if (st.floor === 'tiles') {
        for (let k = 0; k < 900; k++) { g.fillStyle = r() < 0.5 ? shade(0.75) : shade(1.25, 0.05); const x = r() * N, y = r() * N; g.beginPath(); g.arc(x, y, 1 + r() * 2.2, 0, TAU); g.fill(); }
    } else {
        g.lineCap = 'round';
        for (let k = 0; k < 1800; k++) {
            const x = r() * N, y = r() * N, l = 4 + r() * 6;
            g.strokeStyle = r() < 0.5 ? shade(0.9) : shade(1.07, 0.015);
            g.lineWidth = 1 + r() * 0.6;
            g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 4, y - l); g.stroke();
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
}

// The garden path between rooms: stepping stones, boards or tiles, alpha at the edges.
function paintPath(st) {
    const [c, g] = canvas2d(128, 256);
    const r = rng(hashStr(st.floor + 'path'));
    const wide = st.floor === 'tiles' || st.floor === 'planks';
    if (wide) {
        g.fillStyle = st.floor === 'tiles' ? '#b89878' : '#7a5a3e';
        g.fillRect(14, 0, 100, 256);
        for (let y = 0; y < 256; y += st.floor === 'tiles' ? 32 : 46) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(14, y, 100, 3); }
    } else {
        const gr = g.createLinearGradient(0, 0, 128, 0);
        gr.addColorStop(0, 'rgba(150,120,80,0)');
        gr.addColorStop(0.25, 'rgba(150,120,80,0.7)');
        gr.addColorStop(0.75, 'rgba(150,120,80,0.7)');
        gr.addColorStop(1, 'rgba(150,120,80,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, 128, 256);
        for (let y = 16; y < 256; y += 48) {
            for (const x of [44, 84]) {
                const xx = x + (r() - 0.5) * 10, yy = y + (x > 60 ? 24 : 0) + (r() - 0.5) * 6;
                g.fillStyle = 'rgba(40,30,20,0.35)';
                g.beginPath(); g.ellipse(xx + 2, yy + 3, 17, 13, r(), 0, TAU); g.fill();
                g.fillStyle = '#d8ccb4';
                g.beginPath(); g.ellipse(xx, yy, 17, 13, r(), 0, TAU); g.fill();
                g.fillStyle = 'rgba(255,255,255,0.35)';
                g.beginPath(); g.ellipse(xx - 4, yy - 3, 8, 5, 0, 0, TAU); g.fill();
            }
        }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapT = THREE.RepeatWrapping;
    return t;
}

// ---------------------------------------------------------------- geometry kits

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// Coloured primitives baked into one flat-shaded geometry.
class Kit {
    constructor() { this.p = []; this.c = []; }
    add(geo, color, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
        _e.set(rx, ry, rz);
        _q.setFromEuler(_e);
        _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
        const g = geo.index ? geo.toNonIndexed() : geo;
        const pos = g.attributes.position;
        _c.set(color);
        for (let i = 0; i < pos.count; i++) {
            _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
            this.p.push(_v.x, _v.y, _v.z);
            this.c.push(_c.r, _c.g, _c.b);
        }
        if (g !== geo) g.dispose();
        return this;
    }
    build() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
        g.computeVertexNormals();
        g.computeBoundingSphere();
        return g;
    }
    get empty() { return this.p.length === 0; }
}

// Bakes every mesh under items into one geometry per material.
function mergeByMaterial(items) {
    const groups = new Map();
    for (const it of items) {
        let list = groups.get(it.material);
        if (!list) groups.set(it.material, list = []);
        list.push(it);
    }
    const out = [];
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const [material, list] of groups) {
        let count = 0, hasColor = false, hasUv = false;
        for (const it of list) {
            const g = it.geometry;
            count += g.index ? g.index.count : g.attributes.position.count;
            if (g.attributes.color) hasColor = true;
            if (g.attributes.uv) hasUv = true;
        }
        const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = hasColor ? new Float32Array(count * 3) : null;
        const uv = hasUv ? new Float32Array(count * 2) : null;
        let o = 0;
        for (const it of list) {
            const g = it.geometry, idx = g.index, p = g.attributes.position;
            let n = g.attributes.normal;
            if (!n) { const c = g.clone(); c.computeVertexNormals(); n = c.attributes.normal; }
            const cl = g.attributes.color, tu = g.attributes.uv;
            nm.getNormalMatrix(it.matrix);
            const k = idx ? idx.count : p.count;
            for (let i = 0; i < k; i++) {
                const vi = idx ? idx.getX(i) : i;
                v.fromBufferAttribute(p, vi).applyMatrix4(it.matrix);
                pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
                v.fromBufferAttribute(n, vi).applyMatrix3(nm).normalize();
                nor[o * 3] = v.x; nor[o * 3 + 1] = v.y; nor[o * 3 + 2] = v.z;
                if (col) {
                    if (cl) { col[o * 3] = cl.getX(vi); col[o * 3 + 1] = cl.getY(vi); col[o * 3 + 2] = cl.getZ(vi); }
                    else col[o * 3] = col[o * 3 + 1] = col[o * 3 + 2] = 1;
                }
                if (uv && tu) { uv[o * 2] = tu.getX(vi); uv[o * 2 + 1] = tu.getY(vi); }
                o++;
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        geo.computeBoundingSphere();
        out.push(new THREE.Mesh(geo, material));
    }
    return out;
}

function meshItems(root) {
    root.updateMatrixWorld(true);
    const items = [];
    root.traverse(o => {
        if (o.isMesh && o.visible && o.geometry) {
            items.push({geometry: o.geometry, material: Array.isArray(o.material) ? o.material[0] : o.material, matrix: o.matrixWorld.clone()});
        }
    });
    return items;
}

// ---------------------------------------------------------------- instanced batches

// One InstancedMesh per part, all sharing instance order; each instance carries `fx`.
// Subclasses fill `parts` ({geometry, material}) and call build(cap).
class PartBatch {
    constructor(scene) { this.scene = scene; this.n = 0; this.cap = 0; this.parts = []; this.meshes = []; }
    build(cap) {
        for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
        this.meshes = [];
        this.cap = cap;
        for (const p of this.parts) {
            const g = p.geometry.clone();
            addFx(g, cap);
            const im = new THREE.InstancedMesh(g, p.material, cap);
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            im.frustumCulled = false;
            im.count = 0;
            this.meshes.push(im);
            this.scene.add(im);
        }
    }
    begin() { this.n = 0; }
    // Index of the next instance, doubling the buffers when full (-1 past 4096).
    next() {
        if (this.n >= this.cap) {
            if (this.cap >= 4096) return -1;
            const keep = this.meshes.map(im => [im.instanceMatrix.array.slice(0, this.n * 16), im.geometry.attributes.fx.array.slice(0, this.n * 4)]);
            this.build(this.cap * 2);
            this.meshes.forEach((im, i) => { im.instanceMatrix.array.set(keep[i][0]); im.geometry.attributes.fx.array.set(keep[i][1]); });
        }
        return this.n++;
    }
    end() {
        for (const im of this.meshes) {
            im.count = this.n;
            im.visible = this.n > 0;
            if (this.n) { upload(im.instanceMatrix, this.n); upload(im.geometry.attributes.fx, this.n); }
        }
    }
    dispose() {
        for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
        this.meshes = [];
    }
}

// A template's meshes baked to its root (quills, coins, sparks), placed by one matrix.
class TemplateBatch extends PartBatch {
    constructor(scene, root, cap) {
        super(scene);
        const box = new THREE.Box3();
        for (const it of meshItems(root)) {
            const g = it.geometry.clone();
            g.applyMatrix4(it.matrix);
            g.computeBoundingBox();
            box.union(g.boundingBox);
            this.parts.push({geometry: g, material: fxMaterial(it.material)});
        }
        this.radius = Math.max(0.05, Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)));
        this.extent = Math.max(0.05, this.radius, Math.abs(box.min.y), Math.abs(box.max.y));
        this.build(cap);
    }
    add(m, flash) {
        const i = this.next();
        if (i < 0) return;
        for (let k = 0; k < this.meshes.length; k++) {
            const im = this.meshes[k];
            m.toArray(im.instanceMatrix.array, i * 16);
            const fx = im.geometry.attributes.fx.array;
            fx[i * 4] = flash; fx[i * 4 + 1] = 1; fx[i * 4 + 2] = 0; fx[i * 4 + 3] = 0;
        }
    }
    dispose() {
        super.dispose();
        for (const p of this.parts) p.geometry.dispose();
    }
}

// A critter rig: each instance is posed through the shared rig, then each part's
// root-relative matrix is placed in the world.
class RigBatch extends PartBatch {
    constructor(scene, kind, cap) {
        super(scene);
        this.kind = kind;
        this.rig = Models.createRig(kind);
        this.scale = (this.rig.scale || 1) * (this.rig.boss ? BOSS_LOOK : this.rig.mini ? MINI_LOOK : ENEMY_LOOK);
        this.boss = !!this.rig.boss;
        this.height = this.rig.height || 1.2;
        this.flyer = !!this.rig.flyer;
        this.parts = this.rig.parts.map(p => ({node: p.node, matrix: p.matrix || p.node.matrixWorld, geometry: p.geometry, material: fxMaterial(p.material)}));
        // Body colour for kill bursts: the biggest part's average colour.
        this.color = new THREE.Color(0xffffff);
        let best = -1;
        for (const p of this.rig.parts) {
            if (!p.geometry.boundingSphere) p.geometry.computeBoundingSphere();
            const r = p.geometry.boundingSphere ? p.geometry.boundingSphere.radius : 0;
            if (r <= best) continue;
            best = r;
            const c = p.geometry.attributes.color;
            if (c && p.material.vertexColors) {
                let rr = 0, gg = 0, bb = 0;
                for (let i = 0; i < c.count; i++) { rr += c.getX(i); gg += c.getY(i); bb += c.getZ(i); }
                this.color.setRGB(rr / c.count, gg / c.count, bb / c.count);
                if (p.material.color) this.color.multiply(p.material.color);
            } else if (p.material.color) this.color.copy(p.material.color);
        }
        this.build(cap);
    }
    // The rig is already posed; base places the critter in the world.
    add(base, flash, tint, tintId, tmp) {
        const i = this.next();
        if (i < 0) return;
        for (let k = 0; k < this.parts.length; k++) {
            const p = this.parts[k], im = this.meshes[k];
            if (!p.node.visible) writeZero(im.instanceMatrix.array, i * 16);
            else {
                tmp.multiplyMatrices(base, p.matrix);
                tmp.toArray(im.instanceMatrix.array, i * 16);
            }
            const fx = im.geometry.attributes.fx.array;
            fx[i * 4] = flash; fx[i * 4 + 1] = 1; fx[i * 4 + 2] = tint; fx[i * 4 + 3] = tintId;
        }
    }
}

// Flat instanced quads on the ground (blob shadows).
class Blobs {
    constructor(scene, cap, tex, opacity, order) {
        const g = new THREE.PlaneGeometry(1, 1);
        g.rotateX(-Math.PI / 2);
        this.mat = new THREE.MeshBasicMaterial({map: tex, color: 0x1a1008, transparent: true, opacity, depthWrite: false});
        this.mat.polygonOffset = true;
        this.mat.polygonOffsetFactor = -2;
        this.scene = scene;
        this.geo = g;
        this.order = order;
        this.mesh = null;
        this.build(cap);
    }
    build(cap) {
        if (this.mesh) { this.scene.remove(this.mesh); this.mesh.dispose(); }
        this.cap = cap;
        this.mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = this.order;
        this.scene.add(this.mesh);
        this.n = 0;
    }
    begin() { this.n = 0; }
    add(x, z, r) {
        if (this.n >= this.cap) {
            if (this.cap >= 4096) return;
            const keep = this.mesh.instanceMatrix.array.slice(0, this.n * 16), n = this.n;
            this.build(this.cap * 2);
            this.mesh.instanceMatrix.array.set(keep);
            this.n = n;
        }
        writeTRS(this.mesh.instanceMatrix.array, this.n++ * 16, x, 0.02, z, 0, r * 2);
    }
    end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) upload(this.mesh.instanceMatrix, this.n); }
    dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); this.geo.dispose(); this.mat.dispose(); }
}

// CPU particles in one draw call, swap-remove. mode 0: additive glows that shrink,
// 1: lit debris with gravity, 2: puffs that swell then shrink (cartoon smoke).
class Particles {
    constructor(scene, cap, geo, mode) {
        this.cap = cap;
        this.n = 0;
        this.mode = mode;
        const additive = mode === 0;
        this.mat = mode === 0
            ? new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending})
            : new THREE.MeshLambertMaterial({color: 0xffffff, flatShading: true});
        this.mesh = new THREE.InstancedMesh(geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.instanceColor = dynAttr(cap, 3);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        if (additive) this.mesh.renderOrder = 6;
        scene.add(this.mesh);
        const F = () => new Float32Array(cap);
        this.x = F(); this.y = F(); this.z = F(); this.vx = F(); this.vy = F(); this.vz = F();
        this.life = F(); this.max = F(); this.size = F(); this.grav = F(); this.drag = F(); this.rot = F();
        this.r = F(); this.g = F(); this.b = F();
        this.budget = 1;
    }
    spawn(x, y, z, vx, vy, vz, life, size, grav, drag, color, k = 1) {
        let i = this.n;
        if (i >= this.cap) i = (Math.random() * this.cap) | 0; else this.n++;
        this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
        this.life[i] = life; this.max[i] = life; this.size[i] = size; this.grav[i] = grav; this.drag[i] = drag;
        this.rot[i] = Math.random() * TAU;
        this.r[i] = color.r * k; this.g[i] = color.g * k; this.b[i] = color.b * k;
    }
    burst(x, y, z, count, color, speed, up, life, size, grav, spread, k = 1) {
        count = Math.max(1, Math.round(count * this.budget));
        for (let n = 0; n < count; n++) {
            const a = Math.random() * TAU, s = speed * (0.35 + Math.random() * 0.65);
            const ox = spread ? (Math.random() - 0.5) * spread : 0, oz = spread ? (Math.random() - 0.5) * spread : 0;
            this.spawn(x + ox, y, z + oz, Math.sin(a) * s, up * (0.5 + Math.random() * 0.7), Math.cos(a) * s,
                life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.7), grav, 2.2, color, k);
        }
    }
    update(dt) {
        const arr = this.mesh.instanceMatrix.array, col = this.mesh.instanceColor.array, mode = this.mode;
        for (let i = 0; i < this.n; i++) {
            this.life[i] -= dt;
            if (this.life[i] <= 0) {
                const j = --this.n;
                if (i !== j) {
                    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.z[i] = this.z[j];
                    this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.vz[i] = this.vz[j];
                    this.life[i] = this.life[j]; this.max[i] = this.max[j]; this.size[i] = this.size[j];
                    this.grav[i] = this.grav[j]; this.drag[i] = this.drag[j]; this.rot[i] = this.rot[j];
                    this.r[i] = this.r[j]; this.g[i] = this.g[j]; this.b[i] = this.b[j];
                }
                i--;
                continue;
            }
            const k = Math.exp(-this.drag[i] * dt);
            this.vx[i] *= k; this.vz[i] *= k;
            if (mode === 2) this.vy[i] *= k;
            this.vy[i] -= this.grav[i] * dt;
            this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
            if (this.y[i] < 0.05 && this.grav[i] > 0) { this.y[i] = 0.05; this.vy[i] *= -0.35; this.vx[i] *= 0.6; this.vz[i] *= 0.6; }
            const f = this.life[i] / this.max[i];
            this.rot[i] += dt * 5;
            let s = this.size[i];
            if (mode === 0) s *= f;
            else if (mode === 1) s *= Math.min(1, f * 3);
            else { const p = 1 - f; s *= p < 0.2 ? 0.5 + p * 2.5 : 1 - (p - 0.2) * (p - 0.2) * 1.5; }
            writeTRS(arr, i * 16, this.x[i], this.y[i], this.z[i], this.rot[i], s);
            const c = mode === 0 ? f : 1;
            col[i * 3] = this.r[i] * c; col[i * 3 + 1] = this.g[i] * c; col[i * 3 + 2] = this.b[i] * c;
        }
        this.mesh.count = this.n;
        this.mesh.visible = this.n > 0;
        if (this.n) { upload(this.mesh.instanceMatrix, this.n); upload(this.mesh.instanceColor, this.n); }
    }
    clear() { this.n = 0; this.mesh.count = 0; }
    dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.mat.dispose(); }
}

// Flat additive decals that grow and fade: rings, discs, glows.
class Flats {
    constructor(scene, cap, geo, order = 4) {
        this.cap = cap;
        this.n = 0;
        this.mat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide});
        this.mesh = new THREE.InstancedMesh(geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.instanceColor = dynAttr(cap, 3);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.renderOrder = order;
        scene.add(this.mesh);
        const F = () => new Float32Array(cap);
        this.x = F(); this.y = F(); this.z = F(); this.a = F(); this.s0 = F(); this.s1 = F(); this.life = F(); this.max = F();
        this.r = F(); this.g = F(); this.b = F();
    }
    spawn(x, y, z, a, s0, s1, life, color, k = 1) {
        let i = this.n;
        if (i >= this.cap) i = 0; else this.n++;
        this.x[i] = x; this.y[i] = y; this.z[i] = z; this.a[i] = a; this.s0[i] = s0; this.s1[i] = s1;
        this.life[i] = life; this.max[i] = life;
        this.r[i] = color.r * k; this.g[i] = color.g * k; this.b[i] = color.b * k;
    }
    update(dt) {
        const arr = this.mesh.instanceMatrix.array, col = this.mesh.instanceColor.array;
        for (let i = 0; i < this.n; i++) {
            this.life[i] -= dt;
            if (this.life[i] <= 0) {
                const j = --this.n;
                if (i !== j) {
                    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.z[i] = this.z[j]; this.a[i] = this.a[j];
                    this.s0[i] = this.s0[j]; this.s1[i] = this.s1[j]; this.life[i] = this.life[j]; this.max[i] = this.max[j];
                    this.r[i] = this.r[j]; this.g[i] = this.g[j]; this.b[i] = this.b[j];
                }
                i--;
                continue;
            }
            const p = 1 - this.life[i] / this.max[i], e = 1 - (1 - p) * (1 - p) * (1 - p);
            writeTRS(arr, i * 16, this.x[i], this.y[i], this.z[i], this.a[i], this.s0[i] + (this.s1[i] - this.s0[i]) * e);
            const f = (1 - p) * (1 - p);
            col[i * 3] = this.r[i] * f; col[i * 3 + 1] = this.g[i] * f; col[i * 3 + 2] = this.b[i] * f;
        }
        this.mesh.count = this.n;
        this.mesh.visible = this.n > 0;
        if (this.n) { upload(this.mesh.instanceMatrix, this.n); upload(this.mesh.instanceColor, this.n); }
    }
    clear() { this.n = 0; this.mesh.count = 0; }
    dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

// A camera-facing instanced quad mesh with its own shader; attrs: [name, size].
class Sprites {
    constructor(scene, cap, attrs, material, order) {
        const base = new THREE.PlaneGeometry(1, 1);
        this.geo = new THREE.InstancedBufferGeometry();
        this.geo.index = base.index;
        this.geo.setAttribute('position', base.attributes.position);
        this.attrs = attrs;
        this.a = {};
        this.alloc(cap);
        this.mat = material;
        this.mesh = new THREE.Mesh(this.geo, material);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = order;
        scene.add(this.mesh);
        this.n = 0;
    }
    alloc(cap) {
        const old = this.cap ? this.a : null;
        this.cap = cap;
        if (old) this.geo.dispose();
        for (const [name, size] of this.attrs) {
            const a = dynAttr(cap, size);
            if (old) a.array.set(old[name].array);
            this.a[name] = a;
            this.geo.setAttribute(name, a);
        }
    }
    begin() { this.n = 0; }
    // Index of the next instance, growing the buffers if needed (-1 when full).
    next() {
        if (this.n >= this.cap) { if (this.cap >= 8192) return -1; this.alloc(this.cap * 2); }
        return this.n++;
    }
    end() {
        this.geo.instanceCount = this.n;
        this.mesh.visible = this.n > 0;
        if (this.n) for (let i = 0; i < this.attrs.length; i++) upload(this.a[this.attrs[i][0]], this.n);
    }
    dispose() { this.mesh.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

// Enemy shots: a dark rim, a saturated body, a white-hot core and a soft glow, in one
// premultiplied pass (the glow adds, the body covers), so they read on any floor.
const ORB_VS = `
attribute vec4 iPos; attribute vec4 iCol; attribute float iAng;
uniform float uHalo;
varying vec2 vUv; varying vec4 vCol; varying float vPh;
void main() {
    vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
    vec2 p = position.xy * 2.0 * uHalo;
    vUv = p;
    if (iCol.w > 3.5) {
        vec3 dv = mat3(viewMatrix) * vec3(sin(iAng), 0.0, cos(iAng));
        vec2 d = normalize(dv.xy + vec2(0.0, 1e-4));
        p = vec2(p.x * d.y + p.y * d.x, -p.x * d.x + p.y * d.y);
    }
    mv.xy += p * iPos.w;
    vCol = iCol;
    vPh = float(gl_InstanceID) * 1.731;
    gl_Position = projectionMatrix * mv;
}`;
const ORB_FS = `
uniform float uTime; uniform float uHalo;
varying vec2 vUv; varying vec4 vCol; varying float vPh;
void main() {
    vec2 p = vUv;
    float s = vCol.w;
    float d;
    if (s > 3.5) d = abs(p.x) * 1.75 + abs(p.y) * 0.72;
    else if (s > 2.5) { float a = atan(p.y, p.x) + uTime * 3.0 + vPh; d = length(p) * (0.68 + 0.5 * abs(sin(a * 2.0))); }
    else d = length(p);
    float aa = fwidth(d) * 1.2 + 0.02;
    float outer = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
    float inner = 1.0 - smoothstep(0.74 - aa, 0.74 + aa, d);
    float pulse = 0.5 + 0.5 * sin(uTime * 10.0 + vPh);
    vec3 body = vCol.rgb * (1.0 + 0.25 * pulse);
    vec3 ink = vCol.rgb * 0.04 + vec3(0.02, 0.01, 0.03);
    vec3 c = mix(ink, body, inner);
    float core = smoothstep(0.6, 0.0, d);
    if (s > 1.5 && s < 2.5) core = smoothstep(0.55, 0.75, d) * 0.6 + smoothstep(0.3, 0.0, length(p - vec2(-0.25, 0.3))) ;
    c = mix(c, vec3(1.0), clamp(core, 0.0, 1.0) * 0.85 * inner);
    if (s > 0.5 && s < 1.5) {
        float l = min(min(abs(p.x), abs(p.y)), abs(abs(p.x) - abs(p.y)) * 0.7);
        c = mix(c, vCol.rgb * 0.35, (1.0 - smoothstep(0.05, 0.11, l)) * inner * 0.85);
    }
    float hl = smoothstep(0.26, 0.0, length(p - vec2(-0.3, 0.34)));
    c = mix(c, vec3(1.0), hl * inner * 0.9);
    float g = (1.0 - outer) * pow(clamp(1.0 - (d - 1.0) / (uHalo - 1.0), 0.0, 1.0), 2.2) * (0.55 + 0.25 * pulse);
    gl_FragColor = vec4(c * outer + vCol.rgb * g, outer);
    #include <colorspace_fragment>
}`;

// Streaks and lightning: a camera-facing band from A to B. mode 0 fades toward A (trails),
// 1 is even (bolts). Additive, white-hot along the middle.
const LINE_VS = `
attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;
varying vec2 vUv; varying vec4 vC;
void main() {
    vec4 a = modelViewMatrix * vec4(iA.xyz, 1.0);
    vec4 b = modelViewMatrix * vec4(iB.xyz, 1.0);
    vec2 dir = b.xy - a.xy;
    float len = length(dir);
    dir = len > 1e-5 ? dir / len : vec2(1.0, 0.0);
    vec2 n = vec2(-dir.y, dir.x);
    float u = position.x + 0.5;
    vec4 p = mix(a, b, u);
    float w = mix(iA.w, iB.w, u);
    p.xy += n * position.y * w;
    p.xy += dir * (u - 0.5) * w * 0.6;
    vUv = vec2(u, position.y * 2.0);
    vC = iC;
    gl_Position = projectionMatrix * p;
}`;
const LINE_FS = `
varying vec2 vUv; varying vec4 vC;
void main() {
    float v = abs(vUv.y);
    float body = pow(max(0.0, 1.0 - v), 1.6);
    float along = vC.a < 0.0 ? 1.0 : vUv.x * vUv.x;
    float a = abs(vC.a) * body * along;
    vec3 c = mix(vC.rgb, vec3(1.0), pow(max(0.0, 1.0 - v * 1.8), 3.0) * 0.8);
    gl_FragColor = vec4(c * a, 0.0);
    #include <colorspace_fragment>
}`;

// Damage numbers and short words from a glyph atlas: light fill, dark outline.
const DIGIT_VS = `
attribute vec4 iPos; attribute vec4 iGlyph; attribute vec3 iCol;
uniform vec2 uCell;
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
    vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
    vec2 p = position.xy;
    mv.x += (p.x * 0.8 + iGlyph.z) * iPos.w;
    mv.y += p.y * iPos.w;
    float col = mod(iGlyph.x, 16.0), row = floor(iGlyph.x / 16.0);
    vUv = vec2((col + p.x + 0.5) * uCell.x, 1.0 - (row + 0.5 - p.y) * uCell.y);
    vCol = iCol; vA = iGlyph.w;
    gl_Position = projectionMatrix * mv;
}`;
const DIGIT_FS = `
uniform sampler2D uMap;
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main() {
    vec4 t = texture2D(uMap, vUv);
    gl_FragColor = vec4(vCol * t.rgb, t.a * vA);
    #include <colorspace_fragment>
}`;

// Health bars: a dark rounded frame, the health, and a pale chunk for damage just taken.
const BAR_VS = `
attribute vec4 iPos; attribute vec4 iVal;
varying vec2 vP; varying vec4 vV; varying vec2 vS;
void main() {
    vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
    vec2 size = vec2(iPos.w, iVal.w);
    mv.xy += position.xy * size;
    vP = position.xy + 0.5; vV = iVal; vS = size;
    gl_Position = projectionMatrix * mv;
}`;
const BAR_FS = `
varying vec2 vP; varying vec4 vV; varying vec2 vS;
void main() {
    vec2 q = (vP - 0.5) * vS;
    float r = vS.y * 0.5;
    vec2 e = abs(q) - (vS * 0.5 - r);
    float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - r;
    float aa = fwidth(sd);
    float outer = 1.0 - smoothstep(-aa, aa, sd);
    float b = vS.y * 0.24;
    float inside = 1.0 - smoothstep(-aa, aa, sd + b);
    float u = (q.x + vS.x * 0.5 - b) / (vS.x - 2.0 * b);
    vec3 c = vec3(0.07, 0.03, 0.06);
    if (inside > 0.0) {
        vec3 bg = vec3(0.28, 0.08, 0.1);
        vec3 fill = mix(vec3(1.0, 0.22, 0.2), vec3(1.0, 0.42, 0.32), vP.y);
        vec3 ghost = vec3(1.0, 0.92, 0.7);
        vec3 k = u < vV.x ? fill : u < vV.y ? ghost : bg;
        c = mix(c, k, inside);
    }
    gl_FragColor = vec4(c, outer * vV.z);
    #include <colorspace_fragment>
}`;

// Render state per engine critter, by id: flash, age, smoothed angle, statuses, knockback.
class Slots {
    constructor() { this.map = new Map(); this.list = []; this.free = []; this.stamp = 0; }
    sync(arr) {
        const st = ++this.stamp;
        for (let i = 0; i < arr.length; i++) {
            const o = arr[i];
            let s = this.map.get(o.id);
            if (!s) {
                s = this.free.pop() || {id: 0, kind: '', x: 0, z: 0, rx: 0, rz: 0, a: 0, age: 0, flash: 0, move: 0, stamp: 0, miss: 0,
                    phase: 0, kx: 0, kz: 0, burn: 0, frost: 0, poison: 0, atk: 1, emit: 0, popped: false, sc: 1, y: 0, hpShow: 0, ghost: 1, src: null};
                s.id = o.id; s.kind = o.kind;
                s.x = s.rx = o.x; s.z = s.rz = o.z; s.a = o.angle || 0;
                s.age = 0; s.flash = 0; s.move = 0; s.kx = s.kz = 0; s.burn = s.frost = s.poison = 0; s.atk = 1; s.emit = 0;
                s.phase = Math.random() * 10; s.popped = false; s.sc = 1; s.y = 0; s.hpShow = 0; s.ghost = 1;
                this.map.set(o.id, s);
                this.list.push(s);
            }
            s.x = o.x; s.z = o.z;
            s.src = o;
            s.stamp = st;
            s.miss = 0;
        }
        // A critter gone from the run stays one more step, so its kill event still finds it.
        for (let j = this.list.length - 1; j >= 0; j--) {
            const s = this.list[j];
            if (s.stamp !== st && ++s.miss > 1) {
                this.map.delete(s.id);
                const last = this.list.pop();
                if (j < this.list.length) this.list[j] = last;
                s.src = null;
                this.free.push(s);
            }
        }
    }
    clear() {
        for (const s of this.list) { s.src = null; this.free.push(s); }
        this.list.length = 0;
        this.map.clear();
    }
}

// ---------------------------------------------------------------- room building

const WALL_MAT = new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true});

// 0..4: the chapter's place in the engine's list (by look of its name if not found).
function chapterIndex(chapter) {
    const E = engine();
    let idx = -1;
    if (E && E.CHAPTERS && chapter) idx = E.CHAPTERS.findIndex(c => c === chapter || (c.id !== undefined && c.id === chapter.id));
    if (idx < 0 && chapter) {
        const s = ((chapter.id || '') + ' ' + (chapter.name || '')).toLowerCase();
        idx = /mush|hollow/.test(s) ? 1 : /pond|sunk/.test(s) ? 2 : /green|house/.test(s) ? 3 : /attic|moon/.test(s) ? 4 : 0;
    }
    return Math.max(0, Math.min(4, idx));
}
const styleOf = chapter => STYLES[chapterIndex(chapter)];

// Normalises a prop to stand on one cell (footprint about fit metres).
function fitProp(obj, fit, lo, hi) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return obj;
    const size = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    if (size > 0 && (size < fit * lo || size > fit * hi)) obj.scale.multiplyScalar(fit / size);
    return obj;
}

// Fallback obstacles if the models know no kind for them.
function fallbackObstacle(v, st, r) {
    const k = new Kit();
    if (v === 1) {
        k.add(new THREE.DodecahedronGeometry(0.46, 0), _c.set(0x9a948c).multiplyScalar(0.9 + r() * 0.2).getHex(), 0, 0.32, 0, r() * 3, 1, 0.75, 1);
        k.add(new THREE.DodecahedronGeometry(0.22, 0), 0xa8a29a, 0.25, 0.15, 0.25, r() * 3);
    } else {
        k.add(new THREE.IcosahedronGeometry(0.5, 1), _c.set(st.floor === 'grass' ? 0x4a8a3a : 0x6a8a3a).getHex(), 0, 0.45, 0, r() * 3, 1, 0.85, 1);
        for (let i = 0; i < 4; i++) k.add(new THREE.IcosahedronGeometry(0.06, 0), 0xe04a6a, (r() - 0.5) * 0.7, 0.5 + r() * 0.3, 0.3 + r() * 0.2);
    }
    const m = new THREE.Mesh(k.build(), WALL_MAT);
    m.userData.ownGeo = true;
    return m;
}

const WATER_VS = `
varying vec2 vUv; varying vec3 vW;
void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WATER_FS = `
uniform sampler2D uMask; uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFoam;
varying vec2 vUv; varying vec3 vW;
void main() {
    float m = texture2D(uMask, vUv).r;
    float a = smoothstep(0.36, 0.42, m);
    if (a <= 0.0) discard;
    float depth = smoothstep(0.42, 0.78, m);
    vec3 c = mix(uShallow, uDeep, depth);
    // A shaded lip just inside the edge, so the pool sits below the floor.
    c *= 0.72 + 0.28 * smoothstep(0.4, 0.56, m);
    vec2 p = vW.xz;
    float w1 = sin(p.x * 3.1 + uTime * 1.3 + sin(p.y * 2.3 + uTime * 0.7));
    float w2 = sin(p.y * 3.7 - uTime * 1.1 + sin(p.x * 1.9 - uTime * 0.5));
    c += vec3(0.1, 0.14, 0.16) * smoothstep(0.6, 1.0, w1 * w2);
    float glint = smoothstep(0.94, 1.0, sin(p.x * 7.0 + p.y * 5.0 + uTime * 2.0) * sin(p.y * 6.0 - uTime * 1.7));
    c = mix(c, vec3(1.0), glint * 0.45 * depth);
    float rim = smoothstep(0.36, 0.4, m) * (1.0 - smoothstep(0.41, 0.45, m));
    c = mix(c, uFoam, rim * 0.6);
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
}`;

// Everything rooms of a chapter share, built once: the floor's paint, walls with their
// pillars and lanterns, the garden outside (sides, above the gate, below the entry), the path.
function chapterKit(chapter, st, quality) {
    const W = roomW(), H = roomH(), GH = gateW() / 2;
    const pal = chapter?.palette || {};
    const ch = chapterIndex(chapter) + 1;  // the models' chapter looks are 1..5
    const seed = hashStr(String(chapter?.id ?? 'q') + ':kit');
    const r = rng(seed);
    const owned = [];
    const ppm = quality >= 3 ? 32 : 48;
    const floorBase = paintFloor(st, pal, W, H, seed, ppm);
    const prop = (kind) => propOf([kind], r, ch);

    // Walls: 1 m segments with the room on their +Z side, pillars at the corners and the gates.
    const walls = new THREE.Group();
    const place = (o, x, z, a) => { if (!o) return null; o.position.set(x, 0, z); o.rotation.y = a; walls.add(o); return o; };
    const hx = W / 2 + WT / 2, hz = H / 2 + WT / 2;
    for (let i = 0; i < W; i++) {
        const x = -W / 2 + i + 0.5;
        if (Math.abs(x) < GH + 1) continue;
        place(prop('wall') || fallbackWall(st, pal), x, -hz, 0);
        place(prop('wall') || fallbackWall(st, pal), x, hz, Math.PI);
    }
    for (let j = 0; j < H; j++) {
        const z = -H / 2 + j + 0.5;
        place(prop('wall') || fallbackWall(st, pal), -hx, z, Math.PI / 2);
        place(prop('wall') || fallbackWall(st, pal), hx, z, -Math.PI / 2);
    }
    let pillarTop = 1.2;
    for (const [x, z] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz], [-(GH + 0.5), -hz], [GH + 0.5, -hz], [-(GH + 0.5), hz], [GH + 0.5, hz]]) {
        const o = place(prop('corner') || fallbackWall(st, pal), x, z, 0);
        if (o && Math.abs(x) < W / 2) pillarTop = new THREE.Box3().setFromObject(o).max.y;
    }
    const wallMeshes = mergeByMaterial(meshItems(walls));
    for (const m of wallMeshes) owned.push(m.geometry);
    walls.traverse(o => { if (o.userData.ownGeo) o.geometry.dispose(); });
    // Lanterns on the top gate's pillars, lit when it opens.
    const lamp = new Kit(), glow = new Kit();
    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const sx of [-1, 1]) {
        const x = sx * (GH + 0.5), z = -hz, y = pillarTop;
        lamp.add(box, 0x3a2c22, x, y + 0.03, z, 0, 0.32, 0.06, 0.32);
        lamp.add(box, 0x3a2c22, x, y + 0.42, z, 0, 0.36, 0.06, 0.36);
        lamp.add(new THREE.ConeGeometry(0.26, 0.16, 4), 0x3a2c22, x, y + 0.52, z, Math.PI / 4);
        for (const [dx, dz] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) lamp.add(box, 0x3a2c22, x + dx, y + 0.22, z + dz, 0, 0.04, 0.38, 0.04);
        glow.add(new THREE.IcosahedronGeometry(0.13, 1), 0xffffff, x, y + 0.22, z);
    }
    box.dispose();
    const lampGeo = lamp.build(), glowGeo = glow.build();
    owned.push(lampGeo, glowGeo);

    // The garden outside, along the sides and round the paths.
    const outsideKinds = st.outside;
    const out = new THREE.Group(), outBelow = new THREE.Group();
    const placeOut = (parent, x0, x1, z0, z1, count) => {
        for (let n = 0; n < count; n++) {
            const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
            if (Math.abs(x) < GH + 1.2 && (z < -H / 2 - WT || z > H / 2 + WT)) continue;
            const o = r() < 0.45 ? prop('deco') : propOf([outsideKinds[(r() * outsideKinds.length) | 0]], r, ch);
            if (!o) continue;
            fitProp(o, Math.abs(x) > W / 2 + 3 ? 1.1 : 0.7, 0.5, 1.6);
            o.position.set(x, 0, z);
            o.rotation.y = r() * TAU;
            parent.add(o);
        }
    };
    const side = 12, xo = W / 2 + WT + 0.3;
    placeOut(out, -xo - side, -xo, -H / 2 - WT, H / 2 + WT, 18);
    placeOut(out, xo, xo + side, -H / 2 - WT, H / 2 + WT, 18);
    placeOut(out, -xo - side, xo + side, -H / 2 - WT - PATH, -H / 2 - WT - 0.3, 30);
    placeOut(outBelow, -xo - side, xo + side, H / 2 + WT + 0.3, H / 2 + WT + PATH, 30);
    const outMeshes = mergeByMaterial(meshItems(out)), belowMeshes = mergeByMaterial(meshItems(outBelow));
    for (const m of outMeshes.concat(belowMeshes)) owned.push(m.geometry);

    const pathTex = paintPath(st);
    const pathMat = new THREE.MeshLambertMaterial({map: pathTex, transparent: true, depthWrite: false});
    const plen = PATH + 0.2;
    const pathGeo = new THREE.PlaneGeometry(gateW() + 0.8, plen).rotateX(-Math.PI / 2);
    pathTex.repeat.set(1, plen / 4);
    const chev = chevronTexture();
    const chevGeo = new THREE.PlaneGeometry(1.1, 1.6).rotateX(-Math.PI / 2);
    const floorGeo = new THREE.PlaneGeometry(W + 0.02, H + 0.02).rotateX(-Math.PI / 2);
    const waterGeo = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2);
    owned.push(pathTex, pathMat, pathGeo, chev, chevGeo, floorGeo, waterGeo);
    return {chapter, st, ch, pal, floorBase, wallMeshes, lampGeo, glowGeo, outMeshes, belowMeshes, pathMat, pathGeo, chev, chevGeo, floorGeo, waterGeo, owned};
}

function disposeKit(K) {
    if (!K) return;
    for (const o of K.owned) o.dispose();
}


function fallbackWall(st, pal) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, WT).translate(0, 0.4, 0), new THREE.MeshLambertMaterial({color: pal.wall ?? st.wallCol}));
    m.userData.ownGeo = true;
    return m;
}

// One room at world offset (0, 0, oz): its floor, pools, obstacles and gates; the rest is the kit's.
function buildRoom(scene, room, K, oz, seed, flip) {
    const W = roomW(), H = roomH();
    const grid = room.grid || [];
    const r = rng(seed);
    const owned = [];
    const group = new THREE.Group();
    group.position.z = oz;
    const below = new THREE.Group();
    group.add(below);
    scene.add(group);
    const shared = (geo, mat, parent = group) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };

    const floorTex = floorFor(K.floorBase, grid, W, H);
    const floorMat = new THREE.MeshLambertMaterial({map: floorTex});
    shared(K.floorGeo, floorMat).renderOrder = -3;
    owned.push(floorTex, floorMat);

    let water = null;
    const mask = waterMask(grid, W, H);
    if (mask) {
        const img = new Uint8Array(mask.w * mask.h * 4);
        for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) {
            const v = Math.round(Math.min(1, mask.data[(mask.h - 1 - y) * mask.w + x]) * 255);
            const o = (y * mask.w + x) * 4;
            img[o] = img[o + 1] = img[o + 2] = v; img[o + 3] = 255;
        }
        const tex = new THREE.DataTexture(img, mask.w, mask.h);
        tex.magFilter = tex.minFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        const wc = new THREE.Color(K.pal.water ?? K.st.waterCol);
        const mat = new THREE.ShaderMaterial({
            uniforms: {uMask: {value: tex}, uTime: {value: 0}, uDeep: {value: wc.clone().multiplyScalar(0.5)},
                uShallow: {value: wc.clone().lerp(new THREE.Color(0xbff4ff), 0.18)}, uFoam: {value: wc.clone().lerp(new THREE.Color(0xffffff), 0.6)}},
            vertexShader: WATER_VS, fragmentShader: WATER_FS, transparent: true, depthWrite: false,
        });
        water = shared(K.waterGeo, mat);
        water.position.y = 0.02;
        water.renderOrder = -1;
        owned.push(tex, mat);
    }

    for (const m of K.wallMeshes) shared(m.geometry, m.material);
    const lampMat = new THREE.MeshBasicMaterial({vertexColors: true, toneMapped: false, color: 0x6a5a48});
    shared(K.lampGeo, WALL_MAT);
    shared(K.glowGeo, lampMat);
    owned.push(lampMat);
    // The garden outside; every other room mirrored so neighbours differ.
    for (const m of K.outMeshes) shared(m.geometry, m.material).scale.x = flip ? -1 : 1;
    for (const m of K.belowMeshes) shared(m.geometry, m.material, below).scale.x = flip ? 1 : -1;
    const up = shared(K.pathGeo, K.pathMat);
    up.position.set(0, 0.012, -H / 2 - WT - PATH / 2);
    up.renderOrder = -2;
    const down = shared(K.pathGeo, K.pathMat, below);
    down.position.set(0, 0.012, H / 2 + WT + PATH / 2);
    down.renderOrder = -2;

    // Gates: the top one opens when the room is clear, the bottom one closes behind Quillby.
    const gates = [];
    for (const [z, a] of [[-H / 2 - WT / 2, 0], [H / 2 + WT / 2, Math.PI]]) {
        const g = propOf(['gate'], r, K.ch);
        if (!g) continue;
        g.position.set(0, 0, z);
        g.rotation.y = a;
        g.scale.x = gateW() / 2;
        group.add(g);
        gates.push(g.userData.setOpen ? g : null);
    }

    // Obstacles from the grid, then a little floor decoration on free cells.
    const props = new THREE.Group();
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        const v = grid[j * W + i];
        if (v !== 1 && v !== 2) continue;
        const x = -W / 2 + i + 0.5, z = -H / 2 + j + 0.5;
        // Runs of blocks read as one hedge or one row of logs.
        const run2 = v === 2 && ((i > 0 && grid[j * W + i - 1] === 2) || (i < W - 1 && grid[j * W + i + 1] === 2));
        let o = propOf([v === 1 ? 'rock' : run2 || ((i * 7 + j * 3) & 1) ? 'hedge' : 'log'], r, K.ch);
        if (o) fitProp(o, 1, 0.6, 1.6);
        else { o = fallbackObstacle(v, K.st, r); owned.push(o.geometry); }
        o.position.set(x, 0, z);
        o.rotation.y = v === 1 ? ((r() * 4) | 0) * Math.PI / 2 + (r() - 0.5) * 0.3 : ((r() * 2) | 0) * Math.PI;
        props.add(o);
    }
    const free = (i, j) => i >= 0 && j >= 0 && i < W && j < H && !grid[j * W + i];
    for (let n = 0; n < 6 + ((r() * 5) | 0); n++) {
        const i = (r() * W) | 0, j = (r() * H) | 0;
        if (!free(i, j) || !free(i - 1, j) || !free(i + 1, j)) continue;
        const o = propOf(['deco'], r, K.ch);
        if (!o) continue;
        fitProp(o, 0.5, 0.4, 1.6);
        o.position.set(-W / 2 + i + 0.2 + r() * 0.6, 0, -H / 2 + j + 0.2 + r() * 0.6);
        o.rotation.y = r() * TAU;
        props.add(o);
    }
    for (const m of mergeByMaterial(meshItems(props))) { owned.push(m.geometry); group.add(m); }
    props.traverse(o => { if (o.userData.ownGeo) o.geometry.dispose(); });

    // Chevrons on the floor in front of the open gate.
    const chevMat = new THREE.MeshBasicMaterial({map: K.chev, color: 0xfff2c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending});
    const arrow = shared(K.chevGeo, chevMat);
    arrow.position.set(0, 0.03, -H / 2 + 1.1);
    arrow.renderOrder = 3;
    owned.push(chevMat);

    return {group, below, owned, water, gates, lampMat, arrow, chevMat, oz, src: room, kind: room.kind,
        openT: room.open ? 1 : -1, closeT: 0};
}

function fallbackHeart() {
    const k = new Kit();
    k.add(new THREE.IcosahedronGeometry(0.5, 1), 0xff4a6a, -0.26, 0.1, 0, 0, 1, 1, 0.8);
    k.add(new THREE.IcosahedronGeometry(0.5, 1), 0xff4a6a, 0.26, 0.1, 0, 0, 1, 1, 0.8);
    k.add(new THREE.ConeGeometry(0.68, 0.9, 8), 0xff4a6a, 0, -0.45, 0, 0, 1, 1, 0.62, Math.PI);
    k.add(new THREE.IcosahedronGeometry(0.14, 0), 0xffd0da, -0.3, 0.32, 0.3);
    return new THREE.Mesh(k.build(), WALL_MAT);
}

// A round old owl with ear tufts, spectacles and folded wings, about 1.3 m tall.
function fallbackOwl() {
    const k = new Kit(), brown = 0x8a6440, light = 0xe8d2a8, dark = 0x5a3e28;
    k.add(new THREE.IcosahedronGeometry(0.62, 1), brown, 0, 0.62, 0, 0, 1, 1.08, 0.92);
    k.add(new THREE.IcosahedronGeometry(0.42, 1), light, 0, 0.55, 0.3, 0, 1, 1.1, 0.6);
    k.add(new THREE.IcosahedronGeometry(0.46, 1), brown, 0, 1.22, 0.02, 0, 1.1, 0.95, 1);
    for (const sx of [-1, 1]) {
        k.add(new THREE.ConeGeometry(0.12, 0.34, 4), dark, sx * 0.3, 1.62, -0.02, 0, 1, 1, 1, 0, -sx * 0.35);
        k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12), 0xfffaf0, sx * 0.19, 1.26, 0.4, 0, 1, 1, 1, Math.PI / 2);
        k.add(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 10), 0x2a1a20, sx * 0.19, 1.26, 0.43, 0, 1, 1, 1, Math.PI / 2);
        k.add(new THREE.TorusGeometry(0.19, 0.025, 4, 12), 0xd8b040, sx * 0.19, 1.26, 0.44);
        k.add(new THREE.IcosahedronGeometry(0.36, 0), dark, sx * 0.5, 0.65, -0.02, 0, 0.45, 1.1, 0.9);
        k.add(new THREE.BoxGeometry(0.08, 0.06, 0.2), 0xe8a040, sx * 0.14, 0.05, 0.25);
    }
    k.add(new THREE.ConeGeometry(0.07, 0.18, 4), 0xe8a040, 0, 1.12, 0.46, 0, 1, 1, 1, Math.PI * 0.55);
    k.add(new THREE.BoxGeometry(0.08, 0.04, 0.4), 0xd8b040, 0, 1.28, 0.44);
    return new THREE.Mesh(k.build(), WALL_MAT);
}

function disposeRoom(scene, R) {
    if (!R) return;
    scene.remove(R.group);
    for (const o of R.owned) o.dispose();
}

// ---------------------------------------------------------------- the renderer

export function createRenderer(canvas) {
    const gl = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false});
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.3);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-6, 14, 8);
    scene.add(hemi, sun, sun.target);
    const maxAniso = gl.capabilities.getMaxAnisotropy();

    // Temps: the frame loop allocates nothing.
    const M = new THREE.Matrix4(), M2 = new THREE.Matrix4();
    const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
    const C = new THREE.Color();
    const anim = {t: 0, walk: 0, move: 0, attack: 0, hit: 0, dying: 0, shoot: 0, stopped: true};
    // One anim object feeds every pose and update call.
    function setAnim(t, walk, attack, hit, dying, shoot, stopped) {
        anim.t = t; anim.walk = anim.move = walk; anim.attack = attack; anim.hit = hit; anim.dying = dying; anim.shoot = shoot; anim.stopped = stopped;
        return anim;
    }
    const COL = {white: new THREE.Color(0xffffff), gold: new THREE.Color(0xffd34a), spark: new THREE.Color(0xfff2c0),
        dust: new THREE.Color(0xd8c8a8), hurt: new THREE.Color(0xff3a3a), heal: new THREE.Color(0x7dff8a), xp: new THREE.Color(0x7af0ff),
        boss: new THREE.Color(0xff6a3a), level: new THREE.Color(0xffe07a), dodge: new THREE.Color(0xbfe8ff), quill: new THREE.Color(0xfff0d8),
        puff: new THREE.Color(0xfffaf0), fire: new THREE.Color(ELEMENT_COL.fire), frost: new THREE.Color(ELEMENT_COL.frost),
        poison: new THREE.Color(ELEMENT_COL.poison), bolt: new THREE.Color(ELEMENT_COL.bolt), red: new THREE.Color(0xff5050),
        acorn: new THREE.Color(0xc8884a), soil: new THREE.Color(0x8a6a48), leaf: new THREE.Color(0xa8f06a), seed: new THREE.Color(0xfff0a0),
        confetti: [0xff6b8b, 0xffd84a, 0x6fe3ff, 0x9dff7a, 0xc59bff].map(h => new THREE.Color(h))};
    const BULLET_COL = {};
    for (const k in BULLET_LOOK) BULLET_COL[k] = new THREE.Color(BULLET_LOOK[k][0]);
    const bulletKey = new Map();
    // Engine shot kind -> look key, resolved once per kind.
    function lookOf(kind) {
        let k = bulletKey.get(kind);
        if (k === undefined) {
            const s = String(kind || '').toLowerCase();
            k = BULLET_LOOK[s] ? s : Object.keys(BULLET_LOOK).find(n => s.includes(n)) || 'orb';
            bulletKey.set(kind, k);
        }
        return k;
    }

    let style = STYLES[0], chapter = null;
    const outsideMat = new THREE.MeshLambertMaterial({color: 0xffffff});
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(90, 160).rotateX(-Math.PI / 2), outsideMat);
    outside.position.y = -0.01;
    outside.renderOrder = -4;
    scene.add(outside);

    // ------------------------------------------------------ hero
    const heroFx = {value: new THREE.Vector4(1, 1, 1, 0)};
    const heroWrap = new THREE.Group();
    scene.add(heroWrap);
    let hero = null;
    const heroMats = new Map();
    function patchHero(h) {
        if (!h) return;
        h.root.traverse(o => {
            if (!o.isMesh || !o.material || Array.isArray(o.material) || o.material.userData.qlHero) return;
            let m = heroMats.get(o.material);
            if (!m) heroMats.set(o.material, m = heroMaterial(o.material, heroFx));
            o.material = m;
        });
    }
    hero = call(Models.createHero);
    if (hero) { heroWrap.add(hero.root); patchHero(hero); }
    let loadout = null;
    const ringTex = heroRingTexture();
    const heroRing = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({map: ringTex, color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false}));
    heroRing.renderOrder = -1;
    scene.add(heroRing);

    // ------------------------------------------------------ batches and pools
    const blobTex = blobTexture();
    const blobs = new Blobs(scene, 64, blobTex, 0.42, -1);
    const dots = new Blobs(scene, 512, blobTex, 0.22, -1);
    const rigs = new Map(), rigList = [];
    const shotBatches = new Map(), shotList = [];
    const octa = new THREE.OctahedronGeometry(1, 0);
    const ico = new THREE.IcosahedronGeometry(1, 1);
    const glows = new Particles(scene, 700, octa, 0);
    const debris = new Particles(scene, 500, octa, 1);
    const puffs = new Particles(scene, 160, ico, 2);
    const ringGeo = new THREE.RingGeometry(0.84, 1, 40, 1);
    ringGeo.rotateX(-Math.PI / 2);
    const rings = new Flats(scene, 48, ringGeo);
    const discGeo = new THREE.CircleGeometry(1, 28);
    discGeo.rotateX(-Math.PI / 2);
    const discs = new Flats(scene, 48, discGeo, 3);

    const orbs = new Sprites(scene, 512, [['iPos', 4], ['iCol', 4], ['iAng', 1]], new THREE.ShaderMaterial({
        uniforms: {uTime: {value: 0}, uHalo: {value: 1.9}}, vertexShader: ORB_VS, fragmentShader: ORB_FS,
        transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }), 9);
    const lines = new Sprites(scene, 256, [['iA', 4], ['iB', 4], ['iC', 4]], new THREE.ShaderMaterial({
        vertexShader: LINE_VS, fragmentShader: LINE_FS, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    }), 7);
    const bars = new Sprites(scene, 64, [['iPos', 4], ['iVal', 4]], new THREE.ShaderMaterial({
        vertexShader: BAR_VS, fragmentShader: BAR_FS, transparent: true, depthWrite: false, depthTest: false,
    }), 19);

    // Glyph atlas for numbers and words.
    const atlas = (() => {
        const CW = 64, CH = 80, [c, g] = canvas2d(1024, 256);
        g.font = '900 60px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        const adv = new Float32Array(GLYPHS.length);
        for (let i = 0; i < GLYPHS.length; i++) {
            const x = (i % 16) * CW + CW / 2, y = ((i / 16) | 0) * CH + CH / 2 + 4;
            g.lineWidth = 12;
            g.strokeStyle = '#1d1220';
            g.strokeText(GLYPHS[i], x, y);
            g.fillStyle = '#ffffff';
            g.fillText(GLYPHS[i], x, y);
            adv[i] = Math.min(1.05, (g.measureText(GLYPHS[i]).width + 6) / CH);
        }
        const t = new THREE.CanvasTexture(c);
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        return {tex: t, adv, cell: new THREE.Vector2(CW / 1024, CH / 256)};
    })();
    const digits = new Sprites(scene, 480, [['iPos', 4], ['iGlyph', 4], ['iCol', 3]], new THREE.ShaderMaterial({
        uniforms: {uMap: {value: atlas.tex}, uCell: {value: atlas.cell}}, vertexShader: DIGIT_VS, fragmentShader: DIGIT_FS,
        transparent: true, depthWrite: false, depthTest: false,
    }), 20);
    // Number pops: up to POPS at once, each up to 8 glyphs.
    const POPS = 48;
    const GL = 10;  // glyphs a pop may hold
    const popG = new Uint8Array(POPS * GL), popN = new Uint8Array(POPS), popX = new Float32Array(POPS), popY = new Float32Array(POPS),
        popZ = new Float32Array(POPS), popT = new Float32Array(POPS), popL = new Float32Array(POPS), popS = new Float32Array(POPS),
        popVX = new Float32Array(POPS), popR = new Float32Array(POPS), popGr = new Float32Array(POPS), popB = new Float32Array(POPS);
    let popCount = 0, popNext = 0;

    // Telegraphs on the floor: chevron lanes for rushers, rings where something will land.
    const LANES = 96, MARKS = 64, STARS = 24;
    const laneTex = laneTexture();
    const laneGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
    laneGeo.rotateY(Math.PI);
    const laneMat = new THREE.MeshBasicMaterial({map: laneTex, color: 0xffffff, transparent: true, depthWrite: false});
    const lanes = flatInstances(laneGeo, laneMat, LANES, 2);
    const markGeo = new THREE.RingGeometry(0.86, 1, 32, 1).rotateX(-Math.PI / 2);
    const markMat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false});
    const marks = flatInstances(markGeo, markMat, MARKS, 2);
    const starMat = new THREE.MeshBasicMaterial({color: 0xffe680});
    const stars = flatInstances(new THREE.OctahedronGeometry(0.15, 0), starMat, STARS, 6);
    // Mounds of a critter under ground.
    const mounds = flatInstances(new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2), new THREE.MeshLambertMaterial({color: 0x8a6440, flatShading: true}), 8, 0);
    function flatInstances(geo, mat, cap, order) {
        const m = new THREE.InstancedMesh(geo, mat, cap);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceColor = dynAttr(cap, 3);
        m.frustumCulled = false;
        m.count = 0;
        m.renderOrder = order;
        scene.add(m);
        return m;
    }
    // A lane of len metres ahead of (x, z), drawn one metre a segment so chevrons keep their size;
    // it grows with the wind-up (p 0..1). Returns the next free segment.
    function addLane(i, x, z, a, w, len, p) {
        const c = Math.cos(a), sn = Math.sin(a), show = len * (0.25 + 0.75 * p), col = lanes.instanceColor.array;
        const k = 0.8 + 0.2 * Math.sin(time * 18);
        for (let d = 0; d < show && i < LANES; d += 1, i++) {
            const l = Math.min(1, show - d), la = lanes.instanceMatrix.array, o = i * 16;
            la[o] = c * w; la[o + 1] = 0; la[o + 2] = -sn * w; la[o + 3] = 0;
            la[o + 4] = 0; la[o + 5] = 1; la[o + 6] = 0; la[o + 7] = 0;
            la[o + 8] = sn * l; la[o + 9] = 0; la[o + 10] = c * l; la[o + 11] = 0;
            la[o + 12] = x + sn * d; la[o + 13] = 0.035; la[o + 14] = z + c * d; la[o + 15] = 1;
            col[i * 3] = k; col[i * 3 + 1] = k; col[i * 3 + 2] = k;
        }
        return i;
    }
    // p 0..1: the ring closes in and brightens as the landing nears.
    function addMark(i, x, z, r, p, c) {
        writeTRS(marks.instanceMatrix.array, i * 16, x, 0.04, z, 0, r * (1.35 - 0.35 * p));
        const f = (0.55 + 0.45 * p) * (0.85 + 0.15 * Math.sin(time * 24)), col = marks.instanceColor.array;
        col[i * 3] = f; col[i * 3 + 1] = 0.16 * f + 0.1 * p; col[i * 3 + 2] = 0.12 * f;
    }
    function addStar(i, x, y, z, a) {
        writeTRS(stars.instanceMatrix.array, i * 16, x, y, z, a * 2, 1);
        stars.instanceColor.array[i * 3] = 1; stars.instanceColor.array[i * 3 + 1] = 0.9; stars.instanceColor.array[i * 3 + 2] = 0.4;
    }
    function endInstances(m, n) {
        m.count = n;
        m.visible = n > 0;
        if (n) { upload(m.instanceMatrix, n); upload(m.instanceColor, n); }
    }
    const endLanes = n => { endInstances(lanes, n); laneTex.offset.y = -time * 2.2; };
    const endMarks = n => endInstances(marks, n);
    const endStars = n => endInstances(stars, n);
    const endMounds = n => endInstances(mounds, n);

    const quillFallback = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.5, 4).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({color: 0xf4e2c0}));
    const coinBatch = new TemplateBatch(scene, shotOf(['coin']) ||
        new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({color: 0xffc83a})), 64);
    const sparkBatch = new TemplateBatch(scene, shotOf(['spark']) ||
        new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshBasicMaterial({color: 0x7af0ff})), 128);
    const heartBatch = new TemplateBatch(scene, shotOf(['heart']) || fallbackHeart(), 8);

    // The acorn shield's bubble.
    const shieldMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({
        uniforms: {opacity: {value: 0.25}, uCol: {value: new THREE.Color(0xffd27a)}},
        vertexShader: 'varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float opacity; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5); gl_FragColor = vec4(uCol * f * opacity * 4.0, 0.0);\n#include <colorspace_fragment>\n}',
        transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor}));
    shieldMesh.visible = false;
    shieldMesh.renderOrder = 5;
    scene.add(shieldMesh);
    let shieldPop = 0;

    // The Old Owl: the models' rig if there is one, else a small owl of our own.
    const owl = new THREE.Group(), owlOwned = [];
    let owlRig = null;
    owl.visible = false;
    scene.add(owl);
    {
        const has = (Models.RIG_KINDS || []).includes('owl');
        const rig = owlRig = has ? call(Models.createRig, 'owl') : null;
        if (rig) { owl.add(rig.root); rig.root.scale.setScalar(rig.scale || 0.8); }
        else { const o = fallbackOwl(); o.scale.setScalar(1.35); owl.add(o); owlOwned.push(o.geometry); }
        const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({map: blobTex, color: 0xffd890,
            transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending}));
        pool.position.y = 0.03;
        pool.renderOrder = 2;
        owl.add(pool);
        owlOwned.push(pool.geometry, pool.material);
    }

    function rigFor(kind, cap) {
        let b = rigs.get(kind);
        if (b === undefined) {
            try { b = new RigBatch(scene, kind, engine()?.ENEMIES?.[kind]?.boss ? 2 : cap || 16); } catch (e) { console.warn('quill-render: rig', kind, e); b = null; }
            rigs.set(kind, b);
            if (b) rigList.push(b);
        }
        return b;
    }
    // Batches by kind, then element ('' for none): no key strings built per shot.
    function shotFor(kind, element) {
        let byEl = shotBatches.get(kind);
        if (!byEl) shotBatches.set(kind, byEl = {});
        let b = byEl[element];
        if (b === undefined) {
            const t = shotOf([kind], element) || (kind !== 'quill' ? shotOf(['quill'], element) : null) || quillFallback;
            b = byEl[element] = new TemplateBatch(scene, t, 32);
            shotList.push(b);
        }
        return b;
    }
    // The bullet a critter fires first, for its muzzle flash.
    const FIRST_SHOT = new Map();
    function firstShot(kind) {
        let k = FIRST_SHOT.get(kind);
        if (k === undefined) {
            const d = engine()?.ENEMIES?.[kind];
            k = d?.attack?.b || d?.phases?.[0]?.moves?.find(m => m.b)?.b || 'orb';
            FIRST_SHOT.set(kind, k);
        }
        return k;
    }

    // Ambient motes per chapter.
    const MOTES = 60;
    const moteMat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending});
    const motes = new THREE.InstancedMesh(octa, moteMat, MOTES);
    motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    scene.add(motes);
    const mx = new Float32Array(MOTES), my = new Float32Array(MOTES), mz = new Float32Array(MOTES), mp = new Float32Array(MOTES);
    for (let i = 0; i < MOTES; i++) { mx[i] = (Math.random() - 0.5) * 16; my[i] = Math.random() * 3; mz[i] = (Math.random() - 0.5) * 26; mp[i] = Math.random() * 100; }

    // Under a boss.
    const bossRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color: 0xff5a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6}));
    bossRing.visible = false;
    bossRing.renderOrder = 3;
    scene.add(bossRing);

    // ------------------------------------------------------ DOM overlay: vignettes
    const overlay = document.createElement('div');
    overlay.className = 'ql-fx';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;overflow:hidden;';
    const shade = document.createElement('div');
    shade.style.cssText = 'position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,rgba(0,0,0,0) 55%,rgba(10,6,20,.38) 100%);';
    const vignette = document.createElement('div');
    vignette.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 60%,rgba(220,20,20,.4) 100%);';
    const darken = document.createElement('div');
    darken.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 20%,rgba(14,0,22,.8) 100%);';
    const flash = document.createElement('div');
    flash.style.cssText = 'position:absolute;inset:0;opacity:0;background:#fff8e6;';
    overlay.append(shade, vignette, darken, flash);
    const FLASH_KF = [{opacity: 1}, {opacity: 0}];
    const HURT_OPT = {duration: 480, easing: 'ease-out'};
    const WHITE_OPT = {duration: 380, easing: 'ease-out'};
    const DARK_KF = [{opacity: 0}, {opacity: 1, offset: 0.2}, {opacity: 1, offset: 0.65}, {opacity: 0}];
    const DARK_OPT = {duration: 2400, easing: 'ease-in-out'};
    const DEAD_KF = [{opacity: 0}, {opacity: 1}];
    const DEAD_OPT = {duration: 1400, easing: 'ease-in', fill: 'forwards'};
    let lastVignette = -1, deadAnim = null;

    function placeOverlay() {
        if (!canvas.parentElement) return;
        if (overlay.previousSibling !== canvas) canvas.after(overlay);
        const s = overlay.style;
        s.left = canvas.offsetLeft + 'px';
        s.top = canvas.offsetTop + 'px';
        s.width = canvas.clientWidth + 'px';
        s.height = canvas.clientHeight + 'px';
    }

    // ------------------------------------------------------ coins fly to the HUD
    const COINS = 64;
    const cx0 = new Float32Array(COINS), cz0 = new Float32Array(COINS), cvx = new Float32Array(COINS),
        cvz = new Float32Array(COINS), ct = new Float32Array(COINS), cval = new Float32Array(COINS);
    let coinN = 0;
    const coinTarget = {x: 0.8, y: 0.04};  // the HUD's coin counter, top right
    let onCoin = null;

    // ------------------------------------------------------ state
    let viewW = 0, viewH = 0, prCap = Math.min(window.devicePixelRatio || 1, 2);
    let time = 0;
    let curRun = null, snapTime = -1, snapLen = -1;
    const slots = new Slots();
    const hs = {a: 0, move: 0, x: 0, z: 0};
    let stepT = 0, heroHit = 0, heroHitRed = true, shootT = 1, deadT = -1, levelT = 1, clearT = -1, healT = 1;
    let bossFocusT = 0, bossFocusId = null, bossIntro = 0, bossIntroBig = false;
    let trauma = 0;
    const cam = {x: 0, z: 0, d: 30, kd: 30, tz: 0, ppm: 0, follow: false, snap: true, rangeX: 0, rangeZ: 0, fitAspect: 0, orbit: 0};
    let qMode = 'auto', qLevel = 0, slowAcc = 0, fastAcc = 0, drops = 0, ema = 1 / 60, jitter = 0, coolDown = 1.5;
    let disposed = false;
    let pvKind = null;
    let room = null, oldRoom = null, roomSeed = 1, kit = null;
    const scroll = {t: 1, fromZ: 0, exitZ: 0};
    let idleRoom = false;
    // Popping critters: a kill swells white for a moment, then bursts.
    const POPPERS = 24;
    const popK = new Array(POPPERS).fill(null), popPX = new Float32Array(POPPERS), popPZ = new Float32Array(POPPERS), popPA = new Float32Array(POPPERS),
        popPS = new Float32Array(POPPERS), popPT = new Float32Array(POPPERS), popPY = new Float32Array(POPPERS);
    let popperN = 0;
    // Lightning arcs (kept a few frames, re-jittered).
    const BOLTS = 12;
    const boltA = new Float32Array(BOLTS * 3), boltB = new Float32Array(BOLTS * 3), boltT = new Float32Array(BOLTS);
    let boltN = 0;

    // ------------------------------------------------------ chapter and rooms

    function setChapter(ch) {
        const E = engine();
        if (typeof ch === 'number') ch = E?.CHAPTERS?.[ch] ?? null;
        else if (typeof ch === 'string') ch = E?.CHAPTERS?.find(c => c.id === ch) ?? null;
        pvKind = null;
        if (!ch) return;
        if (ch === chapter && kit) return;
        chapter = ch;
        style = styleOf(ch);
        const pal = ch.palette || {};
        const oldKit = kit;
        kit = chapterKit(ch, style, qLevel);
        if (outsideMat.map) outsideMat.map.dispose();
        outsideMat.map = paintOutside(style, pal);
        outsideMat.map.anisotropy = Math.min(4, maxAniso);
        outsideMat.map.repeat.set(90 / 4, 160 / 4);
        outsideMat.needsUpdate = true;
        hemi.color.setHex(style.sky);
        hemi.groundColor.setHex(style.gnd);
        hemi.intensity = style.hemiI;
        sun.color.setHex(style.sun);
        sun.intensity = style.sunI;
        moteMat.color.setHex(style.mote);
        // Warm the rigs this chapter uses, so the first spawn does not hitch.
        for (const k of ch.enemies || []) rigFor(k, 16);
        for (const k of ch.mini || []) rigFor(k, 2);
        if (ch.boss) rigFor(ch.boss, 2);
        // The menus' room is built when it is first drawn, so a run starting now builds only its own.
        disposeRoom(scene, oldRoom); oldRoom = null;
        disposeRoom(scene, room); room = null;
        if (curRun && !curRun.over) buildFor(curRun.room, true);
        disposeKit(oldKit);
        warm();
    }

    function warm() {
        const w = loadout?.weapon?.id ?? loadout?.weapon;
        shotFor(SHOT_KINDS[w] || 'quill', '');
        for (const b of rigList) for (const im of b.meshes) im.visible = true;
        for (const b of shotList) for (const im of b.meshes) im.visible = true;
        try { gl.compile(scene, camera); } catch (_) { /* best effort */ }
    }

    // A pleasant room for the menus: a few rocks, a pool, the gate open.
    function idleGrid() {
        const W = roomW(), H = roomH(), g = new Array(W * H).fill(0);
        const put = (i, j, v) => { if (i >= 0 && j >= 0 && i < W && j < H) g[j * W + i] = v; };
        put(2, 4, 1); put(3, 4, 1); put(W - 3, 7, 2); put(W - 4, 7, 2); put(2, H - 6, 2);
        put(W - 3, H - 5, 1); put(1, 9, 3); put(2, 9, 3); put(1, 10, 3); put(2, 10, 3); put(W - 2, 12, 1);
        return g;
    }
    function showIdleRoom() {
        disposeRoom(scene, oldRoom); oldRoom = null;
        disposeRoom(scene, room);
        room = buildRoom(scene, {index: 0, kind: 'fight', grid: idleGrid(), open: true}, kit, 0, hashStr(String(chapter?.id ?? 'idle')), false);
        room.openT = 1;
        idleRoom = true;
        outside.position.z = 0;
    }

    function buildFor(r, replace) {
        if (!r) return;
        // Owl rooms share the index of the room before them; the stage is unique.
        const stage = r.stage ?? r.index ?? 0;
        roomSeed = (hashStr(String(chapter?.id ?? 'q')) ^ Math.imul((stage | 0) + 1, 0x9E3779B1) ^ (curRun?.seed | 0)) >>> 0;
        if (replace || !room || idleRoom) {
            disposeRoom(scene, oldRoom); oldRoom = null;
            disposeRoom(scene, room);
            room = buildRoom(scene, r, kit, 0, roomSeed, (stage & 1) === 1);
            room.closeT = 1;
            idleRoom = false;
            scroll.t = 1;
            outside.position.z = 0;
            cam.snap = true;
            return;
        }
        // The next room, above the gate; the camera scrolls up to it.
        disposeRoom(scene, oldRoom);
        oldRoom = room;
        const H = roomH();
        const oz = oldRoom.oz - (H + 2 * WT + PATH);
        room = buildRoom(scene, r, kit, oz, roomSeed, (stage & 1) === 1);
        room.below.visible = false;
        scroll.t = 0;
        scroll.fromZ = cam.z;
        scroll.exitZ = oldRoom.oz - H / 2 - 0.5;
        outside.position.z = Math.round(oz / 4) * 4;
    }

    // ------------------------------------------------------ hero setup

    function setHero(lo) {
        loadout = lo || null;
        if (hero) { call(hero.setGear?.bind(hero), loadout); patchHero(hero); }
        if (pv.hero) { call(pv.hero.setGear?.bind(pv.hero), pv.kind === 'gear' ? gearLoadout(pv.id) : loadout); patchHero(pv.hero); pv.fit = true; }
        const w = loadout?.weapon?.id ?? loadout?.weapon;
        shotFor(SHOT_KINDS[w] || 'quill', '');
    }

    // ------------------------------------------------------ runs and events

    function startRun(run) {
        if (run) {
            const E = engine();
            const ch = run.chapter !== undefined && E?.CHAPTERS ? (typeof run.chapter === 'object' ? run.chapter
                : E.CHAPTERS.find(c => c.id === run.chapter) || E.CHAPTERS[run.chapter]) : null;
            curRun = null;
            if (ch && ch !== chapter) setChapter(ch);
        }
        curRun = run;
        snapTime = -1;
        slots.clear();
        clearEffects();
        if (run) {
            const h = run.hero;
            hs.a = h.angle || 0; hs.move = 0;
            buildFor(run.room, true);
        }
    }

    function snapshot(run) {
        if (run.time === snapTime && run.enemies.length === snapLen) return;
        snapTime = run.time;
        snapLen = run.enemies.length;
        slots.sync(run.enemies);
        if (room && run.room && run.room !== room.src) buildFor(run.room, false);
        if (room && run.room && run.room.open && room.openT < 0) openGate();
    }

    function clearEffects() {
        glows.clear(); debris.clear(); puffs.clear(); rings.clear(); discs.clear();
        coinN = 0; popCount = 0; popperN = 0; boltN = 0;
        for (let i = 0; i < POPPERS; i++) popK[i] = null;
        for (let i = 0; i < POPS; i++) popT[i] = popL[i] = 0;
        if (deadAnim) { deadAnim.cancel(); deadAnim = null; }
        trauma = 0; bossFocusT = 0; bossIntro = 0; deadT = -1; clearT = -1; heroHit = 0; levelT = 1; healT = 1; shootT = 1;
        heroFx.value.w = 0;
    }

    function openGate() {
        if (!room || room.openT >= 0) return;
        room.openT = 0;
        const z = room.oz - roomH() / 2 - WT / 2;
        for (let k = 0; k < 2; k++) puffs.burst(0, 0.3, z, 6, COL.dust, 2.2, 0.8, 0.7, 0.32, 0, gateW());
        glows.burst(0, 0.8, z, 18, COL.gold, 3, 2.5, 1, 0.1, -0.5, gateW());
        rings.spawn(0, 0.05, z + 0.6, 0, 0.3, 1.9, 0.6, COL.gold, 0.55);
    }

    const bossy = s => { const b = rigs.get(s.kind); return !!b && b.boss; };
    function midY(s) {
        const b = rigs.get(s.kind);
        return b ? b.scale * b.height * 0.5 + s.y : 0.5;
    }
    function emitNumber(value, x, y, z, color, size, life, suffix) {
        let v = Math.max(0, Math.round(value));
        const i = popNext;
        popNext = (popNext + 1) % POPS;
        if (popCount < POPS) popCount++;
        // Digits written backwards, then reversed in place.
        let n = 0;
        do { popG[i * GL + n++] = v % 10; v = (v / 10) | 0; } while (v > 0 && n < GL - 1);
        for (let a = 0, b = n - 1; a < b; a++, b--) { const t = popG[i * GL + a]; popG[i * GL + a] = popG[i * GL + b]; popG[i * GL + b] = t; }
        if (suffix >= 0 && n < GL) popG[i * GL + n++] = suffix;
        popN[i] = n;
        popX[i] = x + (Math.random() - 0.5) * 0.35; popY[i] = y; popZ[i] = z;
        popT[i] = 0; popL[i] = life; popS[i] = size; popVX[i] = (Math.random() - 0.5) * 0.6;
        popR[i] = color.r; popGr[i] = color.g; popB[i] = color.b;
    }
    // Words from the atlas (A-Z, + - !), written once per event; no layout per frame.
    function emitWord(word, x, y, z, color, size, life, prefixNum) {
        const i = popNext;
        popNext = (popNext + 1) % POPS;
        if (popCount < POPS) popCount++;
        let n = 0;
        for (let k = 0; k < word.length && n < GL; k++) {
            const g = GLYPHS.indexOf(word[k]);
            if (g >= 0) popG[i * GL + n++] = g;
        }
        if (prefixNum > 0) {
            // A '+' word followed by a number: "+12".
            let v = Math.round(prefixNum), m = 0;
            const start = n;
            do { popG[i * GL + n++] = v % 10; v = (v / 10) | 0; m++; } while (v > 0 && n < GL);
            for (let a = start, b = n - 1; a < b; a++, b--) { const t = popG[i * GL + a]; popG[i * GL + a] = popG[i * GL + b]; popG[i * GL + b] = t; }
        }
        popN[i] = n;
        popX[i] = x; popY[i] = y; popZ[i] = z;
        popT[i] = 0; popL[i] = life; popS[i] = size; popVX[i] = 0;
        popR[i] = color.r; popGr[i] = color.g; popB[i] = color.b;
    }

    function spawnPopper(s, oz) {
        const b = rigs.get(s.kind);
        if (!b) return;
        let i = popperN < POPPERS ? popperN++ : 0;
        popK[i] = s.kind; popPX[i] = s.rx; popPZ[i] = s.rz + oz; popPA[i] = s.a; popPS[i] = s.sc; popPT[i] = 0; popPY[i] = s.y;
    }

    function addBolt(ax, ay, az, bx, by, bz) {
        const i = boltN < BOLTS ? boltN++ : (Math.random() * BOLTS) | 0;
        boltA[i * 3] = ax; boltA[i * 3 + 1] = ay; boltA[i * 3 + 2] = az;
        boltB[i * 3] = bx; boltB[i * 3 + 1] = by; boltB[i * 3 + 2] = bz;
        boltT[i] = 0.22;
    }

    function consume(events, run) {
        if (disposed) return;
        if (run && run !== curRun) startRun(run);
        if (!curRun) return;
        snapshot(curRun);
        if (!events || !events.length) return;
        const lowFx = qLevel >= 3;
        const oz = room ? room.oz : 0;
        // Hero effects follow where he is drawn (on the path while the camera scrolls).
        const h = curRun.hero, scrolling = scroll.t < 1, hx = scrolling ? hs.x : h.x, hz = scrolling ? hs.z : h.z + oz;
        for (let i = 0; i < events.length; i++) {
            const e = events[i];
            const s = e.id ? slots.map.get(e.id) : null;
            switch (e.t) {
                case 'shoot': {
                    shootT = 0;
                    const a = e.angle || h.angle || hs.a;
                    const fx = hx + Math.sin(a) * 0.45, fz = hz + Math.cos(a) * 0.45;
                    glows.spawn(fx, SHOT_Y, fz, Math.sin(a) * 1.5, 0.4, Math.cos(a) * 1.5, 0.12, 0.2, 0, 4, COL.quill, 0.9);
                    if (!lowFx) glows.burst(fx, SHOT_Y, fz, 2, COL.spark, 2.5, 1, 0.16, 0.06, 0, 0);
                    discs.spawn(fx, SHOT_Y - 0.05, fz, 0, 0.1, 0.36, 0.12, COL.spark, 0.5);
                    break;
                }
                case 'hit': {
                    const x = s ? s.rx : e.x, z = (s ? s.rz : e.z) + oz, y = s ? midY(s) : 0.5;
                    const el = e.element;
                    const ec = el && COL[el] ? COL[el] : COL.spark;
                    if (s) {
                        const big = bossy(s);
                        s.flash = Math.max(s.flash, big ? 0.55 : 1);
                        // A small shove away from Quillby.
                        const dx = s.x - h.x, dz = s.z - h.z, dl = Math.hypot(dx, dz) || 1, push = big ? 0.04 : e.crit ? 0.2 : 0.12;
                        s.kx += dx / dl * push; s.kz += dz / dl * push;
                    }
                    if (el === 'fire' || el === 'poison') { if (!lowFx) glows.burst(x, y, z, 2, ec, 2, 1.5, 0.3, 0.08, -0.5, 0.3); }
                    else glows.burst(x, y, z, e.crit ? 9 : lowFx ? 2 : 4, ec, e.crit ? 5 : 3.2, 1.6, 0.22, e.crit ? 0.14 : 0.09, 0, 0);
                    if (e.crit) {
                        rings.spawn(x, 0.08, z, 0, 0.2, 1.3, 0.25, COL.gold, 0.9);
                        emitNumber(e.damage || 0, x, y + 0.75, z, COL.gold, 1.5, 1, 12);
                        trauma = Math.min(1, trauma + 0.05);
                    } else emitNumber(e.damage || 0, x, y + 0.6, z, el && COL[el] ? COL[el] : COL.white, 1, 0.7, -1);
                    break;
                }
                case 'zap': {
                    const t = e.to ? slots.map.get(e.to) : null;
                    const ax = s ? s.rx : e.x, az = (s ? s.rz : e.z) + oz, ay = s ? midY(s) : 0.5;
                    if (t) {
                        addBolt(ax, ay, az, t.rx, midY(t), t.rz + oz);
                        glows.burst(t.rx, midY(t), t.rz + oz, lowFx ? 2 : 5, COL.bolt, 3.5, 1.5, 0.2, 0.08, 0, 0);
                    }
                    break;
                }
                case 'splash': {
                    const x = e.x, z = e.z + oz, r = e.n || 1.2;
                    rings.spawn(x, 0.07, z, 0, 0.3, r, 0.3, COL.gold, 0.8);
                    discs.spawn(x, 0.05, z, 0, r * 0.4, r, 0.28, COL.spark, 0.35);
                    debris.burst(x, 0.4, z, lowFx ? 4 : 8, COL.acorn, 3, 3, 0.5, 0.07, 12, 0.3);
                    break;
                }
                case 'kill':
                    if (s && !s.popped) {
                        s.popped = true;
                        spawnPopper(s, oz);
                        trauma = Math.min(1, trauma + (bossy(s) ? 0.6 : 0.07));
                    }
                    break;
                case 'fire':
                    if (s) {
                        s.atk = 0;
                        const c = BULLET_COL[lookOf(s.src?.mv?.b || firstShot(s.kind))] || COL.red;
                        const y = midY(s);
                        if (!lowFx) glows.burst(s.rx, y, s.rz + oz, 4, c, 2, 1, 0.2, 0.12, 0, 0, 1.2);
                        discs.spawn(s.rx, 0.06, s.rz + oz, 0, 0.3, (s.src?.radius || 0.5) * 1.8, 0.22, c, 0.35);
                    }
                    break;
                case 'phase':
                    if (s) {
                        s.flash = 1;
                        trauma = Math.min(1, trauma + 0.35);
                        rings.spawn(s.rx, 0.1, s.rz + oz, 0, 0.6, 6, 0.7, COL.boss, 1);
                        puffs.burst(s.rx, 0.3, s.rz + oz, lowFx ? 4 : 8, COL.puff, 3, 0.8, 0.6, 0.35, 0, 1.5);
                    }
                    break;
                case 'hurt':
                    heroHit = 1; heroHitRed = true;
                    trauma = Math.min(1, trauma + 0.32);
                    debris.burst(hx, 0.5, hz, 6, COL.hurt, 3, 2.5, 0.45, 0.07, 12, 0);
                    puffs.burst(hx, 0.4, hz, 3, COL.puff, 1.4, 0.6, 0.35, 0.22, 0, 0.3);
                    emitNumber(e.damage || 0, hx, 1.3, hz, COL.hurt, 1.3, 0.9, -1);
                    if (time - lastVignette > 0.5 && overlay.isConnected) { lastVignette = time; vignette.animate(FLASH_KF, HURT_OPT); }
                    break;
                case 'dodge':
                    emitWord('DODGE', hx, 1.4, hz, COL.dodge, 1.05, 0.8, 0);
                    rings.spawn(hx, 0.1, hz, 0, 0.4, 1.5, 0.3, COL.dodge, 0.8);
                    heroHit = 0.6; heroHitRed = false;
                    break;
                case 'block':
                    emitWord('BLOCK', hx, 1.4, hz, COL.gold, 1.05, 0.8, 0);
                    rings.spawn(hx, 0.4, hz, 0, 0.5, 1.6, 0.35, COL.gold, 1);
                    glows.burst(hx, 0.5, hz, lowFx ? 4 : 10, COL.acorn, 3, 2, 0.4, 0.08, 4, 0.5);
                    shieldPop = 1;
                    break;
                case 'heal':
                    healT = 0;
                    glows.burst(hx, 0.6, hz, e.kind ? 4 : lowFx ? 6 : 12, COL.heal, 1.2, 3, 0.9, 0.09, -1.2, 0.9);
                    if (e.n) emitWord('+', hx, 1.4, hz, COL.heal, e.kind ? 0.9 : 1.15, 0.9, e.n);
                    break;
                case 'spark':
                    glows.burst(hx, 0.5, hz, 2, COL.xp, 1.5, 1.5, 0.3, 0.07, 0, 0.3);
                    break;
                case 'coin':
                    glows.burst(hx, 0.4, hz, 3, COL.gold, 1.5, 1.8, 0.3, 0.08, 0, 0.2);
                    spawnCoins(hx, hz, e.n || 1);
                    break;
                case 'levelup':
                    levelT = 0;
                    rings.spawn(hx, 0.06, hz, 0, 0.3, 3.2, 0.7, COL.level, 1);
                    rings.spawn(hx, 0.08, hz, 0, 0.2, 2, 0.5, COL.white, 0.8);
                    glows.burst(hx, 0.4, hz, lowFx ? 14 : 28, COL.level, 2.5, 6, 1.1, 0.12, 2.5, 0.8);
                    discs.spawn(hx, 0.05, hz, 0, 1.4, 1.8, 0.6, COL.level, 0.45);
                    emitWord('LEVEL UP!', hx, 1.7, hz, COL.level, 1.25, 1.3, 0);
                    break;
                case 'skill':
                    for (let k = 0; k < 3; k++) glows.burst(hx, 0.5, hz, 8, COL.confetti[k], 2, 3.5, 0.8, 0.1, 1, 0.8);
                    rings.spawn(hx, 0.06, hz, 0, 0.3, 2, 0.5, COL.gold, 0.8);
                    break;
                case 'open':
                    openGate();
                    break;
                case 'boss':
                    // Played once the camera has arrived (drawRun), so the drop is seen.
                    bossIntro = e.id;
                    bossIntroBig = !!e.n;
                    break;
                case 'bossdown':
                    trauma = 1;
                    if (e.n && overlay.isConnected) flash.animate(FLASH_KF, WHITE_OPT);
                    if (s) {
                        const x = s.rx, z = s.rz + oz;
                        rings.spawn(x, 0.1, z, 0, 1, e.n ? 12 : 7, 1.1, COL.gold, 1);
                        rings.spawn(x, 0.12, z, 0, 0.5, e.n ? 7 : 4, 0.8, COL.white, 1);
                        for (let k = 0; k < 5; k++) glows.burst(x, 1, z, e.n ? 14 : 7, COL.confetti[k], 7, 7, 1.6, 0.16, 4, 1.5);
                    }
                    break;
                case 'owl': {
                    const o = curRun.room && curRun.room.owl;
                    if (o) glows.burst(o.x, 1.2, o.z + oz, 20, COL.spark, 2, 2, 1.2, 0.1, -0.4, 1.5);
                    break;
                }
                case 'dead':
                    deadT = 0;
                    trauma = Math.min(1, trauma + 0.6);
                    debris.burst(hx, 0.6, hz, 16, COL.quill, 5, 4, 1.2, 0.09, 12, 0.2);
                    puffs.burst(hx, 0.4, hz, 6, COL.puff, 2, 1, 0.6, 0.35, 0, 0.5);
                    if (overlay.isConnected) deadAnim = darken.animate(DEAD_KF, DEAD_OPT);
                    break;
                case 'clear':
                    clearT = 0;
                    for (let k = 0; k < 5; k++) glows.burst(hx, 1.2, hz, 16, COL.confetti[k], 6, 7, 1.6, 0.14, 4, 3);
                    rings.spawn(hx, 0.1, hz, 0, 1, 9, 1, COL.gold, 1);
                    break;
            }
        }
    }

    function spawnCoins(x, z, n) {
        const k = Math.min(n, 4);
        for (let i = 0; i < k; i++) {
            let j = coinN;
            if (j >= COINS) { j = (Math.random() * COINS) | 0; if (onCoin) onCoin(cval[j]); } else coinN++;
            const a = Math.random() * TAU, sp = 0.8 + Math.random() * 1.2;
            cx0[j] = x; cz0[j] = z;
            cvx[j] = Math.sin(a) * sp; cvz[j] = Math.cos(a) * sp;
            ct[j] = -i * 0.05;
            cval[j] = Math.floor(n / k) + (i < n % k ? 1 : 0);
        }
    }

    // ------------------------------------------------------ per frame

    function updateCoins(dt) {
        if (coinN) {
            V2.set(coinTarget.x * 2 - 1, 1 - coinTarget.y * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(8).add(camera.position);
            for (let i = 0; i < coinN; i++) {
                ct[i] += dt;
                const t = ct[i];
                if (t >= 0.95) {
                    if (onCoin) onCoin(cval[i]);
                    const j = --coinN;
                    if (i !== j) { cx0[i] = cx0[j]; cz0[i] = cz0[j]; cvx[i] = cvx[j]; cvz[i] = cvz[j]; ct[i] = ct[j]; cval[i] = cval[j]; }
                    i--;
                    continue;
                }
                const pt = Math.max(0, Math.min(t, 0.3));
                let x = cx0[i] + cvx[i] * pt, z = cz0[i] + cvz[i] * pt, y = 0.4 + 6 * pt - 12 * pt * pt, sc = 0.22 / coinBatch.extent;
                if (t > 0.3) {
                    const f = (t - 0.3) / 0.65, e = f * f * (3 - 2 * f);
                    const d0 = V3.set(x, y, z).distanceTo(camera.position);
                    x += (V2.x - x) * e; y += (V2.y - y) * e; z += (V2.z - z) * e;
                    sc *= (1 + (8 / d0 - 1) * e) * (1 - 0.2 * e);
                }
                M.makeRotationY(time * 9 + i);
                M.scale(V3.set(sc, sc, sc));
                M.setPosition(x, Math.max(y, 0.2), z);
                coinBatch.add(M, 0.2);
            }
        }
    }

    function updateMotes(dt) {
        const kind = qLevel >= 3 || pvKind ? null : style.motes;
        if (!kind) { motes.count = 0; return; }
        motes.count = MOTES;
        const arr = motes.instanceMatrix.array;
        const cx = 0, cz = cam.z;
        for (let i = 0; i < MOTES; i++) {
            const p = mp[i];
            let s;
            if (kind === 'spores') { my[i] += dt * (0.25 + (p % 1) * 0.3); mx[i] += Math.sin(time * 0.6 + p) * dt * 0.3; if (my[i] > 3) my[i] = 0; s = 0.05 * Math.max(0, Math.sin(time * 1.3 + p * 3)) + 0.015; }
            else if (kind === 'flies') { mx[i] += Math.sin(time * 1.7 + p) * dt * 0.9; mz[i] += Math.cos(time * 1.3 + p * 1.3) * dt * 0.9; my[i] = 0.5 + (p % 1.5) + Math.sin(time * 2 + p) * 0.2; s = 0.04 * Math.max(0, Math.sin(time * 2.3 + p * 3)); }
            else if (kind === 'dust') { mx[i] += Math.sin(time * 0.2 + p) * dt * 0.15; my[i] = 0.5 + (p % 2.5) + Math.sin(time * 0.4 + p) * 0.3; s = 0.025; }
            else { mx[i] += Math.sin(time * 0.3 + p) * dt * 0.4 + dt * 0.2; my[i] = 0.6 + (p % 2) + Math.sin(time * 0.6 + p) * 0.3; s = 0.03; }
            const dx = mx[i] - cx, dz = mz[i] - cz;
            if (dx > 8) mx[i] -= 16; else if (dx < -8) mx[i] += 16;
            if (dz > 14) mz[i] -= 28; else if (dz < -14) mz[i] += 28;
            writeTRS(arr, i * 16, mx[i], my[i], mz[i], p, s);
        }
        motes.instanceMatrix.needsUpdate = true;
    }

    const lerpX = (o, alpha) => o.px === undefined ? o.x : o.px + (o.x - o.px) * alpha;
    const lerpZ = (o, alpha) => o.pz === undefined ? o.z : o.pz + (o.z - o.pz) * alpha;

    // How far a rush from (x, z) along a can go before a wall, rock or hedge (room metres).
    function clearRun(grid, x, z, a, len) {
        const W = roomW(), H = roomH(), dx = Math.sin(a), dz = Math.cos(a);
        for (let d = 0.25; d < len; d += 0.25) {
            const px = x + dx * d, pz = z + dz * d;
            const i = Math.floor(px + W / 2), j = Math.floor(pz + H / 2);
            if (i < 0 || j < 0 || i >= W || j >= H) return d;
            const v = grid[j * W + i];
            if (v === 1 || v === 2) return d;
        }
        return len;
    }

    // Engine state -> pose: 1 wind-up, 2 firing, 3 under ground, 4 hop, 5 asleep, 6 rush, 7 stunned.
    const STATE = {windup: 1, attack: 2, under: 3, hop: 4, idle: 5, dash: 6, charge: 6, stun: 7};

    function drawRun(run, alpha, dt, oz) {
        const h = run.hero;
        const st0 = clamp01(scroll.t);
        let hx = lerpX(h, alpha), hz = lerpZ(h, alpha);
        if (Math.abs(h.x - (h.px ?? h.x)) + Math.abs(h.z - (h.pz ?? h.z)) > 2) { hx = h.x; hz = h.z; }
        hz += oz;
        // Walking up the path while the camera scrolls.
        const walking = st0 < 1;
        if (walking) {
            const e = smooth(st0);
            hx = hx * e; hz = scroll.exitZ + (hz - scroll.exitZ) * e;
        }
        hs.x = hx; hs.z = hz;
        const turn = 1 - Math.exp(-(h.moving ? 18 : 26) * dt);
        hs.a = lerpAngle(hs.a, walking && st0 < 0.8 ? Math.PI : h.angle || 0, turn);
        const ha = hs.a;
        hs.move = damp(hs.move, (h.moving || walking) && !run.over ? 1 : 0, 14, dt);
        shootT = Math.min(1, shootT + dt / 0.22);
        levelT = Math.min(1, levelT + dt / 0.8);
        healT = Math.min(1, healT + dt / 0.6);
        shieldPop = Math.max(0, shieldPop - dt * 3);
        heroHit = Math.max(0, heroHit - dt * 4);
        if (deadT >= 0) deadT = Math.min(1, deadT + dt / 1.1);
        if (clearT >= 0) clearT += dt;
        const hr = h.radius || 0.42;
        heroWrap.position.set(hx, 0, hz);
        heroWrap.rotation.y = ha;
        const pulse = levelT < 1 ? 1 + Math.sin(levelT * Math.PI) * 0.18 * (1 - levelT) : 1;
        heroWrap.scale.setScalar(hr * HERO_LOOK * pulse);
        if (heroHitRed) heroFx.value.set(1, 0.22, 0.18, heroHit * 0.55);
        else heroFx.value.set(0.85, 0.95, 1, heroHit * 0.7);
        if (healT < 1) heroFx.value.set(0.5, 1, 0.55, Math.max(heroFx.value.w, (1 - healT) * 0.4));
        // Brief blinks while hits cannot land.
        heroWrap.visible = !(h.inv > 0 && deadT < 0 && heroHit <= 0 && ((time * 14) | 0) % 2 === 0);
        if (hero) {
            const sh = shootT < 1 ? shootT : 0;
            hero.update(setAnim(time, hs.move, sh, heroHit, deadT >= 0 ? deadT : 0, sh, !h.moving && !walking && !run.over));
        }
        heroRing.visible = deadT < 0;
        heroRing.position.set(hx, 0.025, hz);
        heroRing.rotation.y = ha;
        heroRing.scale.setScalar(hr * 3.2);
        const low = h.maxHp ? h.hp / h.maxHp : 1;
        heroRing.material.color.setRGB(1, low < 0.3 ? 0.4 + 0.3 * Math.sin(time * 8) : 1, low < 0.3 ? 0.4 : 0.92);
        // The acorn shield, when it is ready: a faint golden bubble.
        const shieldOn = !!h.shield && deadT < 0;
        shieldMesh.visible = shieldOn || shieldPop > 0;
        if (shieldMesh.visible) {
            shieldMesh.position.set(hx, hr * 1.05, hz);
            shieldMesh.scale.setScalar(hr * (2.4 + shieldPop * 1.2 + Math.sin(time * 3) * 0.05));
            shieldMesh.material.uniforms.opacity.value = shieldOn ? 0.1 + 0.03 * Math.sin(time * 3) : shieldPop * 0.4;
        }

        if (bossIntro && scroll.t >= 1) {
            const s = slots.map.get(bossIntro);
            if (s) {
                s.age = 0;
                bossFocusT = 2.4;
                bossFocusId = bossIntro;
                if (bossIntroBig && overlay.isConnected) darken.animate(DARK_KF, DARK_OPT);
            }
            bossIntro = 0;
        }
        // Little puffs at his feet while he runs.
        if ((h.moving || walking) && deadT < 0 && qLevel < 3) {
            stepT -= dt;
            if (stepT <= 0) {
                stepT = 0.14;
                puffs.spawn(hx - Math.sin(ha) * hr * 0.8 + (Math.random() - 0.5) * 0.2, 0.08, hz - Math.cos(ha) * hr * 0.8, -Math.sin(ha) * 0.4, 0.5, -Math.cos(ha) * 0.4, 0.4, 0.09, 0, 3, COL.dust);
            }
        } else stepT = 0;
        blobs.begin();
        blobs.add(hx, hz, hr * 1.1);

        // Critters
        for (let i = 0; i < rigList.length; i++) rigList[i].begin();
        let boss = null, bossX = 0, bossZ = 0, bossR = 0;
        let lane = 0, mark = 0, star = 0, mound = 0;
        bars.begin();
        const ens = run.enemies;
        const lowFx = qLevel >= 3;
        for (let i = 0; i < ens.length; i++) {
            const m = ens[i];
            const s = slots.map.get(m.id);
            if (!s || s.popped || m.state === 'dying') continue;
            const b = rigs.get(m.kind) ?? rigFor(m.kind);
            if (!b) continue;
            // Critters of a room still scrolling in appear when the camera arrives.
            if (scroll.t < 1) s.age = 0;
            else s.age += dt;
            s.flash = Math.max(0, s.flash - dt * 7);
            s.atk = Math.min(1, s.atk + dt / 0.35);
            s.kx = damp(s.kx, 0, 14, dt); s.kz = damp(s.kz, 0, 14, dt);
            let x = lerpX(m, alpha), z = lerpZ(m, alpha);
            if (Math.abs(m.x - (m.px ?? m.x)) + Math.abs(m.z - (m.pz ?? m.z)) > 3) { x = m.x; z = m.z; }
            const d = Math.hypot(x - s.rx, z - s.rz);
            s.rx = x; s.rz = z;
            x += s.kx; z += s.kz;
            s.a = lerpAngle(s.a, m.angle || 0, 1 - Math.exp(-14 * dt));
            const sk = STATE[m.state] || 0, mt = m.t || 0, mv = m.mv;
            s.move = damp(s.move, dt > 0 && d / dt > 0.2 ? 1 : 0, 8, dt);
            const rad = m.radius || 0.5;
            if (sk === 3) {
                // Under ground: a travelling mound, and a warning where it will come up.
                s.emit -= dt;
                if (s.emit <= 0 && !lowFx) { s.emit = 0.07; debris.spawn(x + (Math.random() - 0.5) * 0.5, 0.1, z + oz + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 1.5, 1.8, (Math.random() - 0.5) * 1.5, 0.45, 0.07, 9, 1, COL.soil); }
                blobs.add(x, z + oz, 0.38);
                if (mound < 8) {
                    writeTRS(mounds.instanceMatrix.array, mound * 16, x, 0, z + oz, time * 3, rad * (0.85 + 0.08 * Math.sin(time * 14)));
                    mounds.instanceMatrix.array[mound * 16 + 5] *= 0.4;
                    mounds.instanceColor.array[mound * 3] = mounds.instanceColor.array[mound * 3 + 1] = mounds.instanceColor.array[mound * 3 + 2] = 1;
                    mound++;
                }
                const left = (m.go || 1) - mt;
                if (left < 0.6 && mark < MARKS) addMark(mark++, m.tx ?? x, (m.tz ?? z) + oz, rad * 1.3, 1 - left / 0.6, COL.red);
                s.y = 0; s.sc = 0.001;
                continue;
            }
            let sc = b.scale, y = m.y || 0;
            // Pop up out of the ground on arrival; bosses drop from above.
            const big = b.boss || m.mini;
            const T = big ? 0.6 : 0.4;
            if (s.age < T) {
                const p = s.age / T;
                if (big) {
                    y += (1 - p) * (1 - p) * 10;
                    if (s.age + dt >= T) {
                        // The landing: a thump, a ring of dust.
                        trauma = Math.min(1, trauma + (b.boss ? 0.7 : 0.45));
                        rings.spawn(x, 0.1, z + oz, 0, rad, rad * 6, 0.8, COL.boss, 1);
                        puffs.burst(x, 0.2, z + oz, lowFx ? 8 : 16, COL.puff, rad * 4, 0.6, 0.7, rad * 0.5, 0, rad * 1.5);
                        debris.burst(x, 0.2, z + oz, lowFx ? 8 : 16, COL.soil, 5, 4, 0.8, 0.09, 14, rad);
                    }
                } else {
                    sc *= p < 0.7 ? p / 0.7 * 1.15 : 1.15 - (p - 0.7) / 0.3 * 0.15;
                    if (s.age <= dt && !lowFx) puffs.burst(x, 0.15, z + oz, 4, COL.puff, 1.4, 0.5, 0.45, 0.16 * b.scale * 2, 0, rad);
                }
            }
            if (b.flyer) y += 0.2 + Math.sin(time * 3 + s.phase) * 0.07;
            s.y = y; s.sc = sc;
            // Telegraphs: wind-ups glow hot and flicker, rushers show the lane they will take.
            let tint = 0, tintId = 0;
            if (sk === 1) {
                const wind = mv && mv.windup ? mv.windup : 0.5, p = clamp01(mt / wind);
                tint = 0.15 + 0.4 * p + 0.12 * Math.sin(time * 30);
                const rush = mv && (mv.p === 'dash' || mv.p === 'charge');
                if (rush && lane < LANES) {
                    const len = clearRun(run.room.grid, x, z, m.angle || 0, mv.p === 'dash' ? mv.dist || 4 : Math.min(14, (mv.speed || 8) * (mv.time || 1)));
                    lane = addLane(lane, x, z + oz, m.angle || 0, rad * 1.9, len, p);
                }
                if (mv && mv.p === 'hop' && mark < MARKS) addMark(mark++, x, z + oz, rad * 1.8, p, COL.red);
            } else if (sk === 6) {
                tint = 0.45;
                if (!lowFx && Math.random() < dt * 30) debris.spawn(x - Math.sin(s.a) * rad, 0.1, z + oz - Math.cos(s.a) * rad, (Math.random() - 0.5), 1.2, (Math.random() - 0.5), 0.35, 0.07, 8, 2, COL.dust);
            } else if ((m.slowT || 0) > 0) { tint = Math.min(1, m.slowT) * 0.5; tintId = 1; }
            else if ((m.poisonN || 0) > 0) { tint = 0.35 + Math.min(0.4, m.poisonN * 0.06); tintId = 2; }
            else if ((m.burnT || 0) > 0) { tint = Math.min(1, m.burnT) * 0.5 + 0.1 * Math.sin(time * 20); tintId = 3; }
            if (sk === 4 && mark < MARKS && m.tx !== undefined) addMark(mark++, m.tx, m.tz + oz, rad * 1.6, clamp01(mt / 0.5), COL.red);
            // Status particles, a few per second each.
            if (((m.burnT || 0) > 0 || (m.poisonN || 0) > 0 || (m.slowT || 0) > 0) && !lowFx) {
                s.emit -= dt;
                if (s.emit <= 0) {
                    s.emit = 0.1;
                    const yy = midY(s), rr = rad * 0.8;
                    const ox = (Math.random() - 0.5) * rr * 2, oz2 = (Math.random() - 0.5) * rr * 2;
                    if (m.burnT > 0) glows.spawn(x + ox, yy, z + oz + oz2, 0, 1.8, 0, 0.5, 0.1, -0.5, 1, COL.fire);
                    if (m.poisonN > 0) puffs.spawn(x + ox, yy + 0.2, z + oz + oz2, 0, 0.8, 0, 0.6, 0.09, -0.3, 1, COL.poison);
                    if (m.slowT > 0) glows.spawn(x + ox, yy + 0.3, z + oz + oz2, 0, -0.5, 0, 0.6, 0.08, 0, 1, COL.frost);
                }
            }
            if (sk === 7) {
                // Dazed after crashing into a wall: little stars round the head.
                for (let k = 0; k < 3 && star < STARS; k++) {
                    const a = time * 5 + k * TAU / 3, rr = rad * 0.8;
                    addStar(star++, x + Math.sin(a) * rr, y + b.scale * b.height + 0.15, z + oz + Math.cos(a) * rr * 0.6, a);
                }
            }
            const atk = s.atk < 1 ? 0.5 + s.atk * 0.5 : sk === 1 ? 0.45 * clamp01(mt / (mv && mv.windup || 0.5)) : sk === 2 || sk === 6 ? 0.65 : 0;
            b.rig.pose(setAnim(time + s.phase, sk === 5 ? 0 : s.move, atk, s.flash, 0, 0, s.move < 0.2));
            const squash = s.atk < 1 ? 1 + Math.sin(s.atk * Math.PI) * 0.12 : 1;
            writeTRS(M.elements, 0, x, y, z + oz, s.a, sc * squash);
            b.add(M, s.flash, tint, tintId, M2);
            blobs.add(x, z + oz, (b.flyer ? 0.75 : 1) * rad * 1.05 / (1 + y * 0.3));
            if (m.boss || m.mini) { boss = m; bossX = x; bossZ = z + oz; bossR = rad; }
            // Health bar once hurt; the HUD has the boss's.
            const frac = m.maxHp ? clamp01(m.hp / m.maxHp) : 1;
            s.ghost = s.ghost > frac ? Math.max(frac, s.ghost - dt * 0.8) : frac;
            if (frac < 1 && !m.boss && !m.mini) s.hpShow = Math.min(1, s.hpShow + dt * 6);
            if (s.hpShow > 0) {
                const j = bars.next();
                if (j >= 0) {
                    const w = Math.max(0.8, rad * 1.8);
                    const top = y + b.scale * b.height + 0.22;
                    const ap = bars.a.iPos.array, av = bars.a.iVal.array;
                    ap[j * 4] = x; ap[j * 4 + 1] = top; ap[j * 4 + 2] = z + oz; ap[j * 4 + 3] = w;
                    av[j * 4] = frac; av[j * 4 + 1] = s.ghost; av[j * 4 + 2] = s.hpShow; av[j * 4 + 3] = 0.15;
                }
            }
        }
        drawPoppers(dt, lowFx);
        drawFriends(run, alpha, dt, oz);
        for (let i = 0; i < rigList.length; i++) rigList[i].end();
        bars.end();
        endLanes(lane);
        mark = drawBullets(run, alpha, oz, mark);
        endMarks(mark);
        endStars(star);
        endMounds(mound);

        if (boss) {
            bossRing.visible = true;
            bossRing.position.set(bossX, 0.04, bossZ);
            bossRing.scale.setScalar(bossR * (1.35 + Math.sin(time * 4) * 0.05));
            bossRing.material.opacity = 0.4 + Math.sin(time * 4) * 0.15;
        } else bossRing.visible = false;

        drawShots(run, alpha, oz);
        drawPickups(run, alpha, oz);
        blobs.end();
        return boss;
    }

    // Kills swell white for a moment, then burst into bits, puffs and stars.
    function drawPoppers(dt, lowFx) {
        for (let i = 0; i < popperN; i++) {
            const kind = popK[i];
            const b = kind ? rigs.get(kind) : null;
            if (!b) { popK[i] = popK[popperN - 1]; popperN--; i--; continue; }
            popPT[i] += dt;
            const T = b.boss ? 0.55 : 0.13, p = popPT[i] / T;
            if (p >= 1) {
                const x = popPX[i], z = popPZ[i], y = b.scale * b.height * 0.5 + popPY[i], big = b.boss ? 3 : 1;
                debris.burst(x, y, z, (lowFx ? 6 : 10) * big, b.color, 3.5 * big, 4, 0.75, 0.1 * Math.sqrt(big), 14, 0.3 * big);
                puffs.burst(x, y * 0.8, z, (lowFx ? 3 : 5) * big, COL.puff, 1.8 * big, 0.6, 0.45, 0.24 * Math.sqrt(big) * Math.max(0.6, b.scale), 0, 0.3 * big);
                glows.burst(x, y, z, (lowFx ? 4 : 7) * big, COL.spark, 3.5 * big, 3, 0.4, 0.1, 2, 0.2);
                rings.spawn(x, 0.06, z, 0, 0.3, 2.2 * Math.max(0.6, b.scale) * big, 0.32, COL.white, 0.6);
                const j = --popperN;
                if (i !== j) { popK[i] = popK[j]; popPX[i] = popPX[j]; popPZ[i] = popPZ[j]; popPA[i] = popPA[j]; popPS[i] = popPS[j]; popPT[i] = popPT[j]; popPY[i] = popPY[j]; }
                popK[j] = null;
                i--;
                continue;
            }
            b.rig.pose(setAnim(time, 0, 0, 1, p * 0.3, 0, true));
            const sw = 1 + 0.35 * Math.sin(p * Math.PI * 0.5) + (b.boss ? Math.sin(p * 60) * 0.04 : 0);
            writeTRS(M.elements, 0, popPX[i], popPY[i], popPZ[i], popPA[i], popPS[i] * sw);
            b.add(M, 1, 0, 0, M2);
        }
    }

    // Buddies at Quillby's shoulder and the Old Owl in an owl room.
    function drawFriends(run, alpha, dt, oz) {
        const bs = run.buddies || [];
        for (let i = 0; i < bs.length; i++) {
            const f = bs[i];
            const b = rigFor(f.kind, 4);
            if (!b) continue;
            const x = lerpX(f, alpha), z = lerpZ(f, alpha) + oz, y = f.y ?? 1;
            b.rig.pose(setAnim(time + i * 1.3, 1, 0, 0, 0, 0, false));
            writeTRS(M.elements, 0, x, b.flyer ? y - 0.2 : y, z, f.angle || 0, b.scale * (f.kind === 'bird' ? 0.85 : 1));
            b.add(M, 0, 0, 0, M2);
            blobs.add(x, z, 0.18);
        }
        const o = run.room && run.room.kind === 'owl' ? run.room.owl : null;
        owl.visible = !!o;
        if (o) {
            const x = o.x, z = o.z + oz;
            owl.position.set(x, Math.abs(Math.sin(time * 1.6)) * 0.04, z);
            const look = Math.atan2(hs.x - x, hs.z - z);
            owl.rotation.y = lerpAngle(owl.rotation.y, look, 1 - Math.exp(-3 * dt));
            owl.scale.setScalar(1 + Math.sin(time * 2) * 0.02);
            if (owlRig) owlRig.pose(setAnim(time, 0, 0, 0, 0, 0, true));
            blobs.add(x, z, 0.7);
        }
    }

    function drawBullets(run, alpha, oz, mark) {
        orbs.begin();
        dots.begin();
        const bs = run.bullets || [];
        const shadows = qLevel < 3;
        const ta = alpha * tick();
        for (let i = 0; i < bs.length; i++) {
            const b = bs[i];
            if (b.dead) continue;
            const j = orbs.next();
            if (j < 0) break;
            const k = lookOf(b.kind), c = BULLET_COL[k];
            const x = lerpX(b, alpha), z = lerpZ(b, alpha) + oz;
            let r = b.r || 0.18, y = b.y || BULLET_Y;
            if (b.lob) {
                // A clod in the air; where it lands glows on the floor, closing in as it falls.
                const f = clamp01(((b.t || 0) + ta) / (b.life || 1));
                y = 0.6 + 3.2 * f * (1 - f);
                if (mark < MARKS) addMark(mark++, b.tx ?? x, (b.tz ?? z) + (b.tz === undefined ? 0 : oz), r, f, c);
                r = 0.26;
            }
            const P = orbs.a.iPos.array, Cc = orbs.a.iCol.array;
            P[j * 4] = x; P[j * 4 + 1] = y; P[j * 4 + 2] = z; P[j * 4 + 3] = r;
            Cc[j * 4] = c.r; Cc[j * 4 + 1] = c.g; Cc[j * 4 + 2] = c.b; Cc[j * 4 + 3] = BULLET_LOOK[k][1];
            orbs.a.iAng.array[j] = b.angle !== undefined ? b.angle : Math.atan2(b.x - (b.px ?? b.x), b.z - (b.pz ?? b.z));
            if (shadows) dots.add(x, z, r * (b.lob ? 0.7 : 0.85));
        }
        orbs.end();
        dots.end();
        return mark;
    }

    function drawShots(run, alpha, oz) {
        for (let i = 0; i < shotList.length; i++) shotList[i].begin();
        lines.begin();
        const shots = run.shots || [];
        for (let i = 0; i < shots.length; i++) {
            const sh = shots[i];
            if (sh.dead) continue;
            const kind = SHOT_KINDS[sh.kind] || sh.kind || 'quill';
            const el = sh.element || '';
            const b = shotFor(kind, el);
            const x = lerpX(sh, alpha), z = lerpZ(sh, alpha) + oz;
            const vx = sh.x - (sh.px ?? sh.x), vz = sh.z - (sh.pz ?? sh.z), sp = Math.hypot(vx, vz);
            let y = SHOT_Y, sc = 1;
            if (sh.kind === 'orbit') { M.makeRotationY(time * 12 + (sh.k || 0) * 2); y = 0.45; }
            else if (kind === 'leaf') M.makeRotationY(sh.angle || 0);
            else {
                M.makeRotationY(sh.angle || 0);
                if (kind === 'burr') { M2.makeRotationX(time * 14 + i); M.multiply(M2); }
                else if (kind === 'acorn') { M2.makeRotationX(time * 9 + i); M.multiply(M2); }
                else if (kind === 'seed') sc = 0.7;
            }
            if (sc !== 1) M.scale(V3.set(sc, sc, sc));
            M.setPosition(x, y, z);
            b.add(M, el ? 0.2 : 0);
            // A short trail behind, coloured by element.
            if (sp < 1e-4) continue;
            const j = lines.next();
            if (j < 0) continue;
            const len = Math.min(1.1, Math.max(0.25, sp / tick() * 0.065));
            const ux = vx / sp, uz = vz / sp;
            const c = el && COL[el] ? COL[el] : kind === 'leaf' ? COL.leaf : kind === 'seed' ? COL.seed : COL.quill;
            const A = lines.a.iA.array, B = lines.a.iB.array, Cc = lines.a.iC.array;
            A[j * 4] = x - ux * len; A[j * 4 + 1] = y; A[j * 4 + 2] = z - uz * len; A[j * 4 + 3] = 0.02;
            B[j * 4] = x - ux * 0.08; B[j * 4 + 1] = y; B[j * 4 + 2] = z - uz * 0.08; B[j * 4 + 3] = el ? 0.2 : 0.13;
            Cc[j * 4] = c.r; Cc[j * 4 + 1] = c.g; Cc[j * 4 + 2] = c.b; Cc[j * 4 + 3] = el ? 0.95 : 0.6;
        }
        // Lightning: jagged arcs, re-drawn every frame so they crackle.
        for (let i = 0; i < boltN; i++) {
            const ax = boltA[i * 3], ay = boltA[i * 3 + 1], az = boltA[i * 3 + 2];
            const bx = boltB[i * 3], by = boltB[i * 3 + 1], bz = boltB[i * 3 + 2];
            const segs = 6, f = boltT[i] / 0.22;
            let px = ax, py = ay, pz = az;
            for (let s = 1; s <= segs; s++) {
                const u = s / segs, jit = s < segs ? 0.3 : 0;
                const nx = ax + (bx - ax) * u + (Math.random() - 0.5) * jit, ny = ay + (by - ay) * u + (Math.random() - 0.5) * jit, nz = az + (bz - az) * u + (Math.random() - 0.5) * jit;
                const j = lines.next();
                if (j < 0) break;
                const A = lines.a.iA.array, B = lines.a.iB.array, Cc = lines.a.iC.array;
                A[j * 4] = px; A[j * 4 + 1] = py; A[j * 4 + 2] = pz; A[j * 4 + 3] = 0.12;
                B[j * 4] = nx; B[j * 4 + 1] = ny; B[j * 4 + 2] = nz; B[j * 4 + 3] = 0.12;
                Cc[j * 4] = COL.bolt.r; Cc[j * 4 + 1] = COL.bolt.g; Cc[j * 4 + 2] = COL.bolt.b; Cc[j * 4 + 3] = -f;
                px = nx; py = ny; pz = nz;
            }
        }
        for (let i = 0; i < shotList.length; i++) shotList[i].end();
        lines.end();
    }

    function drawPickups(run, alpha, oz) {
        sparkBatch.begin();
        heartBatch.begin();
        const ps = run.pickups || [];
        for (let i = 0; i < ps.length; i++) {
            const p = ps[i];
            if (p.dead) continue;
            const x = lerpX(p, alpha), z = lerpZ(p, alpha) + oz;
            const bob = Math.sin(time * 4 + i * 1.7) * 0.06;
            if (p.kind === 'coin') {
                const sc = 0.2 / coinBatch.extent;
                M.makeRotationY(time * 4 + i);
                M.scale(V3.set(sc, sc, sc));
                M.setPosition(x, 0.28 + bob, z);
                coinBatch.add(M, 0.15 + 0.2 * Math.max(0, Math.sin(time * 6 + i)), 1);
                blobs.add(x, z, 0.14);
            } else if (p.kind === 'heart') {
                const sc = (0.3 + Math.sin(time * 6) * 0.03) / heartBatch.extent;
                M.makeRotationY(Math.sin(time * 2 + i) * 0.6);
                M.scale(V3.set(sc, sc, sc));
                M.setPosition(x, 0.4 + bob, z);
                heartBatch.add(M, 0.25);
                blobs.add(x, z, 0.2);
            } else {
                const sc = 0.13 / sparkBatch.extent;
                M.makeRotationY(time * 3 + i);
                M.scale(V3.set(sc, sc * 1.3, sc));
                M.setPosition(x, 0.3 + bob, z);
                sparkBatch.add(M, 0.35);
                blobs.add(x, z, 0.09);
            }
        }
        sparkBatch.end();
        heartBatch.end();
    }

    function drawNumbers(dt) {
        digits.begin();
        if (!popCount) { digits.end(); return; }
        const wpp = worldPerPx();
        const P = digits.a.iPos.array, G = digits.a.iGlyph.array, Cc = digits.a.iCol.array;
        let live = 0;
        for (let i = 0; i < POPS; i++) {
            if (popL[i] <= 0) continue;
            popT[i] += dt;
            const t = popT[i], L = popL[i];
            if (t >= L) { popL[i] = 0; continue; }
            live++;
            // Pops in big, settles, rises and fades.
            const inT = clamp01(t / 0.12);
            const s = popS[i] * (inT < 1 ? 0.5 + inT * 0.9 : 1.4 - Math.min(0.4, (t - 0.12) * 3)) * 18 * wpp;
            const rise = (1 - Math.exp(-t * 4)) * 0.7;
            const a = t > L * 0.7 ? 1 - (t - L * 0.7) / (L * 0.3) : 1;
            const n = popN[i];
            let total = 0;
            for (let k = 0; k < n; k++) total += atlas.adv[popG[i * GL + k]] / 0.8;
            let off = -total / 2;
            for (let k = 0; k < n; k++) {
                const g = popG[i * GL + k], w = atlas.adv[g] / 0.8;
                const j = digits.next();
                if (j < 0) break;
                P[j * 4] = popX[i] + popVX[i] * t; P[j * 4 + 1] = popY[i] + rise; P[j * 4 + 2] = popZ[i]; P[j * 4 + 3] = s;
                G[j * 4] = g; G[j * 4 + 1] = 0; G[j * 4 + 2] = (off + w / 2) * 0.8; G[j * 4 + 3] = a;
                Cc[j * 3] = popR[i]; Cc[j * 3 + 1] = popGr[i]; Cc[j * 3 + 2] = popB[i];
                off += w;
            }
        }
        popCount = live;
        digits.end();
    }

    // World metres per CSS pixel at the camera's target distance.
    function worldPerPx() {
        return 2 * cam.d * Math.tan(FOV * Math.PI / 360) / Math.max(1, viewH);
    }

    // ------------------------------------------------------ camera

    // Fits the whole room (walls included) between the HUD and the thumb; on screens too
    // short for that, keeps a minimum scale and follows Quillby within the room.
    function fitCamera() {
        const aspect = viewW / Math.max(1, viewH) || 1, was = cam.d;
        const W = roomW(), H = roomH();
        const tv = Math.tan(FOV * Math.PI / 360);
        const xs = W / 2 + 0.38, zt = -H / 2 - WT - 0.3, zb = H / 2 + WT + 0.15;
        const top = 1 - 2 * TOP_FRAC, bot = -1 + 2 * BOT_FRAC;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        let d = 30, tz = 0;
        const project = (x, y, z) => V.set(x, y, z).project(camera);
        let minX = 0, maxX = 0, minY = 0, maxY = 0;
        const measure = () => {
            camera.position.set(0, Math.sin(TILT) * d, tz + Math.cos(TILT) * d);
            camera.lookAt(0, 0, tz);
            camera.updateMatrixWorld();
            minX = minY = 9; maxX = maxY = -9;
            for (const [x, y, z] of [[-xs, 0, zt], [xs, 0, zt], [-xs, 0, zb], [xs, 0, zb], [-xs, 1.3, zt], [xs, 1.3, zt]]) {
                project(x, y, z);
                if (V.x < minX) minX = V.x; if (V.x > maxX) maxX = V.x;
                if (V.y < minY) minY = V.y; if (V.y > maxY) maxY = V.y;
            }
        };
        for (let it = 0; it < 14; it++) {
            measure();
            const s = Math.max((maxX - minX) / 1.96, (maxY - minY) / (top - bot));
            d *= s;
            measure();
            const want = (top + bot) / 2, cy = (maxY + minY) / 2;
            tz -= (cy - want) * tv * d / Math.sin(TILT);
        }
        measure();
        const ppm = (maxX - minX) / 2 * viewW / (2 * xs);
        cam.follow = ppm < MIN_PPM;
        cam.ppm = cam.follow ? MIN_PPM : ppm;
        cam.rangeX = 0; cam.rangeZ = 0;
        if (cam.follow) {
            d *= ppm / MIN_PPM;
            // How far the target may travel and still keep the walls at the screen edges.
            const halfW = tv * d * aspect, halfD = tv * d / Math.sin(TILT) * (top - bot) / 2;
            cam.rangeX = Math.max(0, xs - halfW * 0.98);
            cam.rangeZ = Math.max(0, (zb - zt) / 2 - halfD);
        }
        // A new aspect (a Safari toolbar, a rotation) keeps the world's scale this very frame:
        // the eased distance moves with the fit instead of zooming to it.
        if (was > 0) cam.kd *= d / was;
        cam.d = d;
        cam.tz = tz;
        cam.fitAspect = aspect;
    }

    function updateCamera(dt, oz) {
        const aspect = viewW / Math.max(1, viewH) || 1;
        if (cam.fitAspect !== aspect) fitCamera();
        let gx = 0, gz = oz + cam.tz, d = cam.d;
        if (cam.follow && curRun) {
            gx = Math.max(-cam.rangeX, Math.min(cam.rangeX, hs.x * 0.9));
            gz = oz + cam.tz + Math.max(-cam.rangeZ, Math.min(cam.rangeZ, (hs.z - oz) * 0.9));
        }
        if (bossFocusT > 0) {
            bossFocusT -= dt;
            const s = bossFocusId !== null ? slots.map.get(bossFocusId) : null;
            if (s) {
                const w = Math.max(0, Math.min(1, bossFocusT / 0.6, (2.4 - bossFocusT) / 0.4));
                gx += (s.rx - gx) * 0.25 * w; gz += (s.rz + oz - gz) * 0.25 * w;
                d *= 1 - 0.1 * w;
            }
        }
        if (deadT >= 0) { const e = smooth(deadT); gx += (hs.x - gx) * 0.5 * e; gz += (hs.z - gz) * 0.5 * e; d *= 1 - 0.3 * e; }
        // A new run (or a room built in place) starts framed, not flown to.
        if (cam.snap) { cam.x = gx; cam.z = gz; cam.kd = d; cam.snap = false; }
        if (scroll.t < 1) {
            scroll.t = Math.min(1, scroll.t + dt / SCROLL_T);
            const e = scroll.t < 0.5 ? 4 * scroll.t ** 3 : 1 - Math.pow(-2 * scroll.t + 2, 3) / 2;
            cam.z = scroll.fromZ + (gz - scroll.fromZ) * e;
            cam.x = damp(cam.x, gx, 8, dt);
            if (scroll.t >= 1 && oldRoom) {
                disposeRoom(scene, oldRoom);
                oldRoom = null;
                room.below.visible = true;
                room.closeT = 0;
            }
        } else {
            const rate = cam.follow ? 5 : 3;
            cam.x = damp(cam.x, gx, rate, dt);
            cam.z = damp(cam.z, gz, rate, dt);
        }
        cam.kd = damp(cam.kd, d, 3, dt);
        trauma = Math.max(0, trauma - dt * 1.8);
        const sh = trauma * trauma * 0.28;
        const ox = sh ? (Math.sin(time * 47.3) + Math.sin(time * 23.1)) * 0.5 * sh : 0;
        const oy = sh ? (Math.sin(time * 41.7 + 1.3) + Math.sin(time * 19.3)) * 0.5 * sh : 0;
        const dd = cam.kd;
        camera.position.set(cam.x + ox, Math.sin(TILT) * dd + oy, cam.z + Math.cos(TILT) * dd);
        camera.lookAt(cam.x + ox, oy, cam.z);
        camera.updateMatrixWorld();
    }

    function animateRooms(dt) {
        if (kit) kit.chev.offset.y = time * 0.8;
        for (let k = 0; k < 2; k++) {
            const R = k ? oldRoom : room;
            if (!R) continue;
            if (R.water) R.water.material.uniforms.uTime.value = time;
            // Top gate: swings outward with a little overshoot; lamps light up; chevrons pulse.
            if (R.openT >= 0 && R.openT < 1) R.openT = Math.min(1, R.openT + dt / 0.7);
            const o = R.openT < 0 ? 0 : R.openT;
            const e = o;
            if (R.closeT < 1 && !(R === room && oldRoom)) R.closeT = Math.min(1, R.closeT + dt / 0.5);
            const ce = 1 - R.closeT;
            if (R.gates[0]) R.gates[0].userData.setOpen(Math.min(1, e));
            if (R.gates[1]) R.gates[1].userData.setOpen(ce);
            R.lampMat.color.setRGB(0.42 + 0.58 * o, 0.36 + 0.6 * o, 0.28 + 0.5 * o);
            R.chevMat.opacity = o * (0.35 + 0.3 * Math.sin(time * 4));
            if (o >= 1 && R === room && qLevel < 3 && Math.random() < dt * 6) {
                const z = R.oz - roomH() / 2 - WT * 0.5;
                glows.spawn((Math.random() - 0.5) * gateW(), 0.2, z - Math.random() * 1.5, 0, 0.9, 0, 1.1, 0.05, -0.1, 0.5, COL.gold);
            }
        }
    }

    // The room and Quillby behind the menus.
    function drawIdle(dt) {
        for (let i = 0; i < rigList.length; i++) { rigList[i].begin(); rigList[i].end(); }
        for (let i = 0; i < shotList.length; i++) { shotList[i].begin(); shotList[i].end(); }
        orbs.begin(); orbs.end(); lines.begin(); lines.end(); bars.begin(); bars.end(); dots.begin(); dots.end();
        sparkBatch.begin(); sparkBatch.end();
        endLanes(0); endMarks(0); endStars(0); endMounds(0);
        heartBatch.begin(); heartBatch.end();
        owl.visible = false;
        shieldMesh.visible = false;
        bossRing.visible = false;
        heroWrap.visible = true;
        const H = roomH();
        hs.x = 0; hs.z = H * 0.18;
        heroWrap.position.set(hs.x, 0, hs.z);
        heroWrap.rotation.y = Math.sin(time * 0.4) * 0.6;
        const hr = engine()?.HERO_R ?? 0.42;
        heroWrap.scale.setScalar(hr * HERO_LOOK);
        heroFx.value.w = 0;
        if (hero) hero.update(setAnim(time, 0, 0, 0, 0, 0, true));
        heroRing.visible = true;
        heroRing.position.set(hs.x, 0.025, hs.z);
        heroRing.rotation.y = heroWrap.rotation.y;
        heroRing.scale.setScalar(hr * 3.2);
        heroRing.material.color.setRGB(1, 1, 0.92);
        blobs.begin(); blobs.add(hs.x, hs.z, hr * 1.1); blobs.end();
        const aspect = viewW / Math.max(1, viewH) || 1;
        if (cam.fitAspect !== aspect) fitCamera();
        cam.orbit += dt;
        cam.x = Math.sin(cam.orbit * 0.15) * 0.4;
        cam.z = cam.tz;
        cam.kd = cam.d * 0.92;
        camera.position.set(cam.x, Math.sin(TILT) * cam.kd, cam.z + Math.cos(TILT) * cam.kd);
        camera.lookAt(cam.x, 0, cam.z);
        camera.updateMatrixWorld();
    }

    // ------------------------------------------------------ quality

    function applyPixelRatio() {
        prCap = Math.min(window.devicePixelRatio || 1, PR_STEPS[qLevel]);
        gl.setPixelRatio(prCap);
        if (viewW && viewH) gl.setSize(viewW, viewH, false);
        glows.budget = debris.budget = puffs.budget = qLevel >= 3 ? 0.5 : qLevel >= 2 ? 0.75 : 1;
        orbs.mat.uniforms.uHalo.value = qLevel >= 4 ? 1.35 : 1.9;
    }

    function trackPerf(dt) {
        if (qMode !== 'auto' || dt <= 0 || dt > 0.25) return;
        ema += (dt - ema) * 0.1;
        jitter += (Math.abs(dt - ema) - jitter) * 0.1;
        if (coolDown > 0) { coolDown -= dt; return; }
        // A steady 30 fps is a cap (low power mode), not a slow GPU.
        const capped = ema > 0.031 && ema < 0.0355 && jitter < 0.002;
        if (ema > 1 / 48 && !capped) { slowAcc += dt; fastAcc = 0; } else if (ema < 1 / 57) { fastAcc += dt; slowAcc = 0; } else slowAcc = Math.max(0, slowAcc - dt);
        if (slowAcc > 1.2 && qLevel < PR_STEPS.length - 1) {
            qLevel++; drops++; slowAcc = 0; coolDown = 2; applyPixelRatio();
        } else if (fastAcc > 12 && qLevel > 0 && drops < 3 && PR_STEPS[qLevel] < (window.devicePixelRatio || 1)) {
            qLevel--; fastAcc = 0; coolDown = 3; applyPixelRatio();
        }
    }

    function setQuality(q) {
        if (q === 'auto' || q === undefined || q === null) { qMode = 'auto'; qLevel = 0; drops = 0; }
        else {
            qMode = 'fixed';
            qLevel = q === 'high' ? 0 : q === 'medium' ? 2 : q === 'low' ? 3 : Math.max(0, Math.min(PR_STEPS.length - 1, q | 0));
        }
        slowAcc = fastAcc = 0; coolDown = 1.5;
        applyPixelRatio();
    }

    // ------------------------------------------------------ preview (gear screen)

    const pv = (() => {
        const sc = new THREE.Scene();
        const pc = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
        const h = new THREE.HemisphereLight(0xfff4e0, 0x4a3a2a, 1.6);
        const s = new THREE.DirectionalLight(0xffe8cc, 2.4);
        s.position.set(-3, 6, 5);
        const rim = new THREE.DirectionalLight(0xa8d8ff, 1.3);
        rim.position.set(4, 3, -5);
        sc.add(h, s, rim);
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({map: blobTex, color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false}));
        sc.add(floor);
        const holder = new THREE.Group();
        sc.add(holder);
        return {scene: sc, camera: pc, floor, holder, kind: null, id: null, hero: null, rig: null, fit: true, t: 0, shootT: 1, nextShot: 2, aspect: 0};
    })();

    // A loadout carrying only that piece, for the gear preview of one item.
    function gearLoadout(id) {
        const g = engine()?.GEAR?.[id];
        if (!g) return loadout;
        const lvl = 1;
        const lo = {weapon: loadout?.weapon ?? null, armor: loadout?.armor ?? null, rings: (loadout?.rings || []).slice(), buddy: loadout?.buddy ?? null};
        if (g.slot === 'weapon') lo.weapon = {id, lvl};
        else if (g.slot === 'armor') lo.armor = {id, lvl};
        else if (g.slot === 'ring') lo.rings = [{id, lvl}];
        else if (g.slot === 'buddy') lo.buddy = {id, lvl};
        return lo;
    }

    function preview(kind, id) {
        pv.holder.clear();
        pv.kind = pvKind = kind || null;
        pv.id = id ?? null;
        pv.rig = null; pv.fit = true;
        if (!kind) return;
        if (kind === 'enemy' || kind === 'monster') {
            pv.rig = call(Models.createRig, id);
            if (pv.rig) pv.holder.add(pv.rig.root);
            return;
        }
        if (!pv.hero) { pv.hero = call(Models.createHero); patchHero(pv.hero); }
        if (pv.hero) {
            call(pv.hero.setGear?.bind(pv.hero), kind === 'gear' ? gearLoadout(id) : loadout);
            pv.holder.add(pv.hero.root);
        }
    }

    function fitPreview() {
        const p = pv;
        p.holder.rotation.y = 0;
        p.holder.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(p.holder);
        if (box.isEmpty()) return;
        const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
        const r = Math.max(sz.x, sz.y, sz.z) * 0.6 + 0.05;
        const aspect = viewW / Math.max(1, viewH) || 1;
        const vf = Math.tan(p.camera.fov * Math.PI / 360);
        const d = r / Math.min(vf, vf * aspect) * 1.1;
        p.camera.aspect = aspect;
        p.camera.position.set(c.x, c.y + d * 0.38, c.z + d * 0.92);
        p.camera.lookAt(c.x, c.y - sz.y * 0.05, c.z);
        p.camera.updateProjectionMatrix();
        p.floor.scale.setScalar(Math.max(sz.x, sz.z) * 1.5);
        p.floor.position.set(c.x, box.min.y + 0.01, c.z);
        p.fit = false;
        p.aspect = aspect;
    }

    function drawPreview(dt) {
        const p = pv;
        p.t += dt;
        if (p.hero) {
            p.shootT = Math.min(1, p.shootT + dt / 0.22);
            p.nextShot -= dt;
            if (p.nextShot <= 0) { p.shootT = 0; p.nextShot = p.kind === 'gear' ? 0.9 : 2.5 + Math.random() * 2; }
        }
        if (p.fit || p.aspect !== viewW / Math.max(1, viewH)) fitPreview();
        p.holder.rotation.y = Math.sin(p.t * 0.45) * 0.7 + 0.2;
        const sh = p.shootT < 1 ? p.shootT : 0;
        if (p.hero) p.hero.update(setAnim(p.t, 0, sh, 0, 0, sh, true));
        if (p.rig) p.rig.pose(setAnim(p.t, 1, 0, 0, 0, 0, false));
        gl.setClearColor(0x000000, 0);
        gl.render(p.scene, p.camera);
    }

    // ------------------------------------------------------ public

    function resize() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        // Only the height changed (a Safari toolbar, the top stays put): the world keeps its place
        // on screen and eases to the new framing, rather than jumping with the canvas's middle.
        if (curRun && w === viewW && viewH && h !== viewH && scroll.t >= 1)
            cam.z += (h - viewH) * cam.kd * Math.tan(FOV * Math.PI / 360) / (viewH * Math.sin(TILT));
        viewW = w; viewH = h;
        applyPixelRatio();
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        cam.fitAspect = 0;
        placeOverlay();
        redraw();
    }

    // Resizing clears the canvas: draw it again at once, so no frame shows it blank or stretched.
    function redraw() {
        if (disposed || !viewW || !viewH) return;
        try {
            if (pvKind && !curRun) drawPreview(0);
            else if (room) {
                if (curRun) updateCamera(0, room.oz); else drawIdle(0);
                C.setHex(style.bg);
                gl.setClearColor(C, 1);
                gl.render(scene, camera);
            }
        } catch (_) { /* the next frame draws it */ }
    }

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(canvas);

    function frame(run, alpha, dt) {
        if (disposed) return;
        dt = dt > 0 ? Math.min(dt, 0.1) : 0;
        alpha = alpha > 0 ? (alpha < 1 ? alpha : 1) : 0;
        time += dt;
        trackPerf(dt);
        if (!viewW || !viewH) { resize(); if (!viewW) return; }
        overlay.style.display = pvKind && !run ? 'none' : '';
        if (!run && pvKind) {
            if (curRun) startRun(null);
            drawPreview(dt);
            return;
        }
        if (run !== curRun) startRun(run || null);
        if (run) snapshot(run);
        if (!chapter) { const ch = engine()?.CHAPTERS?.[0]; if (ch) setChapter(ch); }
        if (!run && (!room || !idleRoom) && kit) showIdleRoom();
        if (!room) { gl.clear(); return; }

        orbs.mat.uniforms.uTime.value = time;
        animateRooms(dt);
        coinBatch.begin();
        if (run) {
            const oz = room.oz;
            updateCamera(dt, oz);
            drawRun(run, alpha, dt, oz);
        } else drawIdle(dt);
        glows.update(dt);
        debris.update(dt);
        puffs.update(dt);
        rings.update(dt);
        discs.update(dt);
        for (let i = 0; i < boltN; i++) {
            boltT[i] -= dt;
            if (boltT[i] <= 0) {
                const j = --boltN;
                if (i !== j) { for (let k = 0; k < 3; k++) { boltA[i * 3 + k] = boltA[j * 3 + k]; boltB[i * 3 + k] = boltB[j * 3 + k]; } boltT[i] = boltT[j]; }
                i--;
            }
        }
        updateCoins(dt);
        coinBatch.end();
        updateMotes(dt);
        drawNumbers(dt);
        C.setHex(style.bg);
        gl.setClearColor(C, 1);
        gl.render(scene, camera);
    }

    function dispose() {
        disposed = true;
        if (ro) ro.disconnect();
        disposeRoom(scene, room); disposeRoom(scene, oldRoom); room = oldRoom = null;
        disposeKit(kit); kit = null;
        for (const b of rigList) b.dispose();
        for (const b of shotList) b.dispose();
        rigs.clear(); shotBatches.clear(); rigList.length = 0; shotList.length = 0;
        coinBatch.dispose(); sparkBatch.dispose(); heartBatch.dispose();
        blobs.dispose(); dots.dispose(); glows.dispose(); debris.dispose(); puffs.dispose(); rings.dispose(); discs.dispose();
        orbs.dispose(); lines.dispose(); bars.dispose(); digits.dispose(); atlas.tex.dispose();
        for (const m of [lanes, marks, stars, mounds]) { scene.remove(m); m.dispose(); m.geometry.dispose(); m.material.dispose(); }
        laneTex.dispose();
        scene.remove(shieldMesh); shieldMesh.geometry.dispose(); shieldMesh.material.dispose();
        for (const o of owlOwned) o.dispose();
        scene.remove(owl);
        scene.remove(motes); motes.dispose(); moteMat.dispose(); blobTex.dispose();
        quillFallback.geometry.dispose(); quillFallback.material.dispose(); ringTex.dispose(); octa.dispose(); ico.dispose(); bossRing.material.dispose();
        heroRing.geometry.dispose(); heroRing.material.dispose();
        if (outsideMat.map) outsideMat.map.dispose();
        outsideMat.dispose(); outside.geometry.dispose();
        for (const m of heroMats.values()) m.dispose();
        for (const m of FX_CACHE.values()) m.dispose();
        FX_CACHE.clear();
        pv.holder.clear(); pv.floor.geometry.dispose(); pv.floor.material.dispose();
        overlay.remove();
        gl.dispose();
    }

    resize();
    return {
        setChapter, setHero, consume, frame, resize, setQuality, dispose, preview,
        // Optional: where coins fly (0..1 from the top left of the canvas), and a callback per coin landed.
        setCoinTarget(x, y) { coinTarget.x = x; coinTarget.y = y; },
        set onCoin(fn) { onCoin = fn; },
        get onCoin() { return onCoin; },
        get quality() { return {mode: qMode, level: qLevel, pixelRatio: prCap}; },
        debug() { return {camera, hero: heroWrap, scene, cam}; },
        stats() {
            return {calls: gl.info.render.calls, tris: gl.info.render.triangles, particles: glows.n + debris.n + puffs.n,
                critters: slots.list.length, bullets: orbs.n, q: qLevel, ppm: +(cam.ppm || 0).toFixed(1),
                geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs ? gl.info.programs.length : 0};
        },
    };
}
