// Hookmaw models: every creature, prop and shot, built in code from low-poly primitives.
// Units: a rig's footprint has radius 1 (the renderer scales by the engine radius), Y up,
// faces +Z. Geometry is flat shaded with baked vertex colours; materials are shared.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const PI = Math.PI;

/** Shared colours (hex). Islands get their own block for grounds and props. */
export const PALETTE = {
    maw: 0x52a571, mawDark: 0x2f7352, mawSpot: 0x3f8f5e, belly: 0xf4e0a6, mouth: 0x6e1a31, roof: 0xb4385a,
    tongue: 0xff7b93, tooth: 0xfffbea, eye: 0xffffff, pupil: 0x1d1824, blush: 0xff8fa3, ink: 0x2a2030,
    rust: 0xc0642c, rustDark: 0x7f3a1a, iron: 0x7a808c, steel: 0xd8e0ea, wood: 0x8f5c33, woodDark: 0x5e3b22,
    bone: 0xf3e6c6, boneDark: 0xc9b48a, leather: 0x7c4a2a, shellPlate: 0xc98f45, spike: 0xe86a3c,
    wing: 0x7a4fa8, wingBone: 0x4a2f6e, glow: 0xd4ff5e,
    slime: 0x8fdd3c, slimeLight: 0xe0ffa0, slimeDark: 0x5aa823,
    beetle: 0x4a55c8, beetleLight: 0x8fa0ff, beetleDark: 0x23285e,
    boar: 0xa0603a, boarDark: 0x5e3420, snout: 0xf2a4a0,
    bat: 0x9160d0, batDark: 0x4c2d7c, batEar: 0xffa6cf,
    shroom: 0xe8433a, shroomSpot: 0xfff6e2, stem: 0xf6e4c2,
    imp: 0xf2782a, impDark: 0xa8401c, horn: 0xfff0c4,
    crab: 0xf4644a, crabLight: 0xffa27c, crabDark: 0x9e3020,
    golem: 0x969aa4, golemDark: 0x5e626c, moss: 0x72b843, flower: 0xff8ac8,
    wisp: 0xa6f8ff, wispCore: 0xffffff, wispDeep: 0x45c6f0,
    gold: 0xffcb3c, goldDark: 0xc48a1c, gem: 0x45d4ff, ruby: 0xec3150,
    mold: 0x8a4fc0, moldDark: 0x522c78, moldSpot: 0xa6ff6e, ember: 0xff6a1a, lava: 0xffbb3a, char: 0x34302f,
    frost: 0xbfe8ff, ice: 0xeefcff, iceDeep: 0x6cb6ec, sand: 0xeccd7e, sandDark: 0xb8944e,
    acid: 0xb0f43a, stink: 0xc2cc5c, coin: 0xffcb3c,
    islands: {
        shore: {ground: 0xc9b07a, water: 0x3f9bb0, accent: 0x7fa84a},
        grove: {ground: 0x3c5a3a, water: 0x2c4a6a, accent: 0x9dff7a},
        dunes: {ground: 0xead7a4, water: 0x4aa6c0, accent: 0xf3e6c6},
        cinder: {ground: 0x3a3436, water: 0x7a2a1a, accent: 0xff7a1c},
        frost: {ground: 0xe8f2fa, water: 0x5a8ec0, accent: 0x9fd8ff},
    },
};
const P = PALETTE;

/** Shared materials: `toon` (lit, flat, vertex colours), `glow` (unlit) and `fx` (unlit, transparent, for fading shots). */
export const MATERIALS = {
    toon: new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true}),
    glow: new THREE.MeshBasicMaterial({vertexColors: true}),
};
const M = MATERIALS;

// ---------- geometry kit

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const Z3 = [0, 0, 0];

function hash(x, y, z) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SPH = (r, w = 8, h = 6, ps = 0, pl = TAU, ts = 0, tl = PI) => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl);
const ICO = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);
const DOD = r => new THREE.DodecahedronGeometry(r, 0);
const OCT = r => new THREE.OctahedronGeometry(r, 0);
const TET = r => new THREE.TetrahedronGeometry(r, 0);
const BOX = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const CYL = (rt, rb, h, seg = 6, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const CONE = (r, h, seg = 5) => new THREE.ConeGeometry(r, h, seg, 1, true);
const TOR = (R, r, rs = 4, ts = 8, arc = TAU) => new THREE.TorusGeometry(R, r, rs, ts, arc);
const DISC = (r, seg = 8) => new THREE.CircleGeometry(r, seg);
const LATHE = (pts, seg = 8) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
function EXT(pts, depth) {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ExtrudeGeometry(sh, {depth, bevelEnabled: false, curveSegments: 2});
    g.translate(0, 0, -depth / 2);
    return g;
}

/** Collects primitives into one flat-shaded, vertex-coloured geometry. */
class Kit {
    constructor() { this.pos = []; this.col = []; }

    // o: p [x,y,z], r euler, q quaternion, s scale (number or [x,y,z]), jit radial noise,
    // fn(v) deform before placing, grad (bottom darkening), vary (per-face tint)
    add(geo, color, o = {}) {
        const g = geo.index ? geo.toNonIndexed() : geo;
        if (g !== geo) geo.dispose();
        const arr = g.attributes.position.array, n = arr.length;
        if (o.jit) {
            const seed = (o.seed | 0) * 7919;
            for (let i = 0; i < n; i += 3) {
                const k = 1 + (hash(Math.round(arr[i] * 512), Math.round(arr[i + 1] * 512), Math.round(arr[i + 2] * 512) + seed) - 0.5) * 2 * o.jit;
                arr[i] *= k; arr[i + 1] *= k; arr[i + 2] *= k;
            }
        }
        if (o.fn) for (let i = 0; i < n; i += 3) {
            _p.set(arr[i], arr[i + 1], arr[i + 2]); o.fn(_p);
            arr[i] = _p.x; arr[i + 1] = _p.y; arr[i + 2] = _p.z;
        }
        if (o.q) _q.copy(o.q);
        else { const r = o.r || Z3; _e.set(r[0], r[1], r[2], o.order || 'XYZ'); _q.setFromEuler(_e); }
        const s = o.s === undefined ? 1 : o.s;
        if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
        const p = o.p || Z3;
        _m.compose(_a.set(p[0], p[1], p[2]), _q, _s);
        const flip = _m.determinant() < 0;
        for (let i = 0; i < n; i += 3) {
            _p.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(_m);
            arr[i] = _p.x; arr[i + 1] = _p.y; arr[i + 2] = _p.z;
        }
        let y0 = Infinity, y1 = -Infinity;
        for (let i = 1; i < n; i += 3) { if (arr[i] < y0) y0 = arr[i]; if (arr[i] > y1) y1 = arr[i]; }
        const grad = o.grad === undefined ? 0.22 : o.grad, vary = o.vary === undefined ? 0.05 : o.vary;
        const fnC = typeof color === 'function';
        for (let i = 0; i < n; i += 9) {
            const a0 = i, a1 = flip ? i + 6 : i + 3, a2 = flip ? i + 3 : i + 6;
            const cx = (arr[i] + arr[i + 3] + arr[i + 6]) / 3, cy = (arr[i + 1] + arr[i + 4] + arr[i + 7]) / 3, cz = (arr[i + 2] + arr[i + 5] + arr[i + 8]) / 3;
            _a.set(arr[a1] - arr[a0], arr[a1 + 1] - arr[a0 + 1], arr[a1 + 2] - arr[a0 + 2]);
            _b.set(arr[a2] - arr[a0], arr[a2 + 1] - arr[a0 + 1], arr[a2 + 2] - arr[a0 + 2]);
            _a.cross(_b).normalize();
            _c.setHex(fnC ? color(cx, cy, cz, _a.x, _a.y, _a.z) : color);
            const k = (1 - grad * (1 - (y1 > y0 ? (cy - y0) / (y1 - y0) : 1))) *
                (1 + (hash(cx * 997, cy * 997, cz * 997) - 0.5) * 2 * vary);
            for (const j of [a0, a1, a2]) {
                this.pos.push(arr[j], arr[j + 1], arr[j + 2]);
                this.col.push(_c.r * k, _c.g * k, _c.b * k);
            }
        }
        g.dispose();
        return this;
    }

    /** Adds an X-mirrored copy of everything added so far. */
    mirror() {
        const p = this.pos, c = this.col, n = p.length;
        for (let i = 0; i < n; i += 9) for (const j of [i, i + 6, i + 3]) {
            p.push(-p[j], p[j + 1], p[j + 2]); c.push(c[j], c[j + 1], c[j + 2]);
        }
        return this;
    }

    build(dx = 0, dy = 0, dz = 0) {
        const g = new THREE.BufferGeometry();
        const pos = new Float32Array(this.pos);
        if (dx || dy || dz) for (let i = 0; i < pos.length; i += 3) { pos[i] += dx; pos[i + 1] += dy; pos[i + 2] += dz; }
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
        g.computeVertexNormals();
        g.computeBoundingBox();
        g.computeBoundingSphere();
        return g;
    }
}
const kit = () => new Kit();

// A tapered stick from a to b.
function stick(k, a, b, r0, r1, color, seg = 5, o = {}) {
    _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = _a.length();
    const q = new THREE.Quaternion().setFromUnitVectors(_up, _a.normalize());
    k.add(CYL(r1, r0, len, seg, o.open !== false), color, {q, p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], grad: o.grad ?? 0.1});
    return k;
}

// A cone sitting on point p, pointing along dir.
function spikeAt(k, p, dir, r, h, color, seg = 5) {
    _a.set(dir[0], dir[1], dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_up, _a);
    k.add(CONE(r, h, seg), color, {q, p: [p[0] + _a.x * h / 2, p[1] + _a.y * h / 2, p[2] + _a.z * h / 2], grad: 0.25});
    return k;
}

// A horn that bends as it grows: segments from p along dir, turning by `bend` (axis-angle per segment).
function horn(k, p, dir, len, r, bend, axis, color, tip, segs = 3) {
    const d = new THREE.Vector3(...dir).normalize(), ax = new THREE.Vector3(...axis).normalize();
    let cur = p.slice(), rad = r;
    const step = len / (segs + 1);
    for (let i = 0; i < segs; i++) {
        const nxt = [cur[0] + d.x * step, cur[1] + d.y * step, cur[2] + d.z * step];
        const r1 = rad * 0.78;
        stick(k, cur, nxt, rad * 1.04, r1, color, 5);
        cur = nxt; rad = r1; d.applyAxisAngle(ax, bend);
    }
    spikeAt(k, cur, [d.x, d.y, d.z], rad, step * 1.4, tip ?? color, 5);
    return k;
}

// A pair of cartoon eyes at (±x, y, z) looking along dir: white, pupil, highlight.
function eyes(k, x, y, z, r, o = {}) {
    const dir = new THREE.Vector3(...(o.dir || [0, 0.25, 1])).normalize();
    for (const sx of [1, -1]) {
        const dx = dir.x * sx, q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(dx, dir.y, dir.z));
        if (o.white !== false) k.add(SPH(r, 6, 4), o.white || P.eye, {p: [sx * x, y, z], grad: 0.1, vary: 0});
        const pr = o.pupil ?? 0.62, pd = o.white === false ? 0 : r * 0.62;
        k.add(SPH(r * pr, 6, 3), o.iris || P.pupil, {q, s: [1, o.slit ? 1.4 : 1, 0.55], p: [sx * x + dx * pd, y + dir.y * pd, z + dir.z * pd], grad: 0, vary: 0});
        const hr = r * (o.white === false ? 0.32 : 0.24), hd = pd + r * pr * 0.45;
        k.add(OCT(hr), 0xffffff, {p: [sx * x + dx * hd + r * 0.18, y + dir.y * hd + r * 0.22, z + dir.z * hd], grad: 0, vary: 0});
    }
    return k;
}

const GEO = new Map();
function geo(key, build) {
    let g = GEO.get(key);
    if (!g) { g = build(); GEO.set(key, g); }
    return g;
}

// ---------- animation helpers

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = v => { v = clamp01(v); return v * v * (3 - 2 * v); };
const easeOut = v => { v = 1 - clamp01(v); return 1 - v * v; };
const easeIn = v => { v = clamp01(v); return v * v; };
// Attack phase 0..1 -> negative while winding up, a fast snap past 1, a damped settle to 0.
function strike(a, wind = 0.45, hit = 0.6) {
    if (a <= 0 || a >= 1) return 0;
    if (a < wind) return -smooth(a / wind);
    if (a < hit) { const u = (a - wind) / (hit - wind); return -1 + 2.2 * u * u; }
    const u = (a - hit) / (1 - hit);
    return 1.2 * (1 - u) * (1 - u) * Math.cos(u * 4);
}
// Volume-keeping squash: sq > 0 stretches up.
function squash(node, sq, extra = 1) {
    const s = 1 / Math.sqrt(1 + sq);
    node.scale.set(s * extra, (1 + sq) * extra, s * extra);
}

const A = {t: 0, move: 0, attack: 0, hit: 0, dying: 0, hooked: false, chomp: 0, swing: 0, hookOut: false};
const A0 = {};
function norm(a) {
    a = a || A0;
    A.t = a.t || 0; A.move = clamp01(a.walk || 0);
    A.attack = a.attack || 0; A.hit = a.hit || 0; A.dying = a.dying || 0; A.hooked = !!a.hooked;
    A.chomp = a.chomp || 0; A.swing = a.swing || 0; A.hookOut = !!a.hookOut;
    return A;
}

// Shared whole-body reactions on a rig's base pivot: hooked dangle, hit flinch, death pop.
function react(base, a, o) {
    const t = a.t, h = a.hit, d = a.dying, heavy = o.heavy || 1;
    let y = 0, rx = 0, rz = 0, sq = 0, sc = 1;
    if (a.hooked) {
        y += (0.35 + 0.1 * Math.sin(t * 21)) / heavy;
        rx = 0.4 + 0.12 * Math.sin(t * 13); rz = 0.3 * Math.sin(t * 17) / heavy; sq = 0.15;
    }
    if (h > 0) { rx -= 0.4 * h / heavy; sq -= 0.32 * h * Math.cos((1 - h) * 14); }
    if (d > 0) {
        if (o.melt) { sq -= 0.85 * smooth(d / 0.8); sc = 1 + 0.3 * smooth(d) - smooth((d - 0.6) / 0.4); }
        else {
            const u = Math.min(1, d / 0.35);
            y += Math.sin(u * PI) * 0.7 / heavy;
            rz += (o.flip || 1.6) * easeOut(d / 0.45);
            sc = 1 - smooth((d - 0.45) / 0.55);
            sq -= 0.25 * smooth((d - 0.3) / 0.4);
        }
    }
    base.position.set(0, y, 0);
    base.rotation.set(rx, 0, rz);
    squash(base, sq, sc);
}

// ---------- rig scaffold

function scaffold(kind) {
    const root = new THREE.Group();
    root.name = kind;
    const parts = [];
    const base = new THREE.Group();
    root.add(base);
    const part = (parent, name, geometry, material = M.toon, x = 0, y = 0, z = 0) => {
        const node = new THREE.Mesh(geometry, material);
        node.name = name;
        node.position.set(x, y, z);
        (parent || base).add(node);
        parts.push({node, geometry, material, matrix: new THREE.Matrix4()});
        return node;
    };
    const pivot = (parent, x = 0, y = 0, z = 0) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        (parent || base).add(g);
        return g;
    };
    return {root, base, parts, part, pivot};
}

// Engine radii, used when the engine is not loaded (icons, tools).
const RADIUS = {slime: 0.55, beetle: 0.62, boar: 0.7, bat: 0.45, shroom: 0.55, imp: 0.45, crab: 0.55, golem: 0.95, wisp: 0.45,
    crabking: 2.1, mothermold: 2.4, dunebeetle: 2.3, emberboar: 2.2, frostgolem: 2.6};
function radiusOf(kind) {
    const m = globalThis.HooksEngine?.MONSTERS?.[kind];
    return (m && m.radius) || RADIUS[kind] || 0.6;
}

function finish(kind, sc, poseFn, o = {}) {
    const {root, parts} = sc;
    const inv = new THREE.Matrix4();
    const rig = {
        kind, root, parts, scale: radiusOf(kind) * (o.boss ? 1 : 1.1), height: o.height || 1.4, flyer: !!o.flyer, boss: !!o.boss,
        pose(anim) {
            poseFn(norm(anim));
            root.updateMatrixWorld(true);
            inv.copy(root.matrixWorld).invert();
            for (let i = 0; i < parts.length; i++) parts[i].matrix.multiplyMatrices(inv, parts[i].node.matrixWorld);
        },
    };
    rig.pose(null);
    return rig;
}

// ---------- monsters

