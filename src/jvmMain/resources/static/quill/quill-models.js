// Quillby models: the hero, every critter and boss, props, shots and icons, built in code
// from low-poly primitives. Units: a rig's footprint has radius 1 (the renderer scales by
// the engine radius), Y up, faces +Z. Flat shaded with baked vertex colours; shared materials.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const PI = Math.PI;

/** Shared colours (hex). `chapters[1..5]` hold each chapter's ground, wall, water and accent. */
export const PALETTE = {
    quill: 0x6b4429, quillDark: 0x4a2d1b, quillTip: 0xf6e7c4, fur: 0x8a5a36, face: 0xf3d6a6, faceDark: 0xd9b07c,
    nose: 0x2a1a14, eye: 0xffffff, pupil: 0x1c1420, blush: 0xff9a8a, paw: 0xe8a98a, foot: 0x5a3622, scarf: 0xe2453a, scarfDark: 0xa82a26,
    ink: 0x231a22, mouth: 0x7a2032, tongue: 0xff7b8a, tooth: 0xfffbea, angry: 0xff3a2a,
    snailBody: 0xc9d445, snailLight: 0xeef08a, snailShell: 0xe0782a, snailShellDark: 0x8e3d16, snailStripe: 0xffd27a,
    wasp: 0xffc21a, waspDark: 0x2a2018, waspEye: 0xe0302a, wing: 0xdff4ff, wingEdge: 0x9fc8e8,
    toad: 0x4f9a5e, toadDark: 0x2f6a40, toadBelly: 0xf0e08a, toadWart: 0xf08a2a, toadSac: 0xff9ab0,
    spider: 0x3a2a52, spiderDark: 0x22182e, spiderMark: 0xff4a3a, spiderEye: 0xff3048,
    beetle: 0x2f74d0, beetleLight: 0x8ac4ff, beetleDark: 0x1a2e6a, horn: 0xffd25a,
    moth: 0x9a7ad0, mothDark: 0x4a2a7a, mothSpot: 0xff9a3a, mothFuzz: 0xfff2dc,
    mole: 0x5a5868, moleDark: 0x3a3844, moleNose: 0xff8aa8, moleClaw: 0xfff0e0, dirt: 0x7a5232, dirtDark: 0x54361f,
    thistle: 0x5c9a3a, thistleDark: 0x3a6a26, thistleFlower: 0xc03ab0, thistleLight: 0xff7ae0, thorn: 0xe8e070,
    firefly: 0x3a3048, fireflyGlow: 0xe6ff4a, fireflyWarm: 0xffb02a,
    sparrow: 0xa8743e, sparrowDark: 0x6a4424, sparrowBelly: 0xf4e2c0, beak: 0xffb42a,
    ladybug: 0xe8302a, ladybugDark: 0x1e1618, bee: 0xffcc2a, beeDark: 0x3a2a1a,
    gold: 0xffcb3c, goldDark: 0xc48a1c, gem: 0x45d4ff, ruby: 0xec3150, royal: 0xb02a4a, royalDark: 0x6a1428,
    steel: 0xd8e0ea, iron: 0x7a808c, wood: 0x9a6a3e, woodDark: 0x5e3b22, leaf: 0x5cbf3a, leafDark: 0x3a8a26, acorn: 0xb8742e, acornCap: 0x6e4a2a,
    burr: 0x8ab83a, moss: 0x5fa83a, bark: 0x7a5232, petal: 0xff9ac8,
    fire: 0xff7a1a, fireCore: 0xffe27a, frost: 0x9fe4ff, frostCore: 0xffffff, poison: 0x9be03a, poisonCore: 0xe4ff9a,
    bolt: 0xffe94a, boltCore: 0xffffff, coin: 0xffcb3c, spark: 0x6ef0ff, heart: 0xff4a6a,
    chapters: {
        1: {floor: 0x7cba4e, floorDark: 0x5e9a3a, wall: 0x3f7a2e, water: 0x4aa8c8, accent: 0xff7ab0},
        2: {floor: 0x4a3a34, floorDark: 0x372a26, wall: 0x2e2a2e, water: 0x2a4a6a, accent: 0x7affe0},
        3: {floor: 0x8a7a4e, floorDark: 0x6a5a38, wall: 0x5a6a3a, water: 0x3a8a8a, accent: 0xf0e07a},
        4: {floor: 0xd8b48a, floorDark: 0xb88e64, wall: 0xc06a44, water: 0x5ab0d0, accent: 0x9ae07a},
        5: {floor: 0x8a6448, floorDark: 0x6a4a34, wall: 0x4a3a40, water: 0x2a2a3a, accent: 0xc8d8ff},
    },
};
const P = PALETTE;

/** Shared materials: `toon` (lit, flat, vertex colours), `glow` (unlit) and `fx` (unlit, transparent). */
export const MATERIALS = {
    toon: new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true}),
    glow: new THREE.MeshBasicMaterial({vertexColors: true}),
    fx: new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide}),
};
const M = MATERIALS;

// ---------- geometry kit

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _fz = new THREE.Vector3(0, 0, 1);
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
const BOX = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const CYL = (rt, rb, h, seg = 6, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const CONE = (r, h, seg = 5) => new THREE.ConeGeometry(r, h, seg, 1, true);
const TOR = (R, r, rs = 4, ts = 8, arc = TAU) => new THREE.TorusGeometry(R, r, rs, ts, arc);
const DISC = (r, seg = 8) => new THREE.CircleGeometry(r, seg);
const RING = (r0, r1, seg = 16) => new THREE.RingGeometry(r0, r1, seg, 1);
const LATHE = (pts, seg = 8) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
function EXT(pts, depth) {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    const g = new THREE.ExtrudeGeometry(sh, {depth, bevelEnabled: false, curveSegments: 2});
    g.translate(0, 0, -depth / 2);
    return g;
}
// A flat 2D shape (XY) for leaves, wings and blades.
function FLAT(pts) {
    const sh = new THREE.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    return new THREE.ShapeGeometry(sh, 2);
}

/** Collects primitives into one flat-shaded, vertex-coloured geometry. */
class Kit {
    constructor() { this.pos = []; this.col = []; }

    // o: p [x,y,z], r euler, q quaternion, s scale (number or [x,y,z]), jit radial noise,
    // fn(v) deform before placing, grad (bottom darkening), vary (per-face tint), two (both faces),
    // inv (inside out: a slightly larger inverted copy draws a dark outline)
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
        for (let pass = 0; pass < (o.two ? 2 : 1); pass++) {
            const fl = (pass ? !flip : flip) !== !!o.inv;
            for (let i = 0; i < n; i += 9) {
                const a0 = i, a1 = fl ? i + 6 : i + 3, a2 = fl ? i + 3 : i + 6;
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
// A bent limb through points, radius tapering from r0 to r1.
function limb(k, pts, r0, r1, color, seg = 4) {
    for (let i = 0; i < pts.length - 1; i++) {
        const u0 = i / (pts.length - 1), u1 = (i + 1) / (pts.length - 1);
        stick(k, pts[i], pts[i + 1], r0 + (r1 - r0) * u0, r0 + (r1 - r0) * u1, color, seg);
    }
    return k;
}

// A cone sitting on point p, pointing along dir.
function spikeAt(k, p, dir, r, h, color, seg = 5, grad = 0.25) {
    _a.set(dir[0], dir[1], dir[2]).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(_up, _a);
    k.add(CONE(r, h, seg), color, {q, p: [p[0] + _a.x * h / 2, p[1] + _a.y * h / 2, p[2] + _a.z * h / 2], grad});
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
// o.brow: angry brows (inner end low); o.white false: shiny black beads.
function eyes(k, x, y, z, r, o = {}) {
    const dir = new THREE.Vector3(...(o.dir || [0, 0.35, 1])).normalize();
    for (const sx of [1, -1]) {
        const dx = dir.x * sx, q = new THREE.Quaternion().setFromUnitVectors(_fz, new THREE.Vector3(dx, dir.y, dir.z));
        if (o.white !== false) k.add(SPH(r, 7, 4), o.white || P.eye, {p: [sx * x, y, z], s: o.es || 1, grad: 0.08, vary: 0});
        const pr = o.pupil ?? 0.62, pd = o.white === false ? 0 : r * 0.6;
        k.add(SPH(r * pr, 6, 3), o.iris || P.pupil, {q, s: [1, o.slit ? 1.5 : 1.1, 0.55], p: [sx * x + dx * pd, y + dir.y * pd, z + dir.z * pd], grad: 0, vary: 0});
        const hr = r * (o.white === false ? 0.32 : 0.26), hd = pd + r * pr * 0.45;
        k.add(OCT(hr), 0xffffff, {p: [sx * x + dx * hd - r * 0.2, y + dir.y * hd + r * 0.28, z + dir.z * hd], grad: 0, vary: 0});
        if (o.brow) {
            const bw = r * 1.5, by = y + r * (o.browY ?? 1.0), tilt = o.brow === true ? 0.55 : o.brow;
            k.add(BOX(bw, r * 0.34, r * 0.4), o.browC ?? P.ink, {p: [sx * (x + r * 0.05), by, z + r * 0.35], r: [-0.5, 0, sx * tilt], grad: 0, vary: 0});
        }
    }
    return k;
}

const GEO = new Map();
function geo(key, build) {
    let g = GEO.get(key);
    if (!g) { g = build(); GEO.set(key, g); }
    return g;
}

// Evenly spread unit directions (Fibonacci sphere).
function fibo(n, i) {
    const y = 1 - (i + 0.5) / n * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
}

// ---------- animation helpers

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = v => { v = clamp01(v); return v * v * (3 - 2 * v); };
const easeOut = v => { v = 1 - clamp01(v); return 1 - v * v; };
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

const A = {t: 0, move: 0, attack: 0, hit: 0, dying: 0, under: 0};
const A0 = {};
function norm(a) {
    a = a || A0;
    A.t = a.t || 0; A.move = clamp01(a.walk || 0);
    A.attack = a.attack || 0; A.hit = a.hit || 0; A.dying = a.dying || 0; A.under = clamp01(a.under || 0);
    return A;
}

// Shared whole-body reactions on a rig's base pivot: hit flinch and death pop.
function react(base, a, o) {
    const h = a.hit, d = a.dying, heavy = o.heavy || 1;
    let y = 0, rx = 0, rz = 0, sq = 0, sc = 1;
    if (h > 0) { rx -= 0.35 * h / heavy; sq -= 0.3 * h * Math.cos((1 - h) * 14) / heavy; }
    if (d > 0) {
        const u = Math.min(1, d / 0.35);
        y += Math.sin(u * PI) * 0.6 / heavy;
        rz += (o.flip || 1.6) * easeOut(d / 0.45);
        sc = 1 - smooth((d - 0.45) / 0.55);
        sq -= 0.25 * smooth((d - 0.3) / 0.4);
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
const RADIUS = {snail: 0.45, wasp: 0.36, toad: 0.55, spider: 0.48, beetle: 0.5, moth: 0.45, mole: 0.45, thistle: 0.45, firefly: 0.26,
    snailqueen: 1.6, toadking: 1.7, spidermatron: 1.6, mantis: 1.5, mothlord: 1.7, sparrow: 0.3, bird: 0.28, ladybug: 0.26, bee: 0.26, owl: 0.8};
function enemyDef(kind) { return globalThis.QuillEngine?.ENEMIES?.[kind] || null; }
function radiusOf(kind, mini) {
    const m = enemyDef(kind);
    return (m && m.radius) || RADIUS[kind] || (mini ? 0.85 : 0.5);
}

function finish(kind, sc, poseFn, o = {}) {
    const {root, parts} = sc;
    const inv = new THREE.Matrix4();
    const rig = {
        kind, root, parts, scale: radiusOf(kind, o.mini) * (o.boss || o.mini ? 1 : 1.1), height: o.height || 1.4, flyer: !!o.flyer, boss: !!o.boss, mini: !!o.mini,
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

// ---------- critters (v: 0 normal, 1 mini boss dress)

// Wings and flat leaves: a 2D outline laid in XZ (x out to the side, z forward), both faces.
function wingShape(k, pts, color, o = {}) {
    k.add(FLAT(pts), color, Object.assign({r: [-PI / 2, 0, 0], grad: 0, vary: 0.04, two: true}, o));
    return k;
}

function snail(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'snail' + v;
    const C = v ? {body: 0x8f9a3a, light: 0xc0c86a, shell: 0x4a4a5a, dark: 0x26262e, stripe: 0x8a8aa0} :
        {body: P.snailBody, light: P.snailLight, shell: P.snailShell, dark: P.snailShellDark, stripe: P.snailStripe};
    const foot = part(base, 'foot', geo(K + '.foot', () => {
        const k = kit();
        k.add(SPH(0.5, 10, 6), (x, y, z, nx, ny) => (ny < -0.3 ? C.light : C.body), {p: [0, 0.2, -0.12], s: [0.85, 0.42, 1.75], jit: 0.03, grad: 0.3});
        k.add(SPH(0.22, 6, 4), C.body, {p: [0, 0.14, -0.92], s: [0.8, 0.5, 1.4], grad: 0.3});
        return k.build();
    }));
    const shell = part(base, 'shell', geo(K + '.shell', () => {
        const k = kit();
        // a spiral seen from the side; bands wind in to the centre bump
        const cy = 0.82, cz = -0.28, R = 0.6;
        k.add(SPH(R, 11, 8), (x, y, z, nx) => (Math.abs(nx) > 0.75 ? C.stripe : C.shell), {p: [0, cy, cz], s: [0.78, 1, 1], jit: 0.02, grad: 0.25});
        // a raised spiral groove on each side, winding in to the centre
        for (const sx of [1, -1]) {
            let prev = null;
            for (let i = 0; i <= 16; i++) {
                const th = i / 16 * PI * 3.4, r = R * 0.93 * (1 - i / 19);
                const yy = Math.sin(th) * r, zz = Math.cos(th) * r;
                const p = [sx * Math.sqrt(Math.max(0, R * R - yy * yy - zz * zz)) * 0.8, cy + yy, cz + zz];
                if (prev) stick(k, prev, p, 0.05, 0.045, C.dark, 3);
                prev = p;
            }
            k.add(SPH(0.09, 5, 3), C.dark, {p: [sx * 0.46, cy, cz], s: [0.6, 1, 1]});
        }
        if (v) for (let i = 0; i < 6; i++) {
            const a = -0.7 + i * 0.55;
            spikeAt(k, [0, cy + Math.cos(a) * 0.56, cz - Math.sin(a) * 0.56], [0, Math.cos(a), -Math.sin(a)], 0.09, 0.32, 0xd0d4e0, 4);
        }
        return k.build();
    }));
    const head = part(pivot(base, 0, 0.32, 0.55), 'head', geo(K + '.head', () => {
        const k = kit();
        k.add(SPH(0.3, 8, 6), C.body, {p: [0, 0.16, 0.12], s: [0.95, 1.15, 0.95], grad: 0.2});
        // eye stalks with grumpy eyes on top
        for (const sx of [1, -1]) {
            stick(k, [sx * 0.1, 0.35, 0.16], [sx * 0.22, 0.78, 0.26], 0.06, 0.045, C.body, 5);
            stick(k, [sx * 0.14, 0.05, 0.36], [sx * 0.24, 0.0, 0.52], 0.04, 0.025, C.body, 4);
        }
        eyes(k, 0.23, 0.84, 0.28, 0.13, {dir: [0, 0.5, 1], brow: 0.6, browY: 0.85, white: v ? 0xffe060 : P.eye, iris: v ? 0xc01818 : P.pupil});
        k.add(SPH(0.1, 6, 4, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, 0.08, 0.37], s: [1.3, 0.7, 0.5], r: [-0.3, 0, 0], grad: 0});
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, w = t * TAU * 1.4, s = Math.sin(w);
        const st = strike(a.attack, 0.5, 0.62);
        // a crawl is a wave through the foot; the shell rides it
        foot.scale.set(1 - 0.04 * s * m, 1 + 0.06 * s * m, 1 + 0.1 * s * m);
        shell.position.set(0, 0.03 * Math.sin(w - 0.8) * m + 0.012 * Math.sin(t * 2), -0.04 * s * m - Math.max(0, -st) * 0.05);
        shell.rotation.set(0.04 * Math.sin(w - 1.2) * m, 0, 0.03 * Math.sin(t * 1.7));
        const hp = head.parent;
        hp.position.set(0, 0.32 + 0.03 * Math.sin(w + 0.6) * m, 0.55 + 0.08 * s * m + Math.max(0, st) * 0.15);
        hp.rotation.set(st * 0.5 + 0.05 * Math.sin(t * 2.3), 0.12 * Math.sin(t * 0.9) * (1 - m), 0);
        const puff = Math.max(0, -st) * 0.25;
        head.scale.set(1 + puff, 1 + puff * 0.5, 1 + puff);
    }, {height: 1.5, mini: v});
}

function wasp(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'wasp' + v;
    const C = v ? {main: 0xff6a1a, dark: 0x2a1410, eye: 0xffe040, wing: 0xffe0c8} : {main: P.wasp, dark: P.waspDark, eye: P.waspEye, wing: P.wing};
    const H = 1.3;
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.27, 8, 6), C.dark, {p: [0, 0, 0.08], s: [1, 0.95, 1.1]});
        k.add(SPH(0.3, 9, 7), (x, y, z, nx, ny, nz) => (ny > 0.55 ? C.dark : C.main), {p: [0, 0.08, 0.44], s: [1.05, 0.95, 0.9], grad: 0.15});
        // big compound eyes and an angry scowl
        for (const sx of [1, -1]) {
            k.add(SPH(0.15, 7, 5), C.eye, {p: [sx * 0.2, 0.16, 0.56], s: [0.75, 1.1, 0.8], r: [0, sx * 0.5, 0], grad: 0, vary: 0});
            k.add(OCT(0.04), 0xffffff, {p: [sx * 0.2 - 0.03, 0.24, 0.66], grad: 0, vary: 0});
            k.add(BOX(0.2, 0.05, 0.06), C.dark, {p: [sx * 0.13, 0.31, 0.62], r: [-0.5, 0, sx * 0.55], grad: 0, vary: 0});
            limb(k, [[sx * 0.08, 0.3, 0.6], [sx * 0.16, 0.55, 0.72], [sx * 0.26, 0.6, 0.92]], 0.025, 0.018, C.dark, 3);
            spikeAt(k, [sx * 0.07, -0.06, 0.68], [-sx * 0.4, -0.3, 1], 0.035, 0.12, C.dark, 3);
        }
        return k.build();
    }), M.toon, 0, H, 0);
    const abdomen = part(pivot(body, 0, -0.02, -0.12), 'abdomen', geo(K + '.abd', () => {
        const k = kit();
        k.add(SPH(0.32, 10, 7), (x, y, z) => (Math.sin(z * 22) > 0 ? C.main : C.dark), {p: [0, -0.06, -0.38], s: [0.95, 0.9, 1.45], grad: 0.2});
        spikeAt(k, [0, -0.1, -0.82], [0, -0.25, -1], 0.07, 0.3, v ? 0x1a0c08 : 0x3a2a20, 5);
        return k.build();
    }));
    const wing = side => () => {
        const k = kit();
        const pts = [[0, -0.05], [0.25, 0.1], [0.7, 0.12], [0.95, 0.0], [0.8, -0.14], [0.35, -0.16]];
        wingShape(k, pts.map(([x, z]) => [x * side, -z]), C.wing, {p: [0, 0, 0]});
        stick(k, [0, 0.01, 0], [side * 0.85, 0.01, -0.02], 0.012, 0.01, 0x9fb8d0, 3);
        return k.build(0, 0, -0.04);
    };
    const wingL = part(body, 'wingL', geo(K + '.wingL', wing(1)), M.toon, 0.1, 0.2, 0.0);
    const wingR = part(body, 'wingR', geo(K + '.wingR', wing(-1)), M.toon, -0.1, 0.2, 0.0);
    const legs = part(body, 'legs', geo(K + '.legs', () => {
        const k = kit();
        for (const sx of [1, -1]) for (const z of [0.2, 0.05, -0.1]) limb(k, [[sx * 0.12, -0.12, z], [sx * 0.26, -0.3, z + 0.05], [sx * 0.22, -0.5, z - 0.05]], 0.03, 0.02, C.dark, 3);
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, d = a.dying;
        const st = strike(a.attack, 0.45, 0.55);
        const y = H + 0.12 * Math.sin(t * 3.1) - Math.max(0, st) * 0.2 - d * 0.8;
        body.position.set(0.05 * Math.sin(t * 2.3), y, Math.max(0, st) * 0.4 - Math.max(0, -st) * 0.2);
        body.rotation.set(0.25 * m + st * 0.35, 0, 0.1 * Math.sin(t * 1.9));
        // curls the sting forward to strike
        abdomen.parent.rotation.set(-0.15 + 0.08 * Math.sin(t * 6) - Math.max(0, -st) * 0.9 + Math.max(0, st) * 0.4, 0, 0);
        const f = Math.sin(t * 46) * (d > 0 ? 1 - d : 1);
        wingL.rotation.set(0, 0.2, 0.35 + 0.55 * f);
        wingR.rotation.set(0, -0.2, -0.35 - 0.55 * f);
        legs.rotation.x = -0.3 * m + 0.1 * Math.sin(t * 5);
    }, {height: 2.2, flyer: true, mini: v});
}

function toad(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'toad' + v;
    const C = v ? {main: 0xd0402c, dark: 0x8a2418, belly: 0xffd0a0, wart: 0x2a1a1a, sac: 0xffe07a, eye: 0xffe24a} :
        {main: P.toad, dark: P.toadDark, belly: P.toadBelly, wart: P.toadWart, sac: P.toadSac, eye: 0xf0d84a};
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.66, 11, 7), (x, y, z, nx, ny, nz) => (ny < -0.2 && nz > 0 ? C.belly : C.main), {p: [0, 0, -0.05], s: [1.18, 0.74, 1.05], jit: 0.03, grad: 0.3});
        // a wide frown of a mouth
        k.add(TOR(0.55, 0.03, 3, 12, PI * 0.8), C.dark, {p: [0, -0.06, 0.12], r: [PI / 2, 0, PI * 0.1], s: [1.2, 1, 1], grad: 0});
        // eye bumps with slit-eyed glares
        for (const sx of [1, -1]) k.add(SPH(0.22, 7, 5), C.main, {p: [sx * 0.3, 0.38, 0.38], grad: 0.1});
        eyes(k, 0.3, 0.46, 0.5, 0.15, {white: C.eye, iris: P.ink, slit: true, pupil: 0.5, dir: [0.2, 0.6, 1], brow: 0.5, browY: 0.75, browC: C.dark});
        const warts = [[0.35, 0.4, -0.3], [-0.4, 0.35, -0.2], [0.1, 0.48, -0.45], [-0.15, 0.5, 0.0], [0.5, 0.2, 0.0], [-0.55, 0.15, -0.45], [0.25, 0.3, -0.65]];
        for (const [x, y, z] of warts) k.add(OCT(0.08), C.wart, {p: [x, y, z], s: [1, 0.6, 1], grad: 0});
        return k.build();
    }), M.toon, 0, 0.5, 0);
    const sac = part(body, 'sac', geo(K + '.sac', () => kit().add(SPH(0.3, 8, 6), C.sac, {s: [1.2, 0.8, 0.9], grad: 0.15}).build()), M.toon, 0, -0.26, 0.48);
    const legsBack = part(pivot(base, 0, 0.3, -0.35), 'legsBack', geo(K + '.legsB', () => {
        const k = kit();
        for (const sx of [1, -1]) {
            k.add(SPH(0.3, 7, 5), C.main, {p: [sx * 0.6, 0, 0.05], s: [0.7, 0.75, 1.15], grad: 0.25});
            k.add(SPH(0.2, 6, 3), C.dark, {p: [sx * 0.66, -0.26, 0.36], s: [1.2, 0.35, 1.4], grad: 0});
        }
        return k.build();
    }));
    const legsFront = part(pivot(base, 0, 0.32, 0.45), 'legsFront', geo(K + '.legsF', () => {
        const k = kit();
        for (const sx of [1, -1]) {
            stick(k, [sx * 0.36, 0.05, 0], [sx * 0.44, -0.25, 0.12], 0.09, 0.07, C.main, 5);
            k.add(SPH(0.13, 6, 3), C.dark, {p: [sx * 0.46, -0.3, 0.18], s: [1.2, 0.35, 1.2], grad: 0});
        }
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, u = (t * 1.6) % 1;
        // hop: crouch, leap with legs trailing, land with a squash
        let hop = 0, sq = 0.03 * Math.sin(t * 2.2), pitch = 0, stretch = 0;
        if (m > 0) {
            if (u < 0.2) sq -= 0.2 * smooth(u / 0.2) * m;
            else if (u < 0.7) { const q = (u - 0.2) / 0.5; hop = Math.sin(q * PI) * 0.6 * m; sq += (0.2 * Math.cos(q * PI)) * m; pitch = -0.25 * Math.cos(q * PI) * m; stretch = Math.sin(q * PI) * m; }
            else { const q = (u - 0.7) / 0.3; sq -= 0.18 * (1 - q) * Math.cos(q * 6) * m; }
        }
        const st = strike(a.attack, 0.55, 0.65);
        const inflate = Math.max(0, -st);
        sq -= inflate * 0.12 - Math.max(0, st) * 0.15;
        body.position.set(0, 0.5 + hop, 0);
        body.rotation.set(pitch - inflate * 0.12, 0, 0);
        squash(body, sq, 1 + inflate * 0.08);
        const gulp = 0.85 + 0.12 * Math.sin(t * 3.4) + inflate * 1.3 - Math.max(0, st) * 0.4;
        sac.scale.set(gulp, gulp * 0.9, gulp);
        legsBack.parent.position.set(0, 0.3 + hop * 0.6, -0.35 - stretch * 0.25);
        legsBack.parent.rotation.set(stretch * 0.9, 0, 0);
        legsFront.parent.position.set(0, 0.32 + hop * 0.85, 0.45);
        legsFront.parent.rotation.set(-stretch * 0.6, 0, 0);
    }, {height: 1.4, mini: v});
}

function spider(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'spider' + v;
    const C = v ? {main: 0xb8662a, dark: 0x5a2c14, mark: 0x2a1408, eye: 0x7aff4a, hair: 0xe8a05a} :
        {main: P.spider, dark: P.spiderDark, mark: P.spiderMark, eye: P.spiderEye, hair: 0x6a5490};
    const abdomen = part(base, 'abdomen', geo(K + '.abd', () => {
        const k = kit();
        // a warning mark on its back: an hourglass, or a skull-ish blot on the mini
        k.add(SPH(0.56, 11, 7), (x, y, z, nx, ny) => {
            if (ny > 0.45 && Math.abs(x) < 0.12 + Math.abs(z + 0.05) * 0.55 && Math.abs(z + 0.05) < 0.4) return C.mark;
            return ny > 0.2 && hash(x * 30, y * 30, z * 30) < 0.18 ? C.hair : C.main;
        }, {p: [0, 0, -0.1], s: [1, 0.88, 1.08], jit: 0.04, grad: 0.3});
        spikeAt(k, [0, -0.15, -0.68], [0, -0.3, -1], 0.07, 0.14, C.dark, 4);
        for (let i = 0; i < 6; i++) { const d = fibo(12, i + 1); if (d[1] > 0.1) spikeAt(k, [d[0] * 0.5, d[1] * 0.46, d[2] * 0.52 - 0.1], d, 0.04, 0.12, C.hair, 3); }
        return k.build();
    }), M.toon, 0, 0.66, -0.32);
    const head = part(base, 'head', geo(K + '.head', () => {
        const k = kit();
        k.add(SPH(0.34, 8, 6), C.main, {s: [1.05, 0.85, 1], grad: 0.25});
        for (const sx of [1, -1]) {
            stick(k, [sx * 0.12, -0.12, 0.26], [sx * 0.1, -0.34, 0.36], 0.065, 0.02, C.dark, 4);
            k.add(BOX(0.18, 0.05, 0.05), C.dark, {p: [sx * 0.13, 0.27, 0.27], r: [-0.4, 0, sx * 0.5], grad: 0, vary: 0});
        }
        return k.build();
    }), M.toon, 0, 0.54, 0.28);
    const eyesP = part(head, 'eyes', geo(K + '.eyes', () => {
        const k = kit();
        for (const [x, y, z, r] of [[0.11, 0.12, 0.3, 0.085], [-0.11, 0.12, 0.3, 0.085], [0.24, 0.07, 0.22, 0.055], [-0.24, 0.07, 0.22, 0.055], [0.05, 0.22, 0.27, 0.045], [-0.05, 0.22, 0.27, 0.045]])
            k.add(ICO(r, 0), C.eye, {p: [x, y, z], grad: 0, vary: 0});
        return k.build();
    }), M.glow);
    const legs = (name, sides) => part(pivot(base, 0, 0.55, 0), name, geo(K + '.' + name, () => {
        const k = kit();
        sides.forEach((sx, i) => {
            const z = [0.34, 0.14, -0.08, -0.3][i], dz = [0.45, 0.15, -0.12, -0.42][i];
            const hip = [sx * 0.22, 0, z], knee = [sx * 0.72, 0.38, z + dz * 0.6], foot = [sx * 1.0, -0.55, z + dz];
            limb(k, [hip, knee, foot], 0.07, 0.03, C.dark, 4);
            k.add(ICO(0.06, 0), C.hair, {p: knee, grad: 0});
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1, 1, -1]), legsB = legs('legsB', [-1, 1, -1, 1]);
    return finish(kind, sc, a => {
        react(base, a, {flip: PI});
        const t = a.t, m = a.move, w = t * TAU * 3.2, s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.45, 0.58);
        const rear = Math.max(0, -st);
        legsA.parent.position.set(0, 0.55 + Math.max(0, c) * 0.12 * m, s * 0.08 * m);
        legsB.parent.position.set(0, 0.55 + Math.max(0, -c) * 0.12 * m, -s * 0.08 * m);
        legsA.parent.rotation.set(-rear * 0.3, 0, 0);
        legsB.parent.rotation.set(-rear * 0.3, 0, 0);
        const bob = 0.02 * Math.sin(t * 2.5) + Math.abs(s) * 0.04 * m;
        head.position.set(0, 0.54 + bob + rear * 0.22, 0.28 + Math.max(0, st) * 0.12);
        head.rotation.set(-rear * 0.6 + Math.max(0, st) * 0.4, 0.1 * Math.sin(t * 1.1) * (1 - m), 0);
        abdomen.position.set(0, 0.66 + bob * 1.4 - rear * 0.05, -0.32);
        abdomen.rotation.set(rear * 0.25 + 0.04 * Math.sin(t * 2.5 - 1), 0, s * 0.05 * m);
        squash(abdomen, 0.04 * Math.sin(t * 2.5) - Math.max(0, st) * 0.12);
        eyesP.scale.setScalar(1 + rear * 0.25);
    }, {height: 1.3, mini: v});
}

function beetle(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'beetle' + v;
    const C = v ? {main: 0x3a2a4a, light: 0x8a6ab0, dark: 0x1a1222, horn: 0xffc23a} : {main: P.beetle, light: P.beetleLight, dark: P.beetleDark, horn: P.horn};
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.6, 10, 4, 0, TAU, PI / 2, PI / 2), C.dark, {s: [0.95, 0.5, 1.1], grad: 0});
        k.add(SPH(0.74, 12, 5, 0, TAU, 0, PI / 2), (x, y, z, nx, ny) => {
            const ax = Math.abs(x);
            if (ax < 0.05 && ny > 0.2) return C.dark;
            return ax > 0.22 && ax < 0.4 && ny > 0.55 && z < 0.4 ? C.light : C.main;
        }, {s: [0.95, 0.75, 1.15], p: [0, 0, -0.05], grad: 0.3, vary: 0.02});
        k.add(SPH(0.4, 8, 4, 0, TAU, 0, PI / 2), C.main, {s: [1.1, 0.7, 0.7], p: [0, 0.02, 0.62], grad: 0.25});
        return k.build();
    }), M.toon, 0, 0.36, -0.08);
    const head = part(body, 'head', geo(K + '.head', () => {
        const k = kit();
        k.add(SPH(0.32, 8, 6), C.dark, {s: [1.1, 0.8, 0.9], p: [0, 0, 0.1]});
        if (v) for (const sx of [1, -1]) {
            // stag mandibles
            horn(k, [sx * 0.16, 0.02, 0.3], [sx * 0.55, 0.25, 1], 0.85, 0.08, 0.28, [0, -sx, 0], C.horn, C.horn, 3);
            spikeAt(k, [sx * 0.36, 0.12, 0.62], [-sx, 0.3, 0.3], 0.035, 0.12, C.horn, 3);
        } else {
            horn(k, [0, 0.1, 0.28], [0, 0.9, 1], 1.05, 0.13, 0.5, [-1, 0, 0], C.horn, 0xfff0a0, 3);
            for (const sx of [1, -1]) spikeAt(k, [sx * 0.15, -0.04, 0.34], [sx * 0.3, 0, 1], 0.04, 0.14, C.dark, 3);
        }
        eyes(k, 0.2, 0.1, 0.3, 0.09, {dir: [0.3, 0.5, 1], brow: 0.6, browY: 0.9});
        return k.build();
    }), M.toon, 0, 0.02, 0.62);
    const legs = (name, sides) => part(pivot(base, 0, 0, 0), name, geo(K + '.' + name, () => {
        const k = kit();
        sides.forEach((sx, i) => {
            const z = [0.32, 0, -0.32][i], dz = [0.22, 0, -0.2][i];
            limb(k, [[sx * 0.45, 0.32, z], [sx * 0.75, 0.4, z + dz], [sx * 0.85, 0.0, z + dz * 1.4]], 0.07, 0.035, C.dark, 4);
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1, 1]), legsB = legs('legsB', [-1, 1, -1]);
    return finish(kind, sc, a => {
        react(base, a, {flip: PI});
        const t = a.t, m = a.move, w = t * TAU * (2.6 + a.attack * 2), s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.5, 0.6);
        const crouch = Math.max(0, -st);
        legsA.parent.position.set(0, Math.max(0, c) * 0.12 * m, s * 0.15 * m);
        legsB.parent.position.set(0, Math.max(0, -c) * 0.12 * m, -s * 0.15 * m);
        body.position.set(0, 0.36 + Math.abs(s) * 0.03 * m - crouch * 0.08 + 0.012 * Math.sin(t * 2.6), -0.08 - crouch * 0.1 + Math.max(0, st) * 0.25);
        body.rotation.set(crouch * 0.12 - Math.max(0, st) * 0.1, s * 0.08 * m + crouch * 0.12 * Math.sin(t * 30), s * 0.05 * m);
        head.rotation.set(crouch * 0.45 - Math.max(0, st) * 0.25 + 0.04 * Math.sin(t * 2.6 - 0.5), 0.15 * Math.sin(t * 0.9) * (1 - m), 0);
    }, {height: 1.3, mini: v});
}

function moth(kind, v) {
    const sc = scaffold(kind), {base, part} = sc;
    const K = 'moth' + v;
    const C = v ? {wing: 0xa8eab8, edge: 0x3a8a5a, spot: 0xffd04a, fuzz: 0xf4fff0, eye: 0xd01a3a, body: 0xd8f0d8} :
        {wing: P.moth, edge: P.mothDark, spot: P.mothSpot, fuzz: P.mothFuzz, eye: P.ink, body: 0xd8c8b0};
    const RINGC = v ? 0x6a3a1a : 0x3a2050;
    const H = 1.35;
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.26, 8, 6), C.body, {p: [0, 0, -0.38], s: [0.85, 0.8, 1.5]});
        k.add(ICO(0.3, 1), C.fuzz, {p: [0, 0.04, 0.05], s: [1.1, 1, 1], jit: 0.12, grad: 0.15});
        k.add(SPH(0.22, 8, 6), C.body, {p: [0, 0.06, 0.34]});
        eyes(k, 0.14, 0.12, 0.42, 0.11, {white: false, iris: C.eye, pupil: 1, dir: [0.4, 0.4, 1]});
        for (const sx of [1, -1]) {
            k.add(BOX(0.14, 0.04, 0.04), P.ink, {p: [sx * 0.1, 0.25, 0.48], r: [-0.4, 0, sx * 0.5], grad: 0, vary: 0});
            // feathery antennae
            const a0 = [sx * 0.06, 0.24, 0.44], a1 = [sx * 0.22, 0.5, 0.6], a2 = [sx * 0.4, 0.62, 0.58];
            limb(k, [a0, a1, a2], 0.025, 0.02, 0xa07a50, 3);
            for (let i = 1; i <= 4; i++) {
                const u = i / 5, p = [a0[0] + (a2[0] - a0[0]) * u, a0[1] + (a2[1] - a0[1]) * u + 0.05, a0[2] + (a2[2] - a0[2]) * u];
                spikeAt(k, p, [sx * 0.3, 0.3, 1], 0.02, 0.1, 0xc8a070, 3, 0);
            }
        }
        return k.build();
    }), M.toon, 0, H, 0);
    const wing = side => () => {
        const k = kit();
        const fore = [[0, 0.1], [0.4, 0.32], [0.95, 0.38], [1.18, 0.15], [1.0, -0.12], [0.4, -0.1], [0, -0.02]];
        const hind = [[0, -0.05], [0.3, -0.12], [0.8, -0.2], [0.85, -0.5], [0.55, -0.7], [0.2, -0.5], [0, -0.25]];
        wingShape(k, fore.map(([x, z]) => [x * side, -z]), (x, y, z) => (Math.abs(x) > 0.75 ? C.edge : C.wing));
        wingShape(k, hind.map(([x, z]) => [x * side, -z]), (x, y, z) => (z < -0.45 ? C.edge : C.wing), {p: [0, -0.02, 0]});
        // the luna moth's long trailing tails
        if (v) wingShape(k, [[0.45, -0.55], [0.62, -0.6], [0.5, -1.2], [0.42, -1.35], [0.38, -1.0]].map(([x, z]) => [x * side, -z]), C.edge, {p: [0, -0.03, 0]});
        // eye spots that stare back
        for (const [x, z, r] of [[0.7, 0.13, 0.15], [0.5, -0.38, 0.11]]) {
            k.add(DISC(r, 9), RINGC, {r: [-PI / 2, 0, 0], p: [side * x, 0.012, z], grad: 0, vary: 0, two: true});
            k.add(DISC(r * 0.7, 9), C.spot, {r: [-PI / 2, 0, 0], p: [side * x, 0.02, z], grad: 0, vary: 0, two: true});
            k.add(DISC(r * 0.28, 6), 0x1a1020, {r: [-PI / 2, 0, 0], p: [side * x, 0.026, z], grad: 0, vary: 0, two: true});
        }
        return k.build();
    };
    const wingL = part(body, 'wingL', geo(K + '.wingL', wing(1)), M.toon, 0.12, 0.12, 0.05);
    const wingR = part(body, 'wingR', geo(K + '.wingR', wing(-1)), M.toon, -0.12, 0.12, 0.05);
    const dust = part(base, 'dust', geo(K + '.dust', () => {
        const k = kit();
        for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; k.add(OCT(0.06), v ? 0xffa0a0 : 0xe8d8ff, {p: [Math.sin(a) * 0.9, (i % 2) * 0.2 - 0.1, Math.cos(a) * 0.9], grad: 0, vary: 0}); }
        return k.build();
    }), M.glow, 0, H, 0);
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, d = a.dying;
        const st = strike(a.attack, 0.4, 0.55), spread = Math.max(0, -st);
        const rate = 7 + 3 * m + spread * 5, ph = t * rate;
        const f = Math.sin(ph) * (d > 0 ? 1 - d : 1);
        const y = H + 0.12 * Math.sin(ph - 0.6) + 0.08 * Math.sin(t * 1.3) - d * 0.9;
        body.position.set(0.08 * Math.sin(t * 0.9), y, 0);
        body.rotation.set(0.12 * m - 0.1 * Math.sin(ph), 0, 0.08 * Math.sin(t * 1.1));
        wingL.rotation.set(0, 0.1 * Math.cos(ph), 0.15 + 0.7 * f - spread * 0.3);
        wingR.rotation.set(0, -0.1 * Math.cos(ph), -0.15 - 0.7 * f + spread * 0.3);
        dust.position.y = y;
        dust.rotation.set(0, t * 1.5, 0);
        dust.scale.setScalar((0.8 + spread * 0.5 + 0.1 * Math.sin(t * 4)) * (1 - d));
    }, {height: 2.1, flyer: true, mini: v});
}

