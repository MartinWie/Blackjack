// Hookmaw while it is built: serves static/ from the source tree (no jar rebuild) and the
// page from tools/hooks-dev.html, the same head as the real page. No dependencies.
//
//   PORT=8101 node tools/hooks-dev-server.mjs     → http://localhost:8101/hooks
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';

const ROOT = new URL('../src/jvmMain/resources/static/', import.meta.url).pathname;
const PAGE = new URL('./hooks-dev.html', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 8101);
const TYPES = {'.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.json': 'application/json', '.html': 'text/html', '.jpg': 'image/jpeg'};

createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let file;
    if (url.pathname === '/' || url.pathname === '/hooks') file = PAGE;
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
}).listen(PORT, () => console.log(`Hookmaw dev at http://localhost:${PORT}/hooks`));
