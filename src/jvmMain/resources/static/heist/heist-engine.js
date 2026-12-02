/**
 * Heist Hop rules: the thief's physics, vaults and their pieces, a solver, the solo match
 * (party box, placing, the heist, scoring) and the vault links.
 *
 * Integers only, at a fixed 60 Hz tick, seeded: a run is a list of tap ticks and replays the
 * same on every phone and in tools/heist-check.mjs. Hazards are pure functions of the tick,
 * so the only state of a run is the thief and the crumble blocks (one Int32Array). No DOM.
 */
(function (root) {
    'use strict';

    // --- numbers ------------------------------------------------------------------------
    const TPS = 60, U = 256, COLS = 11, ROWS = 17, LIMIT = 30 * TPS;
    // units per tick (a tile is U units)
    const RUN = 19, GRAV = 4, JUMP = 88, WJUMP = 78, MAXFALL = 80, SLIDE = 12, SPRING = 108;
    const COYOTE = 6, WCOYOTE = 6, BUFFER = 9;
    const HW = 72, BH = 176;                       // thief half width, height
    const GUARD_HW = 84, GUARD_H = 200, GUARD_V = 7;
    const BOLT_R = 40, BOLT_V = 12, BOLT_EVERY = 100;
    const SAW_R = 100;
    // Room for error: a placement must leave a path this far from every trap; bots aim for more.
    const FAIR = 48, BOT_MARGIN = 96;
    const CR_FALL = 26, CR_BACK = 170;             // crumble: shakes, then gone for a while
    const GOAL = 40, MAX_ROUNDS = 12, GOLD_CHEST = 10, GOLD_FIRST = 5, GOLD_TRAP = 3;

    const EMPTY = 0, WALL = 1, PLANK = 2, CRUMBLE = 3, TURRET = 4;
    const SAW = 0, SPIKES = 1, GUARD = 2, CANNON = 3, CRUMB = 4, SPRINGK = 5, PLANKK = 6, BOMB = 7;
    const PIECES = [
        {id: 'saw', name: 'Saw', desc: 'Spins on its spot. One touch and you are caught.'},
        {id: 'spikes', name: 'Spikes', desc: 'A row of spikes. Sits on a floor.', floor: true},
        {id: 'guard', name: 'Guard cat', desc: 'Walks its floor end to end.', floor: true},
        {id: 'turret', name: 'Cannon', desc: 'Fires along its row. Tap again to turn it.', turn: true},
        {id: 'crumble', name: 'Crumble block', desc: 'Holds you a moment, then falls.'},
        {id: 'spring', name: 'Spring', desc: 'Bounces you up high. Sits on a floor.', floor: true},
        {id: 'plank', name: 'Plank', desc: 'Two tiles of floor.', w: 2},
        {id: 'bomb', name: 'Dynamite', desc: 'Clears every piece around it.'},
    ];

    // Thieves of a match, by seat: the player is blue.
    const COLORS = ['blue', 'red', 'green', 'gold'];
    const BOT_NAMES = ['Rook', 'Nib', 'Moss'];

    // --- base vaults ----------------------------------------------------------------------
    // '#' wall, 'S' start (runs right), 's' start (runs left), 'C' chest. 11 x 17 with the border.
    const LAYOUTS = [
        {name: 'The Stairs', rows: [
            '###########',
            '#.........#',
            '#.........#',
            '#.......C.#',
            '#..########',
            '#.........#',
            '#.........#',
            '#######...#',
            '#.........#',
            '#.........#',
            '#..########',
            '#.........#',
            '#.........#',
            '#######...#',
            '#.........#',
            '#S........#',
            '###########']},
        {name: 'Twin Shafts', rows: [
            '###########',
            '#.........#',
            '#.C.......#',
            '####.....##',
            '#.........#',
            '#.........#',
            '#..#####..#',
            '#.........#',
            '#.........#',
            '#.........#',
            '##.....####',
            '#.........#',
            '#.........#',
            '#....#....#',
            '#....#....#',
            '#S...#....#',
            '###########']},
        {name: 'The Well', rows: [
            '###########',
            '#.........#',
            '#....C....#',
            '#...###...#',
            '#.........#',
            '#.........#',
            '#.##...##.#',
            '#.........#',
            '#.........#',
            '#...###...#',
            '#.........#',
            '#.........#',
            '#.##...##.#',
            '#.........#',
            '#.........#',
            '#S.......s#',
            '###########']},
        {name: 'Back and Forth', rows: [
            '###########',
            '#.........#',
            '#.........#',
            '#C........#',
            '####......#',
            '#.........#',
            '#.........#',
            '#.....#####',
            '#.........#',
            '#.........#',
            '####......#',
            '#.........#',
            '#.........#',
            '#.....#####',
            '#.........#',
            '#S........#',
            '###########']},
        {name: 'The Tower', rows: [
            '###########',
            '#.........#',
            '#.........#',
            '#..#......#',
            '#..#......#',
            '#..#..##..#',
            '#..#......#',
            '#..#......#',
            '#..#...##.#',
            '#..#......#',
            '#..#......#',
            '#..#.##...#',
            '#..#......#',
            '#..#......#',
            '#..#......#',
            '#S.#....C.#',
            '###########']},
        {name: 'Ledges', rows: [
            '###########',
            '#.........#',
            '#........C#',
            '#......####',
            '#.........#',
            '#.........#',
            '#.###.....#',
            '#.........#',
            '#.....###.#',
            '#.........#',
            '#.........#',
            '#.###.....#',
            '#.........#',
            '#.....###.#',
            '#.........#',
            '#S........#',
            '###########']},
    ];

    // --- seeds ----------------------------------------------------------------------------
    function hashSeed(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
        return h >>> 0;
    }
    /** Integer generator: `next()` a uint32, `int(n)` 0..n-1. */
    function rng(seed) {
        let a = seed >>> 0;
        const next = () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return (t ^ (t >>> 14)) >>> 0;
        };
        return {next, int: (n) => n > 0 ? next() % n : 0};
    }

    // --- vaults ---------------------------------------------------------------------------
    // A vault is {layout, pieces: [{k, c, r, d, o}]}: k a PIECES index, d 0 right / 1 left,
    // o the owner's seat (-1 none). Bombs never stay in it.

    function layoutInfo(layout) {
        const L = LAYOUTS[layout] || LAYOUTS[0];
        const base = new Uint8Array(COLS * ROWS);
        let sc = 1, sr = ROWS - 2, sd = 1, cc = COLS - 2, cr = 1;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
            const ch = L.rows[r][c];
            if (ch === '#') base[r * COLS + c] = WALL;
            else if (ch === 'S' || ch === 's') { sc = c; sr = r; sd = ch === 'S' ? 1 : -1; }
            else if (ch === 'C') { cc = c; cr = r; }
        }
        return {base, sc, sr, sd, cc, cr, name: L.name};
    }
    const INFO = LAYOUTS.map((_, i) => layoutInfo(i));

    /** Cells nothing may be placed on: the start, the cell above it and the one ahead, the chest. */
    function reserved(info, c, r) {
        if (c === info.cc && r === info.cr) return true;
        if (r === info.sr && (c === info.sc || c === info.sc + info.sd)) return true;
        return r === info.sr - 1 && c === info.sc;
    }

    /** Cell -> what fills it: -1 free, -2 vault wall, -3 reserved, else the piece index. */
    function occupancy(vault, out) {
        const info = INFO[vault.layout] || INFO[0];
        const occ = out || new Int16Array(COLS * ROWS);
        for (let i = 0; i < occ.length; i++) {
            const c = i % COLS, r = (i / COLS) | 0;
            occ[i] = info.base[i] ? -2 : reserved(info, c, r) ? -3 : -1;
        }
        const ps = vault.pieces;
        for (let i = 0; i < ps.length; i++) {
            const p = ps[i];
            occ[p.r * COLS + p.c] = i;
            if (p.k === PLANKK) occ[p.r * COLS + p.c + 1] = i;
        }
        return occ;
    }

    const isFloorPiece = (k) => k === PLANKK || k === CRUMB || k === CANNON;

    /** Why `k` cannot go at (c, r), or '' when it can (the solver still has its say). */
    function canPlace(vault, k, c, r) {
        if (c < 1 || r < 1 || c > COLS - 2 || r > ROWS - 2) return 'outside';
        if (k === BOMB) return '';
        if (k === PLANKK && c + 1 > COLS - 2) return 'outside';
        const occ = occupancy(vault);
        if (occ[r * COLS + c] !== -1) return 'taken';
        if (k === PLANKK && occ[r * COLS + c + 1] !== -1) return 'taken';
        // One guard to a stretch of floor: three on one ledge is a wall, not a puzzle.
        if (k === GUARD && vault.pieces.some((p) => p.k === GUARD && p.r === r && Math.abs(p.c - c) <= 3)) return 'guard';
        if (PIECES[k].floor) {
            const below = occ[(r + 1) * COLS + c];
            if (!(below === -2 || (below >= 0 && isFloorPiece(vault.pieces[below].k)))) return 'floor';
        }
        return '';
    }

    /** Every piece fits where it is, judged against all the others (so the order does not matter). */
    function validVault(vault) {
        return vault.pieces.every((p, i) => p.k !== BOMB &&
            !canPlace({layout: vault.layout, pieces: vault.pieces.filter((_, j) => j !== i)}, p.k, p.c, p.r));
    }

    /** The vault without the pieces that no longer fit (a spike whose plank is gone). */
    function settle(vault) {
        let v = vault;
        for (;;) {
            const i = v.pieces.findIndex((p, j) => canPlace({layout: v.layout, pieces: v.pieces.filter((_, x) => x !== j)}, p.k, p.c, p.r));
            if (i < 0) return v;
            v = {layout: v.layout, pieces: v.pieces.filter((_, j) => j !== i)};
        }
    }

    /** The vault with piece {k, c, r, d, o} added (a bomb clears around it instead). */
    function withPiece(vault, piece) {
        if (piece.k === BOMB) {
            const keep = vault.pieces.filter((p) => {
                const near = (cc) => Math.abs(cc - piece.c) <= 1 && Math.abs(p.r - piece.r) <= 1;
                return !(near(p.c) || (p.k === PLANKK && near(p.c + 1)));
            });
            return {layout: vault.layout, pieces: keep};
        }
        return {layout: vault.layout, pieces: vault.pieces.concat([{k: piece.k, c: piece.c, r: piece.r, d: piece.d | 0, o: piece.o == null ? -1 : piece.o}])};
    }

    // --- the world: a vault made ready to run ----------------------------------------------

    /** A vault made ready to run. `margin` (units) widens every hazard: the solver's room for error. */
    function world(vault, margin) {
        const mg = margin | 0;
        const info = INFO[vault.layout] || INFO[0];
        const grid = Uint8Array.from(info.base);
        const crumbleAt = new Int16Array(COLS * ROWS).fill(-1);
        const crumbles = [], saws = [], spikes = [], springs = [], guards = [], turrets = [];
        const owner = [];   // hazard piece index -> owner seat
        vault.pieces.forEach((p, i) => {
            owner[i] = p.o == null ? -1 : p.o;
            const cell = p.r * COLS + p.c, x0 = p.c * U, y0 = p.r * U;
            switch (p.k) {
                case PLANKK: grid[cell] = PLANK; grid[cell + 1] = PLANK; break;
                case CRUMB: grid[cell] = CRUMBLE; crumbleAt[cell] = crumbles.length; crumbles.push({c: p.c, r: p.r, piece: i}); break;
                case CANNON: grid[cell] = TURRET; turrets.push({c: p.c, r: p.r, d: p.d, piece: i}); break;
                case SAW: saws.push({x: x0 + U / 2, y: y0 + U / 2, r: SAW_R + mg, piece: i}); break;
                case SPIKES: spikes.push({x0: x0 + 18 - mg, x1: x0 + U - 18 + mg, y0: y0 + U - 92 - mg, y1: y0 + U, piece: i, c: p.c, r: p.r}); break;
                case SPRINGK: springs.push({x0: x0 + 28, x1: x0 + U - 28, y0: y0 + U - 84, y1: y0 + U, piece: i, c: p.c, r: p.r}); break;
                case GUARD: guards.push({c: p.c, r: p.r, d: p.d, piece: i}); break;
            }
        });
        const solidStatic = (c, r) => c < 0 || r < 0 || c >= COLS || r >= ROWS || grid[r * COLS + c] !== EMPTY;
        // A guard walks its floor between walls and edges, ping-pong, as a function of the tick.
        for (const g of guards) {
            let a = g.c, b = g.c;
            while (!solidStatic(a - 1, g.r) && solidStatic(a - 1, g.r + 1)) a--;
            while (!solidStatic(b + 1, g.r) && solidStatic(b + 1, g.r + 1)) b++;
            g.xmin = a * U + GUARD_HW; g.xmax = (b + 1) * U - GUARD_HW;
            g.len = g.xmax - g.xmin; g.y = (g.r + 1) * U;
            const at = g.c * U + U / 2 - g.xmin;     // start on its cell, walking its way
            g.off = g.d ? 2 * g.len - at : at;
        }
        // A cannon fires every BOLT_EVERY ticks from its muzzle until the shot meets a wall.
        turrets.forEach((t, i) => {
            const dir = t.d ? -1 : 1;
            let c = t.c + dir;
            while (!solidStatic(c, t.r)) c += dir;
            t.dir = dir; t.y = t.r * U + U / 2 - 20;
            t.x = dir > 0 ? (t.c + 1) * U : t.c * U;
            t.range = dir > 0 ? c * U - t.x - BOLT_R : t.x - (c + 1) * U - BOLT_R;
            t.phase = 40 + ((t.c * 37 + t.r * 23 + i * 17) % BOLT_EVERY);
        });
        const W = {vault, info, margin: mg, boltR: BOLT_R + mg, grid, crumbleAt, crumbles, saws, spikes, springs, guards, turrets, owner,
            size: S_CR + crumbles.length, chest: {x0: info.cc * U + 36, x1: info.cc * U + U - 36, y0: info.cr * U + 70, y1: (info.cr + 1) * U}};
        return W;
    }

    function guardX(g, t) {
        if (g.len <= 0) return g.xmin;
        const p = (g.off + t * GUARD_V) % (2 * g.len);
        return p <= g.len ? g.xmin + p : g.xmax - (p - g.len);
    }
    /** Which way a guard faces at tick t: 1 right, -1 left. */
    function guardDir(g, t) {
        if (g.len <= 0) return g.d ? -1 : 1;
        return (g.off + t * GUARD_V) % (2 * g.len) < g.len ? 1 : -1;
    }

    /**
     * Calls fn(x, y) for each shot of cannon `tu` in flight at tick t (at most a handful).
     * Shots fly from the muzzle; one that reaches its range is gone.
     */
    function eachBolt(tu, t, fn) {
        if (t < tu.phase || tu.range <= 0) return;
        let k = ((t - tu.phase) / BOLT_EVERY) | 0;
        for (; k >= 0; k--) {
            const d = (t - tu.phase - k * BOLT_EVERY) * BOLT_V;
            if (d > tu.range) break;
            if (fn(tu.x + tu.dir * (d + BOLT_R), tu.y) === true) return true;
        }
        return false;
    }

    function boltHits(tu, t, x, y, r) {
        if (t < tu.phase || tu.range <= 0) return false;
        for (let k = ((t - tu.phase) / BOLT_EVERY) | 0; k >= 0; k--) {
            const d = (t - tu.phase - k * BOLT_EVERY) * BOLT_V;
            if (d > tu.range) return false;
            if (circleHit(x, y, tu.x + tu.dir * (d + BOLT_R), tu.y, r)) return true;
        }
        return false;
    }

    // --- a run: the thief and the crumbles in one Int32Array --------------------------------
    const S_T = 0, S_X = 1, S_Y = 2, S_VY = 3, S_DIR = 4, S_FLAGS = 5, S_CG = 6, S_CW = 7, S_WS = 8,
        S_BUF = 9, S_STATUS = 10, S_CAUSE = 11, S_EV = 12, S_CR = 13;
    const F_GROUND = 1, F_WALL = 2;
    const RUNNING = 0, WON = 1, CAUGHT = 2, TIMEOUT = 3;
    // events of the last tick (bits of S_EV)
    const EV_JUMP = 1, EV_WALLJUMP = 2, EV_LAND = 4, EV_BOUNCE = 8, EV_CRUMBLE = 16, EV_CAUGHT = 32, EV_WON = 64, EV_TURN = 128, EV_TAP = 256;

    function start(W, out) {
        const st = out || new Int32Array(W.size);
        st.fill(0);
        st[S_X] = W.info.sc * U + U / 2; st[S_Y] = (W.info.sr + 1) * U; st[S_DIR] = W.info.sd;
        st[S_FLAGS] = F_GROUND; st[S_CAUSE] = -1;
        return st;
    }

    function solidAt(W, st, c, r) {
        if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return true;
        const i = r * COLS + c, v = W.grid[i];
        if (v === EMPTY) return false;
        if (v === CRUMBLE) return st[S_CR + W.crumbleAt[i]] <= CR_FALL;
        return true;
    }

    function boxHit(x, y, bx0, bx1, by0, by1) {
        return x + HW > bx0 && x - HW < bx1 && y > by0 && y - BH < by1;
    }
    function circleHit(x, y, cx, cy, r) {
        const nx = cx < x - HW ? x - HW : cx > x + HW ? x + HW : cx;
        const ny = cy < y - BH ? y - BH : cy > y ? y : cy;
        const dx = cx - nx, dy = cy - ny;
        return dx * dx + dy * dy < r * r;
    }

    /** One tick. `tap` is whether a tap arrived since the last one. */
    function step(W, st, tap) {
        if (st[S_STATUS] !== RUNNING) { st[S_EV] = 0; return; }
        let ev = tap ? EV_TAP : 0;
        const t = st[S_T];
        let x = st[S_X], y = st[S_Y], vy = st[S_VY], dir = st[S_DIR];
        const flags = st[S_FLAGS];
        // Grace windows: ground and wall stay jumpable a few ticks after leaving them.
        st[S_CG] = flags & F_GROUND ? COYOTE : st[S_CG] > 0 ? st[S_CG] - 1 : 0;
        st[S_CW] = flags & F_WALL ? WCOYOTE : st[S_CW] > 0 ? st[S_CW] - 1 : 0;
        if (tap) st[S_BUF] = BUFFER;
        if (st[S_BUF] > 0) {
            if (st[S_CG] > 0) {
                vy = -JUMP; st[S_BUF] = 0; st[S_CG] = 0; st[S_CW] = 0; ev |= EV_JUMP;
            } else if (st[S_CW] > 0) {
                dir = -st[S_WS]; vy = -WJUMP; st[S_BUF] = 0; st[S_CG] = 0; st[S_CW] = 0; ev |= EV_WALLJUMP;
            } else st[S_BUF]--;
        }
        // Falling along a wall is slow.
        vy += GRAV;
        if (vy > MAXFALL) vy = MAXFALL;
        if ((flags & F_WALL) && !(ev & EV_WALLJUMP) && vy > SLIDE && st[S_WS] === dir) vy = SLIDE;

        let nf = 0;
        // x: blocked on the ground turns around; blocked in the air clings.
        let nx = x + dir * RUN, blocked = false;
        const r0 = ((y - BH) / U) | 0, r1 = ((y - 1) / U) | 0;
        if (dir > 0) {
            const c = ((nx + HW - 1) / U) | 0;
            for (let r = r0; r <= r1; r++) if (solidAt(W, st, c, r)) { nx = c * U - HW; blocked = true; break; }
        } else {
            const c = ((nx - HW) / U) | 0;
            for (let r = r0; r <= r1; r++) if (solidAt(W, st, c, r)) { nx = (c + 1) * U + HW; blocked = true; break; }
        }
        x = nx;
        if (blocked) {
            if (flags & F_GROUND && vy >= 0) { dir = -dir; ev |= EV_TURN; }
            else { nf |= F_WALL; st[S_WS] = dir; }
        }
        // y
        let ny = y + vy;
        const c0 = ((x - HW) / U) | 0, c1 = ((x + HW - 1) / U) | 0;
        if (vy > 0) {
            const r = ((ny - 1) / U) | 0;
            for (let c = c0; c <= c1; c++) if (solidAt(W, st, c, r)) { ny = r * U; vy = 0; nf |= F_GROUND; break; }
        } else if (vy < 0) {
            const r = ((ny - BH) / U) | 0;
            for (let c = c0; c <= c1; c++) if (solidAt(W, st, c, r)) { ny = (r + 1) * U + BH; vy = 0; break; }
        }
        y = ny;
        if (nf & F_GROUND) {
            nf &= ~F_WALL;
            if (!(flags & F_GROUND)) ev |= EV_LAND;
            // Standing on crumble starts it going.
            const r = (y / U) | 0;
            for (let c = c0; c <= c1; c++) {
                const ci = W.crumbleAt[r * COLS + c];
                if (ci >= 0 && st[S_CR + ci] === 0) { st[S_CR + ci] = 1; ev |= EV_CRUMBLE; }
            }
        }
        // Springs throw a falling or walking thief up.
        for (let i = 0; i < W.springs.length; i++) {
            const s = W.springs[i];
            if (vy >= 0 && boxHit(x, y, s.x0, s.x1, s.y0, s.y1)) { vy = -SPRING; nf &= ~F_GROUND; ev |= EV_BOUNCE; st[S_CG] = 0; break; }
        }
        // Crumbles fall, come back once nobody stands in their cell.
        for (let i = 0; i < W.crumbles.length; i++) {
            const v = st[S_CR + i];
            if (v === 0) continue;
            if (v < CR_FALL + CR_BACK) st[S_CR + i] = v + 1;
            else {
                const k = W.crumbles[i];
                if (!boxHit(x, y, k.c * U, (k.c + 1) * U, k.r * U, (k.r + 1) * U)) st[S_CR + i] = 0;
            }
        }
        st[S_X] = x; st[S_Y] = y; st[S_VY] = vy; st[S_DIR] = dir; st[S_FLAGS] = nf; st[S_T] = t + 1;

        // Caught?
        let cause = -1;
        for (let i = 0; i < W.saws.length && cause < 0; i++) {
            const s = W.saws[i];
            if (circleHit(x, y, s.x, s.y, s.r)) cause = s.piece;
        }
        for (let i = 0; i < W.spikes.length && cause < 0; i++) {
            const s = W.spikes[i];
            if (boxHit(x, y, s.x0, s.x1, s.y0, s.y1)) cause = s.piece;
        }
        for (let i = 0; i < W.guards.length && cause < 0; i++) {
            const g = W.guards[i], gx = guardX(g, t + 1);
            if (boxHit(x, y, gx - GUARD_HW + 16 - W.margin, gx + GUARD_HW - 16 + W.margin, g.y - GUARD_H + 30 - W.margin, g.y)) cause = g.piece;
        }
        for (let i = 0; i < W.turrets.length && cause < 0; i++) {
            const tu = W.turrets[i];
            if (boltHits(tu, t + 1, x, y, W.boltR)) cause = tu.piece;
        }
        if (cause >= 0) { st[S_STATUS] = CAUGHT; st[S_CAUSE] = cause; ev |= EV_CAUGHT; }
        else if (boxHit(x, y, W.chest.x0, W.chest.x1, W.chest.y0, W.chest.y1)) { st[S_STATUS] = WON; ev |= EV_WON; }
        else if (t + 1 >= LIMIT) st[S_STATUS] = TIMEOUT;
        st[S_EV] = ev;
    }

    /** Plays a list of tap ticks (ascending) to the end: {status, t, cause}. */
    function replay(W, taps, until) {
        const st = start(W);
        let i = 0;
        const end = until || LIMIT;
        while (st[S_STATUS] === RUNNING && st[S_T] < end) {
            const t = st[S_T];
            let tap = false;
            while (i < taps.length && taps[i] <= t) { if (taps[i] === t) tap = true; i++; }
            step(W, st, tap);
        }
        return {status: st[S_STATUS], t: st[S_T], cause: st[S_CAUSE], won: st[S_STATUS] === WON};
    }

    // --- the solver -------------------------------------------------------------------------
    // Breadth first over ticks: each tick every kept state goes on without a tap and, when a
    // tap would jump right now, with one. States that land on the same spot and speed merge;
    // a crowded tick keeps those nearest the chest by walking distance.

    function chestDistance(W) {
        const d = new Int16Array(COLS * ROWS).fill(999), q = new Int16Array(COLS * ROWS);
        const from = W.info.cr * COLS + W.info.cc;
        let h = 0, tl = 0;
        d[from] = 0; q[tl++] = from;
        while (h < tl) {
            const i = q[h++], c = i % COLS, r = (i / COLS) | 0;
            const nb = [i - 1, i + 1, i - COLS, i + COLS];
            for (let k = 0; k < 4; k++) {
                const j = nb[k];
                if (k === 0 && c === 0) continue;
                if (k === 1 && c === COLS - 1) continue;
                if (j < 0 || j >= d.length || d[j] !== 999) continue;
                const v = W.grid[j];
                if (v === WALL || v === TURRET || v === PLANK) continue;
                d[j] = d[i] + 1; q[tl++] = j;
            }
        }
        return d;
    }

    function solve(vault, opts) {
        const o = opts || {};
        const W = vault.grid ? vault : world(vault);
        const cap = o.cap || 220, limit = o.limit || LIMIT, S = W.size;
        const dist = chestDistance(W);
        let cur = new Int32Array(cap * 2 * S), nxt = new Int32Array(cap * 2 * S);
        let curId = new Int32Array(cap * 2), nxtId = new Int32Array(cap * 2);
        let par = new Int32Array(1 << 16), tapAt = new Uint8Array(1 << 16), nrec = 0;
        const hv = new Int32Array(cap * 2), cellOf = new Int16Array(cap * 2), perCell = new Uint8Array(COLS * ROWS), order = [], seen = new Set();
        const PER_CELL = o.perCell || 12;
        const tmp = new Int32Array(S);
        if (o.from) tmp.set(o.from); else start(W, tmp);
        cur.set(tmp, 0); curId[0] = -1;
        let ncur = 1;
        const nCr = Math.min(W.crumbles.length, 16);
        for (let t = tmp[S_T]; t < limit && ncur > 0; t++) {
            let nn = 0;
            seen.clear();
            for (let i = 0; i < ncur; i++) {
                const base = i * S;
                const fl = cur[base + S_FLAGS];
                const canAct = (fl & (F_GROUND | F_WALL)) || cur[base + S_CG] > 1 || cur[base + S_CW] > 1;
                for (let a = 0; a < (canAct ? 2 : 1); a++) {
                    for (let k = 0; k < S; k++) tmp[k] = cur[base + k];
                    step(W, tmp, a === 1);
                    const status = tmp[S_STATUS];
                    if (status === CAUGHT || status === TIMEOUT) continue;
                    if (nrec + 1 >= par.length) {
                        const p2 = new Int32Array(par.length * 2); p2.set(par); par = p2;
                        const t2 = new Uint8Array(tapAt.length * 2); t2.set(tapAt); tapAt = t2;
                    }
                    if (status === WON) return {taps: rebuild(par, tapAt, curId[i], a === 1 ? t : -1), t: tmp[S_T]};
                    let key = (((tmp[S_X] >> 3) * 1024 + (tmp[S_Y] >> 3)) * 256 + tmp[S_VY] + 128) * 2 + (tmp[S_DIR] > 0 ? 1 : 0);
                    key = key * 4 + (tmp[S_FLAGS] & 3);
                    key = key * 4 + (tmp[S_CG] > 0 ? 2 : 0) + (tmp[S_CW] > 0 ? 1 : 0);
                    if (nCr) {
                        let m = 0;
                        for (let c = 0; c < nCr; c++) if (tmp[S_CR + c] > 0) m |= 1 << c;
                        key = key * 65536 + m;
                    }
                    if (seen.has(key)) continue;
                    seen.add(key);
                    if (nn >= cap * 2) continue;
                    // record: parent record and whether this tick tapped
                    const rid = nrec; nrec += 2;
                    par[rid] = curId[i]; par[rid + 1] = t; tapAt[rid] = a;
                    nxt.set(tmp, nn * S); nxtId[nn] = rid;
                    const cell = (((tmp[S_Y] - 90) / U) | 0) * COLS + ((tmp[S_X] / U) | 0);
                    hv[nn] = (dist[cell] === undefined ? 999 : dist[cell]) * 1024 - (tmp[S_Y] >> 4);
                    cellOf[nn] = cell < 0 ? 0 : cell;
                    nn++;
                }
            }
            if (nn > cap) {
                order.length = nn;
                for (let i = 0; i < nn; i++) order[i] = i;
                order.sort((a, b) => hv[a] - hv[b] || a - b);
                // At most a few states per cell, so a crowd stuck under a floor near the
                // chest cannot push out the ones on their way round.
                perCell.fill(0);
                const keep = [];
                for (let j = 0; j < nn && keep.length < cap; j++) {
                    const i = order[j];
                    if (perCell[cellOf[i]]++ < PER_CELL) keep.push(i);
                }
                keep.sort((a, b) => a - b);
                for (let j = 0; j < cap; j++) {
                    const i = keep[j];
                    if (i !== j) { nxt.copyWithin(j * S, i * S, i * S + S); nxtId[j] = nxtId[i]; hv[j] = hv[i]; cellOf[j] = cellOf[i]; }
                }
                nn = keep.length;
            }
            const sw = cur; cur = nxt; nxt = sw;
            const si = curId; curId = nxtId; nxtId = si;
            ncur = nn;
        }
        return null;
    }

    function rebuild(par, tapAt, id, last) {
        const taps = [];
        if (last >= 0) taps.push(last);
        while (id >= 0) { if (tapAt[id]) taps.push(par[id + 1]); id = par[id]; }
        return taps.reverse();
    }

    // --- the match --------------------------------------------------------------------------

    function newMatch(opts) {
        const o = opts || {};
        const seed = (o.seed >>> 0) || 1;
        const r = rng(hashSeed(`heist:${seed}`));
        const n = Math.max(2, Math.min(4, o.players || 4));
        const players = [];
        for (let i = 0; i < n; i++) {
            players.push({name: i === 0 ? (o.name || 'You') : BOT_NAMES[i - 1], color: COLORS[i], bot: i > 0,
                skill: i === 0 ? 0 : [0, 2, 1, 3][i], gold: 0, chests: 0, catches: 0});
        }
        const m = {v: 1, seed, round: 0, layout: o.layout == null ? r.int(LAYOUTS.length) : o.layout, pieces: [],
            players, goal: o.goal || GOAL, phase: 'box', box: [], taken: [], held: [], placed: [], dry: 0, over: false,
            winners: [], last: null};
        startRound(m);
        return m;
    }

    const vaultOf = (m) => ({layout: m.layout, pieces: m.pieces});

    function startRound(m) {
        m.round++;
        const r = rng(hashSeed(`heist:${m.seed}:box:${m.round}`));
        const n = m.players.length, count = n + 1;
        // Early boxes lean on floor pieces; a stuck vault always offers dynamite.
        const W = m.round <= 2 ? [5, 5, 3, 5, 4, 4, 3, 0] : [6, 5, 4, 4, 3, 3, 3, 2];
        const box = [];
        if (m.dry >= 1 && m.pieces.length) box.push(BOMB);
        let tries = 0;
        while (box.length < count && tries++ < 100) {
            let total = 0;
            for (const w of W) total += w;
            let x = r.int(total), k = 0;
            while (x >= W[k]) { x -= W[k]; k++; }
            if (box.filter((b) => b === k).length >= 2) continue;
            box.push(k);
        }
        m.box = box;
        m.taken = box.map(() => -1);
        m.held = m.players.map(() => -1);
        m.placed = m.players.map(() => null);
        m.phase = 'box';
        m.last = null;
    }

    /** Seats in picking order: whoever trails picks first. */
    function pickOrder(m) {
        const n = m.players.length;
        const turn = (s) => (((s - m.round + 1) % n) + n) % n;
        return m.players.map((_, i) => i).sort((a, b) =>
            m.players[a].gold - m.players[b].gold || turn(a) - turn(b));
    }

    function take(m, seat, i) {
        if (m.phase !== 'box' || m.taken[i] !== -1 || m.held[seat] !== -1) return false;
        m.taken[i] = seat; m.held[seat] = m.box[i];
        if (m.held.every((h) => h !== -1)) m.phase = 'place';
        return true;
    }

    // What each bot likes in a box: a mix of traps and help, seeded per round.
    const LIKES = [[6, 5, 5, 5, 3, 2, 2, 4], [6, 6, 4, 6, 4, 1, 1, 3], [4, 4, 6, 4, 5, 3, 3, 3], [5, 6, 5, 4, 4, 2, 2, 4]];
    function botTake(m, seat) {
        const r = rng(hashSeed(`heist:${m.seed}:take:${m.round}:${seat}`));
        let best = -1, bestV = -1;
        for (let i = 0; i < m.box.length; i++) {
            if (m.taken[i] !== -1) continue;
            const k = m.box[i];
            let v = LIKES[seat % 4][k] * 10 + r.int(30);
            if (k === BOMB) v = m.dry >= 1 ? 200 : m.pieces.some((p) => p.o !== seat) ? v : 0;
            if (v > bestV) { bestV = v; best = i; }
        }
        if (best >= 0) take(m, seat, best);
        return best;
    }

    /**
     * Puts the seat's piece at (c, r): '' when done, else why not ('taken', 'floor',
     * 'outside', or 'blocks' when the vault could not be cleared any more).
     */
    function place(m, seat, c, r, d, plan) {
        const k = m.held[seat];
        if (m.phase !== 'place' || k < 0 || m.placed[seat]) return 'done';
        const why = canPlace(vaultOf(m), k, c, r);
        if (why) return why;
        const next = withPiece(vaultOf(m), {k, c, r, d, o: seat});
        if (!(plan || solve(world(next, FAIR)))) return 'blocks';
        m.pieces = next.pieces;
        m.placed[seat] = {k, c, r, d: d | 0};
        afterPlace(m);
        return '';
    }

    /** A seat lets its piece go (nothing fits, or the clock). */
    function pass(m, seat) {
        if (m.phase !== 'place' || m.placed[seat]) return;
        m.placed[seat] = {k: -1};
        afterPlace(m);
    }

    function afterPlace(m) {
        if (m.placed.every((p) => p)) m.phase = 'heist';
    }

    /** Cells the thief's path passes through (by its middle), in order. */
    function pathCells(W, taps) {
        const st = start(W), cells = [];
        let i = 0;
        while (st[S_STATUS] === RUNNING) {
            const t = st[S_T];
            let tap = false;
            while (i < taps.length && taps[i] <= t) { if (taps[i] === t) tap = true; i++; }
            step(W, st, tap);
            const cell = (((st[S_Y] - BH / 2) / U) | 0) * COLS + ((st[S_X] / U) | 0);
            if (cells[cells.length - 1] !== cell) cells.push(cell);
        }
        return cells;
    }

    /**
     * A bot's placement: a trap near the path the vault is cleared by, where it makes that
     * path longest and the vault still beatable; help pieces anywhere near the path. Places
     * it and returns it, or passes and returns null.
     */
    function botPlace(m, seat) {
        const k = m.held[seat];
        const vault = vaultOf(m);
        const r = rng(hashSeed(`heist:${m.seed}:place:${m.round}:${seat}`));
        if (k === BOMB) {
            const occ = occupancy(vault);
            let best = null, bestV = 0;
            for (let rr = 1; rr < ROWS - 1; rr++) for (let cc = 1; cc < COLS - 1; cc++) {
                let v = 0;
                for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
                    const p = occ[(rr + dr) * COLS + cc + dc];
                    if (p >= 0) v += vault.pieces[p].o === seat ? -2 : 3;
                }
                if (v <= 0) continue;
                v = v * 8 + r.int(8);
                if (v > bestV) { bestV = v; best = {c: cc, r: rr}; }
            }
            if (!best) { pass(m, seat); return null; }
            if (place(m, seat, best.c, best.r, 0)) { pass(m, seat); return null; }
            return m.placed[seat];
        }
        const W = world(vault, FAIR);
        const plan = solve(W);
        const cells = plan ? pathCells(W, plan.taps) : [];
        const near = new Set();
        for (const cell of cells) {
            const c = cell % COLS, rr = (cell / COLS) | 0;
            for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) near.add((rr + dr) * COLS + c + dc);
        }
        const cand = [];
        for (const cell of near) {
            const c = cell % COLS, rr = (cell / COLS) | 0;
            if (!canPlace(vault, k, c, rr)) cand.push(cell);
        }
        cand.sort((a, b) => a - b);
        for (let i = cand.length - 1; i > 0; i--) { const j = r.int(i + 1); const x = cand[i]; cand[i] = cand[j]; cand[j] = x; }
        const trap = k <= CANNON;
        const tries = trap ? 5 : 2;
        let best = null, bestT = -1;
        for (let i = 0, n = 0; i < cand.length && n < tries; i++) {
            const c = cand[i] % COLS, rr = (cand[i] / COLS) | 0;
            const d = k === CANNON ? (c * 2 < COLS ? 0 : 1) : 0;
            const sol = solve(world(withPiece(vault, {k, c, r: rr, d, o: seat}), FAIR));
            n++;
            if (!sol) continue;
            const v = trap ? sol.t : 0;
            if (v > bestT) { bestT = v; best = {c, r: rr, d, sol}; }
        }
        if (!best) { pass(m, seat); return null; }
        if (place(m, seat, best.c, best.r, best.d, best.sol)) { pass(m, seat); return null; }
        return m.placed[seat];
    }

    /** The path bots follow: the one that keeps furthest from the traps it can. */
    function planFor(vault) {
        for (const mg of [BOT_MARGIN, FAIR, 0]) {
            const sol = solve(world(vault, mg));
            if (sol) return sol;
        }
        return null;
    }

    /**
     * A bot's run: the solver's path with the bot's own slips (taps early or late by a few
     * ticks, now and then by more). Its result is whatever that run does.
     */
    function botRun(m, seat, plan) {
        const p = m.players[seat];
        const vault = vaultOf(m);
        let sol = plan || planFor(vault);
        if (!sol) return [];
        const W = world(vault), WP = world(vault, FAIR);
        const r = rng(hashSeed(`heist:${m.seed}:run:${m.round}:${seat}`));
        const jit = 1, slip = [1, 3, 2, 4][p.skill] || 2;
        const st = start(W), taps = [];
        let plan2 = sol.taps.slice(), replans = 0;
        // Tap near each planned tick; after a slip the plan no longer works, so like a
        // player it finds a new one from where it is (if there is one).
        while (st[S_STATUS] === RUNNING && plan2.length) {
            const want = plan2.shift();
            let e = r.int(2 * jit + 1) - jit;
            if (r.int(100) < slip) e += (r.int(2) ? 1 : -1) * (3 + r.int(4));
            let at = Math.max(want + e, st[S_T], taps.length ? taps[taps.length - 1] + 1 : 0);
            while (st[S_T] < at && st[S_STATUS] === RUNNING) step(W, st, false);
            if (st[S_STATUS] !== RUNNING) break;
            taps.push(st[S_T]);
            step(W, st, true);
            if (e === 0 || st[S_STATUS] !== RUNNING) continue;
            const probe = Int32Array.from(st);
            let k = 0;
            while (probe[S_STATUS] === RUNNING) {
                const t = probe[S_T];
                while (k < plan2.length && plan2[k] < t) k++;
                step(W, probe, k < plan2.length && plan2[k] === t);
            }
            if (probe[S_STATUS] === WON || replans >= 40) continue;
            replans++;
            const again = solve(WP, {from: st}) || solve(W, {from: st});
            if (!again) break;
            plan2 = again.taps;
        }
        while (st[S_STATUS] === RUNNING) step(W, st, false);
        return taps;
    }

    /**
     * Scores a heist from every seat's result {won, t, cause}: gold only when some got out
     * and some did not. Returns the round's summary and moves the match on.
     */
    function finish(m, results) {
        const n = m.players.length;
        const made = results.filter((x) => x.won).length;
        const scoring = made > 0 && made < n;
        const gains = m.players.map(() => ({chest: 0, first: 0, trap: 0, total: 0}));
        if (scoring) {
            let first = -1, ft = Infinity;
            results.forEach((x, i) => {
                if (!x.won) return;
                gains[i].chest = GOLD_CHEST;
                if (x.t < ft) { ft = x.t; first = i; } else if (x.t === ft) first = -1;
            });
            if (first >= 0 && made > 1) gains[first].first = GOLD_FIRST;
            results.forEach((x, i) => {
                if (x.won || x.cause < 0) return;
                const piece = m.pieces[x.cause];
                if (piece && piece.o >= 0 && piece.o !== i) { gains[piece.o].trap += GOLD_TRAP; m.players[piece.o].catches++; }
            });
        }
        gains.forEach((g, i) => {
            g.total = g.chest + g.first + g.trap;
            m.players[i].gold += g.total;
            if (results[i].won) m.players[i].chests++;
        });
        m.dry = made === 0 ? m.dry + 1 : 0;
        m.last = {made, scoring, everyone: made === n, gains, results: results.map((x) => ({won: !!x.won, t: x.t, cause: x.cause}))};
        m.phase = 'score';
        const top = Math.max(...m.players.map((p) => p.gold));
        if (top >= m.goal || m.round >= MAX_ROUNDS) {
            m.over = true;
            m.winners = m.players.map((p, i) => (p.gold === top ? i : -1)).filter((i) => i >= 0);
        }
        return m.last;
    }

    function nextRound(m) {
        if (m.over || m.phase !== 'score') return false;
        startRound(m);
        return true;
    }

    // --- links --------------------------------------------------------------------------------
    // A vault link: version, layout, pieces (2 bytes each), the builder's clearing taps and
    // name, a 16-bit check. A result link: the vault's check, cleared, tries, the raider's
    // best run and name. base64url, so it fits in a URL fragment.

    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    function toB64(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
            const n = (a << 16) | (b << 8) | c;
            s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
            if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
            if (i + 2 < bytes.length) s += B64[n & 63];
        }
        return s;
    }
    function fromB64(s) {
        const out = [];
        let buf = 0, bits = 0;
        for (let i = 0; i < s.length; i++) {
            const v = B64.indexOf(s[i]);
            if (v < 0) return null;
            buf = (buf << 6) | v; bits += 6;
            if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
        }
        return out;
    }
    const putVar = (out, v) => { while (v >= 128) { out.push((v & 127) | 128); v >>>= 7; } out.push(v); };
    function getVar(b, pos) {
        let v = 0, sh = 0;
        for (;;) {
            if (pos.i >= b.length || sh > 28) throw new Error('short');
            const x = b[pos.i++];
            v |= (x & 127) << sh; sh += 7;
            if (x < 128) return v >>> 0;
        }
    }
    function check16(bytes, n) {
        let h = 0x811c9dc5;
        for (let i = 0; i < n; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
        return (h ^ (h >>> 16)) & 0xffff;
    }
    function putName(out, name) {
        const s = String(name || '').slice(0, 14);
        const bytes = [];
        for (const ch of s) {
            const cp = ch.codePointAt(0);
            if (cp < 32 || cp > 0xffff) continue;
            if (cp < 128) bytes.push(cp);
            else if (cp < 2048) bytes.push(192 | (cp >> 6), 128 | (cp & 63));
            else bytes.push(224 | (cp >> 12), 128 | ((cp >> 6) & 63), 128 | (cp & 63));
        }
        out.push(bytes.length);
        for (const x of bytes) out.push(x);
    }
    function getName(b, pos) {
        const n = b[pos.i++];
        if (n == null || pos.i + n > b.length) throw new Error('short');
        let s = '';
        const end = pos.i + n;
        while (pos.i < end) {
            const a = b[pos.i++];
            if (a < 128) s += String.fromCharCode(a);
            else if (a < 224) s += String.fromCharCode(((a & 31) << 6) | (b[pos.i++] & 63));
            else { const c2 = b[pos.i++], c3 = b[pos.i++]; s += String.fromCharCode(((a & 15) << 12) | ((c2 & 63) << 6) | (c3 & 63)); }
        }
        return s;
    }
    function putTaps(out, taps) {
        putVar(out, taps.length);
        let last = 0;
        for (const t of taps) { putVar(out, t - last); last = t; }
    }
    function getTaps(b, pos) {
        const n = getVar(b, pos), taps = [];
        if (n > 4000) throw new Error('long');
        let last = 0;
        for (let i = 0; i < n; i++) { last += getVar(b, pos); taps.push(last); }
        return taps;
    }

    /** Vault + the builder's clearing run + name -> link code. */
    function encodeVault(vault, taps, name) {
        const out = [1, vault.layout, vault.pieces.length];
        for (const p of vault.pieces) {
            const v = (p.k & 7) | ((p.d & 1) << 3) | ((p.c & 15) << 4) | ((p.r & 31) << 8);
            out.push(v & 255, v >> 8);
        }
        putTaps(out, taps);
        putName(out, name);
        const h = check16(out, out.length);
        out.push(h & 255, h >> 8);
        return toB64(out);
    }

    /**
     * Link code -> {vault, taps, name, id} or null. Only a vault its own taps clear (and
     * whose pieces could all be placed) comes back.
     */
    function decodeVault(code) {
        try {
            const b = fromB64(String(code || ''));
            if (!b || b.length < 7 || b[0] !== 1) return null;
            const h = b[b.length - 2] | (b[b.length - 1] << 8);
            if (check16(b, b.length - 2) !== h) return null;
            const layout = b[1], n = b[2];
            if (layout >= LAYOUTS.length || n > 40) return null;
            const pos = {i: 3}, pieces = [];
            for (let i = 0; i < n; i++) {
                const v = b[pos.i] | (b[pos.i + 1] << 8); pos.i += 2;
                pieces.push({k: v & 7, d: (v >> 3) & 1, c: (v >> 4) & 15, r: (v >> 8) & 31, o: -1});
            }
            const vault = {layout, pieces};
            if (!validVault(vault)) return null;
            const taps = getTaps(b, pos);
            const name = getName(b, pos);
            if (pos.i !== b.length - 2) return null;
            if (!replay(world(vault), taps).won) return null;
            return {vault, taps, name, id: h};
        } catch (_) { return null; }
    }

    /** A raider's result on vault `id`: cleared, tries, best run's taps, name. */
    function encodeResult(id, res) {
        const out = [1, id & 255, id >> 8, res.cleared ? 1 : 0];
        putVar(out, Math.min(res.tries | 0, 99999));
        putTaps(out, res.cleared ? res.taps : []);
        putName(out, res.name);
        const h = check16(out, out.length);
        out.push(h & 255, h >> 8);
        return toB64(out);
    }

    /** Result code for `vault` (decoded) -> {cleared, tries, taps, t, name} or null. A claimed clear must replay. */
    function decodeResult(code, decoded) {
        try {
            const b = fromB64(String(code || ''));
            if (!b || b.length < 8 || b[0] !== 1) return null;
            if (check16(b, b.length - 2) !== (b[b.length - 2] | (b[b.length - 1] << 8))) return null;
            if ((b[1] | (b[2] << 8)) !== decoded.id) return null;
            const pos = {i: 4};
            const cleared = b[3] === 1;
            const tries = getVar(b, pos);
            const taps = getTaps(b, pos);
            const name = getName(b, pos);
            if (pos.i !== b.length - 2) return null;
            let t = 0;
            if (cleared) {
                const run = replay(world(decoded.vault), taps);
                if (!run.won) return null;
                t = run.t;
            }
            return {cleared, tries, taps, t, name};
        } catch (_) { return null; }
    }

    /**
     * The bot's thinking, shared by the worker and the page's fallback. `m` is a copy of the
     * match; the answer is what the page then applies to its own.
     */
    function botOp(op, d) {
        const m = d.m;
        if (op === 'place') { botPlace(m, d.seat); return m.placed[d.seat]; }
        if (op === 'check') return place(m, d.seat, d.c, d.r, d.d);
        if (op === 'runs') {
            const plan = planFor(vaultOf(m));
            return m.players.map((p, s) => (p.bot ? botRun(m, s, plan) : []));
        }
        return null;
    }

    const api = {TPS, U, COLS, ROWS, LIMIT, RUN, GRAV, JUMP, WJUMP, SPRING, COYOTE, WCOYOTE, BUFFER, HW, BH,
        GUARD_HW, GUARD_H, BOLT_R, SAW_R, CR_FALL, CR_BACK, GOAL, MAX_ROUNDS, GOLD_CHEST, GOLD_FIRST, GOLD_TRAP,
        EMPTY, WALL, PLANK, CRUMBLE, TURRET, PIECES, KIND: {SAW, SPIKES, GUARD, CANNON, CRUMB, SPRING: SPRINGK, PLANK: PLANKK, BOMB},
        COLORS, LAYOUTS, INFO,
        S: {T: S_T, X: S_X, Y: S_Y, VY: S_VY, DIR: S_DIR, FLAGS: S_FLAGS, WS: S_WS, STATUS: S_STATUS, CAUSE: S_CAUSE, EV: S_EV, CR: S_CR},
        F: {GROUND: F_GROUND, WALL: F_WALL}, STATUS: {RUNNING, WON, CAUGHT, TIMEOUT},
        EV: {JUMP: EV_JUMP, WALLJUMP: EV_WALLJUMP, LAND: EV_LAND, BOUNCE: EV_BOUNCE, CRUMBLE: EV_CRUMBLE, CAUGHT: EV_CAUGHT, WON: EV_WON, TURN: EV_TURN, TAP: EV_TAP},
        hashSeed, rng, planFor, FAIR, occupancy, canPlace, validVault, settle, withPiece, world, guardX, guardDir, eachBolt, start, step, replay, solve, pathCells,
        botOp, newMatch, vaultOf, pickOrder, take, botTake, place, pass, botPlace, botRun, finish, nextRound,
        encodeVault, decodeVault, encodeResult, decodeResult};
    root.HeistEngine = api;
    if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : this);
