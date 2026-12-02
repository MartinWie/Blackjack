// Builds Heist Hop's sprites from the generated source sheets in /tmp/heist-art (not in the repo):
// slices, trims, anchors (feet on a baseline 12 px above the frame bottom), recolours the thief's
// blue bandana per team and writes WebP. Rerun: node tools/heist-art.cjs [/tmp/heist-art]
const {chromium} = require('/Users/martinwiechmann/Documents/Dev/Git/MarbleGame/node_modules/playwright');
const fs = require('fs');
const SRC = process.argv[2] || '/tmp/heist-art';
const ROOT = '/Users/martinwiechmann/Documents/Dev/Git/blackjack/src/jvmMain/resources/static';
const OUT = `${ROOT}/heist/img`, ICONS = `${ROOT}/img/games`;
const FILES = ['mouse-h1.png', 'wall-h1.png', 'guard1.png', 'props1.png', 'props2.png', 'props3.png', 'props4.png', 'tile1.png', 'bg1.jpg', 'icon1.jpg'];

async function build({srcs}) {
  const load = async (name) => {
    const img = new Image(); img.src = srcs[name]; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d', {willReadFrequently: true}); g.drawImage(img, 0, 0);
    return {c, W: c.width, H: c.height, px: g.getImageData(0, 0, c.width, c.height).data};
  };
  const A = 40;
  const alpha = (s, x, y) => s.px[(y * s.W + x) * 4 + 3];
  // Opaque bbox of a region, ignoring single stray pixels in a row/column.
  const trim = (s, r) => {
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (alpha(s, x, y) > A) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return {x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1};
  };
  // Pieces of a row sheet, split on empty columns.
  const pieces = (s, r = {x: 0, y: 0, w: s.W, h: s.H}, gap = 8) => {
    const out = []; let start = -1, empty = 0;
    for (let x = r.x; x <= r.x + r.w; x++) {
      let n = 0;
      if (x < r.x + r.w) for (let y = r.y; y < r.y + r.h; y++) if (alpha(s, x, y) > A) n++;
      if (n > 1) { if (start < 0) start = x; empty = 0; } else if (start >= 0 && ++empty >= gap) {
        const w = x - empty + 1 - start;
        if (w > 20) out.push(trim(s, {x: start, y: r.y, w, h: r.h}));
        start = -1; empty = 0;
      }
    }
    return out;
  };
  // Alpha-weighted centroid x of a box, optionally only its lowest fraction.
  const cx = (s, b, low = 1) => {
    let sx = 0, n = 0;
    for (let y = Math.floor(b.y + b.h * (1 - low)); y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { const a = alpha(s, x, y); if (a > A) { sx += x * a; n += a; } }
    return sx / n;
  };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const draw = (dst, s, b, dx, dy, k) => {
    const g = dst.getContext('2d'); g.imageSmoothingQuality = 'high';
    g.drawImage(s.c, b.x, b.y, b.w, b.h, dx, dy, b.w * k, b.h * k);
  };
  // Team recolour: clearly blue pixels take the team hue, shade for shade.
  const recolour = (src, hue, lift = 0) => {
    const g0 = src.getContext('2d'), d = g0.getImageData(0, 0, src.width, src.height), q = d.data;
    for (let k = 0; k < q.length; k += 4) {
      if (q[k + 3] < 8) continue;
      const r = q[k] / 255, gg = q[k + 1] / 255, bb = q[k + 2] / 255, mx = Math.max(r, gg, bb), mn = Math.min(r, gg, bb), dl = mx - mn;
      if (dl < 0.12 || mx !== bb) continue;
      let l = (mx + mn) / 2; const s = dl / (1 - Math.abs(2 * l - 1)), h = 60 * ((r - gg) / dl + 4);
      if (s < 0.32 || h < 195 || h > 262) continue;
      l = Math.min(0.92, l + lift * (1 - l));
      const nh = (hue + (h - 220) * 0.3 + 360) % 360, c = (1 - Math.abs(2 * l - 1)) * Math.min(1, s), x = c * (1 - Math.abs((nh / 60) % 2 - 1)), m = l - c / 2;
      const [R, G, B] = nh < 60 ? [c, x, 0] : nh < 120 ? [x, c, 0] : nh < 180 ? [0, c, x] : nh < 240 ? [0, x, c] : nh < 300 ? [x, 0, c] : [c, 0, x];
      q[k] = (R + m) * 255; q[k + 1] = (G + m) * 255; q[k + 2] = (B + m) * 255;
    }
    const out = canvas(src.width, src.height); out.getContext('2d').putImageData(d, 0, 0); return out;
  };
  const res = {};
  const webp = (name, c, q = 0.85) => { res[name] = c.toDataURL('image/webp', q); };
  const png = (name, c) => { res[name] = c.toDataURL('image/png'); };

  // Character strips: FRAME px frames, bbox bottom on BASE, x centred on the feet (ground poses) or the body.
  const F = 192, BASE = F - 12;
  const fitK = (s, b, ax, room = 1) => Math.min((BASE - 4) / b.h, (F / 2 - 3) / (ax - b.x), (F / 2 - 3) / (b.x + b.w - ax)) * room;

  const mouse = await load('mouse-h1.png'), wall = await load('wall-h1.png');
  const mp = pieces(mouse, undefined, 2);
  if (mp.length !== 7) throw new Error('mouse sheet: ' + JSON.stringify(mp));
  const ground = [true, true, true, false, false, null, false];
  const anchors = mp.map((b, i) => cx(mouse, b, ground[i] ? 0.2 : 1));
  let k = Math.min(...mp.map((b, i) => i === 5 ? 1e9 : fitK(mouse, b, anchors[i])));
  const strip = canvas(F * 7, F);
  mp.forEach((b, i) => {
    if (i === 5) {   // wall slide: separate render, scaled to the stand pose's height, palms on the right edge
      const wb = trim(wall, {x: 0, y: 0, w: wall.W, h: wall.H}), wk = (mp[0].h * k) / wb.h;
      draw(strip, wall, wb, i * F + F - 1 - wb.w * wk, BASE - wb.h * wk, wk);
      return;
    }
    const g = strip.getContext('2d'); g.save(); g.beginPath(); g.rect(i * F, 0, F, F); g.clip();
    draw(strip, mouse, b, i * F + F / 2 - (anchors[i] - b.x) * k, BASE - b.h * k, k);
    g.restore();
  });
  webp('thief-blue.webp', strip);
  webp('thief-red.webp', recolour(strip, 358));
  webp('thief-green.webp', recolour(strip, 128));
  webp('thief-gold.webp', recolour(strip, 44, 0.12));

  const guard = await load('guard1.png');
  const gp = pieces(guard);
  const ga = gp.map((b) => cx(guard, b, 0.2));
  const gk = Math.min(...gp.map((b, i) => fitK(guard, b, ga[i])));
  const gs = canvas(F * 2, F);
  gp.forEach((b, i) => draw(gs, guard, b, i * F + F / 2 - (ga[i] - b.x) * gk, BASE - b.h * gk, gk));
  webp('guard.webp', gs);

  // Props: fit into W x H with a margin; 'bottom' sits the bbox on the bottom edge.
  const place = (c, s, b, k, ox, align) => {
    const w = b.w * k, h = b.h * k, H = c.height, Wd = c.width / (c.__frames || 1);
    draw(c, s, b, ox + (Wd - w) / 2, align === 'bottom' ? H - 2 - h : (H - h) / 2, k);
  };
  const prop = (name, s, b, W, H, align = 'center', m = 4) => {
    const c = canvas(W, H); place(c, s, b, Math.min((W - 2 * m) / b.w, (H - 2 * m) / b.h), 0, align); webp(name, c);
  };
  const p1 = await load('props1.png'), p2 = await load('props2.png'), p3 = await load('props3.png'), p4 = await load('props4.png');
  prop('saw.webp', p1, trim(p1, {x: 0, y: 0, w: 384, h: 512}), 256, 256);
  prop('coin.webp', p1, trim(p1, {x: 384, y: 512, w: 384, h: 512}), 96, 96, 'center', 3);
  const [spikes, turret, bolt, bomb] = pieces(p2);
  { const c = canvas(256, 128), sk = 256 / spikes.w; draw(c, p2, spikes, 0, 128 - spikes.h * sk, sk); webp('spikes.webp', c); }
  prop('turret.webp', p2, turret, 256, 256, 'bottom');
  prop('bolt.webp', p2, bolt, 96, 96, 'center', 3);
  prop('bomb.webp', p2, bomb, 256, 256, 'bottom');
  const [chest, chestOpen, springLo, springHi] = pieces(p3);
  const ck = Math.min(...[chest, chestOpen].map((b) => Math.min(248 / b.w, 248 / b.h)));
  for (const [n, b] of [['chest.webp', chest], ['chest-open.webp', chestOpen]]) { const c = canvas(256, 256); place(c, p3, b, ck, 0, 'bottom'); webp(n, c); }
  { const sk = Math.min(...[springLo, springHi].map((b) => Math.min(248 / b.w, 250 / b.h))), c = canvas(512, 256); c.__frames = 2;
    place(c, p3, springLo, sk, 0, 'bottom'); place(c, p3, springHi, sk, 256, 'bottom'); webp('spring.webp', c); }
  const [plank, crumble, box] = pieces(p4);
  { const c = canvas(512, 256), pk = 512 / plank.w; draw(c, p4, plank, 0, (256 - plank.h * pk) / 2, pk); webp('plank.webp', c); }
  { const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#2A1E1A'; g.fillRect(0, 0, 256, 256);   // chips read as holes
    g.imageSmoothingQuality = 'high'; g.drawImage(p4.c, crumble.x, crumble.y, crumble.w, crumble.h, 0, 0, 256, 256); webp('crumble.webp', c); }
  prop('box.webp', p4, box, 384, 384, 'bottom', 6);

  // Opaque art: the tile's soft-alpha centre over its own plate colour; bg cropped to 9:16.
  const tile = await load('tile1.png');
  { const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#323D55'; g.fillRect(0, 0, 256, 256);
    g.imageSmoothingQuality = 'high'; g.drawImage(tile.c, 0, 0, 256, 256); webp('tile.webp', c); }
  const bg = await load('bg1.jpg');
  { const c = canvas(864, 1536); c.getContext('2d').drawImage(bg.c, (bg.W * 1536 / bg.H - 864) / -2, 0, bg.W * 1536 / bg.H, 1536); webp('bg.webp', c, 0.8); }
  const icon = await load('icon1.jpg');
  for (const n of [180, 192, 512]) { const c = canvas(n, n), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(icon.c, 0, 0, n, n); png(`heist-${n}.png`, c); }
  return res;
}

(async () => {
  const srcs = {};
  for (const f of FILES) srcs[f] = `data:image/${f.endsWith('.jpg') ? 'jpeg' : 'png'};base64,` + fs.readFileSync(`${SRC}/${f}`).toString('base64');
  const b = await chromium.launch();
  const p = await b.newPage();
  const res = await p.evaluate(build, {srcs});
  await b.close();
  fs.mkdirSync(OUT, {recursive: true});
  for (const [name, url] of Object.entries(res)) {
    if (typeof url !== 'string') { console.log(name, url); continue; }
    const file = name.endsWith('.png') ? `${ICONS}/${name}` : `${OUT}/${name}`;
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(file.replace(ROOT + '/', ''), fs.statSync(file).size);
  }
})().catch((e) => { console.error(e); process.exit(1); });
