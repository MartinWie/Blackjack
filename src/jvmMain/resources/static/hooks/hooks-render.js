// Hookmaw renderer: island, crowd, hook, weapons, effects and the gear screen preview, all
// in one WebGL context. hooks.js drives it: consume(run.events, run) after every step,
// frame(run, alpha, dt) every animation frame (run null: the island turns behind the menus).
// The camera looks toward -Z, so screen right is +X and screen down is +Z.
import * as THREE from 'three';
import {createHero, createRig, createProp, createShot} from './hooks-models.js';

const TAU = Math.PI * 2;
const TILT = 55 * Math.PI / 180;
const FOV = 38;
const PR_STEPS = [2, 1.5, 1.25, 1, 0.8];
const WATER_Y = -0.12;
const HALF_W = 7.5, HALF_H = 10.5;  // metres of ground the camera keeps in view at size 1

const THEMES = {
    shore: {sun: 0xffe2b6, sunI: 2.5, sky: 0xfff1dc, gnd: 0x6a5638, hemiI: 1.45, motes: 'pollen', mote: 0xfff2c8},
    grove: {sun: 0xc8d4ff, sunI: 1.9, sky: 0xa8b8e8, gnd: 0x2a3048, hemiI: 1.5, motes: 'fireflies', mote: 0xb8ff9a},
    dunes: {sun: 0xfff0d2, sunI: 2.7, sky: 0xfff6e6, gnd: 0x7a6040, hemiI: 1.4, motes: 'dust', mote: 0xf3e2bf},
    cinder: {sun: 0xffc49a, sunI: 2.2, sky: 0xb09890, gnd: 0x2a1a16, hemiI: 1.3, motes: 'embers', mote: 0xff8a3a},
    frost: {sun: 0xeef4ff, sunI: 2.3, sky: 0xdfeaff, gnd: 0x4a5a70, hemiI: 1.45, motes: 'snow', mote: 0xffffff},
};
const THEME_ORDER = ['shore', 'grove', 'dunes', 'cinder', 'frost'];

export const STAT_STYLE = {
    hp: ['HP', '#ff7272'], armor: ['Armor', '#a9c1d6'], damage: ['Damage', '#ff9a3c'],
    haste: ['Haste', '#ffd84a'], speed: ['Speed', '#6fe3ff'], regen: ['Regen', '#7dff8a'],
    reach: ['Reach', '#c59bff'], bulk: ['Bulk', '#e0ad74'], luck: ['Luck', '#fff08a'],
};
const PART_NAME = {horns: 'Horns', shell: 'Shell', wings: 'Wings', belly: 'Belly', spikes: 'Spikes', tusks: 'Tusks', glow: 'Glow', tail: 'Tail'};
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

// How each engine shot kind is drawn. size: visual radius per metre of shot.r; flat ones lie
// on the ground and grow with r; fade ones fade out over their life.
const SHOT_LOOK = {
    thorn: {y: 0.9, size: 1.5, names: ['thorn', 'thorns']},
    glob: {y: 0.9, size: 1.7, arc: true, names: ['glob', 'spit']},
    splash: {y: 0.06, size: 1, flat: true, fade: true, alpha: 0.7, grow: true, names: ['splash', 'ring', 'shockwave']},
    boomerang: {y: 0.85, size: 1.5, names: ['boomerang']},
    shockwave: {y: 0.06, size: 1, flat: true, fade: true, alpha: 0.85, names: ['ring', 'shockwave', 'slam']},
    cloud: {y: 0.2, size: 1, fade: true, alpha: 0.26, breathe: true, flatY: 0.45, names: ['cloud', 'stink']},
};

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
function hash2(x, y, s) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
function lerpAngle(a, b, t) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    return a + d * t;
}
const damp = (cur, target, rate, dt) => target + (cur - target) * Math.exp(-rate * dt);
const engine = () => globalThis.HooksEngine;
const islandR = () => engine()?.ISLAND_R ?? 26;
const tick = () => engine()?.TICK ?? 1 / 30;

// Writes T(x,y,z)·Ry(a)·S(s) into a column-major array.
function writeTRS(arr, o, x, y, z, a, s) {
    const c = Math.cos(a) * s, n = Math.sin(a) * s;
    arr[o] = c; arr[o + 1] = 0; arr[o + 2] = -n; arr[o + 3] = 0;
    arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
    arr[o + 8] = n; arr[o + 9] = 0; arr[o + 10] = c; arr[o + 11] = 0;
    arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}
// Uploads only the first n items of an instanced attribute.
function upload(attr, n) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, n * attr.itemSize);
    attr.needsUpdate = true;
}
function writeZero(arr, o) { for (let k = 0; k < 16; k++) arr[o + k] = 0; }

function tryShot(names) {
    for (const n of names) {
        try { const o = createShot(n); if (o) return o; } catch (_) { /* next name */ }
    }
    return null;
}

// Per-instance flash (x) and fade (y) through an `fx` attribute. One clone per source
// material, so rigs sharing the models' materials share one program.
const FX_CACHE = new Map();
function fxMaterial(src, fade) {
    const key = fade ? 1 : 0;
    let slot = FX_CACHE.get(src);
    if (!slot) FX_CACHE.set(src, slot = [null, null]);
    if (slot[key]) return slot[key];
    const m = slot[key] = src.clone();
    m.onBeforeCompile = sh => {
        sh.vertexShader = 'attribute vec2 fx;\nvarying vec2 vFx;\n' +
            sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFx = fx;');
        let f = 'varying vec2 vFx;\n' + sh.fragmentShader.replace('#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.96, 0.88), vFx.x * 0.6);' +
            (fade ? '\ndiffuseColor.a *= vFx.y;' : ''));
        f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.25, 0.23, 0.2) * vFx.x;');
        sh.fragmentShader = f;
    };
    m.customProgramCacheKey = () => 'hkfx' + (fade ? 1 : 0);
    return m;
}
function addFx(geo, cap) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    a.setUsage(THREE.DynamicDrawUsage);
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
    m.customProgramCacheKey = () => 'hkhero';
    m.userData.hkHero = true;
    return m;
}

function blobTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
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
        let count = 0, hasColor = false;
        for (const it of list) {
            const g = it.geometry;
            count += g.index ? g.index.count : g.attributes.position.count;
            if (g.attributes.color) hasColor = true;
        }
        const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = hasColor ? new Float32Array(count * 3) : null;
        let o = 0;
        for (const it of list) {
            const g = it.geometry, idx = g.index, p = g.attributes.position;
            let n = g.attributes.normal;
            if (!n) { const c = g.clone(); c.computeVertexNormals(); n = c.attributes.normal; }
            const cl = g.attributes.color;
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
                o++;
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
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

// One InstancedMesh per part of a template (shots, hook heads, chain links, coins).
class TemplateBatch {
    constructor(scene, root, cap, fade) {
        this.scene = scene;
        this.cap = cap;
        this.n = 0;
        this.fade = fade;
        this.src = [];
        const items = meshItems(root);
        const box = new THREE.Box3();
        for (const it of items) {
            const g = it.geometry.clone();
            g.applyMatrix4(it.matrix);
            g.computeBoundingBox();
            box.union(g.boundingBox);
            this.src.push({geometry: g, material: fxMaterial(it.material, fade && it.material.transparent)});
        }
        // Visual radius in the ground plane, to size a shot by its r.
        this.radius = Math.max(0.05, Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)));
        this.extent = Math.max(0.05, Math.max(this.radius, Math.abs(box.min.y), Math.abs(box.max.y)));
        this.meshes = [];
        this.build(cap);
    }
    build(cap) {
        for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.dispose(); }
        this.meshes = [];
        this.cap = cap;
        for (const s of this.src) {
            const g = s.geometry.clone();
            addFx(g, cap);
            const im = new THREE.InstancedMesh(g, s.material, cap);
            im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            im.frustumCulled = false;
            im.count = 0;
            this.meshes.push(im);
            this.scene.add(im);
        }
    }
    begin() { this.n = 0; }
    // Matrix in tmp (a Matrix4), flash, fade.
    add(m, flash, fade) {
        if (this.n >= this.cap) {
            if (this.cap >= 4096) return;
            const keep = this.meshes.map(im => [im.instanceMatrix.array.slice(0, this.n * 16), im.geometry.attributes.fx.array.slice(0, this.n * 2)]);
            this.build(this.cap * 2);
            this.meshes.forEach((im, i) => { im.instanceMatrix.array.set(keep[i][0]); im.geometry.attributes.fx.array.set(keep[i][1]); });
        }
        const i = this.n++;
        for (let k = 0; k < this.meshes.length; k++) {
            const im = this.meshes[k];
            m.toArray(im.instanceMatrix.array, i * 16);
            const fx = im.geometry.attributes.fx.array;
            fx[i * 2] = flash; fx[i * 2 + 1] = fade;
        }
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
        for (const s of this.src) s.geometry.dispose();
        this.meshes = [];
    }
}

// One InstancedMesh per rig part; each monster is posed through the shared rig, then each
// part's root-relative matrix is placed in the world.
class RigBatch {
    constructor(scene, kind, cap) {
        this.scene = scene;
        this.kind = kind;
        this.rig = createRig(kind);
        this.scale = this.rig.scale || 1;
        this.boss = !!this.rig.boss;
        this.height = this.rig.height || 1.4;
        this.flyer = !!this.rig.flyer;
        this.n = 0;
        this.parts = this.rig.parts.map(p => ({node: p.node, matrix: p.matrix || p.node.matrixWorld, geometry: p.geometry, material: fxMaterial(p.material, false)}));
        this.meshes = [];
        // Body colour for death puffs: the biggest part's average vertex colour.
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
    // The rig is already posed; base places the monster in the world.
    add(base, flash, tmp) {
        if (this.n >= this.cap) {
            const keep = this.meshes.map(im => [im.instanceMatrix.array.slice(0, this.n * 16), im.geometry.attributes.fx.array.slice(0, this.n * 2)]);
            this.build(this.cap * 2);
            this.meshes.forEach((im, i) => { im.instanceMatrix.array.set(keep[i][0]); im.geometry.attributes.fx.array.set(keep[i][1]); });
        }
        const i = this.n++;
        for (let k = 0; k < this.parts.length; k++) {
            const p = this.parts[k], im = this.meshes[k];
            if (!p.node.visible) writeZero(im.instanceMatrix.array, i * 16);
            else {
                tmp.multiplyMatrices(base, p.matrix);
                tmp.toArray(im.instanceMatrix.array, i * 16);
            }
            const fx = im.geometry.attributes.fx.array;
            fx[i * 2] = flash; fx[i * 2 + 1] = 1;
        }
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

// Flat instanced quads with a fixed matrix writer (blob shadows).
class Blobs {
    constructor(scene, cap, tex) {
        const g = new THREE.PlaneGeometry(1, 1);
        g.rotateX(-Math.PI / 2);
        this.mat = new THREE.MeshBasicMaterial({map: tex, color: 0x1a1008, transparent: true, opacity: 0.42, depthWrite: false});
        this.mat.polygonOffset = true;
        this.mat.polygonOffsetFactor = -2;
        this.cap = cap;
        this.scene = scene;
        this.geo = g;
        this.mesh = null;
        this.build(cap);
    }
    build(cap) {
        if (this.mesh) { this.scene.remove(this.mesh); this.mesh.dispose(); }
        this.cap = cap;
        this.mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = -1;
        this.scene.add(this.mesh);
        this.n = 0;
    }
    begin() { this.n = 0; }
    add(x, z, r) {
        if (this.n >= this.cap) {
            const keep = this.mesh.instanceMatrix.array.slice(0, this.n * 16), n = this.n;
            this.build(this.cap * 2);
            this.mesh.instanceMatrix.array.set(keep);
            this.n = n;
        }
        writeTRS(this.mesh.instanceMatrix.array, this.n++ * 16, x, 0.03, z, 0, r * 2);
    }
    end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; if (this.n) upload(this.mesh.instanceMatrix, this.n); }
    dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); this.geo.dispose(); this.mat.dispose(); }
}