function mole(kind, v) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const K = 'mole' + v;
    const C = v ? {main: 0x4a3a32, dark: 0x2a201c, nose: 0xff7a8a, claw: 0xfff0e0} : {main: P.mole, dark: P.moleDark, nose: P.moleNose, claw: P.moleClaw};
    const dig = pivot(base);                     // sinks while burrowed
    const body = part(dig, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.6, 10, 8), (x, y, z, nx, ny, nz) => (ny < -0.3 && nz > 0 ? 0x8a8494 : C.main), {s: [1, 0.95, 1.1], jit: 0.04, grad: 0.3});
        return k.build();
    }), M.toon, 0, 0.58, -0.1);
    const head = part(body, 'head', geo(K + '.head', () => {
        const k = kit();
        k.add(SPH(0.38, 9, 6), (x, y, z, nx, ny, nz) => (nz > 0.5 ? 0x8e8a9c : C.main), {s: [1, 0.85, 1.05], jit: 0.03});
        // star nose: a ring of pink fingers round a button
        k.add(SPH(0.13, 6, 4), C.nose, {p: [0, -0.02, 0.44]});
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; spikeAt(k, [Math.sin(a) * 0.1, -0.02 + Math.cos(a) * 0.1, 0.44], [Math.sin(a), Math.cos(a), 0.6], 0.045, 0.16, C.nose, 3, 0); }
        // squinty grumpy eyes and buck teeth
        for (const sx of [1, -1]) {
            k.add(SPH(0.05, 5, 3), P.ink, {p: [sx * 0.17, 0.12, 0.31], s: [1.2, 0.6, 0.6], grad: 0, vary: 0});
            k.add(BOX(0.16, 0.045, 0.05), C.dark, {p: [sx * 0.16, 0.2, 0.3], r: [-0.4, 0, sx * 0.5], grad: 0, vary: 0});
        }
        k.add(BOX(0.12, 0.09, 0.03), P.tooth, {p: [0, -0.2, 0.33], r: [0.2, 0, 0], grad: 0});
        if (v) {
            // a miner's helmet
            k.add(SPH(0.36, 10, 4, 0, TAU, 0, PI / 2), 0xe8b030, {p: [0, 0.14, -0.02], s: [1.1, 0.75, 1.1], grad: 0.15});
            k.add(CYL(0.42, 0.42, 0.04, 12), 0xc88a20, {p: [0, 0.14, 0.02], grad: 0});
        }
        return k.build();
    }), M.toon, 0, 0.26, 0.5);
    let lamp = null;
    if (v) lamp = part(head, 'lamp', geo('mole.lamp', () => kit().add(CYL(0.09, 0.07, 0.1, 8), 0xfff6c0, {r: [PI / 2, 0, 0], grad: 0}).build()), M.glow, 0, 0.32, 0.26);
    const claw = side => () => {
        const k = kit();
        stick(k, [0, 0, 0], [side * 0.1, -0.18, 0.12], 0.1, 0.09, C.main, 5);
        k.add(SPH(0.2, 7, 5), C.nose, {p: [side * 0.12, -0.24, 0.18], s: [1, 0.45, 1.1], grad: 0.1});
        for (let i = -2; i <= 2; i++) spikeAt(k, [side * 0.12 + i * 0.07, -0.26, 0.32], [i * 0.15, -0.3, 1], 0.035, 0.16, C.claw, 4, 0);
        return k.build();
    };
    const clawL = part(body, 'clawL', geo(K + '.clawL', claw(1)), M.toon, 0.5, -0.12, 0.25);
    const clawR = part(body, 'clawR', geo(K + '.clawR', claw(-1)), M.toon, -0.5, -0.12, 0.25);
    const feet = part(dig, 'feet', geo(K + '.feet', () => {
        const k = kit();
        for (const sx of [1, -1]) k.add(SPH(0.14, 6, 3), C.nose, {p: [sx * 0.32, 0.05, -0.35], s: [1, 0.45, 1.4], grad: 0});
        k.add(CONE(0.05, 0.25, 4), C.nose, {p: [0, 0.25, -0.72], r: [-2.2, 0, 0]});
        return k.build();
    }));
    const mound = part(base, 'mound', geo(K + '.mound', () => {
        const k = kit();
        k.add(SPH(0.75, 10, 4, 0, TAU, 0, PI / 2), C.dark === 0x2a201c ? P.dirtDark : P.dirt, {s: [1, 0.45, 1], jit: 0.12, seed: 4, grad: 0.4});
        for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + 0.3; k.add(DOD(0.12), P.dirtDark, {p: [Math.sin(a) * 0.8, 0.04, Math.cos(a) * 0.8], jit: 0.1}); }
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, w = t * TAU * 2.6, s = Math.sin(w);
        const st = strike(a.attack, 0.5, 0.62);
        const under = a.under;
        dig.position.y = -1.35 * smooth(under);
        mound.visible = under > 0.02;
        mound.scale.set(0.4 + under * 0.6, (0.2 + under * 0.8) * (1 + 0.08 * Math.sin(t * 9) * under), 0.4 + under * 0.6);
        body.position.set(0, 0.58 + Math.abs(s) * 0.05 * m, -0.1);
        body.rotation.set(0.06 * m - Math.max(0, -st) * 0.2 + Math.max(0, st) * 0.25, 0, s * 0.1 * m);
        squash(body, 0.03 * Math.sin(t * 2.4) - Math.abs(s) * 0.04 * m);
        head.rotation.set(Math.max(0, st) * 0.2, 0.12 * Math.sin(t * 1.3) * (1 - m), 0);
        // throws with the right claw, digs with both while walking
        const wind = Math.max(0, -st), thr = Math.max(0, st);
        clawL.rotation.set(-s * 0.7 * m - wind * 0.3, 0, 0.2);
        clawR.rotation.set(s * 0.7 * m - wind * 2.2 + thr * 1.2, 0, -0.2 - wind * 0.3);
        feet.position.z = 0.04 * s * m;
        if (lamp) lamp.scale.setScalar(1 + 0.08 * Math.sin(t * 6));
    }, {height: 1.5, mini: v});
}

function thistle(kind, v) {
    const sc = scaffold(kind), {base, part} = sc;
    const K = 'thistle' + v;
    const C = v ? {leaf: 0x3a6a3a, dark: 0x22441e, flower: 0xe02a5a, light: 0xff8ab0, bulb: 0x4a7a32} :
        {leaf: P.thistle, dark: P.thistleDark, flower: P.thistleFlower, light: P.thistleLight, bulb: 0x6aa83e};
    const leaves = part(base, 'leaves', geo(K + '.leaves', () => {
        const k = kit();
        if (v) {
            // a knot of bramble canes round its root, thorned and berried
            for (let i = 0; i < 7; i++) {
                const a0 = i / 7 * TAU, a1 = a0 + 1.4, r0 = 0.35, r1 = 0.85;
                const pts = [[Math.sin(a0) * r0, 0.1, Math.cos(a0) * r0], [Math.sin(a0 + 0.7) * r1, 0.35, Math.cos(a0 + 0.7) * r1], [Math.sin(a1) * (r1 + 0.1), 0.05, Math.cos(a1) * (r1 + 0.1)]];
                limb(k, pts, 0.07, 0.04, i % 2 ? 0x5a2a3a : 0x3a4a22, 4);
                spikeAt(k, pts[1], [Math.sin(a0 + 0.7), 0.6, Math.cos(a0 + 0.7)], 0.035, 0.16, P.thorn, 3, 0);
                k.add(ICO(0.07, 0), i % 2 ? 0x2a1438 : 0xd02a3a, {p: [pts[2][0], 0.12, pts[2][2]], grad: 0});
            }
            return k.build();
        }
        for (let i = 0; i < 6; i++) {
            const a = i / 6 * TAU + 0.25;
            const pts = [[0, -0.08], [0.3, -0.14], [0.42, -0.02], [0.6, -0.12], [0.78, 0.0], [0.6, 0.1], [0.44, 0.04], [0.3, 0.14], [0, 0.08]];
            k.add(FLAT(pts), i % 2 ? C.leaf : C.dark, {r: [-PI / 2 + 0.35, a, 0], order: 'YXZ', p: [0, 0.06, 0], grad: 0, vary: 0.06, two: true});
            spikeAt(k, [Math.cos(a) * 0.62, 0.22, -Math.sin(a) * 0.62], [Math.cos(a), 0.4, -Math.sin(a)], 0.03, 0.14, P.thorn, 3, 0);
        }
        return k.build();
    }));
    const stem = part(base, 'stem', geo(K + '.stem', () => {
        const k = kit();
        stick(k, [0, 0, 0], [0, 0.6, 0], 0.13, 0.1, C.dark, 6);
        for (const sx of [1, -1]) {
            const pts = [[0, 0], [0.2, 0.06], [0.36, -0.02], [0.5, 0.1], [0.34, 0.14], [0.18, 0.12]];
            k.add(FLAT(pts), C.leaf, {r: [0, 0, sx > 0 ? 0.5 : PI - 0.5], p: [0, 0.3, 0], grad: 0, two: true});
        }
        return k.build();
    }));
    const bulb = part(base, 'bulb', geo(K + '.bulb', () => {
        const k = kit();
        k.add(SPH(0.38, 10, 8), (x, y, z) => (Math.round(Math.atan2(x, z) * 3 + y * 8) % 2 ? C.bulb : C.leaf), {s: [1, 0.95, 1], jit: 0.03, grad: 0.25});
        for (let i = 0; i < (v ? 14 : 10); i++) {
            const d = fibo(v ? 14 : 10, i);
            if (d[1] > 0.6) continue;
            spikeAt(k, [d[0] * 0.36, d[1] * 0.34, d[2] * 0.36], d, 0.04, 0.2, P.thorn, 3, 0);
        }
        eyes(k, 0.14, 0.06, 0.32, 0.1, {dir: [0, 0.45, 1], brow: 0.65, white: v ? 0xffe060 : P.eye, iris: v ? 0xb01010 : P.pupil});
        // a jagged grin
        for (let i = -2; i <= 2; i++) spikeAt(k, [i * 0.05, -0.12, 0.35], [0, i % 2 ? 1 : -1, 0.3], 0.03, 0.06, P.ink, 3, 0);
        k.add(BOX(0.24, 0.03, 0.02), P.ink, {p: [0, -0.12, 0.34], grad: 0});
        return k.build();
    }), M.toon, 0, 0.8, 0);
    const crown = part(bulb, 'crown', geo(K + '.crown', () => {
        const k = kit();
        for (let i = 0; i < 16; i++) {
            const d = fibo(32, i);
            spikeAt(k, [d[0] * 0.12, 0, d[2] * 0.12], [d[0] * 1.2, 1, d[2] * 1.2], 0.05, 0.3 + 0.1 * hash(i, 3, 1), i % 3 ? C.flower : C.light, 3, 0.1);
        }
        k.add(SPH(0.2, 8, 4, 0, TAU, 0, PI / 2), C.flower, {s: [1, 0.5, 1], grad: 0});
        return k.build();
    }), M.toon, 0, 0.28, -0.02);
    return finish(kind, sc, a => {
        react(base, a, {heavy: 1.4});
        const t = a.t;
        const st = strike(a.attack, 0.55, 0.62);
        const swell = Math.max(0, -st), burst = Math.max(0, st);
        const sway = Math.sin(t * 1.6) * 0.08;
        stem.rotation.set(0, 0, sway * 0.6);
        bulb.position.set(Math.sin(sway * 0.6) * 0.6, 0.8 - swell * 0.06, 0);
        bulb.rotation.set(0.1 * Math.sin(t * 1.1), 0.25 * Math.sin(t * 0.7), sway);
        bulb.scale.setScalar(1 + swell * 0.22 - burst * 0.1);
        crown.scale.set(1 - swell * 0.4 + burst * 0.6, 1 - swell * 0.2 + burst * 0.3, 1 - swell * 0.4 + burst * 0.6);
        leaves.rotation.y = 0.05 * Math.sin(t * 0.8);
        leaves.scale.set(1 + burst * 0.1, 1 - swell * 0.3, 1 + burst * 0.1);
    }, {height: 1.5, mini: v});
}