function slime(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const body = part(base, 'body', geo('slime.body', () => {
        const k = kit();
        k.add(SPH(0.95, 12, 8), (x, y) => (y > 1.05 ? 0xb4ee6a : P.slime), {
            s: [1, 0.8, 1], p: [0, 0.42, 0], jit: 0.03, grad: 0.4,
            fn: v => { if (v.y < -0.5) v.y = -0.5 - (v.y + 0.5) * 0.2; },
        });
        k.add(ICO(0.2, 0), P.slimeLight, {p: [0.38, 1.02, 0.2], s: [1, 0.55, 1], grad: 0});
        k.add(ICO(0.09, 0), P.slimeLight, {p: [0.6, 0.86, 0.32], grad: 0});
        // sprout
        stick(k, [0, 1.12, 0], [0, 1.38, -0.04], 0.04, 0.03, P.slimeDark);
        k.add(SPH(0.16, 5, 3), 0x4f9a2a, {p: [0.13, 1.42, -0.04], s: [1.3, 0.3, 0.7], r: [0, 0, 0.5], grad: 0});
        k.add(SPH(0.13, 5, 3), 0x63b334, {p: [-0.12, 1.4, -0.02], s: [1.3, 0.3, 0.7], r: [0, 0, -0.6], grad: 0});
        return k.build();
    }));
    const face = part(body, 'face', geo('slime.face', () => {
        const k = kit();
        eyes(k, 0.3, 0.84, 0.7, 0.17, {white: false, pupil: 1, dir: [0, 0.5, 1]});
        k.add(SPH(0.12, 7, 4, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, 0.64, 0.86], s: [1.2, 1, 0.5], r: [-0.45, 0, 0], grad: 0});
        k.add(SPH(0.12, 6, 3), P.blush, {p: [0.55, 0.68, 0.66], s: [1, 0.55, 0.4], r: [-0.4, 0.7, 0], grad: 0, vary: 0});
        k.add(SPH(0.12, 6, 3), P.blush, {p: [-0.55, 0.68, 0.66], s: [1, 0.55, 0.4], r: [-0.4, -0.7, 0], grad: 0, vary: 0});
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {melt: true});
        const m = a.move, u = (a.t * 1.5) % 1;
        let hop = 0, sq = 0.04 * Math.sin(a.t * 3.1), lean = 0;
        if (u < 0.25) sq -= 0.25 * smooth(u / 0.25) * m;
        else if (u < 0.75) {
            const v = (u - 0.25) / 0.5, k = Math.min(1, v / 0.15);
            hop = Math.sin(v * PI) * 0.5 * m;
            sq += (-0.25 * (1 - k) + 0.24 * Math.cos(v * PI) * k) * m;
            lean = 0.18 * Math.sin(v * PI) * m;
        } else { const v = (u - 0.75) / 0.25; sq -= 0.24 * (1 - smooth(v)) * Math.cos(v * 5) * m; }
        const st = strike(a.attack);
        sq += st < 0 ? 0.3 * st : 0.3 * st;
        if (a.hooked) sq += 0.25 + 0.12 * Math.sin(a.t * 19);
        body.position.set(0, hop, Math.max(0, st) * 0.45);
        body.rotation.set(lean + 0.35 * st, 0, 0);
        squash(body, sq);
        face.scale.setScalar(1 - smooth(a.dying * 1.5) * 0.5);
    }, {height: 1.5});
}

function beetle(kind, boss) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const B = boss ? 'dune' : 'beetle';
    const cMain = boss ? P.sand : P.beetle, cLight = boss ? 0xfff0b0 : P.beetleLight, cDark = boss ? P.sandDark : P.beetleDark;
    const shellColor = (x, y, z, nx, ny) => {
        const ax = Math.abs(x);
        if (ax < 0.07 && ny > 0.2) return cDark;
        return ax > 0.24 && ax < 0.42 && ny > 0.35 ? cLight : cMain;
    };
    const body = part(base, 'body', geo(B + '.body', () => {
        const k = kit();
        k.add(SPH(0.62, 9, 3, 0, TAU, PI / 2, PI / 2), cDark, {s: [0.95, 0.5, 1.1], p: [0, 0.02, 0], grad: 0});
        if (!boss) k.add(SPH(0.75, 10, 4, 0, TAU, 0, PI / 2), shellColor, {s: [0.95, 0.72, 1.18], p: [0, 0, -0.04], grad: 0.3});
        else {
            k.add(SPH(0.66, 9, 4, 0, TAU, 0, PI / 2), 0x4a3018, {s: [0.9, 0.6, 1.15], p: [0, 0, -0.05], grad: 0.3});
            k.add(SPH(0.4, 8, 4, 0, TAU, 0, PI / 2), cMain, {s: [1.3, 0.7, 0.8], p: [0, 0.02, 0.55], grad: 0.25});
            for (const sx of [1, -1]) spikeAt(k, [sx * 0.35, 0.18, 0.72], [sx * 0.5, 0.6, 0.6], 0.07, 0.25, cLight);
        }
        return k.build();
    }), M.toon, 0, 0.38, 0);
    let elL = null, elR = null, wings = null;
    if (boss) {
        const elytra = () => {
            const k = kit();
            k.add(SPH(0.72, 7, 4, PI / 2, PI, 0, PI / 2), (x, y, z, nx, ny) => (x < 0.1 ? cDark : x > 0.3 && x < 0.48 && ny > 0.3 ? cLight : cMain), {s: [0.9, 0.75, 1.2], grad: 0.3});
            k.add(ICO(0.08, 0), P.gem, {p: [0.3, 0.42, -0.1], grad: 0});
            k.add(ICO(0.06, 0), P.gem, {p: [0.4, 0.3, -0.45], grad: 0});
            return k.build(0, 0, -0.25);
        };
        elL = pivot(body, 0.02, 0, 0.25);
        part(elL, 'elytraL', geo('dune.elytraL', elytra));
        elR = pivot(body, -0.02, 0, 0.25);
        part(elR, 'elytraR', geo('dune.elytraR', () => mirrorGeo(geo('dune.elytraL', elytra))));
        wings = part(body, 'wings', geo('dune.wings', () => {
            const k = kit();
            const pts = [[0, 0], [0.5, 0.15], [1.2, 0.05], [1.5, -0.25], [1.1, -0.5], [0.4, -0.35]];
            k.add(EXT(pts, 0.03), (x, y, z) => (Math.round(x * 5) % 2 ? 0xc8ecff : 0xa6d4f0), {r: [PI / 2, 0, -0.2], p: [0.15, 0.35, 0.1], grad: 0, vary: 0.1});
            k.mirror();
            return k.build();
        }), M.toon, 0, 0, 0);
    }
    const head = part(body, 'head', geo(B + '.head', () => {
        const k = kit();
        k.add(SPH(0.38, 8, 5), cDark, {s: [1.05, 0.8, 0.9], p: [0, 0.02, 0.12]});
        if (boss) {
            horn(k, [0, 0.12, 0.3], [0, 0.55, 1], 1.0, 0.13, 0.35, [-1, 0, 0], cLight, cLight, 3);
            for (const sx of [1, -1]) horn(k, [sx * 0.22, 0.05, 0.28], [sx * 0.5, 0.2, 1], 0.45, 0.06, 0.4, [0, -sx, 0], cDark, 0x2a1a08, 2);
        } else {
            horn(k, [0, 0.16, 0.3], [0, 0.9, 1], 0.8, 0.12, 0.5, [-1, 0, 0], cLight, 0xe0e6ff, 3);
            for (const sx of [1, -1]) horn(k, [sx * 0.2, -0.05, 0.36], [sx * 0.4, -0.1, 1], 0.3, 0.045, 0.6, [0, -sx, 0], cDark, P.ink, 1);
        }
        eyes(k, 0.24, 0.14, 0.36, 0.1, {white: boss ? 0xffe07a : P.eye, dir: [0.3, 0.45, 1]});
        return k.build();
    }), M.toon, 0, -0.02, 0.62);
    const legs = (name, sides) => part(pivot(base, 0, 0, 0), name, geo(B + '.' + name, () => {
        const k = kit(), r = boss ? 0.055 : 0.05;
        sides.forEach((sx, i) => {
            const z = [0.38, 0, -0.38][i];
            const dz = [0.2, 0, -0.2][i];
            const hip = [sx * 0.5, 0.3, z], knee = [sx * 0.74, 0.42, z + dz], foot = [sx * 0.82, 0.0, z + dz * 1.4];
            stick(k, hip, knee, r * 1.9, r * 1.5, cDark, 4);
            stick(k, knee, foot, r * 1.5, r * 0.9, cDark, 4);
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1, 1]), legsB = legs('legsB', [-1, 1, -1]);
    const heavy = boss ? 1.8 : 1;
    return finish(kind, sc, a => {
        react(base, a, {flip: PI, heavy});
        const t = a.t, m = a.move, w = a.t * TAU * (boss ? 1.6 : 2.6), s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, boss ? 0.5 : 0.45, boss ? 0.62 : 0.6);
        const flail = a.hooked || a.dying > 0 ? 1 : 0;
        const fs = Math.sin(t * 28);
        legsA.parent.position.set(0, Math.max(0, c) * 0.12 * m + flail * 0.1 * fs, s * 0.16 * m);
        legsB.parent.position.set(0, Math.max(0, -c) * 0.12 * m - flail * 0.1 * fs, -s * 0.16 * m);
        body.position.set(0, 0.38 + Math.abs(s) * 0.03 * m + 0.015 * Math.sin(t * 2.6), Math.max(0, st) * 0.3);
        body.rotation.set(-Math.max(0, -st) * 0.2, s * 0.09 * m, s * 0.06 * m);
        head.rotation.set(st * 0.55 + 0.05 * Math.sin(t * 2.6 - 0.5), 0.15 * Math.sin(t * 0.9) * (1 - m), 0);
        if (boss) {
            const open = Math.max(0, -st) * 1.3 + 0.04 * (1 + Math.sin(t * 2.2)) + a.hit * 0.5;
            elL.rotation.set(-open * 0.4, 0, open * 0.9);
            elR.rotation.set(-open * 0.4, 0, -open * 0.9);
            const wv = smooth(open * 2);
            wings.scale.set(wv, wv, wv * (0.85 + 0.15 * Math.sin(t * 40)));
            wings.position.y = 0.05;
        }
    }, {height: boss ? 1.6 : 1.3, boss});
}

// X-mirrored copy with winding fixed.
function mirrorGeo(g) {
    const pos = g.attributes.position.array, col = g.attributes.color.array;
    const p = new Float32Array(pos.length), c = new Float32Array(col.length);
    for (let i = 0; i < pos.length; i += 9) {
        const order = [0, 6, 3];
        for (let j = 0; j < 3; j++) {
            const s = i + order[j], d = i + j * 3;
            p[d] = -pos[s]; p[d + 1] = pos[s + 1]; p[d + 2] = pos[s + 2];
            c[d] = col[s]; c[d + 1] = col[s + 1]; c[d + 2] = col[s + 2];
        }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    out.setAttribute('color', new THREE.BufferAttribute(c, 3));
    out.computeVertexNormals(); out.computeBoundingBox(); out.computeBoundingSphere();
    return out;
}

function boar(kind, boss) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const B = boss ? 'ember' : 'boar';
    const cMain = boss ? P.char : P.boar, cDark = boss ? 0x1e1a1a : P.boarDark;
    const body = part(base, 'body', geo(B + '.body', () => {
        const k = kit();
        k.add(SPH(0.62, 9, 6), (x, y, z, nx, ny) => (ny < -0.55 && !boss ? 0xc8875a : cMain), {s: [0.85, 0.78, 1.15], jit: 0.04, grad: 0.3});
        if (!boss) for (let i = 0; i < 5; i++) {
            const z = 0.45 - i * 0.24;
            spikeAt(k, [0, 0.46 - Math.abs(z - 0.1) * 0.15, z], [0, 1, -0.5], 0.09, 0.26 - i * 0.02, cDark, 4);
        } else for (let i = 0; i < 6; i++) {
            const a = (i / 5 - 0.5) * 1.8;
            k.add(DOD(0.16), 0x4a4446, {p: [Math.sin(a) * 0.5, 0.15 + Math.cos(a) * 0.3, -0.2 + (i % 2) * 0.3], jit: 0.1});
        }
        return k.build();
    }), M.toon, 0, 0.62, 0);
    let cracks = null, mane = null;
    if (boss) {
        cracks = part(body, 'cracks', geo('ember.cracks', () => {
            const k = kit();
            const lines = [[[0.45, 0.1, 0.3], [0.52, -0.1, 0], [0.4, 0.0, -0.4]], [[-0.45, 0.15, 0.2], [-0.53, -0.05, -0.15], [-0.4, -0.2, -0.45]],
                [[0.2, 0.42, -0.4], [0, 0.45, -0.6]], [[-0.3, 0.38, 0.35], [0.0, 0.48, 0.1]]];
            for (const l of lines) for (let i = 0; i < l.length - 1; i++) stick(k, l[i], l[i + 1], 0.045, 0.045, P.lava, 4);
            return k.build();
        }), M.glow);
        mane = part(body, 'mane', geo('ember.mane', () => {
            const k = kit();
            for (let i = 0; i < 6; i++) {
                const z = 0.5 - i * 0.22, h = 0.55 - Math.abs(i - 1.5) * 0.07;
                spikeAt(k, [0, 0.38, z], [0, 1, -0.6], 0.15, h, i % 2 ? P.ember : P.lava, 5);
                spikeAt(k, [0, 0.38, z], [0, 1, -0.5], 0.08, h * 0.7, 0xfff2a0, 4);
            }
            return k.build();
        }), M.glow);
    }
    const head = part(body, 'head', geo(B + '.head', () => {
        const k = kit();
        k.add(SPH(0.48, 8, 6), cMain, {s: [1, 0.9, 1], p: [0, 0.02, 0.1], jit: 0.03});
        k.add(CYL(0.23, 0.26, 0.26, 8), boss ? 0x6a5a58 : P.snout, {r: [PI / 2 - 0.25, 0, 0], p: [0, -0.06, 0.56], grad: 0});
        k.add(SPH(0.05, 4, 3), P.ink, {p: [0.09, 0.02, 0.69], grad: 0});
        k.add(SPH(0.05, 4, 3), P.ink, {p: [-0.09, 0.02, 0.69], grad: 0});
        const tl = boss ? 0.6 : 0.4, tr = boss ? 0.09 : 0.065;
        for (const sx of [1, -1]) {
            horn(k, [sx * 0.22, -0.16, 0.56], [sx * 0.35, 0.9, 0.35], tl, tr, 0.5, [0, 0, sx], P.bone, P.bone, 2);
            k.add(CONE(0.2, 0.42, 4), cDark, {p: [sx * 0.38, 0.4, -0.05], r: [-0.4, 0, -sx * 0.75], s: [1, 1, 0.45], grad: 0.3});
            k.add(BOX(0.22, 0.07, 0.07), boss ? 0x110c0c : P.ink, {p: [sx * 0.18, 0.33, 0.4], r: [0.3, 0, sx * 0.45], grad: 0});
        }
        if (boss) eyes(k, 0.19, 0.2, 0.42, 0.09, {white: P.lava, iris: 0x8a1a00, dir: [0, 0.4, 1]});
        else eyes(k, 0.19, 0.2, 0.43, 0.085, {white: false, pupil: 1, dir: [0, 0.4, 1]});
        return k.build();
    }), M.toon, 0, 0.08, 0.58);
    const legs = (name, list) => part(pivot(base, 0, 0.45, 0), name, geo(B + '.' + name, () => {
        const k = kit();
        for (const [x, z] of list) {
            k.add(CYL(0.13, 0.11, 0.38, 5, true), cMain, {p: [x, -0.22, z]});
            k.add(CYL(0.12, 0.13, 0.1, 5), boss ? 0x110c0c : 0x3a2418, {p: [x, -0.42, z], grad: 0});
        }
        return k.build();
    }));
    const legsA = legs('legsA', [[0.3, 0.38], [-0.3, -0.38]]), legsB = legs('legsB', [[-0.3, 0.38], [0.3, -0.38]]);
    const tail = part(body, 'tail', geo(B + '.tail', () => {
        const k = kit();
        k.add(TOR(0.1, 0.03, 3, 6, PI * 1.5), boss ? P.char : 0xd08a70, {p: [0, 0.05, -0.05], r: [0, PI / 2, 0]});
        if (boss) { spikeAt(k, [0, 0.12, -0.12], [0, 1, -1], 0.1, 0.4, P.lava); }
        else k.add(ICO(0.07, 0), cDark, {p: [0, 0.12, -0.1]});
        return k.build();
    }), boss ? M.toon : M.toon, 0, 0.12, -0.7);
    const heavy = boss ? 1.8 : 1;
    return finish(kind, sc, a => {
        react(base, a, {heavy});
        const t = a.t, m = a.move, w = a.t * TAU * (boss ? 1.5 : 2.4), s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.5, 0.62);
        const flail = a.hooked ? Math.sin(t * 26) * 0.7 : 0;
        legsA.parent.rotation.x = s * 0.6 * m + flail;
        legsB.parent.rotation.x = -s * 0.6 * m - flail;
        const bob = (1 - Math.cos(2 * w)) / 2;
        body.position.set(0, 0.62 + bob * 0.07 * m + 0.015 * Math.sin(t * 2.4), st * 0.45);
        body.rotation.set(Math.sin(2 * w) * 0.05 * m + st * 0.15, s * 0.08 * m, s * 0.08 * m);
        squash(body, -0.06 * (1 - bob) * m * heavy + 0.025 * Math.sin(t * 2.4) - Math.max(0, -st) * 0.1);
        const toss = st > 0.6 ? -(st - 0.6) * 1.3 : st < 0 ? -st * 0.4 : st * 0.4;
        head.rotation.set(toss + Math.sin(2 * w - 0.6) * 0.06 * m, 0, 0);
        tail.rotation.set(0, 0, Math.sin(t * 14) * 0.5);
        if (mane) { const f = 1 + 0.12 * Math.sin(t * 17) + 0.08 * Math.sin(t * 29); mane.scale.set(1, f + Math.max(0, st) * 0.4, 1); }
        if (cracks) cracks.scale.setScalar(1);
    }, {height: boss ? 1.8 : 1.4, boss});
}