// CPU particles: one draw call, swap-remove, colours fade to black when additive.
class Particles {
    constructor(scene, cap, geo, additive) {
        this.cap = cap;
        this.n = 0;
        this.additive = additive;
        this.mat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: additive, depthWrite: !additive,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending});
        this.mesh = new THREE.InstancedMesh(geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        if (additive) this.mesh.renderOrder = 5;
        scene.add(this.mesh);
        const F = () => new Float32Array(cap);
        this.x = F(); this.y = F(); this.z = F(); this.vx = F(); this.vy = F(); this.vz = F();
        this.life = F(); this.max = F(); this.size = F(); this.grav = F(); this.drag = F(); this.rot = F();
        this.r = F(); this.g = F(); this.b = F();
        this.budget = 1;
    }
    spawn(x, y, z, vx, vy, vz, life, size, grav, drag, color) {
        let i = this.n;
        if (i >= this.cap) i = (Math.random() * this.cap) | 0; else this.n++;
        this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
        this.life[i] = life; this.max[i] = life; this.size[i] = size; this.grav[i] = grav; this.drag[i] = drag;
        this.rot[i] = Math.random() * TAU;
        this.r[i] = color.r; this.g[i] = color.g; this.b[i] = color.b;
    }
    // A burst of count particles around (x,y,z).
    burst(x, y, z, count, color, speed, up, life, size, grav, spread) {
        count = Math.max(1, Math.round(count * this.budget));
        for (let k = 0; k < count; k++) {
            const a = Math.random() * TAU, s = speed * (0.35 + Math.random() * 0.65);
            const ox = spread ? (Math.random() - 0.5) * spread : 0, oz = spread ? (Math.random() - 0.5) * spread : 0;
            this.spawn(x + ox, y, z + oz, Math.sin(a) * s, up * (0.5 + Math.random() * 0.7), Math.cos(a) * s,
                life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.7), grav, 2.2, color);
        }
    }
    update(dt) {
        const arr = this.mesh.instanceMatrix.array, col = this.mesh.instanceColor.array;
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
            this.vy[i] -= this.grav[i] * dt;
            this.x[i] += this.vx[i] * dt; this.y[i] += this.vy[i] * dt; this.z[i] += this.vz[i] * dt;
            if (this.y[i] < 0.05 && this.grav[i] > 0) { this.y[i] = 0.05; this.vy[i] *= -0.35; this.vx[i] *= 0.6; this.vz[i] *= 0.6; }
            const f = this.life[i] / this.max[i];
            this.rot[i] += dt * 5;
            const s = this.size[i] * (this.additive ? f : Math.min(1, f * 3));
            writeTRS(arr, i * 16, this.x[i], this.y[i], this.z[i], this.rot[i], s);
            const c = this.additive ? f : 1;
            col[i * 3] = this.r[i] * c; col[i * 3 + 1] = this.g[i] * c; col[i * 3 + 2] = this.b[i] * c;
        }
        this.mesh.count = this.n;
        this.mesh.visible = this.n > 0;
        if (this.n) { upload(this.mesh.instanceMatrix, this.n); upload(this.mesh.instanceColor, this.n); }
    }
    clear() { this.n = 0; this.mesh.count = 0; }
    dispose() { this.mesh.removeFromParent(); this.mesh.dispose(); this.mat.dispose(); }
}

// Flat additive decals that grow and fade: shockwave rings, swipe arcs, glows.
class Flats {
    constructor(scene, cap, geo) {
        this.cap = cap;
        this.n = 0;
        this.mat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide});
        this.mesh = new THREE.InstancedMesh(geo, this.mat, cap);
        this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
        this.mesh.frustumCulled = false;
        this.mesh.count = 0;
        this.mesh.renderOrder = 4;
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

// Render state per engine thing (monster or shot), by id: flash, age, walk phase, angle.
class Slots {
    constructor() { this.map = new Map(); this.list = []; this.free = []; this.stamp = 0; }
    sync(arr) {
        const st = ++this.stamp;
        for (let i = 0; i < arr.length; i++) {
            const o = arr[i];
            let s = this.map.get(o.id);
            if (!s) {
                s = this.free.pop() || {id: 0, kind: '', x: 0, z: 0, rx: 0, rz: 0, a: 0, age: 0, flash: 0, move: 0, swallowed: false,
                    state: '', stamp: 0, phase: 0, fresh: true, done: false, src: null};
                s.id = o.id; s.kind = o.kind;
                s.x = s.rx = o.x; s.z = s.rz = o.z; s.a = o.angle || 0;
                s.age = 0; s.flash = 0; s.move = 0; s.swallowed = false; s.state = o.state || '';
                s.phase = Math.random() * 10; s.fresh = true; s.done = false;
                this.map.set(o.id, s);
                this.list.push(s);
            }
            s.x = o.x; s.z = o.z;
            s.state = o.state || '';
            if (s.state === 'chomped') s.swallowed = true;
            s.src = o;
            s.stamp = st;
        }
        for (let j = this.list.length - 1; j >= 0; j--) {
            const s = this.list[j];
            if (s.stamp !== st) {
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

// ---------------------------------------------------------------- island building

function themeOf(island) {
    const E = engine();
    const idx = E && E.ISLANDS ? E.ISLANDS.findIndex(i => i === island || (island && i.id === island.id)) : -1;
    if (idx >= 0) return THEME_ORDER[Math.min(idx, 4)];
    const s = ((island && (island.id + ' ' + island.name)) || '').toLowerCase();
    if (/glow|grove|moss/.test(s)) return 'grove';
    if (/bone|dune/.test(s)) return 'dunes';
    if (/cinder|ember|lava/.test(s)) return 'cinder';
    if (/frost|snow|ice/.test(s)) return 'frost';
    return 'shore';
}

// How far the beach bulges past ISLAND_R at angle a (the walkable disc stays round).
const coastOf = seed => a => Math.max(0, vnoise(Math.cos(a) * 2.2 + 9, Math.sin(a) * 2.2, seed) - 0.45) * 2.2;

function buildTerrain(island, theme, seed) {
    const R = islandR();
    const coast = coastOf(seed);
    const pal = island.palette || {};
    const ground = new THREE.Color(pal.ground ?? 0x7a6a48);
    // Very dark grounds swallow the monsters; lift them a little.
    if (theme === 'cinder') ground.lerp(new THREE.Color(0x6a6668), 0.6);
    // Grove: moonlit blue slate, so green Maw and slimes do not sink into green moss.
    if (theme === 'grove') ground.lerp(new THREE.Color(0x4a5878), 0.75);
    const accent = new THREE.Color(pal.accent ?? 0xd8c69a);
    const sand = theme === 'frost' ? new THREE.Color(0xcfe6f2) : theme === 'cinder' ? new THREE.Color(0x4a3a34)
        : theme === 'grove' ? new THREE.Color(0x56667a) : ground.clone().lerp(new THREE.Color(0xf0dcae), theme === 'dunes' ? 0.25 : 0.45);
    const wet = sand.clone().multiplyScalar(0.62);
    const dark = ground.clone().multiplyScalar(0.78);
    // Patches interpolate along long terrain triangles: a strong tint shows as streaks.
    const patch = ground.clone().lerp(accent, theme === 'cinder' ? 0.1 : theme === 'frost' ? 0.12 : theme === 'grove' ? 0.08 : 0.45);

    const radii = [0, 2.2, 4.4, 6.6, 8.8, 11, 13.2, 15.4, 17.6, 19.8, 22, R - 2.2, R - 1, R - 0.2, R + 1.1, R + 2.6, R + 4.4];
    const heights = r => r < R - 1.6 ? 0 : r < R - 0.6 ? 0.05 : r < R + 0.4 ? -0.06 : r < R + 1.8 ? -0.38 : r < R + 3.4 ? -0.9 : -1.7;
    const S = 64;
    const pts = [];
    for (let ri = 0; ri < radii.length; ri++) {
        const ring = [];
        const r0 = radii[ri];
        for (let j = 0; j < S; j++) {
            if (ri === 0) { ring.push([0, 0, 0]); continue; }
            const a = (j + (ri % 2) * 0.5 + (hash2(ri, j, seed) - 0.5) * 0.45) / S * TAU;
            let r = r0 + (hash2(j, ri, seed + 7) - 0.5) * (r0 > R - 3 ? 0.3 : 0.8);
            if (r0 >= R - 0.2) r += coast(a);
            else if (r0 >= R - 1.2) r += coast(a) * 0.5;
            const x = Math.sin(a) * r, z = Math.cos(a) * r;
            let y = heights(r0);
            // Flat in the middle, where the fan's thin triangles would show every slope.
            if (r0 < R - 1.6) y = (vnoise(x * 0.35, z * 0.35, seed + 3) - 0.5) * 0.05 * clamp01((r0 - 5) / 4);
            ring.push([x, y, z]);
        }
        pts.push(ring);
    }
    const P = [], CC = [];
    const c = new THREE.Color();
    // Colour per vertex (smooth patches), times a small per-face jitter (the facets).
    const colAt = (x, z, out) => {
        const r = Math.hypot(x, z);
        const n1 = vnoise(x * 0.16, z * 0.16, seed + 11), n2 = vnoise(x * 0.33 + 5, z * 0.33, seed + 13);
        if (r > R + 0.9) return out.copy(wet);
        if (r > R - 1.2) return out.copy(sand).lerp(wet, clamp01((r - (R - 0.1)) / 1.2));
        // Faded in the middle, where the fan's thin wedges would stretch them into rays.
        const k = clamp01((r - 4) / 7);
        out.copy(ground).lerp(dark, clamp01((n1 - 0.45) * 3) * k);
        out.lerp(patch, clamp01((n2 - 0.58) * 5) * 0.8 * k);
        if (r > R - 4.5) out.lerp(sand, clamp01((r - (R - 4.5)) / 3.3));
        return out;
    };
    const c1 = new THREE.Color(), c2 = new THREE.Color(), c3 = new THREE.Color();
    const tri = (a, b, d) => {
        const cx = (a[0] + b[0] + d[0]) / 3, cz = (a[2] + b[2] + d[2]) / 3;
        const j = Math.hypot(cx, cz) < 6 ? 1 : 0.965 + hash2(cx * 10, cz * 10, seed) * 0.07;
        colAt(a[0], a[2], c1).multiplyScalar(j);
        colAt(b[0], b[2], c2).multiplyScalar(j);
        colAt(d[0], d[2], c3).multiplyScalar(j);
        P.push(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2]);
        CC.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b, c3.r, c3.g, c3.b);
    };
    for (let ri = 1; ri < pts.length; ri++) {
        const A = pts[ri - 1], B = pts[ri];
        for (let j = 0; j < S; j++) {
            const j2 = (j + 1) % S;
            if (ri === 1) { tri(A[0], B[j], B[j2]); continue; }
            tri(A[j], B[j], A[j2]);
            tri(A[j2], B[j], B[j2]);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(CC, 3));
    g.computeVertexNormals();
    return [new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true}))];
}