function firefly(kind, v) {
    const sc = scaffold(kind), {base, part} = sc;
    const K = 'firefly' + v;
    const C = v ? {body: 0x3a1a1a, glow: P.fireflyWarm, head: 0xd04a2a} : {body: P.firefly, glow: P.fireflyGlow, head: 0xe85a3a};
    const H = 1.2;
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.3, 8, 6), C.body, {p: [0, 0, 0.05], s: [1, 0.85, 1.1]});
        k.add(SPH(0.28, 8, 6), C.head, {p: [0, 0.06, 0.42], s: [1, 0.9, 0.9], grad: 0.15});
        eyes(k, 0.13, 0.13, 0.6, 0.11, {dir: [0, 0.4, 1], brow: 0.6, browY: 0.85});
        for (const sx of [1, -1]) {
            limb(k, [[sx * 0.08, 0.28, 0.5], [sx * 0.2, 0.55, 0.6], [sx * 0.34, 0.62, 0.78]], 0.025, 0.02, P.ink, 3);
            k.add(ICO(0.045, 0), C.glow, {p: [sx * 0.34, 0.62, 0.8], grad: 0});
        }
        if (v) crownGeo(k, [0, 0.3, 0.42], 0.13, 0.2);
        return k.build();
    }), M.toon, 0, H, 0);
    const glow = part(body, 'glow', geo(K + '.glow', () => {
        const k = kit();
        k.add(SPH(0.32, 9, 6), (x, y, z) => (z > -0.06 ? 0xfffbe0 : C.glow), {p: [0, 0, -0.3], s: [1, 0.9, 1.3], grad: -0.3, vary: 0});
        return k.build();
    }), M.glow, 0, -0.04, -0.12);
    const wing = side => () => {
        const k = kit();
        const pts = [[0, 0.05], [0.3, 0.1], [0.62, 0.0], [0.55, -0.16], [0.2, -0.14]];
        wingShape(k, pts.map(([x, z]) => [x * side, -z]), 0xdff0ff);
        return k.build();
    };
    const wingL = part(body, 'wingL', geo('firefly.wingL', wing(1)), M.toon, 0.12, 0.22, -0.05);
    const wingR = part(body, 'wingR', geo('firefly.wingR', wing(-1)), M.toon, -0.12, 0.22, -0.05);
    return finish(kind, sc, a => {
        react(base, a, {});
        const t = a.t, m = a.move, d = a.dying;
        const st = strike(a.attack, 0.4, 0.55);
        body.position.set(0.1 * Math.sin(t * 2.7), H + 0.14 * Math.sin(t * 3.3) - d * 0.7, Math.max(0, st) * 0.2);
        body.rotation.set(0.2 * m + st * 0.3, 0, 0.15 * Math.sin(t * 2.1));
        const pulse = 0.85 + 0.2 * Math.sin(t * 5) + Math.max(0, -st) * 0.5;
        glow.scale.setScalar(pulse * (1 - d * 0.6));
        const f = Math.sin(t * 40) * (1 - d);
        wingL.rotation.set(0, 0.3, 0.4 + 0.6 * f);
        wingR.rotation.set(0, -0.3, -0.4 - 0.6 * f);
    }, {height: 2.0, flyer: true, mini: v});
}

// ---------- chapter bosses

// A little gold crown (base ring with points and gems), centred at its base.
function crownGeo(k, p, r, h, o = {}) {
    k.add(CYL(r, r * 0.92, h * 0.45, 8, true), P.gold, {p: [p[0], p[1] + h * 0.22, p[2]], r: o.r || Z3, grad: 0.15});
    for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU;
        k.add(CONE(r * 0.32, h * 0.7, 4), P.gold, {p: [p[0] + Math.sin(a) * r * 0.92, p[1] + h * 0.75, p[2] + Math.cos(a) * r * 0.92], grad: 0});
        k.add(OCT(r * 0.17), i % 2 ? P.gem : P.ruby, {p: [p[0] + Math.sin(a) * r * 1.0, p[1] + h * 0.22, p[2] + Math.cos(a) * r * 1.0], grad: 0});
    }
    return k;
}

function snailqueen(kind) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const C = {body: 0xb8d048, light: 0xe8f0a0, shell: 0xb8327a, dark: 0x6a1446, stripe: 0xffc94a};
    const foot = part(base, 'foot', geo('queen.foot', () => {
        const k = kit();
        k.add(SPH(0.55, 12, 6), (x, y, z, nx, ny) => (ny < -0.3 ? C.light : C.body), {p: [0, 0.2, -0.05], s: [0.95, 0.4, 1.6], jit: 0.03, grad: 0.3});
        // a frilly royal hem
        for (let i = 0; i < 14; i++) {
            const a = i / 14 * TAU;
            k.add(SPH(0.14, 5, 3), i % 2 ? 0xff9ad0 : 0xffd0ea, {p: [Math.sin(a) * 0.5, 0.12, Math.cos(a) * 0.85 - 0.05], s: [1, 0.35, 1], r: [0, a, 0], grad: 0});
        }
        return k.build();
    }));
    const shell = part(base, 'shell', geo('queen.shell', () => {
        const k = kit();
        // a towering coil: rings shrink as they climb, gold spines on each turn
        const turns = [[0.62, 0.55, 0.2], [0.48, 0.92, 0.17], [0.34, 1.22, 0.14], [0.2, 1.45, 0.1]];
        turns.forEach(([R, y, r], i) => {
            k.add(TOR(R, r * 1.4, 5, 14), (x, yy, z, nx, ny) => (ny > 0.5 ? C.stripe : i % 2 ? C.shell : 0xd04a90), {p: [0, y, -0.32], r: [PI / 2, 0, 0], s: [1, 1, 1.25], grad: 0.15});
            k.add(SPH(R + r * 0.4, 10, 5), C.shell, {p: [0, y - 0.04, -0.32], s: [1, 0.45, 1], grad: 0.2});
            for (let j = 0; j < 6; j++) {
                const a = j / 6 * TAU + i * 0.5;
                spikeAt(k, [Math.sin(a) * (R + r), y + 0.05, -0.32 + Math.cos(a) * (R + r)], [Math.sin(a), 0.5, Math.cos(a)], 0.07, 0.24 - i * 0.03, P.gold, 4, 0);
            }
        });
        spikeAt(k, [0, 1.52, -0.32], [0, 1, 0], 0.12, 0.38, P.gold, 5);
        return k.build();
    }));
    const head = part(pivot(base, 0, 0.3, 0.72), 'head', geo('queen.head', () => {
        const k = kit();
        k.add(SPH(0.36, 9, 7), C.body, {p: [0, 0.16, 0.1], s: [1, 1.1, 0.95], grad: 0.2});
        for (const sx of [1, -1]) {
            stick(k, [sx * 0.12, 0.38, 0.14], [sx * 0.28, 0.82, 0.24], 0.07, 0.05, C.body, 5);
            stick(k, [sx * 0.16, 0.05, 0.36], [sx * 0.28, 0.0, 0.55], 0.05, 0.03, C.body, 4);
        }
        eyes(k, 0.29, 0.88, 0.26, 0.15, {dir: [0, 0.5, 1], brow: 0.5, browY: 0.85, white: 0xfff2a0, iris: 0x8a1040});
        k.add(SPH(0.12, 6, 4, 0, TAU, PI / 2, PI / 2), P.mouth, {p: [0, 0.06, 0.4], s: [1.4, 0.7, 0.5], r: [-0.3, 0, 0], grad: 0});
        k.add(SPH(0.1, 6, 3), P.blush, {p: [0.24, 0.08, 0.35], s: [1, 0.5, 0.4], grad: 0});
        k.add(SPH(0.1, 6, 3), P.blush, {p: [-0.24, 0.08, 0.35], s: [1, 0.5, 0.4], grad: 0});
        return k.build();
    }));
    const crown = part(head, 'crown', geo('queen.crown', () => crownGeo(kit(), [0, 0, 0], 0.22, 0.34).build()), M.toon, 0, 0.42, 0.06);
    head.parent.scale.setScalar(1.3);
    return finish(kind, sc, a => {
        react(base, a, {heavy: 2});
        const t = a.t, m = a.move, w = t * TAU * 1.0, s = Math.sin(w);
        const st = strike(a.attack, 0.5, 0.62);
        foot.scale.set(1 - 0.03 * s * m, 1 + 0.05 * s * m, 1 + 0.07 * s * m);
        shell.position.set(0, 0.03 * Math.sin(w - 0.8) * m + 0.015 * Math.sin(t * 1.6) - Math.max(0, -st) * 0.08, -0.04 * s * m);
        shell.rotation.set(0.05 * Math.sin(w - 1.2) * m - Math.max(0, -st) * 0.12, Math.max(0, st) * 0.2, 0.04 * Math.sin(t * 1.3));
        const hp = head.parent;
        hp.position.set(0, 0.3 + Math.max(0, -st) * 0.2, 0.7 + 0.06 * s * m + Math.max(0, st) * 0.15);
        hp.rotation.set(st * 0.45 + 0.05 * Math.sin(t * 2), 0.1 * Math.sin(t * 0.8) * (1 - m), 0);
        const puff = Math.max(0, -st) * 0.2;
        head.scale.set(1 + puff, 1 + puff * 0.5, 1 + puff);
        crown.rotation.set(0.1 * Math.sin(t * 2 - 1), 0, 0.12 + 0.06 * Math.sin(t * 1.7));
    }, {height: 2.0, boss: true});
}

function toadking(kind) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const C = {main: 0x6a8a2a, dark: 0x3a5418, belly: 0xf4e08a, wart: 0xc8602a, sac: 0xffb0c0};
    const body = part(base, 'body', geo('king.body', () => {
        const k = kit();
        k.add(SPH(0.72, 12, 8), (x, y, z, nx, ny, nz) => (ny < -0.15 && nz > -0.1 ? C.belly : C.main), {p: [0, 0, -0.05], s: [1.2, 0.8, 1.05], jit: 0.03, grad: 0.3});
        k.add(TOR(0.6, 0.035, 3, 12, PI * 0.8), C.dark, {p: [0, -0.06, 0.14], r: [PI / 2, 0, PI * 0.1], s: [1.2, 1, 1], grad: 0});
        for (const sx of [1, -1]) k.add(SPH(0.24, 7, 5), C.main, {p: [sx * 0.33, 0.42, 0.4], grad: 0.1});
        eyes(k, 0.33, 0.5, 0.52, 0.16, {white: 0xffe24a, iris: P.ink, slit: true, pupil: 0.5, dir: [0.2, 0.6, 1], brow: 0.45, browY: 0.8, browC: C.dark});
        const warts = [[0.4, 0.42, -0.3], [-0.45, 0.38, -0.2], [0.12, 0.52, -0.45], [-0.2, 0.52, -0.05], [0.55, 0.2, 0.05], [-0.6, 0.15, -0.45], [0.28, 0.32, -0.7], [-0.3, 0.3, -0.7]];
        for (const [x, y, z] of warts) k.add(OCT(0.09), C.wart, {p: [x, y, z], s: [1, 0.6, 1], grad: 0});
        // a beard of whiskery barbels for gravitas
        for (const sx of [-1, 0, 1]) stick(k, [sx * 0.12, -0.3, 0.6], [sx * 0.16, -0.48, 0.66], 0.035, 0.015, C.dark, 3);
        return k.build();
    }), M.toon, 0, 0.55, 0);
    const sac = part(body, 'sac', geo('king.sac', () => kit().add(SPH(0.33, 8, 6), C.sac, {s: [1.2, 0.8, 0.9], grad: 0.15}).build()), M.toon, 0, -0.28, 0.5);
    const crown = part(body, 'crown', geo('king.crown', () => crownGeo(kit(), [0, 0, 0], 0.27, 0.36).build()), M.toon, 0, 0.55, 0.05);
    const cape = part(body, 'cape', geo('king.cape', () => {
        const k = kit();
        // a royal cape over the back with an ermine collar
        k.add(SPH(0.8, 12, 6, PI * 1.08, PI * 0.84, 0.55, 1.3), (x, y, z, nx, ny) => (y < -0.38 ? P.gold : P.royal), {p: [0, -0.02, -0.1], s: [1.28, 0.95, 1.15], grad: 0.2, two: true});
        k.add(TOR(0.66, 0.1, 4, 14, PI), 0xfff6ec, {p: [0, 0.38, -0.12], r: [PI / 2, 0, PI], s: [1.1, 0.72, 1], grad: 0});
        for (const [x, z] of [[0.4, -0.5], [-0.35, -0.55], [0, -0.62]]) k.add(OCT(0.04), P.ink, {p: [x, 0.44, z], grad: 0});
        return k.build();
    }));
    const legsBack = part(pivot(base, 0, 0.32, -0.4), 'legsBack', geo('king.legsB', () => {
        const k = kit();
        for (const sx of [1, -1]) {
            k.add(SPH(0.33, 7, 5), C.main, {p: [sx * 0.68, 0, 0.05], s: [0.7, 0.75, 1.15], grad: 0.25});
            k.add(SPH(0.22, 6, 3), C.dark, {p: [sx * 0.74, -0.28, 0.4], s: [1.2, 0.35, 1.4], grad: 0});
        }
        return k.build();
    }));
    const legsFront = part(pivot(base, 0, 0.34, 0.5), 'legsFront', geo('king.legsF', () => {
        const k = kit();
        stick(k, [0.4, 0.05, 0], [0.5, -0.27, 0.14], 0.1, 0.08, C.main, 5);
        k.add(SPH(0.14, 6, 3), C.dark, {p: [0.52, -0.32, 0.2], s: [1.2, 0.35, 1.2], grad: 0});
        // the right hand grips a cattail sceptre
        stick(k, [-0.4, 0.05, 0], [-0.55, 0.0, 0.22], 0.1, 0.08, C.main, 5);
        k.add(SPH(0.11, 6, 4), C.main, {p: [-0.56, 0.0, 0.26]});
        stick(k, [-0.58, -0.32, 0.26], [-0.6, 0.85, 0.3], 0.035, 0.03, 0x6a8a2a, 5);
        k.add(CYL(0.08, 0.08, 0.34, 6), 0x7a4a24, {p: [-0.6, 0.98, 0.3], grad: 0.2});
        spikeAt(k, [-0.6, 1.15, 0.3], [0, 1, 0], 0.025, 0.14, 0x6a8a2a, 3, 0);
        return k.build();
    }));
    return finish(kind, sc, a => {
        react(base, a, {heavy: 2});
        const t = a.t, m = a.move, u = (t * 1.1) % 1;
        let hop = 0, sq = 0.03 * Math.sin(t * 1.8), pitch = 0, stretch = 0;
        if (m > 0) {
            if (u < 0.25) sq -= 0.22 * smooth(u / 0.25) * m;
            else if (u < 0.7) { const q = (u - 0.25) / 0.45; hop = Math.sin(q * PI) * 0.45 * m; sq += 0.18 * Math.cos(q * PI) * m; pitch = -0.2 * Math.cos(q * PI) * m; stretch = Math.sin(q * PI) * m; }
            else { const q = (u - 0.7) / 0.3; sq -= 0.22 * (1 - q) * Math.cos(q * 6) * m; }
        }
        const st = strike(a.attack, 0.55, 0.65), inflate = Math.max(0, -st);
        sq -= inflate * 0.1 - Math.max(0, st) * 0.15;
        body.position.set(0, 0.55 + hop, 0);
        body.rotation.set(pitch - inflate * 0.1, 0, 0);
        squash(body, sq, 1 + inflate * 0.07);
        const gulp = 0.9 + 0.1 * Math.sin(t * 2.6) + inflate * 1.2 - Math.max(0, st) * 0.4;
        sac.scale.set(gulp, gulp * 0.9, gulp);
        crown.rotation.set(-pitch * 0.5 + 0.06 * Math.sin(t * 2.2), 0, 0.15 + 0.05 * Math.sin(t * 1.4) + hop * 0.2);
        cape.rotation.set(-stretch * 0.25 - 0.04 * Math.sin(t * 2.1 - 1), 0, 0);
        legsBack.parent.position.set(0, 0.32 + hop * 0.6, -0.4 - stretch * 0.25);
        legsBack.parent.rotation.set(stretch * 0.9, 0, 0);
        legsFront.parent.position.set(0, 0.34 + hop * 0.85, 0.5);
        legsFront.parent.rotation.set(-stretch * 0.5 - Math.max(0, st) * 0.4 + inflate * 0.2, 0, 0);
    }, {height: 2.0, boss: true});
}