function bat(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const body = part(base, 'body', geo('bat.body', () => {
        const k = kit();
        k.add(ICO(0.42, 1), (x, y, z, nx, ny, nz) => (nz > 0.5 && ny < 0.1 ? 0xb88ae0 : P.bat), {s: [1, 0.95, 0.95], jit: 0.05});
        for (const sx of [1, -1]) {
            k.add(CONE(0.24, 0.6, 4), P.bat, {p: [sx * 0.26, 0.55, -0.04], r: [0, 0, -sx * 0.45], s: [1, 1, 0.55]});
            k.add(CONE(0.14, 0.4, 4), P.batEar, {p: [sx * 0.27, 0.52, 0.04], r: [0, 0, -sx * 0.45], s: [1, 1, 0.3], grad: 0});
            spikeAt(k, [sx * 0.07, -0.12, 0.36], [0, -1, 0.2], 0.035, 0.1, P.tooth, 4);
        }
        eyes(k, 0.15, 0.1, 0.34, 0.12, {dir: [0, 0.2, 1]});
        k.add(SPH(0.06, 5, 3), 0xff9ec8, {p: [0, -0.02, 0.42], s: [1.2, 0.7, 0.8], grad: 0});
        return k.build();
    }), M.toon, 0, 1.5, 0);
    const wingGeo = side => () => {
        const k = kit();
        const pts = [[0, 0.16], [0.45, 0.28], [0.95, 0.24], [1.3, 0.02], [1.05, -0.28], [0.88, -0.1], [0.62, -0.38], [0.46, -0.12], [0.2, -0.28], [0, -0.1]];
        k.add(EXT(pts, 0.04), P.batDark, {r: [PI / 2, 0, 0], s: [side, 1, 1], grad: 0, vary: 0.04});
        for (const [x, z] of [[1.3, -0.02], [1.05, 0.28], [0.62, 0.38]]) stick(k, [0, 0.03, -0.05], [side * x, 0.03, z], 0.035, 0.02, P.bat, 4);
        spikeAt(k, [side * 0.95, 0.03, -0.24], [0, 0, -1], 0.03, 0.1, P.tooth, 3);
        return k.build();
    };
    const wingL = part(body, 'wingL', geo('bat.wingL', wingGeo(1)), M.toon, 0.3, 0.05, -0.05);
    const wingR = part(body, 'wingR', geo('bat.wingR', wingGeo(-1)), M.toon, -0.3, 0.05, -0.05);
    const feet = part(body, 'feet', geo('bat.feet', () => {
        const k = kit();
        for (const sx of [1, -1]) { stick(k, [sx * 0.1, 0, 0], [sx * 0.12, -0.18, -0.05], 0.035, 0.03, P.batDark, 4); k.add(SPH(0.05, 4, 3), P.batEar, {p: [sx * 0.12, -0.2, -0.05]}); }
        return k.build();
    }), M.toon, 0, -0.32, -0.05);
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, d = a.dying;
        const rate = a.hooked ? 30 : 13 + 3 * m;
        const ph = t * rate;
        let flap = 0.3 + 0.75 * Math.sin(ph);
        const st = strike(a.attack, 0.4, 0.55);
        let y = 1.45 - 0.1 * Math.sin(ph) + 0.1 * Math.sin(t * 1.7), z = 0;
        if (st < 0) { y += -st * 0.35; flap += -st * 0.3; }
        else if (st > 0) { y -= st * 0.75; z += st * 0.7; flap = -0.4 + 0.3 * Math.sin(ph); }
        if (d > 0) { y *= 1 - smooth(d / 0.6); flap = 0.9 * (1 - d) + 0.2 * Math.sin(t * 20) * (1 - d); }
        body.position.set(0, y, z);
        body.rotation.set(0.25 * m + st * 0.4, 0, 0);
        squash(body, -0.08 * Math.sin(ph));
        wingL.rotation.set(0, 0.15 * Math.cos(ph), flap);
        wingR.rotation.set(0, -0.15 * Math.cos(ph), -flap);
        feet.rotation.x = -0.4 * m + 0.2 * Math.sin(ph - 1);
    }, {height: 2.2, flyer: true});
}

function shroom(kind, boss) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const B = boss ? 'mold' : 'shroom';
    const capC = boss ? P.mold : P.shroom, stemC = boss ? 0xe8d8f0 : P.stem;
    // Chubby stem body with the face; the cap is a hat small enough not to hide it from above.
    const sb = boss ? 1.3 : 1;
    const stem = part(base, 'stem', geo(B + '.stem', () => {
        const k = kit();
        k.add(LATHE([[0, 0], [0.38, 0.0], [0.46, 0.2], [0.45, 0.42], [0.38, 0.66], [0.3, 0.8], [0, 0.82]].map(([x, y]) => [x * sb, y * sb]), 10), stemC, {jit: 0.02, grad: 0.3});
        const fy = 0.42 * sb, fz = 0.43 * sb;
        if (boss) eyes(k, 0.16 * sb, fy + 0.04, fz - 0.02, 0.1 * sb, {white: 0xffffff, dir: [0, 0.35, 1]});
        else eyes(k, 0.15, fy + 0.03, fz - 0.01, 0.085, {white: false, pupil: 1, dir: [0, 0.35, 1]});
        k.add(SPH(0.08 * sb, 6, 4, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, fy - 0.1 * sb, fz + 0.02], s: [1, 0.8, 0.4], r: [-0.3, 0, 0], grad: 0});
        for (const sx of [1, -1]) {
            k.add(SPH(0.075 * sb, 6, 3), P.blush, {p: [sx * 0.27 * sb, fy - 0.06 * sb, fz - 0.07 * sb], s: [1, 0.55, 0.4], r: [-0.3, sx * 0.6, 0], grad: 0, vary: 0});
            if (!boss) k.add(SPH(0.1, 5, 4), stemC, {p: [sx * 0.46, 0.28, 0.04], s: [1, 1.4, 1], r: [0, 0, sx * 0.5]});
        }
        if (boss) {
            for (const sx of [1, -1]) k.add(BOX(0.16, 0.05, 0.05), 0x5a3a6a, {p: [sx * 0.2, fy + 0.2, fz - 0.04], r: [0.3, 0, -sx * 0.3], grad: 0});
            for (let i = 0; i < 6; i++) {
                const a = i * 1.05 + 0.3;
                stick(k, [Math.sin(a) * 0.45, 0.15, Math.cos(a) * 0.45], [Math.sin(a) * 0.95, 0.0, Math.cos(a) * 0.95], 0.1, 0.03, 0xb8a0c8, 4);
            }
        }
        return k.build();
    }), M.toon, 0, 0.1, 0);
    const capR = boss ? 1.05 : 0.6;
    const cap = part(stem, 'cap', geo(B + '.cap', () => {
        const k = kit(), R = capR, h = boss ? 0.75 : 0.55;
        const prof = [[0, -0.04], [R * 0.5, -0.06], [R * 0.95, -0.06], [R, 0.04], [R * 0.9, h * 0.45], [R * 0.6, h * 0.85], [0, h]];
        k.add(LATHE(prof, boss ? 12 : 10), (x, y) => (y < -0.02 ? (boss ? 0xc8a8e0 : 0xf2d8b0) : capC), {grad: 0.15});
        if (!boss) {
            const spots = [[0, 1, 0, 0.14], [0.7, 0.55, 0.5, 0.11], [-0.75, 0.5, 0.35, 0.11], [0.15, 0.6, -0.85, 0.12], [-0.6, 0.55, -0.6, 0.1]];
            for (const [x, y, z, r] of spots) {
                _a.set(x, y, z).normalize();
                const px = _a.x * R * 0.97, py = _a.y * h * 0.98, pz = _a.z * R * 0.97;
                k.add(SPH(r, 6, 3), P.shroomSpot, {q: new THREE.Quaternion().setFromUnitVectors(_up, _a), s: [1, 0.3, 1], p: [px, py, pz], grad: 0});
            }
        }
        return k.build();
    }), M.toon, 0, 0.8 * sb, -0.02);
    let spots = null, armL = null, armR = null;
    if (boss) {
        spots = part(cap, 'spots', geo('mold.spots', () => {
            const k = kit();
            const list = [[0, 1, 0, 0.18], [0.7, 0.5, 0.5, 0.14], [-0.75, 0.45, 0.4, 0.15], [0.2, 0.55, -0.8, 0.16], [-0.5, 0.65, -0.5, 0.13], [0.85, 0.3, -0.4, 0.12], [-0.9, 0.25, -0.25, 0.1], [0.35, 0.8, 0.3, 0.09]];
            for (const [x, y, z, r] of list) {
                _a.set(x, y, z).normalize();
                k.add(SPH(r, 6, 3), P.moldSpot, {q: new THREE.Quaternion().setFromUnitVectors(_up, _a), s: [1, 0.35, 1], p: [_a.x * capR * 0.97, _a.y * 0.73, _a.z * capR * 0.97], grad: 0});
            }
            // two babies riding on the cap
            for (const [x, z, s] of [[0.45, -0.3, 1], [-0.35, -0.45, 0.8]]) {
                k.add(CYL(0.06 * s, 0.07 * s, 0.18 * s, 5), 0xe8d8f0, {p: [x, 0.62, z]});
                k.add(SPH(0.15 * s, 6, 3, 0, TAU, 0, PI / 2), P.moldSpot, {p: [x, 0.7 + 0.04 * s, z], s: [1, 0.8, 1]});
            }
            return k.build();
        }), M.glow);
        const arm = side => () => {
            const k = kit();
            stick(k, [0, 0, 0], [side * 0.3, -0.25, 0.1], 0.09, 0.07, 0xe8d8f0, 5);
            k.add(SPH(0.11, 6, 4), 0xe8d8f0, {p: [side * 0.33, -0.3, 0.12]});
            return k.build();
        };
        armL = part(stem, 'armL', geo('mold.armL', arm(1)), M.toon, 0.55, 0.5, 0.05);
        armR = part(stem, 'armR', geo('mold.armR', arm(-1)), M.toon, -0.55, 0.5, 0.05);
    }
    const footGeo = geo(B + '.foot', () => kit().add(SPH(boss ? 0.2 : 0.17, 6, 4), boss ? 0x7a5a90 : 0xc8a070, {s: [1, 0.6, 1.3]}).build());
    const footL = part(base, 'footL', footGeo, M.toon, 0.22, 0.08, 0.05);
    const footR = part(base, 'footR', footGeo, M.toon, -0.22, 0.08, 0.05);
    const heavy = boss ? 1.6 : 1;
    return finish(kind, sc, a => {
        react(base, a, {heavy});
        const t = a.t, m = a.move, w = a.t * TAU * (boss ? 1.2 : 2.0), s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, boss ? 0.5 : 0.45, boss ? 0.62 : 0.6);
        footL.position.set(0.22, 0.08 + Math.max(0, s) * 0.14 * m, 0.05 + c * 0.12 * m);
        footR.position.set(-0.22, 0.08 + Math.max(0, -s) * 0.14 * m, 0.05 - c * 0.12 * m);
        const bob = Math.abs(s);
        stem.position.set(0, 0.1 + bob * 0.08 * m, Math.max(0, st) * 0.25);
        stem.rotation.set(st * 0.45 + 0.04 * m, 0, s * 0.16 * m);
        squash(stem, 0.03 * Math.sin(t * 2.3) - (1 - bob) * 0.06 * m - Math.max(0, -st) * 0.12);
        const lag = Math.sin(w - 0.9);
        cap.rotation.set(-(boss ? 0.38 : 0.12) - st * 0.25 + 0.05 * Math.sin(t * 2.3 - 0.8), 0, -lag * 0.14 * m);
        const puff = Math.max(0, st) * 0.18 + (boss ? 0.03 * Math.sin(t * 1.6) : 0);
        cap.scale.set(1 + puff, 1 - puff * 0.6, 1 + puff);
        if (armL) {
            armL.rotation.set(-s * 0.4 * m + st * -1.2, 0, 0.2 + 0.1 * Math.sin(t * 2));
            armR.rotation.set(s * 0.4 * m + st * -1.2, 0, -0.2 - 0.1 * Math.sin(t * 2));
            spots.scale.setScalar(1 + 0.04 * Math.sin(t * 3));
        }
    }, {height: boss ? 1.6 : 1.5, boss});
}

function imp(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const body = part(base, 'body', geo('imp.body', () => {
        const k = kit();
        k.add(SPH(0.3, 7, 5), (x, y, z, nx, ny, nz) => (nz > 0.5 ? 0xffb070 : P.imp), {s: [1, 1.1, 0.9], jit: 0.03});
        return k.build();
    }), M.toon, 0, 0.55, 0);
    const head = part(body, 'head', geo('imp.head', () => {
        const k = kit();
        k.add(SPH(0.4, 8, 6), P.imp, {s: [1.12, 0.92, 1], jit: 0.03});
        for (const sx of [1, -1]) {
            horn(k, [sx * 0.2, 0.28, -0.02], [sx * 0.4, 1, -0.1], 0.42, 0.075, 0.45, [0, 0, -sx], P.horn, 0xffe090, 2);
            k.add(CONE(0.12, 0.42, 4), P.imp, {p: [sx * 0.52, 0.05, -0.05], r: [0, 0, -sx * 1.25], s: [1, 1, 0.45]});
        }
        eyes(k, 0.15, 0.08, 0.3, 0.11, {white: 0xfff27a, dir: [0, 0.15, 1], slit: true, pupil: 0.5});
        k.add(BOX(0.12, 0.04, 0.05), P.impDark, {p: [0.15, 0.22, 0.34], r: [0.2, 0, -0.35], grad: 0});
        k.add(BOX(0.12, 0.04, 0.05), P.impDark, {p: [-0.15, 0.22, 0.34], r: [0.2, 0, 0.35], grad: 0});
        k.add(SPH(0.17, 8, 4, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, -0.1, 0.33], s: [1.1, 0.6, 0.45], r: [-0.3, 0, 0], grad: 0});
        for (const sx of [1, -1]) spikeAt(k, [sx * 0.09, -0.11, 0.39], [0, -1, 0.1], 0.03, 0.08, P.tooth, 3);
        return k.build();
    }), M.toon, 0, 0.42, 0.04);
    const arm = side => () => {
        const k = kit();
        stick(k, [0, 0, 0], [side * 0.06, -0.26, 0.04], 0.06, 0.05, P.imp, 4);
        k.add(SPH(0.08, 5, 4), P.imp, {p: [side * 0.06, -0.3, 0.05]});
        for (const dx of [-0.04, 0, 0.04]) spikeAt(k, [side * 0.06 + dx, -0.33, 0.08], [0, -0.4, 1], 0.022, 0.1, P.horn, 3);
        return k.build();
    };
    const armL = part(body, 'armL', geo('imp.armL', arm(1)), M.toon, 0.27, 0.12, 0);
    const armR = part(body, 'armR', geo('imp.armR', arm(-1)), M.toon, -0.27, 0.12, 0);
    const leg = () => {
        const k = kit();
        stick(k, [0, 0, 0], [0, -0.32, -0.02], 0.07, 0.05, P.impDark, 4);
        k.add(CONE(0.07, 0.2, 4), P.impDark, {p: [0, -0.35, 0.06], r: [PI / 2, 0, 0], s: [1, 1, 0.6]});
        return k.build();
    };
    const legGeo = geo('imp.leg', leg);
    const legL = part(base, 'legL', legGeo, M.toon, 0.13, 0.38, 0);
    const legR = part(base, 'legR', legGeo, M.toon, -0.13, 0.38, 0);
    const tail = part(body, 'tail', geo('imp.tail', () => {
        const k = kit();
        const pts = [[0, 0, 0], [0, 0.05, -0.2], [0, 0.2, -0.38], [0, 0.42, -0.45]];
        for (let i = 0; i < 3; i++) stick(k, pts[i], pts[i + 1], 0.04 - i * 0.008, 0.035 - i * 0.008, P.impDark, 4);
        k.add(TET(0.1), P.impDark, {p: [0, 0.48, -0.46], s: [1, 1.4, 0.5], r: [0, 0, PI / 4]});
        return k.build();
    }), M.toon, 0, -0.12, -0.22);
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, w = a.t * TAU * 3.2, s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.35, 0.5);
        const flail = a.hooked ? Math.sin(t * 30) : 0;
        legL.rotation.x = s * 0.9 * m + flail * 0.8;
        legR.rotation.x = -s * 0.9 * m - flail * 0.8;
        const bob = Math.abs(c);
        body.position.set(0, 0.55 + bob * 0.12 * m + 0.02 * Math.sin(t * 4), Math.max(0, st) * 0.3);
        body.rotation.set(0.2 * m + st * 0.25, s * 0.15 * m, 0);
        squash(body, 0.04 * Math.sin(t * 4) + (bob - 0.5) * 0.12 * m);
        head.rotation.set(-Math.sin(2 * w - 0.7) * 0.08 * m - 0.1 * m + st * 0.2, 0.2 * Math.sin(t * 1.3) * (1 - m), 0.1 * Math.sin(t * 2.1) * (1 - m));
        const raise = st < 0 ? -st : 0, slash = st > 0 ? st : 0;
        armL.rotation.set(-s * 0.9 * m - raise * 2.4 + slash * 0.6 + flail, 0, 0.3 + raise * 0.2 - slash * 0.5);
        armR.rotation.set(s * 0.9 * m - raise * 2.4 + slash * 0.6 - flail, 0, -0.3 - raise * 0.2 + slash * 0.5);
        tail.rotation.set(0, Math.sin(t * 5 - 0.5) * 0.4, Math.sin(t * 3) * 0.2);
    }, {height: 1.6});
}

