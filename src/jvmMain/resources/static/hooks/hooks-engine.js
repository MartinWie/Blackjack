/**
 * Hookmaw rules: monsters, gear, islands, eating, and one run on one island.
 *
 * A run steps at a fixed TICK and is seeded, so the bot in tools/hooks-check.mjs plays
 * the same game the page draws. Nothing here knows about three.js or the DOM.
 * The hot loops of `step` allocate nothing: monsters and shots come from pools, and
 * area queries go through a bucket grid into reused scratch arrays.
 */
(function (root) {
    'use strict';

    function hashSeed(str) {
        let h = 0x811c9dc5;
        for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
        return h >>> 0;
    }

    function rng(seed) {
        let a = seed >>> 0;
        return () => {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    const TICK = 1 / 30, ISLAND_R = 26, MAX_LEVEL = 10, SLOTS = 3, MAX_ALIVE = 150;
    // Share of the gap to the wanted velocity Maw closes each tick: starting, and stopping.
    const ACCEL = 0.35, DECEL = 0.5;
    const TAU = Math.PI * 2, GRACE = 0.2;

    // --- stats ---------------------------------------------------------------------------------

    const STATS = ['hp', 'armor', 'damage', 'haste', 'speed', 'regen', 'reach', 'bulk', 'luck'];

    // `rate` turns food into a bonus: rate * sqrt(food), so every bite helps a little less
    // than the one before and none is ever worth nothing. `fmt` is how the bonus reads.
    const STAT_INFO = {
        hp: {name: 'Health', rate: 8, fmt: '+{n} health', desc: 'More health'},
        armor: {name: 'Armor', rate: 5, fmt: '+{n} armor', desc: 'Bites hurt less'},
        damage: {name: 'Damage', rate: 5, fmt: '+{n}% damage', desc: 'Every weapon and the hook hit harder'},
        haste: {name: 'Haste', rate: 4, fmt: '+{n}% haste', desc: 'Weapons and the hook come back sooner'},
        speed: {name: 'Speed', rate: 2, fmt: '+{n}% speed', desc: 'Maw runs faster'},
        regen: {name: 'Regrowth', rate: 0.15, fmt: '+{n} health a second', desc: 'Heals over time'},
        reach: {name: 'Reach', rate: 3.5, fmt: '+{n}% reach', desc: 'The hook flies further, weapons cover more ground'},
        bulk: {name: 'Bulk', rate: 4, fmt: '+{n}% bulk', desc: 'Bigger, with more health and a harder chomp'},
        luck: {name: 'Luck', rate: 4, fmt: '+{n}% luck', desc: 'More crits and more coins'},
    };

    // --- monsters ------------------------------------------------------------------------------
    //
    // Base numbers for island 1; an island scales health and damage (ISLANDS[].hpMul, dmgMul).
    // `food` is how much one counts when eaten, `mass` slows the reel, `armor` is the share of
    // weapon damage shrugged off (the chomp ignores it), `windup` the attack's tell in seconds.

    const MONSTERS = {
        slime: {name: 'Bog Slime', hp: 14, speed: 1.9, damage: 6, radius: 0.55, feeds: 'hp', coins: 1, food: 1, mass: 1, ai: 'walk', windup: 0.45},
        beetle: {name: 'Dung Beetle', hp: 26, speed: 1.6, damage: 8, radius: 0.62, feeds: 'armor', coins: 2, food: 1, mass: 1.4, ai: 'walk', armor: 0.3, windup: 0.5},
        boar: {name: 'Swamp Boar', hp: 22, speed: 2.5, damage: 10, radius: 0.7, feeds: 'damage', coins: 2, food: 1, mass: 1.6, ai: 'charge', windup: 0.55},
        bat: {name: 'Cave Bat', hp: 9, speed: 3.6, damage: 5, radius: 0.45, feeds: 'haste', coins: 1, food: 1, mass: 0.6, ai: 'fly', fly: true, windup: 0.35},
        shroom: {name: 'Walking Shroom', hp: 20, speed: 1.4, damage: 6, radius: 0.55, feeds: 'regen', coins: 1, food: 1, mass: 1, ai: 'walk', windup: 0.5},
        imp: {name: 'Horned Imp', hp: 14, speed: 4.2, damage: 6, radius: 0.45, feeds: 'speed', coins: 2, food: 1, mass: 0.8, ai: 'dart', windup: 0.35},
        crab: {name: 'Shore Crab', hp: 17, speed: 2.3, damage: 7, radius: 0.55, feeds: 'reach', coins: 1, food: 1, mass: 1, ai: 'side', windup: 0.45},
        golem: {name: 'Moss Golem', hp: 80, speed: 1.25, damage: 15, radius: 0.95, feeds: 'bulk', coins: 4, food: 2, mass: 3, ai: 'walk', armor: 0.15, windup: 0.8},
        wisp: {name: 'Marsh Wisp', hp: 15, speed: 2.9, damage: 7, radius: 0.45, feeds: 'luck', coins: 3, food: 1, mass: 0.5, ai: 'float', fly: true, windup: 0.4},

        // Bosses: `moves` they pick from when ready, minions they call from phase 2.
        // A move with `phase` waits for that phase. Health here is final (no island scaling).
        crabking: {name: 'Crab King', boss: true, hp: 520, speed: 2.1, damage: 20, radius: 2.1, feeds: 'reach', feeds2: 'armor', coins: 60, food: 16, mass: 99, ai: 'boss',
            moves: [{kind: 'sweep', r: 3.0, cd: 3.2, windup: 0.8}, {kind: 'charge', cd: 5, speed: 8, time: 0.9, windup: 0.8, phase: 3}],
            summon: {kinds: ['crab'], n: 3, cd: 9}},
        mothermold: {name: 'Mother Mold', boss: true, hp: 2200, speed: 1.1, damage: 34, radius: 2.4, feeds: 'regen', feeds2: 'hp', coins: 100, food: 16, mass: 99, ai: 'boss',
            moves: [{kind: 'slam', r: 5.5, cd: 5.5, windup: 1.1}, {kind: 'sweep', r: 2.6, cd: 3.2, windup: 0.75}],
            summon: {kinds: ['slime', 'shroom'], n: 4, cd: 8}},
        dunebeetle: {name: 'Dune Beetle', boss: true, hp: 4000, speed: 1.6, damage: 52, radius: 2.3, feeds: 'armor', feeds2: 'bulk', coins: 150, food: 16, mass: 99, ai: 'boss', armor: 0.2,
            moves: [{kind: 'charge', cd: 4.5, speed: 10, time: 1.0, windup: 0.9}, {kind: 'sweep', r: 2.8, cd: 3.4, windup: 0.75}],
            summon: {kinds: ['beetle', 'imp'], n: 3, cd: 9}},
        emberboar: {name: 'Ember Boar', boss: true, hp: 16000, speed: 2.6, damage: 80, radius: 2.2, feeds: 'damage', feeds2: 'speed', coins: 200, food: 16, mass: 99, ai: 'boss',
            moves: [{kind: 'charge', cd: 3.2, speed: 12, time: 0.85, windup: 0.75}, {kind: 'slam', r: 4.5, cd: 6, windup: 1.0, phase: 2}],
            summon: {kinds: ['imp', 'boar'], n: 3, cd: 8}},
        frostgolem: {name: 'Frost Golem', boss: true, hp: 65000, speed: 1.4, damage: 140, radius: 2.6, feeds: 'bulk', feeds2: 'luck', coins: 300, food: 16, mass: 99, ai: 'boss', armor: 0.15,
            moves: [{kind: 'slam', r: 6.5, cd: 4.8, windup: 1.2}, {kind: 'sweep', r: 3.2, cd: 3.2, windup: 0.85}, {kind: 'charge', cd: 6, speed: 9, time: 0.9, windup: 1.0, phase: 3}],
            summon: {kinds: ['wisp', 'bat', 'golem'], n: 4, cd: 9}},
    };

    // --- gear ----------------------------------------------------------------------------------
    //
    // `levels[l]` (1..10) holds what a piece does at level l. `price` buys it in the shop once
    // the island `shop` has been cleared (0: from the start); `cost` is the first level up.

    const geo = (a, b) => (l) => a * Math.pow(b / a, (l - 1) / 9);
    const lin = (a, b) => (l) => a + ((b - a) * (l - 1)) / 9;
    const r2 = (x) => Math.round(x * 100) / 100;

    const GEAR = {
        hook: {name: 'Chain Hook', kind: 'hook', desc: 'Flies at the nearest monster, reels it in, and Maw chomps', price: 0, cost: 50, shop: 0,
            stat: (l) => ({cd: geo(1.45, 0.62)(l), reach: lin(6.5, 10.5)(l), reel: lin(11, 19)(l), fly: lin(24, 32)(l), chomp: geo(40, 400)(l), count: l >= 10 ? 3 : l >= 5 ? 2 : 1})},
        cleaver: {name: 'Bone Cleaver', kind: 'weapon', desc: 'A wide swipe at the nearest monster', price: 0, cost: 40, shop: 0,
            stat: (l) => ({cd: geo(0.9, 0.5)(l), dmg: geo(15, 95)(l), range: lin(2.4, 3.8)(l), arc: lin(1.9, 2.7)(l)})},
        spit: {name: 'Acid Spit', kind: 'weapon', desc: 'A glob of acid at the nearest monster that splashes', price: 150, cost: 45, shop: 0,
            stat: (l) => ({cd: geo(1.25, 0.65)(l), dmg: geo(17, 110)(l), splash: lin(1.5, 2.8)(l), range: 11, count: l >= 6 ? 2 : 1})},
        boomerang: {name: 'Bone Boomerang', kind: 'weapon', desc: 'Thrown out and back, cutting through everything in its way', price: 400, cost: 50, shop: 1, drop: 'crabking',
            stat: (l) => ({cd: geo(1.7, 0.95)(l), dmg: geo(10, 65)(l), range: lin(7, 10.5)(l), count: l >= 8 ? 3 : l >= 4 ? 2 : 1})},
        thorns: {name: 'Thorn Ring', kind: 'weapon', desc: 'Thorns circle Maw and prick what comes close', price: 600, cost: 55, shop: 2, drop: 'mothermold',
            stat: (l) => ({count: 2 + Math.floor((l - 1) / 2), dmg: geo(10, 60)(l), orbit: lin(2.0, 2.9)(l), spin: lin(3.2, 4.6)(l), every: 0.7})},
        stink: {name: 'Stink Cloud', kind: 'weapon', desc: 'Leaves clouds that hurt and slow whatever walks through', price: 800, cost: 60, shop: 3, drop: 'dunebeetle',
            stat: (l) => ({cd: geo(2.6, 1.4)(l), dps: geo(10, 65)(l), radius: lin(2.0, 3.4)(l), life: lin(3, 5)(l)})},
        slam: {name: 'Belly Slam', kind: 'weapon', desc: 'A shockwave around Maw that knocks monsters back', price: 700, cost: 60, shop: 2, drop: 'emberboar',
            stat: (l) => ({cd: geo(3.2, 1.7)(l), dmg: geo(20, 130)(l), radius: lin(3.8, 6.5)(l), push: lin(1.2, 2.2)(l)})},
    };
    for (const g of Object.values(GEAR)) {
        g.levels = [null];
        for (let l = 1; l <= MAX_LEVEL; l++) {
            const s = g.stat(l);
            for (const k of Object.keys(s)) s[k] = r2(s[k]);
            g.levels.push(Object.freeze(s));
        }
        delete g.stat;
    }

    /** Coins to go from `level` to `level + 1`; level 0 is buying it. Null at the top. */
    function levelCost(id, level) {
        const g = GEAR[id];
        if (!g || level >= MAX_LEVEL) return null;
        if (level <= 0) return g.price;
        return Math.round((g.cost * Math.pow(1.85, level - 1)) / 5) * 5;
    }

    const gearStats = (id, level) => GEAR[id].levels[Math.max(1, Math.min(MAX_LEVEL, level | 0))];

    const GAIN_WORDS = {cd: 'faster', dmg: 'harder', chomp: 'harder chomp', reach: 'longer reach', reel: 'quicker reel', range: 'longer reach',
        arc: 'wider', splash: 'bigger splash', radius: 'bigger', orbit: 'wider', dps: 'harder', life: 'lasts longer', push: 'pushes further'};

    /** What `level` adds over the one before, in a few words, for a level-up button. */
    function gains(id, level) {
        const was = gearStats(id, level - 1), now = gearStats(id, level), out = [];
        if (now.count > (was.count || 0) && level > 1) out.push(id === 'hook' ? '+1 hook' : id === 'thorns' ? '+1 thorn' : '+1 throw');
        for (const [k, word] of Object.entries(GAIN_WORDS)) {
            if (!(k in now)) continue;
            if (k === 'cd' ? now[k] < was[k] : now[k] > was[k]) out.push(word);
        }
        return out.slice(0, 3).join(', ');
    }

    // --- islands -------------------------------------------------------------------------------
    //
    // `rate` is spawns a second at the start and at the boss; `horde` how often a pack walks
    // in from one side. Monsters get tougher through a run (up to `ramp` times health).

    const ISLANDS = [
        {id: 'mudflat', n: 1, name: 'Mudflat Shore', duration: 180, boss: 'crabking', drop: 'boomerang', kinds: ['slime', 'crab', 'beetle', 'boar'], weights: [4, 3, 2, 2],
            hpMul: 1, dmgMul: 0.8, coinMul: 1, rate: [0.35, 1.05], horde: 36, ramp: 1.5,
            palette: {ground: '#b59a6a', water: '#4f7f86', accent: '#6f8f3a'}, props: ['reeds', 'driftwood', 'puddle', 'rock']},
        {id: 'glowcap', n: 2, name: 'Glowcap Grove', duration: 195, boss: 'mothermold', drop: 'thorns', kinds: ['slime', 'shroom', 'bat'], weights: [3, 3, 3],
            hpMul: 4.2, dmgMul: 2, coinMul: 1.2, rate: [0.8, 2.7], horde: 28, ramp: 2.3,
            palette: {ground: '#2f3d2c', water: '#24425a', accent: '#7fe3c4'}, props: ['glowcap', 'mushroom', 'mossrock', 'stump']},
        {id: 'bone', n: 3, name: 'Bone Dunes', duration: 210, boss: 'dunebeetle', drop: 'stink', kinds: ['beetle', 'imp', 'crab'], weights: [3, 3, 3],
            hpMul: 9, dmgMul: 2.8, coinMul: 1.4, rate: [0.9, 2.9], horde: 26, ramp: 2.4,
            palette: {ground: '#e2d3a8', water: '#5a8fa0', accent: '#c96f3b'}, props: ['ribs', 'cactus', 'skull', 'dune']},
        {id: 'cinder', n: 4, name: 'Cinder Rocks', duration: 225, boss: 'emberboar', drop: 'slam', kinds: ['boar', 'imp', 'golem'], weights: [4, 4, 2],
            hpMul: 20, dmgMul: 3.6, coinMul: 1.6, rate: [0.9, 3.0], horde: 25, ramp: 2.5,
            palette: {ground: '#2a2422', water: '#3a2a2a', accent: '#ff6a2b'}, props: ['lavacrack', 'basalt', 'emberrock', 'deadtree']},
        {id: 'frost', n: 5, name: 'Frost Spire', duration: 240, boss: 'frostgolem', drop: null, kinds: ['bat', 'golem', 'wisp'], weights: [4, 2, 3],
            hpMul: 135, dmgMul: 7.5, coinMul: 1.8, rate: [1.0, 3.1], horde: 24, ramp: 2.6,
            palette: {ground: '#e8eef2', water: '#2d4f6e', accent: '#9fd8ff'}, props: ['pine', 'iceshard', 'snowrock', 'icicle']},
    ];

    // --- eating --------------------------------------------------------------------------------

    /** Food per stat from {kind: count}; a boss splits its food between its two stats. */
    function foodOf(eaten, out) {
        for (const s of STATS) out[s] = 0;
        if (!eaten) return out;
        for (const kind of Object.keys(eaten)) {
            const m = MONSTERS[kind], n = +eaten[kind] || 0;
            if (!m || n <= 0) continue;
            const f = n * m.food;
            if (m.feeds2) { out[m.feeds] += f / 2; out[m.feeds2] += f / 2; } else out[m.feeds] += f;
        }
        return out;
    }

    const bonusOf = (stat, food) => STAT_INFO[stat].rate * Math.sqrt(food);

    /** {monsterId: count} -> {statId: bonus}. Never capped; each bite is worth a little less. */
    function growth(eaten) {
        const food = foodOf(eaten, {}), out = {};
        for (const s of STATS) out[s] = Math.round(bonusOf(s, food[s]) * 10) / 10;
        return out;
    }

    // Each part grows from the food of its stats; three tiers.
    const PARTS = {
        belly: {stats: ['hp'], tiers: [12, 60, 200]},
        shell: {stats: ['armor'], tiers: [12, 60, 200]},
        tusks: {stats: ['damage'], tiers: [12, 60, 200]},
        wings: {stats: ['haste'], tiers: [12, 60, 200]},
        horns: {stats: ['speed'], tiers: [12, 60, 200]},
        tail: {stats: ['reach'], tiers: [12, 60, 200]},
        spikes: {stats: ['bulk'], tiers: [12, 60, 200]},
        glow: {stats: ['regen', 'luck'], tiers: [12, 60, 200]},
    };
    const PART_NAMES = Object.keys(PARTS);

    function tierOf(part, food) {
        const p = PARTS[part];
        let f = 0;
        for (let i = 0; i < p.stats.length; i++) f += food[p.stats[i]];
        let t = 0;
        while (t < 3 && f >= p.tiers[t]) t++;
        return t;
    }

    /** {monsterId: count} -> {part: tier 0..3}. */
    function mutations(eaten) {
        const food = foodOf(eaten, {}), out = {};
        for (const p of PART_NAMES) out[p] = tierOf(p, food);
        return out;
    }

    /** What a bonus set does to Maw: the numbers a run plays with. */
    function heroStats(eaten) {
        return derive(growth(eaten), {});
    }

    function derive(g, out) {
        out.maxHp = 100 + g.hp + g.bulk * 0.6;
        out.armor = g.armor / (g.armor + 60);          // share of each bite taken off
        out.dmg = 1 + g.damage / 100;
        out.cd = 100 / (100 + g.haste);
        out.speed = 5.2 * (1 + g.speed / 100);
        out.regen = 0.3 + g.regen;
        out.reach = 1 + g.reach / 100;
        out.size = 1 + g.bulk / 200;
        out.chomp = 1 + g.bulk / 100;
        out.crit = Math.min(0.6, 0.05 + g.luck / 250);
        out.coins = 1 + g.luck / 100;
        return out;
    }

    // --- the run -------------------------------------------------------------------------------

    // Buckets over the island, so an area only looks at the monsters near it.
    const CELL = 2, OFF = ISLAND_R + 6, GN = Math.ceil((OFF * 2) / CELL), MAXR = 1.2, BOSS_R = 3;
    const cellOf = (v) => { const c = ((v + OFF) / CELL) | 0; return c < 0 ? 0 : c >= GN ? GN - 1 : c; };

    const pickIsland = (i) => (typeof i === 'object' && i ? i : typeof i === 'string' ? ISLANDS.find((x) => x.id === i) : ISLANDS[i | 0]) || ISLANDS[0];
    const live = (m) => m.state !== 'dying' && m.state !== 'chomped';

    /**
     * One attempt at an island. opts: {island (index 0..4, id or object), loadout: {hook: lvl,
     * weapons: [{id, lvl}]}, eaten: {kind: n} from earlier runs, seed, owned: [gear ids] (a boss
     * drops its gear only when it is not owned yet), quiet}.
     */
    function Run(opts = {}) {
        const isl = this.island = pickIsland(opts.island);
        const lo = opts.loadout || {hook: 1, weapons: [{id: 'cleaver', lvl: 1}]};
        this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0;
        this.r = rng(hashSeed(`hooks:${isl.id}:${this.seed}`));
        this.quiet = !!opts.quiet;
        this.owned = opts.owned || [];
        this.time = 0;
        this.duration = isl.duration;
        this.bossDue = false;   // true once the boss is on the island
        this.boss = null;
        this.over = false;
        this.won = false;
        this.events = [];
        this.gained = {eaten: {}, coins: 0, drops: []};
        this.kills = 0;
        this.nextId = 1;

        // Food from before plus this run's, per stat; stats follow it as Maw eats.
        this.food = foodOf(opts.eaten, {});
        this.bonus = {};
        for (const s of STATS) this.bonus[s] = bonusOf(s, this.food[s]);
        this.parts = {};
        for (const p of PART_NAMES) this.parts[p] = tierOf(p, this.food);
        this.st = derive(this.bonus, {});
        const st = this.st;
        this.hero = {x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, angle: 0, hp: st.maxHp, maxHp: st.maxHp, radius: 0.85 * st.size, speed: st.speed, moving: false, size: st.size, hurtT: -9};

        this.hookLvl = Math.max(1, Math.min(MAX_LEVEL, (lo.hook | 0) || 1));
        this.hk = gearStats('hook', this.hookLvl);
        this.hooks = [];
        for (let i = 0; i < this.hk.count; i++) this.hooks.push({state: 'idle', x: 0, z: 0, px: 0, pz: 0, target: 0, m: null, cd: 0.3 + i * 0.25, travel: 0});

        this.weapons = [];
        const seen = {};
        for (const w of (lo.weapons || []).slice(0, SLOTS)) {
            if (!w || !GEAR[w.id] || GEAR[w.id].kind !== 'weapon' || seen[w.id]) continue;
            seen[w.id] = true;
            this.weapons.push({id: w.id, lvl: Math.max(1, Math.min(MAX_LEVEL, w.lvl | 0)), s: gearStats(w.id, w.lvl), cd: 0.5 + 0.2 * this.weapons.length});
        }

        this.monsters = [];
        this.pool = [];
        this.shots = [];
        this.shotPool = [];
        this.head = new Int32Array(GN * GN);
        this.next = new Int32Array(1024);
        this.found = [];
        this.found2 = [];
        this.spawnAcc = 0;
        this.hordeT = isl.horde * 0.6;
        this.thorns = 0;
        // Thorns orbit for the whole run.
        for (const w of this.weapons) if (w.id === 'thorns') {
            for (let k = 0; k < w.s.count; k++) { const s = this.addShot('thorn', 0, 0, 0); s.life = s.left = 1e9; s.k = k; s.r = 0.45; }
            this.thorns = w;
        }
    }

    // --- pools and buckets ---

    Run.prototype.addShot = function (kind, x, z, angle) {
        const s = this.shotPool.pop() || {id: 0, kind: '', x: 0, z: 0, px: 0, pz: 0, angle: 0, r: 0, t: 0, life: 0, left: 0, vx: 0, vz: 0, dmg: 0, phase: 0, k: 0, range: 0, splash: 0, tick: 0, ox: 0, oz: 0};
        s.id = this.nextId++; s.kind = kind; s.x = s.px = x; s.z = s.pz = z; s.angle = angle;
        s.r = 0; s.t = 0; s.vx = 0; s.vz = 0; s.life = s.left = 1; s.dmg = 0; s.phase = 0; s.k = 0; s.range = 0; s.splash = 0; s.tick = 0; s.ox = x; s.oz = z;
        this.shots.push(s);
        return s;
    };

    Run.prototype.index = function () {
        const head = this.head, ms = this.monsters;
        head.fill(-1);
        if (this.next.length < ms.length) this.next = new Int32Array(ms.length * 2);
        for (let i = 0; i < ms.length; i++) {
            const m = ms[i];
            if (m.boss) continue;    // bosses are checked on their own, they span many buckets
            const c = cellOf(m.z) * GN + cellOf(m.x);
            this.next[i] = head[c];
            head[c] = i;
        }
    };

    /** Living monsters touching the circle (x, z, r), into `out`. Includes the boss. */
    Run.prototype.near = function (x, z, r, out) {
        out.length = 0;
        const ms = this.monsters, head = this.head, next = this.next, reach = r + MAXR;
        const c0 = cellOf(x - reach), c1 = cellOf(x + reach), r0 = cellOf(z - reach), r1 = cellOf(z + reach);
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                for (let i = head[row * GN + col]; i !== -1; i = next[i]) {
                    const m = ms[i];
                    if (m.hp <= 0 || !live(m)) continue;
                    const dx = m.x - x, dz = m.z - z, rr = r + m.radius;
                    if (dx * dx + dz * dz <= rr * rr) out.push(m);
                }
            }
        }
        const b = this.boss;
        if (b && b.hp > 0 && live(b)) {
            const dx = b.x - x, dz = b.z - z, rr = r + b.radius;
            if (dx * dx + dz * dz <= rr * rr) out.push(b);
        }
        return out;
    };

    /** Nearest living monster within `range` of Maw; `free` skips hooked or targeted ones. */
    Run.prototype.nearest = function (range, free) {
        const h = this.hero, list = this.near(h.x, h.z, range, this.found);
        let best = null, bd = Infinity;
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (free && (m.hooked || m.state === 'hooked')) continue;
            const dx = m.x - h.x, dz = m.z - h.z, d = dx * dx + dz * dz - m.radius * m.radius;
            if (d < bd) { bd = d; best = m; }
        }
        return best;
    };

    // --- spawning ---

    Run.prototype.spawn = function (kind, x, z) {
        const def = MONSTERS[kind], isl = this.island;
        const m = this.pool.pop() || {id: 0, kind: '', def: null, x: 0, z: 0, px: 0, pz: 0, angle: 0, hp: 0, maxHp: 0, radius: 0, state: 'walk', t: 0,
            boss: false, fly: false, phase: 0, stun: 0, atk: 0, slowT: 0, boomT: 0, thornT: 0, hooked: 0, struck: false, mode: 0, dx: 0, dz: 0,
            dmg: 0, speed: 0, mt: null, sum: 0, hitT: -9, evT: -9, wob: 0, move: null};
        const p = Math.min(1, this.time / this.duration);
        m.id = this.nextId++; m.kind = kind; m.def = def;
        m.x = m.px = x; m.z = m.pz = z;
        m.angle = Math.atan2(-x, -z);
        m.boss = !!def.boss; m.fly = !!def.fly;
        m.hp = m.maxHp = def.boss ? def.hp : Math.round(def.hp * isl.hpMul * (1 + (isl.ramp - 1) * p * p));
        m.dmg = def.boss ? def.damage : def.damage * isl.dmgMul * (1 + 0.3 * p);
        m.speed = def.speed * (1 + 0.1 * p);
        m.radius = def.radius;
        m.state = 'walk'; m.t = 0; m.phase = def.boss ? 1 : 0;
        m.stun = 0; m.atk = 0.4 + this.r() * 1.6; m.slowT = 0; m.boomT = 0; m.thornT = 0; m.hooked = 0; m.struck = false;
        m.mode = 0; m.dx = 0; m.dz = 0; m.sum = def.summon ? def.summon.cd * 0.5 : 0; m.hitT = -9; m.evT = -9; m.wob = this.r() * TAU; m.move = null;
        if (def.boss) { m.mt = new Float64Array(def.moves.length); for (let i = 0; i < def.moves.length; i++) m.mt[i] = def.moves[i].cd * 0.5; }
        this.monsters.push(m);
        this.events.push({t: 'spawn', id: m.id, kind});
        return m;
    };

    /** A point on the shore, away from Maw. */
    Run.prototype.shore = function (a, out) {
        const R = ISLAND_R - 0.8;
        let x = Math.sin(a) * R, z = Math.cos(a) * R;
        const h = this.hero;
        if ((x - h.x) * (x - h.x) + (z - h.z) * (z - h.z) < 100) { x = -x; z = -z; }
        out.x = x; out.z = z;
        return out;
    };

    Run.prototype.pickKind = function () {
        const isl = this.island;
        let sum = 0;
        for (let i = 0; i < isl.weights.length; i++) sum += isl.weights[i];
        let x = this.r() * sum;
        for (let i = 0; i < isl.kinds.length; i++) { x -= isl.weights[i]; if (x < 0) return isl.kinds[i]; }
        return isl.kinds[0];
    };

    const SPOT = {x: 0, z: 0};
    Run.prototype.director = function () {
        const isl = this.island;
        let alive = 0;
        for (let i = 0; i < this.monsters.length; i++) if (live(this.monsters[i])) alive++;
        const p = Math.min(1, this.time / this.duration);
        let rate = isl.rate[0] + (isl.rate[1] - isl.rate[0]) * p;
        if (this.bossDue) rate *= 0.15;   // the boss brings its own
        this.spawnAcc += rate * TICK;
        while (this.spawnAcc >= 1) {
            this.spawnAcc -= 1;
            if (alive >= MAX_ALIVE) continue;
            this.shore(this.r() * TAU, SPOT);
            this.spawn(this.pickKind(), SPOT.x, SPOT.z);
            alive++;
        }
        // A pack of one kind walks in from one side now and then.
        this.hordeT -= TICK;
        if (this.hordeT <= 0 && !this.bossDue) {
            this.hordeT = isl.horde;
            const kind = this.pickKind(), n = Math.min(MAX_ALIVE - alive, Math.round(6 + 10 * p + this.r() * 4));
            const a0 = Math.atan2(-this.hero.x, -this.hero.z) + (this.r() - 0.5);
            for (let k = 0; k < n; k++) {
                const a = a0 + (k - n / 2) * 0.07, R = ISLAND_R - 0.8 - (k % 2) * 1.2;
                this.spawn(kind, Math.sin(a) * R, Math.cos(a) * R);
            }
        }
        if (!this.bossDue && this.time >= this.duration) {
            this.bossDue = true;
            const a = Math.atan2(-this.hero.x, -this.hero.z);
            const b = this.spawn(isl.boss, Math.sin(a) * (ISLAND_R - 3), Math.cos(a) * (ISLAND_R - 3));
            this.boss = b;
            this.events.push({t: 'boss', id: b.id, kind: b.kind});
        }
    };

    // --- damage ---

    Run.prototype.hurt = function (m, dmg, crit) {
        if (m.hp <= 0 || !live(m)) return;
        if (m.def.armor) dmg *= 1 - m.def.armor;
        m.hp -= dmg;
        m.hitT = this.time;
        // A number for every crit, else one per monster a tenth of a second: a crowd under
        // thorns and clouds would otherwise raise hundreds of events a tick.
        if (!this.quiet && (crit || this.time - m.evT >= 0.1)) {
            m.evT = this.time;
            this.events.push({t: 'hit', id: m.id, damage: Math.round(dmg), crit: !!crit});
        }
        // A monster on the hook is Maw's: weapons cannot take it away from her.
        if (m.state === 'hooked' && m.hp < 1) m.hp = 1;
        if (m.hp <= 0) this.kill(m);
    };

    /** Weapon damage with Maw's damage bonus and a crit roll. */
    Run.prototype.strike = function (m, base) {
        const crit = this.r() < this.st.crit;
        this.hurt(m, base * this.st.dmg * (crit ? 2 : 1), crit);
    };

    Run.prototype.pay = function (m) {
        const n = Math.max(1, Math.round(m.def.coins * (m.boss ? 1 : this.island.coinMul) * this.st.coins * (0.8 + 0.4 * this.r())));
        this.gained.coins += n;
        this.events.push({t: 'coin', x: m.x, z: m.z, n});
    };

    Run.prototype.kill = function (m) {
        m.hp = 0;
        // A boss falls where it stands, and Maw eats it there.
        if (m.boss) { m.state = 'dying'; m.t = 0; this.events.push({t: 'die', id: m.id, kind: m.kind}); this.eat(m); return; }
        m.state = 'dying'; m.t = 0;
        this.kills++;
        this.events.push({t: 'die', id: m.id, kind: m.kind});
        this.pay(m);
    };

    /** Swallowed: 'chomped' for a moment, then 'dying' while it goes down. */
    Run.prototype.eat = function (m) {
        m.hp = 0;
        if (!m.boss) { m.state = 'chomped'; m.t = 0; this.events.push({t: 'die', id: m.id, kind: m.kind}); }
        this.kills++;
        const g = this.gained.eaten;
        g[m.kind] = (g[m.kind] || 0) + 1;
        const def = m.def;
        if (def.feeds2) { this.feed(def.feeds, def.food / 2, m); this.feed(def.feeds2, def.food / 2, m); } else this.feed(def.feeds, def.food, m);
        this.pay(m);
        if (m.boss) this.win();
    };

    Run.prototype.feed = function (stat, food, m) {
        const was = this.bonus[stat];
        this.food[stat] += food;
        this.bonus[stat] = bonusOf(stat, this.food[stat]);
        this.events.push({t: 'eat', id: m.id, kind: m.kind, stat, amount: Math.round((this.bonus[stat] - was) * 100) / 100});
        const st = this.st, h = this.hero, oldMax = st.maxHp;
        derive(this.bonus, st);
        h.maxHp = st.maxHp; h.hp = Math.min(h.maxHp, h.hp + (st.maxHp - oldMax));
        h.speed = st.speed; h.size = st.size; h.radius = 0.85 * st.size;
        for (let i = 0; i < PART_NAMES.length; i++) {
            const p = PART_NAMES[i];
            if (PARTS[p].stats.indexOf(stat) < 0) continue;
            const t = tierOf(p, this.food);
            if (t > this.parts[p]) { this.parts[p] = t; this.events.push({t: 'mutate', part: p, tier: t}); }
        }
    };

    Run.prototype.win = function () {
        this.over = true;
        this.won = true;
        const d = this.island.drop;
        if (d && this.owned.indexOf(d) < 0) this.gained.drops.push(d);
        // The rest flee into the water: they go down without paying.
        for (const o of this.monsters) if (o !== this.boss && live(o)) { o.hp = 0; o.state = 'dying'; o.t = 0; this.events.push({t: 'die', id: o.id, kind: o.kind}); }
        this.events.push({t: 'clear'});
    };

    Run.prototype.hurtHero = function (dmg, m) {
        const h = this.hero;
        // A moment's grace after a bite, so a pack landing at once is not one huge hit.
        if (this.over || h.hp <= 0 || this.time - h.hurtT < GRACE) return;
        const n = dmg * (1 - this.st.armor);
        h.hp -= n;
        h.hurtT = this.time;
        this.events.push({t: 'hurt', damage: Math.round(n), id: m ? m.id : 0});
        if (h.hp <= 0) {
            h.hp = 0;
            this.over = true;
            this.won = false;
            this.events.push({t: 'dead'});
        }
    };

    // --- Maw ---

    Run.prototype.moveHero = function (input) {
        const h = this.hero;
        h.px = h.x; h.pz = h.z;
        let ix = input ? +input.x || 0 : 0, iz = input ? +input.z || 0 : 0;
        const len = Math.sqrt(ix * ix + iz * iz);
        if (len > 1) { ix /= len; iz /= len; }
        // A short ramp (about a tenth of a second to full pace, quicker to stop) gives Maw
        // weight without lag.
        const k = len > 0.05 ? ACCEL : DECEL;
        h.vx += (ix * h.speed - h.vx) * k;
        h.vz += (iz * h.speed - h.vz) * k;
        h.moving = h.vx * h.vx + h.vz * h.vz > 0.04;
        h.x += h.vx * TICK;
        h.z += h.vz * TICK;
        if (len > 0.05) h.angle = Math.atan2(ix, iz);
        // Only a boss is heavy enough to shove Maw.
        const b = this.boss;
        if (b && live(b)) {
            const dx = h.x - b.x, dz = h.z - b.z, d = Math.sqrt(dx * dx + dz * dz), min = h.radius + b.radius;
            if (d < min && d > 1e-6) { h.x = b.x + (dx / d) * min; h.z = b.z + (dz / d) * min; }
        }
        const lim = ISLAND_R - h.radius, d2 = h.x * h.x + h.z * h.z;
        if (d2 > lim * lim) { const d = Math.sqrt(d2); h.x *= lim / d; h.z *= lim / d; }
        if (h.hp > 0) h.hp = Math.min(h.maxHp, h.hp + this.st.regen * TICK);
    };

    // --- monsters ---

    Run.prototype.ai = function () {
        const h = this.hero, ms = this.monsters, n = ms.length, head = this.head, next = this.next;
        for (let i = 0; i < n; i++) {
            const m = ms[i];
            m.px = m.x; m.pz = m.z;
            m.t += TICK;
            if (m.state === 'chomped' && m.t >= 0.15) { m.state = 'dying'; m.t = 0; }
            if (m.state === 'dying' || m.state === 'chomped' || m.state === 'hooked') continue;
            if (m.boss) { this.bossAi(m); continue; }
            const def = m.def;
            let dx = h.x - m.x, dz = h.z - m.z;
            const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
            dx /= d; dz /= d;
            const touch = h.radius + m.radius + 0.35;
            m.atk -= TICK;
            if (m.stun > 0) { m.stun -= TICK; continue; }
            if (m.state === 'attack') {
                if (m.mode === 2) {
                    // A boar's charge: straight on, whatever Maw does.
                    m.x += m.dx * m.speed * 3.6 * TICK; m.z += m.dz * m.speed * 3.6 * TICK;
                    if (!m.struck && d < touch) { m.struck = true; this.hurtHero(m.dmg * 1.25, m); }
                    if (m.t > 0.75) { m.state = 'walk'; m.t = 0; m.mode = 0; m.atk = 2.5; }
                } else if (m.mode === 1) {
                    if (m.t >= def.windup) { m.mode = 2; m.t = 0; m.struck = false; }
                } else {
                    m.angle = Math.atan2(dx, dz);
                    if (!m.struck && m.t >= def.windup) {
                        m.struck = true;
                        if (d < touch + 0.5) this.hurtHero(m.dmg, m);
                    }
                    if (m.t >= def.windup + 0.5) { m.state = 'walk'; m.t = 0; m.atk = 0.6; }
                }
                this.clampIsland(m);
                continue;
            }
            if (d < touch && m.atk <= 0) {
                m.state = 'attack'; m.t = 0; m.struck = false; m.mode = 0;
                continue;
            }
            if (def.ai === 'charge' && m.atk <= 0 && d < 7 && d > 2.5) {
                m.state = 'attack'; m.t = 0; m.mode = 1; m.dx = dx; m.dz = dz; m.angle = Math.atan2(dx, dz);
                continue;
            }
            let v = m.speed * (m.slowT > this.time ? 0.55 : 1), mx = dx, mz = dz;
            const w = m.t * 2.4 + m.wob;
            if (def.ai === 'side') { const s = Math.sin(w) * 0.9; mx += -dz * s; mz += dx * s; }
            else if (def.ai === 'fly') { const s = Math.sin(w * 1.3) * 0.7; mx += -dz * s; mz += dx * s; }
            else if (def.ai === 'float') { const s = Math.sin(w * 0.7) * 1.1; mx += -dz * s; mz += dx * s; v *= 0.8 + 0.5 * Math.max(0, Math.sin(w * 0.5)); }
            else if (def.ai === 'dart') v *= Math.sin(w * 1.5) > -0.2 ? 1.25 : 0.35;
            const ml = Math.sqrt(mx * mx + mz * mz) || 1;
            // Stop at arm's length rather than walk into Maw.
            const go = Math.min(v * TICK, Math.max(0, d - touch + 0.2));
            m.x += (mx / ml) * go; m.z += (mz / ml) * go;
            m.angle = Math.atan2(mx, mz);
            // Shoulder to shoulder: push apart from neighbours on the same level.
            const c0 = cellOf(m.x - 2), c1 = cellOf(m.x + 2), r0 = cellOf(m.z - 2), r1 = cellOf(m.z + 2);
            for (let row = r0; row <= r1; row++) {
                for (let col = c0; col <= c1; col++) {
                    for (let j = head[row * GN + col]; j !== -1; j = next[j]) {
                        if (j === i) continue;
                        const o = ms[j];
                        if (o.fly !== m.fly || o.state === 'dying' || o.state === 'chomped') continue;
                        const ox = m.x - o.x, oz = m.z - o.z, rr = m.radius + o.radius, dd = ox * ox + oz * oz;
                        if (dd >= rr * rr || dd < 1e-8) continue;
                        const dl = Math.sqrt(dd), push = ((rr - dl) / dl) * 0.35;
                        m.x += ox * push; m.z += oz * push;
                    }
                }
            }
            this.clampIsland(m);
        }
    };

    Run.prototype.clampIsland = function (m) {
        const lim = ISLAND_R - m.radius * 0.5, d2 = m.x * m.x + m.z * m.z;
        if (d2 > lim * lim) { const d = Math.sqrt(d2); m.x *= lim / d; m.z *= lim / d; }
    };

    /** A boss walks at Maw and uses whichever of its moves is ready; it gets angrier by phase. */
    Run.prototype.bossAi = function (m) {
        const h = this.hero, def = m.def;
        const frac = m.hp / m.maxHp, phase = frac < 0.33 ? 3 : frac < 0.66 ? 2 : 1;
        m.phase = phase;
        const fury = 1 + 0.18 * (phase - 1);
        let dx = h.x - m.x, dz = h.z - m.z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
        dx /= d; dz /= d;
        for (let i = 0; i < m.mt.length; i++) m.mt[i] -= TICK * fury;
        // Minions from phase 2, more of them in phase 3.
        if (def.summon && phase >= 2) {
            m.sum -= TICK;
            if (m.sum <= 0) {
                const s = def.summon;
                m.sum = s.cd / fury;
                const n = s.n + (phase - 2) * 2;
                for (let k = 0; k < n && this.monsters.length < MAX_ALIVE + 30; k++) {
                    const a = this.r() * TAU, R = m.radius + 1.5;
                    let x = m.x + Math.sin(a) * R, z = m.z + Math.cos(a) * R;
                    const dd = Math.sqrt(x * x + z * z), lim = ISLAND_R - 1;
                    if (dd > lim) { x *= lim / dd; z *= lim / dd; }
                    this.spawn(s.kinds[k % s.kinds.length], x, z);
                }
            }
        }
        const mv = m.move;
        if (m.state === 'attack' && mv) {
            if (m.mode === 1) {
                m.angle = mv.kind === 'charge' ? m.angle : Math.atan2(dx, dz);
                if (m.t >= mv.windup) {
                    m.t = 0; m.struck = false;
                    if (mv.kind === 'charge') m.mode = 2;
                    else {
                        // Sweep and slam land at once, on whatever is in their circle.
                        const R = mv.kind === 'slam' ? mv.r : m.radius + mv.r;
                        if (d < R + h.radius) this.hurtHero(m.dmg * (mv.kind === 'slam' ? 1.3 : 1), m);
                        m.mode = 3;
                    }
                }
            } else if (m.mode === 2) {
                const v = mv.speed * fury * TICK;
                m.x += m.dx * v; m.z += m.dz * v;
                if (!m.struck && d < m.radius + h.radius + 0.4) { m.struck = true; this.hurtHero(m.dmg * 1.2, m); }
                this.clampIsland(m);
                if (m.t >= mv.time) { m.mode = 3; m.t = 0; }
            } else if (m.t >= 0.5) { m.state = 'walk'; m.t = 0; m.mode = 0; m.move = null; }
            return;
        }
        // Pick a ready move.
        for (let i = 0; i < def.moves.length; i++) {
            const mo = def.moves[i];
            if (m.mt[i] > 0 || (mo.phase && phase < mo.phase)) continue;
            const ok = mo.kind === 'sweep' ? d < m.radius + mo.r + h.radius - 0.3
                : mo.kind === 'slam' ? d < mo.r + 1
                    : d > 4;
            if (!ok) continue;
            m.mt[i] = mo.cd;
            m.move = mo; m.state = 'attack'; m.mode = 1; m.t = 0;
            m.dx = dx; m.dz = dz; m.angle = Math.atan2(dx, dz);
            return;
        }
        const go = Math.min(m.speed * fury * (m.slowT > this.time ? 0.75 : 1) * TICK, Math.max(0, d - (m.radius + h.radius + 0.3)));
        m.x += dx * go; m.z += dz * go;
        m.angle = Math.atan2(dx, dz);
        this.clampIsland(m);
    };

    // --- the hook ---

    Run.prototype.hookStep = function () {
        const h = this.hero, hk = this.hk, st = this.st;
        const reach = hk.reach * st.reach, chomp = hk.chomp * st.dmg * st.chomp;
        for (let i = 0; i < this.hooks.length; i++) {
            const k = this.hooks[i];
            k.px = k.x; k.pz = k.z;
            const m = k.m;
            if (k.state === 'idle') {
                k.x = h.x; k.z = h.z;
                k.cd -= TICK;
                if (k.cd > 0 || this.over) continue;
                const t = this.nearest(reach, true);
                if (!t) continue;
                k.state = 'out'; k.m = t; k.target = t.id; k.travel = 0;
                t.hooked++;
                h.angle = Math.atan2(t.x - h.x, t.z - h.z);
                this.events.push({t: 'hook', id: t.id, hook: i});
            } else if (k.state === 'out') {
                if (!m || m.id !== k.target || !live(m) || m.hp <= 0) { this.release(k); continue; }
                const dx = m.x - k.x, dz = m.z - k.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-6, v = hk.fly * TICK;
                k.travel += v;
                if (d <= v + m.radius * 0.6) {
                    k.x = m.x; k.z = m.z;
                    this.events.push({t: 'bite', id: m.id, hook: i});
                    if (m.boss) {
                        // Too big to reel: the hook tears a chunk out and comes back.
                        const crit = this.r() < st.crit;
                        this.hurt(m, chomp * 0.45 * (crit ? 2 : 1), crit);
                        this.release(k);
                    } else {
                        m.state = 'hooked'; m.t = 0;
                        k.state = 'reel';
                    }
                } else if (k.travel > reach * 1.8) this.release(k);
                else { k.x += (dx / d) * v; k.z += (dz / d) * v; }
            } else if (k.state === 'reel') {
                if (!m || m.id !== k.target || m.state !== 'hooked') { this.release(k); continue; }
                const dx = h.x - m.x, dz = h.z - m.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
                const mouth = h.radius + m.radius * 0.6;
                const v = (hk.reel / (0.5 + 0.5 * m.def.mass)) * TICK;
                if (d - v <= mouth) {
                    m.x = h.x - (dx / d) * mouth; m.z = h.z - (dz / d) * mouth;
                    k.x = m.x; k.z = m.z;
                    this.chomp(m, chomp);
                    m.hooked = 0;
                    k.m = null; k.target = 0; k.state = 'idle'; k.cd = hk.cd * st.cd;
                } else {
                    m.x += (dx / d) * v; m.z += (dz / d) * v;
                    m.angle = Math.atan2(dx, dz);
                    k.x = m.x; k.z = m.z;
                }
            } else {
                const dx = h.x - k.x, dz = h.z - k.z, d = Math.sqrt(dx * dx + dz * dz), v = hk.fly * 1.3 * TICK;
                if (d <= v) { k.x = h.x; k.z = h.z; k.state = 'idle'; k.cd = hk.cd * st.cd; }
                else { k.x += (dx / d) * v; k.z += (dz / d) * v; }
            }
        }
    };

    Run.prototype.release = function (k) {
        const m = k.m;
        if (m && m.id === k.target) {
            if (m.hooked > 0) m.hooked--;
            if (m.state === 'hooked') { m.state = 'walk'; m.t = 0; }
        }
        k.m = null; k.target = 0; k.state = 'back';
    };

    Run.prototype.chomp = function (m, dmg) {
        const h = this.hero, crit = this.r() < this.st.crit;
        const n = dmg * (crit ? 2 : 1);
        h.angle = Math.atan2(m.x - h.x, m.z - h.z);
        this.events.push({t: 'chomp', id: m.id, damage: Math.round(n), crit});
        m.hp -= n;
        m.hitT = this.time;
        if (m.hp <= 0) this.eat(m);
        else {
            // Spat out, dazed, a step back.
            m.state = 'walk'; m.t = 0; m.stun = 0.7;
            const dx = m.x - h.x, dz = m.z - h.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
            m.x += (dx / d) * 1.6; m.z += (dz / d) * 1.6;
            this.clampIsland(m);
        }
    };

    // --- weapons ---

    Run.prototype.fire = function () {
        const h = this.hero, st = this.st;
        for (let i = 0; i < this.weapons.length; i++) {
            const w = this.weapons[i], s = w.s;
            if (w.id === 'thorns') continue;
            w.cd -= TICK;
            if (w.cd > 0) continue;
            if (w.id === 'cleaver') {
                const range = h.radius + s.range * st.reach, t = this.nearest(range, true) || this.nearest(range, false);
                if (!t) continue;
                w.cd = s.cd * st.cd;
                const fx = t.x - h.x, fz = t.z - h.z, fl = Math.sqrt(fx * fx + fz * fz) || 1, cosHalf = Math.cos(s.arc / 2);
                this.events.push({t: 'swing', weapon: 'cleaver', angle: Math.atan2(fx, fz)});
                const list = this.near(h.x, h.z, range, this.found2);
                for (let j = 0; j < list.length; j++) {
                    const m = list[j], dx = m.x - h.x, dz = m.z - h.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
                    if (d > m.radius + 0.6 && (dx * fx + dz * fz) / (d * fl) < cosHalf) continue;
                    this.strike(m, s.dmg);
                }
            } else if (w.id === 'boomerang' || w.id === 'spit') {
                const range = s.range * st.reach, t = this.nearest(range, false);
                if (!t) continue;
                w.cd = s.cd * st.cd;
                const base = Math.atan2(t.x - h.x, t.z - h.z);
                this.events.push({t: 'throw', weapon: w.id, angle: base});
                for (let k = 0; k < s.count; k++) {
                    const a = base + (k - (s.count - 1) / 2) * (w.id === 'spit' ? 0.22 : 0.5);
                    const sh = this.addShot(w.id === 'spit' ? 'glob' : 'boomerang', h.x, h.z, a);
                    const v = w.id === 'spit' ? 15 : 14;
                    sh.vx = Math.sin(a) * v; sh.vz = Math.cos(a) * v;
                    sh.dmg = s.dmg; sh.range = range; sh.r = w.id === 'spit' ? 0.3 : 0.6 * st.reach;
                    sh.splash = (s.splash || 0) * st.reach;
                    sh.life = sh.left = w.id === 'spit' ? range / v + 0.15 : 3;
                }
            } else if (w.id === 'slam') {
                const R = s.radius * st.reach;
                if (!this.nearest(R - 0.5, false)) continue;
                w.cd = s.cd * st.cd;
                this.events.push({t: 'pulse', weapon: 'slam', angle: h.angle});
                const ring = this.addShot('shockwave', h.x, h.z, 0);
                ring.range = R; ring.life = ring.left = 0.4;
                const list = this.near(h.x, h.z, R, this.found2);
                for (let j = 0; j < list.length; j++) {
                    const m = list[j];
                    this.strike(m, s.dmg);
                    if (m.boss || m.state === 'hooked' || !live(m)) continue;
                    const dx = m.x - h.x, dz = m.z - h.z, d = Math.sqrt(dx * dx + dz * dz) || 1, push = s.push / m.def.mass;
                    m.x += (dx / d) * push; m.z += (dz / d) * push;
                    m.stun = Math.max(m.stun, 0.25);
                    this.clampIsland(m);
                }
            } else if (w.id === 'stink') {
                if (!this.nearest(8 * st.reach, false)) continue;
                w.cd = s.cd * st.cd;
                this.events.push({t: 'pulse', weapon: 'stink', angle: h.angle});
                const c = this.addShot('cloud', h.x, h.z, 0);
                c.r = s.radius * st.reach; c.life = c.left = s.life; c.dmg = s.dps;
            }
        }
    };

    Run.prototype.shotStep = function () {
        const h = this.hero, st = this.st, shots = this.shots, list = this.found2;
        const th = this.thorns;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            s.px = s.x; s.pz = s.z;
            s.t += TICK;
            s.left -= TICK;
            if (s.left <= 0) continue;
            if (s.kind === 'thorn') {
                const ts = th.s;
                const R = ts.orbit * st.reach, a = this.time * ts.spin + (s.k * TAU) / ts.count;
                s.x = h.x + Math.sin(a) * R; s.z = h.z + Math.cos(a) * R; s.angle = a + Math.PI / 2;
                this.near(s.x, s.z, 0.45, list);
                for (let j = 0; j < list.length; j++) {
                    const m = list[j];
                    if (m.thornT > this.time) continue;
                    m.thornT = this.time + ts.every / ts.count;
                    this.strike(m, ts.dmg);
                }
            } else if (s.kind === 'glob') {
                s.x += s.vx * TICK; s.z += s.vz * TICK;
                this.near(s.x, s.z, s.r, list);
                if (list.length) {
                    const first = list[0];
                    this.strike(first, s.dmg);
                    this.near(s.x, s.z, s.splash, list);
                    for (let j = 0; j < list.length; j++) if (list[j] !== first) this.strike(list[j], s.dmg * 0.6);
                    // It lingers a moment as a splash, so it can be drawn.
                    s.kind = 'splash'; s.r = s.splash; s.life = s.left = 0.3; s.t = 0;
                }
            } else if (s.kind === 'boomerang') {
                s.angle += 14 * TICK;
                if (s.phase === 0) {
                    s.x += s.vx * TICK; s.z += s.vz * TICK;
                    const dx = s.x - s.ox, dz = s.z - s.oz;
                    if (dx * dx + dz * dz >= s.range * s.range) s.phase = 1;
                } else {
                    const dx = h.x - s.x, dz = h.z - s.z, d = Math.sqrt(dx * dx + dz * dz), v = 16 * TICK;
                    if (d <= v + 0.3) { s.left = 0; continue; }
                    s.x += (dx / d) * v; s.z += (dz / d) * v;
                }
                this.near(s.x, s.z, s.r, list);
                for (let j = 0; j < list.length; j++) {
                    const m = list[j];
                    if (m.boomT > this.time) continue;
                    m.boomT = this.time + 0.3;
                    this.strike(m, s.dmg);
                }
            } else if (s.kind === 'shockwave') {
                s.r = s.range * Math.min(1, s.t / 0.3);
            } else if (s.kind === 'cloud') {
                s.tick -= TICK;
                if (s.tick > 0) continue;
                s.tick = 0.25;
                this.near(s.x, s.z, s.r, list);
                for (let j = 0; j < list.length; j++) {
                    const m = list[j];
                    m.slowT = this.time + 0.35;
                    this.strike(m, s.dmg * 0.25);
                }
            }
        }
        // Drop spent shots back in the pool, in place.
        let n = 0;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            if (s.left > 0) shots[n++] = s; else this.shotPool.push(s);
        }
        shots.length = n;
    };

    /** Clears out the monsters whose last animation has played. */
    Run.prototype.sweep = function () {
        const ms = this.monsters;
        let n = 0;
        for (let i = 0; i < ms.length; i++) {
            const m = ms[i];
            const gone = m.state === 'dying' && m.t > 0.7;
            if (!gone) { ms[n++] = m; continue; }
            if (m === this.boss) continue;
            m.move = null; m.mt = null;
            this.pool.push(m);
        }
        ms.length = n;
    };

    /** One TICK. input: {x, z} in [-1, 1], where Maw should walk. */
    Run.prototype.step = function (input) {
        // Read by the page right after each step, so one array serves every tick.
        this.events.length = 0;
        if (this.over) {
            // Keep the last animations going; nothing else moves.
            for (let i = 0; i < this.monsters.length; i++) {
                const m = this.monsters[i];
                m.px = m.x; m.pz = m.z; m.t += TICK;
                if (m.state === 'chomped' && m.t >= 0.15) { m.state = 'dying'; m.t = 0; }
            }
            for (let i = 0; i < this.hooks.length; i++) { const k = this.hooks[i]; k.px = k.x; k.pz = k.z; }
            this.hero.px = this.hero.x; this.hero.pz = this.hero.z;
            this.sweep();
            return;
        }
        this.time += TICK;
        this.moveHero(input);
        this.director();
        this.index();
        this.ai();
        // Maw fell to a bite this tick: nothing of hers acts any more (no eating, no win).
        if (this.over) { this.sweep(); return; }
        this.index();
        this.hookStep();
        this.fire();
        this.shotStep();
        this.sweep();
    };

    const api = {TICK, ISLAND_R, MAX_LEVEL, SLOTS, MAX_ALIVE, STATS, STAT_INFO, MONSTERS, GEAR, ISLANDS, PARTS,
        hashSeed, rng, growth, mutations, heroStats, levelCost, gearStats, gains, Run};
    root.HooksEngine = api;
    if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