function spidermatron(kind) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const C = {main: 0x4a2a6a, dark: 0x24143a, mark: 0xff4a8a, egg: 0xfff0d8, hair: 0x8a5ab0};
    const abdomen = part(base, 'abdomen', geo('matron.abd', () => {
        const k = kit();
        k.add(SPH(0.62, 12, 8), (x, y, z, nx, ny) => (ny > 0.35 && Math.abs(x) < 0.1 + Math.abs(z + 0.05) * 0.4 && Math.abs(z + 0.05) < 0.45 ? C.mark : ny > 0.1 && hash(x * 30, y * 30, z * 30) < 0.15 ? C.hair : C.main), {p: [0, 0, -0.1], s: [1.05, 0.9, 1.12], jit: 0.04, grad: 0.3});
        // a clutch of eggs riding on her back
        for (const [x, z, r] of [[0.3, -0.35, 0.15], [-0.28, -0.4, 0.14], [0.05, -0.62, 0.13], [0.36, 0.05, 0.12], [-0.38, 0.0, 0.13], [-0.1, -0.15, 0.1]])
            k.add(SPH(r, 6, 4), C.egg, {p: [x, 0.42 + (0.2 - Math.abs(x)) * 0.3 - Math.abs(z + 0.2) * 0.15, z], s: [1, 0.85, 1], grad: 0.15});
        spikeAt(k, [0, -0.15, -0.76], [0, -0.3, -1], 0.08, 0.16, C.dark, 4);
        return k.build();
    }), M.toon, 0, 0.72, -0.38);
    const head = part(base, 'head', geo('matron.head', () => {
        const k = kit();
        k.add(SPH(0.38, 9, 6), C.main, {s: [1.05, 0.85, 1], grad: 0.25});
        for (const sx of [1, -1]) {
            limb(k, [[sx * 0.13, -0.12, 0.28], [sx * 0.15, -0.34, 0.4], [sx * 0.06, -0.44, 0.44]], 0.075, 0.02, C.dark, 4);
            k.add(BOX(0.2, 0.05, 0.05), C.dark, {p: [sx * 0.14, 0.3, 0.3], r: [-0.4, 0, sx * 0.45], grad: 0, vary: 0});
        }
        // a lace collar
        for (let i = 0; i < 10; i++) { const a = (i / 9 - 0.5) * 3.2; k.add(SPH(0.09, 5, 3), 0xfff4fa, {p: [Math.sin(a) * 0.36, -0.12, -0.1 + Math.cos(a) * 0.3], s: [1, 0.35, 1.2], r: [0, a, 0], grad: 0}); }
        return k.build();
    }), M.toon, 0, 0.6, 0.3);
    const eyesP = part(head, 'eyes', geo('matron.eyes', () => {
        const k = kit();
        for (const [x, y, z, r] of [[0.12, 0.12, 0.33, 0.09], [-0.12, 0.12, 0.33, 0.09], [0.26, 0.08, 0.25, 0.06], [-0.26, 0.08, 0.25, 0.06],
            [0.06, 0.24, 0.29, 0.05], [-0.06, 0.24, 0.29, 0.05], [0.18, 0.22, 0.24, 0.045], [-0.18, 0.22, 0.24, 0.045]])
            k.add(ICO(r, 0), 0xff4ab0, {p: [x, y, z], grad: 0, vary: 0});
        return k.build();
    }), M.glow);
    const tiara = part(head, 'tiara', geo('matron.tiara', () => {
        const k = kit();
        k.add(TOR(0.22, 0.03, 3, 10, PI), P.gold, {p: [0, 0.26, 0.02], r: [-0.3, 0, 0], grad: 0});
        spikeAt(k, [0, 0.47, 0.02], [0, 1, 0.1], 0.06, 0.16, P.gold, 4, 0);
        k.add(OCT(0.07), P.gem, {p: [0, 0.44, 0.06], grad: 0});
        for (const sx of [1, -1]) spikeAt(k, [sx * 0.16, 0.38, 0.03], [sx * 0.3, 1, 0.1], 0.04, 0.1, P.gold, 4, 0);
        return k.build();
    }));
    const legs = (name, sides) => part(pivot(base, 0, 0.6, 0), name, geo('matron.' + name, () => {
        const k = kit();
        sides.forEach((sx, i) => {
            const z = [0.36, 0.14, -0.1, -0.34][i], dz = [0.5, 0.15, -0.15, -0.48][i];
            const hip = [sx * 0.24, 0, z], knee = [sx * 0.75, 0.48, z + dz * 0.6], foot = [sx * 1.05, -0.6, z + dz];
            limb(k, [hip, knee, foot], 0.08, 0.035, C.dark, 4);
            k.add(ICO(0.07, 0), C.hair, {p: knee, grad: 0});
            k.add(OCT(0.05), C.mark, {p: [(hip[0] + knee[0]) / 2, (hip[1] + knee[1]) / 2 + 0.05, (hip[2] + knee[2]) / 2], grad: 0});
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1, 1, -1]), legsB = legs('legsB', [-1, 1, -1, 1]);
    return finish(kind, sc, a => {
        react(base, a, {flip: PI, heavy: 2});
        const t = a.t, m = a.move, w = t * TAU * 2.2, s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.5, 0.62), rear = Math.max(0, -st);
        legsA.parent.position.set(0, 0.6 + Math.max(0, c) * 0.12 * m, s * 0.08 * m);
        legsB.parent.position.set(0, 0.6 + Math.max(0, -c) * 0.12 * m, -s * 0.08 * m);
        legsA.parent.rotation.set(-rear * 0.3, 0, 0);
        legsB.parent.rotation.set(-rear * 0.3, 0, 0);
        const bob = 0.02 * Math.sin(t * 2) + Math.abs(s) * 0.04 * m;
        head.position.set(0, 0.6 + bob + rear * 0.25, 0.3 + Math.max(0, st) * 0.12);
        head.rotation.set(-rear * 0.55 + Math.max(0, st) * 0.35, 0.1 * Math.sin(t * 0.9) * (1 - m), 0);
        abdomen.position.set(0, 0.72 + bob * 1.4 - rear * 0.05, -0.38);
        abdomen.rotation.set(rear * 0.2 + 0.04 * Math.sin(t * 2 - 1), 0, s * 0.04 * m);
        squash(abdomen, 0.04 * Math.sin(t * 2) - Math.max(0, st) * 0.12);
        eyesP.scale.setScalar(1 + rear * 0.25 + 0.05 * Math.sin(t * 3));
        tiara.rotation.z = 0.05 * Math.sin(t * 1.7);
    }, {height: 1.7, boss: true});
}

function mantis(kind) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const C = {main: 0x6ac83a, light: 0xb4ee6a, dark: 0x3a8a22, eye: 0xffe24a, hat: 0xf0d07a, hatDark: 0xb8903a, blade: 0xe0e8f2, grip: 0xd8402a};
    const abdomen = part(base, 'abdomen', geo('mantis.abd', () => {
        const k = kit();
        k.add(SPH(0.44, 10, 6), (x, y, z) => (Math.sin(z * 12) > 0.6 ? C.dark : C.main), {p: [0, 0.4, -0.6], s: [1, 0.75, 1.65], grad: 0.25});
        // folded wings along the back, like a long green coat
        for (const sx of [1, -1]) k.add(SPH(0.36, 8, 4, 0, TAU, 0, PI / 2), C.light, {p: [sx * 0.15, 0.56, -0.6], s: [0.75, 0.4, 1.9], r: [0.1, 0, sx * 0.25], grad: 0.15});
        return k.build();
    }));
    const thorax = part(pivot(base, 0, 0.5, -0.05), 'thorax', geo('mantis.thorax', () => {
        const k = kit();
        stick(k, [0, 0, 0], [0, 0.75, 0.2], 0.17, 0.12, C.main, 6);
        // a little gardener's apron
        k.add(BOX(0.34, 0.42, 0.04), 0x5a8ac8, {p: [0, 0.32, 0.17], r: [-0.25, 0, 0], grad: 0.1});
        k.add(BOX(0.18, 0.12, 0.05), 0x3a6aa8, {p: [0, 0.22, 0.2], r: [-0.25, 0, 0], grad: 0});
        return k.build();
    }));
    const head = part(pivot(thorax, 0, 0.8, 0.22), 'head', geo('mantis.head', () => {
        const k = kit();
        // a wedge face with big bulging eyes
        k.add(CONE(0.28, 0.42, 3), C.main, {r: [PI, 0, 0], p: [0, 0.0, 0.08], s: [1.3, 1, 0.7], grad: 0.1});
        for (const sx of [1, -1]) {
            k.add(SPH(0.15, 7, 5), C.eye, {p: [sx * 0.28, 0.12, 0.06], grad: 0});
            k.add(SPH(0.06, 5, 3), P.ink, {p: [sx * 0.3, 0.13, 0.2], grad: 0, vary: 0});
            k.add(BOX(0.18, 0.05, 0.05), C.dark, {p: [sx * 0.18, 0.25, 0.14], r: [-0.3, 0, sx * 0.5], grad: 0});
            limb(k, [[sx * 0.06, 0.15, 0.12], [sx * 0.2, 0.5, 0.3], [sx * 0.42, 0.62, 0.5]], 0.02, 0.015, C.dark, 3);
        }
        // a wide straw hat
        k.add(CYL(0.42, 0.46, 0.05, 12), (x, y, z) => ((Math.round(Math.atan2(x, z) * 4) % 2) ? C.hat : C.hatDark), {p: [0, 0.32, -0.06], r: [-0.25, 0, 0], grad: 0, vary: 0.02});
        k.add(CYL(0.19, 0.23, 0.2, 10), C.hat, {p: [0, 0.43, -0.09], r: [-0.25, 0, 0], grad: 0.1});
        k.add(CYL(0.235, 0.235, 0.06, 10, true), C.grip, {p: [0, 0.37, -0.08], r: [-0.25, 0, 0], grad: 0});
        return k.build();
    }));
    // shears: green forearm with a fixed blade; the second blade swings on its own pivot
    const arm = side => () => {
        const k = kit();
        limb(k, [[0, 0, 0], [side * 0.22, -0.3, 0.12], [side * 0.18, -0.2, 0.42]], 0.08, 0.065, C.main, 5);
        k.add(BOX(0.1, 0.1, 0.32), C.grip, {p: [side * 0.18, -0.2, 0.54], grad: 0.1});
        k.add(EXT([[0, 0], [0.09, 0.02], [0.06, 0.6], [0, 0.66]], 0.035), C.blade, {r: [PI / 2, 0, side > 0 ? 0 : PI], p: [side * 0.16, -0.18, 0.7], grad: 0});
        k.add(CYL(0.05, 0.05, 0.14, 6), P.iron, {r: [0, 0, PI / 2], p: [side * 0.18, -0.18, 0.7], grad: 0});
        return k.build();
    };
    const blade = side => () => {
        const k = kit();
        k.add(BOX(0.09, 0.09, 0.28), C.grip, {p: [0, 0, -0.18], grad: 0.1});
        k.add(EXT([[0, 0], [-0.09, 0.02], [-0.06, 0.6], [0, 0.66]], 0.035), C.blade, {r: [PI / 2, 0, side > 0 ? 0 : PI], p: [0, 0.03, 0], grad: 0});
        return k.build();
    };
    const shearL = part(pivot(thorax, 0.16, 0.66, 0.2), 'shearL', geo('mantis.shearL', arm(1)));
    const bladeL = part(pivot(shearL, 0.18, -0.18, 0.7), 'bladeL', geo('mantis.bladeL', blade(1)));
    const shearR = part(pivot(thorax, -0.16, 0.66, 0.2), 'shearR', geo('mantis.shearR', arm(-1)));
    const bladeR = part(pivot(shearR, -0.18, -0.18, 0.7), 'bladeR', geo('mantis.bladeR', blade(-1)));
    shearL.parent.scale.setScalar(1.45); shearR.parent.scale.setScalar(1.45);
    const legs = (name, sides) => part(pivot(base, 0, 0.45, 0), name, geo('mantis.' + name, () => {
        const k = kit();
        sides.forEach((sx, i) => {
            const z = [0.0, -0.45][i], dz = [0.2, -0.25][i];
            limb(k, [[sx * 0.12, 0, z], [sx * 0.6, 0.25, z + dz * 0.5], [sx * 0.85, -0.45, z + dz]], 0.05, 0.03, C.dark, 4);
        });
        return k.build();
    }));
    const legsA = legs('legsA', [1, -1]), legsB = legs('legsB', [-1, 1]);
    return finish(kind, sc, a => {
        react(base, a, {heavy: 2});
        const t = a.t, m = a.move, w = t * TAU * 1.6, s = Math.sin(w), c = Math.cos(w);
        const st = strike(a.attack, 0.45, 0.58), raise = Math.max(0, -st), chop = Math.max(0, st);
        legsA.parent.position.set(0, 0.45 + Math.max(0, c) * 0.1 * m, s * 0.1 * m);
        legsB.parent.position.set(0, 0.45 + Math.max(0, -c) * 0.1 * m, -s * 0.1 * m);
        abdomen.rotation.set(0.03 * Math.sin(t * 1.8), s * 0.05 * m, 0);
        thorax.parent.rotation.set(0.12 * m + 0.05 * Math.sin(t * 1.8) - raise * 0.25 + chop * 0.35, s * 0.06 * m, 0);
        head.parent.rotation.set(-0.1 + raise * 0.2 - chop * 0.2, 0.25 * Math.sin(t * 0.7) * (1 - m), 0.08 * Math.sin(t * 1.3));
        // shears rise open, then snap shut
        const open = 0.15 + 0.1 * Math.sin(t * 3) + raise * 0.6 - chop * 0.4;
        shearL.parent.rotation.set(-0.3 - raise * 1.3 + chop * 0.8, 0.1, 0.1);
        shearR.parent.rotation.set(-0.3 - raise * 1.3 + chop * 0.8 + 0.08 * Math.sin(t * 2), -0.1, -0.1);
        bladeL.parent.rotation.set(0, -Math.max(0, open), 0);
        bladeR.parent.rotation.set(0, Math.max(0, open), 0);
    }, {height: 2.4, boss: true});
}

function mothlord(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const C = {wing: 0x3a2a6a, edge: 0x1a1438, vein: 0x6a5ab0, spot: 0x9af0ff, fuzz: 0xe8e0ff, body: 0x5a4a8a};
    const H = 1.3;
    const body = part(base, 'body', geo('lord.body', () => {
        const k = kit();
        k.add(SPH(0.3, 9, 6), C.body, {p: [0, 0, -0.45], s: [0.85, 0.8, 1.6]});
        k.add(ICO(0.38, 1), C.fuzz, {p: [0, 0.04, 0.02], s: [1.2, 1, 1], jit: 0.14, grad: 0.15});
        k.add(SPH(0.25, 8, 6), C.body, {p: [0, 0.08, 0.38]});
        eyes(k, 0.15, 0.16, 0.48, 0.12, {white: false, iris: 0x9af0ff, pupil: 1, dir: [0.4, 0.4, 1]});
        for (const sx of [1, -1]) {
            k.add(BOX(0.16, 0.045, 0.045), P.ink, {p: [sx * 0.11, 0.3, 0.52], r: [-0.4, 0, sx * 0.5], grad: 0, vary: 0});
            const a0 = [sx * 0.07, 0.28, 0.5], a1 = [sx * 0.3, 0.65, 0.62], a2 = [sx * 0.55, 0.82, 0.5];
            limb(k, [a0, a1, a2], 0.03, 0.024, 0xd8c8ff, 3);
            for (let i = 1; i <= 5; i++) {
                const u = i / 6, p = [a0[0] + (a2[0] - a0[0]) * u, a0[1] + (a2[1] - a0[1]) * u + 0.07, a0[2] + (a2[2] - a0[2]) * u];
                spikeAt(k, p, [sx * 0.3, 0.4, 1], 0.025, 0.14, 0xf0e8ff, 3, 0);
            }
        }
        crownGeo(k, [0, 0.28, 0.32], 0.14, 0.2);
        return k.build();
    }), M.toon, 0, H, 0);
    const wingGeo = side => () => {
        const k = kit();
        const fore = [[0, 0.12], [0.5, 0.45], [1.25, 0.55], [1.6, 0.25], [1.4, -0.12], [0.5, -0.1], [0, -0.02]];
        const hind = [[0, -0.05], [0.4, -0.15], [1.05, -0.28], [1.1, -0.7], [0.7, -0.95], [0.25, -0.65], [0, -0.3]];
        wingShape(k, fore.map(([x, z]) => [x * side, -z]), (x) => (Math.abs(x) > 1.05 ? C.edge : C.wing));
        wingShape(k, hind.map(([x, z]) => [x * side, -z]), (x, y, z) => (z < -0.6 ? C.edge : C.wing), {p: [0, -0.02, 0]});
        for (const [x0, z0, x1, z1] of [[0.1, 0.05, 1.4, 0.3], [0.1, 0, 1.3, -0.05], [0.1, -0.1, 0.9, -0.6]]) stick(k, [side * x0, 0.015, z0], [side * x1, 0.015, z1], 0.02, 0.015, C.vein, 3);
        return k.build();
    };
    const spotGeo = side => () => {
        const k = kit();
        for (const [x, z, r] of [[0.95, 0.2, 0.2], [0.65, -0.5, 0.15]]) {
            k.add(DISC(r, 10), 0x2a6a9a, {r: [-PI / 2, 0, 0], p: [side * x, 0.02, z], grad: 0, vary: 0, two: true});
            k.add(DISC(r * 0.72, 10), C.spot, {r: [-PI / 2, 0, 0], p: [side * x, 0.03, z], grad: 0, vary: 0, two: true});
            k.add(DISC(r * 0.3, 6), 0xffffff, {r: [-PI / 2, 0, 0], p: [side * x, 0.04, z], grad: 0, vary: 0, two: true});
        }
        return k.build();
    };
    const wingL = part(body, 'wingL', geo('lord.wingL', wingGeo(1)), M.toon, 0.15, 0.14, 0.05);
    const spotsL = part(wingL, 'spotsL', geo('lord.spotsL', spotGeo(1)), M.glow);
    const wingR = part(body, 'wingR', geo('lord.wingR', wingGeo(-1)), M.toon, -0.15, 0.14, 0.05);
    const spotsR = part(wingR, 'spotsR', geo('lord.spotsR', spotGeo(-1)), M.glow);
    const dust = part(base, 'dust', geo('lord.dust', () => {
        const k = kit();
        for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; k.add(OCT(0.08), i % 2 ? 0x9af0ff : 0xe0d0ff, {p: [Math.sin(a) * 1.3, (i % 3) * 0.15 - 0.15, Math.cos(a) * 1.3], grad: 0, vary: 0}); }
        return k.build();
    }), M.glow, 0, H, 0);
    return finish(kind, sc, a => {
        react(base, a, {heavy: 2});
        const t = a.t, m = a.move, d = a.dying;
        const st = strike(a.attack, 0.45, 0.58), spread = Math.max(0, -st);
        const ph = t * (4.5 + 2 * m + spread * 4), f = Math.sin(ph) * (d > 0 ? 1 - d : 1);
        const y = H + 0.15 * Math.sin(ph - 0.6) + 0.08 * Math.sin(t * 1.1) - d * 0.9;
        body.position.set(0, y, 0);
        body.rotation.set(0.1 * m - 0.08 * Math.sin(ph) - spread * 0.2, 0, 0.06 * Math.sin(t * 0.9));
        wingL.rotation.set(0, 0.08 * Math.cos(ph), 0.2 + 0.55 * f - spread * 0.35);
        wingR.rotation.set(0, -0.08 * Math.cos(ph), -0.2 - 0.55 * f + spread * 0.35);
        const glow = 1 + spread * 0.25 + 0.05 * Math.sin(t * 4);
        spotsL.scale.set(1, glow, 1); spotsR.scale.set(1, glow, 1);
        dust.position.y = y;
        dust.rotation.set(0, -t * 1.2, 0);
        dust.scale.setScalar((0.85 + spread * 0.6 + 0.08 * Math.sin(t * 3)) * (1 - d));
    }, {height: 2.6, flyer: true, boss: true});
}

// ---------- buddies (friendly, flying)

function sparrow(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const H = 1.2, blue = kind === 'bird', K = blue ? 'bluebird' : 'sparrow';
    const C = blue ? {main: 0x3a8ae0, dark: 0x22549a, belly: 0xffb070} : {main: P.sparrow, dark: P.sparrowDark, belly: P.sparrowBelly};
    const body = part(base, 'body', geo(K + '.body', () => {
        const k = kit();
        k.add(SPH(0.48, 10, 8), (x, y, z, nx, ny, nz) => (nz > 0.25 && ny < 0.45 ? C.belly : C.main), {s: [0.95, 0.9, 1.05], grad: 0.15});
        k.add(CONE(0.1, 0.22, 4), P.beak, {r: [PI / 2, 0, 0], p: [0, 0.02, 0.56], s: [1, 1, 0.7], grad: 0});
        eyes(k, 0.2, 0.14, 0.38, 0.09, {white: false, pupil: 1, dir: [0.4, 0.3, 1]});
        for (const sx of [1, -1]) k.add(SPH(0.07, 5, 3), P.blush, {p: [sx * 0.3, -0.02, 0.35], s: [1, 0.5, 0.4], grad: 0});
        // tail feathers
        k.add(EXT([[-0.14, 0], [0.14, 0], [0.2, -0.38], [0, -0.3], [-0.2, -0.38]], 0.04), C.dark, {r: [PI / 2 - 0.3, 0, 0], p: [0, 0.08, -0.4], grad: 0});
        return k.build();
    }), M.toon, 0, H, 0);
    const wing = side => () => {
        const k = kit();
        wingShape(k, [[0, 0.12], [0.35, 0.16], [0.68, 0.02], [0.6, -0.12], [0.3, -0.18], [0, -0.12]].map(([x, z]) => [x * side, z]), C.dark);
        return k.build();
    };
    const wingL = part(body, 'wingL', geo(K + '.wingL', wing(1)), M.toon, 0.36, 0.1, -0.05);
    const wingR = part(body, 'wingR', geo(K + '.wingR', wing(-1)), M.toon, -0.36, 0.1, -0.05);
    return finish(kind, sc, a => {
        const t = a.t, st = strike(a.attack, 0.3, 0.45);
        const f = Math.sin(t * 22);
        body.position.set(0, H + 0.1 * Math.sin(t * 22 - 1) * 0.5 + 0.08 * Math.sin(t * 2), Math.max(0, st) * 0.15);
        body.rotation.set(0.15 + st * 0.3, 0, 0.08 * Math.sin(t * 1.5));
        wingL.rotation.set(0, 0, 0.2 + 0.8 * f);
        wingR.rotation.set(0, 0, -0.2 - 0.8 * f);
    }, {height: 1.9, flyer: true});
}

function ladybug(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const H = 1.1;
    const body = part(base, 'body', geo('ladybug.body', () => {
        const k = kit();
        k.add(SPH(0.3, 8, 6), P.ladybugDark, {p: [0, -0.05, 0.38], s: [1, 0.8, 0.8]});
        eyes(k, 0.13, 0.0, 0.58, 0.09, {dir: [0, 0.3, 1]});
        k.add(TOR(0.06, 0.015, 3, 6, PI), 0xffffff, {p: [0, -0.1, 0.6], r: [PI, 0, 0], grad: 0});
        for (const sx of [1, -1]) limb(k, [[sx * 0.08, 0.15, 0.5], [sx * 0.16, 0.38, 0.6]], 0.02, 0.015, P.ladybugDark, 3), k.add(ICO(0.04, 0), P.ladybugDark, {p: [sx * 0.16, 0.4, 0.62]});
        k.add(SPH(0.45, 8, 4, 0, TAU, PI / 2, PI / 2), P.ladybugDark, {s: [1, 0.5, 1.05], p: [0, 0, -0.05], grad: 0});
        return k.build();
    }), M.toon, 0, H, 0);
    const shell = side => () => {
        const k = kit();
        k.add(SPH(0.47, 8, 5, side > 0 ? 0 : PI, PI, 0, PI / 2), (x, y, z) => (Math.abs(x) < 0.03 ? P.ladybugDark : P.ladybug), {s: [1, 0.85, 1.1], grad: 0.2});
        for (const [x, y, z] of [[0.22, 0.32, 0.1], [0.3, 0.2, -0.25], [0.12, 0.3, -0.35]]) k.add(SPH(0.08, 6, 3), P.ladybugDark, {p: [side * x, y, z], s: [1, 0.5, 1], grad: 0});
        return k.build(0, 0, 0.05);
    };
    const shellL = part(body, 'shellL', geo('ladybug.shellL', shell(1)), M.toon, 0, 0, -0.05);
    const shellR = part(body, 'shellR', geo('ladybug.shellR', shell(-1)), M.toon, 0, 0, -0.05);
    const wings = part(body, 'wings', geo('ladybug.wings', () => {
        const k = kit();
        wingShape(k, [[0, 0], [0.4, 0.05], [0.65, -0.15], [0.4, -0.45], [0.1, -0.3]], 0xe8f4ff);
        k.mirror();
        return k.build();
    }), M.toon, 0, 0.2, -0.05);
    return finish(kind, sc, a => {
        const t = a.t;
        body.position.set(0, H + 0.08 * Math.sin(t * 3), 0);
        body.rotation.set(0.15, 0, 0.1 * Math.sin(t * 1.7));
        const open = 0.35 + 0.05 * Math.sin(t * 30);
        shellL.rotation.set(-0.3, 0, -open);
        shellR.rotation.set(-0.3, 0, open);
        wings.scale.set(1, 1, 1);
        wings.rotation.set(0.1 * Math.sin(t * 40), 0, 0);
    }, {height: 1.7, flyer: true});
}

function bee(kind) {
    const sc = scaffold(kind), {base, part} = sc;
    const H = 1.15;
    const body = part(base, 'body', geo('bee.body', () => {
        const k = kit();
        k.add(SPH(0.44, 10, 8), (x, y, z) => (Math.sin(z * 11 + 1.2) > 0.35 ? P.beeDark : P.bee), {s: [0.95, 0.9, 1.15], grad: 0.15});
        k.add(SPH(0.28, 8, 6), P.beeDark, {p: [0, 0.05, 0.5]});
        eyes(k, 0.12, 0.1, 0.7, 0.085, {dir: [0, 0.3, 1]});
        k.add(TOR(0.06, 0.015, 3, 6, PI), 0xffffff, {p: [0, -0.04, 0.74], r: [PI, 0, 0], grad: 0});
        for (const sx of [1, -1]) {
            k.add(SPH(0.06, 5, 3), P.blush, {p: [sx * 0.2, 0.0, 0.66], s: [1, 0.5, 0.5], grad: 0});
            limb(k, [[sx * 0.08, 0.25, 0.62], [sx * 0.14, 0.48, 0.7]], 0.02, 0.015, P.beeDark, 3);
            k.add(ICO(0.045, 0), P.beeDark, {p: [sx * 0.14, 0.5, 0.72]});
        }
        return k.build();
    }), M.toon, 0, H, 0);
    const wing = side => () => kit().add(SPH(0.26, 7, 3), 0xeaf6ff, {s: [1, 0.12, 0.6], p: [side * 0.26, 0, 0], grad: 0}).build();
    const wingL = part(body, 'wingL', geo('bee.wingL', wing(1)), M.toon, 0.12, 0.36, -0.05);
    const wingR = part(body, 'wingR', geo('bee.wingR', wing(-1)), M.toon, -0.12, 0.36, -0.05);
    return finish(kind, sc, a => {
        const t = a.t, st = strike(a.attack, 0.3, 0.45);
        body.position.set(0.05 * Math.sin(t * 2.6), H + 0.1 * Math.sin(t * 3.4), Math.max(0, st) * 0.4);
        body.rotation.set(0.1 + st * 0.4, 0, 0.1 * Math.sin(t * 2.1));
        const f = Math.sin(t * 44);
        wingL.rotation.set(0, 0.2, 0.3 + 0.6 * f);
        wingR.rotation.set(0, -0.2, -0.3 - 0.6 * f);
    }, {height: 1.8, flyer: true});
}

// ---------- the Old Owl (owl rooms): a kindly elder on a stump, spectacles on

function owl(kind) {
    const sc = scaffold(kind), {base, part, pivot} = sc;
    const C = {main: 0x8a6a4e, dark: 0x5a4232, chest: 0xf0dcb8, disc: 0xf6e6c8, beak: 0xffa82a};
    part(base, 'perch', geo('owl.perch', () => {
        const k = kit();
        k.add(CYL(0.55, 0.65, 0.5, 9), (x, y, z, nx, ny) => (ny > 0.9 ? 0xd8b880 : 0x7a5432), {p: [0, 0.25, 0], jit: 0.04, grad: 0.35});
        k.add(TOR(0.32, 0.02, 3, 10), 0xa8804a, {r: [PI / 2, 0, 0], p: [0, 0.51, 0], grad: 0});
        k.add(DOD(0.16), 0x6aa83e, {p: [0.35, 0.5, -0.2], s: [1.5, 0.4, 1.2]});
        flower(k, -0.4, 0.3, 0.15, 0xfff07a);
        return k.build();
    }));
    const body = part(base, 'body', geo('owl.body', () => {
        const k = kit();
        k.add(SPH(0.5, 11, 8), (x, y, z, nx, ny, nz) => (nz > 0.35 && ny < 0.5 ? (hash(x * 20, y * 20, 1) < 0.2 ? C.main : C.chest) : C.main), {s: [1, 1.1, 0.92], jit: 0.03, grad: 0.25});
        for (const sx of [1, -1]) for (const dx of [-0.07, 0, 0.07]) k.add(CONE(0.03, 0.08, 3), C.beak, {p: [sx * 0.2 + dx, -0.5, 0.25], r: [PI / 2 + 0.3, 0, 0], grad: 0});
        // a little knitted scarf
        k.add(TOR(0.38, 0.07, 4, 14), (x) => (Math.round(x * 12) % 2 ? 0x4a8ad0 : 0xf4f0e8), {r: [PI / 2, 0, 0], p: [0, 0.38, 0.02], grad: 0});
        return k.build();
    }), M.toon, 0, 1.05, 0);
    const head = part(pivot(body, 0, 0.45, 0.02), 'head', geo('owl.head', () => {
        const k = kit();
        k.add(SPH(0.46, 11, 8), C.main, {s: [1.12, 0.92, 0.95], p: [0, 0.25, 0], grad: 0.15});
        for (const sx of [1, -1]) {
            k.add(SPH(0.21, 9, 6), C.disc, {p: [sx * 0.2, 0.26, 0.3], s: [1, 1, 0.45], grad: 0});
            k.add(SPH(0.13, 8, 6), 0xffd23a, {p: [sx * 0.2, 0.27, 0.38], s: [1, 1, 0.5], grad: 0, vary: 0});
            k.add(SPH(0.075, 7, 5), P.pupil, {p: [sx * 0.2, 0.27, 0.43], s: [1, 1, 0.5], grad: 0, vary: 0});
            k.add(OCT(0.03), 0xffffff, {p: [sx * 0.2 - 0.03, 0.31, 0.46], grad: 0});
            // round spectacles
            k.add(TOR(0.15, 0.018, 3, 12), P.gold, {p: [sx * 0.2, 0.27, 0.46], grad: 0});
            // ear tufts
            spikeAt(k, [sx * 0.32, 0.55, 0.0], [sx * 0.5, 1, -0.1], 0.1, 0.28, C.dark, 4);
        }
        k.add(BOX(0.1, 0.02, 0.02), P.gold, {p: [0, 0.29, 0.47], grad: 0});
        k.add(new THREE.ConeGeometry(0.06, 0.16, 4), C.beak, {r: [PI / 2 + 0.6, 0, 0], p: [0, 0.12, 0.45], grad: 0});
        // bushy white brows: wise, not cross
        for (const sx of [1, -1]) k.add(SPH(0.1, 6, 3), 0xfff8ec, {p: [sx * 0.22, 0.45, 0.36], s: [1.3, 0.45, 0.6], r: [0, 0, -sx * 0.25], grad: 0});
        return k.build();
    }));
    const lids = part(head, 'lids', geo('owl.lids', () => {
        const k = kit();
        for (const sx of [1, -1]) k.add(SPH(0.14, 8, 4, 0, TAU, 0, PI / 2), C.main, {p: [sx * 0.2, 0.27, 0.39], s: [1, 1, 0.55], grad: 0});
        return k.build();
    }));
    const wing = side => () => {
        const k = kit();
        k.add(SPH(0.3, 7, 5), (x, y) => (y < -0.25 ? C.dark : C.main), {s: [0.35, 1, 0.75], p: [0, -0.2, 0], grad: 0.2});
        for (let i = 0; i < 3; i++) spikeAt(k, [0, -0.45, -0.1 + i * 0.1], [side * 0.1, -1, -0.1], 0.06, 0.15, C.dark, 3);
        return k.build();
    };
    const wingL = part(body, 'wingL', geo('owl.wingL', wing(1)), M.toon, 0.46, 0.15, -0.02);
    const wingR = part(body, 'wingR', geo('owl.wingR', wing(-1)), M.toon, -0.46, 0.15, -0.02);
    return finish(kind, sc, a => {
        const t = a.t, wave = a.attack > 0 && a.attack < 1 ? Math.sin(a.attack * PI) : 0;
        body.position.set(0, 1.05 + 0.015 * Math.sin(t * 1.6), 0);
        squash(body, 0.025 * Math.sin(t * 1.6));
        head.parent.rotation.set(0.05 * Math.sin(t * 0.7), 0.35 * Math.sin(t * 0.45), 0.18 * Math.sin(t * 0.6 + 1));
        const blink = (t % 4.2) < 0.14 ? 1 : 0.08;
        lids.scale.set(1, blink, 1);
        wingL.rotation.set(0, 0, 0.1 + 0.03 * Math.sin(t * 1.6) + wave * 1.6);
        wingR.rotation.set(0, 0, -0.1 - 0.03 * Math.sin(t * 1.6) - wave * 0.2);
    }, {height: 2.2});
}