function crab(kind, boss) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const B = boss ? 'king' : 'crab';
    const cMain = boss ? 0xe0402e : P.crab, cLight = boss ? 0xff8a64 : P.crabLight, cDark = boss ? 0x8a2016 : P.crabDark;
    const body = part(base, 'body', geo(B + '.body', () => {
        const k = kit();
        k.add(SPH(0.62, 10, 5), (x, y, z, nx, ny) => (ny > 0.75 && hash(x * 40, z * 40, 3) < 0.25 ? cLight : ny < -0.3 ? 0xffc6a0 : cMain), {s: [1.15, 0.5, 0.85], jit: 0.04, grad: 0.25});
        for (const sx of [1, -1]) {
            stick(k, [sx * 0.15, 0.15, 0.36], [sx * 0.2, 0.48, 0.42], 0.045, 0.04, cMain, 4);
            spikeAt(k, [sx * 0.62, 0.05, 0.25], [sx, 0.2, 0.3], 0.07, 0.18, cDark, 4);
        }
        eyes(k, 0.2, 0.55, 0.44, boss ? 0.12 : 0.11, {dir: [0, 0.3, 1]});
        k.add(SPH(0.07, 5, 3, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, 0.08, 0.5], s: [1.4, 0.8, 0.5], grad: 0});
        if (boss) for (const [x, z] of [[0.35, -0.2], [-0.4, -0.05], [0.1, -0.4], [-0.15, 0.1]]) {
            k.add(CYL(0.08, 0.1, 0.08, 6), 0xe8e0c8, {p: [x, 0.3 - Math.abs(x) * 0.15, z], grad: 0});
            k.add(DISC(0.05, 6), 0x8a8070, {p: [x, 0.345 - Math.abs(x) * 0.15, z], r: [-PI / 2, 0, 0], grad: 0});
        }
        return k.build();
    }), M.toon, 0, 0.42, 0);
    let crown = null;
    if (boss) crown = part(body, 'crown', geo('king.crown', () => {
        const k = kit();
        k.add(CYL(0.26, 0.24, 0.14, 8, true), P.gold, {p: [0, 0.07, 0], grad: 0.2});
        for (let i = 0; i < 5; i++) {
            const a = i / 5 * TAU;
            k.add(CONE(0.07, 0.2, 4), P.gold, {p: [Math.sin(a) * 0.24, 0.24, Math.cos(a) * 0.24], grad: 0});
            k.add(OCT(0.04), i % 2 ? P.gem : P.ruby, {p: [Math.sin(a) * 0.27, 0.07, Math.cos(a) * 0.27], grad: 0});
        }
        return k.build();
    }), M.toon, 0, 0.28, -0.1);
    // a claw: arm + palm with the fixed jaw; the finger is its own part
    const clawGeo = (big, side) => () => {
        const k = kit(), s = big ? (boss ? 1.25 : 1) : 0.6;
        stick(k, [0, 0, 0], [side * 0.18 * s, 0.05, 0.28 * s], 0.07 * s, 0.06 * s, cMain, 5);
        k.add(SPH(0.26 * s, 7, 5), cLight, {p: [side * 0.22 * s, 0.08, 0.46 * s], s: [0.85, 0.75, 1.15], jit: 0.03});
        k.add(CONE(0.12 * s, 0.38 * s, 5), cMain, {p: [side * 0.24 * s, 0.03, 0.78 * s], r: [PI / 2, 0, 0], s: [1, 1, 0.7]});
        k.add(CONE(0.05 * s, 0.1 * s, 4), cDark, {p: [side * 0.24 * s, 0.03, 0.98 * s], r: [PI / 2, 0, 0]});
        return k.build();
    };
    const fingerGeo = big => () => {
        const k = kit(), s = big ? (boss ? 1.25 : 1) : 0.6;
        k.add(CONE(0.11 * s, 0.42 * s, 5), cLight, {p: [0, 0, 0.2 * s], r: [PI / 2 + 0.2, 0, 0], s: [1, 1, 0.65]});
        k.add(CONE(0.05 * s, 0.1 * s, 4), cDark, {p: [0, -0.04 * s, 0.43 * s], r: [PI / 2 + 0.3, 0, 0]});
        return k.build();
    };
    const bigR = true, bigL = !!boss;
    const clawR = part(body, 'clawR', geo(B + '.clawR', clawGeo(bigR, -1)), M.toon, -0.5, 0.0, 0.32);
    const cs = boss ? 1.25 : 1;
    const fingR = part(clawR, 'fingerR', geo(B + '.fingR', fingerGeo(bigR)), M.toon, -0.22 * cs, 0.2 * cs, 0.55 * cs);
    const clawL = part(body, 'clawL', geo(B + '.clawL', clawGeo(bigL, 1)), M.toon, 0.5, 0.0, 0.32);
    const fingL = part(clawL, 'fingerL', geo(B + '.fingL', fingerGeo(bigL)), M.toon, bigL ? 0.22 * cs : 0.13, bigL ? 0.2 * cs : 0.12, bigL ? 0.55 * cs : 0.33);
    const legs = (name, sides) => part(pivot(base), name, geo(B + '.' + name, () => {
        const k = kit();
        sides.forEach((sx, i) => {
            const z = [0.1, -0.15, -0.38][i];
            const hip = [sx * 0.55, 0.38, z], knee = [sx * 0.95, 0.5, z - 0.05], foot = [sx * 1.12, 0, z - 0.1];
            stick(k, hip, knee, 0.06, 0.05, cMain, 4);
            stick(k, knee, foot, 0.05, 0.015, cDark, 4);
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1, 1]), legsB = legs('legsB', [-1, 1, -1]);
    const heavy = boss ? 1.8 : 1;
    return finish(kind, sc, a => {
        react(base, a, {flip: PI, heavy});
        const t = a.t, m = a.move, w = a.t * TAU * (boss ? 1.7 : 2.8), s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.5, 0.62);
        const fl = a.hooked || a.dying > 0 ? Math.sin(t * 30) * 0.1 : 0;
        legsA.parent.position.set(s * 0.08 * m, Math.max(0, c) * 0.1 * m + fl, 0);
        legsB.parent.position.set(-s * 0.08 * m, Math.max(0, -c) * 0.1 * m - fl, 0);
        body.position.set(s * 0.05 * m, 0.42 + 0.02 * Math.sin(t * 3) + Math.abs(c) * 0.03 * m, 0);
        body.rotation.set(0, s * 0.1 * m, s * 0.06 * m);
        const raise = st < 0 ? -st : 0, slam = st > 0 ? st : 0;
        const snap = 0.25 + 0.2 * Math.sin(t * 2.5) * (1 - raise);
        clawR.rotation.set(-raise * 1.2 + slam * 0.5 + 0.15 * Math.sin(t * 2), 0, 0);
        fingR.rotation.x = -(snap + raise * 0.6) + slam * 0.3;
        clawL.rotation.set((boss ? -raise * 1.2 + slam * 0.5 : 0) + 0.12 * Math.sin(t * 2 + 1.5), 0, 0);
        fingL.rotation.x = -(0.25 + 0.2 * Math.sin(t * 3 + 1)) - (boss ? raise * 0.6 : 0);
        if (crown) crown.rotation.set(-0.15 * Math.sin(w - 0.8) * m + 0.08 * Math.sin(t * 2.5 - 1), 0, 0.12 + 0.05 * Math.sin(t * 2));
    }, {height: boss ? 1.4 : 1.1, boss});
}

function golem(kind, boss) {
    const sc = scaffold(kind), {base, part} = sc;
    const B = boss ? 'frost' : 'golem';
    const cMain = boss ? 0x8cc4ec : P.golem, cDark = boss ? 0x4a86c0 : P.golemDark, cTop = boss ? 0xf4fbff : P.moss;
    const torso = part(base, 'torso', geo(B + '.torso', () => {
        const k = kit();
        k.add(DOD(0.62), cMain, {s: [1.25, 1, 0.95], jit: 0.08, seed: boss ? 2 : 1, grad: 0.3});
        k.add(DOD(0.5), cTop, {s: [1.35, 0.42, 0.9], p: [0, 0.34, -0.12], jit: 0.1, seed: 3, grad: 0.1});
        if (!boss) for (const [x, z, c] of [[0.35, 0.25, P.flower], [-0.4, 0.1, 0xfff27a], [0.1, -0.3, P.flower]]) k.add(OCT(0.07), c, {p: [x, 0.6, z], grad: 0});
        else k.add(DOD(0.3), cDark, {p: [0, -0.05, 0.42], s: [1.2, 0.8, 0.6], jit: 0.1});
        return k.build();
    }), M.toon, 0, 0.75, 0);
    let crystals = null;
    if (boss) crystals = part(torso, 'crystals', geo('frost.crystals', () => {
        const k = kit();
        const list = [[0.55, 0.45, -0.1, 0.6, 1, -0.3, 0.6], [0.7, 0.3, 0.1, 1, 0.6, 0, 0.45], [-0.55, 0.45, -0.15, -0.5, 1, -0.4, 0.65], [-0.68, 0.28, 0.12, -1, 0.5, 0.2, 0.42],
            [0.15, 0.5, -0.35, 0.2, 1, -0.8, 0.5], [-0.2, 0.42, -0.45, -0.1, 0.7, -1, 0.45]];
        for (const [x, y, z, dx, dy, dz, h] of list) {
            _a.set(dx, dy, dz).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(_up, _a);
            k.add(CYL(0, 0.11, h, 5), 0xc8f4ff, {q, p: [x + _a.x * h / 2, y + _a.y * h / 2, z + _a.z * h / 2], grad: 0.4});
        }
        return k.build();
    }), M.glow);
    const head = part(torso, 'head', geo(B + '.head', () => {
        const k = kit();
        k.add(DOD(0.34), cMain, {s: [1.1, 0.9, 1], jit: 0.06, seed: 5});
        k.add(BOX(0.5, 0.07, 0.12), cDark, {p: [0, 0.15, 0.2], r: [0.35, 0, 0], grad: 0});
        if (!boss) { k.add(DOD(0.15), P.moss, {p: [0.1, 0.24, -0.05], s: [1.4, 0.5, 1.2]}); stick(k, [0.05, 0.28, 0], [0.12, 0.45, 0.02], 0.02, 0.02, 0x4f8a2a); k.add(OCT(0.06), P.flower, {p: [0.12, 0.47, 0.02]}); }
        else for (let i = 0; i < 5; i++) spikeAt(k, [(i - 2) * 0.12, 0.2, 0.0 - Math.abs(i - 2) * 0.05], [(i - 2) * 0.2, 1, -0.1], 0.06, 0.3 - Math.abs(i - 2) * 0.06, P.ice, 4);
        return k.build();
    }), M.toon, 0, 0.8, 0.32);
    part(head, 'eyes', geo(B + '.eyes', () => {
        const k = kit();
        for (const sx of [1, -1]) k.add(ICO(0.09, 0), boss ? 0x7ff0ff : 0xffe066, {p: [sx * 0.13, 0.04, 0.3], s: [1, 0.85, 0.7], grad: 0});
        return k.build();
    }), M.glow);
    const arm = side => () => {
        const k = kit();
        k.add(DOD(0.22), cMain, {p: [side * 0.05, -0.08, 0], jit: 0.08, seed: 7});
        k.add(DOD(0.17), cMain, {p: [side * 0.1, -0.38, 0.02], s: [0.9, 1.3, 0.9], jit: 0.08, seed: 8});
        k.add(DOD(0.27), cDark, {p: [side * 0.12, -0.68, 0.04], jit: 0.1, seed: 9});
        if (!boss) k.add(DOD(0.14), P.moss, {p: [side * 0.08, 0.06, 0], s: [1.4, 0.5, 1.4]});
        else spikeAt(k, [side * 0.12, -0.55, -0.12], [0, 0.2, -1], 0.07, 0.3, P.ice, 4);
        return k.build();
    };
    const armL = part(torso, 'armL', geo(B + '.armL', arm(1)), M.toon, 0.72, 0.18, 0);
    const armR = part(torso, 'armR', geo(B + '.armR', arm(-1)), M.toon, -0.72, 0.18, 0);
    const legGeo = geo(B + '.leg', () => kit().add(DOD(0.22), cDark, {p: [0, -0.2, 0], s: [1, 1.1, 1.1], jit: 0.08}).build());
    const legL = part(base, 'legL', legGeo, M.toon, 0.3, 0.42, 0);
    const legR = part(base, 'legR', legGeo, M.toon, -0.3, 0.42, 0);
    const heavy = boss ? 1.7 : 1.3;
    return finish(kind, sc, a => {
        react(base, a, {heavy});
        const t = a.t, m = a.move, w = a.t * TAU * (boss ? 0.8 : 1.0), s = Math.sin(w), c = Math.cos(w);
        const at = a.attack;
        // overhead double-fist slam: raise, smash, hold, recover
        let lift = 0, smashed = 0;
        if (at > 0 && at < 1) {
            if (at < 0.5) lift = smooth(at / 0.5);
            else if (at < 0.62) { const u = (at - 0.5) / 0.12; lift = 1 - u * u; smashed = u * u; }
            else { smashed = 1 - smooth((at - 0.75) / 0.25); }
        }
        legL.position.y = 0.42 + Math.max(0, s) * 0.12 * m; legL.rotation.x = s * 0.4 * m;
        legR.position.y = 0.42 + Math.max(0, -s) * 0.12 * m; legR.rotation.x = -s * 0.4 * m;
        const stomp = 1 - Math.abs(s);
        torso.position.set(0, 0.75 + Math.abs(s) * 0.06 * m + 0.02 * Math.sin(t * 1.6) - smashed * 0.12, smashed * 0.15);
        torso.rotation.set(0.08 * m - lift * 0.25 + smashed * 0.35, s * 0.14 * m, s * 0.15 * m);
        squash(torso, 0.02 * Math.sin(t * 1.6) - stomp * 0.05 * m + lift * 0.08 - smashed * 0.1);
        const armUp = -lift * 2.7 - smashed * 0.9;
        armL.rotation.set(-s * 0.5 * m + armUp + (a.hooked ? Math.sin(a.t * 20) * 0.5 : 0), 0, 0.12 - lift * 0.25);
        armR.rotation.set(s * 0.5 * m + armUp - (a.hooked ? Math.sin(a.t * 20) * 0.5 : 0), 0, -0.12 + lift * 0.25);
        head.rotation.set(-lift * 0.2 + smashed * 0.25 + 0.04 * Math.sin(t * 1.6 - 0.7), 0.25 * Math.sin(t * 0.6) * (1 - m), 0);
        if (crystals) crystals.scale.setScalar(1 + 0.03 * Math.sin(t * 2.5));
    }, {height: boss ? 2.0 : 1.9, boss});
}

function wisp(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const core = part(base, 'core', geo('wisp.core', () => kit().add(ICO(0.38, 1), (x, y, z, nx, ny) => (ny > 0.3 ? P.wispCore : 0xd8ffff), {grad: 0.25, vary: 0.04}).build()), M.glow, 0, 1.15, 0);
    const flame = part(core, 'flame', geo('wisp.flame', () => {
        const k = kit();
        k.add(LATHE([[0, -0.42], [0.36, -0.28], [0.48, 0.0], [0.42, 0.25], [0.22, 0.6], [0, 1.0]], 8), P.wispDeep, {p: [0, 0, -0.05], r: [-0.35, 0, 0], grad: -0.4, vary: 0.08});
        for (const sx of [1, -1]) k.add(LATHE([[0, 0], [0.14, 0.1], [0.08, 0.35], [0, 0.55]], 5), P.wisp, {p: [sx * 0.32, 0.1, -0.15], r: [-0.5, 0, -sx * 0.6], grad: 0});
        return k.build();
    }), M.glow);
    const face = part(core, 'face', geo('wisp.face', () => {
        const k = kit();
        for (const sx of [1, -1]) k.add(SPH(0.075, 6, 4), 0x183a58, {p: [sx * 0.13, 0.04, 0.34], s: [0.8, 1.3, 0.5], grad: 0, vary: 0});
        k.add(SPH(0.05, 6, 4), 0x183a58, {p: [0, -0.12, 0.36], s: [1, 0.8, 0.4], grad: 0, vary: 0});
        return k.build();
    }), M.toon);
    const sparks = part(base, 'sparks', geo('wisp.sparks', () => {
        const k = kit();
        for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; k.add(OCT(0.08), P.wisp, {p: [Math.sin(a) * 0.7, (i - 1) * 0.15, Math.cos(a) * 0.7], s: [1, 1.6, 1], grad: 0}); }
        return k.build();
    }), M.glow, 0, 1.15, 0);
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, d = a.dying;
        const st = strike(a.attack, 0.4, 0.55);
        const f = Math.sin(t * 13) * 0.08 + Math.sin(t * 21) * 0.05;
        core.position.set(0.05 * Math.sin(t * 1.3), 1.15 + 0.14 * Math.sin(t * 2.4) - d * 0.6, Math.max(0, st) * 0.6 - Math.max(0, -st) * 0.15);
        core.rotation.set(0.25 * m + st * 0.2, 0, 0.08 * Math.sin(t * 1.7));
        const pulse = 1 + Math.max(0, -st) * 0.25 + 0.04 * Math.sin(t * 5);
        core.scale.setScalar(pulse * (1 - smooth(d)));
        flame.rotation.set(-0.35 * m - Math.max(0, st) * 0.5, 0, 0.1 * Math.sin(t * 3.3));
        flame.scale.set(1 - f * 0.5, 1 + f + 0.2 * m, 1);
        sparks.position.y = core.position.y;
        sparks.rotation.set(0.3 * Math.sin(t), t * 2.2, 0);
        sparks.scale.setScalar((1 + Math.max(0, -st) * 0.4) * (1 - smooth(d)));
    }, {height: 2.2, flyer: true});
}

