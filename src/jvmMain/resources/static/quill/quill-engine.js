/**
 * Quillby rules: critters, skills, gear, chapters, rooms, and one run through a chapter.
 *
 * A run steps at a fixed TICK and is seeded, so the bot in tools/quill-check.mjs plays the
 * same game the page draws. Nothing here knows about three.js or the DOM. The hot loops of
 * `step` allocate nothing: enemies, bullets, shots, pickups and events come from pools, and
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

    const TICK = 1 / 30, ROOM_W = 11, ROOM_H = 17, MAX_LEVEL = 10, ROOMS_PER_CHAPTER = 15, MAX_HERO_LEVEL = 40;
    const HW = ROOM_W / 2, HH = ROOM_H / 2, TAU = Math.PI * 2;
    // The gate is a gap this wide (half) in the middle of the top wall.
    const GATE_HALF = 1.5;
    const FLOOR = 0, ROCK = 1, HEDGE = 2, WATER = 3;
    // Body radius, and the smaller one bullets have to touch (bullet games forgive a little).
    const HERO_R = 0.42, HIT_R = 0.3;
    // Standing still this long fires the first volley; starting takes RAMP to full pace.
    const FIRST_SHOT = 0.12, RAMP = 0.067, HURT_INV = 0.7, WAKE = 0.9;
    const HERO_HP = 120, HERO_SPEED = 4.7, MAGNET = 1.5;

    // --- critters --------------------------------------------------------------------------
    //
    // Numbers are chapter 1's; a chapter scales health, damage and pace. `shot` is a
    // bullet's damage, `damage` the bite on contact. `phases` hold the moves an enemy cycles
    // through in order (so a player can learn them); a boss or mini boss moves to the next
    // phase as its health falls, and a phase's `bg` pattern fires on its own clock on top.
    //
    // A move: `p` the pattern, `windup` its tell in seconds, `cd` the pause after it, `b`
    // the bullet's look, `then` a pattern fired when it ends (a hop's landing, a charge's
    // crash), `sub` one fired every `sub.every` seconds while a spiral or stream runs.
    //   aim {n, arc}       n bullets fanned over arc, at Quillby
    //   ring {n, turn}     n all round, turned by `turn` each time
    //   spiral {arms, spin, every, time}   arms turning at spin rad/s for time seconds
    //   stream {n, every}  n aimed bullets one after another
    //   wall {n, spacing, gap}  a line across the way to Quillby with a gap of `gap` bullets
    //   lob {n, spread, time}   clods arcing onto Quillby's spot and around it; `split` rings
    //   dash {dist, speed} / charge {speed, time} / hop {dist, time} / burrow {time} / summon {kinds, n}

    // Bullet looks and radii.
    const BULLETS = {slime: 0.2, bubble: 0.22, web: 0.19, dust: 0.2, thorn: 0.15, spark: 0.13, sting: 0.15, clod: 0.75, orb: 0.27, shear: 0.22, moon: 0.24};

    const ENEMIES = {
        snail: {name: 'Slime Snail', desc: 'Crawls closer and spits a slime blob at you', hp: 30, speed: 0.85, damage: 12, shot: 10, radius: 0.42, coins: 1, xp: 2, cost: 2, ai: 'crawl', keep: 2.5,
            phases: [{moves: [{p: 'aim', b: 'slime', speed: 4.8, windup: 0.5, cd: 1.8}]}]},
        wasp: {name: 'Striped Wasp', desc: 'Hovers, then darts at you in a short dash', hp: 20, speed: 2.2, damage: 12, radius: 0.36, fly: true, coins: 1, xp: 2, cost: 2, ai: 'hover', keep: 3.5,
            phases: [{moves: [{p: 'dash', dist: 5.5, speed: 11, windup: 0.65, lock: 0.3, cd: 1.4}]}]},
        toad: {name: 'Puff Toad', desc: 'Hops, lands, and puffs a ring of bubbles', hp: 52, speed: 0, damage: 14, shot: 10, radius: 0.5, coins: 2, xp: 3, cost: 3, ai: 'still',
            phases: [{moves: [{p: 'hop', dist: 2.2, time: 0.5, windup: 0.4, cd: 1.7, then: {p: 'ring', b: 'bubble', n: 8, speed: 2.6, turn: 0.39}}]}]},
        spider: {name: 'Web Spider', desc: 'Keeps its distance and shoots three web balls', hp: 34, speed: 1.7, damage: 12, shot: 10, radius: 0.42, coins: 1, xp: 3, cost: 3, ai: 'kite', keep: 5,
            phases: [{moves: [{p: 'aim', b: 'web', n: 3, arc: 0.5, speed: 4.4, windup: 0.5, cd: 1.6}]}]},
        beetle: {name: 'Horn Beetle', desc: 'Lines up, then charges in a straight line', hp: 46, speed: 1.2, damage: 15, radius: 0.5, coins: 2, xp: 3, cost: 3, ai: 'chase',
            phases: [{moves: [{p: 'charge', speed: 10, time: 1.4, windup: 0.75, lock: 0.3, cd: 1.6, then: {p: 'ring', b: 'orb', n: 6, speed: 3}}]}]},
        moth: {name: 'Dusty Moth', desc: 'Flies over everything and spins out slow dust', hp: 30, speed: 1.1, damage: 10, shot: 9, radius: 0.42, fly: true, coins: 1, xp: 3, cost: 3, ai: 'hover', keep: 4.5,
            phases: [{moves: [{p: 'spiral', b: 'dust', arms: 2, spin: 2.4, every: 0.17, time: 2.2, speed: 2.6, windup: 0.5, cd: 2.4}]}]},
        mole: {name: 'Mud Mole', desc: 'Burrows, pops up near you and throws three clods', hp: 44, speed: 3.2, damage: 12, shot: 13, radius: 0.45, coins: 2, xp: 3, cost: 3, ai: 'still',
            phases: [{moves: [{p: 'burrow', time: 1.3, windup: 0.35, cd: 0}, {p: 'lob', b: 'clod', n: 3, spread: 1.2, time: 0.8, lead: 0.6, windup: 0.45, cd: 1.4}]}]},
        thistle: {name: 'Thistle', desc: 'Rooted to the spot; bursts thorns eight ways', hp: 40, speed: 0, damage: 10, shot: 10, radius: 0.45, coins: 1, xp: 2, cost: 2, ai: 'still',
            phases: [{moves: [{p: 'ring', b: 'thorn', n: 10, speed: 4.2, turn: 0.314, windup: 0.5, cd: 2.0}]}]},
        firefly: {name: 'Firefly', desc: 'Weaves in with its friends and flicks sparks', hp: 13, speed: 2.8, damage: 8, shot: 7, radius: 0.26, fly: true, coins: 1, xp: 1, cost: 3, group: 3, ai: 'weave', keep: 3.5,
            phases: [{moves: [{p: 'aim', b: 'spark', speed: 4.6, windup: 0.5, cd: 2.4}]}]},

        // Mini bosses: rooms 5 and 10. `base` is the critter it is a big version of.
        hornet: {name: 'Hornet Captain', desc: 'Dashes in, then fans out stings', mini: true, base: 'wasp', hp: 240, speed: 2.2, damage: 10, shot: 10, radius: 0.75, fly: true, coins: 12, xp: 14, ai: 'hover', keep: 5,
            phases: [
                {moves: [{p: 'dash', dist: 6, speed: 8.5, windup: 0.85, lock: 0.4, cd: 1.6}, {p: 'aim', b: 'sting', n: 3, arc: 0.8, speed: 4, windup: 0.6, cd: 1.6}]},
                {moves: [{p: 'dash', dist: 6, speed: 10.5, windup: 0.65, lock: 0.3, cd: 0.7, then: {p: 'ring', b: 'sting', n: 10, speed: 3.2}}, {p: 'stream', b: 'sting', n: 5, every: 0.16, speed: 5, windup: 0.55, cd: 1.3}]},
            ]},
        stagbeetle: {name: 'Stag Beetle', desc: 'Charges, and bursts where it crashes', mini: true, base: 'beetle', hp: 320, speed: 1.4, damage: 15, shot: 11, radius: 0.85, coins: 12, xp: 14, ai: 'chase', keep: 3,
            phases: [
                {moves: [{p: 'charge', speed: 9, time: 1.6, windup: 0.9, lock: 0.4, cd: 1.0, then: {p: 'ring', b: 'orb', n: 10, speed: 3.2}}, {p: 'aim', b: 'orb', n: 3, arc: 0.5, speed: 4.6, windup: 0.55, cd: 1.1}]},
                {moves: [{p: 'charge', speed: 10, time: 1.6, windup: 0.8, lock: 0.35, cd: 0.8, then: {p: 'ring', b: 'orb', n: 12, speed: 3.4}}, {p: 'wall', b: 'orb', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.6, cd: 0.8},
                    {p: 'aim', b: 'orb', n: 5, arc: 0.8, speed: 4.8, windup: 0.45, cd: 0.9}]},
            ]},
        bullfrog: {name: 'Bullfrog', desc: 'Big hops, big bubble rings', mini: true, base: 'toad', hp: 340, speed: 0, damage: 20, shot: 11, radius: 0.9, coins: 12, xp: 14, ai: 'still',
            phases: [
                {moves: [{p: 'hop', dist: 3, time: 0.6, windup: 0.5, cd: 0.9, then: {p: 'ring', b: 'bubble', n: 9, speed: 2.7}}, {p: 'aim', b: 'bubble', n: 3, arc: 0.6, speed: 4.4, windup: 0.5, cd: 1.1}]},
                {moves: [{p: 'hop', dist: 3, time: 0.6, windup: 0.45, cd: 0.7, then: {p: 'ring', b: 'bubble', n: 12, speed: 2.9}}, {p: 'stream', b: 'bubble', n: 5, every: 0.16, speed: 4.8, windup: 0.5, cd: 0.8},
                    {p: 'ring', b: 'bubble', n: 12, speed: 2.6, windup: 0.45, cd: 1.0}]},
            ]},
        glowfly: {name: 'Glow Queen', desc: 'Streams sparks and calls her fireflies', mini: true, base: 'firefly', hp: 300, speed: 1.6, damage: 14, shot: 9, radius: 0.7, fly: true, coins: 12, xp: 14, ai: 'hover', keep: 4.5,
            phases: [
                {moves: [{p: 'stream', b: 'spark', n: 6, every: 0.14, speed: 5, windup: 0.55, cd: 1.0}, {p: 'summon', kinds: ['firefly'], n: 3, windup: 0.6, cd: 1.2}]},
                {moves: [{p: 'spiral', b: 'spark', arms: 3, spin: 2.2, every: 0.15, time: 2.4, speed: 3.4, windup: 0.5, cd: 0.8}, {p: 'stream', b: 'spark', n: 7, every: 0.12, speed: 5.2, windup: 0.5, cd: 0.8},
                    {p: 'summon', kinds: ['firefly'], n: 3, windup: 0.6, cd: 1.0}]},
            ]},
        digger: {name: 'Big Digger', desc: 'Tunnels under you and rains clods', mini: true, base: 'mole', hp: 340, speed: 3.6, damage: 18, shot: 14, radius: 0.85, coins: 12, xp: 14, ai: 'still',
            phases: [
                {moves: [{p: 'burrow', time: 1.3, windup: 0.4, cd: 0}, {p: 'lob', b: 'clod', n: 4, spread: 1.7, time: 0.85, lead: 0.5, windup: 0.55, cd: 0.6}, {p: 'aim', b: 'orb', n: 5, arc: 1.0, speed: 4.4, windup: 0.5, cd: 1.1}]},
                {moves: [{p: 'burrow', time: 1.1, windup: 0.35, cd: 0}, {p: 'lob', b: 'clod', n: 3, spread: 1.7, time: 0.85, lead: 0.5, windup: 0.55, cd: 0.7, split: 5},
                    {p: 'ring', b: 'orb', n: 14, speed: 3.4, windup: 0.4, cd: 1.0}]},
            ]},
        lunamoth: {name: 'Luna Moth', desc: 'Wide dust spirals with aimed puffs inside', mini: true, base: 'moth', hp: 320, speed: 1.3, damage: 16, shot: 10, radius: 0.85, fly: true, coins: 12, xp: 14, ai: 'hover', keep: 4.5,
            phases: [
                {moves: [{p: 'spiral', b: 'dust', arms: 4, spin: 1.7, every: 0.2, time: 3, speed: 3, windup: 0.6, cd: 0.6, sub: {p: 'aim', b: 'dust', n: 3, arc: 0.5, speed: 5.2, every: 0.6}},
                    {p: 'ring', b: 'dust', n: 14, speed: 3.2, windup: 0.5, cd: 1.0}]},
                {moves: [{p: 'spiral', b: 'dust', arms: 5, spin: -1.9, every: 0.2, time: 3, speed: 2.9, windup: 0.55, cd: 0.6, sub: {p: 'aim', b: 'dust', n: 3, arc: 0.5, speed: 5, every: 0.75}},
                    {p: 'wall', b: 'dust', n: 13, spacing: 0.8, gap: 2, speed: 3.2, windup: 0.6, cd: 0.8}, {p: 'ring', b: 'dust', n: 16, speed: 3.2, windup: 0.5, cd: 1.0}]},
            ]},
        bramble: {name: 'Bramble Heart', desc: 'A rooted knot of thorns that never stops', mini: true, base: 'thistle', hp: 380, speed: 0, damage: 16, shot: 10, radius: 0.9, coins: 12, xp: 14, ai: 'still',
            phases: [
                {moves: [{p: 'ring', b: 'thorn', n: 14, speed: 4, turn: 0.22, windup: 0.5, cd: 0.6}, {p: 'stream', b: 'thorn', n: 8, every: 0.12, speed: 5.8, windup: 0.45, cd: 0.6}, {p: 'aim', b: 'thorn', n: 5, arc: 0.7, speed: 5.4, windup: 0.4, cd: 0.6}]},
                {moves: [{p: 'spiral', b: 'thorn', arms: 4, spin: 1.9, every: 0.15, time: 2.6, speed: 3.8, windup: 0.5, cd: 0.5, sub: {p: 'aim', b: 'thorn', n: 1, speed: 5.4, every: 0.5}},
                    {p: 'wall', b: 'thorn', n: 13, spacing: 0.8, gap: 2, speed: 3.6, windup: 0.55, cd: 0.6}, {p: 'ring', b: 'thorn', n: 18, speed: 4, turn: 0.18, windup: 0.45, cd: 0.9}]},
            ]},
        weaver: {name: 'Weaver', desc: 'Sends web walls with a gap; find it', mini: true, base: 'spider', hp: 320, speed: 1.6, damage: 16, shot: 10, radius: 0.85, coins: 12, xp: 14, ai: 'kite', keep: 5.5,
            phases: [
                {moves: [{p: 'wall', b: 'web', n: 13, spacing: 0.8, gap: 2, speed: 3.2, windup: 0.6, cd: 0.7}, {p: 'aim', b: 'web', n: 5, arc: 1.0, speed: 4.6, windup: 0.5, cd: 0.9}]},
                {moves: [{p: 'wall', b: 'web', n: 13, spacing: 0.8, gap: 2, speed: 3.3, windup: 0.55, cd: 0.6}, {p: 'spiral', b: 'web', arms: 3, spin: 2, every: 0.18, time: 2.2, speed: 2.9, windup: 0.5, cd: 0.6},
                    {p: 'summon', kinds: ['spider'], n: 2, windup: 0.6, cd: 1.0}]},
            ]},

        // Chapter bosses: room 15. They grow angrier at two thirds and one third of their health.
        snailqueen: {name: 'Snail Queen', desc: 'Slime fans, rings and a slow spiral', boss: true, hp: 2800, speed: 0.8, damage: 22, shot: 12, radius: 1.3, coins: 40, xp: 30, ai: 'boss', keep: 4.5,
            phases: [
                {moves: [{p: 'aim', b: 'slime', n: 5, arc: 0.8, speed: 4.8, windup: 0.55, cd: 0.6}, {p: 'ring', b: 'slime', n: 18, speed: 3.6, windup: 0.6, cd: 0.6},
                    {p: 'stream', b: 'slime', n: 6, every: 0.13, speed: 5.4, windup: 0.5, cd: 0.8}]},
                {moves: [{p: 'spiral', b: 'slime', arms: 4, spin: 1.5, every: 0.14, time: 3, speed: 3.3, windup: 0.55, cd: 0.6, sub: {p: 'aim', b: 'slime', n: 3, arc: 0.4, speed: 5, every: 0.8}},
                    {p: 'aim', b: 'slime', n: 7, arc: 1.2, speed: 4.8, windup: 0.5, cd: 0.6}, {p: 'ring', b: 'slime', n: 20, speed: 3.6, windup: 0.55, cd: 0.8}]},
                {moves: [{p: 'summon', kinds: ['snail'], n: 2, windup: 0.6, cd: 0.3}, {p: 'spiral', b: 'slime', arms: 4, spin: -1.6, every: 0.14, time: 3, speed: 3.3, windup: 0.5, cd: 0.5, sub: {p: 'aim', b: 'slime', n: 3, arc: 0.4, speed: 5, every: 0.75}},
                    {p: 'wall', b: 'slime', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.5, cd: 0.5}, {p: 'ring', b: 'slime', n: 20, speed: 3.6, windup: 0.5, cd: 0.8}]},
            ]},
        toadking: {name: 'Toad King', desc: 'Leaps across the room; every landing rings', boss: true, hp: 1900, speed: 0, damage: 24, shot: 12, radius: 1.4, coins: 40, xp: 30, ai: 'still',
            phases: [
                {moves: [{p: 'hop', dist: 3.5, time: 0.7, windup: 0.55, cd: 0.8, then: {p: 'ring', b: 'bubble', n: 10, speed: 2.7}}, {p: 'aim', b: 'bubble', n: 3, arc: 0.6, speed: 4.4, windup: 0.5, cd: 1.0}]},
                {moves: [{p: 'hop', dist: 3.5, time: 0.7, windup: 0.5, cd: 0.6, then: {p: 'ring', b: 'bubble', n: 12, speed: 2.8}}, {p: 'wall', b: 'bubble', n: 13, spacing: 0.8, gap: 2, speed: 3.2, windup: 0.55, cd: 0.6},
                    {p: 'stream', b: 'bubble', n: 6, every: 0.15, speed: 4.8, windup: 0.5, cd: 0.9}]},
                {moves: [{p: 'hop', dist: 4, time: 0.7, windup: 0.5, cd: 0.6, then: {p: 'ring', b: 'bubble', n: 12, speed: 2.8}}, {p: 'summon', kinds: ['toad'], n: 2, windup: 0.55, cd: 0.4},
                    {p: 'spiral', b: 'bubble', arms: 3, spin: 1.8, every: 0.17, time: 2.6, speed: 3, windup: 0.5, cd: 0.6, sub: {p: 'aim', b: 'bubble', n: 3, arc: 0.4, speed: 4.6, every: 1.0}},
                    {p: 'wall', b: 'bubble', n: 13, spacing: 0.8, gap: 2, speed: 3.3, windup: 0.5, cd: 0.8}]},
            ]},
        spidermatron: {name: 'Spider Matron', desc: 'Web walls, spirals and her brood', boss: true, hp: 1900, speed: 1.6, damage: 24, shot: 12, radius: 1.4, coins: 40, xp: 30, ai: 'boss', keep: 6,
            phases: [
                {moves: [{p: 'wall', b: 'web', n: 13, spacing: 0.8, gap: 2, speed: 3.3, windup: 0.6, cd: 0.6}, {p: 'aim', b: 'web', n: 5, arc: 0.9, speed: 4.8, windup: 0.5, cd: 0.8},
                    {p: 'stream', b: 'web', n: 5, every: 0.15, speed: 5.2, windup: 0.45, cd: 0.8}]},
                {moves: [{p: 'wall', b: 'web', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.55, cd: 0.5}, {p: 'spiral', b: 'web', arms: 3, spin: 1.9, every: 0.15, time: 2.8, speed: 3.3, windup: 0.5, cd: 0.6, sub: {p: 'aim', b: 'web', n: 1, speed: 5, every: 0.6}},
                    {p: 'aim', b: 'web', n: 7, arc: 1.2, speed: 4.8, windup: 0.5, cd: 0.8}]},
                {moves: [{p: 'summon', kinds: ['spider'], n: 2, windup: 0.6, cd: 0.4}, {p: 'wall', b: 'web', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.5, cd: 0.5},
                    {p: 'spiral', b: 'web', arms: 3, spin: -2, every: 0.16, time: 2.8, speed: 3.3, windup: 0.5, cd: 0.6, sub: {p: 'aim', b: 'web', n: 3, arc: 0.5, speed: 4.8, every: 0.9}}]},
            ]},
        mantis: {name: 'Gardener Mantis', desc: 'Lunges with her shears and cuts crescents', boss: true, hp: 1900, speed: 2, damage: 20, shot: 13, radius: 1.3, coins: 40, xp: 30, ai: 'boss', keep: 5,
            phases: [
                {moves: [{p: 'dash', dist: 6, speed: 9, windup: 0.85, lock: 0.35, cd: 0.9}, {p: 'aim', b: 'shear', n: 3, arc: 0.7, speed: 3.8, windup: 0.7, cd: 1.1}]},
                {moves: [{p: 'dash', dist: 6, speed: 9.5, windup: 0.8, lock: 0.35, cd: 0.8, then: {p: 'ring', b: 'shear', n: 8, speed: 3}},
                    {p: 'spiral', b: 'shear', arms: 4, spin: 2.1, every: 0.17, time: 2.4, speed: 3.2, windup: 0.5, cd: 0.6}, {p: 'aim', b: 'shear', n: 9, arc: 1.8, speed: 4.4, windup: 0.5, cd: 0.9}]},
                {moves: [{p: 'dash', dist: 7, speed: 10, windup: 0.75, lock: 0.35, cd: 0.6, then: {p: 'ring', b: 'shear', n: 10, speed: 3}}, {p: 'wall', b: 'shear', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.55, cd: 0.5},
                    {p: 'aim', b: 'shear', n: 9, arc: 1.8, speed: 4.4, windup: 0.5, cd: 0.6}, {p: 'aim', b: 'shear', n: 8, arc: 1.6, speed: 4, windup: 0.4, cd: 0.9}]},
            ]},
        mothlord: {name: 'Moth Lord', desc: 'Spirals inside spirals under the moon', boss: true, hp: 1900, speed: 1.4, damage: 26, shot: 13, radius: 1.5, coins: 40, xp: 30, fly: true, ai: 'boss', keep: 5.5,
            phases: [
                {moves: [{p: 'spiral', b: 'moon', arms: 5, spin: 1.6, every: 0.15, time: 3, speed: 3.3, windup: 0.6, cd: 0.5, sub: {p: 'aim', b: 'moon', n: 3, arc: 0.4, speed: 5.2, every: 0.7}},
                    {p: 'aim', b: 'moon', n: 5, arc: 0.8, speed: 5, windup: 0.5, cd: 0.8}]},
                {moves: [{p: 'spiral', b: 'moon', arms: 4, spin: 2, every: 0.15, time: 2.6, speed: 3.3, windup: 0.5, cd: 0.4, sub: {p: 'aim', b: 'moon', n: 1, speed: 5.2, every: 0.5}},
                    {p: 'ring', b: 'moon', n: 22, speed: 3.5, windup: 0.55, cd: 0.6}, {p: 'stream', b: 'moon', n: 8, every: 0.12, speed: 5.6, windup: 0.45, cd: 0.8}],
                    bg: {p: 'ring', b: 'moon', n: 8, speed: 2.6, every: 3}},
                {moves: [{p: 'summon', kinds: ['moth'], n: 2, windup: 0.6, cd: 0.4}, {p: 'spiral', b: 'moon', arms: 5, spin: -1.5, every: 0.18, time: 3, speed: 3.2, windup: 0.5, cd: 0.4},
                    {p: 'wall', b: 'moon', n: 13, spacing: 0.8, gap: 2, speed: 3.4, windup: 0.5, cd: 0.5}, {p: 'stream', b: 'moon', n: 8, every: 0.12, speed: 5.6, windup: 0.4, cd: 0.8}],
                    bg: {p: 'ring', b: 'moon', n: 8, speed: 2.4, every: 2.8}},
            ]},
    };
    for (const id of Object.keys(ENEMIES)) {
        const e = ENEMIES[id];
        e.id = id;
        e.attack = e.phases[0].moves[0];
    }

    // --- skills ----------------------------------------------------------------------------
    //
    // `w` is how often a skill is offered relative to the others.

    const SKILLS = {
        front: {name: 'Front Quill', desc: 'One more quill side by side', max: 3, kind: 'shot', w: 10},
        multi: {name: 'Double Shot', desc: 'One more volley right after, a little weaker each', max: 3, kind: 'shot', w: 10},
        diagonal: {name: 'Diagonal Quills', desc: 'Two more quills at an angle', max: 2, kind: 'shot', w: 9},
        side: {name: 'Side Quills', desc: 'Two more quills to the sides', max: 2, kind: 'shot', w: 7},
        rear: {name: 'Rear Quill', desc: 'One more quill backwards', max: 2, kind: 'shot', w: 6},
        pierce: {name: 'Piercing', desc: 'Quills go through enemies', max: 1, kind: 'shot', w: 8},
        ricochet: {name: 'Ricochet', desc: 'Quills bounce on to the next enemy', max: 3, kind: 'shot', w: 8},
        bounce: {name: 'Wall Bounce', desc: 'Quills bounce off walls and rocks', max: 2, kind: 'shot', w: 6},
        fire: {name: 'Fire Quills', desc: 'Hits set enemies burning', max: 2, kind: 'element', w: 7},
        frost: {name: 'Frost Quills', desc: 'Hits slow enemies and their attacks', max: 2, kind: 'element', w: 7},
        poison: {name: 'Poison Quills', desc: 'Poison stacks with every hit', max: 2, kind: 'element', w: 7},
        bolt: {name: 'Bolt Quills', desc: 'Hits jump to enemies close by', max: 2, kind: 'element', w: 7},
        power: {name: 'Power', desc: 'More damage', max: 5, kind: 'stat', w: 10},
        rapid: {name: 'Rapid Fire', desc: 'Shoots faster', max: 4, kind: 'stat', w: 10},
        crit: {name: 'Sharp Eye', desc: 'More and bigger crits', max: 3, kind: 'stat', w: 8},
        vigor: {name: 'Vigor', desc: 'More health, and heals some now', max: 4, kind: 'stat', w: 9},
        swift: {name: 'Swift Feet', desc: 'Runs faster', max: 2, kind: 'stat', w: 6},
        dodge: {name: 'Nimble', desc: 'A chance to dodge any hit', max: 3, kind: 'stat', w: 6},
        leaves: {name: 'Leaf Guard', desc: 'Two leaves circle you and cut what they touch', max: 2, kind: 'orbit', w: 7},
        buddy: {name: 'Bird Buddy', desc: 'A little bird that shoots too, even while you run', max: 2, kind: 'buddy', w: 7},
        thirst: {name: 'Hearty Snack', desc: 'Every kill heals a little', max: 2, kind: 'guard', w: 7},
        shield: {name: 'Acorn Shield', desc: 'Blocks one hit every few seconds', max: 3, kind: 'guard', w: 6},
        rage: {name: 'Brave Heart', desc: 'More damage the lower your health', max: 2, kind: 'guard', w: 5},
        magnet: {name: 'Magnet Nose', desc: 'Sparks and coins fly to you from further', max: 1, kind: 'stat', w: 4},
    };
    const SKILL_IDS = Object.keys(SKILLS);
    for (const id of SKILL_IDS) SKILLS[id].id = id;
    const ELEMENTS = ['fire', 'frost', 'poison', 'bolt'];
    const EL_FIRE = 1, EL_FROST = 2, EL_POISON = 4, EL_BOLT = 8;

    // --- gear ------------------------------------------------------------------------------
    //
    // `levels[l]` (1..10) holds what a piece does at level l. `price` buys it in the shop
    // once `shop` chapters are cleared (-1: never sold, a chapter boss drops it on its first
    // defeat, `drop` names that boss); `cost` is the first level up.

    const geo = (a, b) => (l) => a * Math.pow(b / a, (l - 1) / 9);
    const lin = (a, b) => (l) => a + ((b - a) * (l - 1)) / 9;
    const r3 = (x) => Math.round(x * 1000) / 1000;

    const GEAR = {
        quills: {name: 'Quill Shot', slot: 'weapon', desc: 'Fast straight quills', price: 0, cost: 40, shop: 0, start: true,
            stat: (l) => ({dmg: geo(10, 46)(l), interval: geo(0.55, 0.42)(l)})},
        burr: {name: 'Burr Spread', slot: 'weapon', desc: 'Three burrs in a fan, a little less damage each', price: 0, cost: 50, shop: -1, drop: 'snailqueen',
            stat: (l) => ({dmg: geo(4.6, 21.5)(l), interval: geo(0.55, 0.42)(l), spread: 0.24})},
        acorn: {name: 'Acorn Cannon', slot: 'weapon', desc: 'A slow heavy acorn that splashes', price: 900, cost: 60, shop: 2,
            stat: (l) => ({dmg: geo(15, 70)(l), interval: geo(0.85, 0.66)(l), splash: lin(1.2, 1.9)(l)})},
        leaf: {name: 'Boomer Leaf', slot: 'weapon', desc: 'A leaf that cuts through everything and comes back', price: 0, cost: 60, shop: -1, drop: 'spidermatron',
            stat: (l) => ({dmg: geo(6.4, 30)(l), interval: geo(0.62, 0.48)(l), range: lin(5.5, 7.5)(l)})},
        moss: {name: 'Moss Coat', slot: 'armor', desc: 'More health', price: 0, cost: 35, shop: 0, start: true,
            stat: (l) => ({hp: geo(20, 200)(l)})},
        bark: {name: 'Bark Plate', slot: 'armor', desc: 'Every hit hurts less', price: 400, cost: 50, shop: 1,
            stat: (l) => ({hp: lin(10, 80)(l), armor: lin(0.1, 0.32)(l)})},
        petal: {name: 'Petal Cloak', slot: 'armor', desc: 'A chance to dodge any hit', price: 0, cost: 55, shop: -1, drop: 'mantis',
            stat: (l) => ({hp: lin(10, 80)(l), dodge: lin(0.08, 0.24)(l)})},
        ember: {name: 'Ember Ring', slot: 'ring', desc: 'More damage', price: 150, cost: 40, shop: 0,
            stat: (l) => ({dmg: lin(0.1, 0.55)(l)})},
        dew: {name: 'Dew Ring', slot: 'ring', desc: 'Shoots faster', price: 150, cost: 40, shop: 0,
            stat: (l) => ({rate: lin(0.1, 0.45)(l)})},
        stone: {name: 'Stone Ring', slot: 'ring', desc: 'More health', price: 300, cost: 45, shop: 1,
            stat: (l) => ({hp: geo(22, 160)(l)})},
        clover: {name: 'Clover Ring', slot: 'ring', desc: 'More crits, and bigger ones', price: 700, cost: 55, shop: 3,
            stat: (l) => ({crit: lin(0.08, 0.24)(l), critDmg: lin(0.3, 1.0)(l)})},
        sparrow: {name: 'Sparrow', slot: 'buddy', desc: 'Shoots with you, even while you run', price: 0, cost: 50, shop: -1, drop: 'toadking',
            stat: (l) => ({dmg: geo(6, 38)(l), interval: geo(0.85, 0.5)(l)})},
        ladybug: {name: 'Ladybug', slot: 'buddy', desc: 'Heals you slowly', price: 600, cost: 50, shop: 2,
            stat: (l) => ({heal: lin(0.5, 2.2)(l)})},
        bee: {name: 'Bumblebee', slot: 'buddy', desc: 'Stings whatever comes close', price: 0, cost: 55, shop: -1, drop: 'mothlord',
            stat: (l) => ({dmg: geo(8, 50)(l), reach: lin(3, 4.5)(l)})},
    };
    for (const id of Object.keys(GEAR)) {
        const g = GEAR[id];
        g.id = id;
        g.drop = g.drop || null;
        g.levels = [null];
        for (let l = 1; l <= MAX_LEVEL; l++) {
            const s = g.stat(l);
            for (const k of Object.keys(s)) s[k] = r3(s[k]);
            g.levels.push(Object.freeze(s));
        }
        delete g.stat;
    }

    /** Coins to go from `level` to `level + 1`; level 0 is buying it. Null at the top. */
    function levelCost(id, level) {
        const g = GEAR[id];
        if (!g || level >= MAX_LEVEL) return null;
        if (level <= 0) return g.price;
        return Math.round((g.cost * Math.pow(1.45, level - 1)) / 5) * 5;
    }

    const gearStats = (id, level) => GEAR[id].levels[Math.max(1, Math.min(MAX_LEVEL, level | 0))];

    const GAIN_WORDS = {dmg: 'harder', interval: 'faster', hp: 'more health', armor: 'tougher', dodge: 'nimbler', rate: 'faster',
        crit: 'more crits', critDmg: 'bigger crits', splash: 'bigger splash', range: 'flies further', heal: 'heals more', reach: 'reaches further'};

    /** What `level` adds over the one before, in a few words, for a level-up button. */
    function gains(id, level) {
        if (level < 2) return '';
        const was = gearStats(id, level - 1), now = gearStats(id, level), out = [];
        for (const k of Object.keys(GAIN_WORDS)) {
            if (!(k in now)) continue;
            if (k === 'interval' ? now[k] < was[k] : now[k] > was[k]) out.push(GAIN_WORDS[k]);
        }
        return out.slice(0, 3).join(', ');
    }

    const pct = (x) => `${Math.round(x * 100)}%`;
    /** What a piece does at `level`, in a few words, for the gear screen. */
    function gearText(id, level) {
        const g = GEAR[id];
        if (!g) return '';
        const s = gearStats(id, level);
        switch (id) {
            case 'quills': return `${Math.round(s.dmg)} damage, ${(1 / s.interval).toFixed(1)} shots a second`;
            case 'burr': return `3 burrs of ${Math.round(s.dmg)} damage, ${(1 / s.interval).toFixed(1)} shots a second`;
            case 'acorn': return `${Math.round(s.dmg)} damage, ${s.splash.toFixed(1)} m splash, ${(1 / s.interval).toFixed(1)} shots a second`;
            case 'leaf': return `${Math.round(s.dmg)} damage there and back, ${s.range.toFixed(1)} m out`;
            case 'moss': case 'stone': return `+${Math.round(s.hp)} health`;
            case 'bark': return `+${Math.round(s.hp)} health, hits ${pct(s.armor)} softer`;
            case 'petal': return `+${Math.round(s.hp)} health, ${pct(s.dodge)} dodge`;
            case 'ember': return `+${pct(s.dmg)} damage`;
            case 'dew': return `+${pct(s.rate)} fire rate`;
            case 'clover': return `+${pct(s.crit)} crit chance, +${pct(s.critDmg)} crit damage`;
            case 'sparrow': return `${Math.round(s.dmg)} damage, ${(1 / s.interval).toFixed(1)} shots a second`;
            case 'ladybug': return `heals ${s.heal.toFixed(1)} health a second`;
            case 'bee': return `${Math.round(s.dmg)} damage a sting, ${s.reach.toFixed(1)} m around you`;
        }
        return g.desc;
    }
    const START_LOADOUT = {weapon: {id: 'quills', lvl: 1}, armor: {id: 'moss', lvl: 1}, rings: [], buddy: null};

    function normLoadout(lo) {
        lo = lo || START_LOADOUT;
        const piece = (p, slot) => (p && GEAR[p.id] && GEAR[p.id].slot === slot ? {id: p.id, lvl: Math.max(1, Math.min(MAX_LEVEL, p.lvl | 0 || 1))} : null);
        const rings = [];
        for (const r of (lo.rings || [])) {
            const p = piece(r, 'ring');
            if (p && rings.length < 2 && !rings.some((x) => x.id === p.id)) rings.push(p);
        }
        return {weapon: piece(lo.weapon, 'weapon') || {id: 'quills', lvl: 1}, armor: piece(lo.armor, 'armor'), rings, buddy: piece(lo.buddy, 'buddy')};
    }

    /**
     * What a loadout gives Quillby before any skill: the numbers a run starts from.
     * {maxHp, dmg (per quill), interval (s between volleys), crit, critMul, speed, armor (share
     * of each hit taken off), dodge, weapon, weaponLvl, buddy, buddyLvl, dps (rough, for display)}
     */
    function heroStats(loadout) {
        const lo = normLoadout(loadout);
        const w = gearStats(lo.weapon.id, lo.weapon.lvl);
        const out = {maxHp: HERO_HP, dmg: w.dmg, interval: w.interval, crit: 0.05, critMul: 1.8, speed: HERO_SPEED, armor: 0, dodge: 0,
            weapon: lo.weapon.id, weaponLvl: lo.weapon.lvl, buddy: lo.buddy ? lo.buddy.id : null, buddyLvl: lo.buddy ? lo.buddy.lvl : 0, dps: 0};
        if (lo.armor) {
            const a = gearStats(lo.armor.id, lo.armor.lvl);
            out.maxHp += a.hp || 0;
            out.armor = a.armor || 0;
            out.dodge = a.dodge || 0;
        }
        let dmgMul = 1, rate = 1;
        for (const r of lo.rings) {
            const s = gearStats(r.id, r.lvl);
            if (s.dmg) dmgMul += s.dmg;
            if (s.rate) rate += s.rate;
            if (s.hp) out.maxHp += s.hp;
            if (s.crit) { out.crit += s.crit; out.critMul += s.critDmg; }
        }
        out.dmg *= dmgMul;
        out.interval /= rate;
        out.maxHp = Math.round(out.maxHp);
        const per = lo.weapon.id === 'burr' ? 2 : lo.weapon.id === 'acorn' ? 1.3 : 1;
        out.dps = Math.round((out.dmg * per * (1 + out.crit * (out.critMul - 1))) / out.interval);
        return out;
    }

    // --- chapters --------------------------------------------------------------------------
    //
    // `budget` is how much enemy a fight room holds, from the first room to the last (an
    // enemy's `cost`); `ramp` how much more health the last rooms' enemies have. `mix` is how
    // likely a room's obstacle is rock, hedge or water. `props`: the rock prop, the
    // log or hedge prop, then decoration.

    const CHAPTERS = [
        {id: 'meadow', n: 1, name: 'Bramble Meadow', enemies: ['snail', 'wasp', 'beetle', 'thistle'], weights: [3, 3, 2, 2], first: ['snail', 'thistle'], mini: ['hornet', 'stagbeetle'], boss: 'snailqueen',
            hpMul: 2.5, dmgMul: 1.2, speedMul: 1, bulletMul: 1.1, coinMul: 1, budget: [4, 16], ramp: 1.2, pace: 0.3, fire: 0.85, calm: 1.8, soft: 0.3, mix: [5, 5, 1],
            rooms: ['pillars', 'beds', 'rows', 'corners', 'cross', 'zigzag', 'corridors', 'maze', 'pond', 'pools'],
            palette: {floor: '#8DBA55', wall: '#5E7F3A', water: '#5BB4D6', accent: '#F4D35E'}, props: ['stone', 'bramble', 'tuft', 'daisy', 'clover']},
        {id: 'hollow', n: 2, name: 'Mushroom Hollow', enemies: ['toad', 'spider', 'firefly', 'snail'], weights: [3, 3, 2, 2], first: ['snail', 'spider'], mini: ['bullfrog', 'glowfly'], boss: 'toadking',
            hpMul: 4.8, dmgMul: 1.5, speedMul: 1.03, bulletMul: 1.13, coinMul: 1.7, budget: [6, 17], ramp: 1.1, pace: 0.3, fire: 0.85, calm: 1.4, soft: 0.18, mix: [5, 4, 1],
            rooms: ['pillars', 'beds', 'rows', 'corners', 'cross', 'zigzag', 'corridors', 'maze', 'pools', 'ring'],
            palette: {floor: '#4A3B32', wall: '#2F2620', water: '#3E6E8E', accent: '#7FF0C8'}, props: ['capstone', 'toadstools', 'glowcap', 'fern', 'spores']},
        {id: 'pond', n: 3, name: 'Sunken Pond', enemies: ['toad', 'mole', 'moth', 'wasp'], weights: [3, 3, 2, 2], first: ['toad', 'moth'], mini: ['digger', 'lunamoth'], boss: 'spidermatron',
            hpMul: 13, dmgMul: 2.15, speedMul: 1.06, bulletMul: 1.16, coinMul: 2.6, budget: [7, 18], ramp: 1, pace: 0.3, fire: 0.85, calm: 1.3, soft: 0.15, mix: [3, 3, 4],
            rooms: ['pond', 'river', 'pools', 'beds', 'pillars', 'corners', 'cross', 'ring', 'zigzag', 'maze'],
            palette: {floor: '#8A7A55', wall: '#5D6B3F', water: '#3F8FA6', accent: '#C8E07A'}, props: ['mossrock', 'reeds', 'lilypad', 'cattail', 'mudpuddle']},
        {id: 'greenhouse', n: 4, name: 'Old Greenhouse', enemies: ['mole', 'beetle', 'thistle', 'spider'], weights: [3, 3, 2, 3], first: ['thistle', 'spider'], mini: ['bramble', 'weaver'], boss: 'mantis',
            hpMul: 14.5, dmgMul: 2.35, speedMul: 1.08, bulletMul: 1.19, coinMul: 3.7, budget: [8, 19], ramp: 1, pace: 0.3, fire: 0.85, calm: 1.25, soft: 0.12, mix: [6, 4, 1],
            rooms: ['beds', 'rows', 'corridors', 'maze', 'pillars', 'cross', 'corners', 'zigzag', 'ring', 'pools'],
            palette: {floor: '#C9B79C', wall: '#9FB7B9', water: '#6FB3C9', accent: '#E8743B'}, props: ['pot', 'pottedshrub', 'potlet', 'leaves', 'trowel']},
        {id: 'attic', n: 5, name: 'Moonlit Attic', enemies: ['moth', 'spider', 'firefly', 'wasp'], weights: [3, 3, 2, 2], first: ['moth', 'spider'], mini: ['lunamoth', 'weaver'], boss: 'mothlord',
            hpMul: 30, dmgMul: 3.45, speedMul: 1.1, bulletMul: 1.22, coinMul: 5, budget: [9, 20], ramp: 1, pace: 0.3, fire: 0.85, calm: 1.2, soft: 0.1, mix: [5, 5, 0],
            rooms: ['rows', 'beds', 'maze', 'corridors', 'pillars', 'cross', 'corners', 'zigzag', 'ring', 'rows'],
            palette: {floor: '#6B5440', wall: '#3F3140', water: '#4B5E8C', accent: '#B9C7FF'}, props: ['crate', 'trunk', 'cobweb', 'candle', 'spool']},
    ];
    for (const ch of CHAPTERS) {
        const b = ENEMIES[ch.boss];
        ch.drop = null;
        for (const id of Object.keys(GEAR)) if (GEAR[id].drop === ch.boss) ch.drop = id;
        ch.bossName = b.name;
    }

    const pickChapter = (c) => (typeof c === 'object' && c ? c : typeof c === 'string' ? CHAPTERS.find((x) => x.id === c) : CHAPTERS[c | 0]) || CHAPTERS[0];

    // --- rooms -----------------------------------------------------------------------------
    //
    // A chapter is 15 rooms with an owl room after the 4th and the 9th: 17 stages.
    // Templates are 11 x 17, row 0 at the gate. '.' floor, 'o' an obstacle of the chapter's
    // mix (a joined clump is one kind), '#' rock, '=' hedge, '~' water, '?' an obstacle half the
    // time. Rows 0-1 and 14-16 keep their middle five cells free (gate and entry).

    const STAGES = [];
    for (let i = 0; i < ROOMS_PER_CHAPTER; i++) {
        STAGES.push({kind: i === 14 ? 'boss' : i === 4 || i === 9 ? 'mini' : 'fight', index: i});
        if (i === 3 || i === 8) STAGES.push({kind: 'owl', index: i});
    }

    const TEMPLATES = {
        pillars: ['...........', '...........', '..o.....o..', '...........', '.....?.....', '.o.......o.', '...........', '....o.o....', '...........',
            '.o.......o.', '.....?.....', '...........', '..o.....o..', '...........', '...........', '...........', '...........'],
        rows: ['...........', '...........', '...........', '.ooo...ooo.', '...........', '...........', '....ooo....', '...........', '...........',
            '.oo.....oo.', '...........', '...........', '...?ooo?...', '...........', '...........', '...........', '...........'],
        pond: ['...........', '...........', '...........', '...o...o...', '...........', '...~~~~~...', '..~~~~~~~..', '...~~~~~...', '...........',
            '...o...o...', '...........', '...........', '.?.......?.', '...........', '...........', '...........', '...........'],
        corridors: ['...........', '...........', '..o.....o..', '..o.....o..', '..o.....o..', '...........', '...........', '.....o.....', '.....o.....',
            '...........', '...........', '..o.....o..', '..o.....o..', '..?.....?..', '...........', '...........', '...........'],
        zigzag: ['...........', '...........', '.oooo......', '...........', '...........', '......oooo.', '...........', '...........', '.oooo......',
            '...........', '...........', '......oooo.', '...........', '...........', '...........', '...........', '...........'],
        corners: ['...........', '...........', 'oo.......oo', 'o.........o', '...........', '...........', '....?.?....', '...........', '.....o.....',
            '...........', '....?.?....', '...........', '...........', 'o.........o', 'oo.......oo', '...........', '...........'],
        river: ['...........', '...........', '...o...o...', '...........', '...........', '...........', '~~~.~~~.~~~', '...........', '...........',
            '...........', '...........', '..o.....o..', '...........', '...........', '...........', '...........', '...........'],
        cross: ['...........', '...........', '...........', '.....o.....', '.....o.....', '...........', '.oo.....oo.', '...........', '.....o.....',
            '...........', '.oo.....oo.', '...........', '.....o.....', '.....o.....', '...........', '...........', '...........'],
        beds: ['...........', '...........', '.oo.....oo.', '.oo.....oo.', '...........', '....?.?....', '...........', '..oo...oo..', '..oo...oo..',
            '...........', '....?.?....', '...........', '.oo.....oo.', '.oo.....oo.', '...........', '...........', '...........'],
        pools: ['...........', '...........', '.~~.....~~.', '.~~.....~~.', '...........', '.....o.....', '...........', '..~.....~..', '..~~...~~..',
            '...........', '.....o.....', '...........', '.~~.....~~.', '...........', '...........', '...........', '...........'],
        maze: ['...........', '...........', '..ooo.ooo..', '..o.....o..', '...........', '...........', '.o..o.o..o.', '.o.......o.', '...........',
            '....ooo....', '...........', '.o.......o.', '.o..?.?..o.', '...........', '...........', '...........', '...........'],
        ring: ['...........', '...........', '...........', '...oo.oo...', '..o.....o..', '..o.....o..', '...........', '..o.....o..', '...oo.oo...',
            '...........', '...........', '.?.......?.', '...........', '...........', '...........', '...........', '...........'],
        // Arenas for mini bosses and bosses: room to dodge, a little cover.
        arena: ['...........', '...........', '...........', '...........', '.o.......o.', '...........', '...........', '...........', '...........',
            '...........', '...........', '.o.......o.', '...........', '...........', '...........', '...........', '...........'],
        arena2: ['...........', '...........', '...........', '...........', '...........', '..o.....o..', '...........', '...........', '...........',
            '...........', '...........', '..o.....o..', '...........', '...........', '...........', '...........', '...........'],
        owl: ['...........', '...........', '...........', '~~.......~~', '~.........~', '...........', '...........', '...........', '...........',
            '...........', '...........', 'o.........o', 'oo.......oo', '...........', '...........', '...........', '...........'],
    };

    const idx = (c, r) => r * ROOM_W + c;
    const ENTRY = idx(5, ROOM_H - 1), GATE = idx(5, 0);

    // Fills `dist` with steps from `from` over cells `walk` allows (-1 where it cannot go).
    function bfs(grid, from, dist, queue) {
        dist.fill(-1);
        if (grid[from] !== FLOOR) return;
        let qh = 0, qt = 0;
        dist[from] = 0;
        queue[qt++] = from;
        while (qh < qt) {
            const c = queue[qh++], cc = c % ROOM_W, cr = (c / ROOM_W) | 0, d = dist[c] + 1;
            if (cc > 0 && dist[c - 1] < 0 && grid[c - 1] === FLOOR) { dist[c - 1] = d; queue[qt++] = c - 1; }
            if (cc < ROOM_W - 1 && dist[c + 1] < 0 && grid[c + 1] === FLOOR) { dist[c + 1] = d; queue[qt++] = c + 1; }
            if (cr > 0 && dist[c - ROOM_W] < 0 && grid[c - ROOM_W] === FLOOR) { dist[c - ROOM_W] = d; queue[qt++] = c - ROOM_W; }
            if (cr < ROOM_H - 1 && dist[c + ROOM_W] < 0 && grid[c + ROOM_W] === FLOOR) { dist[c + ROOM_W] = d; queue[qt++] = c + ROOM_W; }
        }
    }

    function buildGrid(rows, r, ch, mirror, flip, vary) {
        const grid = new Uint8Array(ROOM_W * ROOM_H), mark = new Uint8Array(ROOM_W * ROOM_H);
        for (let row = 0; row < ROOM_H; row++) {
            const src = rows[flip ? ROOM_H - 1 - row : row];
            for (let c = 0; c < ROOM_W; c++) {
                const ch2 = src[mirror ? ROOM_W - 1 - c : c];
                const i = idx(c, row);
                if (ch2 === '#') grid[i] = ROCK;
                else if (ch2 === '=') grid[i] = HEDGE;
                else if (ch2 === '~') grid[i] = WATER;
                else if (ch2 === 'o' || (ch2 === '?' && vary && r() < 0.5)) mark[i] = 1;
            }
        }
        // One kind per clump of 'o', drawn from the chapter's mix.
        const total = ch.mix[0] + ch.mix[1] + ch.mix[2], stack = [];
        for (let i = 0; i < mark.length; i++) {
            if (mark[i] !== 1) continue;
            let x = r() * total;
            const kind = (x -= ch.mix[0]) < 0 ? ROCK : (x -= ch.mix[1]) < 0 ? HEDGE : WATER;
            stack.push(i);
            mark[i] = 2;
            while (stack.length) {
                const c = stack.pop();
                grid[c] = kind;
                const cc = c % ROOM_W, cr = (c / ROOM_W) | 0;
                if (cc > 0 && mark[c - 1] === 1) { mark[c - 1] = 2; stack.push(c - 1); }
                if (cc < ROOM_W - 1 && mark[c + 1] === 1) { mark[c + 1] = 2; stack.push(c + 1); }
                if (cr > 0 && mark[c - ROOM_W] === 1) { mark[c - ROOM_W] = 2; stack.push(c - ROOM_W); }
                if (cr < ROOM_H - 1 && mark[c + ROOM_W] === 1) { mark[c + ROOM_W] = 2; stack.push(c + ROOM_W); }
            }
        }
        return grid;
    }

    function clearZones(grid) {
        for (const row of [0, 1, ROOM_H - 3, ROOM_H - 2, ROOM_H - 1]) for (let c = 3; c <= 7; c++) if (grid[idx(c, row)] !== FLOOR) return false;
        return true;
    }

    /**
     * The room at `stage` (0..16) of a chapter for a run seed: {stage, index, kind, grid,
     * template, seed}. Always passable: every floor cell is reachable from the entry (cut-off
     * pockets become hedge), the gate is reachable, the entry and the gate's mouth are clear.
     */
    function makeRoom(chapter, stage, seed) {
        const ch = pickChapter(chapter), st = STAGES[Math.max(0, Math.min(STAGES.length - 1, stage | 0))];
        const roomSeed = hashSeed(`quill-room:${ch.id}:${seed >>> 0}:${stage}`), r = rng(roomSeed);
        // The fight rooms of a run walk through the chapter's list in a seeded order, so two
        // rooms in a row never share a plan.
        let name;
        if (st.kind === 'owl') name = 'owl';
        else if (st.kind !== 'fight') name = r() < 0.5 ? 'arena' : 'arena2';
        else {
            const order = ch.rooms.slice(), ro = rng(hashSeed(`quill-order:${ch.id}:${seed >>> 0}`));
            for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(ro() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
            name = order[st.index % order.length];
        }
        const dist = new Int16Array(ROOM_W * ROOM_H), queue = new Int16Array(ROOM_W * ROOM_H);
        let grid = null;
        for (let attempt = 0; attempt < 6 && !grid; attempt++) {
            const g = buildGrid(TEMPLATES[name], r, ch, r() < 0.5, attempt < 3 && r() < 0.35, attempt < 4);
            if (!clearZones(g)) continue;
            bfs(g, ENTRY, dist, queue);
            if (dist[GATE] < 0) continue;
            for (let i = 0; i < g.length; i++) if (g[i] === FLOOR && dist[i] < 0) g[i] = HEDGE;
            grid = g;
        }
        if (!grid) { grid = new Uint8Array(ROOM_W * ROOM_H); name = 'open'; }
        return {stage: stage | 0, index: st.index, kind: st.kind, grid, template: name, seed: roomSeed};
    }

    // --- grid queries ----------------------------------------------------------------------

    const cellCol = (x) => Math.floor(x + HW), cellRow = (z) => Math.floor(z + HH);

    // Hot queries take their numbers through probe objects: a double passed to a function V8
    // does not inline is boxed on the heap, a double stored in a field is not.
    const LINE = {x0: 0.5, z0: 0.5, x1: 0.5, z1: 0.5}, Q = {x: 0.5, z: 0.5, r: 0.5};

    /** True when a straight line between two points crosses no cell that `mask` blocks
     *  (a bit per cell kind: 1 << kind). */
    function lineClear(grid, x0, z0, x1, z1, mask) {
        LINE.x0 = x0; LINE.z0 = z0; LINE.x1 = x1; LINE.z1 = z1;
        return lineQ(grid, LINE, mask);
    }

    function lineQ(grid, L, mask) {
        const x0 = L.x0, z0 = L.z0, x1 = L.x1, z1 = L.z1;
        let cx = cellCol(x0), cz = cellRow(z0);
        const ex = cellCol(x1), ez = cellRow(z1);
        const dx = x1 - x0, dz = z1 - z0, sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
        const adx = Math.abs(dx), adz = Math.abs(dz);
        let tx = adx > 1e-9 ? (sx > 0 ? cx + 1 - (x0 + HW) : (x0 + HW) - cx) / adx : Infinity;
        let tz = adz > 1e-9 ? (sz > 0 ? cz + 1 - (z0 + HH) : (z0 + HH) - cz) / adz : Infinity;
        const ddx = adx > 1e-9 ? 1 / adx : Infinity, ddz = adz > 1e-9 ? 1 / adz : Infinity;
        const steps = Math.abs(ex - cx) + Math.abs(ez - cz);
        for (let n = 0; n <= steps; n++) {
            if (cx >= 0 && cx < ROOM_W && cz >= 0 && cz < ROOM_H && (mask >> grid[cz * ROOM_W + cx]) & 1) return false;
            if (cx === ex && cz === ez) return true;
            if (tx < tz) { cx += sx; tx += ddx; } else { cz += sz; tz += ddz; }
        }
        return true;
    }
    const SHOT_MASK = (1 << ROCK) | (1 << HEDGE), WALK_MASK = (1 << ROCK) | (1 << HEDGE) | (1 << WATER);

    // --- the run ---------------------------------------------------------------------------

    // Buckets over the room for enemies; big ones (bosses) are checked on their own.
    const CELL = 2, GX = Math.ceil(ROOM_W / CELL) + 1, GZ = Math.ceil(ROOM_H / CELL) + 1, MAXR = 0.9;
    const bucketOf = (x, z) => {
        let c = ((x + HW) / CELL) | 0, r = ((z + HH) / CELL) | 0;
        if (c < 0) c = 0; else if (c >= GX) c = GX - 1;
        if (r < 0) r = 0; else if (r >= GZ) r = GZ - 1;
        return r * GX + c;
    };
    const EV_N = 1024, MAX_BULLETS = 900;

    const alive = (m) => m.hp > 0 && m.state !== 'dying';
    // Shortens a list by popping: setting `length` lower makes V8 give back the backing store,
    // and the next push allocates a new one.
    const cut = (list, n) => { while (list.length > n) list.pop(); };

    function newEnemy() {
        return {id: 0, kind: '', def: null, x: 0, z: 0, px: 0, pz: 0, y: 0, angle: 0, hp: 0, maxHp: 0, radius: 0, state: 'idle', t: 0,
            boss: false, mini: false, fly: false, phase: 1, move: '', mv: null, mi: 0, cd: 0, wake: 0, aim: 0, spin: 0, emitT: 0, emitN: 0, subT: 0,
            vx: 0, vz: 0, ox: 0, oz: 0, tx: 0, tz: 0, go: 0, under: false, summoned: false, bgT: 0, dmg: 0, shotDmg: 0, speed: 0,
            slowT: 0, slowMul: 1, burnT: 0, burnDps: 0, poisonN: 0, poisonT: 0, poisonDps: 0, dotT: 0, evT: 0, acc: 0, hitT: 0, leafT: 0, beeT: 0,
            strafe: 1, strafeT: 0, orb: 0, wob: 0, pace: 1, blind: 0};
    }
    function newBullet() {
        return {x: 0, z: 0, px: 0, pz: 0, y: 0, vx: 0, vz: 0, r: 0, kind: '', angle: 0, dmg: 0, t: 0, life: 0, lob: false, ox: 0, oz: 0, tx: 0, tz: 0,
            split: 0, miss: false, dead: false, accel: 0, owner: 0, from: ''};
    }
    function newShot() {
        return {x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, r: 0, kind: '', angle: 0, element: '', elements: 0, dmg: 0, t: 0, life: 0, pierce: false, rico: 0,
            bounce: 0, splash: 0, range: 0, phase: 0, ox: 0, oz: 0, k: 0, hits: new Int32Array(8), hitN: 0, dead: false, travel: 0};
    }
    function newPickup() { return {x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, kind: '', n: 0, t: 0, pull: false, dead: false}; }
    function newEvent() { return {t: '', id: 0, kind: '', x: 0, z: 0, damage: 0, crit: false, element: '', n: 0, angle: 0, pattern: '', to: 0}; }
    const DUMMY_EVENT = newEvent();

    /** XP from level `l` to `l + 1`. */
    const xpNeed = (l) => Math.round(5 + 2.5 * l + 0.15 * l * l);

    /**
     * One attempt at a chapter. opts: {chapter (index 0..4, id or object), loadout ({weapon:
     * {id, lvl}, armor, rings: [..2], buddy}), seed, owned: [gear ids] (a boss drops its gear
     * only when it is not owned yet), quiet (no per-hit events)}.
     */
    function Run(opts) {
        opts = opts || {};
        const ch = this.chapter = pickChapter(opts.chapter);
        this.chapterIndex = CHAPTERS.indexOf(ch);
        this.seed = (opts.seed == null ? 1 : opts.seed) >>> 0;
        this.r = rng(hashSeed(`quill:${ch.id}:${this.seed}`));
        this.quiet = !!opts.quiet;
        this.owned = opts.owned || [];
        this.loadout = normLoadout(opts.loadout);
        this.base = heroStats(this.loadout);
        this.time = 0;
        this.over = false;
        this.won = false;
        this.pending = null;
        this.queued = 0;            // level ups still to offer
        this.skills = {};
        this.order = [];            // skills in the order they were picked
        this.gained = {coins: 0, drops: [], rooms: 0, kills: 0, level: 1};
        this.nextId = 1;
        this.endT = -1;
        this.boss = null;

        this.events = [];
        this.evRing = [];
        for (let i = 0; i < EV_N; i++) this.evRing.push(newEvent());
        this.evI = 0;

        this.enemies = [];
        this.enemyPool = [];
        for (let i = 0; i < 48; i++) this.enemyPool.push(newEnemy());
        this.bullets = [];
        this.bulletPool = [];
        for (let i = 0; i < 512; i++) this.bulletPool.push(newBullet());
        this.shots = [];
        this.shotPool = [];
        for (let i = 0; i < 256; i++) this.shotPool.push(newShot());
        this.pickups = [];
        this.pickupPool = [];
        for (let i = 0; i < 96; i++) this.pickupPool.push(newPickup());
        this.buddies = [];

        this.head = new Int32Array(GX * GZ);
        this.next = new Int32Array(256);
        this.bigs = [];
        this.found = [];
        this.found2 = [];
        this.flow = new Int16Array(ROOM_W * ROOM_H);
        this.queue = new Int16Array(ROOM_W * ROOM_H);
        this.flowCell = -1;

        const b = this.base;
        this.st = {maxHp: b.maxHp, dmg: b.dmg, interval: b.interval, crit: b.crit, critMul: b.critMul, speed: b.speed, armor: b.armor, dodge: b.dodge,
            magnet: MAGNET, shield: 0, elements: 0, element: ''};
        this.hero = {x: 0, z: HH - 0.9, px: 0, pz: HH - 0.9, vx: 0, vz: 0, angle: Math.PI, hp: b.maxHp, maxHp: b.maxHp, radius: HERO_R, speed: b.speed,
            moving: false, shooting: false, level: 1, xp: 0, need: xpNeed(1), inv: 0, shield: false, target: 0,
            still: 0, ramp: 0, cd: 0, burst: 0, burstT: 0, shieldT: 0, healAcc: 0};
        this.derive();
        this.makeBuddies();
        this.enter(0);
        // The first room is there from the start: no `room` event for it.
        cut(this.events, 0);
    }

    // --- events ---

    Run.prototype.ev = function (t) {
        if (this.events.length >= EV_N - 1) return DUMMY_EVENT;
        const e = this.evRing[this.evI];
        this.evI = (this.evI + 1) & (EV_N - 1);
        e.t = t; e.id = 0; e.kind = ''; e.x = 0; e.z = 0; e.damage = 0; e.crit = false; e.element = ''; e.n = 0; e.angle = 0; e.pattern = ''; e.to = 0;
        this.events.push(e);
        return e;
    };

    // --- stats ---

    /** The numbers Quillby plays with: gear, then this run's skills. */
    Run.prototype.derive = function () {
        const b = this.base, s = this.skills, st = this.st, h = this.hero;
        const k = (id) => s[id] || 0;
        const oldMax = st.maxHp;
        st.maxHp = Math.round(b.maxHp * (1 + 0.2 * k('vigor')));
        st.dmg = b.dmg * (1 + 0.25 * k('power'));
        st.interval = b.interval / (1 + 0.22 * k('rapid'));
        st.crit = b.crit + 0.08 * k('crit');
        st.critMul = b.critMul + 0.4 * k('crit');
        st.speed = b.speed * (1 + 0.1 * k('swift'));
        st.armor = b.armor;
        st.dodge = 1 - (1 - b.dodge) * (1 - 0.09 * k('dodge'));
        st.magnet = k('magnet') ? 4.5 : MAGNET;
        st.shield = k('shield') ? [0, 8, 6, 4.5][k('shield')] : 0;
        if (h) {
            h.maxHp = st.maxHp;
            if (st.maxHp > oldMax) h.hp += st.maxHp - oldMax;
            h.hp = Math.min(h.hp, h.maxHp);
            h.speed = st.speed;
        }
    };

    Run.prototype.makeBuddies = function () {
        const list = this.buddies, h = this.hero;
        list.length = 0;
        const add = (kind, lvl, slot) => list.push({kind, lvl, x: h.x, z: h.z + 0.6, px: h.x, pz: h.z + 0.6, y: 1, angle: Math.PI, cd: 0.8 + slot * 0.3, t: 0, slot, target: 0});
        if (this.base.buddy) add(this.base.buddy, this.base.buddyLvl, 0);
        for (let i = 0; i < (this.skills.buddy || 0); i++) add('bird', 0, list.length);
        // Leaves circle as shots that never run out.
        for (let i = this.shots.length - 1; i >= 0; i--) if (this.shots[i].kind === 'orbit') this.shots[i].dead = true;
        const n = 2 * (this.skills.leaves || 0);
        for (let i = 0; i < n; i++) {
            const s = this.addShot('orbit', h.x, h.z, 0, 0, 0);
            s.k = i; s.life = 1e9; s.r = 0.35; s.pierce = true;
        }
        this.compactShots();
    };

    // --- rooms ---

    Run.prototype.enter = function (stage) {
        const room = makeRoom(this.chapter, stage, this.seed);
        room.open = false;
        room.cleared = false;
        room.t = 0;
        room.owl = null;
        room.owlDone = false;
        this.room = room;
        this.stage = stage;
        // Bullets fly a little slower in a chapter's first rooms.
        this.bulletMul = this.chapter.bulletMul * (1 - this.chapter.soft * (1 - Math.min(1, room.index / 13)));
        // Anything still lying about from the last room is collected on the way out.
        for (const p of this.pickups) { this.collect(p, true); this.pickupPool.push(p); }
        cut(this.pickups, 0);
        for (const m of this.enemies) { m.mv = null; this.enemyPool.push(m); }
        cut(this.enemies, 0);
        for (const b of this.bullets) this.bulletPool.push(b);
        cut(this.bullets, 0);
        for (const s of this.shots) if (s.kind !== 'orbit') s.dead = true;
        this.compactShots();
        this.boss = null;
        const h = this.hero;
        h.x = h.px = 0; h.z = h.pz = HH - 0.9; h.vx = h.vz = 0; h.angle = Math.PI; h.target = 0; h.burst = 0;
        for (const b of this.buddies) { b.x = b.px = h.x + (b.slot % 2 ? 0.7 : -0.7); b.z = b.pz = h.z + 0.5; }
        this.flowCell = -1;
        const e = this.ev('room');
        e.n = room.index; e.kind = room.kind;
        if (room.kind === 'owl') {
            room.owl = {x: 0, z: -2.5};
            room.cleared = true;
        } else this.populate();
        this.index();
        this.orbitAll(true);
    };

    /** Leaf Guard leaves to their places round Quillby; `snap` skips the in-between. */
    Run.prototype.orbitAll = function (snap) {
        const shots = this.shots;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            if (s.kind !== 'orbit') continue;
            this.orbit(s);
            if (snap) { s.px = s.x; s.pz = s.z; }
        }
    };

    /** Enemies for the room: a budget of them in a fight room, the mini or the boss. */
    Run.prototype.populate = function () {
        const room = this.room, ch = this.chapter, r = this.r, grid = room.grid;
        bfs(grid, ENTRY, this.flow, this.queue);
        if (room.kind === 'mini' || room.kind === 'boss') {
            const kind = room.kind === 'boss' ? ch.boss : ch.mini[room.index === 4 ? 0 : 1];
            const m = this.spawn(kind, 0, -HH + 4.5, WAKE + 0.4, false);
            this.boss = m;
            const e = this.ev('boss');
            e.id = m.id; e.kind = kind; e.n = room.kind === 'boss' ? 1 : 0;
            return;
        }
        const f = room.index / 13;
        let budget = Math.round((ch.budget[0] + (ch.budget[1] - ch.budget[0]) * Math.pow(f, 1.3)) * (0.9 + 0.2 * r()));
        // Spots away from the entry, spread out.
        const spots = this.queue;
        let n = 0;
        for (let i = 0; i < grid.length; i++) {
            const row = (i / ROOM_W) | 0;
            if (grid[i] === FLOOR && row <= ROOM_H - 8 && row >= 1 && this.flow[i] >= 0) spots[n++] = i;
        }
        let wsum = 0;
        for (const w of ch.weights) wsum += w;
        let guard = 0;
        while (budget > 0 && guard++ < 40 && this.enemies.length < 14) {
            let x = r() * wsum, kind = ch.enemies[0];
            for (let i = 0; i < ch.enemies.length; i++) { x -= ch.weights[i]; if (x < 0) { kind = ch.enemies[i]; break; } }
            // The first room is a gentle one: only the critters that keep their distance.
            if (room.index === 0 && ch.first.indexOf(kind) < 0) continue;
            const def = ENEMIES[kind];
            if (def.cost > budget + 1) continue;
            const group = def.group || 1;
            const c = this.freeSpot(spots, n);
            if (c < 0) break;
            const cx = (c % ROOM_W) - HW + 0.5, cz = ((c / ROOM_W) | 0) - HH + 0.5;
            for (let g = 0; g < group; g++) {
                const a = (g / group) * TAU;
                this.spawn(kind, cx + (g ? Math.sin(a) * 0.6 : 0), cz + (g ? Math.cos(a) * 0.6 : 0), WAKE + r() * 0.5, false);
            }
            budget -= def.cost;
        }
    };

    Run.prototype.freeSpot = function (spots, n) {
        for (let tries = 0; tries < 30; tries++) {
            const c = spots[Math.floor(this.r() * n)];
            const x = (c % ROOM_W) - HW + 0.5, z = ((c / ROOM_W) | 0) - HH + 0.5;
            let ok = true;
            for (const m of this.enemies) if ((m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) < 2.2 * 2.2) { ok = false; break; }
            if (ok) return c;
        }
        return n ? spots[Math.floor(this.r() * n)] : -1;
    };

    Run.prototype.spawn = function (kind, x, z, wake, summoned) {
        const def = ENEMIES[kind], ch = this.chapter, room = this.room;
        const m = this.enemyPool.pop() || newEnemy();
        m.id = this.nextId++; m.kind = kind; m.def = def;
        m.x = m.px = x; m.z = m.pz = z; m.y = 0;
        const h = this.hero;
        m.angle = Math.atan2(h.x - x, h.z - z);
        m.boss = !!def.boss; m.mini = !!def.mini; m.fly = !!def.fly;
        // A chapter opens gently and ramps up: early critters are softer and slower to shoot,
        // later ones tougher and quicker (`calm` and `soft` at room 1, `ramp` and `pace` by 14).
        const f = Math.min(1, room.index / 13), calm = 1 - f, fight = room.kind === 'fight';
        const ramp = (fight ? 1 + ch.ramp * f : 1) * (1 - ch.soft * calm);
        m.hp = m.maxHp = Math.round(def.hp * ch.hpMul * ramp);
        m.pace = ch.fire * (fight ? ch.calm * calm + (1 - ch.pace) * f : 1 + (ch.calm - 1) * calm);
        m.dmg = def.damage * ch.dmgMul;
        m.shotDmg = (def.shot || def.damage) * ch.dmgMul;
        m.speed = def.speed * ch.speedMul;
        m.radius = def.radius;
        m.state = 'idle'; m.t = 0; m.wake = wake; m.phase = 1; m.mi = 0; m.mv = null; m.move = '';
        m.cd = 0.3 + this.r() * 0.9 + calm * (ch.calm - 1) * 1.5; m.aim = m.angle; m.spin = this.r() * TAU; m.emitT = 0; m.emitN = 0; m.subT = 0;
        m.vx = 0; m.vz = 0; m.ox = x; m.oz = z; m.tx = x; m.tz = z; m.go = 0;
        m.under = false; m.summoned = !!summoned; m.bgT = 1.5;
        m.slowT = 0; m.slowMul = 1; m.burnT = 0; m.burnDps = 0; m.poisonN = 0; m.poisonT = 0; m.poisonDps = 0; m.dotT = 0.5;
        m.evT = -9; m.acc = 0; m.hitT = -9; m.leafT = 0; m.beeT = 0;
        m.strafe = this.r() < 0.5 ? 1 : -1; m.strafeT = 1 + this.r() * 1.5; m.orb = Math.atan2(x - h.x, z - h.z); m.wob = this.r() * TAU; m.blind = 0;
        this.enemies.push(m);
        return m;
    };

    // --- buckets ---

    Run.prototype.index = function () {
        const head = this.head, es = this.enemies, bigs = this.bigs;
        head.fill(-1);
        cut(bigs, 0);
        if (this.next.length < es.length) this.next = new Int32Array(es.length * 2);
        for (let i = 0; i < es.length; i++) {
            const m = es[i];
            if (!alive(m)) continue;
            if (m.radius > MAXR) { bigs.push(m); continue; }
            const c = bucketOf(m.x, m.z);
            this.next[i] = head[c];
            head[c] = i;
        }
    };

    /** Living, hittable enemies touching the circle (q.x, q.z, q.r), into `out[0..n)`; returns
     *  n. `out` is never shortened, so filling it again allocates nothing. */
    Run.prototype.near = function (q, out) {
        const x = q.x, z = q.z, r = q.r;
        let n = 0;
        const es = this.enemies, head = this.head, next = this.next, reach = r + MAXR;
        let c0 = ((x - reach + HW) / CELL) | 0, c1 = ((x + reach + HW) / CELL) | 0, r0 = ((z - reach + HH) / CELL) | 0, r1 = ((z + reach + HH) / CELL) | 0;
        if (c0 < 0) c0 = 0; if (r0 < 0) r0 = 0; if (c1 >= GX) c1 = GX - 1; if (r1 >= GZ) r1 = GZ - 1;
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                for (let i = head[row * GX + col]; i !== -1; i = next[i]) {
                    const m = es[i];
                    if (!alive(m) || m.under) continue;
                    const dx = m.x - x, dz = m.z - z, rr = r + m.radius;
                    if (dx * dx + dz * dz <= rr * rr) { if (n < out.length) out[n] = m; else out.push(m); n++; }
                }
            }
        }
        for (let i = 0; i < this.bigs.length; i++) {
            const m = this.bigs[i];
            if (!alive(m) || m.under) continue;
            const dx = m.x - x, dz = m.z - z, rr = r + m.radius;
            if (dx * dx + dz * dz <= rr * rr) { if (n < out.length) out[n] = m; else out.push(m); n++; }
        }
        return n;
    };

    /** Nearest living enemy to (x, z) within `range` other than `skip`, or null. */
    Run.prototype.nearestTo = function (from, range, skipId) {
        Q.x = from.x; Q.z = from.z; Q.r = range;
        const x = Q.x, z = Q.z, list = this.found2, n = this.near(Q, list);
        let best = null, bd = Infinity;
        for (let i = 0; i < n; i++) {
            const m = list[i];
            if (m.id === skipId) continue;
            const dx = m.x - x, dz = m.z - z, d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = m; }
        }
        return best;
    };

    // --- movement on the grid ---

    /** Pushes a body (x, z, radius) out of blocked cells and keeps it inside the room. */
    Run.prototype.collide = function (e, gateOk) {
        const grid = this.room.grid, r = e.radius;
        for (let pass = 0; pass < 2; pass++) {
            const c0 = Math.max(0, cellCol(e.x - r)), c1 = Math.min(ROOM_W - 1, cellCol(e.x + r));
            const r0 = Math.max(0, cellRow(e.z - r)), r1 = Math.min(ROOM_H - 1, cellRow(e.z + r));
            for (let row = r0; row <= r1; row++) {
                for (let col = c0; col <= c1; col++) {
                    if (grid[row * ROOM_W + col] === FLOOR) continue;
                    const bx0 = col - HW, bz0 = row - HH;
                    const qx = e.x < bx0 ? bx0 : e.x > bx0 + 1 ? bx0 + 1 : e.x, qz = e.z < bz0 ? bz0 : e.z > bz0 + 1 ? bz0 + 1 : e.z;
                    const dx = e.x - qx, dz = e.z - qz, d2 = dx * dx + dz * dz;
                    if (d2 >= r * r) continue;
                    if (d2 > 1e-10) {
                        const d = Math.sqrt(d2), push = (r - d) / d;
                        e.x += dx * push; e.z += dz * push;
                    } else {
                        // Centre inside the cell: out along the shortest way.
                        const l = e.x - bx0, rr = bx0 + 1 - e.x, t = e.z - bz0, b = bz0 + 1 - e.z, m = Math.min(l, rr, t, b);
                        if (m === l) e.x = bx0 - r; else if (m === rr) e.x = bx0 + 1 + r; else if (m === t) e.z = bz0 - r; else e.z = bz0 + 1 + r;
                    }
                }
            }
        }
        this.bound(e, gateOk);
    };

    Run.prototype.bound = function (e, gateOk) {
        const r = e.radius;
        if (e.x < -HW + r) e.x = -HW + r; else if (e.x > HW - r) e.x = HW - r;
        if (e.z > HH - r) e.z = HH - r;
        if (gateOk && Math.abs(e.x) < GATE_HALF) {
            // In the gate's mouth: its posts hold Quillby in the gap.
            if (e.z < -HH + r) {
                const lim = GATE_HALF - r;
                if (e.x < -lim) e.x = -lim; else if (e.x > lim) e.x = lim;
            }
        } else if (e.z < -HH + r) e.z = -HH + r;
    };

    /** Steps on the way from enemy cell to Quillby's cell; rebuilt when he changes cell. */
    Run.prototype.updateFlow = function () {
        const h = this.hero;
        let c = cellCol(h.x), r = cellRow(h.z);
        c = c < 0 ? 0 : c >= ROOM_W ? ROOM_W - 1 : c;
        r = r < 0 ? 0 : r >= ROOM_H ? ROOM_H - 1 : r;
        const cell = r * ROOM_W + c;
        if (cell === this.flowCell) return;
        this.flowCell = cell;
        bfs(this.room.grid, cell, this.flow, this.queue);
    };

    // Writes into DIR the way for m to walk toward Quillby, around obstacles.
    const DIR = {x: 0.5, z: 0.5};
    Run.prototype.seekDir = function (m) {
        const h = this.hero, grid = this.room.grid, x = m.x, z = m.z;
        let dx = h.x - x, dz = h.z - z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
        LINE.x0 = x; LINE.z0 = z; LINE.x1 = h.x; LINE.z1 = h.z;
        if (lineQ(grid, LINE, WALK_MASK)) { DIR.x = dx / d; DIR.z = dz / d; return DIR; }
        const c = cellCol(x), r = cellRow(z);
        if (c < 0 || c >= ROOM_W || r < 0 || r >= ROOM_H) { DIR.x = dx / d; DIR.z = dz / d; return DIR; }
        const flow = this.flow, here = flow[r * ROOM_W + c];
        let best = -1, bd = here < 0 ? 9999 : here;
        for (let k = 0; k < 8; k++) {
            const oc = c + NX[k], or = r + NZ[k];
            if (oc < 0 || oc >= ROOM_W || or < 0 || or >= ROOM_H) continue;
            const v = flow[or * ROOM_W + oc];
            if (v < 0 || v >= bd) continue;
            // No cutting a corner past a blocked cell.
            if (NX[k] && NZ[k] && (grid[r * ROOM_W + oc] !== FLOOR || grid[or * ROOM_W + c] !== FLOOR)) continue;
            bd = v; best = k;
        }
        if (best < 0) { DIR.x = dx / d; DIR.z = dz / d; return DIR; }
        dx = c + NX[best] - HW + 0.5 - x; dz = r + NZ[best] - HH + 0.5 - z;
        const l = Math.sqrt(dx * dx + dz * dz) || 1;
        DIR.x = dx / l; DIR.z = dz / l;
        return DIR;
    };
    const NX = [1, -1, 0, 0, 1, 1, -1, -1], NZ = [0, 0, 1, -1, 1, -1, 1, -1];

    /** Whether m can see Quillby (its shots would reach him). */
    Run.prototype.sees = function (m) {
        const h = this.hero;
        LINE.x0 = m.x; LINE.z0 = m.z; LINE.x1 = h.x; LINE.z1 = h.z;
        return lineQ(this.room.grid, LINE, SHOT_MASK);
    };

    /** A clear shot: the line and both edges of a quill's lane, so a grazed rock does not eat it. */
    Run.prototype.clearShot = function (x0, z0, x1, z1) {
        LINE.x0 = x0; LINE.z0 = z0; LINE.x1 = x1; LINE.z1 = z1;
        return this.lane();
    };
    Run.prototype.canShoot = function (m) {
        const h = this.hero;
        LINE.x0 = h.x; LINE.z0 = h.z; LINE.x1 = m.x; LINE.z1 = m.z;
        return this.lane();
    };
    // Checks LINE and its two edges, then leaves LINE as it was.
    Run.prototype.lane = function () {
        const g = this.room.grid, L = LINE, x0 = L.x0, z0 = L.z0, x1 = L.x1, z1 = L.z1;
        const dx = x1 - x0, dz = z1 - z0, l = Math.sqrt(dx * dx + dz * dz) || 1, ox = (dz / l) * 0.22, oz = (-dx / l) * 0.22;
        let ok = lineQ(g, L, SHOT_MASK);
        if (ok) { L.x0 = x0 + ox; L.z0 = z0 + oz; L.x1 = x1 + ox; L.z1 = z1 + oz; ok = lineQ(g, L, SHOT_MASK); }
        if (ok) { L.x0 = x0 - ox; L.z0 = z0 - oz; L.x1 = x1 - ox; L.z1 = z1 - oz; ok = lineQ(g, L, SHOT_MASK); }
        L.x0 = x0; L.z0 = z0; L.x1 = x1; L.z1 = z1;
        return ok;
    };

    // --- Quillby ---

    Run.prototype.moveHero = function (input) {
        const h = this.hero;
        h.px = h.x; h.pz = h.z;
        let ix = input ? +input.x || 0 : 0, iz = input ? +input.z || 0 : 0;
        let len = Math.sqrt(ix * ix + iz * iz);
        if (len > 1) { ix /= len; iz /= len; len = 1; }
        if (h.inv > 0) h.inv -= TICK;
        if (len < 0.05) {
            // Stopping is instant: no slide, so a dodge ends exactly where the thumb lifts.
            h.moving = false; h.ramp = 0; h.vx = h.vz = 0;
            return;
        }
        h.moving = true;
        h.ramp = Math.min(1, h.ramp + TICK / RAMP);
        const v = h.speed * len * (0.4 + 0.6 * h.ramp);
        h.vx = (ix / len) * v; h.vz = (iz / len) * v;
        h.x += h.vx * TICK; h.z += h.vz * TICK;
        h.angle = Math.atan2(ix, iz);
        this.collide(h, this.room.open);
    };

    /** Nearest enemy, one Quillby can see preferred. */
    Run.prototype.pickTarget = function () {
        const h = this.hero, es = this.enemies;
        let best = null, bd = Infinity, seen = null, sd = Infinity;
        for (let i = 0; i < es.length; i++) {
            const m = es[i];
            if (!alive(m) || m.under) continue;
            const dx = m.x - h.x, dz = m.z - h.z, d = dx * dx + dz * dz;
            if (d < bd) { bd = d; best = m; }
            if (d < sd && this.canShoot(m)) { sd = d; seen = m; }
        }
        return seen || best;
    };

    Run.prototype.findEnemy = function (id) {
        if (!id) return null;
        const es = this.enemies;
        for (let i = 0; i < es.length; i++) if (es[i].id === id) return alive(es[i]) && !es[i].under ? es[i] : null;
        return null;
    };

    Run.prototype.attack = function () {
        const h = this.hero;
        if (h.cd > 0) h.cd -= TICK;
        if (h.moving) { h.still = 0; h.shooting = false; h.burst = 0; return; }
        h.still += TICK;
        let t = this.findEnemy(h.target);
        if (!t) { t = this.pickTarget(); h.target = t ? t.id : 0; }
        if (!t) { h.shooting = false; return; }
        h.shooting = true;
        // Turn quickly to face the target.
        const want = Math.atan2(t.x - h.x, t.z - h.z);
        let da = want - h.angle;
        while (da > Math.PI) da -= TAU;
        while (da < -Math.PI) da += TAU;
        h.angle += Math.abs(da) < 0.08 ? da : da * 0.6;
        if (h.burst > 0) {
            h.burstT -= TICK;
            if (h.burstT <= 0) { h.burst--; h.burstT = 0.1; this.volley(t, 1 - 0.1 * (this.skills.multi || 0)); }
        }
        if (h.still >= FIRST_SHOT - 1e-6 && h.cd <= 0) {
            // Each volley goes at whoever is nearest now.
            const n = this.pickTarget();
            if (n) { t = n; h.target = n.id; }
            h.angle = Math.atan2(t.x - h.x, t.z - h.z);
            this.volley(t, 1 - 0.1 * (this.skills.multi || 0));
            h.cd = this.st.interval;
            h.burst = this.skills.multi || 0;
            h.burstT = 0.1;
        }
    };

    Run.prototype.volley = function (t, mul) {
        const h = this.hero, s = this.skills, st = this.st;
        const a = Math.atan2(t.x - h.x, t.z - h.z);
        const front = s.front || 0;
        // Brave Heart: up to +70% (one stack) or +140% as health runs out.
        const rage = 1 + 0.7 * (s.rage || 0) * Math.max(0, 1 - h.hp / h.maxHp);
        const dmg = st.dmg * mul * rage * (1 - 0.08 * front);
        let n = 0;
        const F = 1 + front;
        for (let i = 0; i < F; i++) n += this.quill(a, (i - (F - 1) / 2) * 0.34, dmg);
        const dg = s.diagonal || 0;
        if (dg === 1) { n += this.quill(a + Math.PI / 4, 0, dmg); n += this.quill(a - Math.PI / 4, 0, dmg); }
        else if (dg >= 2) for (const off of DIAG2) n += this.quill(a + off, 0, dmg);
        const sd = s.side || 0;
        for (let i = 0; i < sd; i++) {
            const lat = sd > 1 ? (i - 0.5) * 0.34 : 0;
            n += this.quill(a + Math.PI / 2, lat, dmg); n += this.quill(a - Math.PI / 2, lat, dmg);
        }
        const rr = s.rear || 0;
        for (let i = 0; i < rr; i++) n += this.quill(a + Math.PI, (i - (rr - 1) / 2) * 0.34, dmg);
        const e = this.ev('shoot');
        e.angle = a; e.n = n; e.kind = this.base.weapon;
    };
    const DIAG2 = [Math.PI / 6, -Math.PI / 6, Math.PI / 3, -Math.PI / 3];

    /** One quill (or the weapon's equivalent) at angle `a`, `lat` metres to its side. */
    Run.prototype.quill = function (a, lat, dmg) {
        const h = this.hero, w = this.base.weapon, wl = gearStats(w, this.base.weaponLvl);
        const ox = h.x + Math.sin(a) * 0.3 + Math.cos(a) * lat, oz = h.z + Math.cos(a) * 0.3 - Math.sin(a) * lat;
        if (w === 'burr') {
            for (let k = -1; k <= 1; k++) this.fireShot('burr', ox, oz, a + k * wl.spread, 13.5, dmg, 0.17);
            return 3;
        }
        if (w === 'acorn') {
            const s = this.fireShot('acorn', ox, oz, a, 10.5, dmg, 0.24);
            s.splash = wl.splash;
            return 1;
        }
        if (w === 'leaf') {
            const s = this.fireShot('leaf', ox, oz, a, 11, dmg, 0.32);
            s.range = wl.range; s.pierce = true; s.life = 3;
            return 1;
        }
        this.fireShot('quill', ox, oz, a, 15, dmg, 0.16);
        return 1;
    };

    Run.prototype.fireShot = function (kind, x, z, a, speed, dmg, r) {
        const s = this.addShot(kind, x, z, a, speed, dmg);
        const sk = this.skills;
        s.r = r;
        s.pierce = !!sk.pierce;
        s.rico = sk.ricochet || 0;
        s.bounce = sk.bounce || 0;
        s.elements = this.st.elements;
        s.element = this.st.element;
        return s;
    };

    Run.prototype.addShot = function (kind, x, z, a, speed, dmg) {
        const s = this.shotPool.pop() || newShot();
        s.kind = kind; s.x = s.px = s.ox = x; s.z = s.pz = s.oz = z; s.angle = a;
        s.vx = Math.sin(a) * speed; s.vz = Math.cos(a) * speed;
        s.dmg = dmg; s.t = 0; s.life = 1.6; s.r = 0.16; s.pierce = false; s.rico = 0; s.bounce = 0; s.splash = 0; s.range = 0;
        s.phase = 0; s.k = 0; s.hitN = 0; s.dead = false; s.elements = 0; s.element = ''; s.travel = 0;
        this.shots.push(s);
        return s;
    };

    Run.prototype.compactShots = function () {
        const shots = this.shots;
        let n = 0;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            if (!s.dead) shots[n++] = s; else this.shotPool.push(s);
        }
        cut(shots, n);
    };

    // --- damage to enemies ---

    Run.prototype.damage = function (m, dmg, crit, element) {
        if (!alive(m) || m.under) return;
        m.hp -= dmg;
        m.hitT = this.time;
        if (!this.quiet) {
            // A number for every crit, else one per enemy a tenth of a second, summed.
            if (crit) this.hitEvent(m, dmg, true, element);
            else {
                m.acc += dmg;
                if (this.time - m.evT >= 0.1) { this.hitEvent(m, m.acc, false, element); m.acc = 0; m.evT = this.time; }
            }
        }
        if (m.hp <= 0) this.kill(m);
    };

    Run.prototype.hitEvent = function (m, dmg, crit, element) {
        const e = this.ev('hit');
        e.id = m.id; e.kind = m.kind; e.x = m.x; e.z = m.z; e.damage = Math.max(1, Math.round(dmg)); e.crit = crit; e.element = element;
    };

    /** A quill (or leaf, buddy seed) lands: crit roll, elements. */
    Run.prototype.strike = function (m, dmg, elements, element) {
        const st = this.st, crit = this.r() < st.crit;
        const n = dmg * (crit ? st.critMul : 1);
        this.damage(m, n, crit, element);
        if (!elements || !alive(m)) { if (elements & EL_BOLT) this.zap(m, n); return; }
        const sk = this.skills;
        if (elements & EL_FIRE) {
            m.burnT = 2.5;
            m.burnDps = Math.max(m.burnDps, n * (sk.fire > 1 ? 0.55 : 0.35));
        }
        if (elements & EL_FROST) {
            m.slowT = 1.8;
            m.slowMul = m.boss || m.mini ? 0.8 : sk.frost > 1 ? 0.45 : 0.6;
        }
        if (elements & EL_POISON) {
            m.poisonN = Math.min(sk.poison > 1 ? 8 : 5, m.poisonN + 1);
            m.poisonT = 4;
            m.poisonDps = Math.max(m.poisonDps, dmg * 0.09);
        }
        if (elements & EL_BOLT) this.zap(m, n);
    };

    /** Bolt: the hit jumps to one or two enemies close by. */
    Run.prototype.zap = function (m, dmg) {
        Q.x = m.x; Q.z = m.z; Q.r = 3.5;
        const list = this.found2, n = this.near(Q, list);
        let jumps = this.skills.bolt || 0;
        for (let i = 0; i < n && jumps > 0; i++) {
            const o = list[i];
            if (o === m || !alive(o)) continue;
            jumps--;
            if (!this.quiet) {
                const e = this.ev('zap');
                e.id = m.id; e.to = o.id; e.x = m.x; e.z = m.z; e.element = 'bolt';
            }
            this.damage(o, dmg * 0.45, false, 'bolt');
        }
    };

    Run.prototype.dots = function () {
        const es = this.enemies;
        for (let i = 0; i < es.length; i++) {
            const m = es[i];
            if (!alive(m)) continue;
            if (m.burnT > 0) m.burnT -= TICK; else m.burnDps = 0;
            if (m.poisonT > 0) m.poisonT -= TICK; else { m.poisonN = 0; m.poisonDps = 0; }
            if (m.burnDps <= 0 && m.poisonN <= 0) continue;
            m.dotT -= TICK;
            if (m.dotT > 0) continue;
            m.dotT = 0.5;
            if (m.burnDps > 0) this.damage(m, m.burnDps * 0.5, false, 'fire');
            if (alive(m) && m.poisonN > 0) this.damage(m, m.poisonDps * m.poisonN * 0.5, false, 'poison');
        }
    };

    Run.prototype.kill = function (m) {
        m.hp = 0;
        m.state = 'dying'; m.t = 0; m.move = ''; m.mv = null; m.under = false; m.y = 0;
        this.gained.kills++;
        const e = this.ev('kill');
        e.id = m.id; e.kind = m.kind; e.x = m.x; e.z = m.z;
        const sk = this.skills, h = this.hero;
        if (sk.thirst && h.hp < h.maxHp && !this.over) this.heal(h.maxHp * 0.02 * sk.thirst);
        if (!m.summoned || m.boss || m.mini) this.drop(m);
        else if (this.r() < 0.5) this.addPickup('spark', m.x, m.z, 1);
        if (m.boss || m.mini) {
            if (m === this.boss) this.boss = null;
            const b = this.ev('bossdown');
            b.id = m.id; b.kind = m.kind; b.n = m.boss ? 1 : 0;
            // Its brood scatters when it falls.
            for (const o of this.enemies) if (o !== m && o.summoned && alive(o)) { o.hp = 0; o.state = 'dying'; o.t = 0; o.under = false; }
            if (m.boss) {
                const d = this.chapter.drop;
                if (d && this.owned.indexOf(d) < 0 && this.gained.drops.indexOf(d) < 0) this.gained.drops.push(d);
                this.endT = 2.2;
            }
        }
    };

    Run.prototype.drop = function (m) {
        const def = m.def, ch = this.chapter, r = this.r;
        const xp = def.xp, parts = m.boss || m.mini ? 6 : Math.min(3, xp);
        for (let i = 0; i < parts; i++) this.addPickup('spark', m.x, m.z, Math.floor(xp / parts) + (i < xp % parts ? 1 : 0));
        const coins = Math.max(1, Math.round(def.coins * ch.coinMul * (0.8 + 0.4 * r())));
        const cp = m.boss || m.mini ? 5 : 1;
        for (let i = 0; i < cp; i++) this.addPickup('coin', m.x, m.z, Math.floor(coins / cp) + (i < coins % cp ? 1 : 0));
        if (r() < (m.mini ? 1 : 0.07)) this.addPickup('heart', m.x, m.z, 1);
    };

    Run.prototype.addPickup = function (kind, x, z, n) {
        if (n <= 0) return;
        const p = this.pickupPool.pop() || newPickup();
        const a = this.r() * TAU, v = 1.5 + this.r() * 2.5;
        p.kind = kind; p.n = n; p.x = p.px = x; p.z = p.pz = z; p.vx = Math.sin(a) * v; p.vz = Math.cos(a) * v; p.t = 0; p.pull = false; p.dead = false;
        this.pickups.push(p);
    };

    Run.prototype.collect = function (p, silent) {
        const h = this.hero;
        if (p.kind === 'coin') {
            this.gained.coins += p.n;
            if (!silent) { const e = this.ev('coin'); e.n = p.n; e.x = p.x; e.z = p.z; }
        } else if (p.kind === 'spark') {
            this.addXp(p.n);
            if (!silent) { const e = this.ev('spark'); e.n = p.n; e.x = p.x; e.z = p.z; }
        } else if (p.kind === 'heart') this.heal(h.maxHp * 0.2);
    };

    Run.prototype.heal = function (n) {
        const h = this.hero, was = h.hp;
        h.hp = Math.min(h.maxHp, h.hp + n);
        const got = h.hp - was;
        if (got >= 0.5) { const e = this.ev('heal'); e.n = Math.round(got); }
    };

    Run.prototype.addXp = function (n) {
        const h = this.hero;
        if (h.level >= MAX_HERO_LEVEL) return;
        h.xp += n;
        while (h.xp >= h.need && h.level < MAX_HERO_LEVEL) {
            h.xp -= h.need;
            h.level++;
            h.need = xpNeed(h.level);
            this.queued++;
            const e = this.ev('levelup');
            e.n = h.level;
        }
        this.gained.level = h.level;
        if (this.queued > 0 && !this.pending && !this.over) this.offer('level');
    };

    // --- level ups and the owl ---

    /** Three skills to pick from, or fewer when most are full. */
    Run.prototype.options = function () {
        const r = this.r, sk = this.skills, out = [];
        for (let k = 0; k < 3; k++) {
            let sum = 0;
            for (const id of SKILL_IDS) if ((sk[id] || 0) < SKILLS[id].max && out.indexOf(id) < 0) sum += SKILLS[id].w;
            if (sum <= 0) break;
            let x = r() * sum;
            for (const id of SKILL_IDS) {
                if ((sk[id] || 0) >= SKILLS[id].max || out.indexOf(id) >= 0) continue;
                x -= SKILLS[id].w;
                if (x < 0) { out.push(id); break; }
            }
        }
        return out;
    };

    Run.prototype.offer = function (from) {
        const opts = this.options();
        if (!opts.length) {
            // Nothing left to learn: a level up heals instead.
            if (from === 'level') { this.queued = 0; this.heal(this.hero.maxHp * 0.25); }
            else this.finishOwl();
            return;
        }
        if (from === 'level') this.queued--;
        this.pending = {kind: 'level', options: opts, owl: from === 'owl'};
    };

    /** Answers a pending level up (or the owl's gift) with one of its options. */
    Run.prototype.choose = function (id) {
        const p = this.pending;
        if (!p || p.kind !== 'level' || p.options.indexOf(id) < 0) return false;
        this.pending = null;
        this.learn(id);
        if (p.owl) this.finishOwl();
        if (this.queued > 0 && !this.pending) this.offer('level');
        return true;
    };

    Run.prototype.learn = function (id) {
        const sk = this.skills;
        sk[id] = (sk[id] || 0) + 1;
        this.order.push(id);
        const e = this.ev('skill');
        e.kind = id; e.n = sk[id];
        if (SKILLS[id].kind === 'element') {
            let mask = 0;
            for (let i = 0; i < ELEMENTS.length; i++) if (sk[ELEMENTS[i]]) mask |= 1 << i;
            this.st.elements = mask;
            this.st.element = id;
        }
        this.derive();
        if (id === 'vigor') this.heal(this.hero.maxHp * 0.3);
        if (id === 'shield') this.hero.shieldT = 0;
        if (id === 'buddy' || id === 'leaves') this.makeBuddies();
    };

    /** The Old Owl's offer: 'heal' or 'skill'. */
    Run.prototype.owl = function (choice) {
        const p = this.pending;
        if (!p || p.kind !== 'owl') return false;
        this.pending = null;
        if (choice === 'skill') { this.offer('owl'); return true; }
        this.heal(this.hero.maxHp * 0.5);
        this.finishOwl();
        return true;
    };

    Run.prototype.finishOwl = function () {
        const room = this.room;
        if (room.kind !== 'owl' || room.owlDone) return;
        room.owlDone = true;
        room.open = true;
        this.ev('open');
    };

    // --- enemies ---

    Run.prototype.ai = function () {
        const h = this.hero, es = this.enemies;
        for (let i = 0; i < es.length; i++) {
            const m = es[i];
            m.px = m.x; m.pz = m.z;
            m.t += TICK;
            if (m.state === 'dying') continue;
            let sf = 1;
            if (m.slowT > 0) { m.slowT -= TICK; sf = m.slowMul; }
            if (m.state === 'idle') {
                if (m.t < m.wake) continue;
                m.state = 'walk'; m.t = 0;
            }
            const phases = m.def.phases;
            if (phases.length > 1) {
                const want = Math.min(phases.length, 1 + Math.floor((1 - m.hp / m.maxHp) * phases.length + 1e-9));
                if (want > m.phase) {
                    // A move under way still counts itself done (finish adds one), so start one back.
                    m.phase = want; m.mi = m.state === 'walk' || m.state === 'under' || m.state === 'stun' ? 0 : -1;
                    if (m.state === 'walk') m.cd = Math.min(m.cd, 0.5);
                    const e = this.ev('phase');
                    e.id = m.id; e.kind = m.kind; e.n = want;
                }
                const bg = phases[m.phase - 1].bg;
                if (bg) {
                    m.bgT -= TICK * sf;
                    if (m.bgT <= 0) { m.bgT = bg.every; this.emit(m, bg); }
                }
            }
            switch (m.state) {
                case 'walk':
                    this.walk(m, sf);
                    m.cd -= TICK * sf;
                    if (m.cd <= 0) this.begin(m);
                    break;
                case 'windup': this.windup(m); break;
                case 'attack': this.emitting(m); break;
                case 'dash': this.dashing(m); break;
                case 'charge': this.charging(m); break;
                case 'hop': this.hopping(m); break;
                case 'under': this.burrowing(m, sf); break;
                case 'stun': if (m.t >= m.go) { m.state = 'walk'; m.t = 0; } break;
            }
            if (!m.under && m.y < 0.4 && h.inv <= 0) {
                const dx = h.x - m.x, dz = h.z - m.z, rr = m.radius + h.radius * 0.8;
                if (dx * dx + dz * dz < rr * rr) this.hurtHero(m.dmg, m.id, m.kind);
            }
            if (this.over) return;
        }
    };

    const NEEDS_SIGHT = {aim: true, stream: true, wall: true};

    Run.prototype.begin = function (m) {
        const moves = m.def.phases[m.phase - 1].moves, mv = moves[m.mi % moves.length], h = this.hero;
        if (NEEDS_SIGHT[mv.p] && !this.sees(m)) {
            // Cannot see him: wait a little, then go on to the next move (a rooted critter at once).
            m.cd = 0.3;
            if (m.def.ai === 'still' || ++m.blind >= 3) { m.mi++; m.blind = 0; }
            return;
        }
        m.blind = 0;
        if (mv.p === 'summon' && this.countSummons() >= 6) { m.mi++; m.cd = 0.2; return; }
        m.mv = mv; m.move = mv.p; m.state = 'windup'; m.t = 0;
        m.aim = Math.atan2(h.x - m.x, h.z - m.z);
        m.angle = m.aim;
    };

    Run.prototype.countSummons = function () {
        let n = 0;
        for (const o of this.enemies) if (o.summoned && alive(o)) n++;
        return n;
    };

    Run.prototype.windup = function (m) {
        const mv = m.mv, h = this.hero;
        // A charge or dash keeps lining up until a moment before it goes, then holds its line.
        if (m.t < mv.windup - (mv.lock || 0.25) || (mv.p !== 'dash' && mv.p !== 'charge')) {
            m.aim = Math.atan2(h.x - m.x, h.z - m.z);
            m.angle = m.aim;
        }
        if (m.t < mv.windup) return;
        m.t = 0;
        switch (mv.p) {
            case 'spiral': case 'stream':
                m.state = 'attack'; m.emitT = 0; m.emitN = 0; m.subT = mv.sub ? mv.sub.every * 0.5 : 0;
                this.fireEvent(m, mv.p);
                return;
            case 'dash':
                m.state = 'dash'; m.vx = Math.sin(m.aim) * mv.speed; m.vz = Math.cos(m.aim) * mv.speed; m.go = mv.dist / mv.speed;
                return;
            case 'charge':
                m.state = 'charge'; m.vx = Math.sin(m.aim); m.vz = Math.cos(m.aim); m.go = mv.time;
                return;
            case 'hop': {
                m.state = 'hop'; m.ox = m.x; m.oz = m.z;
                const d = Math.sqrt((h.x - m.x) * (h.x - m.x) + (h.z - m.z) * (h.z - m.z)) || 1;
                // Lands near Quillby, never on top of him.
                const go = Math.min(mv.dist, Math.max(0, d - m.radius - 3));
                this.landing(m, m.x + Math.sin(m.aim) * go, m.z + Math.cos(m.aim) * go);
                return;
            }
            case 'burrow': {
                m.state = 'under'; m.under = true; m.go = mv.time;
                // Comes up beside Quillby, not under him.
                const a = this.r() * TAU, R = 2.6 + this.r() * 1.2;
                this.landing(m, h.x + Math.sin(a) * R, h.z + Math.cos(a) * R);
                return;
            }
            default:
                this.emit(m, mv);
                this.finish(m);
        }
    };

    /** Picks a floor spot for a hop or a burrow near (x, z); sets tx, tz. */
    Run.prototype.landing = function (m, x, z) {
        const grid = this.room.grid, r = m.radius;
        const lx = HW - r - 0.05, lz = HH - r - 0.05;
        for (let k = 0; k < 6; k++) {
            const t = 1 - k / 6;
            let tx = m.x + (x - m.x) * t, tz = m.z + (z - m.z) * t;
            tx = Math.max(-lx, Math.min(lx, tx)); tz = Math.max(-lz, Math.min(lz, tz));
            if (fits(grid, tx, tz, r)) { m.tx = tx; m.tz = tz; return; }
        }
        m.tx = m.x; m.tz = m.z;
    };

    /** Whether a body of radius r at (x, z) stands on floor only. */
    function fits(grid, x, z, r) {
        const e = r * 0.9, c0 = Math.max(0, cellCol(x - e)), c1 = Math.min(ROOM_W - 1, cellCol(x + e));
        const r0 = Math.max(0, cellRow(z - e)), r1 = Math.min(ROOM_H - 1, cellRow(z + e));
        for (let row = r0; row <= r1; row++) for (let c = c0; c <= c1; c++) if (grid[row * ROOM_W + c] !== FLOOR) return false;
        return true;
    }

    Run.prototype.finish = function (m) {
        const mv = m.mv;
        if (mv && mv.then) this.emit(m, mv.then);
        m.state = 'walk'; m.t = 0; m.move = ''; m.mv = null;
        m.cd = (mv ? mv.cd : 1) * m.pace;
        m.mi++;
    };

    Run.prototype.fireEvent = function (m, pattern) {
        const e = this.ev('fire');
        e.id = m.id; e.kind = m.kind; e.pattern = pattern; e.x = m.x; e.z = m.z; e.angle = m.aim;
    };

    Run.prototype.emitting = function (m) {
        const mv = m.mv, h = this.hero;
        if (mv.p === 'spiral') {
            m.emitT -= TICK;
            while (m.emitT <= 0) {
                m.emitT += mv.every;
                for (let k = 0; k < mv.arms; k++) this.bullet(m, m.spin + (k * TAU) / mv.arms, mv.speed, mv.b);
                m.spin += mv.spin * mv.every;
            }
            if (mv.sub) {
                m.subT -= TICK;
                if (m.subT <= 0) { m.subT = mv.sub.every; this.emit(m, mv.sub); }
            }
            if (m.t >= mv.time) this.finish(m);
        } else {
            m.aim = Math.atan2(h.x - m.x, h.z - m.z);
            m.angle = m.aim;
            m.emitT -= TICK;
            if (m.emitT <= 0) {
                m.emitT = mv.every;
                this.bullet(m, m.aim, mv.speed, mv.b);
                m.emitN++;
            }
            if (m.emitN >= mv.n) this.finish(m);
        }
    };

    /** An instant pattern from m. */
    Run.prototype.emit = function (m, pt) {
        const h = this.hero;
        const aim = Math.atan2(h.x - m.x, h.z - m.z);
        switch (pt.p) {
            case 'aim': {
                const n = pt.n || 1, arc = pt.arc || 0;
                for (let k = 0; k < n; k++) this.bullet(m, aim + (n > 1 ? (k / (n - 1) - 0.5) * arc : 0), pt.speed, pt.b);
                m.aim = aim;
                break;
            }
            case 'ring': {
                const n = pt.n;
                for (let k = 0; k < n; k++) this.bullet(m, m.spin + (k * TAU) / n, pt.speed, pt.b);
                m.spin += pt.turn || Math.PI / n;
                break;
            }
            case 'wall': {
                // A line across the way to Quillby; the gap sits a step or two off his line.
                const n = pt.n, sp = pt.spacing, dx = Math.sin(aim), dz = Math.cos(aim), qx = Math.cos(aim), qz = -Math.sin(aim);
                const c = Math.round(((h.x - m.x) * qx + (h.z - m.z) * qz) / sp + (n - 1) / 2);
                const off = (this.r() < 0.5 ? -1 : 1) * (1 + Math.floor(this.r() * 2));
                let g0 = off > 0 ? c + off : c + off - pt.gap + 1;
                g0 = Math.max(1, Math.min(n - 1 - pt.gap, g0));
                for (let k = 0; k < n; k++) {
                    if (k >= g0 && k < g0 + pt.gap) continue;
                    const o = (k - (n - 1) / 2) * sp;
                    const b = this.bulletAt(m.x + qx * o + dx * m.radius, m.z + qz * o + dz * m.radius, aim, pt.speed, pt.b, m.shotDmg);
                    if (b) { b.owner = m.id; b.from = m.kind; if (!this.inRoom(b.x, b.z)) b.dead = true; }
                }
                m.aim = aim;
                break;
            }
            case 'lob': {
                // Where Quillby will be if he keeps running (`lead` of the way), and around it.
                const n = pt.n, lead = (pt.lead || 0) * pt.time;
                for (let k = 0; k < n; k++) {
                    let tx = h.x + h.vx * lead, tz = h.z + h.vz * lead;
                    if (k > 0) { const a = aim + ((k - 1) / Math.max(1, n - 1)) * TAU + 0.4; tx += Math.sin(a) * pt.spread; tz += Math.cos(a) * pt.spread; }
                    this.lob(m, tx, tz, pt.time, pt.b, pt.split || 0);
                }
                break;
            }
            case 'summon': {
                for (let k = 0; k < pt.n; k++) {
                    const kind = pt.kinds[k % pt.kinds.length], a = this.r() * TAU, R = m.radius + 1;
                    let x = m.x + Math.sin(a) * R, z = m.z + Math.cos(a) * R;
                    x = Math.max(-HW + 0.6, Math.min(HW - 0.6, x)); z = Math.max(-HH + 0.6, Math.min(HH - 0.6, z));
                    const c = cellCol(x), row = cellRow(z);
                    if (!ENEMIES[kind].fly && this.room.grid[row * ROOM_W + c] !== FLOOR) { x = m.x; z = m.z; }
                    this.spawn(kind, x, z, 0.6, true);
                }
                break;
            }
        }
        if (pt.p !== 'summon') this.fireEvent(m, pt.p);
    };

    Run.prototype.inRoom = (x, z) => x > -HW && x < HW && z > -HH && z < HH;

    Run.prototype.bullet = function (m, a, speed, kind) {
        const b = this.bulletAt(m.x + Math.sin(a) * m.radius * 0.7, m.z + Math.cos(a) * m.radius * 0.7, a, speed, kind, m.shotDmg);
        if (b) { b.owner = m.id; b.from = m.kind; }
        return b;
    };

    Run.prototype.bulletAt = function (x, z, a, speed, kind, dmg) {
        if (this.bullets.length >= MAX_BULLETS) return null;
        const b = this.bulletPool.pop() || newBullet();
        const v = speed * this.bulletMul;
        b.x = b.px = x; b.z = b.pz = z; b.y = 0.55; b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; b.angle = a;
        b.r = BULLETS[kind] || 0.2; b.kind = kind; b.dmg = dmg; b.t = 0; b.life = 9; b.lob = false; b.split = 0; b.miss = false; b.dead = false;
        b.accel = kind === 'bubble' ? -0.18 : 0;
        b.owner = 0; b.from = '';
        this.bullets.push(b);
        return b;
    };

    Run.prototype.lob = function (m, tx, tz, time, kind, split) {
        if (this.bullets.length >= MAX_BULLETS) return;
        const b = this.bulletPool.pop() || newBullet();
        tx = Math.max(-HW + 0.3, Math.min(HW - 0.3, tx)); tz = Math.max(-HH + 0.3, Math.min(HH - 0.3, tz));
        b.x = b.px = b.ox = m.x; b.z = b.pz = b.oz = m.z; b.tx = tx; b.tz = tz; b.y = 0.6;
        time /= this.bulletMul / this.chapter.bulletMul;
        b.vx = (tx - m.x) / time; b.vz = (tz - m.z) / time; b.angle = Math.atan2(tx - m.x, tz - m.z);
        b.r = BULLETS[kind] || 0.7; b.kind = kind; b.dmg = m.shotDmg; b.t = 0; b.life = time; b.lob = true; b.split = split; b.miss = false; b.dead = false; b.accel = 0;
        b.owner = m.id; b.from = m.kind;
        this.bullets.push(b);
    };

    Run.prototype.walk = function (m, sf) {
        const h = this.hero, def = m.def;
        const dx = h.x - m.x, dz = h.z - m.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
        const v = m.speed * sf * TICK;
        switch (def.ai) {
            case 'crawl': case 'chase':
                if (d > (def.keep || 0) + m.radius + h.radius) {
                    const dir = this.seekDir(m);
                    m.x += dir.x * v; m.z += dir.z * v;
                    m.angle = Math.atan2(dir.x, dir.z);
                }
                break;
            case 'kite': {
                let mx, mz;
                if (d < def.keep - 1.2) { mx = -dx / d; mz = -dz / d; }
                else if (d > def.keep + 1.5 || !this.sees(m)) { const dir = this.seekDir(m); mx = dir.x; mz = dir.z; }
                else { mx = (-dz / d) * m.strafe; mz = (dx / d) * m.strafe; }
                m.strafeT -= TICK;
                if (m.strafeT <= 0) { m.strafe = -m.strafe; m.strafeT = 1.2 + this.r() * 1.5; }
                const x0 = m.x, z0 = m.z;
                m.x += mx * v; m.z += mz * v;
                this.collide(m, false);
                if ((m.x - x0) * (m.x - x0) + (m.z - z0) * (m.z - z0) < v * v * 0.1) { m.strafe = -m.strafe; m.strafeT = 1 + this.r(); }
                m.angle = Math.atan2(dx, dz);
                break;
            }
            case 'hover': case 'weave': case 'boss': {
                // Circle Quillby at `keep`, weaving; bosses hold the top half.
                const keep = def.keep || 4;
                m.orb += TICK * (def.ai === 'weave' ? 0.7 : 0.35) * m.strafe;
                let tx = h.x + Math.sin(m.orb) * keep, tz = h.z + Math.cos(m.orb) * keep;
                if (def.ai === 'boss') { tx = h.x * 0.5 + Math.sin(m.orb) * 1.5; tz = Math.min(h.z - keep, 0.5); }
                tx = Math.max(-HW + m.radius + 0.3, Math.min(HW - m.radius - 0.3, tx));
                tz = Math.max(-HH + m.radius + 0.3, Math.min(HH - m.radius - 0.3, tz));
                let mx = tx - m.x, mz = tz - m.z;
                const ml = Math.sqrt(mx * mx + mz * mz);
                if (ml > 0.2) {
                    mx /= ml; mz /= ml;
                    const w = Math.sin(m.t * (def.ai === 'weave' ? 5 : 2.5) + m.wob) * (def.ai === 'weave' ? 0.9 : 0.5);
                    const ax = mx - mz * w, az = mz + mx * w, al = Math.sqrt(ax * ax + az * az) || 1;
                    const go = Math.min(v, ml);
                    m.x += (ax / al) * go; m.z += (az / al) * go;
                }
                m.angle = Math.atan2(dx, dz);
                break;
            }
            default:
                m.angle = Math.atan2(dx, dz);
        }
        this.separate(m);
        if (m.fly) this.bound(m, false);
        else this.collide(m, false);
    };

    /** Shoulder to shoulder: pushed apart from neighbours on the same level. */
    Run.prototype.separate = function (m) {
        if (m.radius > MAXR) return;
        const es = this.enemies, head = this.head, next = this.next;
        const c0 = Math.max(0, ((m.x - 1.5 + HW) / CELL) | 0), c1 = Math.min(GX - 1, ((m.x + 1.5 + HW) / CELL) | 0);
        const r0 = Math.max(0, ((m.z - 1.5 + HH) / CELL) | 0), r1 = Math.min(GZ - 1, ((m.z + 1.5 + HH) / CELL) | 0);
        for (let row = r0; row <= r1; row++) {
            for (let col = c0; col <= c1; col++) {
                for (let j = head[row * GX + col]; j !== -1; j = next[j]) {
                    const o = es[j];
                    if (o === m || o.fly !== m.fly || !alive(o) || o.under) continue;
                    const ox = m.x - o.x, oz = m.z - o.z, rr = m.radius + o.radius, dd = ox * ox + oz * oz;
                    if (dd >= rr * rr || dd < 1e-8) continue;
                    const dl = Math.sqrt(dd), push = ((rr - dl) / dl) * 0.3;
                    m.x += ox * push; m.z += oz * push;
                }
            }
        }
    };

    Run.prototype.dashing = function (m) {
        m.x += m.vx * TICK; m.z += m.vz * TICK;
        const x0 = m.x, z0 = m.z;
        if (m.fly) this.bound(m, false); else this.collide(m, false);
        const hit = Math.abs(m.x - x0) + Math.abs(m.z - z0) > 1e-4;
        if (m.t >= m.go || hit) this.finish(m);
    };

    Run.prototype.charging = function (m) {
        const mv = m.mv, v = mv.speed * TICK;
        const x0 = m.x + m.vx * v, z0 = m.z + m.vz * v;
        m.x = x0; m.z = z0;
        this.collide(m, false);
        const blocked = Math.abs(m.x - x0) + Math.abs(m.z - z0) > v * 0.3;
        if (blocked) {
            // Crashed into a rock or a wall: dazed for a moment.
            if (mv.then) this.emit(m, mv.then);
            m.state = 'stun'; m.t = 0; m.go = 0.8; m.move = ''; m.mv = null; m.cd = mv.cd * m.pace; m.mi++;
            return;
        }
        if (m.t >= m.go) this.finish(m);
    };

    Run.prototype.hopping = function (m) {
        const mv = m.mv, k = Math.min(1, m.t / mv.time);
        m.x = m.ox + (m.tx - m.ox) * k; m.z = m.oz + (m.tz - m.oz) * k;
        m.y = 4 * (0.6 + mv.dist * 0.15) * k * (1 - k);
        if (k >= 1) { m.y = 0; this.finish(m); }
    };

    Run.prototype.burrowing = function (m, sf) {
        // Underground it heads for its spot; it cannot be hit or bump into anything.
        const dx = m.tx - m.x, dz = m.tz - m.z, d = Math.sqrt(dx * dx + dz * dz), v = m.speed * sf * TICK;
        if (d > v) { m.x += (dx / d) * v; m.z += (dz / d) * v; } else { m.x = m.tx; m.z = m.tz; }
        if (m.t >= m.go && d <= v + 0.05) {
            m.under = false;
            this.collide(m, false);
            m.state = 'walk'; m.t = 0; m.move = ''; m.mv = null; m.mi++; m.cd = 0;
        }
    };

    // --- bullets ---

    Run.prototype.bulletStep = function () {
        const h = this.hero, bs = this.bullets, grid = this.room.grid;
        for (let i = 0; i < bs.length; i++) {
            const b = bs[i];
            if (b.dead) continue;
            b.px = b.x; b.pz = b.z;
            b.t += TICK;
            if (b.lob) {
                const k = Math.min(1, b.t / b.life);
                b.x = b.ox + (b.tx - b.ox) * k; b.z = b.oz + (b.tz - b.oz) * k;
                b.y = 0.6 + 3.2 * k * (1 - k);
                if (k < 1) continue;
                b.dead = true;
                const dx = h.x - b.x, dz = h.z - b.z, rr = b.r + HIT_R;
                if (dx * dx + dz * dz < rr * rr) this.hurtHero(b.dmg, b.owner, b.from);
                if (b.split) for (let s = 0; s < b.split; s++) {
                    const nb = this.bulletAt(b.x, b.z, (s / b.split) * TAU + b.t, 2.6, 'orb', b.dmg * 0.7);
                    if (nb) { nb.y = 0.4; nb.owner = b.owner; nb.from = b.from; }
                }
                continue;
            }
            if (b.accel) {
                const f = 1 + b.accel * TICK, sp2 = b.vx * b.vx + b.vz * b.vz;
                if (sp2 > 2.2 * 2.2 || b.accel > 0) { b.vx *= f; b.vz *= f; }
            }
            b.x += b.vx * TICK; b.z += b.vz * TICK;
            if (b.t > b.life || b.x < -HW || b.x > HW || b.z < -HH || b.z > HH) { b.dead = true; continue; }
            const c = grid[cellRow(b.z) * ROOM_W + cellCol(b.x)];
            if (c === ROCK || c === HEDGE) { b.dead = true; continue; }
            if (b.miss) continue;
            const dx = h.x - b.x, dz = h.z - b.z, rr = b.r + HIT_R;
            if (dx * dx + dz * dz < rr * rr) {
                const got = this.hurtHero(b.dmg, b.owner, b.from);
                if (got === 2) b.miss = true;
                else if (got === 1) b.dead = true;
            }
        }
        let n = 0;
        for (let i = 0; i < bs.length; i++) {
            const b = bs[i];
            if (!b.dead) bs[n++] = b; else this.bulletPool.push(b);
        }
        cut(bs, n);
    };

    /** 0: no effect (grace), 1: hit or blocked, 2: dodged (the bullet flies on). */
    Run.prototype.hurtHero = function (dmg, id, from) {
        const h = this.hero;
        if (this.over || h.hp <= 0 || h.inv > 0) return 0;
        if (this.st.shield && h.shieldT <= 0) {
            h.shieldT = this.st.shield; h.inv = 0.4; h.shield = false;
            const e = this.ev('block'); e.id = id;
            return 1;
        }
        if (this.st.dodge > 0 && this.r() < this.st.dodge) {
            h.inv = 0.2;
            const e = this.ev('dodge'); e.id = id;
            return 2;
        }
        const n = dmg * (1 - this.st.armor);
        h.hp -= n;
        h.inv = HURT_INV;
        const e = this.ev('hurt');
        e.damage = Math.max(1, Math.round(n)); e.id = id; e.kind = from || '';
        if (h.hp <= 0) {
            h.hp = 0;
            this.over = true;
            this.won = false;
            this.ev('dead');
        }
        return 1;
    };

    // --- Quillby's shots ---

    Run.prototype.shotStep = function () {
        const h = this.hero, shots = this.shots, grid = this.room.grid, list = this.found;
        for (let i = 0; i < shots.length; i++) {
            const s = shots[i];
            if (s.dead) continue;
            s.px = s.x; s.pz = s.z;
            s.t += TICK;
            if (s.kind === 'orbit') { this.orbit(s); continue; }
            if (s.t > s.life) { s.dead = true; continue; }
            if (s.kind === 'leaf') {
                s.angle += 16 * TICK;
                if (s.phase === 0) {
                    s.x += s.vx * TICK; s.z += s.vz * TICK;
                    s.travel += 11 * TICK;
                    if (s.travel >= s.range || !this.inRoom(s.x, s.z)) { s.phase = 1; s.hitN = 0; }
                } else {
                    const dx = h.x - s.x, dz = h.z - s.z, d = Math.sqrt(dx * dx + dz * dz), v = 13 * TICK;
                    if (d <= v + 0.3) { s.dead = true; continue; }
                    s.x += (dx / d) * v; s.z += (dz / d) * v;
                }
            } else {
                s.x += s.vx * TICK; s.z += s.vz * TICK;
                const out = !this.inRoom(s.x, s.z), c = out ? ROCK : grid[cellRow(s.z) * ROOM_W + cellCol(s.x)];
                if (c === ROCK || c === HEDGE) {
                    if (s.bounce > 0 && this.reflect(s)) { s.bounce--; s.dmg *= 0.85; }
                    else { s.dead = true; continue; }
                }
            }
            const n = this.near(s, list);
            for (let j = 0; j < n; j++) {
                const m = list[j];
                if (this.wasHit(s, m.id)) continue;
                this.remember(s, m.id);
                if (s.kind === 'acorn') {
                    this.strike(m, s.dmg, s.elements, s.element);
                    Q.x = s.x; Q.z = s.z; Q.r = s.splash;
                    const around = this.found2, na = this.near(Q, around);
                    for (let k = 0; k < na; k++) if (around[k] !== m) this.damage(around[k], s.dmg * 0.6, false, s.element);
                    if (!this.quiet) { const e = this.ev('splash'); e.x = s.x; e.z = s.z; e.n = s.splash; }
                    s.dead = true;
                    break;
                }
                this.strike(m, s.dmg, s.elements, s.element);
                if (s.kind === 'leaf') continue;
                if (s.rico > 0) {
                    const o = this.nearestTo(s, 6, m.id);
                    if (o && !this.wasHit(s, o.id)) {
                        const a = Math.atan2(o.x - s.x, o.z - s.z), sp = Math.sqrt(s.vx * s.vx + s.vz * s.vz);
                        s.vx = Math.sin(a) * sp; s.vz = Math.cos(a) * sp; s.angle = a; s.rico--; s.dmg *= 0.8; s.t = Math.min(s.t, 0.6);
                        break;
                    }
                }
                if (s.pierce) { s.dmg *= 0.8; continue; }
                s.dead = true;
                break;
            }
        }
        this.compactShots();
    };

    Run.prototype.wasHit = function (s, id) {
        for (let k = 0; k < s.hitN && k < 8; k++) if (s.hits[k] === id) return true;
        return false;
    };
    Run.prototype.remember = function (s, id) { s.hits[s.hitN & 7] = id; s.hitN++; };

    /** Bounces a shot off the cell it entered; false if it cannot tell how. */
    const shotBlocked = (grid, x, z) => x <= -HW || x >= HW || z <= -HH || z >= HH || ((SHOT_MASK >> grid[cellRow(z) * ROOM_W + cellCol(x)]) & 1) === 1;
    Run.prototype.reflect = function (s) {
        const grid = this.room.grid;
        const bx = shotBlocked(grid, s.x, s.pz), bz = shotBlocked(grid, s.px, s.z);
        if (bx) s.vx = -s.vx;
        if (bz) s.vz = -s.vz;
        if (!bx && !bz) { s.vx = -s.vx; s.vz = -s.vz; }
        s.x = s.px; s.z = s.pz;
        s.angle = Math.atan2(s.vx, s.vz);
        s.hitN = 0;
        return true;
    };

    Run.prototype.orbit = function (s) {
        const h = this.hero, count = 2 * (this.skills.leaves || 1);
        const a = this.time * 3.6 + (s.k * TAU) / count;
        s.x = h.x + Math.sin(a) * 1.5; s.z = h.z + Math.cos(a) * 1.5; s.angle = a + Math.PI / 2;
        const list = this.found, n = this.near(s, list);
        for (let j = 0; j < n; j++) {
            const m = list[j];
            if (m.leafT > this.time) continue;
            m.leafT = this.time + 0.35;
            this.strike(m, this.st.dmg * 0.5, 0, 'leaf');
        }
    };

    // --- buddies ---

    Run.prototype.buddyStep = function () {
        const h = this.hero, bs = this.buddies;
        for (let i = 0; i < bs.length; i++) {
            const b = bs[i];
            b.px = b.x; b.pz = b.z;
            b.t += TICK;
            if (b.kind === 'bee') { this.bee(b); continue; }
            // Follows a little behind Quillby's shoulder.
            const side = b.slot % 2 ? 1 : -1, back = 0.55 + 0.25 * (b.slot >> 1);
            const ha = h.angle, fx = h.x - Math.sin(ha) * back + Math.cos(ha) * side * 0.7, fz = h.z - Math.cos(ha) * back - Math.sin(ha) * side * 0.7;
            b.x += (fx - b.x) * 0.18; b.z += (fz - b.z) * 0.18;
            b.y = 1 + Math.sin(b.t * 3 + b.slot) * 0.12;
            if (b.kind === 'ladybug') {
                const heal = gearStats('ladybug', b.lvl).heal * TICK;
                if (h.hp < h.maxHp) { h.hp = Math.min(h.maxHp, h.hp + heal); h.healAcc += heal; }
                if (h.healAcc >= 5) { const e = this.ev('heal'); e.n = Math.round(h.healAcc); e.kind = 'ladybug'; h.healAcc = 0; }
                b.angle = h.angle;
                continue;
            }
            b.cd -= TICK;
            const t = this.nearestTo(b, 9, 0);
            if (t) b.angle = Math.atan2(t.x - b.x, t.z - b.z); else b.angle = h.angle;
            if (b.cd > 0 || !t) continue;
            const sparrow = b.kind === 'sparrow', g = sparrow ? gearStats('sparrow', b.lvl) : null;
            b.cd = sparrow ? g.interval : 0.75;
            const s = this.addShot('seed', b.x, b.z, b.angle, 13, sparrow ? g.dmg * (1 + 0.25 * (this.skills.power || 0)) : this.st.dmg * 0.45);
            s.r = 0.13; s.life = 1.2;
        }
    };

    Run.prototype.bee = function (b) {
        const h = this.hero, g = gearStats('bee', b.lvl);
        let t = this.findEnemy(b.target);
        if (t && (t.x - h.x) * (t.x - h.x) + (t.z - h.z) * (t.z - h.z) > (g.reach + 1) * (g.reach + 1)) t = null;
        if (!t) { t = this.nearestTo(h, g.reach, 0); b.target = t ? t.id : 0; }
        const tx = t ? t.x : h.x + 0.7, tz = t ? t.z : h.z - 0.5;
        const dx = tx - b.x, dz = tz - b.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-6, v = 9 * TICK;
        if (d > v) { b.x += (dx / d) * v; b.z += (dz / d) * v; }
        b.angle = Math.atan2(dx, dz);
        b.y = 0.9 + Math.sin(b.t * 9) * 0.1;
        b.cd -= TICK;
        if (t && d < t.radius + 0.4 && b.cd <= 0) {
            b.cd = 0.55;
            this.strike(t, g.dmg * (1 + 0.25 * (this.skills.power || 0)), 0, 'bee');
        }
    };

    // --- pickups ---

    Run.prototype.pickupStep = function () {
        const h = this.hero, ps = this.pickups, room = this.room, mag = this.st.magnet;
        for (let i = 0; i < ps.length; i++) {
            const p = ps[i];
            p.px = p.x; p.pz = p.z;
            p.t += TICK;
            const dx = h.x - p.x, dz = h.z - p.z, d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
            if (!p.pull && p.t > 0.4 && (room.cleared || d < mag || (p.kind === 'heart' && d < 1.2))) p.pull = true;
            if (p.pull) {
                const v = Math.min(d, (6 + p.t * 6) * TICK);
                p.x += (dx / d) * v; p.z += (dz / d) * v;
            } else {
                p.x += p.vx * TICK; p.z += p.vz * TICK;
                p.vx *= 0.86; p.vz *= 0.86;
                if (p.x < -HW + 0.3) p.x = -HW + 0.3; else if (p.x > HW - 0.3) p.x = HW - 0.3;
                if (p.z < -HH + 0.3) p.z = -HH + 0.3; else if (p.z > HH - 0.3) p.z = HH - 0.3;
            }
            if (d < h.radius + 0.3 && (p.t > 0.4 || p.pull)) { p.dead = true; this.collect(p, false); }
        }
        let n = 0;
        for (let i = 0; i < ps.length; i++) {
            const p = ps[i];
            if (!p.dead) ps[n++] = p; else this.pickupPool.push(p);
        }
        cut(ps, n);
    };

    // --- the step ---

    Run.prototype.sweep = function () {
        const es = this.enemies;
        let n = 0;
        for (let i = 0; i < es.length; i++) {
            const m = es[i];
            if (m.state === 'dying' && m.t > 0.7) { m.mv = null; this.enemyPool.push(m); if (m === this.boss) this.boss = null; } else es[n++] = m;
        }
        cut(es, n);
    };

    Run.prototype.checkClear = function () {
        const room = this.room;
        if (room.cleared || room.kind === 'owl') return;
        for (let i = 0; i < this.enemies.length; i++) if (alive(this.enemies[i])) return;
        room.cleared = true;
        this.gained.rooms = room.index + 1;
        for (const b of this.bullets) b.dead = true;
        if (room.kind === 'boss') return;
        room.open = true;
        this.ev('open');
    };

    /** Holds still: positions settle so the renderer does not smear a pause. */
    Run.prototype.hold = function () {
        const h = this.hero;
        h.px = h.x; h.pz = h.z;
        for (const m of this.enemies) { m.px = m.x; m.pz = m.z; }
        for (const b of this.bullets) { b.px = b.x; b.pz = b.z; }
        for (const s of this.shots) { s.px = s.x; s.pz = s.z; }
        for (const p of this.pickups) { p.px = p.x; p.pz = p.z; }
        for (const b of this.buddies) { b.px = b.x; b.pz = b.z; }
    };

    /** One TICK. input: {x, z} in [-1, 1] where Quillby should run; none (or zero) stands and shoots. */
    Run.prototype.step = function (input) {
        // Read by the page right after each step, so one array serves every tick.
        cut(this.events, 0);
        if (this.pending) { this.hold(); return; }
        if (this.over) {
            this.hold();
            for (const m of this.enemies) m.t += TICK;
            this.sweep();
            return;
        }
        this.time += TICK;
        const room = this.room, h = this.hero;
        room.t += TICK;
        this.moveHero(input);
        if (room.open && h.z < -HH - 0.5) {
            if (this.stage + 1 < STAGES.length) this.enter(this.stage + 1);
            return;
        }
        if (room.kind === 'owl') {
            if (!room.owlDone && !this.pending) {
                const dx = h.x - room.owl.x, dz = h.z - room.owl.z;
                if (dx * dx + dz * dz < 2.4 * 2.4) { this.pending = {kind: 'owl'}; this.ev('owl'); }
            }
            for (const s of this.shots) { s.px = s.x; s.pz = s.z; }
            this.orbitAll();
            this.buddyStep();
            this.pickupStep();
            return;
        }
        if (this.st.shield) { if (h.shieldT > 0) h.shieldT -= TICK; h.shield = h.shieldT <= 0; }
        this.updateFlow();
        this.index();
        this.ai();
        if (this.over) { this.sweep(); return; }
        this.index();
        this.bulletStep();
        if (this.over) { this.sweep(); return; }
        this.attack();
        this.shotStep();
        this.buddyStep();
        this.dots();
        this.pickupStep();
        this.sweep();
        this.checkClear();
        if (this.endT > 0) {
            this.endT -= TICK;
            if (this.endT <= 0) {
                this.over = true;
                this.won = true;
                for (const p of this.pickups) { this.collect(p, true); this.pickupPool.push(p); }
                cut(this.pickups, 0);
                this.gained.rooms = ROOMS_PER_CHAPTER;
                this.ev('clear');
            }
        }
    };

    const api = {TICK, ROOM_W, ROOM_H, MAX_LEVEL, MAX_HERO_LEVEL, CHAPTERS, ROOMS_PER_CHAPTER, STAGES, GATE_HALF, FIRST_SHOT, HERO_R, HIT_R,
        FLOOR, ROCK, HEDGE, WATER, ENEMIES, SKILLS, GEAR, BULLETS, ELEMENTS, TEMPLATES, START_LOADOUT,
        hashSeed, rng, heroStats, levelCost, gearStats, gains, gearText, makeRoom, lineClear, xpNeed, normLoadout, Run};
    root.QuillEngine = api;
    if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
