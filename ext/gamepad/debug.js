'use strict';

// The renderer-side debug handle (`window.__scratchGamepad`).
//
// Dev-only, but it is also the only way to inspect a running Scratch from the DevTools
// protocol, which is how every .131 verification pass reads the extension. Keep the 1.5.x
// shape (no argument = across all players) and add per-player answers behind an optional
// player number.

const {IS_LINUX} = require('./common');

/**
 * @param {object} ext - the GamepadExtension instance (it owns the fields read here)
 * @returns {object} the handle published on window.__scratchGamepad
 */
function buildDebugAPI(ext) {
    return {
        backend: () => (IS_LINUX ? 'evdev' : 'web-gamepad-api'),
        players: () => ext._players.numbers(),
        count: () => ext._players.count,
        connected: () => ext.connected(),
        device: (player) =>
            player ? ext._deviceNames[player] || null : Object.assign({}, ext._deviceNames),
        pressed: (player) => ext._states.pressedButtons(player),
        axes: (player) => {
            if (player) {
                const state = ext._states.buckets[player];
                return state ? Object.assign({}, state.axes) : null;
            }
            return ext._states.mergedAxes();
        },
        hatHits: () => ext._hatHits,
        keyPosts: () => ext._keys.posts,
        keyMap: (player) => {
            if (player) return ext._keys.snapshot(player);
            const all = {};
            Object.keys(ext._keys.maps).forEach((no) => {
                all[no] = ext._keys.snapshot(no);
            });
            return all;
        },
        heldKeys: () => ext._keys.held()
    };
}

module.exports = {buildDebugAPI};