const RIGS = {
    slime: k => slime(k), beetle: k => beetle(k, false), boar: k => boar(k, false), bat: k => bat(k),
    shroom: k => shroom(k, false), imp: k => imp(k), crab: k => crab(k, false), golem: k => golem(k, false), wisp: k => wisp(k),
    crabking: k => crab(k, true), mothermold: k => shroom(k, true), dunebeetle: k => beetle(k, true),
    emberboar: k => boar(k, true), frostgolem: k => golem(k, true),
};
/** Every rig kind createRig knows. */
export const RIG_KINDS = Object.keys(RIGS);

/**
 * A monster or boss rig for instancing. Built at footprint radius 1 facing +Z; scale the
 * instance by the engine radius times `scale`. `pose(anim)` sets the nodes and refreshes
 * every `parts[i].matrix` (root-relative, same as `node.matrixWorld` while root has no
 * parent). Geometry and materials are shared between rigs of a kind.
 * @param {string} kind monster or boss id
 * @returns {{kind, root: THREE.Object3D, parts: {node, geometry, material, matrix}[], pose(anim), scale: number, height: number, flyer: boolean, boss: boolean}}
 */
export function createRig(kind) {
    return (RIGS[kind] || RIGS.slime)(kind);
}


// ---------- gear (held by Maw, shown in icons, thrown as shots)

function gearGeo(id) {
    return geo('gear.' + id, () => {
        const k = kit();
        switch (id) {
            case 'hook': { // rusty hook, shank along +Y, eye at the top, point curling to +Z
                k.add(TOR(0.07, 0.028, 4, 8), P.iron, {p: [0, 0.42, 0], r: [0, PI / 2, 0], grad: 0});
                stick(k, [0, 0.36, 0], [0, 0.02, 0], 0.045, 0.05, P.rust, 6);
                k.add(TOR(0.15, 0.05, 5, 9, PI * 1.05), P.rust, {p: [0, 0.02, 0.15], r: [0, -PI / 2, PI], grad: 0.1});
                spikeAt(k, [0, 0.05, 0.3], [0, 1, 0.15], 0.06, 0.2, P.steel, 4);
                k.add(TET(0.06), P.steel, {p: [0, 0.12, 0.23], r: [0.6, 0, 0.3]});
                for (let i = 0; i < 4; i++) k.add(ICO(0.025, 0), P.rustDark, {p: [0.03 * (i % 2 ? 1 : -1), 0.3 - i * 0.08, 0.035], grad: 0});
                break;
            }
            case 'chain':
                k.add(TOR(0.07, 0.022, 4, 7), P.iron, {s: [1, 1.5, 1], grad: 0.1});
                break;
            case 'cleaver': // grip at origin, blade along +Z, edge down
                stick(k, [0, 0, -0.1], [0, 0, 0.2], 0.04, 0.04, P.wood, 5);
                k.add(BOX(0.06, 0.32, 0.46), P.iron, {p: [0, -0.04, 0.42], grad: 0.15});
                k.add(BOX(0.065, 0.06, 0.46), P.steel, {p: [0, -0.2, 0.42], grad: 0});
                k.add(CYL(0.04, 0.04, 0.07, 6), 0x3a3a44, {p: [0, 0.05, 0.56], r: [0, 0, PI / 2], grad: 0});
                k.add(ICO(0.035, 0), P.rust, {p: [0.03, 0.02, 0.32], grad: 0});
                k.add(ICO(0.03, 0), P.rust, {p: [-0.03, -0.08, 0.5], grad: 0});
                break;
            case 'boomerang': { // flat in XZ, spins about Y
                const pts = [[-0.5, -0.12], [-0.38, -0.2], [0, 0.18], [0.38, -0.2], [0.5, -0.12], [0.06, 0.38], [-0.06, 0.38]];
                k.add(EXT(pts, 0.07), P.bone, {r: [PI / 2, 0, 0], grad: 0, vary: 0.08});
                for (const sx of [1, -1]) k.add(ICO(0.08, 0), P.bone, {p: [sx * 0.46, 0, 0.16], s: [1, 0.6, 1]});
                k.add(BOX(0.16, 0.09, 0.08), P.leather, {p: [0, 0, 0.27], grad: 0});
                break;
            }
            case 'spit': // acid gourd
                k.add(SPH(0.22, 8, 6), P.acid, {p: [0, 0.18, 0], s: [1, 0.95, 1], grad: 0.3});
                k.add(SPH(0.13, 7, 5), P.acid, {p: [0, 0.42, 0], grad: 0.2});
                k.add(CYL(0.06, 0.07, 0.1, 6), P.wood, {p: [0, 0.57, 0]});
                k.add(TOR(0.22, 0.025, 3, 10), P.leather, {p: [0, 0.2, 0], r: [PI / 2, 0, 0], grad: 0});
                k.add(SPH(0.06, 5, 3), 0xeaff9a, {p: [0.1, 0.28, 0.14], grad: 0});
                break;
            case 'slam': // champion belt buckle
                k.add(BOX(0.42, 0.3, 0.07), P.gold, {grad: 0.2});
                k.add(BOX(0.3, 0.18, 0.08), P.goldDark, {grad: 0});
                k.add(OCT(0.08), P.ruby, {p: [0, 0, 0.05], s: [1, 1, 0.5], grad: 0});
                for (const sx of [1, -1]) k.add(BOX(0.22, 0.12, 0.05), P.leather, {p: [sx * 0.3, 0, -0.01], grad: 0});
                break;
            case 'thorns':
                k.add(TOR(0.2, 0.045, 4, 10), 0x4f7a2a, {r: [PI / 2, 0, 0], grad: 0});
                for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; spikeAt(k, [Math.sin(a) * 0.22, 0, Math.cos(a) * 0.22], [Math.sin(a), 0.3, Math.cos(a)], 0.045, 0.16, 0xd8c070, 4); }
                break;
            case 'stink': // knotted sack
                k.add(SPH(0.24, 7, 5), 0x9a8a4a, {p: [0, 0.2, 0], s: [1, 0.9, 1], jit: 0.06, grad: 0.3});
                k.add(CONE(0.1, 0.16, 5), 0x9a8a4a, {p: [0, 0.48, 0], r: [PI, 0, 0]});
                k.add(TOR(0.06, 0.02, 3, 6), P.leather, {p: [0, 0.4, 0], r: [PI / 2, 0, 0]});
                k.add(BOX(0.1, 0.1, 0.02), 0x6a7a2a, {p: [0.08, 0.2, 0.22], r: [0, 0, 0.4], grad: 0});
                break;
            case 'thorn': // a single orbiting thorn
                k.add(CONE(0.1, 0.42, 5), 0xd8c070, {r: [PI / 2, 0, 0], p: [0, 0, 0.1], grad: 0.3});
                k.add(ICO(0.1, 0), 0x4f7a2a, {p: [0, 0, -0.12]});
                break;
            default:
                k.add(ICO(0.2, 0), P.gold);
        }
        return k.build();
    });
}

// ---------- Maw

const HR = 0.88, MY = 0.62, HZ = -0.62; // body radius, mouth line, jaw hinge (body space)
const DX = 1.08, DY = 0.8, BX = 1.12, BY = 0.9, BZ = 1.08; // dome and bowl stretch: a wide toad head
// A point on the upper dome along dir.
function onDome(dir, r = HR) { _a.set(dir[0], dir[1], dir[2]).normalize(); return [_a.x * r * DX, MY + _a.y * r * DY, _a.z * r]; }
const MUT_PARTS = ['horns', 'shell', 'wings', 'belly', 'spikes', 'tusks', 'glow', 'tail'];

function heroGeos() {
    return {
        jawUp: geo('hero.jawUp', () => {
            const k = kit();
            k.add(SPH(HR, 16, 7, 0, TAU, 0, PI / 2), (x, y, z, nx, ny, nz) => (nz < -0.1 && Math.sin(x * 7.5) * Math.sin(y * 9 + z * 4) > 0.35 ? P.mawSpot : ny > 0.8 ? 0x62b47e : P.maw), {p: [0, MY, 0], s: [DX, DY, 1], grad: 0.18});
            k.add(DISC(HR * 0.97, 16), P.roof, {p: [0, MY - 0.004, 0], s: [DX, 1, 1], r: [PI / 2, 0, 0], grad: 0});
            for (let i = -3; i <= 3; i++) {
                const a = i * 0.27;
                spikeAt(k, [Math.sin(a) * HR * 0.86 * DX, MY, Math.cos(a) * HR * 0.86], [0, -1, 0], 0.07, 0.15, P.tooth, 4);
            }
            for (const sx of [1, -1]) {
                k.add(SPH(0.24, 8, 5), P.maw, {p: [sx * 0.42, MY + 0.5, 0.26], grad: 0.25});
                k.add(SPH(0.04, 4, 3), P.mawDark, {p: onDome([sx * 0.12, 0.35, 0.93]), s: [1, 0.6, 1], grad: 0});
            }
            for (const [x, y, z, r] of [[0.5, 0.6, -0.5, 0.07], [-0.35, 0.7, -0.55, 0.06], [0.05, 0.9, -0.35, 0.05], [-0.7, 0.4, -0.35, 0.06], [0.75, 0.3, 0.1, 0.05], [-0.15, 0.5, -0.85, 0.06], [0.3, 0.3, -0.9, 0.05]]) {
                k.add(ICO(r, 0), P.mawSpot, {p: onDome([x, y, z], HR * 0.98), s: [1, 0.7, 1], grad: 0});
            }
            return k.build(0, -MY, -HZ);
        }),
        jawLow: geo('hero.jawLow', () => {
            const k = kit();
            k.add(SPH(HR, 16, 6, 0, TAU, PI / 2, PI / 2), (x, y, z, nx, ny, nz) => (nz > 0.2 && y < MY - 0.12 ? P.belly : P.maw), {p: [0, MY, 0], s: [BX, BY, BZ], grad: 0.25});
            k.add(TOR(HR, 0.06, 4, 24), P.maw, {p: [0, MY - 0.03, 0], s: [BX * 0.99, BZ * 0.99, 1], r: [PI / 2, 0, 0], grad: 0});
            k.add(DISC(HR * 1.02, 16), P.mouth, {p: [0, MY + 0.004, 0], s: [BX, BZ, 1], r: [-PI / 2, 0, 0], grad: 0});
            k.add(SPH(0.34, 8, 4), P.tongue, {p: [0, MY + 0.01, 0.22], s: [1, 0.32, 1.25], grad: 0});
            k.add(BOX(0.03, 0.03, 0.4), 0xd8506a, {p: [0, MY + 0.11, 0.22], grad: 0});
            for (let i = -2; i <= 2; i++) {
                const a = i * 0.3;
                spikeAt(k, [Math.sin(a) * HR * 0.88 * BX, MY, Math.cos(a) * HR * 0.88 * BZ], [0, 1, 0], 0.06, 0.12, P.tooth, 4);
            }
            for (const sx of [1, -1]) spikeAt(k, [sx * Math.sin(0.55) * HR * 1.08, MY - 0.06, Math.cos(0.55) * HR * 1.05], [sx * 0.15, 1, 0.15], 0.08, 0.27, P.tooth, 5);
            return k.build();
        }),
        eye: geo('hero.eye', () => {
            const k = kit();
            k.add(SPH(0.23, 9, 7), P.eye, {grad: 0.1, vary: 0});
            _a.set(0, 0.4, 0.92).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), _a);
            k.add(SPH(0.15, 8, 5), P.pupil, {q, s: [1, 1, 0.5], p: [_a.x * 0.165, _a.y * 0.165, _a.z * 0.165], grad: 0, vary: 0});
            k.add(OCT(0.045), 0xffffff, {p: [_a.x * 0.24 + 0.05, _a.y * 0.24 + 0.06, _a.z * 0.24], grad: 0, vary: 0});
            k.add(SPH(0.26, 9, 3, 0, TAU, 0, 0.75), P.maw, {r: [-1.25, 0, 0], grad: 0});
            return k.build();
        }),
        leg: geo('hero.leg', () => {
            const k = kit();
            k.add(CYL(0.16, 0.13, 0.34, 7), P.maw, {p: [0, -0.18, 0], grad: 0.2});
            k.add(SPH(0.24, 8, 4), P.mawDark, {p: [0, -0.38, 0.1], s: [1.1, 0.45, 1.4], grad: 0.1});
            for (const dx of [-0.15, 0, 0.15]) k.add(SPH(0.085, 5, 4), P.mawDark, {p: [dx * 1.2, -0.4, 0.4 - Math.abs(dx) * 0.5], s: [1, 0.7, 1.2], grad: 0});
            return k.build();
        }),
        arm: geo('hero.arm', () => {
            const k = kit();
            stick(k, [0, 0.02, 0], [0, -0.24, 0.02], 0.11, 0.09, P.maw, 6);
            k.add(SPH(0.13, 7, 5), P.maw, {p: [0, -0.3, 0.03], grad: 0.15});
            return k.build();
        }),
    };
}