// ---------- rig registry

const CRITTERS = {snail, wasp, toad, spider, beetle, moth, mole, thistle, firefly};
const BOSSES = {snailqueen, toadking, spidermatron, mantis, mothlord};
const BUDDIES = {sparrow, bird: sparrow, ladybug, bee, owl};
// Mini boss names that do not contain their critter's id.
const MINI_NAMES = {glowfly: 'firefly', bramble: 'thistle', weaver: 'spider', lunamoth: 'moth', luna: 'moth', shellback: 'snail', slug: 'snail', hornet: 'wasp', yellowjacket: 'wasp', bullfrog: 'toad', frog: 'toad', tarantula: 'spider',
    widow: 'spider', stagbeetle: 'beetle', stag: 'beetle', rhino: 'beetle', hawkmoth: 'moth', sphinx: 'moth', digger: 'mole', miner: 'mole',
    bigthistle: 'thistle', thornbush: 'thistle', glowbug: 'firefly', lantern: 'firefly', bug: 'firefly'};
const BASES = Object.keys(CRITTERS);
// Which critter and dress an id gets: [builder, variant].
function resolve(kind) {
    const k = String(kind || '');
    if (CRITTERS[k]) return [CRITTERS[k], 0];
    if (BOSSES[k]) return [BOSSES[k], 0];
    if (BUDDIES[k]) return [BUDDIES[k], 0];
    const def = enemyDef(k), id = k.toLowerCase();
    let base = def && def.base && CRITTERS[def.base] ? def.base : null;
    if (!base) for (const name in MINI_NAMES) if (id.includes(name)) { base = MINI_NAMES[name]; break; }
    if (!base) base = BASES.find(b => id.includes(b));
    if (!base) base = def && def.fly ? 'moth' : BASES[Math.floor(hash(id.length, id.charCodeAt(0) | 0, id.charCodeAt(id.length - 1) | 0) * BASES.length)];
    return [CRITTERS[base], 1];
}

/**
 * A critter, mini boss, boss or buddy rig for instancing. Built at footprint radius 1 facing
 * +Z; scale the instance by `scale` (the engine radius, x1.1 for small critters). `pose(anim)`
 * sets the nodes and refreshes every `parts[i].matrix` (root-relative). Geometry and
 * materials are shared between rigs of a kind. Mini bosses get their critter's mini dress.
 * @param {string} kind
 * @returns {{kind, root: THREE.Object3D, parts: {node, geometry, material, matrix}[], pose(anim), scale: number, height: number, flyer: boolean, boss: boolean, mini: boolean}}
 */
export function createRig(kind) {
    const [fn, v] = resolve(kind);
    return fn(kind, v);
}

// ---------- Quillby

// A chibi hedgehog: a big round head with a cream face mask, a small body tucked under it,
// and a helmet of quills in four orderly rows fanning back over his head and back.
const SIZE = 1.12;                                       // the whole rig, so he fills his footprint
const HY = 0.5;                                          // hip pivot (body centre) height
const NECK = [0, 0.2, 0.04], HEAD = [0, 0.42, 0.06];     // neck pivot in hip space; head centre from the neck
const HR = 0.6, BODY = [0, -0.06, -0.04], BR = 0.4;     // head radius; body centre (hip space) and radius
const HUE = {fur: 0x8a5a36, helmet: 0x4a2c1a, quill: 0x9a643a, quillDark: 0x80502e, face: 0xf7dfb4, brow: 0x3b2718, blush: 0xf59aac, foot: 0x6a4028};
const WEAPON_TIP = {quills: 0xf6e7c4, burr: 0xd4ee7a, acorn: 0xffc46a, leaf: 0xa8f070};
// The quills sit in rings round an axis from his face to the back of his head (AXIS, tilted
// up), nested like an artichoke: the first frames his face like a sunburst, each one behind
// it is smaller and lies flatter. Per ring: place along the axis (-1 face .. 1 back), half
// spread round it (0 = over the top; pi a full ring), count, length, half width, splay out
// from the axis over the top and at the sides (so the crest sweeps back but frames his face).
const AXIS = [0, 0.25, -1];
const QROWS = [
    [-0.3, 1.7, 5, 0.46, 0.2, 0.5, 0.85],
    [0.15, 2.0, 6, 0.56, 0.22, 0.2, 0.45],
    [0.55, 2.3, 5, 0.56, 0.23, -0.1, 0.05],
    [0.85, PI, 4, 0.48, 0.22, -0.42, -0.42],
];
const STANCE_LIFT = [0.06, 0.14, 0.3, 0.4], FLICK = [0.22, 0.38, 0.55, 0.65];
// Face features in head space.
const EYE = [0.2, 0.0, 0.58], BROW = [0.2, 0.19, 0.545];

// One quill, length 1 along +Y from its base, radius 1: a chestnut shaft and a light tip.
function quillGeo(tone, tip) {
    return geo('hero.quill.' + tone + '.' + tip.toString(16), () => kit()
        .add(CYL(0.42, 1, 0.68, 5, true), tone ? HUE.quill : HUE.quillDark, {p: [0, 0.34 - 0.14, 0], grad: 0.35, vary: 0})
        .add(CONE(0.42, 0.46, 5), tip, {p: [0, 0.68 - 0.14 + 0.23, 0], grad: 0, vary: 0})
        .build());
}

// Where each quill sits: its base, a rest orientation (local Y along the quill, X the hinge it
// lifts about), its size and tone.
function quillSpots() {
    const spots = [], k = HR * 0.92;
    const A = new THREE.Vector3(...AXIS).normalize();
    const U = new THREE.Vector3(0, 1, 0).addScaledVector(A, -A.y).normalize(), V = new THREE.Vector3().crossVectors(U, A);
    QROWS.forEach(([a, sp, n, len, r, top, side], row) => {
        const full = sp >= PI, rho = Math.sqrt(1 - a * a);
        for (let i = 0; i < n; i++) {
            const ps = full ? i / n * TAU : -sp + 2 * sp * i / (n - 1);
            const out = U.clone().multiplyScalar(Math.cos(ps)).addScaledVector(V, Math.sin(ps));
            const nrm = out.clone().multiplyScalar(rho).addScaledVector(A, a);
            const splay = top + (side - top) * Math.min(1, Math.abs(ps) / (PI / 2));
            const dir = A.clone().multiplyScalar(Math.cos(splay)).addScaledVector(out, Math.sin(splay));
            const hinge = new THREE.Vector3().crossVectors(dir, out).normalize();
            const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(hinge, dir, new THREE.Vector3().crossVectors(hinge, dir)));
            spots.push({row, p: nrm.multiplyScalar(k), q, r, len: len * (full ? 1 : 1 - 0.12 * Math.abs(ps) / sp), tone: row % 2});
        }
    });
    return spots;
}

function heroGeos() {
    return {
        head: geo('hero.head', () => {
            const k = kit();
            k.add(SPH(HR, 12, 9), HUE.helmet, {grad: 0.2});
            // the cream face mask, bulging just out of the front of his head
            k.add(SPH(1, 14, 10), HUE.face, {p: [0, -0.04, 0.12], s: [0.56, 0.5, 0.52], grad: 0.08});
            // a small pointed snout and a shiny black nose
            k.add(SPH(0.12, 8, 6), HUE.face, {p: [0, -0.12, 0.64], s: [1, 0.8, 1.45], grad: 0.1});
            k.add(SPH(0.062, 7, 5), P.nose, {p: [0, -0.1, 0.81], s: [1.3, 1, 1], grad: 0, vary: 0});
            k.add(OCT(0.022), 0xffffff, {p: [0.025, -0.072, 0.86], grad: 0, vary: 0});
            k.add(TOR(0.055, 0.015, 3, 8, PI), P.mouth, {p: [0, -0.275, 0.585], r: [PI + 0.55, 0, 0], grad: 0, vary: 0});
            for (const sx of [1, -1]) {
                k.add(SPH(0.085, 7, 4), HUE.blush, {p: [sx * 0.33, -0.15, 0.525], s: [1.25, 0.72, 0.4], r: [0, sx * 0.62, 0], grad: 0, vary: 0});
                // small round ears
                k.add(SPH(0.12, 8, 5), HUE.fur, {p: [sx * 0.44, 0.27, 0.33], s: [1, 1, 0.5], r: [-0.3, sx * 0.45, -sx * 0.3], grad: 0.1});
                k.add(SPH(0.075, 6, 4), P.paw, {p: [sx * 0.445, 0.27, 0.375], s: [1, 1, 0.35], r: [-0.3, sx * 0.45, -sx * 0.3], grad: 0});
            }
            return k.build();
        }),
        body: geo('hero.body', () => {
            const k = kit();
            k.add(SPH(BR, 10, 8), (x, y, z, nx, ny, nz) => (nz > 0.2 && ny < 0.6 ? HUE.face : HUE.fur), {p: BODY, s: [1.12, 0.95, 1.06], grad: 0.25});
            return k.build();
        }),
        eye: geo('hero.eye', () => {
            const k = kit();
            // a big glossy oval, two catchlights
            k.add(SPH(0.1, 10, 8), P.pupil, {s: [0.84, 1.18, 0.5], grad: 0, vary: 0});
            k.add(OCT(0.036), 0xffffff, {p: [0.026, 0.046, 0.044], s: [1, 1, 0.5], grad: 0, vary: 0});
            k.add(OCT(0.016), 0xffffff, {p: [-0.026, -0.05, 0.044], grad: 0, vary: 0});
            return k.build();
        }),
        brow: geo('hero.brow', () => kit().add(BOX(0.15, 0.036, 0.04), HUE.brow, {grad: 0, vary: 0}).build()),
        shut: geo('hero.shut', () => {
            // squeezed eyes: > <
            const k = kit();
            for (const sx of [1, -1]) for (const sy of [1, -1]) {
                k.add(BOX(0.13, 0.034, 0.04), HUE.brow, {p: [sx * EYE[0], EYE[1] + sy * 0.032, EYE[2] + 0.01], r: [-0.05, sx * 0.33, sx * sy * 0.48], grad: 0, vary: 0});
            }
            return k.build();
        }),
        foot: geo('hero.foot', () => {
            const k = kit();
            k.add(SPH(0.12, 8, 5), HUE.foot, {s: [1, 0.6, 1.35], p: [0, 0, 0.02], grad: 0.15});
            for (const dx of [-0.055, 0, 0.055]) k.add(SPH(0.032, 4, 3), P.paw, {p: [dx, -0.01, 0.17 - Math.abs(dx) * 0.4], grad: 0});
            return k.build();
        }),
        paw: geo('hero.paw', () => kit().add(SPH(0.075, 7, 5), P.paw, {s: [1, 0.9, 1.1], grad: 0.1}).build()),
        stars: geo('hero.stars', () => {
            const k = kit();
            for (let i = 0; i < 3; i++) {
                const a = i / 3 * TAU;
                k.add(OCT(0.1), 0xffe85a, {p: [Math.sin(a) * 0.45, 0, Math.cos(a) * 0.45], s: [1, 1, 0.4], grad: 0, vary: 0});
            }
            return k.build();
        }),
    };
}

// Gear worn by Quillby, kept small: in head space (acorn cap, petal), hip space (burr pouch,
// moss collar, bark plate) or the right paw (leaf).
function wornGeo(id) {
    return geo('worn.' + id, () => {
        const k = kit();
        switch (id) {
            case 'burr': // a little pouch on his left hip, burrs peeking out
                k.add(SPH(0.14, 8, 6), 0x9a6436, {p: [0.4, -0.2, -0.16], s: [0.8, 1, 0.9], grad: 0.25});
                k.add(TOR(0.09, 0.025, 3, 8), 0x6a4024, {p: [0.41, -0.08, -0.16], r: [PI / 2, 0, 0.35], grad: 0});
                for (const [x, y, z] of [[0.42, -0.02, -0.12], [0.37, -0.03, -0.22]]) {
                    k.add(ICO(0.06, 0), P.burr, {p: [x, y, z], grad: 0});
                    for (let i = 0; i < 6; i++) { const d = fibo(6, i); spikeAt(k, [x + d[0] * 0.05, y + d[1] * 0.05, z + d[2] * 0.05], d, 0.018, 0.055, 0x5e8a22, 3, 0); }
                }
                break;
            case 'acorn': { // an acorn cap perched on his brow like a helmet
                const tilt = 0.55, c = [0, Math.cos(tilt) * HR * 0.88, Math.sin(tilt) * HR * 0.88];
                k.add(SPH(0.27, 10, 5, 0, TAU, 0, PI / 2), (x, y, z) => ((Math.round(x * 14) + Math.round(z * 14)) % 2 ? 0xd8a868 : 0xb8844a), {p: c, s: [1, 0.7, 1], r: [tilt, 0, 0], grad: 0.1});
                k.add(TOR(0.265, 0.04, 3, 14), 0xe8c088, {p: c, r: [PI / 2 + tilt, 0, 0], grad: 0});
                const top = [0, c[1] + Math.cos(tilt) * 0.17, c[2] + Math.sin(tilt) * 0.17];
                stick(k, top, [0.03, top[1] + 0.12, top[2] + 0.02], 0.035, 0.028, 0x5a3a22, 4);
                break;
            }
            case 'leaf': { // a leaf held up in his right paw like a sword
                const pts = [[0, 0], [0.15, 0.18], [0.19, 0.46], [0.1, 0.74], [0, 0.9], [-0.1, 0.74], [-0.19, 0.46], [-0.15, 0.18]];
                k.add(FLAT(pts), (x) => (x > 0 ? P.leaf : P.leafDark), {grad: 0, vary: 0.05, two: true});
                stick(k, [0, -0.12, 0.006], [0, 0.84, 0.006], 0.016, 0.01, 0x2e6a1a, 3);
                break;
            }
            case 'moss': { // a soft moss collar with a daisy in it
                const q = new THREE.Quaternion().setFromUnitVectors(_fz, _a.set(0, 0.95, 0.31).normalize());
                k.add(TOR(0.37, 0.085, 5, 14), (x, y, z) => (hash(x * 40, y * 40, z * 40) < 0.4 ? 0x7cc24a : P.moss), {q, p: [0, 0.17, -0.05], grad: 0, jit: 0.06, seed: 5});
                const f = [0.3, 0.16, 0.24];
                for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; k.add(SPH(0.045, 5, 3), 0xffffff, {p: [f[0] + Math.sin(a) * 0.05, f[1] + Math.cos(a) * 0.05, f[2]], s: [1, 1, 0.35], r: [0, 0.8, 0], grad: 0}); }
                k.add(ICO(0.03, 0), 0xffe04a, {p: [f[0] + 0.02, f[1], f[2] + 0.02], grad: 0});
                break;
            }
            case 'bark': // a bark plate on his tummy and bark pads on his shoulders
                k.add(SPH(0.25, 8, 6), (x, y) => (Math.round(y * 16) % 2 ? 0xb88a58 : 0x7a5232), {p: [0, -0.18, 0.3], s: [1.05, 0.95, 0.45], r: [0.25, 0, 0], grad: 0.1});
                for (const sx of [1, -1]) k.add(SPH(0.17, 7, 4, 0, TAU, 0, PI / 2), (x, y, z) => (Math.round(z * 14) % 2 ? 0xc89a68 : 0xa87a4a), {p: [sx * 0.42, 0.02, -0.06], s: [0.9, 0.7, 1.15], r: [0, 0, sx * -0.9], grad: 0.1});
                break;
            case 'petal': // a pink blossom tucked behind his left ear
                for (let i = 0; i < 6; i++) {
                    const a = i / 6 * TAU;
                    k.add(SPH(0.11, 6, 3), i % 2 ? P.petal : 0xffc4e0, {p: [0.36 + Math.sin(a) * 0.1, 0.5, 0.06 + Math.cos(a) * 0.1], s: [0.75, 0.3, 1.35], r: [0.3, a, 0], order: 'XYZ', grad: 0});
                }
                k.add(ICO(0.06, 1), 0xffe04a, {p: [0.36, 0.54, 0.06], grad: 0});
                break;
        }
        return k.build();
    });
}
function idOf(x) { return x == null ? null : typeof x === 'string' ? x : x.id || null; }

const HA = {t: 0, move: 0, shoot: 0, stopped: false, hit: 0, dying: 0};
function heroAnim(a) {
    a = a || A0;
    HA.t = a.t || 0; HA.move = clamp01(a.walk ?? a.move ?? 0);
    const s = a.shoot ?? a.attack ?? 0;
    HA.shoot = s > 0 && s < 1 ? s : 0;
    HA.stopped = a.stopped ?? HA.move < 0.05;
    HA.hit = a.hit || 0; HA.dying = a.dying || 0;
    return HA;
}
// 0 -> a fast rise to 1 -> a springy settle, over the phase v in 0..1.
function kick(v) {
    if (v <= 0 || v >= 1) return 0;
    if (v < 0.12) return smooth(v / 0.12);
    const w = (v - 0.12) / 0.88;
    return Math.exp(-w * 5) * Math.cos(w * 7.5) * (1 - w);
}
const _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _hx = new THREE.Vector3(1, 0, 0), _hs = new THREE.Vector3(), _hm = new THREE.Matrix4();

/**
 * Quillby, the hero (not instanced). Built at footprint radius 1 facing +Z like a rig:
 * scale `root` by the engine's hero radius. update(anim) with {t, walk, shoot, stopped, hit, dying}.
 * setGear(loadout) shows the weapon (quill tips, burr pouch, acorn cap, leaf) and the armour.
 * @returns {{root: THREE.Object3D, update(anim), setGear(loadout), height: number}}
 */
export function createHero() {
    const G = heroGeos();
    const root = new THREE.Group();
    root.name = 'quillby';
    const mesh = (parent, g, x = 0, y = 0, z = 0, mat = M.toon) => {
        const m = new THREE.Mesh(g, mat);
        m.position.set(x, y, z);
        parent.add(m);
        return m;
    };
    const grp = (parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };

    const rig = grp(root);
    rig.scale.setScalar(SIZE);
    const hip = grp(rig, 0, HY, 0);           // whole-body pivot at the body centre
    const FX = 0.2, FY = -HY + 0.07, FZ = 0.04, PX = 0.22, PY = -0.17, PZ = 0.33;
    const footL = mesh(hip, G.foot, FX, FY, FZ), footR = mesh(hip, G.foot, -FX, FY, FZ);
    const body = grp(hip);
    mesh(body, G.body);
    const pawL = mesh(body, G.paw, PX, PY, PZ), pawR = mesh(body, G.paw, -PX, PY, PZ);
    const neck = grp(body, NECK[0], NECK[1], NECK[2]);
    const head = grp(neck, HEAD[0], HEAD[1], HEAD[2]);
    mesh(head, G.head);
    const eyeL = mesh(head, G.eye, EYE[0], EYE[1], EYE[2]), eyeR = mesh(head, G.eye, -EYE[0], EYE[1], EYE[2]);
    eyeL.rotation.set(-0.12, 0.33, 0); eyeR.rotation.set(-0.12, -0.33, 0);
    const browL = mesh(head, G.brow, BROW[0], BROW[1], BROW[2]), browR = mesh(head, G.brow, -BROW[0], BROW[1], BROW[2]);
    const shut = mesh(head, G.shut);
    // the quills: one instanced mesh per tone, each quill posed on its own hinge every update
    const quills = quillSpots(), qmesh = [0, 1].map(tone => {
        const im = new THREE.InstancedMesh(quillGeo(tone, WEAPON_TIP.quills), M.toon, quills.filter(q => q.tone === tone).length);
        im.frustumCulled = false;
        head.add(im);
        return im;
    });
    const slots = [0, 0];
    for (const q of quills) q.slot = slots[q.tone]++;
    const stars = mesh(rig, G.stars, 0, 1.25, -0.55, M.glow);

    const worn = {};
    for (const id of ['acorn', 'petal']) worn[id] = mesh(head, wornGeo(id));
    for (const id of ['burr', 'moss', 'bark']) worn[id] = mesh(body, wornGeo(id));
    worn.leaf = mesh(pawR, wornGeo('leaf'), -0.02, 0.02, 0.02);
    worn.leaf.rotation.set(-0.45, 0, 0.3);
    worn.leaf.scale.setScalar(1.15);
    let weapon = 'quills', armor = null, capped = false;

    function setGear(loadout) {
        const l = loadout || {};
        weapon = idOf(l.weapon) || 'quills';
        armor = idOf(l.armor ?? l.armour) || null;
        const tip = WEAPON_TIP[weapon] ?? WEAPON_TIP.quills;
        for (let tone = 0; tone < 2; tone++) qmesh[tone].geometry = quillGeo(tone, tip);
        capped = weapon === 'acorn';      // the cap sits where the crest would
        for (const id in worn) worn[id].visible = id === weapon || id === armor;
    }
    setGear(null);

    function update(anim) {
        const a = heroAnim(anim);
        const t = a.t, m = a.move, idle = 1 - m, d = a.dying, h = a.hit, u = a.shoot;
        const stance = a.stopped && d === 0 ? idle : 0, calm = idle * (1 - stance);
        const w = t * TAU * 4.2, s = Math.sin(w), c = Math.cos(w);
        const breathe = Math.sin(t * 2.4);
        // a shot: the quills flick, the body takes a small recoil just after
        const k = kick(u), kb = kick(u - 0.06);

        // body: quick tiny steps with a bob and a waddle, a planted crouch to shoot, breathing
        const bob = Math.abs(s);
        let y = bob * 0.09 * m - stance * 0.03 - kb * 0.03, z = -kb * 0.1;
        let rx = 0.16 * m + stance * 0.05 - kb * 0.16, rz = s * 0.07 * m;
        let sq = 0.03 * breathe * idle - (1 - bob) * 0.05 * m - kb * 0.06;
        let puff = 0, paddle = 0;
        if (h > 0) {
            // a flinch: jolted back, squashed, quills bristling
            rx -= 0.24 * h; z -= 0.05 * h; rz += Math.sin(h * 38) * 0.07 * h;
            sq -= 0.2 * h * Math.cos((1 - h) * 14); puff = h;
        }
        if (d > 0) {
            // pops up, flops onto his back, rocks there with his feet paddling
            const k1 = Math.min(1, d / 0.3), flip = easeOut(d / 0.42), rock = d > 0.42 ? (d - 0.42) / 0.58 : 0;
            y += Math.sin(k1 * PI) * 0.5 + flip * 0.18;
            rx = rx * (1 - k1) - 1.75 * flip + (rock > 0 ? 0.18 * Math.sin(rock * 18) * Math.exp(-rock * 4) : 0);
            rz = 0.1 * Math.sin(d * 13) * (1 - d) * k1;
            sq -= 0.12 * Math.sin(clamp01((d - 0.38) / 0.2) * PI);
            puff = 0.35 * (1 - smooth((d - 0.4) / 0.4));
            paddle = Math.sin(t * 22) * 0.5 * (1 - d * 0.6);
        }
        hip.position.set(0, HY + y, z);
        hip.rotation.set(rx, 0, rz);
        squash(body, sq);

        // head: nods with each flick, looks about when calm, counters the waddle
        neck.rotation.set(-0.08 * m + 0.035 * Math.sin(t * 2.4 - 0.7) * idle + k * 0.1 - h * 0.22,
            calm * 0.2 * Math.sin(t * 0.7), calm * 0.06 * Math.sin(t * 0.9) - rz * 0.6);

        // quills: sleek when running, fanned up to shoot, a ripple on each shot, bristling when hurt
        for (let i = 0; i < quills.length; i++) {
            const q = quills[i], r = q.row, f = kick(u - r * 0.05);
            const lift = -0.2 * m * (r ? 1 : 0.4) + 0.05 * m * Math.sin(w * 2 + i) + stance * STANCE_LIFT[r] + f * FLICK[r] + puff * 0.5 + 0.03 * breathe * idle;
            const sc = capped && r === 0 ? 0 : 1;
            _hq2.copy(q.q).multiply(_hq.setFromAxisAngle(_hx, lift));
            _hm.compose(q.p, _hq2, _hs.set(q.r * sc, q.len * (1 + puff * 0.15 + f * 0.06 * r) * sc, q.r * 0.8 * sc));
            qmesh[q.tone].setMatrixAt(q.slot, _hm);
        }
        qmesh[0].instanceMatrix.needsUpdate = qmesh[1].instanceMatrix.needsUpdate = true;

        // feet: tiny quick steps, planted a touch wider to shoot, paddling the air when down
        const step = 0.12 * m, fx = FX + stance * 0.03;
        footL.position.set(fx, FY + Math.max(0, s) * step, FZ + c * 0.15 * m);
        footR.position.set(-fx, FY + Math.max(0, -s) * step, FZ - c * 0.15 * m);
        footL.rotation.set(-c * 0.6 * m + paddle, 0, 0);
        footR.rotation.set(c * 0.6 * m - paddle, 0, 0);
        pawL.position.set(PX, PY + Math.max(0, -s) * 0.05 * m, PZ - c * 0.08 * m);
        pawR.position.set(-PX, PY + Math.max(0, s) * 0.05 * m, PZ + c * 0.08 * m);
        pawL.rotation.set(-paddle, 0, 0);
        const lf = weapon === 'leaf';
        pawR.rotation.set(paddle + (lf ? 0.2 + k * 1.1 - kb * 0.3 : 0), 0, 0);

        // face: blink, a brave brow that drops to aim, squeezed shut when hurt or down
        const closed = h > 0.35 || d > 0.12;
        const blink = (t % 3.3) < 0.1 ? 0.12 : 1;
        eyeL.visible = eyeR.visible = browL.visible = browR.visible = !closed;
        shut.visible = closed;
        const ey = blink * (1 - stance * 0.08 - k * 0.1);
        eyeL.scale.set(1, ey, 1); eyeR.scale.set(1, ey, 1);
        browL.position.y = browR.position.y = BROW[1] - stance * 0.022 - k * 0.012;
        const tilt = 0.24 + stance * 0.16;
        browL.rotation.set(-0.35, 0.33, tilt); browR.rotation.set(-0.35, -0.33, -tilt);

        stars.visible = d > 0.35;
        stars.rotation.y = t * 4;
        stars.scale.setScalar(smooth((d - 0.35) / 0.2));
    }
    update(null);
    return {root, update, setGear, height: 2.4};
}

