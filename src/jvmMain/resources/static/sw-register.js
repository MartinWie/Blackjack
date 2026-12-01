if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(() => {
            /* http on a LAN address, or a browser that says no — the app still runs. */
        });
    });
}

// iOS Safari ignores user-scalable=no; a pinch would zoom a game out of its layout.
document.addEventListener('gesturestart', (e) => e.preventDefault());
