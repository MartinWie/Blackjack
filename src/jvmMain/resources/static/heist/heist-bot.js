/** Heist Hop's bots think here, off the page's thread: a placement tries several solves. */
importScripts(`heist-engine.js${self.location.search}`);

self.onmessage = (e) => {
    const {id, op, data} = e.data;
    self.postMessage({id, out: self.HeistEngine.botOp(op, data)});
};