/** Every rig kind createRig knows by name (mini bosses resolve from any id, see createRig). */
export const RIG_KINDS = [...Object.keys(CRITTERS), ...Object.keys(BOSSES), ...Object.keys(BUDDIES)];

// ---------- props (world metres, base on the ground at the origin)

function seeded(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const jitter = (r, n) => (r() - 0.5) * 2 * n;

// Small reusable pieces.
function stones(k, r, n, spread, size, tint, y0 = 0) {
    for (let i = 0; i < n; i++) {
        const s = size * (0.6 + r() * 0.6);
        k.add(DOD(s), tint, {p: [jitter(r, spread), y0 + s * 0.4, jitter(r, spread)], s: [1.1, 0.7, 1], r: [r(), r() * 3, r()], jit: 0.12, seed: i, grad: 0.35});
    }
}
function tuft(k, r, x, z, h, c1, c2) {
    for (let i = 0; i < 5; i++) {
        const a = i / 5 * TAU + r();
        k.add(CONE(0.045, h * (0.7 + r() * 0.5), 3), i % 2 ? c1 : c2, {p: [x + Math.sin(a) * 0.04, h * 0.4, z + Math.cos(a) * 0.04], r: [Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35], grad: 0.3});
    }
}
function flower(k, x, z, h, petal, centre = 0xffe04a) {
    stick(k, [x, 0, z], [x, h, z], 0.02, 0.018, 0x4a8a2a, 3);
    for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; k.add(SPH(0.05, 5, 3), petal, {p: [x + Math.sin(a) * 0.06, h, z + Math.cos(a) * 0.06], s: [1, 0.35, 1], grad: 0}); }
    k.add(ICO(0.035, 0), centre, {p: [x, h + 0.02, z], grad: 0});
}
function shroomAt(k, g, x, z, h, cap, glow) {
    stick(k, [x, 0, z], [x, h, z], h * 0.16, h * 0.12, 0xf0e6d0, 5);
    (glow ? g : k).add(SPH(h * 0.45, 7, 3, 0, TAU, 0, PI / 2), cap, {p: [x, h * 0.92, z], s: [1, 0.7, 1], grad: glow ? -0.3 : 0.15});
}

const CHAPTER_NAMES = {meadow: 1, bramble: 1, hollow: 2, mushroom: 2, pond: 3, sunken: 3, greenhouse: 4, attic: 5, moonlit: 5};
function chapterOf(c) {
    if (c && typeof c === 'object') c = c.id ?? c.index ?? c.name;
    if (typeof c === 'number') return c >= 1 && c <= 5 ? c | 0 : 1;
    if (typeof c === 'string') {
        const n = parseInt(c, 10);
        if (n >= 1 && n <= 5) return n;
        const lc = c.toLowerCase();
        for (const key in CHAPTER_NAMES) if (lc.includes(key)) return CHAPTER_NAMES[key];
    }
    return 1;
}

// Each builder fills a toon kit k and a glow kit g; r is seeded, C the chapter palette.
const PROPS = {
    // chapter 1: Bramble Meadow
    stone(k, g, r) {
        const n = 2 + Math.floor(r() * 2);
        k.add(DOD(0.46), 0x9a968c, {p: [0, 0.3, 0], s: [1.1, 0.75, 1], r: [r(), r() * 3, r()], jit: 0.1, seed: 1, grad: 0.35});
        for (let i = 1; i < n; i++) k.add(DOD(0.22 + r() * 0.1), 0x8a867c, {p: [jitter(r, 0.35), 0.15, jitter(r, 0.35)], r: [r(), r() * 3, r()], jit: 0.12, seed: i + 3, grad: 0.35});
        k.add(DOD(0.3), 0x6aa83e, {p: [jitter(r, 0.1), 0.56, jitter(r, 0.1)], s: [1.2, 0.3, 1], jit: 0.15, seed: 7, grad: 0});
    },
    log(k, g, r) {
        const len = 0.95, rad = 0.3;
        k.add(CYL(rad, rad, len, 9), (x, y, z, nx) => (Math.abs(nx) > 0.9 ? 0xd8b07a : 0x7a5232), {r: [0, 0, PI / 2], p: [0, rad, 0], jit: 0.03, grad: 0.3});
        for (const sx of [1, -1]) k.add(TOR(rad * 0.55, 0.02, 3, 9), 0xa8804a, {r: [0, PI / 2, 0], p: [sx * len / 2 + sx * 0.005, rad, 0], grad: 0});
        k.add(DOD(0.12), 0x6aa83e, {p: [jitter(r, 0.3), rad * 1.9, 0.05], s: [1.6, 0.4, 1], grad: 0});
        if (r() < 0.6) { stick(k, [0.1, rad * 1.7, 0], [0.25, rad * 2.6, 0.1], 0.03, 0.02, 0x6a4a2a, 3); k.add(SPH(0.08, 5, 3), 0x6aa83e, {p: [0.3, rad * 2.7, 0.12], s: [1.4, 0.4, 0.8]}); }
    },
    bramble(k, g, r) {
        for (let i = 0; i < 5; i++) k.add(ICO(0.3 + r() * 0.08, 1), i % 2 ? 0x2e6a2a : 0x3a7a30, {p: [jitter(r, 0.25), 0.3 + r() * 0.25, jitter(r, 0.25)], jit: 0.15, seed: i, grad: 0.35});
        for (let i = 0; i < 7; i++) {
            const a = r() * TAU;
            spikeAt(k, [Math.sin(a) * 0.38, 0.3 + r() * 0.4, Math.cos(a) * 0.38], [Math.sin(a), 0.4, Math.cos(a)], 0.025, 0.12, 0xd8d070, 3, 0);
        }
        for (let i = 0; i < 6; i++) { const a = r() * TAU, h = 0.35 + r() * 0.35; k.add(ICO(0.05, 0), i % 2 ? 0x2a1438 : 0xd02a3a, {p: [Math.sin(a) * 0.4, h, Math.cos(a) * 0.4], grad: 0}); }
    },
    hedgewall(k, g, r, C) {
        k.add(BOX(1.0, 0.25, 1.0), 0x5a4a3a, {p: [0, 0.12, 0], grad: 0.3});
        for (let i = 0; i < 4; i++) k.add(ICO(0.38, 1), i % 2 ? C.wall : 0x4a8a34, {p: [-0.38 + i * 0.25, 0.62 + r() * 0.12, jitter(r, 0.15)], s: [1, 0.95, 1.25], jit: 0.12, seed: i, grad: 0.35});
        if (r() < 0.6) flower(k, jitter(r, 0.35), 0.48, 0.85, 0xff7ab0);
        if (r() < 0.5) for (let i = 0; i < 3; i++) k.add(ICO(0.045, 0), 0xd02a3a, {p: [jitter(r, 0.4), 0.7 + r() * 0.3, 0.5], grad: 0});
    },
    pillar(k, g, r) {
        k.add(CYL(0.42, 0.48, 1.15, 7), 0x9a968c, {p: [0, 0.58, 0], jit: 0.04, grad: 0.35});
        k.add(CYL(0.5, 0.46, 0.16, 7), 0xb0aca0, {p: [0, 1.2, 0], grad: 0.1});
        k.add(DOD(0.3), 0x6aa83e, {p: [0.1, 1.3, 0], s: [1.3, 0.35, 1.2], jit: 0.15});
    },
    picket(k, g, r) { // gate posts only; the leaves come from gateLeaf
        for (const sx of [1, -1]) {
            k.add(BOX(0.22, 1.3, 0.22), 0xf0ead8, {p: [sx * 1.08, 0.65, 0], grad: 0.25});
            k.add(CONE(0.17, 0.2, 4), 0xf0ead8, {p: [sx * 1.08, 1.4, 0], r: [0, PI / 4, 0], grad: 0});
        }
    },
    tuft(k, g, r) { tuft(k, r, 0, 0, 0.22, 0x5aa83a, 0x8ad04a); if (r() < 0.5) tuft(k, r, 0.15, 0.1, 0.16, 0x5aa83a, 0x8ad04a); },
    daisy(k, g, r) { for (let i = 0; i < 3; i++) flower(k, jitter(r, 0.2), jitter(r, 0.2), 0.1 + r() * 0.12, i % 2 ? 0xffffff : 0xffd0e8); tuft(k, r, 0, 0, 0.1, 0x5aa83a, 0x6abe3a); },
    clover(k, g, r) {
        for (let j = 0; j < 3; j++) {
            const x = jitter(r, 0.2), z = jitter(r, 0.2);
            for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; k.add(SPH(0.06, 5, 3), 0x4a9a3a, {p: [x + Math.sin(a) * 0.06, 0.04, z + Math.cos(a) * 0.06], s: [1, 0.25, 1], grad: 0}); }
        }
    },
    pebbles(k, g, r) { stones(k, r, 4, 0.22, 0.07, 0xa8a49a); },
    pond(k, g, r, C) { waterCell(k, g, r, C, 0); },
    // chapter 2: Mushroom Hollow
    capstone(k, g, r) {
        k.add(DOD(0.45), 0x4a4450, {p: [0, 0.3, 0], s: [1.1, 0.8, 1], r: [r(), r() * 3, r()], jit: 0.1, seed: 2, grad: 0.35});
        k.add(DOD(0.32), 0x3a6a4a, {p: [0, 0.58, 0], s: [1.2, 0.3, 1], jit: 0.15, seed: 4, grad: 0});
        for (let i = 0; i < 3; i++) shroomAt(k, g, jitter(r, 0.3), jitter(r, 0.3) + 0.15, 0.18 + r() * 0.12, 0x7affe0, true);
    },
    hollowlog(k, g, r) {
        const rad = 0.34;
        k.add(CYL(rad, rad, 0.95, 9, true), 0x5a3e2e, {r: [0, 0, PI / 2], p: [0, rad, 0], jit: 0.03, grad: 0.3});
        k.add(CYL(rad * 0.7, rad * 0.7, 0.96, 9, true), 0x2a1a14, {r: [0, 0, PI / 2], p: [0, rad, 0], grad: 0, two: true});
        for (let i = 0; i < 3; i++) k.add(SPH(0.14, 6, 3, 0, TAU, 0, PI / 2), 0xe8a050, {p: [-0.3 + i * 0.25, rad * 0.9 + i * 0.05, rad * 0.9], s: [1, 0.25, 1], grad: 0});
        shroomAt(k, g, 0.2, -0.05, 0.16, 0xff7ae0, true);
    },
    toadstools(k, g, r) {
        const caps = [0xd03a4a, 0x9a4ad0];
        shroomAt(k, g, 0, 0, 0.85, caps[Math.floor(r() * 2)], false);
        k.add(SPH(0.2, 5, 3), 0xfff4e0, {p: [0.1, 0.98, 0.18], s: [1, 0.3, 1], grad: 0});
        k.add(SPH(0.14, 5, 3), 0xfff4e0, {p: [-0.18, 0.95, -0.12], s: [1, 0.3, 1], grad: 0});
        shroomAt(k, g, 0.3, 0.22, 0.4, 0xd0603a, false);
        shroomAt(k, g, -0.28, 0.2, 0.3, 0x7affe0, true);
    },
    rootwall(k, g, r, C) {
        k.add(BOX(1.0, 1.0, 1.0), 0x3a2e2a, {p: [0, 0.5, 0], jit: 0.04, grad: 0.4});
        for (let i = 0; i < 3; i++) stick(k, [-0.5 + r() * 0.3, 0.05 + r() * 0.8, 0.5], [0.5 - r() * 0.3, 0.1 + r() * 0.8, 0.52], 0.07, 0.05, 0x6a4a34, 5);
        k.add(DOD(0.35), 0x3a5a3a, {p: [jitter(r, 0.2), 1.02, 0], s: [1.6, 0.35, 1.4], jit: 0.15});
        if (r() < 0.7) shroomAt(k, g, jitter(r, 0.3), 0.3, 0.2, 0x7affe0, true);
    },
    rootpillar(k, g, r) {
        k.add(CYL(0.4, 0.5, 1.2, 7), 0x4a3a30, {p: [0, 0.6, 0], jit: 0.06, grad: 0.4});
        stick(k, [0, 1.15, 0], [0, 1.38, 0], 0.07, 0.06, 0xf0e6d0, 5);
        g.add(SPH(0.28, 8, 3, 0, TAU, 0, PI / 2), 0x7affe0, {p: [0, 1.36, 0], s: [1, 0.6, 1], grad: -0.3});
    },
    rootgate(k, g, r) {
        for (const sx of [1, -1]) {
            k.add(CYL(0.16, 0.2, 1.3, 6), 0x5a3e2e, {p: [sx * 1.08, 0.65, 0], jit: 0.05, grad: 0.3});
            k.add(ICO(0.14, 1), 0x7affe0, {p: [sx * 1.08, 1.42, 0], grad: 0});
            g.add(ICO(0.1, 1), 0xd8fff4, {p: [sx * 1.08, 1.42, 0.06]});
        }
    },
    glowcap(k, g, r) { for (let i = 0; i < 3; i++) shroomAt(k, g, jitter(r, 0.18), jitter(r, 0.18), 0.08 + r() * 0.1, i % 2 ? 0x7affe0 : 0xb07aff, true); },
    fern(k, g, r) {
        for (let i = 0; i < 5; i++) {
            const a = i / 5 * TAU + r();
            k.add(FLAT([[0, -0.04], [0.15, -0.06], [0.32, 0], [0.15, 0.06], [0, 0.04]]), 0x3a7a4a, {r: [-PI / 2 + 0.5, a, 0], order: 'YXZ', p: [0, 0.03, 0], grad: 0, two: true});
        }
    },
    spores(k, g, r) { for (let i = 0; i < 6; i++) g.add(OCT(0.03), 0x9affea, {p: [jitter(r, 0.3), 0.15 + r() * 0.5, jitter(r, 0.3)]}); },
    darkpool(k, g, r, C) { waterCell(k, g, r, C, 1); },
    // chapter 3: Sunken Pond
    mossrock(k, g, r) {
        k.add(DOD(0.48), 0x6a6a5a, {p: [0, 0.28, 0], s: [1.1, 0.7, 1.05], r: [r(), r() * 3, r()], jit: 0.12, seed: 5, grad: 0.4});
        k.add(DOD(0.4), 0x5a8a3a, {p: [0, 0.48, -0.05], s: [1.2, 0.35, 1.1], jit: 0.15, seed: 6, grad: 0});
        stones(k, r, 2, 0.4, 0.1, 0x7a7a6a);
    },
    driftwood(k, g, r) {
        stick(k, [-0.48, 0.2, -0.1], [0.48, 0.26, 0.1], 0.2, 0.17, 0xb8a888, 7);
        stick(k, [0.15, 0.25, 0.02], [0.35, 0.5, -0.25], 0.07, 0.04, 0xa89878, 4);
        k.add(DOD(0.12), 0x5a8a3a, {p: [-0.2, 0.4, 0], s: [1.5, 0.4, 1], grad: 0});
    },
    reeds(k, g, r) {
        const n = 9 + Math.floor(r() * 4);
        for (let i = 0; i < n; i++) {
            const a = r() * TAU, d = r() * 0.38, h = 0.7 + r() * 0.6, x = Math.sin(a) * d, z = Math.cos(a) * d;
            const lx = jitter(r, 0.12), lz = jitter(r, 0.12);
            stick(k, [x, 0, z], [x + lx, h, z + lz], 0.035, 0.015, i % 3 ? 0x6a9a3a : 0x8ab04a, 3);
            if (r() < 0.45) k.add(CYL(0.05, 0.05, 0.22, 5), 0x7a4a2a, {p: [x + lx * 0.85, h * 0.85, z + lz * 0.85], grad: 0.2});
        }
        for (let i = 0; i < 4; i++) { const a = r() * TAU; k.add(CONE(0.07, 0.5, 3), 0x5a8a3a, {p: [Math.sin(a) * 0.3, 0.22, Math.cos(a) * 0.3], r: [Math.cos(a) * 0.4, 0, -Math.sin(a) * 0.4], s: [1, 1, 0.3]}); }
    },
    reedwall(k, g, r, C) {
        k.add(BOX(1.0, 0.45, 1.0), 0x5a4a32, {p: [0, 0.22, 0], jit: 0.05, grad: 0.35});
        for (let i = 0; i < 10; i++) {
            const x = -0.45 + i * 0.1 + jitter(r, 0.03), z = jitter(r, 0.35), h = 0.9 + r() * 0.4;
            stick(k, [x, 0.4, z], [x + jitter(r, 0.08), h, z + jitter(r, 0.08)], 0.04, 0.018, i % 3 ? 0x6a9a3a : 0x8ab04a, 3);
            if (i % 3 === 0) k.add(CYL(0.05, 0.05, 0.2, 5), 0x7a4a2a, {p: [x, h - 0.1, z], grad: 0.2});
        }
    },
    stump(k, g, r) {
        k.add(CYL(0.4, 0.5, 0.9, 8), (x, y, z, nx, ny) => (ny > 0.9 ? 0xd0b07a : 0x6a5032), {p: [0, 0.45, 0], jit: 0.05, grad: 0.35});
        k.add(TOR(0.24, 0.02, 3, 8), 0xa8804a, {r: [PI / 2, 0, 0], p: [0, 0.91, 0], grad: 0});
    },
    stakegate(k, g, r) {
        for (const sx of [1, -1]) {
            stick(k, [sx * 1.08, 0, 0], [sx * 1.08, 1.3, 0], 0.13, 0.11, 0x6a5032, 6);
            k.add(CONE(0.11, 0.2, 6), 0x6a5032, {p: [sx * 1.08, 1.4, 0], grad: 0});
            k.add(TOR(0.13, 0.03, 3, 8), 0xc8b080, {r: [PI / 2, 0, 0], p: [sx * 1.08, 0.9, 0], grad: 0});
        }
    },
    lilypad(k, g, r) {
        for (let i = 0; i < 2; i++) {
            const x = jitter(r, 0.2), z = jitter(r, 0.2), s = 0.15 + r() * 0.08;
            k.add(new THREE.CircleGeometry(s, 9, 0.4, TAU - 0.4), 0x4a9a3a, {r: [-PI / 2, 0, 0], p: [x, 0.02, z], grad: 0});
        }
        if (r() < 0.5) flower(k, 0, 0, 0.05, 0xffb0d0);
    },
    cattail(k, g, r) { for (let i = 0; i < 3; i++) { const x = jitter(r, 0.1), z = jitter(r, 0.1), h = 0.35 + r() * 0.2; stick(k, [x, 0, z], [x, h, z], 0.02, 0.012, 0x6a9a3a, 3); k.add(CYL(0.035, 0.035, 0.12, 5), 0x7a4a2a, {p: [x, h - 0.06, z]}); } },
    mudpuddle(k, g, r) { k.add(DISC(0.3, 9), 0x5a4a32, {r: [-PI / 2, 0, 0], p: [0, 0.01, 0], s: [1, 0.7, 1], grad: 0}); for (let i = 0; i < 3; i++) k.add(SPH(0.04, 5, 3, 0, TAU, 0, PI / 2), 0x8a7a5a, {p: [jitter(r, 0.15), 0.01, jitter(r, 0.1)], grad: 0}); },
    pondwater(k, g, r, C) { waterCell(k, g, r, C, 2); },
    // chapter 4: Old Greenhouse
    pot(k, g, r) {
        k.add(LATHE([[0, 0], [0.32, 0], [0.42, 0.55], [0.46, 0.58], [0.46, 0.68], [0.4, 0.68], [0.38, 0.62], [0, 0.62]], 10), 0xc8643a, {grad: 0.3});
        k.add(DISC(0.38, 10), 0x4a3424, {r: [-PI / 2, 0, 0], p: [0, 0.64, 0], grad: 0});
        const kind = Math.floor(r() * 3);
        if (kind === 0) for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; k.add(SPH(0.18, 5, 3), 0x4aa83a, {p: [Math.sin(a) * 0.15, 0.85, Math.cos(a) * 0.15], s: [1, 0.35, 1.8], r: [0.6, a, 0], order: 'YXZ', grad: 0}); }
        else if (kind === 1) { stick(k, [0, 0.6, 0], [0, 1.1, 0], 0.11, 0.1, 0x5aa83a, 6); for (let i = 0; i < 6; i++) spikeAt(k, [Math.sin(i) * 0.1, 0.7 + i * 0.07, Math.cos(i) * 0.1], [Math.sin(i), 0.2, Math.cos(i)], 0.02, 0.08, 0xf0f0d0, 3, 0); flower(k, 0, 0, 1.15, 0xff7ab0); }
        else { k.add(ICO(0.34, 1), 0x3a8a3a, {p: [0, 0.92, 0], jit: 0.12, grad: 0.3}); for (let i = 0; i < 4; i++) k.add(ICO(0.05, 0), 0xff5a3a, {p: [jitter(r, 0.25), 0.95 + jitter(r, 0.15), jitter(r, 0.25) + 0.1], grad: 0}); }
    },
    planter(k, g, r) {
        k.add(BOX(0.95, 0.45, 0.6), 0x9a6a3e, {p: [0, 0.22, 0], grad: 0.3, vary: 0.08});
        for (const z of [-0.29, 0.29]) k.add(BOX(0.97, 0.06, 0.04), 0x7a4a2a, {p: [0, 0.42, z], grad: 0});
        k.add(BOX(0.88, 0.04, 0.52), 0x4a3424, {p: [0, 0.44, 0], grad: 0});
        for (let i = 0; i < 4; i++) { const x = -0.33 + i * 0.22; stick(k, [x, 0.44, 0], [x, 0.62, 0], 0.02, 0.015, 0x5aa83a, 3); k.add(SPH(0.07, 5, 3), 0x6abe3a, {p: [x + 0.05, 0.62, 0], s: [1.4, 0.4, 0.8], grad: 0}); k.add(SPH(0.07, 5, 3), 0x6abe3a, {p: [x - 0.05, 0.6, 0], s: [1.4, 0.4, 0.8], grad: 0}); }
    },
    pottedshrub(k, g, r) {
        for (const [x, z, s] of [[-0.2, 0.15, 0.8], [0.22, -0.1, 1], [-0.05, -0.25, 0.6]]) {
            k.add(LATHE([[0, 0], [0.22 * s, 0], [0.28 * s, 0.38 * s], [0.3 * s, 0.42 * s], [0, 0.42 * s]], 8), 0xb8583a, {p: [x, 0, z], grad: 0.3});
            k.add(ICO(0.26 * s, 1), 0x3a8a3a, {p: [x, 0.58 * s, z], jit: 0.12, grad: 0.3});
        }
    },
    glasswall(k, g, r, C) {
        k.add(BOX(1.0, 0.55, 1.0), (x, y, z) => ((Math.round((y + 0.02) * 9) + (Math.abs(Math.round(x * 4)) % 2)) % 2 ? C.wall : 0xa8583a), {p: [0, 0.27, 0], grad: 0.25, vary: 0.04});
        k.add(BOX(1.0, 0.06, 1.02), 0xe8e0d0, {p: [0, 0.57, 0], grad: 0});
        k.add(BOX(0.06, 0.65, 0.06), 0xf4f4f0, {p: [-0.47, 0.9, 0.2], grad: 0});
        k.add(BOX(1.0, 0.05, 0.06), 0xf4f4f0, {p: [0, 1.2, 0.2], grad: 0});
        g.add(BOX(0.9, 0.6, 0.02), 0xc8f0ff, {p: [0.03, 0.9, 0.2]});
    },
    brickpillar(k, g, r, C) {
        k.add(BOX(0.9, 1.3, 0.9), (x, y) => (Math.round(y * 9) % 2 ? C.wall : 0xa8583a), {p: [0, 0.65, 0], grad: 0.3});
        k.add(BOX(1.0, 0.1, 1.0), 0xe8e0d0, {p: [0, 1.33, 0], grad: 0});
        k.add(LATHE([[0, 0], [0.18, 0], [0.22, 0.24], [0, 0.24]], 8), 0xc8643a, {p: [0, 1.38, 0], grad: 0.3});
        k.add(ICO(0.18, 1), 0x4aa83a, {p: [0, 1.72, 0], jit: 0.1});
    },
    glassdoor(k, g, r) {
        for (const sx of [1, -1]) k.add(BOX(0.2, 1.4, 0.2), 0xf4f4f0, {p: [sx * 1.08, 0.7, 0], grad: 0.2});
        k.add(BOX(2.36, 0.16, 0.2), 0xf4f4f0, {p: [0, 1.46, 0], grad: 0.1});
    },
    potlet(k, g, r) {
        k.add(LATHE([[0, 0], [0.1, 0], [0.13, 0.16], [0, 0.16]], 7), 0xc8643a, {grad: 0.3});
        k.add(SPH(0.08, 5, 3), 0x5aa83a, {p: [0, 0.2, 0], s: [1.3, 0.6, 1.3]});
        if (r() < 0.5) k.add(LATHE([[0, 0], [0.1, 0], [0.13, 0.16], [0, 0.16]], 7), 0xb8583a, {p: [0.18, 0, 0.1], r: [PI / 2, 0, 0.4], grad: 0.3});
    },
    leaves(k, g, r) { for (let i = 0; i < 4; i++) k.add(FLAT([[0, -0.05], [0.1, -0.06], [0.2, 0], [0.1, 0.06], [0, 0.05]]), i % 2 ? 0xd89a3a : 0x8ab83a, {r: [-PI / 2, r() * TAU, 0], order: 'YXZ', p: [jitter(r, 0.25), 0.012 + i * 0.002, jitter(r, 0.25)], grad: 0, two: true}); },
    trowel(k, g, r) {
        stick(k, [-0.2, 0.03, 0], [0.02, 0.03, 0], 0.03, 0.03, 0xd0402a, 5);
        k.add(FLAT([[0, -0.07], [0.18, -0.05], [0.24, 0], [0.18, 0.05], [0, 0.07]]), 0xc0c8d4, {r: [-PI / 2, 0, 0], p: [0.02, 0.03, 0], grad: 0, two: true});
    },
    tray(k, g, r, C) { waterCell(k, g, r, C, 3); },
    // chapter 5: Moonlit Attic
    crate(k, g, r) {
        const cardboard = r() < 0.5;
        if (cardboard) {
            k.add(BOX(0.85, 0.6, 0.8), 0xc8a06a, {p: [0, 0.3, 0], r: [0, jitter(r, 0.15), 0], grad: 0.3});
            k.add(BOX(0.86, 0.02, 0.1), 0xe8d8b0, {p: [0, 0.61, 0], grad: 0});
            k.add(BOX(0.5, 0.4, 0.45), 0xb8905a, {p: [0.1, 0.8, -0.05], r: [0, 0.4, 0], grad: 0.3});
        } else {
            k.add(BOX(0.85, 0.75, 0.85), 0x9a7048, {p: [0, 0.375, 0], grad: 0.3});
            for (const y of [0.1, 0.65]) k.add(BOX(0.87, 0.08, 0.87), 0x6a4a2e, {p: [0, y, 0], grad: 0});
            k.add(BOX(0.08, 0.75, 0.87), 0x6a4a2e, {p: [0, 0.375, 0], r: [0, 0, 0.75], grad: 0});
        }
    },
    books(k, g, r) {
        const cols = [0xb03a3a, 0x3a5ab0, 0x3a8a4a, 0xd8a03a, 0x7a3a8a];
        let y = 0;
        for (let i = 0; i < 4; i++) {
            const h = 0.12 + r() * 0.06;
            k.add(BOX(0.85 - i * 0.06, h, 0.55 - i * 0.03), cols[Math.floor(r() * 5)], {p: [jitter(r, 0.05), y + h / 2, jitter(r, 0.05)], r: [0, jitter(r, 0.2), 0], grad: 0.2});
            k.add(BOX(0.8 - i * 0.06, h * 0.8, 0.02), 0xf4ecd8, {p: [0, y + h / 2, 0.28 - i * 0.015], grad: 0});
            y += h;
        }
        if (r() < 0.5) { k.add(CYL(0.08, 0.08, 0.14, 8), 0xf0e8d8, {p: [0.15, y + 0.07, 0]}); g.add(CONE(0.04, 0.1, 5), 0xffd060, {p: [0.15, y + 0.2, 0]}); }
    },
    trunk(k, g, r) {
        k.add(BOX(0.95, 0.5, 0.65), 0x5a3a5a, {p: [0, 0.25, 0], grad: 0.3});
        k.add(CYL(0.325, 0.325, 0.95, 8, false), 0x6a4a6a, {r: [0, 0, PI / 2], p: [0, 0.5, 0], s: [1, 1, 1], grad: 0.1});
        for (const x of [-0.35, 0.35]) k.add(BOX(0.06, 0.52, 0.67), P.gold, {p: [x, 0.25, 0], grad: 0});
        k.add(BOX(0.12, 0.14, 0.04), P.gold, {p: [0, 0.42, 0.34], grad: 0});
    },
    plankwall(k, g, r, C) {
        for (let i = 0; i < 4; i++) k.add(BOX(1.0, 0.26, 1.0), i % 2 ? C.wall : 0x5a4650, {p: [0, 0.14 + i * 0.27, 0], grad: 0.2, vary: 0.06});
        k.add(BOX(0.14, 1.12, 0.14), 0x3a2a30, {p: [0.43, 0.56, 0.45], grad: 0.2});
        if (r() < 0.4) k.add(FLAT([[0, 0], [0.45, 0], [0, -0.45]]), 0xe8e8f0, {p: [-0.5, 1.05, 0.51], grad: 0, two: true});
    },
    beam(k, g, r, C) {
        k.add(BOX(0.8, 1.4, 0.8), 0x4a3a30, {p: [0, 0.7, 0], grad: 0.3});
        k.add(CYL(0.08, 0.08, 0.12, 8), 0xf0e8d8, {p: [0, 1.46, 0]});
        g.add(CONE(0.05, 0.14, 5), 0xffc850, {p: [0, 1.6, 0]});
    },
    atticdoor(k, g, r) {
        for (const sx of [1, -1]) k.add(BOX(0.2, 1.45, 0.24), 0x4a3a30, {p: [sx * 1.08, 0.72, 0], grad: 0.2});
        k.add(BOX(2.36, 0.18, 0.24), 0x4a3a30, {p: [0, 1.5, 0], grad: 0.1});
    },
    cobweb(k, g, r) {
        for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; stick(k, [0, 0.01, 0], [Math.sin(a) * 0.35, 0.01, Math.cos(a) * 0.35], 0.006, 0.006, 0xe8e8f4, 3); }
        for (const rr of [0.12, 0.22, 0.32]) k.add(TOR(rr, 0.006, 3, 6), 0xe8e8f4, {r: [PI / 2, 0, 0], p: [0, 0.012, 0], grad: 0});
    },
    candle(k, g, r) {
        k.add(CYL(0.12, 0.13, 0.04, 8), 0x9a8a7a, {p: [0, 0.02, 0]});
        k.add(CYL(0.05, 0.05, 0.18, 7), 0xf4ecd8, {p: [0, 0.13, 0]});
        g.add(CONE(0.035, 0.09, 5), 0xffc850, {p: [0, 0.27, 0]});
    },
    spool(k, g, r) { k.add(CYL(0.06, 0.06, 0.12, 8), [0xd04a4a, 0x4a7ad0, 0xe0c04a][Math.floor(r() * 3)], {p: [0, 0.06, 0], r: [0, 0, PI / 2]}); for (const sx of [1, -1]) k.add(CYL(0.09, 0.09, 0.02, 8), 0xc8a070, {p: [sx * 0.07, 0.09 - 0.03, 0], r: [0, 0, PI / 2]}); },
    button(k, g, r) { for (let i = 0; i < 2; i++) { k.add(CYL(0.07, 0.07, 0.025, 8), i ? 0x4a8ad0 : 0xd04a6a, {p: [jitter(r, 0.15), 0.013, jitter(r, 0.15)], grad: 0}); } },
    gap(k, g, r, C) { waterCell(k, g, r, C, 4); },
    // shared
    rock(k, g, r) { PROPS.stone(k, g, r); },
};

