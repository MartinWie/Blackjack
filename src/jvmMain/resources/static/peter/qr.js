// A small QR encoder: byte mode, ECC L or M, versions 1 to 6 (enough for a room link).
// QR.matrix(text, 'M') -> {size, dark(x, y)}; QR.svg(text) -> an <svg> string with a quiet zone.
(() => {
    'use strict';
    const ECC = {L: [-1, 7, 10, 15, 20, 26, 18], M: [-1, 10, 16, 26, 18, 24, 16]};
    const BLOCKS = {L: [-1, 1, 1, 1, 1, 1, 2], M: [-1, 1, 1, 1, 2, 2, 4]};
    const FORMAT = {L: 1, M: 0};

    const rawModules = (v) => {
        let r = (16 * v + 128) * v + 64;
        if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; }
        return r;
    };
    const dataCodewords = (v, e) => Math.floor(rawModules(v) / 8) - ECC[e][v] * BLOCKS[e][v];

    function gfMul(x, y) {
        let z = 0;
        for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
        return z & 0xFF;
    }
    function rsDivisor(degree) {
        const r = new Array(degree).fill(0);
        r[degree - 1] = 1;
        let root = 1;
        for (let i = 0; i < degree; i++) {
            for (let j = 0; j < degree; j++) { r[j] = gfMul(r[j], root); if (j + 1 < degree) r[j] ^= r[j + 1]; }
            root = gfMul(root, 2);
        }
        return r;
    }
    function rsRemainder(data, div) {
        const r = new Array(div.length).fill(0);
        for (const b of data) {
            const f = b ^ r.shift();
            r.push(0);
            for (let i = 0; i < div.length; i++) r[i] ^= gfMul(div[i], f);
        }
        return r;
    }

    function encode(text, ecl) {
        const e = ecl === 'L' ? 'L' : 'M';
        const bytes = Array.from(new TextEncoder().encode(text));
        let v = 1;
        while (v <= 6 && 4 + 8 + bytes.length * 8 > dataCodewords(v, e) * 8) v++;
        if (v > 6) throw new Error('QR: text too long');
        const cap = dataCodewords(v, e) * 8;
        const bits = [];
        const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
        put(4, 4); put(bytes.length, 8);
        for (const b of bytes) put(b, 8);
        put(0, Math.min(4, cap - bits.length));
        put(0, (8 - bits.length % 8) % 8);
        for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
        const data = [];
        for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; data.push(b); }

        // split into blocks, add error correction, interleave
        const nb = BLOCKS[e][v], el = ECC[e][v], raw = Math.floor(rawModules(v) / 8);
        const short = nb - raw % nb, shortLen = Math.floor(raw / nb);
        const div = rsDivisor(el), blocks = [];
        for (let i = 0, k = 0; i < nb; i++) {
            const d = data.slice(k, k + shortLen - el + (i < short ? 0 : 1));
            k += d.length;
            const ec = rsRemainder(d, div);
            if (i < short) d.push(0);
            blocks.push(d.concat(ec));
        }
        const out = [];
        for (let i = 0; i < blocks[0].length; i++) {
            for (let j = 0; j < nb; j++) if (i !== shortLen - el || j >= short) out.push(blocks[j][i]);
        }
        return {v, e, codewords: out};
    }

    function matrix(text, ecl) {
        const {v, e, codewords} = encode(text, ecl);
        const size = v * 4 + 17;
        const mod = [], fn = [];
        for (let y = 0; y < size; y++) { mod.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
        const set = (x, y, d) => { mod[y][x] = d; fn[y][x] = true; };

        for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
        const finder = (cx, cy) => {
            for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
                const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
                if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
            }
        };
        finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
        if (v >= 2) {
            const p = size - 7;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(p + dx, p + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
        const format = (mask) => {
            const data = (FORMAT[e] << 3) | mask;
            let r = data;
            for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
            const b = ((data << 10) | r) ^ 0x5412, bit = (i) => ((b >>> i) & 1) === 1;
            for (let i = 0; i <= 5; i++) set(8, i, bit(i));
            set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
            for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
            for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
            for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
            set(8, size - 8, true);
        };
        format(0);

        let i = 0;
        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
                    if (!fn[y][x] && i < codewords.length * 8) { mod[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
                }
            }
        }

        const MASKS = [
            (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
            (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
            (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
        ];
        const flip = (m) => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[m](x, y)) mod[y][x] = !mod[y][x]; };
        let best = 0, low = Infinity;
        for (let m = 0; m < 8; m++) {
            flip(m); format(m);
            const p = penalty(mod, size);
            if (p < low) { low = p; best = m; }
            flip(m);
        }
        flip(best); format(best);
        return {size, version: v, mask: best, ecl: e, dark: (x, y) => mod[y][x], rows: mod};
    }

    function penalty(m, n) {
        let p = 0, dark = 0;
        const line = (get) => {
            for (let a = 0; a < n; a++) {
                let run = 1, s = '';
                for (let b = 0; b < n; b++) {
                    const c = get(a, b);
                    s += c ? '1' : '0';
                    if (b > 0 && c === get(a, b - 1)) { run++; if (run === 5) p += 3; else if (run > 5) p++; } else run = 1;
                }
                let k = -1;
                while ((k = s.indexOf('1011101', k + 1)) >= 0) {
                    if (s.slice(k - 4, k) === '0000' || s.slice(k + 7, k + 11) === '0000' || k < 4 || k + 7 > n - 4) p += 40;
                }
            }
        };
        line((a, b) => m[a][b]);
        line((a, b) => m[b][a]);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            if (m[y][x]) dark++;
            if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
        }
        p += 10 * Math.max(0, Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1);
        return p;
    }

    function svg(text, ecl) {
        const q = matrix(text, ecl), z = 4, s = q.size + z * 2;
        let d = '';
        for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.rows[y][x]) d += `M${x + z} ${y + z}h1v1h-1z`;
        return `<svg class="qr" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#1D1A1F"/></svg>`;
    }

    window.QR = {matrix, svg};
})();