// Mutation pieces. Built in body space; `head` pieces ride the upper jaw.
function mutationGeo(part, tier) {
    return geo('mut.' + part + tier, () => {
        const k = kit();
        switch (part) {
            case 'horns': {
                for (const sx of [1, -1]) {
                    const p = onDome([sx * 0.55, 0.8, -0.3], HR * 0.95);
                    if (tier === 1) spikeAt(k, p, [sx * 0.45, 1, -0.25], 0.13, 0.36, P.bone, 6);
                    else if (tier === 2) horn(k, p, [sx * 0.55, 1, -0.15], 0.8, 0.14, 0.42, [0, 0, -sx], P.bone, P.boneDark, 3);
                    else horn(k, p, [sx * 1, 0.75, -0.2], 1.3, 0.18, 0.62, [0.25 * sx, 0.3, -sx], P.bone, P.boneDark, 4);
                }
                if (tier === 3) spikeAt(k, onDome([0, 1, 0.05], HR * 0.95), [0, 1, 0.4], 0.13, 0.55, P.boneDark, 6);
                return k.build(0, -MY, -HZ);
            }
            case 'spikes': {
                const n = [0, 3, 5, 7][tier], size = [0, 0.32, 0.44, 0.58][tier];
                for (let i = 0; i < n; i++) {
                    const th = 0.3 + i / Math.max(1, n - 1) * 1.2, h = size * (1 - Math.abs(i / (n - 1) - 0.35) * 0.6);
                    const dir = [0, Math.cos(th), -Math.sin(th)];
                    spikeAt(k, onDome(dir, HR * 0.96), [0, dir[1] + 0.3, dir[2] - 0.3], 0.08 + size * 0.15, h, P.spike, 4);
                    if (tier === 3 && i % 2 === 1) for (const sx of [1, -1]) spikeAt(k, onDome([sx * 0.45, dir[1], dir[2]], HR * 0.96), [sx * 0.5, dir[1], dir[2]], 0.07, h * 0.6, P.spike, 4);
                }
                return k.build(0, -MY, -HZ);
            }
            case 'shell': {
                const dirs = [[0, 0.7, -0.7], [0.55, 0.55, -0.6], [-0.55, 0.55, -0.6], [0, 0.25, -1], [0.6, 0.15, -0.75], [-0.6, 0.15, -0.75], [0.85, 0.45, -0.2], [-0.85, 0.45, -0.2], [0.3, 0.9, -0.3], [-0.3, 0.9, -0.3]];
                const n = [0, 3, 6, 10][tier];
                for (let i = 0; i < n; i++) {
                    _a.set(...dirs[i]).normalize();
                    const q = new THREE.Quaternion().setFromUnitVectors(_up, _a), r = 0.24 + tier * 0.03;
                    const p = onDome(dirs[i]); _a.set(...dirs[i]).normalize();
                    k.add(CYL(r * 0.8, r, 0.12, 6), P.shellPlate, {q, p, grad: 0});
                    k.add(CYL(r * 0.45, r * 0.6, 0.15, 6), 0xe8b468, {q, p: [p[0] + _a.x * 0.03, p[1] + _a.y * 0.03, p[2] + _a.z * 0.03], grad: 0});
                }
                return k.build(0, -MY, -HZ);
            }
            case 'glow': {
                const spots = [[0.5, 0.6, -0.5], [-0.45, 0.65, -0.5], [0.1, 0.85, -0.4], [0.75, 0.3, -0.25], [-0.75, 0.32, -0.2], [0.3, 0.45, -0.8], [-0.25, 0.3, -0.9], [0.0, 0.6, -0.75], [0.85, 0.2, 0.25], [-0.85, 0.2, 0.3]];
                const n = [0, 4, 7, 10][tier];
                for (let i = 0; i < n; i++) {
                    _a.set(...spots[i]).normalize();
                    k.add(ICO(0.07 + tier * 0.012, 0), P.glow, {p: onDome(spots[i]), grad: 0});
                }
                return k.build(0, -MY, -HZ);
            }
            case 'tusks': {
                const len = [0, 0.4, 0.62, 0.85][tier], r = [0, 0.08, 0.1, 0.12][tier];
                for (const sx of [1, -1]) {
                    horn(k, [sx * 0.42, MY - 0.1, 0.86], [sx * 0.45, 1, 0.55], len, r, 0.45, [0, 0, sx], P.bone, P.tooth, 2);
                    if (tier === 3) horn(k, [sx * 0.88, MY - 0.2, 0.36], [sx * 0.8, 0.8, 0.2], 0.35, 0.06, 0.4, [0, 0, sx], P.bone, P.tooth, 2);
                }
                return k.build();
            }
            case 'belly': {
                const r = [0, 0.6, 0.7, 0.8][tier], cz = 0.32 + tier * 0.06, cy = MY - 0.36 - tier * 0.03;
                k.add(SPH(r, 12, 8), P.belly, {p: [0, cy, cz], s: [1.1, 0.82, 0.8], grad: 0.25});
                k.add(SPH(0.05 + tier * 0.01, 5, 4), 0xc8a060, {p: [0, cy - 0.06, cz + r * 0.78], s: [1, 1, 0.5], grad: 0});
                if (tier >= 2) for (let i = 0; i < tier; i++) k.add(BOX(0.22 - i * 0.03, 0.025, 0.03), 0xe6cc90, {p: [0, cy + 0.1 + i * 0.12, cz + r * 0.74 - i * 0.06], r: [-0.35 - i * 0.25, 0, 0], grad: 0});
                return k.build();
            }
            case 'tail': { // pivot space: base at origin, extending -Z
                const segs = [0, 1, 4, 6][tier];
                if (tier === 1) k.add(new THREE.ConeGeometry(0.2, 0.55, 7), P.maw, {r: [-PI / 2 - 0.35, 0, 0], p: [0, 0.08, -0.22]});
                else {
                    let p = [0, 0, 0], r = 0.16;
                    for (let i = 0; i < segs; i++) {
                        const a = -0.5 + i * 0.28;
                        const n = [0, p[1] + Math.sin(a) * 0.18 + 0.01, p[2] - Math.cos(a) * 0.18];
                        stick(k, p, n, r, r * 0.85, P.maw, 6);
                        k.add(SPH(r * 0.85, 6, 4), P.maw, {p: n, grad: 0});
                        p = n; r *= 0.85;
                    }
                    if (tier === 3) {
                        k.add(ICO(0.18, 0), P.mawDark, {p, grad: 0.2});
                        for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, -1], [0, -0.6, -0.6]]) spikeAt(k, [p[0] + d[0] * 0.14, p[1] + d[1] * 0.14, p[2] + d[2] * 0.14], d, 0.06, 0.18, P.spike, 4);
                    } else spikeAt(k, p, [0, 0.4, -1], r, 0.2, P.mawDark, 5);
                }
                return k.build();
            }
            case 'wings': { // left wing in pivot space, membrane in XY, extending +X
                const s = [0, 0.6, 0.9, 1.3][tier];
                const pts = [[0, 0.12], [0.4, 0.3], [0.85, 0.32], [1.15, 0.12], [0.98, -0.2], [0.8, -0.04], [0.62, -0.38], [0.44, -0.12], [0.24, -0.3], [0, -0.14]];
                k.add(EXT(pts.map(([x, y]) => [x * s, y * s]), 0.04), (x, y, z, nx, ny) => (ny < 0 ? 0x4e3270 : P.wing), {r: [-PI / 2, 0, 0], grad: 0});
                for (const [x, y] of [[1.15, 0.12], [0.98, -0.2], [0.62, -0.38], [0.24, -0.3]]) stick(k, [0, 0.03, 0], [x * s, 0.03, -y * s], 0.045, 0.025, P.wingBone, 4);
                spikeAt(k, [1.15 * s, 0.03, -0.12 * s], [1, 0.3, -0.4], 0.04, 0.14 * s + 0.04, P.bone, 3);
                return k.build();
            }
        }
        return k.build();
    });
}

const WEAPONS = ['cleaver', 'boomerang', 'spit', 'slam', 'thorns', 'stink'];
const fumesGeo = () => geo('hero.fumes', () => {
    const k = kit();
    for (const [x, y, z, r] of [[0, 0.7, 0, 0.09], [0.1, 0.9, 0.05, 0.07], [-0.05, 1.08, 0, 0.055]]) k.add(ICO(r, 0), 0xb6d24a, {p: [x, y, z], grad: 0});
    return k.build();
});

/**
 * Maw, the hero (not instanced). Built for size 1 (footprint radius about 0.9), faces +Z.
 * update(anim) poses it: anim.walk is how much it walks (0..1), anim.attack a weapon swing
 * phase, anim.chomp the bite phase, anim.hookOut hides the hook on its shoulder.
 * @returns {{root: THREE.Object3D, update(anim), setMutations(tiers: Object<string, number>), setWeapons(ids: string[])}}
 */
export function createHero() {
    const G = heroGeos();
    const root = new THREE.Group();
    root.name = 'maw';
    const mesh = (parent, g, x = 0, y = 0, z = 0, mat = M.toon) => {
        const m = new THREE.Mesh(g, mat);
        m.position.set(x, y, z);
        parent.add(m);
        return m;
    };
    const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

    const hip = grp(root);
    const legL = mesh(hip, G.leg, 0.4, 0.44, 0.02);
    const legR = mesh(hip, G.leg, -0.4, 0.44, 0.02);
    const body = grp(hip, 0, 0.36, 0);
    const low = mesh(body, G.jawLow);
    const head = grp(body, 0, MY, HZ);
    const up = mesh(head, G.jawUp);
    const eyeL = mesh(head, G.eye, 0.42, 0.64, 0.26 - HZ);
    const eyeR = mesh(head, G.eye, -0.42, 0.64, 0.26 - HZ);
    eyeL.rotation.set(0, 0.12, -0.15); eyeR.rotation.set(0, -0.12, 0.15);
    const armL = mesh(body, G.arm, 0.94, MY - 0.14, 0.1);
    const armR = mesh(body, G.arm, -0.94, MY - 0.14, 0.1);

    // The chain is slung from the right shoulder across the back; the hook hangs at the left hip.
    mesh(body, geo('hero.chain', () => {
        const k = kit(), n = 13;
        let prev = null;
        for (let i = 0; i <= n; i++) {
            const u = i / n, phi = -PI / 2 - u * PI * 0.95, y = MY - 0.08 - u * 0.5;
            const f = Math.sqrt(Math.max(0, 1 - ((MY - y) / (HR * BY)) ** 2)) * HR * 1.03;
            const p = [Math.sin(phi) * f * BX, y, Math.cos(phi) * f * BZ];
            if (prev) {
                _a.set(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]).normalize();
                const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), _a);
                if (i % 2) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PI / 2));
                k.add(TOR(0.075, 0.026, 4, 7), i % 2 ? P.rust : 0x9a5a34, {q, s: [1.35, 1, 1], p: [(p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2, (p[2] + prev[2]) / 2], grad: 0});
            }
            prev = p;
        }
        return k.build();
    }));
    const hookGrp = grp(body, 0.8, MY - 0.4, -0.48);
    const hookHead = mesh(hookGrp, gearGeo('hook'), 0, -0.42, 0);
    hookHead.rotation.set(0, PI * 0.8, 0);
    hookHead.scale.setScalar(1.3);

    // Carried weapons.
    const wpn = {};
    const cleaver = mesh(armR, gearGeo('cleaver'), 0, -0.32, 0.06);
    cleaver.rotation.set(0.35, 0, 0); cleaver.scale.setScalar(1.3);
    wpn.cleaver = [cleaver];
    const boom = mesh(body, gearGeo('boomerang'), -0.05, MY - 0.12, -0.98);
    boom.rotation.set(-PI / 2 + 0.3, 0, 0.5); boom.scale.setScalar(1.05);
    wpn.boomerang = [boom];
    const gourd = mesh(body, gearGeo('spit'), 0.95, MY - 0.62, -0.2);
    gourd.rotation.set(0, 0, 0.25); gourd.scale.setScalar(0.9);
    wpn.spit = [gourd];
    const belt = mesh(body, geo('hero.belt', () => kit().add(TOR(0.87, 0.065, 4, 20), P.leather, {p: [0, MY - 0.36, 0], s: [1, 0.97, 1], r: [PI / 2, 0, 0], grad: 0}).build()));
    const buckle = mesh(body, gearGeo('slam'), 0, MY - 0.36, 0.87);
    buckle.rotation.x = -0.25; buckle.scale.setScalar(0.85);
    wpn.slam = [belt, buckle];
    const cuffL = mesh(armL, gearGeo('thorns'), 0, -0.2, 0.02);
    const cuffR = mesh(legR, gearGeo('thorns'), 0, -0.2, 0);
    cuffL.scale.setScalar(0.75); cuffR.scale.setScalar(0.9);
    wpn.thorns = [cuffL, cuffR];
    const sack = mesh(body, gearGeo('stink'), -0.6, MY - 0.78, -0.62);
    sack.rotation.set(-0.2, 0.5, 0.2);
    const fumes = mesh(sack, fumesGeo(), 0, 0, 0, M.glow);
    wpn.stink = [sack];

    // Mutations: a holder per part, one mesh per tier, built on first use.
    const wingL = grp(body, 0.62, MY - 0.06, -0.55), wingR = grp(body, -0.62, MY - 0.06, -0.55);
    const tail = grp(body, 0, MY - 0.5, HZ - 0.12);
    const lure = grp(head, 0, 0.68, 0.1 - HZ);
    const lureMesh = [];
    const holders = {
        horns: head, spikes: head, shell: head, glow: head, tusks: low, belly: body, tail, wings: wingL,
    };
    const shown = {};
    const tiers = {};
    function show(part, tier) {
        if (tiers[part] === tier) return;
        tiers[part] = tier;
        if (shown[part]) for (const m of shown[part]) m.visible = false;
        if (!tier) { shown[part] = null; return; }
        const key = part + tier;
        let list = cache[key];
        if (!list) {
            list = [];
            const g = mutationGeo(part, tier);
            if (part === 'wings') {
                const l = mesh(wingL, g), r = mesh(wingR, geo('mut.wingsR' + tier, () => mirrorGeo(g)));
                list.push(l, r);
            } else list.push(mesh(holders[part], g, 0, 0, 0, part === 'glow' ? M.glow : M.toon));
            if (part === 'glow' && tier === 3) {
                list.push(mesh(lure, geo('mut.lure', () => {
                    const k = kit();
                    const pts = [[0, 0, 0], [0, 0.22, 0.04], [0, 0.38, 0.16], [0, 0.42, 0.34]];
                    for (let i = 0; i < 3; i++) stick(k, pts[i], pts[i + 1], 0.035, 0.03, P.mawDark, 4);
                    return k.build();
                })));
                const bulb = mesh(lure, geo('mut.bulb', () => kit().add(ICO(0.1, 1), P.glow, {grad: 0}).build()), 0, 0.36, 0.42, M.glow);
                list.push(bulb);
                lureMesh.push(bulb);
            }
            cache[key] = list;
        }
        for (const m of list) m.visible = true;
        shown[part] = list;
    }
    const cache = {};
    let bellyTier = 0, wingTier = 0, tailTier = 0;

    function setMutations(map) {
        map = map || {};
        for (const part of MUT_PARTS) show(part, Math.max(0, Math.min(3, map[part] | 0)));
        bellyTier = tiers.belly || 0; wingTier = tiers.wings || 0; tailTier = tiers.tail || 0;
    }
    function setWeapons(ids) {
        const on = new Set(ids || []);
        for (const id of WEAPONS) for (const m of wpn[id]) m.visible = on.has(id);
    }
    setMutations({});
    setWeapons([]);

    function update(anim) {
        const a = norm(anim);
        const t = a.t, m = a.move, w = t * TAU * 2.1, s = Math.sin(w), c = Math.cos(w);
        const idle = 1 - m;
        const breathe = Math.sin(t * 2.3);
        let open = 0.05 + 0.04 * (breathe * 0.5 + 0.5) * idle, lean = 0.12 * m, sq = 0.035 * breathe * idle, yaw = 0, rise = 0;

        const ch = a.chomp;
        if (ch > 0 && ch < 1) {
            if (ch < 0.35) { const u = easeOut(ch / 0.35); open = Math.max(open, 1.05 * u); lean -= 0.28 * u; sq += 0.14 * u; }
            else if (ch < 0.48) { const u = (ch - 0.35) / 0.13, u2 = u * u; open = 1.05 * (1 - u2); lean += -0.28 + 0.62 * u2; sq += 0.14 - 0.44 * u2; }
            else { const u = (ch - 0.48) / 0.52, d = 1 - u; open = Math.max(0.02, 0.12 * Math.max(0, Math.sin(u * TAU)) * d); lean += 0.34 * d * d * Math.cos(u * 7); sq += -0.3 * d * Math.cos(u * 9); }
        }
        const sw = strike(a.attack, 0.3, 0.5);
        const bob = (1 - Math.cos(2 * w)) / 2;
        sq += -(1 - bob) * 0.07 * m + bob * 0.04 * m;
        if (a.hit > 0) { lean -= 0.35 * a.hit; sq -= 0.25 * a.hit * Math.cos((1 - a.hit) * 12); }
        let fall = 0;
        if (a.dying > 0) {
            const d = a.dying;
            fall = easeOut(d / 0.5);
            rise = Math.sin(Math.min(1, d / 0.3) * PI) * 0.45;
            open = 0.55 + 0.1 * Math.sin(d * 9) * (1 - d);
            sq -= 0.15 * smooth(d);
        }

        hip.position.set(0, bob * 0.16 * m + rise, 0);
        hip.rotation.set(lean - fall * 1.45, sw * 0.4 * (1 - fall), s * 0.11 * m + Math.sin(t * 1.1) * 0.03 * idle);
        legL.rotation.set(s * 0.8 * m + fall * 0.8, 0, 0);
        legR.rotation.set(-s * 0.8 * m + fall * 0.8, 0, 0);
        legL.position.y = 0.44 + Math.max(0, -c) * 0.08 * m;
        legR.position.y = 0.44 + Math.max(0, c) * 0.08 * m;
        squash(body, sq);
        body.scale.x *= 1 + bellyTier * 0.07; body.scale.z *= 1 + bellyTier * 0.06;
        body.rotation.y = yaw;
        head.rotation.set(-open * 1.1, 0.1 * Math.sin(t * 0.7) * idle, 0);

        const blink = (t % 3.7) < 0.12 || a.hit > 0.6 || a.dying > 0.4 ? 0.12 : 1;
        const pop = 1 + 0.25 * Math.max(0, Math.min(1, open - 0.3)) + a.hit * 0.2;
        eyeL.scale.set(pop, blink * pop, pop); eyeR.scale.set(pop, blink * pop, pop);

        armL.rotation.set(-s * 0.6 * m - open * 0.6, 0, 0.42 + 0.06 * breathe + open * 0.5);
        const raise = sw < 0 ? -sw : 0, cut = sw > 0 ? sw : 0;
        armR.rotation.set(s * 0.6 * m - open * 0.6 - raise * 1.3 - cut * 1.1, -raise * 0.9 + cut * 1.5, -0.42 - 0.06 * breathe - open * 0.5 - raise * 0.3);

        hookHead.visible = !a.hookOut;
        hookGrp.rotation.set(-0.25 * m + Math.sin(w - 1.2) * 0.3 * m + Math.sin(t * 1.9) * 0.08, 0, 0.15 + Math.sin(w - 0.9) * 0.15 * m);
        fumes.position.y = ((t * 0.5) % 1) * 0.3;
        fumes.scale.setScalar(1 + ((t * 0.5) % 1) * 0.5);

        const flap = wingTier ? (0.35 + m * 0.35) * Math.sin(t * (4 + 8 * m)) : 0;
        wingL.rotation.set(0, 0.35, 0.5 + flap);
        wingR.rotation.set(0, -0.35, -0.5 - flap);
        tail.rotation.set(0.1 * Math.sin(t * 2), Math.sin(t * 3 + 0.5) * 0.25 * idle + Math.sin(w - 1.5) * 0.45 * m, 0);
        lure.rotation.set(Math.sin(t * 2.6 - 0.6) * 0.2 - lean * 0.6 + open * 0.4, 0, Math.sin(t * 1.7) * 0.15);
        for (const b of lureMesh) b.scale.setScalar(1 + 0.12 * Math.sin(t * 5));
    }
    update(null);
    return {root, update, setMutations, setWeapons};
}