// Foam along the real waterline, following the coast's bulges.
function buildShore(seed, theme) {
    const R = islandR(), coast = coastOf(seed), S = 128;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= S; j++) {
        const a = j / S * TAU, r = R + 0.05 + coast(a);
        for (const [dr, v] of [[-0.35, 0], [0.9, 1]]) {
            pos.push(Math.sin(a) * (r + dr), WATER_Y + 0.02, Math.cos(a) * (r + dr));
            uv.push(j / S, v);
        }
        if (j < S) { const k = j * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
        uniforms: {uTime: {value: 0}, uColor: {value: new THREE.Color(theme === 'cinder' ? 0xffc8a0 : 0xffffff)}},
        transparent: true, depthWrite: false,
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
            uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
            void main() {
                float a = vUv.x * 6.2831853;
                float edge = 1.0 - smoothstep(0.12, 0.32, vUv.y + 0.05 * sin(a * 37.0 + uTime * 1.7));
                float wv = fract(uTime * 0.28 + sin(a * 9.0) * 0.06);
                float wave = smoothstep(0.08, 0.0, abs(vUv.y - wv)) * (1.0 - wv);
                float alpha = clamp(edge * 0.85 + wave * 0.6, 0.0, 1.0) * smoothstep(0.0, 0.08, vUv.y + 0.02);
                gl_FragColor = vec4(uColor, alpha);
                #include <colorspace_fragment>
            }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = -1;
    return mesh;
}

function waterMaterial(theme, pal) {
    const water = new THREE.Color(pal.water ?? 0x3b7d86);
    const tint = {shore: 0x7fd8d0, grove: 0x2fa0a0, dunes: 0x6fe0e0, cinder: 0xff6a2a, frost: 0x7ab8e8}[theme] ?? 0x7fd8d0;
    const shallow = water.clone().lerp(new THREE.Color(tint), theme === 'cinder' ? 0.2 : 0.32);
    const deep = water.clone().multiplyScalar(0.6);
    return new THREE.ShaderMaterial({
        uniforms: {
            uTime: {value: 0}, uR: {value: islandR()},
            uShallow: {value: shallow}, uDeep: {value: deep}, uFoam: {value: new THREE.Color(theme === 'cinder' ? 0xd8c8c0 : 0xf4fbff)},
            uFog: {value: new THREE.Color()}, uFogNear: {value: 40}, uFogFar: {value: 120},
            uSun: {value: new THREE.Vector3(-0.45, 0.85, 0.35).normalize()},
        },
        vertexShader: `
            uniform float uTime, uR;
            varying vec3 vW;
            void main() {
                vec3 p = position;
                float d = length(p.xz);
                p.y += (sin(p.x * 0.33 + uTime * 1.2) + sin(p.z * 0.41 - uTime * 0.9)) * 0.07 * smoothstep(uR + 1.0, uR + 7.0, d);
                vec4 w = modelMatrix * vec4(p, 1.0);
                vW = w.xyz;
                gl_Position = projectionMatrix * viewMatrix * w;
            }`,
        fragmentShader: `
            uniform float uTime, uR, uFogNear, uFogFar;
            uniform vec3 uShallow, uDeep, uFoam, uFog, uSun;
            varying vec3 vW;
            void main() {
                vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
                if (n.y < 0.0) n = -n;
                float d = length(vW.xz);
                float s = d - uR;
                vec3 c = mix(uShallow, uDeep, smoothstep(0.0, 18.0, s));
                c *= 0.8 + 0.32 * max(dot(n, uSun), 0.0);
                float ang = atan(vW.z, vW.x);
                float band = sin(s * 2.1 - uTime * 1.5 + sin(ang * 7.0) * 0.8);
                float foam = smoothstep(0.86, 0.98, band) * (1.0 - smoothstep(2.0, 7.0, s)) * 0.3 * smoothstep(0.2, 0.7, sin(ang * 11.0 + uTime * 0.3) * 0.5 + 0.5);
                c = mix(c, uFoam, foam);
                float fd = length(vW - cameraPosition);
                c = mix(c, uFog, smoothstep(uFogNear, uFogFar, fd));
                gl_FragColor = vec4(c, 1.0);
                #include <colorspace_fragment>
            }`,
    });
}

function waterGeometry() {
    const R = islandR();
    const radii = [R - 3, R - 1, R, R + 0.8, R + 1.6, R + 2.6, R + 3.8, R + 5.5, R + 8, R + 11, R + 15, R + 21, R + 30, R + 45, R + 70, R + 110, R + 180];
    const S = 96;
    const pos = [], idx = [];
    for (let i = 0; i < radii.length; i++) {
        for (let j = 0; j < S; j++) {
            const a = (j + (i % 2) * 0.5) / S * TAU;
            pos.push(Math.sin(a) * radii[i], WATER_Y, Math.cos(a) * radii[i]);
        }
    }
    for (let i = 1; i < radii.length; i++) {
        for (let j = 0; j < S; j++) {
            const a = (i - 1) * S + j, b = (i - 1) * S + (j + 1) % S, c = i * S + j, d = i * S + (j + 1) % S;
            if (i % 2) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
}

// Flat or busy props are fewer, small tufts more.
const PROP_WEIGHT = {puddle: 0.45, dune: 0.5, lavacrack: 0.7, reeds: 1.3, glowcap: 1.3, iceshard: 1.1, icicle: 0.8, skull: 0.6};

function normProps(props) {
    const out = [];
    for (const p of props || []) {
        if (typeof p === 'string') out.push({kind: p, n: 0});
        else if (p && p.kind) out.push({kind: p.kind, n: p.n ?? p.count ?? 0});
    }
    return out;
}

function buildProps(island, seed) {
    const R = islandR();
    const r = rng(seed ^ 0x5bd1e995);
    const list = normProps(island.props);
    const placed = [];
    const items = [];
    const fits = (x, z, rad) => {
        for (const p of placed) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < (p[2] + rad) ** 2) return false;
        return true;
    };
    for (const {kind, n} of list) {
        const want = n || Math.round((30 / Math.max(1, list.length) + 3) * (PROP_WEIGHT[kind] ?? 1));
        for (let i = 0; i < want; i++) {
            let obj;
            try { obj = createProp(kind, r); } catch (_) { obj = null; }
            if (!obj) break;
            const box = new THREE.Box3().setFromObject(obj);
            const size = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5;
            // Tall or wide props stand on the beach, outside the walkable disc, so they
            // never hide the fight; the rest may sit anywhere but the start.
            const big = size > 1.1 || box.max.y > 1.8;
            const coast = coastOf(seed);
            let ok = false, x = 0, z = 0, y = 0, s = big ? 0.75 + r() * 0.25 : 0.85 + r() * 0.4;
            for (let tries = 0; tries < 14 && !ok; tries++) {
                const a = r() * TAU;
                const rr = big ? R + 0.4 + r() * (0.6 + coast(a)) : (r() < 0.55 ? R * (0.62 + r() * 0.36) : 6 + r() * (R - 8));
                x = Math.sin(a) * rr; z = Math.cos(a) * rr;
                y = rr > R - 0.3 ? -0.05 - Math.max(0, rr - R - coast(a)) * 0.3 : 0;
                ok = fits(x, z, size * s * 0.9);
            }
            if (!ok) continue;
            placed.push([x, z, size * s * 0.9]);
            obj.position.set(x, y, z);
            obj.rotation.y = r() * TAU;
            obj.scale.multiplyScalar(s);
            for (const it of meshItems(obj)) items.push(it);
        }
    }
    return mergeByMaterial(items);
}

// ---------------------------------------------------------------- the renderer

export function createRenderer(canvas) {
    const gl = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'high-performance', stencil: false});
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.8, 500);
    const fog = new THREE.Fog(0x2a5a64, 50, 140);
    scene.fog = fog;
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.3);
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(-9, 16, 7);
    scene.add(hemi, sun, sun.target);

    // Temps: the frame loop allocates nothing.
    const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
    const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
    const Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
    const C = new THREE.Color();
    const frustum = new THREE.Frustum(), sphere = new THREE.Sphere();
    const anim = {t: 0, walk: 0, move: 0, attack: 0, hit: 0, dying: 0, hooked: false, chomp: 0, swing: 0, hookOut: false};
    const COL = {white: new THREE.Color(0xffffff), gold: new THREE.Color(0xffd34a), blood: new THREE.Color(0xc23a2a),
        dust: new THREE.Color(0xcdb894), spark: new THREE.Color(0xfff2c0), acid: new THREE.Color(0xb0f43a),
        stink: new THREE.Color(0xa8b84a), hurt: new THREE.Color(0xff3030), boss: new THREE.Color(0xff6a3a),
        mut: new THREE.Color(0xd8a0ff), confetti: [0xff6b6b, 0xffd84a, 0x6fe3ff, 0x7dff8a, 0xc59bff].map(h => new THREE.Color(h))};

    let theme = THEMES.shore, island = null;
    const islandGroup = new THREE.Group();
    scene.add(islandGroup);
    let water = null, shore = null;

    // ------------------------------------------------------ hero
    const heroFx = {value: new THREE.Vector4(1, 1, 1, 0)};
    const heroWrap = new THREE.Group();
    scene.add(heroWrap);
    let hero = null;
    const heroMats = new Map();
    function patchHero() {
        if (!hero) return;
        hero.root.traverse(o => {
            if (!o.isMesh || !o.material || Array.isArray(o.material) || o.material.userData.hkHero) return;
            let m = heroMats.get(o.material);
            if (!m) heroMats.set(o.material, m = heroMaterial(o.material, heroFx));
            o.material = m;
        });
    }
    try {
        hero = createHero();
        heroWrap.add(hero.root);
        patchHero();
    } catch (e) { console.warn('hooks-render: hero', e); }
    const heroMuts = {};
    let heroWeapons = [], cleaverLvl = 1;

    // ------------------------------------------------------ batches and pools
    const blobTex = blobTexture();
    const blobs = new Blobs(scene, 256, blobTex);
    const rigs = new Map(), rigList = [];
    const shotBatches = new Map(), shotList = [];
    const octa = new THREE.OctahedronGeometry(1, 0);
    const debris = new Particles(scene, 700, octa, false);
    const glows = new Particles(scene, 500, octa, true);
    const ringGeo = new THREE.RingGeometry(0.86, 1, 48, 1);
    ringGeo.rotateX(-Math.PI / 2);
    const rings = new Flats(scene, 40, ringGeo);
    const ARC = 2.3;
    // A crescent: bright at the rim, gone toward Maw and at both ends.
    const arcGeo = new THREE.RingGeometry(0.45, 1, 24, 3, -Math.PI / 2 - ARC / 2, ARC);
    {
        const p = arcGeo.attributes.position, col = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), r = Math.hypot(x, y), u = (Math.atan2(y, x) - (-Math.PI / 2 - ARC / 2)) / ARC;
            const k = Math.pow(clamp01((r - 0.45) / 0.55), 2.2) * Math.sin(clamp01(u) * Math.PI);
            col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
        }
        arcGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    arcGeo.rotateX(-Math.PI / 2);
    const arcs = new Flats(scene, 12, arcGeo);
    arcs.mat.vertexColors = true;
    const discGeo = new THREE.CircleGeometry(1, 32);
    discGeo.rotateX(-Math.PI / 2);
    const discs = new Flats(scene, 16, discGeo);

    const link = tryShot(['chain', 'chainlink', 'link']) || new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 4, 6), new THREE.MeshLambertMaterial({color: 0x8a5a3a}));
    const head = tryShot(['hook', 'hookhead', 'head']) || new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 5), new THREE.MeshLambertMaterial({color: 0x9a9aa0}));
    const chainBatch = new TemplateBatch(scene, link, 128, false);
    const hookBatch = new TemplateBatch(scene, head, 4, false);
    const linkLen = Math.max(0.12, chainBatch.radius * 1.5);
    const coinBatch = new TemplateBatch(scene, tryShot(['coin']) ||
        new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 10).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({color: 0xffc83a})), 64, false);
    for (const im of coinBatch.meshes) im.renderOrder = 10;

    function rigFor(kind, cap) {
        let b = rigs.get(kind);
        if (b === undefined) {
            try { b = new RigBatch(scene, kind, engine()?.MONSTERS?.[kind]?.boss ? 2 : cap || 32); } catch (e) { console.warn('hooks-render: rig', kind, e); b = null; }
            rigs.set(kind, b);
            if (b) rigList.push(b);
        }
        return b;
    }
    function shotFor(kind) {
        let b = shotBatches.get(kind);
        if (b === undefined) {
            const look = SHOT_LOOK[kind] || {y: 0.7, size: 1.3, names: [kind]};
            const t = tryShot(look.names || [kind]);
            b = t ? new TemplateBatch(scene, t, 16, !!look.fade) : null;
            if (b) b.look = look;
            shotBatches.set(kind, b);
            if (b) shotList.push(b);
        }
        return b;
    }

    // Ambient motes: fireflies, embers, snow, dust, pollen.
    const MOTES = 70;
    const moteMat = new THREE.MeshBasicMaterial({color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending});
    const motes = new THREE.InstancedMesh(octa, moteMat, MOTES);
    motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    scene.add(motes);
    const mx = new Float32Array(MOTES), my = new Float32Array(MOTES), mz = new Float32Array(MOTES), mp = new Float32Array(MOTES);
    for (let i = 0; i < MOTES; i++) { mx[i] = (Math.random() - 0.5) * 52; my[i] = Math.random() * 5; mz[i] = (Math.random() - 0.5) * 52; mp[i] = Math.random() * 100; }

    // Under the boss.
    const bossRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color: 0xff5a2a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6}));
    bossRing.visible = false;
    bossRing.renderOrder = 3;
    scene.add(bossRing);

    // ------------------------------------------------------ DOM overlay: text pops, vignettes
    const overlay = document.createElement('div');
    overlay.className = 'hk-fx';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;overflow:hidden;';
    const vignette = document.createElement('div');
    vignette.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 60%,rgba(210,24,12,.42) 100%);';
    const darken = document.createElement('div');
    darken.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 30%,rgba(12,0,24,.75) 100%);';
    overlay.append(vignette, darken);
    const pops = [];
    for (let i = 0; i < 20; i++) {
        const el = document.createElement('div');
        // A dark eight-way outline keeps light text readable on sand, snow and moss alike.
        el.style.cssText = 'position:absolute;left:0;top:0;opacity:0;white-space:nowrap;font:900 20px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.02em;' +
            'color:#fff;text-shadow:-2px 0 #1b1020,2px 0 #1b1020,0 -2px #1b1020,0 2px #1b1020,-1.5px -1.5px #1b1020,1.5px -1.5px #1b1020,-1.5px 1.5px #1b1020,1.5px 1.5px #1b1020,0 3px 6px rgba(0,0,0,.55);' +
            'transform:translate(-50%,-50%);will-change:transform,opacity;';
        overlay.appendChild(el);
        pops.push(el);
    }
    let popIdx = 0, popWindow = 0, popCount = 0;
    // Pops in large, settles, holds fully opaque, then rises away.
    const POP_KF = [
        {transform: 'translate(-50%,-50%) scale(.7)', opacity: 0},
        {transform: 'translate(-50%,-60%) scale(1)', opacity: 1, offset: 0.03},
        {transform: 'translate(-50%,-90%) scale(1.5)', opacity: 1, offset: 0.12},
        {transform: 'translate(-50%,-120%) scale(1.15)', opacity: 1, offset: 0.3},
        {transform: 'translate(-50%,-170%) scale(1.1)', opacity: 1, offset: 0.75},
        {transform: 'translate(-50%,-230%) scale(1)', opacity: 0},
    ];
    const POP_OPT = {duration: 1100, easing: 'cubic-bezier(.2,.7,.3,1)'};
    const POP_BIG = {duration: 1700, easing: 'cubic-bezier(.2,.7,.3,1)'};
    const FLASH_KF = [{opacity: 1}, {opacity: 0}];
    const FLASH_OPT = {duration: 450, easing: 'ease-out'};
    const DARK_KF = [{opacity: 0}, {opacity: 1, offset: 0.2}, {opacity: 1, offset: 0.6}, {opacity: 0}];
    const DARK_OPT = {duration: 2600, easing: 'ease-in-out'};
    let lastVignette = -1, lastEatPop = -1;

    function placeOverlay() {
        if (!canvas.parentElement) return;
        if (overlay.previousSibling !== canvas) canvas.after(overlay);
        const s = overlay.style;
        s.left = canvas.offsetLeft + 'px';
        s.top = canvas.offsetTop + 'px';
        s.width = canvas.clientWidth + 'px';
        s.height = canvas.clientHeight + 'px';
    }

    function pop(text, x, y, z, color, big) {
        if (!viewW || !overlay.isConnected || pvKind) return;
        if (!big) {
            if (time - popWindow > 0.3) { popWindow = time; popCount = 0; }
            if (++popCount > 3) return;
        }
        V.set(x, y, z).project(camera);
        if (V.z > 1 || V.x < -1.05 || V.x > 1.05 || V.y < -1.05 || V.y > 1.05) return;
        const el = pops[popIdx];
        popIdx = (popIdx + 1) % pops.length;
        for (const a of el.getAnimations()) a.cancel();
        el.textContent = text;
        el.style.left = ((V.x + 1) * 0.5 * viewW + (big ? 0 : (Math.random() - 0.5) * 36)).toFixed(1) + 'px';
        el.style.top = ((1 - V.y) * 0.5 * viewH).toFixed(1) + 'px';
        el.style.color = color || '#fff';
        el.style.fontSize = big ? '30px' : '20px';
        el.animate(POP_KF, big ? POP_BIG : POP_OPT);
    }

    // ------------------------------------------------------ coins fly to a screen corner
    const COINS = 64;
    const cx0 = new Float32Array(COINS), cz0 = new Float32Array(COINS), cvx = new Float32Array(COINS),
        cvz = new Float32Array(COINS), ct = new Float32Array(COINS), cval = new Float32Array(COINS);
    let coinN = 0;
    const coinTarget = {x: 0.88, y: 0.07};
    let onCoin = null;

    // ------------------------------------------------------ state
    let viewW = 0, viewH = 0, prCap = Math.min(window.devicePixelRatio || 1, 2);
    let time = 0;
    let curRun = null, snapTime = -1;
    const slots = new Slots(), shotSlots = new Slots();
    const hs = {a: 0, move: 0};
    let heroHit = 0, heroHitRed = false, chompT = 1, swingT = 1, throwT = 1, deadT = -1, mutT = 1, clearT = -1;
    let bossFocusT = 0, bossFocusId = null;
    let trauma = 0;
    const cam = {x: 0, z: 0, dist: 20, zoom: 0, lx: 0, lz: 0, orbit: 0.6};
    let qMode = 'auto', qLevel = 0, slowAcc = 0, fastAcc = 0, drops = 0, ema = 1 / 60, jitter = 0, coolDown = 1.5;
    let disposed = false;
    let pvKind = null;

    // ------------------------------------------------------ island

    function clearIsland() {
        for (const o of [...islandGroup.children]) {
            islandGroup.remove(o);
            if (o.userData.owned) { o.geometry.dispose(); if (o.userData.ownMat) o.material.dispose(); }
        }
        water = null; shore = null;
    }

    function setIsland(isl) {
        const E = engine();
        if (typeof isl === 'number') isl = E?.ISLANDS?.[isl];
        else if (typeof isl === 'string') isl = E?.ISLANDS?.find(i => i.id === isl);
        pvKind = null;
        if (!isl || isl === island) return;
        island = isl;
        const themeName = themeOf(isl);
        theme = THEMES[themeName];
        clearIsland();
        const seed = hashStr(String(isl.id ?? isl.name ?? 'isle'));
        for (const m of buildTerrain(isl, themeName, seed)) {
            m.userData.owned = true; m.userData.ownMat = true;
            islandGroup.add(m);
        }
        water = new THREE.Mesh(waterGeometry(), waterMaterial(themeName, isl.palette || {}));
        water.userData.owned = true; water.userData.ownMat = true;
        water.renderOrder = -2;
        islandGroup.add(water);
        shore = buildShore(seed, themeName);
        shore.userData.owned = true; shore.userData.ownMat = true;
        islandGroup.add(shore);
        try {
            for (const m of buildProps(isl, seed)) { m.userData.owned = true; islandGroup.add(m); }
        } catch (e) { console.warn('hooks-render: props', e); }

        hemi.color.setHex(theme.sky);
        hemi.groundColor.setHex(theme.gnd);
        hemi.intensity = theme.hemiI;
        sun.color.setHex(theme.sun);
        sun.intensity = theme.sunI;
        fog.color.set(isl.palette?.water ?? 0x3b7d86).multiplyScalar(0.5);
        water.material.uniforms.uFog.value.copy(fog.color);
        moteMat.color.setHex(theme.mote);
        // Warm the rigs this island uses, so the first spawn does not hitch.
        const crowd = engine()?.MAX_ALIVE || 150;
        for (const k of isl.kinds || []) rigFor(k, crowd);
        if (isl.boss) {
            rigFor(isl.boss);
            for (const k of engine()?.MONSTERS?.[isl.boss]?.summon?.kinds || []) rigFor(k, 32);
        }
        clearEffects();
        warm();
    }

    // Builds the batches this island and loadout will need and compiles their programs now,
    // so the first glob or summon does not hitch mid-fight.
    const WEAPON_SHOTS = {spit: ['glob', 'splash'], boomerang: ['boomerang'], slam: ['shockwave'], stink: ['cloud'], thorns: ['thorn']};
    function warm() {
        for (const w of heroWeapons) for (const k of WEAPON_SHOTS[w] || []) shotFor(k);
        for (const b of rigList) for (const im of b.meshes) im.visible = true;
        for (const b of shotList) for (const im of b.meshes) im.visible = true;
        try { gl.compile(scene, camera); } catch (_) { /* best effort */ }
    }

    function clearEffects() {
        debris.clear(); glows.clear(); rings.clear(); arcs.clear(); discs.clear();
        coinN = 0;
        trauma = 0; bossFocusT = 0; deadT = -1; clearT = -1; heroHit = 0;
        chompT = swingT = throwT = mutT = 1;
        heroFx.value.w = 0;
    }

    // ------------------------------------------------------ hero setup

    function applyMuts(target, muts) {
        if (!target) return;
        try { target.setMutations(muts); } catch (e) { console.warn('hooks-render: mutations', e); }
    }

    function setHero(eaten, loadout) {
        const E = engine();
        const m = E && eaten ? E.mutations(eaten) : {};
        for (const k in heroMuts) delete heroMuts[k];
        Object.assign(heroMuts, m);
        heroWeapons = (loadout?.weapons || []).map(w => typeof w === 'string' ? w : w && w.id).filter(Boolean);
        const cl = (loadout?.weapons || []).find(w => w && w.id === 'cleaver');
        cleaverLvl = cl ? cl.lvl || 1 : 1;
        if (hero) {
            applyMuts(hero, heroMuts);
            try { hero.setWeapons(heroWeapons); } catch (_) { /* optional */ }
            patchHero();
        }
        if (pv.hero) {
            applyMuts(pv.hero, heroMuts);
            try { pv.hero.setWeapons(pv.kind === 'gear' ? (pv.id && pv.id !== 'hook' ? [pv.id] : []) : heroWeapons); } catch (_) { /* optional */ }
            pv.fit = true;
        }
    }

    // ------------------------------------------------------ runs and events

    function startRun(run) {
        curRun = run;
        snapTime = -1;
        slots.clear();
        shotSlots.clear();
        clearEffects();
        if (run) {
            const h = run.hero;
            hs.a = h.angle || 0; hs.move = 0;
            cam.x = h.x; cam.z = h.z; cam.lx = cam.lz = 0; cam.zoom = 0;
            if (run.parts) { Object.assign(heroMuts, run.parts); applyMuts(hero, heroMuts); patchHero(); }
        }
    }

    function snapshot(run) {
        if (run.time === snapTime) return;
        snapTime = run.time;
        slots.sync(run.monsters);
        shotSlots.sync(run.shots || []);
    }

    const bossy = s => { const b = rigs.get(s.kind); return !!b && b.boss; };
    function midY(s) {
        const b = rigs.get(s.kind), src = s.src;
        return b ? b.scale * b.height * 0.55 : 0.6;
    }

    function consume(events, run) {
        if (run && run !== curRun) startRun(run);
        if (!curRun) return;
        snapshot(curRun);
        if (!events || !events.length) return;
        const lowFx = qLevel >= 3;
        const h = curRun.hero, hx = h.x, hz = h.z, size = h.size || 1;
        for (let i = 0; i < events.length; i++) {
            const e = events[i];
            const s = e.id ? slots.map.get(e.id) : null;
            switch (e.t) {
                case 'hook':
                    debris.burst(hx, 0.3, hz, 4, COL.dust, 2, 1.5, 0.4, 0.09, 6, 0.6);
                    break;
                case 'bite':
                    if (s) {
                        s.flash = bossy(s) ? 0.5 : 1;
                        const y = midY(s);
                        debris.burst(s.x, y, s.z, lowFx ? 5 : 10, COL.blood, 3.5, 3, 0.5, 0.1, 12, 0);
                        glows.burst(s.x, y, s.z, 6, COL.spark, 4, 2, 0.25, 0.12, 0, 0);
                        rings.spawn(s.x, 0.1, s.z, 0, 0.3, 1.6, 0.3, COL.spark, 0.8);
                    }
                    trauma = Math.min(1, trauma + 0.12);
                    break;
                case 'chomp': {
                    chompT = 0;
                    const big = s && bossy(s);
                    trauma = Math.min(1, trauma + (big ? 0.5 : 0.36));
                    const mxp = hx + Math.sin(hs.a) * 0.9 * size, mzp = hz + Math.cos(hs.a) * 0.9 * size;
                    const b = s ? rigs.get(s.kind) : null;
                    if (s) s.flash = big ? 0.5 : 1;
                    debris.burst(mxp, 0.9 * size, mzp, lowFx ? 8 : 16, b ? b.color : COL.dust, 4.5, 4, 0.7, 0.13, 14, 0.4);
                    glows.burst(mxp, 0.9 * size, mzp, 8, COL.spark, 5, 2.5, 0.3, 0.16, 0, 0);
                    rings.spawn(mxp, 0.1, mzp, 0, 0.4, 2.2 * size, 0.35, COL.white, 0.7);
                    if (e.damage) pop(String(Math.round(e.damage)), mxp + 1.2 * size, 1.8 * size, mzp, e.crit ? '#ffd84a' : '#ffffff', false);
                    break;
                }
                case 'eat': {
                    const st = STAT_STYLE[e.stat];
                    const amt = e.amount ?? 0;
                    if (amt > 0 && time - lastEatPop > 0.45) {
                        lastEatPop = time;
                        const num = amt >= 10 ? String(Math.round(amt)) : amt >= 1 ? amt.toFixed(1) : amt.toFixed(2);
                        pop('+' + (num.includes('.') ? num.replace(/\.?0+$/, '') : num) + ' ' + (st ? st[0] : e.stat || ''), hx, 3.6 * size, hz, st ? st[1] : '#fff', false);
                    }
                    C.set(st ? st[1] : '#ffffff');
                    glows.burst(hx, 1.2 * size, hz, lowFx ? 6 : 12, C, 2.5, 3.5, 0.6, 0.12, -1.5, 1.2 * size);
                    mutT = Math.min(mutT, 0.6);
                    if (s && bossy(s) && !s.done) {
                        s.done = true;
                        trauma = 1;
                        rings.spawn(s.x, 0.1, s.z, 0, 1, 14, 0.9, COL.boss, 1);
                        glows.burst(s.x, 2, s.z, 40, COL.gold, 10, 6, 1.2, 0.3, 3, 3);
                        debris.burst(s.x, 1.5, s.z, 50, rigs.get(s.kind).color, 9, 5, 1, 0.3, 14, 3);
                    }
                    break;
                }
                case 'hit':
                    if (s) {
                        s.flash = Math.max(s.flash, bossy(s) ? 0.45 : 0.8);
                        if (e.crit) {
                            const y = midY(s);
                            glows.burst(s.x, y, s.z, 6, COL.gold, 5, 2, 0.25, 0.15, 0, 0);
                            pop(String(Math.round(e.damage || 0)), s.x, y + 1.3, s.z, '#ffd84a', false);
                        } else if (!lowFx) glows.burst(s.x, midY(s), s.z, 2, COL.spark, 3, 1.5, 0.18, 0.1, 0, 0);
                    }
                    break;
                case 'swing': {
                    swingT = 0;
                    const a = e.angle ?? hs.a;
                    const E = engine();
                    const st = E && E.gearStats ? E.gearStats('cleaver', cleaverLvl) : null;
                    const r = (h.radius || 0.85) + (st ? st.range : 2.4) * (curRun.st ? curRun.st.reach : 1);
                    arcs.spawn(hx, 0.5, hz, a, r * 0.75, r, 0.26, COL.white, 0.85);
                    debris.burst(hx + Math.sin(a) * r * 0.7, 0.2, hz + Math.cos(a) * r * 0.7, 4, COL.dust, 2.5, 1.2, 0.35, 0.09, 6, 1);
                    break;
                }
                case 'throw': {
                    throwT = 0;
                    const a = e.angle ?? hs.a;
                    debris.burst(hx + Math.sin(a) * 0.8 * size, 0.9 * size, hz + Math.cos(a) * 0.8 * size, 3, e.weapon === 'spit' ? COL.acid : COL.dust, 2, 1, 0.3, 0.08, 4, 0);
                    break;
                }
                case 'pulse':
                    if (e.weapon === 'stink') {
                        for (let k = 0; k < (lowFx ? 4 : 8); k++) debris.spawn(hx + (Math.random() - 0.5) * 3 * size, 0.4, hz + (Math.random() - 0.5) * 3 * size,
                            (Math.random() - 0.5) * 1.2, 0.6 + Math.random() * 0.6, (Math.random() - 0.5) * 1.2, 1.2, 0.3, -0.2, 1, COL.stink);
                    } else {
                        swingT = 0;
                        trauma = Math.min(1, trauma + 0.25);
                        discs.spawn(hx, 0.06, hz, 0, 0.5 * size, 3.4 * size, 0.3, COL.dust, 0.5);
                        debris.burst(hx, 0.2, hz, lowFx ? 8 : 18, COL.dust, 6, 2, 0.6, 0.12, 10, 2 * size);
                    }
                    break;
                case 'hurt':
                    heroHit = 1; heroHitRed = true;
                    trauma = Math.min(1, trauma + 0.2);
                    debris.burst(hx, 1 * size, hz, 5, COL.hurt, 3, 2.5, 0.4, 0.1, 12, 0);
                    if (time - lastVignette > 0.7 && overlay.isConnected) { lastVignette = time; vignette.animate(FLASH_KF, FLASH_OPT); }
                    break;
                case 'die':
                    if (s && !s.swallowed) {
                        const b = rigs.get(s.kind);
                        const y = midY(s);
                        debris.burst(s.x, y, s.z, lowFx ? 6 : 12, b ? b.color : COL.dust, 4, 4, 0.8, 0.13, 14, 0.4);
                        discs.spawn(s.x, 0.05, s.z, 0, 0.3, 1.4, 0.4, COL.spark, 0.35);
                    }
                    break;
                case 'coin':
                    spawnCoins(e.x ?? hx, e.z ?? hz, e.n || 1);
                    break;
                case 'spawn':
                    if (s) {
                        const b = rigFor(s.kind);
                        if (!lowFx) debris.burst(s.x, 0.15, s.z, 5, COL.dust, 2, 2, 0.45, 0.1, 8, 0.6);
                        if (b && b.boss) rings.spawn(s.x, 0.1, s.z, 0, 1, 8, 0.6, COL.boss, 1);
                    }
                    break;
                case 'boss':
                    bossFocusT = 2.6;
                    bossFocusId = e.id;
                    trauma = Math.min(1, trauma + 0.7);
                    if (s) {
                        rings.spawn(s.x, 0.1, s.z, 0, 1, 16, 1.1, COL.boss, 1);
                        rings.spawn(s.x, 0.12, s.z, 0, 0.5, 10, 0.8, COL.spark, 0.8);
                        debris.burst(s.x, 0.4, s.z, lowFx ? 20 : 50, COL.dust, 10, 4, 1.2, 0.25, 12, 4);
                    }
                    if (overlay.isConnected) darken.animate(DARK_KF, DARK_OPT);
                    break;
                case 'mutate':
                    if (e.part) {
                        heroMuts[e.part] = e.tier;
                        applyMuts(hero, heroMuts);
                        patchHero();
                        if (pv.hero) applyMuts(pv.hero, heroMuts);
                    }
                    mutT = 0;
                    heroHit = 1; heroHitRed = false;
                    rings.spawn(hx, 0.1, hz, 0, 0.5, 5 * size, 0.7, COL.mut, 1);
                    glows.burst(hx, 1.2 * size, hz, 30, COL.mut, 4, 5, 1, 0.16, -1, 1.5 * size);
                    pop((PART_NAME[e.part] || e.part || '') + ' ' + (ROMAN[e.tier] || ''), hx, 3.4 * size, hz, '#e6c2ff', true);
                    break;
                case 'clear':
                    clearT = 0;
                    for (let k = 0; k < 5; k++) glows.burst(hx, 2 * size, hz, 16, COL.confetti[k], 6, 7, 1.6, 0.18, 4, 3);
                    rings.spawn(hx, 0.1, hz, 0, 1, 12, 1, COL.gold, 1);
                    break;
                case 'dead':
                    deadT = 0;
                    trauma = Math.min(1, trauma + 0.5);
                    break;
            }
        }
    }

    function spawnCoins(x, z, n) {
        const k = Math.min(n, 4);
        for (let i = 0; i < k; i++) {
            let j = coinN;
            if (j >= COINS) { j = (Math.random() * COINS) | 0; if (onCoin) onCoin(cval[j]); } else coinN++;
            const a = Math.random() * TAU, sp = 1 + Math.random() * 1.6;
            cx0[j] = x; cz0[j] = z;
            cvx[j] = Math.sin(a) * sp; cvz[j] = Math.cos(a) * sp;
            ct[j] = -i * 0.05;
            cval[j] = Math.floor(n / k) + (i < n % k ? 1 : 0);
        }
    }

    // ------------------------------------------------------ per frame

    function updateCoins(dt) {
        coinBatch.begin();
        if (coinN) {
            // The corner, a few metres in front of the camera.
            V2.set(coinTarget.x * 2 - 1, 1 - coinTarget.y * 2, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(6).add(camera.position);
            for (let i = 0; i < coinN; i++) {
                ct[i] += dt;
                const t = ct[i];
                if (t >= 1.05) {
                    if (onCoin) onCoin(cval[i]);
                    const j = --coinN;
                    if (i !== j) { cx0[i] = cx0[j]; cz0[i] = cz0[j]; cvx[i] = cvx[j]; cvz[i] = cvz[j]; ct[i] = ct[j]; cval[i] = cval[j]; }
                    i--;
                    continue;
                }
                const pt = Math.max(0, Math.min(t, 0.35));
                let x = cx0[i] + cvx[i] * pt, z = cz0[i] + cvz[i] * pt, y = 0.6 + 7 * pt - 14 * pt * pt, sc = 0.26 / coinBatch.extent;
                if (t > 0.35) {
                    const f = (t - 0.35) / 0.7, e = f * f * (3 - 2 * f);
                    const d0 = V3.set(x, y, z).distanceTo(camera.position);
                    x += (V2.x - x) * e; y += (V2.y - y) * e; z += (V2.z - z) * e;
                    sc *= (1 + (6 / d0 - 1) * e) * (1 - 0.2 * e);
                }
                M.makeRotationY(time * 9 + i);
                M.scale(V3.set(sc, sc, sc));
                M.setPosition(x, Math.max(y, 0.3), z);
                coinBatch.add(M, 0.25, 1);
            }
        }
        coinBatch.end();
    }

    function updateMotes(dt) {
        const kind = qLevel >= 3 || pvKind ? null : theme.motes;
        if (!kind) { motes.count = 0; return; }
        motes.count = MOTES;
        const arr = motes.instanceMatrix.array;
        const W = 26;
        for (let i = 0; i < MOTES; i++) {
            const p = mp[i];
            let s;
            if (kind === 'fireflies') { mx[i] += Math.sin(time * 0.7 + p) * dt * 0.6; mz[i] += Math.cos(time * 0.5 + p * 1.3) * dt * 0.6; my[i] = 0.6 + (p % 2) + Math.sin(time + p) * 0.3; s = 0.07 * Math.max(0, Math.sin(time * 1.7 + p * 3)); }
            else if (kind === 'embers') { my[i] += dt * (0.6 + (p % 1) * 0.8); mx[i] += Math.sin(time * 2 + p) * dt * 0.4; if (my[i] > 5) my[i] = 0; s = 0.06 * (1 - my[i] / 5); }
            else if (kind === 'snow') { my[i] -= dt * (0.8 + (p % 1) * 0.6); mx[i] += Math.sin(time * 0.8 + p) * dt * 0.5 + dt * 0.4; if (my[i] < 0) my[i] = 6; s = 0.06; }
            else if (kind === 'dust') { mx[i] += dt * (1.6 + (p % 1)); my[i] = 0.25 + (p % 1.5) + Math.sin(time * 1.3 + p) * 0.15; s = 0.04; }
            else { mx[i] += Math.sin(time * 0.3 + p) * dt * 0.4; my[i] = 1 + (p % 2.5) + Math.sin(time * 0.6 + p) * 0.4; s = 0.035; }
            const dx = mx[i] - cam.x, dz = mz[i] - cam.z;
            if (dx > W) mx[i] -= 2 * W; else if (dx < -W) mx[i] += 2 * W;
            if (dz > W) mz[i] -= 2 * W; else if (dz < -W) mz[i] += 2 * W;
            writeTRS(arr, i * 16, mx[i], my[i], mz[i], p, s);
        }
        motes.instanceMatrix.needsUpdate = true;
    }

    const lerpX = (o, alpha) => o.px === undefined ? o.x : o.px + (o.x - o.px) * alpha;
    const lerpZ = (o, alpha) => o.pz === undefined ? o.z : o.pz + (o.z - o.pz) * alpha;
    const out = {hx: 0, hz: 0, size: 1, boss: false};

    // 0..1 through a monster's attack: wind-up to 0.4, strike or charge to 0.7, recovery to 1.
    function attackPhase(m) {
        const mv = m.move, wind = (mv && mv.windup) || (m.def && m.def.windup) || 0.45;
        if (m.mode === 1) return 0.4 * clamp01(m.t / wind);
        if (m.mode === 2) return 0.4 + 0.3 * clamp01(m.t / ((mv && mv.time) || 0.75));
        if (m.mode === 3) return 0.7 + 0.3 * clamp01(m.t / 0.5);
        return clamp01(m.t / (wind + 0.5));
    }

    function drawRun(run, alpha, dt) {
        const h = run.hero;
        const size = h.size || 1;
        const hx = lerpX(h, alpha), hz = lerpZ(h, alpha);
        const turn = 1 - Math.exp(-16 * dt);
        hs.a = lerpAngle(hs.a, h.angle || 0, turn);
        const ha = hs.a;

        hs.move = damp(hs.move, h.moving && !run.over ? 1 : 0, 10, dt);
        chompT = Math.min(1, chompT + dt / 0.38);
        swingT = Math.min(1, swingT + dt / 0.32);
        throwT = Math.min(1, throwT + dt / 0.3);
        mutT = Math.min(1, mutT + dt / 0.9);
        heroHit = Math.max(0, heroHit - dt * 4);
        if (deadT >= 0) deadT = Math.min(1, deadT + dt / 1.2);
        if (clearT >= 0) clearT += dt;
        heroWrap.position.set(hx, 0, hz);
        heroWrap.rotation.y = ha;
        const pulse = mutT < 1 ? 1 + Math.sin(mutT * Math.PI) * 0.16 * (1 - mutT) : 1;
        heroWrap.scale.setScalar(size * pulse);
        if (heroHitRed) heroFx.value.set(1, 0.25, 0.2, heroHit * 0.45); else heroFx.value.set(0.95, 0.85, 1, heroHit * 0.8);
        let hookOut = false;
        const hooks = run.hooks || [];
        for (let i = 0; i < hooks.length; i++) if (hooks[i].state !== 'idle') hookOut = true;
        if (hero) {
            anim.t = time; anim.walk = hs.move; anim.move = hs.move; anim.attack = swingT < 1 ? swingT : throwT < 1 ? throwT : 0;
            anim.swing = swingT < 1 ? swingT : 0; anim.hit = heroHit; anim.dying = deadT >= 0 ? deadT : 0;
            anim.hooked = false; anim.chomp = chompT < 1 ? chompT : 0; anim.hookOut = hookOut;
            hero.update(anim);
        }

        frustum.setFromProjectionMatrix(M2.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

        // Monsters
        blobs.begin();
        blobs.add(hx, hz, (h.radius || 0.85) * 1.1);
        for (let i = 0; i < rigList.length; i++) rigList[i].begin();
        let boss = null, bossX = 0, bossZ = 0, bossR = 0;
        const mons = run.monsters;
        for (let i = 0; i < mons.length; i++) {
            const m = mons[i];
            const s = slots.map.get(m.id);
            if (!s) continue;
            const b = rigs.get(m.kind) ?? rigFor(m.kind);
            if (!b) continue;
            s.age += dt;
            s.flash = Math.max(0, s.flash - dt * 9);
            let x = lerpX(m, alpha), z = lerpZ(m, alpha);
            s.a = lerpAngle(s.a, m.angle || 0, turn);
            const rad = m.radius || 0.6;
            let sc = b.scale;
            const st = m.state;
            const d = Math.hypot(x - s.rx, z - s.rz);
            s.rx = x; s.rz = z;
            s.move = damp(s.move, dt > 0 && d / dt > 0.25 && st === 'walk' ? 1 : 0, 8, dt);
            if (s.age < 0.35) { const p = s.age / 0.35; sc *= p < 0.7 ? p / 0.7 * 1.12 : 1.12 - (p - 0.7) / 0.3 * 0.12; }
            let dying = 0;
            if (s.swallowed && (st === 'chomped' || st === 'dying')) {
                // Swallowed: shrinks into the mouth ('chomped' 0.15 s, then 'dying').
                const tt = (st === 'chomped' ? 0 : 0.15) + m.t + alpha * tick();
                const p = clamp01(tt / (b.boss ? 0.6 : 0.36)), e = p * p;
                sc *= 1 - e;
                x += (hx + Math.sin(ha) * 0.7 * size - x) * e; z += (hz + Math.cos(ha) * 0.7 * size - z) * e;
            } else if (st === 'dying') dying = clamp01(m.t / 0.7);
            if (b.boss && st !== 'chomped') { boss = m; bossX = x; bossZ = z; bossR = rad; }
            if (sc <= 0.001) continue;
            sphere.center.set(x, rad, z);
            sphere.radius = b.scale * (b.height + 1) + 1;
            if (!frustum.intersectsSphere(sphere)) continue;
            anim.t = time + s.phase;
            anim.walk = anim.move = st === 'hooked' ? 0.5 : s.move;
            anim.attack = st === 'attack' ? attackPhase(m) : 0;
            anim.hit = s.flash;
            anim.dying = dying;
            anim.hooked = st === 'hooked' || st === 'chomped';
            anim.chomp = 0; anim.swing = 0; anim.hookOut = false;
            b.rig.pose(anim);
            writeTRS(M.elements, 0, x, 0, z, s.a, sc);
            b.add(M, s.flash, M2);
            if (dying < 0.8 && !s.swallowed) blobs.add(x, z, sc * (b.flyer ? 0.8 : 1.05));
        }
        for (let i = 0; i < rigList.length; i++) rigList[i].end();

        if (boss) {
            bossRing.visible = true;
            bossRing.position.set(bossX, 0.05, bossZ);
            bossRing.scale.setScalar(bossR * (1.4 + Math.sin(time * 4) * 0.05));
            bossRing.material.opacity = 0.45 + Math.sin(time * 4) * 0.15;
        } else bossRing.visible = false;

        drawHooks(run, alpha, hx, hz, ha, size);
        drawShots(run, alpha, size);
        blobs.end();
        out.hx = hx; out.hz = hz; out.size = size; out.boss = !!boss;
        return out;
    }

    function drawHooks(run, alpha, hx, hz, ha, size) {
        chainBatch.begin();
        hookBatch.begin();
        const hooks = run.hooks || [];
        const ls = Math.max(0.8, Math.min(1.6, size));
        for (let i = 0; i < hooks.length; i++) {
            const k = hooks[i];
            if (k.state === 'idle') continue;
            const ex = lerpX(k, alpha), ez = lerpZ(k, alpha);
            // From the shoulder: right side, a little behind.
            const c = Math.cos(ha), sn = Math.sin(ha);
            const ox = -0.8 * size, oz = -0.3 * size;
            const sx = hx + c * ox + sn * oz, sz = hz - sn * ox + c * oz, sy = 1.15 * size;
            const tgt = k.state === 'reel' && k.target ? slots.map.get(k.target) : null;
            const ey = tgt ? Math.max(0.5, midY(tgt)) : 0.8;
            const dx = ex - sx, dy = ey - sy, dz = ez - sz;
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len < 0.3) continue;
            V.set(dx / len, dy / len, dz / len);
            Q.setFromUnitVectors(Z_AXIS, V);
            const n = Math.min(90, Math.ceil(len / (linkLen * ls)));
            const reel = k.state === 'reel';
            const wave = k.state === 'out' ? 0.22 : k.state === 'back' ? 0.35 : 0.04;
            for (let j = 0; j < n; j++) {
                const u = (j + 0.5) / n;
                const sag = Math.sin(u * Math.PI) * (reel ? 0.06 : 0.4) * Math.min(1, len / 8);
                const w = Math.sin(u * 10 - time * 24) * wave * (1 - u) * u * 2.2;
                V2.set(sx + dx * u + V.z * w, sy + dy * u - sag, sz + dz * u - V.x * w);
                Q2.setFromAxisAngle(Z_AXIS, (j & 1) * Math.PI / 2);
                Q2.premultiply(Q);
                M.compose(V2, Q2, V3.set(ls, ls, ls));
                chainBatch.add(M, 0, 1);
            }
            // The head points away from Maw; it spins a little in flight.
            Q2.setFromAxisAngle(Y_AXIS, Math.atan2(dx, dz));
            if (k.state !== 'reel') { Q.setFromAxisAngle(Z_AXIS, time * 14); Q2.multiply(Q); }
            M.compose(V2.set(ex, ey, ez), Q2, V3.set(ls * 1.25, ls * 1.25, ls * 1.25));
            hookBatch.add(M, reel ? 0.35 : 0, 1);
        }
        chainBatch.end();
        hookBatch.end();
    }

    function drawShots(run, alpha, size) {
        for (let i = 0; i < shotList.length; i++) shotList[i].begin();
        const shots = run.shots || [];
        const dt0 = tick() * alpha;
        for (let i = 0; i < shots.length; i++) {
            const sh = shots[i];
            const b = shotBatches.get(sh.kind) ?? shotFor(sh.kind);
            const s = shotSlots.map.get(sh.id);
            if (s && s.kind !== sh.kind) {
                // A glob that landed turns into its splash.
                if (sh.kind === 'splash') {
                    debris.burst(sh.x, 0.4, sh.z, 10, COL.acid, 4, 3, 0.5, 0.1, 12, 0.4);
                    glows.burst(sh.x, 0.4, sh.z, 5, COL.acid, 3, 1, 0.3, 0.14, 0, 0.5);
                }
                s.kind = sh.kind;
            }
            if (!b) continue;
            const L = b.look;
            const x = lerpX(sh, alpha), z = lerpZ(sh, alpha);
            const t = (sh.t || 0) + dt0;
            const p = sh.life > 0 && sh.life < 1e6 ? clamp01(t / sh.life) : 0;
            let sc = Math.max(0.05, sh.r || 0.5) * L.size / b.radius;
            let y = L.y, a = sh.angle || 0, fade = 1;
            if (sh.kind === 'boomerang') a += 14 * dt0;
            if (L.arc) y += Math.sin(p * Math.PI) * 0.7;
            if (L.grow) sc *= 0.4 + 0.6 * Math.sqrt(p);
            if (L.breathe) { sc *= 1 + Math.sin(time * 3 + sh.id) * 0.05; a = time * 0.35 + sh.id; }
            if (L.fade) fade = (L.alpha || 1) * (L.breathe ? Math.min(1, t * 3, (1 - p) * 4) : 1 - p * p);
            if (sh.kind === 'shockwave' && !(sh.r > 0)) continue;
            writeTRS(M.elements, 0, x, y, z, a, sc);
            if (L.flatY) M.elements[5] *= L.flatY;
            b.add(M, 0, fade);
            if ((sh.kind === 'glob' || sh.kind === 'boomerang') && qLevel < 3 && Math.random() < 0.4) {
                glows.spawn(x, y, z, 0, 0.2, 0, 0.25, sh.kind === 'glob' ? 0.1 : 0.07, 0, 1, sh.kind === 'glob' ? COL.acid : COL.spark);
            }
        }
        for (let i = 0; i < shotList.length; i++) shotList[i].end();
    }

    function updateCamera(dt, tx, tz, size, boss) {
        const aspect = viewW / Math.max(1, viewH) || 1;
        const tv = Math.tan(FOV * Math.PI / 360);
        // Maw about an eighth of a phone's width at the start: ~15 m across, ~21 m up. The fit
        // follows the view at once; only the zoom (growth, boss, the end) eases, so a resize
        // never plays as a zoom.
        const fit = Math.max(HALF_W / (tv * aspect), HALF_H / tv);
        let zoom = size;
        const vx = curRun && curRun.hero.px !== undefined ? (curRun.hero.x - curRun.hero.px) / tick() : 0;
        const vz = curRun && curRun.hero.pz !== undefined ? (curRun.hero.z - curRun.hero.pz) / tick() : 0;
        cam.lx = damp(cam.lx, vx * 0.3, 3, dt);
        cam.lz = damp(cam.lz, vz * 0.3, 3, dt);
        let gx = tx + cam.lx, gz = tz + cam.lz;
        if (bossFocusT > 0) {
            bossFocusT -= dt;
            const s = bossFocusId !== null ? slots.map.get(bossFocusId) : null;
            if (s) {
                const w = Math.max(0, Math.min(1, bossFocusT / 0.6, (2.6 - bossFocusT) / 0.5));
                gx += (s.x - gx) * 0.5 * w; gz += (s.z - gz) * 0.5 * w;
                zoom *= 1 + 0.25 * w;
            }
        }
        if (boss) zoom *= 1.12;
        if (deadT >= 0) zoom *= 1 - 0.25 * deadT;
        if (clearT >= 0) zoom *= 1 - 0.12 * Math.min(1, clearT);
        if (!cam.zoom) cam.zoom = zoom;
        cam.x = damp(cam.x, gx, 6, dt);
        cam.z = damp(cam.z, gz, 6, dt);
        cam.zoom = damp(cam.zoom, zoom, 2.5, dt);
        cam.dist = fit * cam.zoom;
        trauma = Math.max(0, trauma - dt * 1.6);
        const sh = trauma * trauma * 0.55;
        const ox = sh ? (Math.sin(time * 47.3) + Math.sin(time * 23.1)) * 0.5 * sh : 0;
        const oy = sh ? (Math.sin(time * 41.7 + 1.3) + Math.sin(time * 19.3)) * 0.5 * sh : 0;
        const d = cam.dist;
        camera.position.set(cam.x + ox, Math.sin(TILT) * d + oy, cam.z + Math.cos(TILT) * d);
        camera.lookAt(cam.x + ox, 0.6 + oy, cam.z);
        fog.near = d * 1.05 + 8;
        fog.far = d * 2.4 + 40;
        camera.updateMatrixWorld();
    }

    // The island turning slowly, Maw idling in the middle (behind menus).
    function drawIdle(dt) {
        for (let i = 0; i < rigList.length; i++) { rigList[i].begin(); rigList[i].end(); }
        for (let i = 0; i < shotList.length; i++) { shotList[i].begin(); shotList[i].end(); }
        chainBatch.begin(); chainBatch.end(); hookBatch.begin(); hookBatch.end();
        bossRing.visible = false;
        heroWrap.position.set(0, 0, 0);
        heroWrap.rotation.y = Math.sin(time * 0.3) * 0.5 + cam.orbit;
        heroWrap.scale.setScalar(1.5);
        heroFx.value.w = 0;
        if (hero) {
            anim.t = time; anim.walk = 0; anim.move = 0; anim.attack = 0; anim.hit = 0; anim.dying = 0;
            anim.hooked = false; anim.chomp = 0; anim.swing = 0; anim.hookOut = false;
            hero.update(anim);
        }
        blobs.begin(); blobs.add(0, 0, 1.3); blobs.end();
        cam.orbit += dt * 0.05;
        const d = islandR() * 2.3, el = 0.68;
        camera.position.set(Math.sin(cam.orbit) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(cam.orbit) * Math.cos(el) * d);
        camera.lookAt(0, -3, 0);
        cam.x = 0; cam.z = 0;
        fog.near = d * 1.1; fog.far = d * 2.8;
    }

    // ------------------------------------------------------ quality

    function applyPixelRatio() {
        prCap = Math.min(window.devicePixelRatio || 1, PR_STEPS[qLevel]);
        gl.setPixelRatio(prCap);
        if (viewW && viewH) gl.setSize(viewW, viewH, false);
        debris.budget = glows.budget = qLevel >= 3 ? 0.5 : qLevel >= 2 ? 0.75 : 1;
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
        const s = new THREE.DirectionalLight(0xffe8cc, 2.6);
        s.position.set(-3, 6, 5);
        const rim = new THREE.DirectionalLight(0xa8d8ff, 1.4);
        rim.position.set(4, 3, -5);
        sc.add(h, s, rim);
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({map: blobTex, color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false}));
        sc.add(floor);
        const holder = new THREE.Group();
        sc.add(holder);
        return {scene: sc, camera: pc, floor, holder, kind: null, id: null, hero: null, rig: null, obj: null,
            fit: true, t: 0, chompT: 1, nextChomp: 2.5, aspect: 0,
            goal: new Float32Array(7), cur: new Float32Array(7), eased: false};
    })();

    function preview(kind, id) {
        pv.holder.clear();
        pv.kind = pvKind = kind || null;
        pv.id = id ?? null;
        pv.rig = null; pv.obj = null; pv.fit = true; pv.eased = false;
        if (!kind) return;
        if (kind === 'monster') {
            try { pv.rig = createRig(id); pv.holder.add(pv.rig.root); } catch (e) { console.warn('hooks-render: preview', e); }
            return;
        }
        if (!pv.hero) { try { pv.hero = createHero(); } catch (e) { console.warn('hooks-render: preview hero', e); } }
        if (pv.hero) {
            applyMuts(pv.hero, heroMuts);
            try { pv.hero.setWeapons(kind === 'gear' ? (id && id !== 'hook' ? [id] : []) : heroWeapons); } catch (_) { /* optional */ }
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
        const d = r / Math.min(vf, vf * aspect) * 1.08;
        p.camera.aspect = aspect;
        p.camera.updateProjectionMatrix();
        const g = p.goal;
        g[0] = c.x; g[1] = c.y + d * 0.35; g[2] = c.z + d * 0.94; g[3] = c.y - sz.y * 0.05; g[4] = Math.max(sz.x, sz.z) * 1.6; g[5] = box.min.y + 0.01; g[6] = c.z;
        // A new subject or a new view is framed at once; new gear on Maw eases into frame.
        if (!p.eased || p.aspect !== aspect) p.cur.set(g);
        p.eased = true;
        p.fit = false;
        p.aspect = aspect;
    }

    function framePreview(dt) {
        const p = pv, g = p.goal, c = p.cur;
        for (let i = 0; i < 7; i++) c[i] = damp(c[i], g[i], 7, dt);
        p.camera.position.set(c[0], c[1], c[2]);
        p.camera.lookAt(c[0], c[3], c[6]);
        p.floor.scale.setScalar(c[4]);
        p.floor.position.set(c[0], c[5], c[6]);
    }

    function drawPreview(dt) {
        const p = pv;
        p.t += dt;
        if (p.hero) {
            p.chompT = Math.min(1, p.chompT + dt / 0.4);
            p.nextChomp -= dt;
            if (p.nextChomp <= 0) { p.chompT = 0; p.nextChomp = 3 + Math.random() * 2.5; }
        }
        if (p.fit || p.aspect !== viewW / Math.max(1, viewH)) fitPreview();
        framePreview(dt);
        p.holder.rotation.y = Math.sin(p.t * 0.45) * 0.75 + 0.25;
        anim.t = p.t; anim.walk = 0; anim.attack = 0; anim.hit = 0; anim.dying = 0;
        anim.hooked = false; anim.swing = 0; anim.hookOut = false;
        if (p.hero) { anim.move = 0; anim.chomp = p.chompT < 1 ? p.chompT : 0; p.hero.update(anim); }
        if (p.rig) { anim.walk = anim.move = 1; anim.chomp = 0; p.rig.pose(anim); }
        gl.setClearColor(0x000000, 0);
        gl.render(p.scene, p.camera);
    }

    // ------------------------------------------------------ public

    let viewDpr = 0;
    function resize() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        // Setting the size clears the drawing buffer: only when it really changed.
        if (w === viewW && h === viewH && viewDpr === window.devicePixelRatio) { placeOverlay(); return; }
        viewW = w; viewH = h; viewDpr = window.devicePixelRatio;
        applyPixelRatio();
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        placeOverlay();
    }

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(canvas);

    function frame(run, alpha, dt) {
        if (disposed) return;
        dt = dt > 0 ? Math.min(dt, 0.1) : 0;
        alpha = alpha > 0 ? (alpha < 1 ? alpha : 1) : 0;
        time += dt;
        trackPerf(dt);
        if (!viewW || !viewH) return;
        if (!run && pvKind) {
            // A finished run is not kept alive by the gear screen.
            if (curRun) startRun(null);
            drawPreview(dt);
            return;
        }
        if (run !== curRun) startRun(run || null);
        if (run) snapshot(run);
        if (!island) { const isl = engine()?.ISLANDS?.[0]; if (isl) setIsland(isl); }

        if (water) water.material.uniforms.uTime.value = time;
        if (shore) shore.material.uniforms.uTime.value = time;
        if (run) {
            // The camera first, so culling, pops and the coin target use this frame's view.
            const h = run.hero;
            updateCamera(dt, lerpX(h, alpha), lerpZ(h, alpha), h.size || 1, out.boss);
            drawRun(run, alpha, dt);
        } else drawIdle(dt);
        debris.update(dt);
        glows.update(dt);
        rings.update(dt);
        arcs.update(dt);
        discs.update(dt);
        updateCoins(dt);
        updateMotes(dt);
        if (water) { const u = water.material.uniforms; u.uFogNear.value = fog.near; u.uFogFar.value = fog.far; }
        gl.setClearColor(fog.color, 1);
        gl.render(scene, camera);
    }

    function dispose() {
        disposed = true;
        if (ro) ro.disconnect();
        clearIsland();
        for (const b of rigList) b.dispose();
        for (const b of shotList) b.dispose();
        rigs.clear(); shotBatches.clear(); rigList.length = 0; shotList.length = 0;
        chainBatch.dispose(); hookBatch.dispose(); coinBatch.dispose();
        blobs.dispose(); debris.dispose(); glows.dispose(); rings.dispose(); arcs.dispose(); discs.dispose();
        moteMat.dispose(); blobTex.dispose(); octa.dispose(); bossRing.material.dispose();
        for (const m of heroMats.values()) m.dispose();
        for (const slot of FX_CACHE.values()) for (const m of slot) if (m) m.dispose();
        FX_CACHE.clear();
        pv.holder.clear(); pv.floor.geometry.dispose(); pv.floor.material.dispose();
        overlay.remove();
        gl.dispose();
    }

    resize();
    return {
        setIsland, setHero, consume, frame, resize, setQuality, dispose, preview,
        // Where coins fly (0..1 from the top left of the canvas) and a callback per coin landed.
        setCoinTarget(x, y) { coinTarget.x = x; coinTarget.y = y; },
        set onCoin(fn) { onCoin = fn; },
        get onCoin() { return onCoin; },
        get quality() { return {mode: qMode, level: qLevel, pixelRatio: prCap}; },
        // Test hooks: the camera and Maw's node.
        debug() { return {camera, hero: heroWrap, scene}; },
        stats() { return {calls: gl.info.render.calls, triangles: gl.info.render.triangles, particles: debris.n + glows.n, monsters: slots.list.length, coins: coinN, dist: +cam.dist.toFixed(1)}; },
    };
}
