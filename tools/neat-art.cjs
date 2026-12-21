// Builds Neatly's art from the generated sources in ~/Documents/Dev/Git/neat-art-src (not in the repo):
// the item sheets become one atlas (a row per category in NeatEngine.CATS order, eight sprites each,
// every item trimmed and centred in its cell, a soft shadow baked under it), the wide room floors (2.64 : 1, as the engine's W x H) become WebP, the icon becomes PNGs.
// Rerun: node tools/neat-art.cjs [source dir]
const {chromium} = require('/Users/martinwiechmann/Documents/Dev/Git/MarbleGame/node_modules/playwright');
const fs = require('fs');
const os = require('os');
const SRC = process.argv[2] || `${os.homedir()}/Documents/Dev/Git/neat-art-src`;
const ROOT = `${__dirname}/../src/jvmMain/resources/static`;
const OUT = `${ROOT}/neat/img`, ICONS = `${ROOT}/img/games`;
// Each sheet is a grid of `cols` x `rows` cells, one category per row, placed at atlas row `row`, column `col`.
const SHEETS = [
    {file: 'sheet1.png', cols: 4, rows: 4, row: 0, col: 0}, {file: 'sheet2.png', cols: 4, rows: 4, row: 4, col: 0}, {file: 'sheet3.png', cols: 4, rows: 2, row: 8, col: 0},
    {file: 'sheet4.png', cols: 4, rows: 4, row: 0, col: 4}, {file: 'sheet5.png', cols: 4, rows: 4, row: 4, col: 4}, {file: 'sheet6.png', cols: 4, rows: 2, row: 8, col: 4},
];
const COLS = 8, ROWS = 10;
const ROOMS = ['bedroom', 'kitchen', 'study', 'bathroom', 'kids', 'garage', 'shed', 'attic'];
const CELL = 208;

async function build({srcs, sheets, rooms, CELL, COLS, ROWS}) {
    const load = async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(img, 0, 0);
        return {c, W: c.width, H: c.height, px: g.getImageData(0, 0, c.width, c.height).data};
    };
    const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const res = {};
    const atlas = canvas(CELL * COLS, CELL * ROWS), ag = atlas.getContext('2d');
    ag.imageSmoothingQuality = 'high';
    for (const sheet of sheets) {
        let row = sheet.row;
        const s = await load(srcs[sheet.file]);
        const cw = s.W / sheet.cols, ch = s.H / sheet.rows;
        // Label opaque blobs; each belongs to the cell its centre of mass lies in, so a part
        // that pokes over a cell border stays with its item and loose bubbles come along.
        const lab = new Int32Array(s.W * s.H).fill(-1), blobs = [];
        const stack = new Int32Array(s.W * s.H);
        for (let i = 0; i < s.W * s.H; i++) {
            if (lab[i] >= 0 || s.px[i * 4 + 3] <= 40) continue;
            const b = {id: blobs.length, n: 0, sx: 0, sy: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1};
            let top = 0; stack[top++] = i; lab[i] = b.id;
            while (top) {
                const j = stack[--top], x = j % s.W, y = (j - x) / s.W;
                b.n++; b.sx += x; b.sy += y;
                if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
                for (const k of [j - 1, j + 1, j - s.W, j + s.W]) {
                    if (k < 0 || k >= s.W * s.H || lab[k] >= 0 || s.px[k * 4 + 3] <= 40) continue;
                    if ((k === j - 1 && x === 0) || (k === j + 1 && x === s.W - 1)) continue;
                    lab[k] = b.id; stack[top++] = k;
                }
            }
            blobs.push(b);
        }
        for (let r = 0; r < sheet.rows; r++, row++) {
            for (let k = 0; k < sheet.cols; k++) {
                const mine = blobs.filter((b) => b.n > 30 && Math.floor(b.sx / b.n / cw) === k && Math.floor(b.sy / b.n / ch) === r);
                const x0 = Math.min(...mine.map((b) => b.x0)), y0 = Math.min(...mine.map((b) => b.y0));
                const w = Math.max(...mine.map((b) => b.x1)) - x0 + 1, h = Math.max(...mine.map((b) => b.y1)) - y0 + 1;
                // Only this item's pixels: soft edges come along, neighbours' slivers stay out.
                const cut = canvas(w, h), cg = cut.getContext('2d');
                const d = cg.createImageData(w, h), ids = new Set(mine.map((b) => b.id));
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                    const sx = x0 + x, sy = y0 + y, si = sy * s.W + sx;
                    let keep = ids.has(lab[si]);
                    if (!keep && lab[si] < 0) for (const q of [si - 1, si + 1, si - s.W, si + s.W]) if (q >= 0 && q < lab.length && ids.has(lab[q])) { keep = true; break; }
                    if (!keep) continue;
                    for (let c = 0; c < 4; c++) d.data[(y * w + x) * 4 + c] = s.px[si * 4 + c];
                }
                cg.putImageData(d, 0, 0);
                // A soft shadow baked under each item, so the page never runs a filter for it.
                const m = 14, f = Math.min((CELL - 2 * m) / w, (CELL - 2 * m - 6) / h);
                const dx = (sheet.col + k) * CELL + (CELL - w * f) / 2, dy = row * CELL + (CELL - h * f) / 2 - 3;
                const sh = canvas(w, h), sg = sh.getContext('2d');
                sg.drawImage(cut, 0, 0);
                sg.globalCompositeOperation = 'source-in';
                sg.fillStyle = 'rgba(60, 38, 22, 0.34)';
                sg.fillRect(0, 0, w, h);
                ag.save();
                ag.filter = 'blur(5px)';
                ag.drawImage(sh, 0, 0, w, h, dx + 2, dy + 7, w * f, h * f);
                ag.restore();
                ag.drawImage(cut, 0, 0, w, h, dx, dy, w * f, h * f);
            }
        }
    }
    res['items.webp'] = atlas.toDataURL('image/webp', 0.86);
    for (const r of rooms) {
        const s = await load(srcs[`wide-${r}.png`]);
        const c = canvas(2376, 900), g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(s.c, 0, 0, 2376, 900);
        res[`room-${r}.webp`] = c.toDataURL('image/webp', 0.74);
    }
    const icon = await load(srcs['icon.png']);
    for (const n of [180, 192, 512]) {
        const c = canvas(n, n), g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(icon.c, 0, 0, n, n);
        res[`neat-${n}.png`] = c.toDataURL('image/png');
    }
    return res;
}

(async () => {
    const files = [...SHEETS.map((s) => s.file), ...ROOMS.map((r) => `wide-${r}.png`), 'icon.png'];
    const srcs = {};
    for (const f of files) srcs[f] = `data:image/png;base64,${fs.readFileSync(`${SRC}/${f}`).toString('base64')}`;
    const b = await chromium.launch();
    const p = await b.newPage();
    const res = await p.evaluate(build, {srcs, sheets: SHEETS, rooms: ROOMS, CELL, COLS, ROWS});
    await b.close();
    fs.mkdirSync(OUT, {recursive: true});
    let total = 0;
    for (const [name, url] of Object.entries(res)) {
        const file = name.endsWith('.png') ? `${ICONS}/${name}` : `${OUT}/${name}`;
        fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
        const size = fs.statSync(file).size;
        if (!name.endsWith('.png')) total += size;
        console.log(name, size);
    }
    console.log(`game art: ${(total / 1024).toFixed(0)} KB`);
})().catch((e) => { console.error(e); process.exit(1); });