// A 1x1 m water cell, its top at y 0.015: a still surface with a few glints.
function waterCell(k, g, r, C, style) {
    if (style === 4) { // the attic's gap between floorboards: a dark drop with broken ends
        k.add(BOX(1.0, 0.02, 1.0), 0x141018, {p: [0, 0.005, 0], grad: 0, vary: 0});
        for (const sx of [1, -1]) k.add(BOX(0.18, 0.04, 0.2 + r() * 0.15), 0x6a4a34, {p: [sx * (0.3 + r() * 0.1), 0.01, 0.4], r: [0, jitter(r, 0.3), 0], grad: 0});
        return;
    }
    const base = C.water, light = new THREE.Color(base).offsetHSL(0, -0.05, 0.14).getHex();
    k.add(BOX(1.0, 0.02, 1.0), base, {p: [0, 0.005, 0], grad: 0, vary: 0.02});
    for (let i = 0; i < 2; i++) k.add(RING(0.06 + i * 0.04, 0.08 + i * 0.04, 10), light, {r: [-PI / 2, 0, 0], p: [jitter(r, 0.3), 0.017, jitter(r, 0.3)], grad: 0, vary: 0});
    if (style === 1) for (let i = 0; i < 3; i++) g.add(OCT(0.025), 0x9affea, {p: [jitter(r, 0.4), 0.02, jitter(r, 0.4)]});
    if (style === 2 && r() < 0.5) k.add(new THREE.CircleGeometry(0.16, 9, 0.4, TAU - 0.4), 0x4a9a3a, {r: [-PI / 2, 0, 0], p: [jitter(r, 0.25), 0.02, jitter(r, 0.25)], grad: 0});
}

// The water rim, 1 m along X at z 0, water on the -Z side.
function bankEdge(k, g, r, C, ch) {
    const lip = [0x8a8a7a, 0x3a2e2a, 0x6a5a3a, 0xe8e0d0, 0x6a4a34][ch - 1];
    k.add(BOX(1.0, 0.06, 0.16), lip, {p: [0, 0.03, 0.0], grad: 0.2});
    if (ch === 4) return;
    if (ch === 5) { k.add(BOX(1.0, 0.03, 0.1), 0x8a6448, {p: [0, 0.02, 0.1], grad: 0}); return; }
    for (let i = 0; i < 3; i++) k.add(DOD(0.06 + r() * 0.05), ch === 2 ? 0x4a4450 : 0x9a968c, {p: [-0.35 + i * 0.35 + jitter(r, 0.1), 0.04, jitter(r, 0.04)], s: [1.2, 0.6, 1], jit: 0.1, seed: i, grad: 0.3});
    if (ch === 1 || ch === 3) tuft(k, r, jitter(r, 0.4), 0.06, 0.16, ch === 3 ? 0x6a9a3a : 0x5aa83a, 0x8ad04a);
}

// Role kinds per chapter: what fills each grid cell and edge.
const ROLES = {
    1: {rock: ['stone'], log: ['log'], hedge: ['bramble'], water: ['pond'], wall: ['hedgewall'], corner: ['pillar'], gate: 'picket', deco: ['tuft', 'tuft', 'daisy', 'clover', 'pebbles']},
    2: {rock: ['capstone'], log: ['hollowlog'], hedge: ['toadstools'], water: ['darkpool'], wall: ['rootwall'], corner: ['rootpillar'], gate: 'rootgate', deco: ['glowcap', 'fern', 'spores', 'glowcap']},
    3: {rock: ['mossrock'], log: ['driftwood'], hedge: ['reeds'], water: ['pondwater'], wall: ['reedwall'], corner: ['stump'], gate: 'stakegate', deco: ['lilypad', 'cattail', 'mudpuddle', 'pebbles']},
    4: {rock: ['pot'], log: ['planter'], hedge: ['pottedshrub'], water: ['tray'], wall: ['glasswall'], corner: ['brickpillar'], gate: 'glassdoor', deco: ['potlet', 'leaves', 'leaves', 'trowel']},
    5: {rock: ['crate'], log: ['books'], hedge: ['trunk'], water: ['gap'], wall: ['plankwall'], corner: ['beam'], gate: 'atticdoor', deco: ['cobweb', 'candle', 'spool', 'button']},
};
const PROP_ALIAS = {boulder: 'stone', bush: 'bramble', brambles: 'bramble', grass: 'tuft', flower: 'daisy', flowers: 'daisy', mushroom: 'toadstools',
    mushrooms: 'toadstools', glowcaps: 'glowcap', reed: 'reeds', lily: 'lilypad', lilies: 'lilypad', box: 'crate', boxes: 'crate', chest: 'trunk',
    web: 'cobweb', cobwebs: 'cobweb', pots: 'pot', planters: 'planter', drift: 'driftwood', logs: 'log'};
/** Every prop kind createProp knows by name, plus the role kinds. */
export const PROP_KINDS = [...Object.keys(PROPS), 'hedge', 'water', 'bank', 'wall', 'corner', 'gate', 'deco'];

// One leaf of a gate (pivot at its hinge, spanning +X by w), styled per chapter.
function gateLeaf(ch, w) {
    return geo('gate.leaf' + ch + '.' + w, () => {
        const k = kit();
        if (ch === 1) { // white pickets on two rails
            for (let i = 0; i < 4; i++) { const x = 0.12 + i * (w - 0.2) / 3; k.add(BOX(0.12, 0.95, 0.06), 0xf4eedc, {p: [x, 0.55, 0], grad: 0.2}); k.add(CONE(0.085, 0.12, 4), 0xf4eedc, {p: [x, 1.08, 0], r: [0, PI / 4, 0], grad: 0}); }
            for (const y of [0.35, 0.8]) k.add(BOX(w - 0.05, 0.09, 0.05), 0xe0d8c4, {p: [w / 2, y, -0.04], grad: 0});
        } else if (ch === 2) { // woven roots
            for (let i = 0; i < 4; i++) stick(k, [0.05, 0.2 + i * 0.28, 0], [w - 0.05, 0.25 + i * 0.28, 0], 0.06, 0.05, i % 2 ? 0x6a4a34 : 0x5a3e2e, 5);
            for (let i = 0; i < 3; i++) stick(k, [0.15 + i * 0.35, 0.05, 0.03], [0.2 + i * 0.35, 1.15, 0.03], 0.045, 0.04, 0x4a3426, 5);
        } else if (ch === 3) { // lashed stakes
            for (let i = 0; i < 5; i++) { const x = 0.1 + i * (w - 0.15) / 4; stick(k, [x, 0.05, 0], [x, 1.05 + (i % 2) * 0.1, 0], 0.06, 0.05, 0x7a5a3a, 5); k.add(CONE(0.05, 0.12, 5), 0x7a5a3a, {p: [x, 1.15 + (i % 2) * 0.1, 0], grad: 0}); }
            k.add(BOX(w, 0.06, 0.06), 0xc8b080, {p: [w / 2, 0.75, 0.05], grad: 0});
        } else if (ch === 4) { // a glass door in a white frame
            k.add(BOX(w - 0.04, 0.08, 0.06), 0xf4f4f0, {p: [w / 2, 0.08, 0], grad: 0});
            k.add(BOX(w - 0.04, 0.08, 0.06), 0xf4f4f0, {p: [w / 2, 1.3, 0], grad: 0});
            for (const x of [0.04, w - 0.04]) k.add(BOX(0.07, 1.3, 0.06), 0xf4f4f0, {p: [x, 0.69, 0], grad: 0});
            k.add(BOX(w - 0.08, 0.06, 0.05), 0xf4f4f0, {p: [w / 2, 0.7, 0], grad: 0});
            k.add(BOX(w - 0.1, 1.15, 0.02), 0xbfe8f8, {p: [w / 2, 0.69, 0], grad: 0});
            k.add(SPH(0.04, 5, 3), P.gold, {p: [w - 0.14, 0.7, 0.05]});
        } else { // planks with iron bands
            for (let i = 0; i < 3; i++) k.add(BOX((w - 0.04) / 3 - 0.02, 1.3, 0.07), i % 2 ? 0x7a5a42 : 0x6a4a36, {p: [0.02 + (i + 0.5) * (w - 0.04) / 3, 0.66, 0], grad: 0.2});
            for (const y of [0.3, 1.0]) k.add(BOX(w - 0.04, 0.07, 0.09), 0x3a3440, {p: [w / 2, y, 0], grad: 0});
            k.add(TOR(0.06, 0.015, 3, 8), P.gold, {p: [w - 0.18, 0.66, 0.06], grad: 0});
        }
        return k.build();
    });
}

/**
 * A prop in world metres, base on the ground at the origin. Role kinds (rock, log, hedge,
 * water, bank, wall, corner, gate, deco) take their look from `chapter` (1..5); named kinds
 * (PROP_KINDS) keep theirs. rng (0..1, default Math.random) picks one of three cached variants.
 * A gate is 2 m wide along X; obj.userData.setOpen(f) swings it (0 closed .. 1 open).
 * @param {string} kind
 * @param {() => number} [rng]
 * @param {number|string|object} [chapter]
 * @returns {THREE.Object3D}
 */
export function createProp(kind, rng = Math.random, chapter = 1) {
    const ch = chapterOf(chapter), R = ROLES[ch], C = P.chapters[ch];
    let id = String(kind || 'rock').toLowerCase();
    if (id === 'hedge' || id === 'bush') id = 'hedge';
    const role = R[id] !== undefined ? R[id] : null;
    if (role) id = typeof role === 'string' ? role : role[Math.floor(rng() * role.length) % role.length];
    else if (id !== 'bank' && !PROPS[id]) id = PROP_ALIAS[id] || (PROPS[id.replace(/s$/, '')] ? id.replace(/s$/, '') : R.rock[0]);
    const v = Math.floor(rng() * 3) % 3;
    const key = 'prop.' + id + '.' + ch + '.' + v;
    let pair = GEO.get(key);
    if (!pair) {
        const k = kit(), g = kit(), r = seeded(hash(id.length * 31, id.charCodeAt(0) * 7 + ch, v + id.charCodeAt(id.length - 1)) * 4294967296);
        if (id === 'bank') bankEdge(k, g, r, C, ch); else PROPS[id](k, g, r, C);
        pair = [k.pos.length ? k.build() : null, g.pos.length ? g.build() : null];
        GEO.set(key, pair);
    }
    const obj = new THREE.Group();
    obj.name = id;
    if (pair[0]) obj.add(new THREE.Mesh(pair[0], M.toon));
    if (pair[1]) obj.add(new THREE.Mesh(pair[1], M.glow));
    if (id === R.gate) {
        const w = 0.98;
        const hL = new THREE.Group(), hR = new THREE.Group();
        hL.position.set(-0.98, 0, 0); hR.position.set(0.98, 0, 0);
        const lL = new THREE.Mesh(gateLeaf(ch, w), M.toon), lR = new THREE.Mesh(gateLeaf(ch, w), M.toon);
        lR.scale.x = -1;
        hL.add(lL); hR.add(lR);
        obj.add(hL, hR);
        // swings away from the room (toward -Z)
        obj.userData.setOpen = f => { const a = smooth(f) * 1.75; hL.rotation.y = a; hR.rotation.y = -a; };
        obj.userData.setOpen(0);
    }
    return obj;
}

// ---------- shots and pickups