// ---------- scenery (world metres)

function seeded(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// Each builder fills a toon kit and optionally a glow kit; r is a seeded random.
const PROPS = {
    rock(k, g, r, tint = 0x9a948a) {
        const n = 1 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
            const s = (i ? 0.35 : 0.6) + r() * 0.3;
            k.add(DOD(s), tint, {p: [i ? (r() - 0.5) * 1.2 : 0, s * 0.45, i ? (r() - 0.5) * 1.2 : 0], s: [1.1, 0.75, 1], r: [r(), r() * 3, r()], jit: 0.12, seed: i + n * 3, grad: 0.35});
        }
    },
    reeds(k, g, r) {
        const n = 6 + Math.floor(r() * 5);
        for (let i = 0; i < n; i++) {
            const a = r() * TAU, d = r() * 0.4, h = 0.9 + r() * 0.8, x = Math.sin(a) * d, z = Math.cos(a) * d;
            const lean = [(r() - 0.5) * 0.3, h, (r() - 0.5) * 0.3];
            stick(k, [x, 0, z], [x + lean[0], h, z + lean[2]], 0.035, 0.015, i % 3 ? 0x7fa84a : 0x9ab85a, 4);
            if (r() < 0.5) {
                k.add(CYL(0.06, 0.06, 0.28, 5), 0x7a4a2a, {p: [x + lean[0] * 0.85, h * 0.85, z + lean[2] * 0.85], grad: 0.2});
            }
        }
        for (let i = 0; i < 4; i++) {
            const a = r() * TAU;
            k.add(CONE(0.07, 0.6, 3), 0x6f9a3e, {p: [Math.sin(a) * 0.35, 0.25, Math.cos(a) * 0.35], r: [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5], s: [1, 1, 0.3]});
        }
    },
    driftwood(k, g, r) {
        const L = 1.6 + r() * 0.8;
        k.add(CYL(0.2, 0.26, L, 7), 0xb89a78, {r: [0, r() * 0.4, PI / 2], p: [0, 0.2, 0], jit: 0.08, grad: 0.3});
        stick(k, [L * 0.25, 0.25, 0], [L * 0.45, 0.7, 0.35], 0.09, 0.05, 0xa88a68, 5);
        stick(k, [-L * 0.3, 0.2, 0], [-L * 0.55, 0.45, -0.4], 0.08, 0.04, 0xa88a68, 5);
        k.add(DISC(0.24, 7), 0xd8c4a0, {p: [L / 2 + 0.01, 0.2, 0], r: [0, PI / 2, 0], grad: 0});
        if (r() < 0.7) k.add(SPH(0.14, 6, 4), 0xf3e6c6, {p: [0, 0.42, 0.1], s: [1, 0.5, 0.8], r: [0, 0, 0.3]}); // a shell
    },
    puddle(k, g, r) {
        const n = 7, pts = [];
        for (let i = 0; i < n; i++) { const a = i / n * TAU, d = 0.8 + r() * 0.5; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
        k.add(EXT(pts, 0.03), 0x5a8a8a, {r: [PI / 2, 0, 0], p: [0, 0.02, 0], grad: 0, vary: 0.02});
        k.add(EXT(pts.map(([x, y]) => [x * 0.7, y * 0.7]), 0.03), 0x86c2c8, {r: [PI / 2, 0, 0], p: [0, 0.035, 0], grad: 0, vary: 0.02});
        k.add(SPH(0.12, 5, 3), 0xd8eef0, {p: [0.25, 0.05, -0.2], s: [1.6, 0.2, 0.5], grad: 0});
        for (let i = 0; i < 3; i++) { const a = r() * TAU; stick(k, [Math.cos(a) * 1.1, 0, Math.sin(a) * 1.1], [Math.cos(a) * 1.2, 0.5 + r() * 0.3, Math.sin(a) * 1.2], 0.03, 0.01, 0x7fa84a, 3); }
    },
    glowcap(k, g, r) {
        const n = 2 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
            const a = r() * TAU, d = i ? 0.3 + r() * 0.3 : 0, h = (i ? 0.35 : 0.7) + r() * 0.4, x = Math.sin(a) * d, z = Math.cos(a) * d;
            k.add(CYL(0.05 + h * 0.04, 0.08 + h * 0.05, h, 6), 0xd8e8d0, {p: [x, h / 2, z], r: [(r() - 0.5) * 0.3, 0, (r() - 0.5) * 0.3]});
            const cr = 0.18 + h * 0.25;
            g.add(SPH(cr, 8, 4, 0, TAU, 0, PI / 2), i % 2 ? 0x7fe3c4 : 0x9dff9a, {p: [x, h - 0.02, z], s: [1, 0.7, 1], grad: -0.3});
            k.add(DISC(cr, 8), 0x3a6a5a, {p: [x, h - 0.025, z], r: [PI / 2, 0, 0], grad: 0});
        }
    },
    mushroom(k, g, r) { // a tree-sized toadstool
        const h = 2.2 + r() * 1.2, cr = 1.1 + r() * 0.5;
        k.add(CYL(0.28, 0.42, h, 8), 0xe8dcc8, {p: [0, h / 2, 0], jit: 0.04, grad: 0.35});
        k.add(LATHE([[0, -0.05], [cr * 0.95, -0.08], [cr, 0.1], [cr * 0.75, 0.45], [0, 0.6]], 10), (x, y) => (y < -0.02 ? 0xc8b8a0 : 0x5a4a9a), {p: [0, h, 0], grad: 0.15});
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * TAU + r(), d = cr * (0.3 + r() * 0.45);
            _a.set(Math.sin(a) * d, 0.9, Math.cos(a) * d).normalize();
            g.add(SPH(0.12 + r() * 0.08, 6, 3), 0x9dff7a, {q: new THREE.Quaternion().setFromUnitVectors(_up, _a), s: [1, 0.3, 1], p: [Math.sin(a) * d, h + 0.55 - d * 0.42, Math.cos(a) * d], grad: 0});
        }
        k.add(TOR(0.4, 0.06, 4, 10), 0xd0c4b0, {p: [0, h * 0.7, 0], r: [PI / 2, 0, 0], s: [1, 1, 1]});
    },
    mossrock(k, g, r) {
        const s = 0.6 + r() * 0.5;
        k.add(DOD(s), 0x6a6e78, {p: [0, s * 0.5, 0], s: [1.2, 0.8, 1], r: [r(), r() * 3, 0], jit: 0.1, grad: 0.35});
        k.add(DOD(s * 0.85), 0x4f8a3a, {p: [0, s * 0.85, 0], s: [1.25, 0.35, 1.05], r: [0, r() * 3, 0], jit: 0.15, grad: 0.1});
        if (r() < 0.6) g.add(ICO(0.06, 0), 0x9dff9a, {p: [s * 0.4, s * 1.0, s * 0.2], grad: 0});
    },
    stump(k, g, r) {
        const h = 0.5 + r() * 0.4;
        k.add(CYL(0.42, 0.55, h, 8), 0x6a4a32, {p: [0, h / 2, 0], jit: 0.05, grad: 0.35});
        k.add(DISC(0.42, 8), 0xc8a070, {p: [0, h + 0.002, 0], r: [-PI / 2, 0, 0], grad: 0});
        k.add(TOR(0.22, 0.02, 3, 10), 0x9a7048, {p: [0, h + 0.01, 0], r: [PI / 2, 0, 0], grad: 0});
        for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + r(); stick(k, [Math.sin(a) * 0.4, 0.15, Math.cos(a) * 0.4], [Math.sin(a) * 0.8, 0.0, Math.cos(a) * 0.8], 0.12, 0.05, 0x5e3f2a, 4); }
        g.add(SPH(0.08, 5, 3, 0, TAU, 0, PI / 2), 0x7fe3c4, {p: [0.3, h * 0.6, 0.38], grad: 0});
    },
    ribs(k, g, r) {
        const n = 3 + Math.floor(r() * 2), H = 1.8 + r() * 0.8;
        for (let i = 0; i < n; i++) {
            const z = (i - (n - 1) / 2) * 0.55, h = H * (1 - Math.abs(i - (n - 1) / 2) * 0.12);
            for (const sx of [1, -1]) horn(k, [sx * 0.95, 0, z], [sx * 0.25, 1, 0], h, 0.12, 0.38, [0, 0, sx], P.bone, P.boneDark, 3);
        }
        k.add(CYL(0.13, 0.13, n * 0.55 + 0.3, 6), P.boneDark, {r: [PI / 2, 0, 0], p: [0, 0.1, 0]});
    },
    cactus(k, g, r) {
        const h = 1.4 + r() * 1.0;
        const col = 0x5aa04a;
        k.add(CYL(0.24, 0.27, h, 7), col, {p: [0, h / 2, 0], grad: 0.3});
        k.add(SPH(0.24, 7, 4, 0, TAU, 0, PI / 2), col, {p: [0, h, 0]});
        for (const sx of [1, -1]) if (r() < 0.8) {
            const y = h * (0.35 + r() * 0.25), L = 0.35 + r() * 0.15, up = 0.4 + r() * 0.4;
            k.add(CYL(0.14, 0.14, L, 6), col, {p: [sx * (0.2 + L / 2), y, 0], r: [0, 0, PI / 2]});
            k.add(CYL(0.14, 0.14, up, 6), col, {p: [sx * (0.2 + L), y + up / 2, 0]});
            k.add(SPH(0.14, 6, 3, 0, TAU, 0, PI / 2), col, {p: [sx * (0.2 + L), y + up, 0]});
        }
        if (r() < 0.6) k.add(OCT(0.12), 0xff7ab0, {p: [0, h + 0.24, 0], s: [1, 0.6, 1], grad: 0});
        for (let i = 0; i < 10; i++) { const a = r() * TAU, y = r() * h; spikeAt(k, [Math.sin(a) * 0.25, y, Math.cos(a) * 0.25], [Math.sin(a), 0.2, Math.cos(a)], 0.015, 0.1, 0xf3e6c6, 3); }
    },
    skull(k, g, r) {
        const s = 0.7 + r() * 0.4;
        k.add(SPH(0.6 * s, 9, 6), P.bone, {p: [0, 0.48 * s, 0], s: [1, 0.85, 1.1], jit: 0.03, grad: 0.3});
        k.add(BOX(0.75 * s, 0.3 * s, 0.4 * s), P.bone, {p: [0, 0.18 * s, 0.45 * s], grad: 0.2});
        for (const sx of [1, -1]) {
            k.add(SPH(0.17 * s, 6, 4), 0x3a2e24, {p: [sx * 0.24 * s, 0.55 * s, 0.52 * s], s: [1, 1, 0.5], grad: 0});
            horn(k, [sx * 0.45 * s, 0.75 * s, 0], [sx, 0.6, -0.3], 0.9 * s, 0.1 * s, 0.5, [0, 0, -sx], P.boneDark, 0x8a7450, 2);
        }
        k.add(TET(0.08 * s), 0x3a2e24, {p: [0, 0.38 * s, 0.68 * s], grad: 0});
        for (let i = -2; i <= 2; i++) k.add(BOX(0.08 * s, 0.12 * s, 0.05 * s), 0xfff8e8, {p: [i * 0.11 * s, 0.1 * s, 0.66 * s], grad: 0});
    },
    dune(k, g, r) {
        const w = 2.2 + r() * 1.2;
        k.add(SPH(w, 10, 4, 0, TAU, 0, PI / 2), 0xe8d29a, {s: [1, 0.22, 0.7], jit: 0.03, grad: 0.25});
        k.add(SPH(w * 0.5, 7, 3, 0, TAU, 0, PI / 2), 0xf2e0b0, {p: [w * 0.25, w * 0.1, 0], s: [1, 0.35, 0.8], grad: 0.1});
        if (r() < 0.7) for (let i = 0; i < 3; i++) stick(k, [(r() - 0.5) * w, 0.15, (r() - 0.5) * w * 0.5], [(r() - 0.5) * w, 0.55, (r() - 0.5) * w * 0.5], 0.02, 0.01, 0xb8a060, 3);
    },
    basalt(k, g, r) {
        const n = 3 + Math.floor(r() * 4);
        for (let i = 0; i < n; i++) {
            const a = i * 2.4, d = i ? 0.35 + r() * 0.15 : 0, h = (i ? 0.8 : 1.6) + r() * 1.4;
            k.add(CYL(0.28, 0.3, h, 6), i % 2 ? 0x3a3638 : 0x4a4446, {p: [Math.sin(a) * d, h / 2, Math.cos(a) * d], grad: 0.4});
            k.add(CYL(0.28, 0.28, 0.02, 6), 0x5e585a, {p: [Math.sin(a) * d, h + 0.01, Math.cos(a) * d], grad: 0});
        }
    },
    lavacrack(k, g, r) {
        const pts = [[0, 0]];
        for (let i = 0; i < 4; i++) pts.push([pts[i][0] + (r() - 0.3) * 0.8, pts[i][1] + 0.7]);
        for (let i = 0; i < 4; i++) {
            const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
            g.add(BOX(0.16, 0.04, Math.hypot(x1 - x0, z1 - z0) + 0.1), i % 2 ? P.lava : P.ember, {p: [(x0 + x1) / 2, 0.02, (z0 + z1) / 2 - 1.4], r: [0, Math.atan2(x1 - x0, z1 - z0), 0], grad: 0});
            k.add(BOX(0.36, 0.03, Math.hypot(x1 - x0, z1 - z0) + 0.2), 0x1e1a1a, {p: [(x0 + x1) / 2, 0.012, (z0 + z1) / 2 - 1.4], r: [0, Math.atan2(x1 - x0, z1 - z0), 0], grad: 0});
        }
        const [bx, bz] = pts[2];
        g.add(BOX(0.12, 0.04, 0.6), P.lava, {p: [bx + 0.25, 0.022, bz - 1.4 + 0.2], r: [0, 1, 0], grad: 0});
    },
    emberrock(k, g, r) {
        const s = 0.55 + r() * 0.4;
        k.add(DOD(s), 0x2e2a2c, {p: [0, s * 0.55, 0], s: [1.15, 0.85, 1], r: [r(), r() * 3, 0], jit: 0.12, grad: 0.3});
        for (let i = 0; i < 4; i++) {
            const a = r() * TAU, y = s * (0.3 + r() * 0.6);
            g.add(ICO(0.07 + r() * 0.05, 0), i % 2 ? P.ember : P.lava, {p: [Math.sin(a) * s * 0.95, y, Math.cos(a) * s * 0.85], grad: 0});
        }
        g.add(DOD(s * 0.3), P.lava, {p: [0, s * 1.15, 0], s: [1.2, 0.3, 1.2], grad: 0});
    },
    deadtree(k, g, r) {
        const h = 2.2 + r() * 1.2, col = 0x3e3234;
        stick(k, [0, 0, 0], [0.1, h, 0], 0.26, 0.1, col, 6);
        for (let i = 0; i < 4; i++) {
            const a = i * 1.7 + r(), y = h * (0.45 + i * 0.13), L = 0.7 + r() * 0.5;
            const e = [Math.sin(a) * L, y + L * 0.6, Math.cos(a) * L];
            stick(k, [0.05, y, 0], e, 0.08, 0.03, col, 4);
            stick(k, e, [e[0] * 1.3, e[1] + 0.35, e[2] * 1.3], 0.03, 0.015, col, 3);
        }
        for (let i = 0; i < 3; i++) { const a = i * 2.1; stick(k, [0, 0.2, 0], [Math.sin(a) * 0.6, 0, Math.cos(a) * 0.6], 0.12, 0.05, col, 4); }
        g.add(ICO(0.06, 0), P.ember, {p: [0.15, h * 0.3, 0.2], grad: 0});
    },
    pine(k, g, r) {
        const h = 3 + r() * 1.6, snow = 0xf4faff;
        k.add(CYL(0.14, 0.2, h * 0.3, 6), 0x6a4a32, {p: [0, h * 0.15, 0]});
        const tiers = 3 + Math.floor(r() * 2);
        for (let i = 0; i < tiers; i++) {
            const u = i / tiers, rad = 1.2 * (1 - u * 0.7), y = h * (0.22 + u * 0.62), th = h * 0.36;
            const top = y + th, cone = new THREE.ConeGeometry(rad, th, 7, 2, false);
            k.add(cone, (x, yy) => (yy > top - th * 0.42 ? snow : i % 2 ? 0x2f6a5a : 0x3a7a64), {p: [0, y + th / 2, 0], r: [0, i * 0.5, 0], grad: 0.3, jit: 0.04});
        }
    },
    iceshard(k, g, r) {
        const n = 2 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
            const a = i * 2.2 + r(), d = i ? 0.3 + r() * 0.3 : 0, h = (i ? 0.8 : 1.6) + r() * 0.9;
            _a.set(Math.sin(a) * (i ? 0.4 : 0.1), 1, Math.cos(a) * (i ? 0.4 : 0.1)).normalize();
            const q = new THREE.Quaternion().setFromUnitVectors(_up, _a);
            k.add(CYL(0.02, 0.24 + h * 0.06, h, 5), (x, y, z, nx) => (nx > 0.3 ? P.ice : 0x9fd8ff), {q, p: [Math.sin(a) * d + _a.x * h / 2, _a.y * h / 2, Math.cos(a) * d + _a.z * h / 2], grad: -0.3, vary: 0.08});
        }
        k.add(DOD(0.4), 0xe8f2fa, {p: [0, 0.05, 0], s: [1.6, 0.35, 1.4], jit: 0.1});
    },
    snowrock(k, g, r) {
        const s = 0.6 + r() * 0.5;
        k.add(DOD(s), 0x7a8494, {p: [0, s * 0.5, 0], s: [1.15, 0.8, 1], r: [r(), r() * 3, 0], jit: 0.1, grad: 0.35});
        k.add(DOD(s * 0.9), 0xf4faff, {p: [0, s * 0.82, 0], s: [1.2, 0.35, 1.05], r: [0, r() * 3, 0], jit: 0.12, grad: 0.05});
    },
    icicle(k, g, r) { // ice spires growing out of the snow
        const n = 4 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
            const a = r() * TAU, d = r() * 0.5, h = 0.4 + r() * 0.9;
            k.add(CYL(0, 0.12 + h * 0.06, h, 4), 0xbfe8ff, {p: [Math.sin(a) * d, h / 2, Math.cos(a) * d], r: [(r() - 0.5) * 0.4, r(), (r() - 0.5) * 0.4], grad: -0.3});
        }
        k.add(SPH(0.6, 7, 3, 0, TAU, 0, PI / 2), 0xf4faff, {s: [1, 0.25, 1]});
    },
};
const PROP_ALIAS = {reed: 'reeds', cattail: 'reeds', log: 'driftwood', drift: 'driftwood', pool: 'puddle', stone: 'rock', boulder: 'rock',
    glowshroom: 'glowcap', shroom: 'glowcap', bigshroom: 'mushroom', moss: 'mossrock', rib: 'ribs', bones: 'ribs', bone: 'ribs',
    lava: 'lavacrack', crack: 'lavacrack', column: 'basalt', ember: 'emberrock', tree: 'deadtree', snow: 'snowrock',
    ice: 'iceshard', shard: 'iceshard', icicles: 'icicle', pines: 'pine', cacti: 'cactus', skulls: 'skull', dunes: 'dune'};
