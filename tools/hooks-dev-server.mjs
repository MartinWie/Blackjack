// Hookmaw while it is built: the shared dev server (tools/game-dev-server.mjs) for GAME=hooks.
//
//   PORT=8101 node tools/hooks-dev-server.mjs     → http://localhost:8101/hooks
process.env.GAME = 'hooks';
await import('./game-dev-server.mjs');