// Element tints: [bright core, rim].
const ELEMENT = {fire: [P.fireCore, P.fire], frost: [P.frostCore, P.frost], poison: [P.poisonCore, P.poison], bolt: [P.boltCore, P.bolt]};
// An enemy bullet: a bright unlit core and a baked dark outline, so it reads on any floor.
function orbGeo(key, core, rim, edge, extra) {
    return geo('shot.' + key, () => {
        const k = kit();
        k.add(ICO(1.22, 1), edge, {inv: true, grad: 0, vary: 0});
        k.add(ICO(1, 1), (x, y, z) => (y > 0.6 && x < -0.05 && z > 0 ? 0xffffff : y > -0.35 ? core : rim), {grad: 0, vary: 0});
        if (extra) extra(k);
        return k.build();
    });
}
function quillShotGeo(elem) {
    return geo('shot.quill.' + (elem || ''), () => {
        const k = kit(), e = ELEMENT[elem];
        // point leads along +Z; about 0.6 m long
        k.add(CONE(0.055, 0.42, 5), e ? e[0] : P.quillTip, {r: [PI / 2, 0, 0], p: [0, 0, 0.12], grad: 0});
        k.add(CONE(0.06, 0.22, 5), e ? e[1] : P.quill, {r: [-PI / 2, 0, 0], p: [0, 0, -0.2], grad: 0});
        // an element quill trails a little glowing bead
        if (e) k.add(ICO(0.075, 1), e[1], {p: [0, 0, -0.33], s: [1, 1, 1.6], grad: 0, vary: 0});
        return k.build();
    });
}
const SHOTS = {
    // hero shots, world size, travelling along +Z
    quill: e => [quillShotGeo(e), ELEMENT[e] ? M.glow : M.toon],
    burr: e => [geo('shot.burr.' + (e || ''), () => {
        const k = kit(), c = ELEMENT[e];
        k.add(ICO(0.12, 0), c ? c[1] : P.burr, {grad: 0});
        for (let i = 0; i < 12; i++) { const d = fibo(12, i); spikeAt(k, [d[0] * 0.1, d[1] * 0.1, d[2] * 0.1], d, 0.035, 0.1, c ? c[0] : 0xe8f0a0, 3, 0); }
        return k.build();
    }), ELEMENT[e] ? M.glow : M.toon],
    acorn: e => [geo('shot.acorn.' + (e || ''), () => {
        const k = kit(), c = ELEMENT[e];
        k.add(SPH(0.15, 7, 5), c ? c[1] : P.acorn, {s: [0.9, 0.9, 1.15], p: [0, 0, 0.03], grad: 0.15});
        k.add(SPH(0.16, 7, 3, 0, TAU, 0, PI / 2), c ? c[0] : P.acornCap, {r: [-PI / 2, 0, 0], p: [0, 0, -0.05], s: [1, 0.7, 1], grad: 0});
        spikeAt(k, [0, 0, 0.19], [0, 0, 1], 0.03, 0.06, c ? c[0] : P.acornCap, 4, 0);
        return k.build();
    }), ELEMENT[e] ? M.glow : M.toon],
    leaf: e => [geo('shot.leaf.' + (e || ''), () => {
        const k = kit(), c = ELEMENT[e];
        const pts = [[0, -0.32], [0.12, -0.2], [0.15, 0.02], [0.09, 0.22], [0, 0.34], [-0.09, 0.22], [-0.15, 0.02], [-0.12, -0.2]];
        k.add(FLAT(pts), (x) => (c ? (x > 0 ? c[0] : c[1]) : x > 0 ? P.leaf : P.leafDark), {r: [-PI / 2, 0, 0], grad: 0, two: true});
        stick(k, [0, 0.02, 0.3], [0, 0.02, -0.38], 0.012, 0.01, c ? c[1] : 0x2e6a1a, 3);
        return k.build();
    }), ELEMENT[e] ? M.glow : M.toon],
    // a buddy's sunflower seed
    seed: e => [geo('shot.seed.' + (e || ''), () => {
        const k = kit(), c = ELEMENT[e];
        k.add(SPH(0.07, 6, 4), (x) => (c ? c[0] : Math.abs(x) < 0.02 ? 0xf4ecd8 : 0x3a3030), {s: [0.7, 0.45, 1.4], grad: 0});
        return k.build();
    }), ELEMENT[e] ? M.glow : M.toon],
    // the leaves skill: a bigger, glossy leaf that circles Quillby
    orbit: e => [geo('shot.orbit.' + (e || ''), () => {
        const k = kit(), c = ELEMENT[e];
        const pts = [[0, -0.4], [0.16, -0.24], [0.2, 0.02], [0.12, 0.28], [0, 0.42], [-0.12, 0.28], [-0.2, 0.02], [-0.16, -0.24]];
        k.add(FLAT(pts), (x) => (c ? (x > 0 ? c[0] : c[1]) : x > 0 ? 0x8ae04a : 0x4aa82a), {r: [-PI / 2, 0, 0], grad: 0, two: true});
        stick(k, [0, 0.02, 0.38], [0, 0.02, -0.5], 0.016, 0.012, c ? c[1] : 0x2e6a1a, 3);
        return k.build();
    }), ELEMENT[e] ? M.glow : M.toon],
    // enemy bullets, radius 1 (scale by the bullet's r)
    slime: () => [orbGeo('slime', 0xd8ff5a, 0x8ad02a, 0x1e3a0a, k => k.add(ICO(0.45, 0), 0xb8f040, {p: [0, -0.1, -1.05], s: [1, 1, 1.5], grad: 0})), M.glow],
    bubble: () => [orbGeo('bubble', 0xb8f4ff, 0x5ac8f0, 0x0a2a4a, k => k.add(OCT(0.3), 0xffffff, {p: [-0.45, 0.6, 0.55], grad: 0})), M.glow],
    web: () => [orbGeo('web', 0xffffff, 0xe0d8f0, 0x3a1a5a, k => { for (let i = 0; i < 3; i++) k.add(TOR(1.02, 0.07, 3, 12), 0xb8a0d8, {r: [i * 1.05, i * 0.7, 0], grad: 0, vary: 0}); }), M.glow],
    dust: () => [orbGeo('dust', 0xf0dcff, 0xb48af0, 0x2a1250, k => { for (let i = 0; i < 4; i++) { const d = fibo(4, i); k.add(OCT(0.32), 0xffffff, {p: [d[0] * 1.05, d[1] * 1.05, d[2] * 1.05], grad: 0}); } }), M.glow],
    thorn: () => [geo('shot.thorn', () => {
        const k = kit();
        k.add(new THREE.ConeGeometry(0.85, 2.5, 6), 0x1a2a0a, {inv: true, r: [PI / 2, 0, 0], p: [0, 0, 0.05], grad: 0});
        k.add(new THREE.ConeGeometry(0.68, 2.1, 6), (x, y, z) => (z > 0.3 ? 0xffffa0 : 0xd8f04a), {r: [PI / 2, 0, 0], p: [0, 0, 0.1], grad: 0, vary: 0});
        return k.build();
    }), M.glow],
    ember: () => [orbGeo('ember', 0xfff27a, 0xffa02a, 0x5a1a00), M.glow],
    clod: () => [orbGeo('clod', 0xffc27a, 0xd07a3a, 0x2a1406, k => { for (let i = 0; i < 3; i++) { const d = fibo(3, i); k.add(DOD(0.4), 0xa0582a, {p: [d[0] * 0.85, d[1] * 0.85, d[2] * 0.85], grad: 0}); } }), M.glow],
    sting: () => [geo('shot.sting', () => {
        const k = kit();
        k.add(OCT(1), 0x3a1a00, {inv: true, s: [0.7, 0.7, 1.7], grad: 0});
        k.add(OCT(0.85), (x, y, z) => (z > 0.3 ? 0xffffff : 0xffd23a), {s: [0.6, 0.6, 1.6], grad: 0, vary: 0});
        return k.build();
    }), M.glow],
    orb: () => [orbGeo('orb', 0xffb0e0, 0xff4aa8, 0x3a0a2a), M.glow],
    // a crescent flying along +Z, horns trailing
    moon: () => [geo('shot.moon', () => {
        const k = kit();
        k.add(new THREE.RingGeometry(0.62, 1.12, 16, 1, PI * 0.05, PI * 0.9), 0x1a1040, {r: [-PI / 2, 0, PI], s: [1, 1, 1], p: [0, -0.01, 0], grad: 0, two: true});
        k.add(new THREE.RingGeometry(0.72, 1.0, 16, 1, PI * 0.1, PI * 0.8), (x, y, z) => (z > 0.75 ? 0xffffff : 0xc8f0ff), {r: [-PI / 2, 0, PI], grad: 0, two: true, vary: 0});
        return k.build(0, 0, -0.5);
    }), M.glow],
    shear: () => [geo('shot.shear', () => {
        const k = kit();
        k.add(new THREE.RingGeometry(0.55, 1.12, 14, 1, PI * 0.08, PI * 0.84), 0x0a2a1a, {r: [-PI / 2, 0, PI], p: [0, -0.01, 0], grad: 0, two: true});
        k.add(new THREE.RingGeometry(0.66, 1.0, 14, 1, PI * 0.12, PI * 0.76), (x, y, z) => (z > 0.8 ? 0xffffff : 0xb8ff8a), {r: [-PI / 2, 0, PI], grad: 0, two: true, vary: 0});
        return k.build(0, 0, -0.5);
    }), M.glow],
    // pickups, world size
    spark: () => [geo('shot.spark', () => {
        const k = kit();
        k.add(OCT(0.16), 0x0a3a5a, {inv: true, s: [0.85, 1.25, 0.85], grad: 0});
        k.add(OCT(0.13), (x, y, z) => (y > 0 && x < 0 ? 0xe8ffff : y > 0 ? 0x9af4ff : P.spark), {s: [0.85, 1.25, 0.85], grad: 0, vary: 0});
        return k.build();
    }), M.glow],
    coin: () => [geo('shot.coin', () => {
        const k = kit();
        k.add(CYL(0.15, 0.15, 0.05, 12), P.coin, {r: [PI / 2, 0, 0], grad: 0});
        k.add(CYL(0.1, 0.1, 0.06, 10), 0xffe27a, {r: [PI / 2, 0, 0], grad: 0});
        k.add(BOX(0.03, 0.1, 0.065), P.goldDark, {grad: 0});
        return k.build();
    }), M.toon],
    heart: () => [geo('shot.heart', () => {
        const k = kit();
        for (const sx of [1, -1]) k.add(SPH(0.085, 8, 6), P.heart, {p: [sx * 0.07, 0.05, 0], grad: 0.1});
        k.add(new THREE.ConeGeometry(0.135, 0.18, 8), P.heart, {r: [PI, 0, 0], p: [0, -0.065, 0], s: [1.15, 1, 0.62], grad: 0.1});
        k.add(OCT(0.03), 0xffffff, {p: [-0.08, 0.1, 0.07], grad: 0});
        return k.build();
    }), M.toon],
};
const SHOT_ALIAS = {quills: 'quill', blob: 'slime', spit: 'slime', aimed: 'slime', bubbles: 'bubble', ring: 'bubble', webball: 'web', webs: 'web',
    spiral: 'dust', thorns: 'thorn', spike: 'thorn', firefly: 'ember', flash: 'ember', glint: 'ember', mud: 'clod', dirt: 'clod', clods: 'clod',
    stinger: 'sting', dart: 'sting', crescent: 'moon', cut: 'shear', shears: 'shear', boss: 'orb', ball: 'orb', bullet: 'orb', xp: 'spark', gem: 'spark', coins: 'coin', heal: 'heart'};
/** Every shot kind createShot knows (plus aliases). */
export const SHOT_KINDS = Object.keys(SHOTS);

/**
 * A shot or pickup as one Mesh (instanceable), facing +Z, centred at the origin.
 * Hero shots (quill, burr, acorn, leaf) and pickups (spark, coin, heart) are in world
 * metres; enemy bullets have radius 1, so scale them by the bullet's r. element (fire,
 * frost, poison, bolt) tints a hero shot; 'quill-fire' works too. Unknown kinds give 'orb'.
 * @param {string} kind
 * @param {string} [element]
 * @returns {THREE.Mesh}
 */
export function createShot(kind, element) {
    let id = String(kind || 'orb').toLowerCase(), e = element || '';
    const m = id.match(/^(\w+)[-_.:](fire|frost|poison|bolt)$/);
    if (m) { id = m[1]; e = m[2]; }
    if (ELEMENT[id]) { e = id; id = 'quill'; }
    if (!SHOTS[id]) id = SHOT_ALIAS[id] || 'orb';
    if (!ELEMENT[e]) e = '';
    const key = 'shotpair.' + id + '.' + e;
    let pair = GEO.get(key);
    if (!pair) { pair = SHOTS[id](e); GEO.set(key, pair); }
    const mesh = new THREE.Mesh(pair[0], pair[1]);
    mesh.name = id;
    return mesh;
}

// ---------- icons

// Small pieces for gear and skill icons, built once.
function iconGeo(id) {
    return geo('icon.' + id, () => {
        const k = kit();
        switch (id) {
            case 'ring': k.add(TOR(0.32, 0.075, 5, 16), P.gold, {r: [0.3, 0, 0], grad: 0.15}); break;
            case 'flame':
                k.add(new THREE.ConeGeometry(0.34, 0.9, 7), P.fire, {p: [0, 0.4, 0], grad: -0.2});
                k.add(new THREE.ConeGeometry(0.22, 0.6, 6), P.fireCore, {p: [0, 0.3, 0.12], grad: 0});
                for (const sx of [1, -1]) k.add(new THREE.ConeGeometry(0.14, 0.45, 5), 0xff9a2a, {p: [sx * 0.24, 0.2, 0], r: [0, 0, -sx * 0.3], grad: 0});
                break;
            case 'crystal':
                k.add(OCT(0.35), P.frost, {s: [0.7, 1.4, 0.7], grad: -0.3});
                for (const [x, rz] of [[0.3, -0.6], [-0.3, 0.6]]) k.add(OCT(0.2), 0xd8f8ff, {p: [x, -0.15, 0.05], r: [0, 0, rz], s: [0.7, 1.4, 0.7], grad: 0});
                break;
            case 'drop':
                k.add(SPH(0.3, 10, 8), P.poison, {p: [0, -0.1, 0], grad: 0.1});
                k.add(new THREE.ConeGeometry(0.26, 0.4, 10), P.poison, {p: [0, 0.27, 0], grad: 0});
                k.add(OCT(0.07), 0xffffff, {p: [-0.12, 0.0, 0.25], grad: 0});
                for (const [x, y, r] of [[0.38, 0.35, 0.08], [0.3, 0.55, 0.05]]) k.add(SPH(r, 6, 4), P.poisonCore, {p: [x, y, 0], grad: 0});
                break;
            case 'bolt':
                k.add(EXT([[-0.05, 0.55], [0.3, 0.55], [0.08, 0.1], [0.28, 0.1], [-0.2, -0.6], [-0.02, -0.08], [-0.22, -0.08]], 0.12), P.bolt, {grad: 0});
                break;
            case 'star':
                { const pts = []; for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, r = i % 2 ? 0.22 : 0.5; pts.push([Math.sin(a) * r, Math.cos(a) * r]); } k.add(EXT(pts, 0.12), (x, y) => (Math.hypot(x, y) < 0.2 ? 0xffffff : 0xffd23a), {grad: 0}); }
                break;
            case 'heart':
                for (const sx of [1, -1]) k.add(SPH(0.22, 10, 8), P.heart, {p: [sx * 0.18, 0.12, 0], grad: 0.1});
                k.add(new THREE.ConeGeometry(0.36, 0.48, 10), P.heart, {r: [PI, 0, 0], p: [0, -0.17, 0], s: [1.12, 1, 0.62], grad: 0.1});
                k.add(OCT(0.06), 0xffffff, {p: [-0.2, 0.25, 0.18], grad: 0});
                break;
            case 'plus':
                k.add(BOX(0.36, 0.11, 0.1), 0xffffff, {grad: 0}); k.add(BOX(0.11, 0.36, 0.1), 0xffffff, {grad: 0});
                break;
            case 'feather':
                k.add(FLAT([[0, -0.55], [0.12, -0.3], [0.17, 0.05], [0.12, 0.35], [0, 0.55], [-0.1, 0.35], [-0.16, 0.0], [-0.1, -0.3]]), (x, y) => (y > 0.2 ? 0xffffff : 0xa8dcff), {grad: 0, two: true});
                stick(k, [0, -0.7, 0.01], [0, 0.5, 0.01], 0.018, 0.01, 0x6a8ab0, 3);
                break;
            case 'swirl':
                for (let i = 0; i < 3; i++) k.add(TOR(0.42 - i * 0.12, 0.05, 4, 14, PI * 1.5), i % 2 ? 0xe8f4ff : 0xa8d8ff, {r: [0, 0, i * 1.9], grad: 0});
                break;
            case 'shield':
                k.add(CYL(0.45, 0.45, 0.1, 12), (x, y, z) => (Math.round(Math.hypot(x, z) * 9) % 2 ? P.bark : 0x5e3e24), {r: [PI / 2, 0, 0], grad: 0});
                k.add(TOR(0.45, 0.04, 3, 14), P.iron, {grad: 0});
                k.add(SPH(0.1, 6, 4), P.steel, {p: [0, 0, 0.06], grad: 0});
                break;
            case 'magnet':
                k.add(TOR(0.3, 0.1, 5, 12, PI), 0xe2453a, {grad: 0.1});
                for (const sx of [1, -1]) { k.add(BOX(0.2, 0.25, 0.2), 0xe2453a, {p: [sx * 0.3, -0.12, 0], grad: 0}); k.add(BOX(0.2, 0.12, 0.2), P.steel, {p: [sx * 0.3, -0.3, 0], grad: 0}); }
                break;
            case 'arrow':
                k.add(BOX(0.08, 0.5, 0.06), 0xffffff, {p: [0, -0.1, 0], grad: 0});
                k.add(new THREE.ConeGeometry(0.18, 0.25, 3), 0xffffff, {p: [0, 0.25, 0], grad: 0});
                break;
            case 'brick':
                k.add(BOX(0.9, 0.3, 0.3), 0xc06a44, {grad: 0.2});
                k.add(BOX(0.92, 0.03, 0.32), 0xe8d8c0, {p: [0, 0.0, 0], grad: 0});
                break;
            case 'apple':
                k.add(SPH(0.32, 10, 8), 0xe2453a, {grad: 0.15});
                stick(k, [0, 0.28, 0], [0.04, 0.42, 0], 0.025, 0.02, 0x5a3a22, 3);
                k.add(SPH(0.09, 5, 3), P.leaf, {p: [0.12, 0.4, 0], s: [1.5, 0.4, 0.8], grad: 0});
                break;
            case 'clover':
                for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; k.add(SPH(0.11, 6, 4), 0x4ab83a, {p: [Math.sin(a) * 0.11, Math.cos(a) * 0.11, 0.05], s: [1, 1, 0.35], grad: 0}); }
                stick(k, [0, 0, 0], [0.04, -0.2, 0], 0.02, 0.015, 0x3a8a2a, 3);
                break;
            case 'gemember': k.add(OCT(0.16), P.fire, {s: [1, 1.3, 1], grad: 0}); break;
            case 'gemdew': k.add(SPH(0.13, 8, 6), 0x5ac8ff, {grad: 0}); k.add(new THREE.ConeGeometry(0.11, 0.16, 8), 0x5ac8ff, {p: [0, 0.14, 0], grad: 0}); break;
            case 'gemstone': k.add(DOD(0.16), 0x9a968c, {jit: 0.1, grad: 0.2}); break;
            case 'pouch':
                k.add(SPH(0.32, 8, 6), 0x9a6436, {s: [1, 0.9, 0.85], grad: 0.25});
                k.add(TOR(0.16, 0.04, 3, 8), 0x6a4024, {p: [0, 0.25, 0], r: [PI / 2, 0, 0], grad: 0});
                break;
            case 'sling':
                k.add(TOR(0.4, 0.035, 3, 14, PI * 1.2), 0x8a5a32, {r: [0, 0, -0.3], grad: 0});
                k.add(SPH(0.12, 6, 4, 0, TAU, PI / 2, PI / 2), 0x6a4024, {p: [0.05, -0.38, 0], s: [1.2, 0.6, 1], grad: 0});
                break;
            case 'moss':
                k.add(ICO(0.42, 1), P.moss, {s: [1.1, 0.6, 1], jit: 0.12, seed: 3, grad: 0.2});
                k.add(ICO(0.24, 0), 0x86cf52, {p: [0.15, 0.2, 0.1], s: [1, 0.5, 1], jit: 0.1, grad: 0});
                flower(k, -0.12, 0.1, 0.25, 0xfff07a, 0xffffff);
                break;
            case 'petal':
                for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; k.add(SPH(0.2, 6, 3), i % 2 ? P.petal : 0xffc4e0, {p: [Math.sin(a) * 0.24, 0, Math.cos(a) * 0.24], s: [0.7, 0.25, 1.4], r: [0, a, 0], grad: 0}); }
                k.add(ICO(0.12, 1), 0xffe04a, {p: [0, 0.05, 0], grad: 0});
                break;
        }
        return k.build();
    });
}

let iconGL = null, iconScene = null, iconCam = null;
const ICONS = new Map();
const _box = new THREE.Box3(), _sph = new THREE.Sphere();

function iconSubject(kind, id) {
    const g = new THREE.Group();
    const put = (geometry, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) => {
        const m = new THREE.Mesh(geometry, mat || M.toon);
        m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'ZYX'); m.scale.setScalar(s);
        g.add(m);
        return m;
    };
    // a quill standing up the icon, pointing at angle a (0 = up)
    const quill = (x, y, a, s = 1.6, e = '') => put(quillShotGeo(e), ELEMENT[e] ? M.glow : M.toon, x, y, 0, -PI / 2, 0, -a, s);
    if (kind === 'hero') {
        const h = createHero();
        if (id && typeof id === 'object') h.setGear(id);
        else if (id) h.setGear({weapon: id});
        h.update({t: 0.4, walk: 0, stopped: true});
        return {obj: h.root, yaw: -0.55, tilt: 0.42, fit: 0.74};
    }
    if (kind === 'prop') return {obj: createProp(id, () => 0.1), yaw: -0.5, tilt: 0.55};
    if (kind === 'gear') {
        switch (id) {
            case 'quills': quill(-0.22, 0, 0.35); quill(0, 0.08, 0); quill(0.22, 0, -0.35); break;
            case 'burr': put(iconGeo('pouch'), M.toon, 0, -0.2, 0); for (const [x, y] of [[-0.15, 0.12], [0.14, 0.15], [0, 0.3]]) put(SHOTS.burr('')[0], M.toon, x, y, 0.05, 0, 0, 0, 1.6); break;
            case 'acorn': put(iconGeo('sling'), M.toon, -0.1, 0.1, -0.1); put(SHOTS.acorn('')[0], M.toon, 0.05, -0.05, 0.1, -PI / 2, 0, 0, 2.6); break;
            case 'leaf': put(SHOTS.leaf('')[0], M.toon, 0, 0, 0, PI / 2, 0, 0.5, 1.9); break;
            case 'moss': put(iconGeo('moss'), M.toon); break;
            case 'bark': put(iconGeo('shield'), M.toon); break;
            case 'petal': put(iconGeo('petal'), M.toon, 0, 0, 0, 0.8, 0, 0); break;
            case 'ember': case 'dew': case 'clover': case 'stone':
                put(iconGeo('ring'), M.toon);
                if (id === 'clover') put(iconGeo('clover'), M.toon, 0, 0.4, 0.05, 0, 0, 0, 1.1);
                else put(iconGeo('gem' + id), id === 'stone' ? M.toon : M.glow, 0, 0.38, 0.05);
                break;
            case 'sparrow': case 'ladybug': case 'bee': {
                const rig = createRig(id);
                rig.pose({t: 0.3});
                return {obj: rig.root, yaw: -0.5, tilt: 0.3};
            }
            default: put(iconGeo('star'), M.toon);
        }
        return {obj: g, yaw: -0.35, tilt: 0.3};
    }
    if (kind === 'skill') {
        switch (id) {
            case 'front': quill(-0.17, 0, 0); quill(0.17, 0, 0); break;
            case 'multi': quill(0, -0.3, 0, 1.3); quill(0, 0.3, 0, 1.3); break;
            case 'diagonal': quill(0, 0, 0); quill(-0.3, -0.05, 0.8); quill(0.3, -0.05, -0.8); break;
            case 'side': quill(0, 0.15, 0); quill(-0.35, -0.15, PI / 2); quill(0.35, -0.15, -PI / 2); break;
            case 'rear': quill(0, 0.35, 0, 1.3); quill(0, -0.35, PI, 1.3); break;
            case 'pierce': put(iconGeo('apple'), M.toon, 0, 0, -0.05); quill(0, 0.05, 0.6, 2.2); break;
            case 'ricochet': quill(-0.25, -0.2, -0.6, 1.3); quill(0.28, 0.2, 0.6, 1.3); put(iconGeo('star'), M.glow, 0, 0, 0, 0, 0, 0, 0.35); break;
            case 'bounce': put(iconGeo('brick'), M.toon, 0, -0.42, 0); quill(-0.22, 0.05, 0.6, 1.3); quill(0.22, 0.05, -0.6, 1.3); break;
            case 'fire': put(iconGeo('flame'), M.glow, 0, -0.3, 0); break;
            case 'frost': put(iconGeo('crystal'), M.toon, 0, 0, 0, 0, 0.4, 0, 1.2); break;
            case 'poison': put(iconGeo('drop'), M.toon); break;
            case 'bolt': put(iconGeo('bolt'), M.glow); break;
            case 'power': quill(-0.05, 0, 0.6, 2.3); quill(0.05, 0, -0.6, 2.3); put(iconGeo('star'), M.glow, 0, 0.12, 0.1, 0, 0, 0, 0.4); break;
            case 'rapid': quill(-0.25, -0.2, 0, 1.2); quill(0, 0.05, 0, 1.2); quill(0.25, 0.3, 0, 1.2); break;
            case 'crit': put(iconGeo('star'), M.toon); break;
            case 'vigor': put(iconGeo('heart'), M.toon); put(iconGeo('plus'), M.glow, 0, 0.05, 0.2); break;
            case 'swift': put(iconGeo('feather'), M.toon, 0, 0, 0, 0, 0, -0.6); break;
            case 'dodge': put(iconGeo('swirl'), M.toon); break;
            case 'leaves': for (const a of [0.4, 0.4 + PI]) put(SHOTS.leaf('')[0], M.toon, Math.sin(a) * 0.32, Math.cos(a) * 0.32, 0, PI / 2, 0, -a, 1.2); put(iconGeo('swirl'), M.toon, 0, 0, -0.1, 0, 0, 0, 0.6); break;
            case 'buddy': { const rig = createRig('sparrow'); rig.pose({t: 0.3}); return {obj: rig.root, yaw: -0.5, tilt: 0.3}; }
            case 'thirst': put(iconGeo('drop'), M.toon, 0, 0, 0, 0, 0, 0, 1); put(iconGeo('heart'), M.toon, 0.28, -0.25, 0.2, 0, 0, 0, 0.5); g.children[0].material = M.toon; break;
            case 'shield': put(iconGeo('shield'), M.toon); break;
            case 'rage': put(iconGeo('flame'), M.glow, 0, -0.35, -0.1, 0, 0, 0, 1.1); quill(0, 0, 0, 1.8, 'fire'); break;
            case 'magnet': put(iconGeo('magnet'), M.toon); put(SHOTS.spark()[0], M.glow, 0, -0.62, 0, 0, 0, 0, 1.6); break;
            default: put(iconGeo('star'), M.glow, 0, 0, 0, 0, 0, 0, 0.8);
        }
        return {obj: g, yaw: 0, tilt: 0.25};
    }
    // enemies, minis, bosses, buddies
    const rig = createRig(id);
    rig.pose({t: 0.6, walk: 0});
    return {obj: rig.root, yaw: -0.5, tilt: 0.45};
}

/**
 * Renders a thumbnail (transparent PNG data URL), cached per kind, id and size, through one
 * shared offscreen WebGL context. kind: 'gear' | 'skill' | 'enemy' (minis, bosses and
 * buddies too) | 'hero' (id: a weapon id or a loadout) | 'prop'. '' without WebGL.
 * @param {string} kind
 * @param {string|object} id
 * @param {number} [size=96]
 * @returns {string}
 */
export function renderIcon(kind, id, size = 96) {
    const key = kind + ':' + (typeof id === 'object' && id ? JSON.stringify(id) : id) + ':' + size;
    const hit = ICONS.get(key);
    if (hit !== undefined) return hit;
    let url = '';
    try {
        if (!iconGL) {
            const canvas = document.createElement('canvas');
            iconGL = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: true});
            iconGL.outputColorSpace = THREE.SRGBColorSpace;
            iconGL.setClearColor(0x000000, 0);
            iconScene = new THREE.Scene();
            iconScene.add(new THREE.HemisphereLight(0xfff4e0, 0x5a6a80, 1.7));
            const sun = new THREE.DirectionalLight(0xffffff, 2.0);
            sun.position.set(-2, 5, 4);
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
            const d = _sph.radius / Math.sin(THREE.MathUtils.degToRad(13)) * (sub.fit || 0.82);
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