/** Every prop kind createProp knows. */
export const PROP_KINDS = Object.keys(PROPS);

/**
 * A static scenery piece in world metres, base on the ground at the origin. rng (a 0..1
 * function, default Math.random) picks one of a few cached variants; place, turn and scale
 * the returned object yourself. Unknown kinds give a rock.
 * @param {string} kind e.g. 'reeds', 'glowcap', 'ribs', 'basalt', 'pine' (see PROP_KINDS)
 * @param {() => number} [rng]
 * @returns {THREE.Object3D}
 */
export function createProp(kind, rng = Math.random) {
    let id = String(kind || 'rock').toLowerCase();
    if (!PROPS[id]) id = PROP_ALIAS[id] || PROP_ALIAS[id.replace(/s$/, '')] || (PROPS[id.replace(/s$/, '')] ? id.replace(/s$/, '') : 'rock');
    const v = Math.floor(rng() * 3) % 3;
    const key = 'prop.' + id + v;
    let pair = GEO.get(key);
    if (!pair) {
        const k = kit(), g = kit(), r = seeded(hash(id.length * 31, id.charCodeAt(0), v) * 4294967296);
        PROPS[id](k, g, r);
        pair = [k.pos.length ? k.build() : null, g.pos.length ? g.build() : null];
        GEO.set(key, pair);
    }
    const obj = new THREE.Group();
    obj.name = id;
    if (pair[0]) obj.add(new THREE.Mesh(pair[0], M.toon));
    if (pair[1]) obj.add(new THREE.Mesh(pair[1], M.glow));
    return obj;
}

// ---------- shots

const FX = new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide});
MATERIALS.fx = FX;

const SHOTS = {
    swipe: () => [kit().add(new THREE.RingGeometry(0.45, 1, 14, 1, -PI / 2 - 1.15, 2.3), (x, y, z) => (Math.hypot(x, z) > 0.82 ? 0xffffff : 0xc8e4ff), {r: [-PI / 2, 0, 0], grad: 0, vary: 0}).build(), FX],
    boomerang: () => [gearGeo('boomerang'), M.toon],
    glob: () => [geo('shot.glob', () => {
        const k = kit();
        k.add(ICO(0.3, 1), (x, y) => (y > 0.12 ? 0xe8ff9a : P.acid), {jit: 0.06, grad: 0.3});
        k.add(ICO(0.15, 0), P.acid, {p: [0, 0.02, -0.3], s: [0.8, 0.8, 1.4]});
        k.add(ICO(0.08, 0), 0xe8ff9a, {p: [0.2, 0.15, 0.2]});
        return k.build();
    }), M.glow],
    splash: () => [geo('shot.splash', () => {
        const k = kit(), pts = [];
        for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, d = i % 2 ? 0.7 : 1; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
        k.add(EXT(pts, 0.02), P.acid, {r: [PI / 2, 0, 0], grad: 0, vary: 0.1});
        for (let i = 0; i < 5; i++) { const a = i * 1.3; k.add(ICO(0.1, 0), 0xe8ff9a, {p: [Math.cos(a) * 1.2, 0.05, Math.sin(a) * 1.2], s: [1, 0.4, 1], grad: 0}); }
        return k.build();
    }), FX],
    ring: () => [geo('shot.ring', () => {
        const k = kit();
        k.add(TOR(1, 0.08, 3, 28), 0xfff4d0, {r: [PI / 2, 0, 0], s: [1, 1, 0.6], grad: 0, vary: 0});
        k.add(new THREE.RingGeometry(0.7, 0.96, 28, 1), 0xd8b870, {r: [-PI / 2, 0, 0], grad: 0, vary: 0});
        return k.build();
    }), FX],
    thorn: () => [gearGeo('thorn'), M.toon],
    cloud: () => [geo('shot.cloud', () => {
        const k = kit();
        for (const [x, y, z, r] of [[0, 0.3, 0, 0.55], [0.55, 0.2, 0.2, 0.42], [-0.5, 0.22, 0.15, 0.45], [0.1, 0.25, -0.55, 0.45], [-0.2, 0.55, -0.1, 0.38], [0.3, 0.5, 0.35, 0.3], [-0.35, 0.15, 0.6, 0.32]]) {
            k.add(ICO(r, 1), (xx, yy) => (yy > 0.45 ? 0xdde88a : 0xa6b84a), {p: [x, y, z], jit: 0.08, grad: 0.3});
        }
        return k.build();
    }), FX],
    hook: () => [geo('shot.hook', () => {
        const k = kit(), src = gearGeo('hook');
        const g = src.clone();
        g.deleteAttribute('normal');
        k.pos = []; k.col = [];
        const p = g.attributes.position.array, c = g.attributes.color.array;
        _e.set(-PI / 2, 0, -PI / 2, 'ZYX'); _m.makeRotationFromEuler(_e);
        for (let i = 0; i < p.length; i += 3) {
            _p.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(_m);
            k.pos.push(_p.x, _p.y, _p.z + 0.2);
            k.col.push(c[i], c[i + 1], c[i + 2]);
        }
        g.dispose();
        return k.build();
    }), M.toon],
    chain: () => [geo('shot.chain', () => kit().add(TOR(0.065, 0.024, 4, 7), P.iron, {s: [1.5, 1, 1], r: [0, PI / 2, 0], grad: 0}).build()), M.toon],
    coin: () => [geo('shot.coin', () => {
        const k = kit();
        k.add(CYL(0.3, 0.3, 0.08, 10), P.coin, {r: [PI / 2, 0, 0], grad: 0});
        k.add(CYL(0.2, 0.2, 0.1, 10), 0xffe07a, {r: [PI / 2, 0, 0], grad: 0});
        return k.build();
    }), M.toon],
};
const SHOT_ALIAS = {cleaver: 'swipe', slash: 'swipe', arc: 'swipe', spit: 'glob', acid: 'glob', slam: 'ring', shockwave: 'ring', wave: 'ring',
    thorns: 'thorn', stink: 'cloud', gas: 'cloud', hookhead: 'hook', head: 'hook', link: 'chain', chainlink: 'chain'};
/** Every shot kind createShot knows (plus aliases such as weapon ids). */
export const SHOT_KINDS = Object.keys(SHOTS);

/**
 * A weapon visual as one Mesh (so it can be instanced), facing +Z, centred at the origin.
 * Flat ones (swipe, splash, ring) lie in XZ with radius about 1; fading ones use a shared
 * transparent material. hook: point leads along +Z, chain eye at the back; chain: one link
 * along Z. Accepts weapon ids (cleaver, spit, slam, thorns, stink, boomerang).
 * @param {string} kind
 * @returns {THREE.Mesh|null}
 */
export function createShot(kind) {
    const id = SHOTS[kind] ? kind : SHOT_ALIAS[kind];
    if (!id) return null;
    let pair = GEO.get('shotpair.' + id);
    if (!pair) { pair = SHOTS[id](); GEO.set('shotpair.' + id, pair); }
    const mesh = new THREE.Mesh(pair[0], pair[1]);
    mesh.name = id;
    return mesh;
}

// ---------- icons

let iconGL = null, iconScene = null, iconCam = null;
const ICONS = new Map();
const _box = new THREE.Box3(), _sph = new THREE.Sphere();

function iconSubject(kind, id) {
    if (kind === 'monster' || kind === 'boss' || RIGS[id] && kind !== 'gear') {
        const rig = createRig(id);
        rig.pose({t: 0.6, walk: 0});
        return {obj: rig.root, yaw: -0.5, tilt: 0.42};
    }
    if (kind === 'gear') {
        const g = new THREE.Group();
        if (id === 'hook') {
            const h = new THREE.Mesh(gearGeo('hook'), M.toon);
            h.rotation.set(0, PI / 2, 0.35);
            g.add(h);
            for (let i = 0; i < 4; i++) {
                const l = new THREE.Mesh(gearGeo('chain'), M.toon);
                l.position.set(0.05 - i * 0.05, 0.55 + i * 0.13, 0.1 - i * 0.07);
                l.rotation.set(0, (i % 2) * PI / 2, 0.35);
                g.add(l);
            }
        } else {
            const m = new THREE.Mesh(gearGeo(id), M.toon);
            if (id === 'cleaver') m.rotation.set(0.2, -PI / 2, -0.6);
            if (id === 'boomerang') m.rotation.set(1.1, 0, 0);
            if (id === 'slam') m.rotation.set(0.1, 0, 0);
            if (id === 'thorns') m.rotation.set(0.7, 0, 0);
            g.add(m);
            if (id === 'stink') g.add(new THREE.Mesh(fumesGeo(), M.glow));
        }
        return {obj: g, yaw: -0.4, tilt: 0.3};
    }
    if (kind === 'mutation' || kind === 'hero') {
        const h = createHero();
        if (kind === 'mutation') h.setMutations({[id]: 3});
        h.update({t: 0.8, walk: 0});
        const back = ['wings', 'tail', 'shell', 'spikes'].includes(id);
        return {obj: h.root, yaw: back ? 2.5 : -0.5, tilt: 0.4};
    }
    if (kind === 'prop') return {obj: createProp(id, () => 0.1), yaw: -0.5, tilt: 0.5};
    return null;
}

/**
 * Renders a thumbnail (transparent PNG data URL), cached per kind, id and size. One shared
 * offscreen WebGL context. kind: 'gear' | 'monster' (bosses too) | 'mutation' (a part at
 * tier 3 on Maw) | 'hero' | 'prop'. Returns '' when WebGL is missing.
 * @param {string} kind
 * @param {string} id
 * @param {number} [size=96]
 * @returns {string}
 */
export function renderIcon(kind, id, size = 96) {
    const key = kind + ':' + id + ':' + size;
    const hit = ICONS.get(key);
    if (hit !== undefined) return hit;
    let url = '';
    try {
        if (!iconGL) {
            const canvas = document.createElement('canvas');
            iconGL = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: true});
            iconGL.setClearColor(0x000000, 0);
            iconScene = new THREE.Scene();
            iconScene.add(new THREE.HemisphereLight(0xfff4e0, 0x5a6a80, 1.6));
            const sun = new THREE.DirectionalLight(0xffffff, 1.9);
            sun.position.set(2, 5, 4);
            iconScene.add(sun);
            iconCam = new THREE.PerspectiveCamera(26, 1, 0.1, 100);
        }
        const sub = iconSubject(kind, id);
        if (sub) {
            iconGL.setPixelRatio(1);
            iconGL.setSize(size, size, false);
            const holder = new THREE.Group();
            holder.add(sub.obj);
            holder.rotation.y = sub.yaw;
            iconScene.add(holder);
            holder.updateMatrixWorld(true);
            _box.setFromObject(holder);
            _box.getBoundingSphere(_sph);
            const d = _sph.radius / Math.sin(THREE.MathUtils.degToRad(13)) * 0.8;
            iconCam.position.set(_sph.center.x, _sph.center.y + Math.sin(sub.tilt) * d, _sph.center.z + Math.cos(sub.tilt) * d);
            iconCam.lookAt(_sph.center);
            iconGL.render(iconScene, iconCam);
            url = iconGL.domElement.toDataURL('image/png');
            iconScene.remove(holder);
        }
    } catch (e) { url = ''; }
    ICONS.set(key, url);
    return url;
}
