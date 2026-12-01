// A 3D game while it is built: serves static/ from the source tree (no jar rebuild) and the
// page from tools/<game>-dev.html, the same head as the real page. No dependencies.
//
//   GAME=quill PORT=8111 node tools/game-dev-server.mjs     → http://localhost:8111/quill
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';

const GAME = process.env.GAME || 'quill';
const ROOT = new URL('../src/jvmMain/resources/static/', import.meta.url).pathname;
const PAGE = new URL(`./${GAME}-dev.html`, import.meta.url).pathname;
const PORT = Number(process.env.PORT || 8111);
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.json': 'application/json', '.html': 'text/html', '.jpg': 'image/jpeg'};

createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let file;
    if (url.pathname === '/' || url.pathname === `/${GAME}`) file = PAGE;
    else if (url.pathname.startsWith('/static/')) {
        const rel = normalize(url.pathname.slice('/static/'.length));
        if (rel.startsWith('..')) { res.writeHead(403).end(); return; }
        file = join(ROOT, rel);
    } else { res.writeHead(404).end(); return; }
    try {
        const body = await readFile(file);
        res.writeHead(200, {'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
        res.end(body);
    } catch (_) { res.writeHead(404).end(); }
}).listen(PORT, () => console.log(`${GAME} dev at http://localhost:${PORT}/${GAME}`));
