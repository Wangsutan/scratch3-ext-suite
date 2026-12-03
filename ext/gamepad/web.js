'use strict';

// Windows / macOS backend: polls the Web Gamepad API, which works normally in Chromium
// there (no evdev access needed or wanted).
//
// Several pads: the spec exposes four slots and a slot keeps its index for as long as its
// pad stays connected, so the slot index is the device key the player numbers are handed
// out against (see players.js). Tracking by index and not by array position matters:
// unplugging the pad in slot 0 makes the remaining pads slide down the array, and following
// the array would put player 2's stick under player 1's blocks.

const {STD_BUTTONS, axisFromUnit} = require('./common');

class WebGamepadBackend {
    /**
     * @param {object} handlers - button(player, name, down), axis(player, name, value),
     *   hat(player, code, value), device(player, label), disconnect(player)
     * @param {import('./players').Players} players - player number registry
     */
    constructor(handlers, players) {
        this.handlers = handlers;
        this.players = players;
        this._active = new Map(); // player number -> device key (the slot index)
        this._warned = new Set(); // device keys already reported as having no slot left
    }

    poll() {
        const nav = typeof navigator === 'undefined' ? null : navigator;
        if (!nav || typeof nav.getGamepads !== 'function') return;

        const slots = Array.from(nav.getGamepads());
        const alive = new Set();
        slots.forEach((gp, index) => {
            if (!gp) return;
            const key = typeof gp.index === 'number' ? gp.index : index;
            const player = this.players.claim(key);
            // A fifth pad has no slot: nothing can address it, so it is ignored rather than
            // folded into player 4. Say so once per pad -- poll() runs every 16 ms and a
            // warning per frame would bury the console.
            if (!player) {
                if (!this._warned.has(key)) {
                    this._warned.add(key);
                    console.warn(
                        '[scratch3-gamepad] more than four pads: ' +
                            (gp.id || 'unnamed pad') +
                            ' (' + key + ') is ignored'
                    );
                }
                return;
            }
            this._warned.delete(key);
            alive.add(player);
            this._active.set(player, key);

            this.handlers.device(player, gp.id);
            STD_BUTTONS.forEach((name, i) => {
                const b = gp.buttons[i];
                this.handlers.button(player, name, !!(b && b.pressed));
            });
            const ax = gp.axes || [];
            this.handlers.axis(player, 'leftX', axisFromUnit(ax[0]));
            this.handlers.axis(player, 'leftY', axisFromUnit(ax[1]));
            this.handlers.axis(player, 'rightX', axisFromUnit(ax[2]));
            this.handlers.axis(player, 'rightY', axisFromUnit(ax[3]));
        });

        // Pads that went away: release whatever they were holding (otherwise a mapped
        // button stays pressed in Scratch forever), free the number for the next pad.
        for (const [player, key] of this._active) {
            if (alive.has(player)) continue;
            this._active.delete(player);
            this.players.release(key);
            this.handlers.disconnect(player);
        }
    }

    // For dispose(): drop every pad without waiting for a poll.
    close() {
        const players = Array.from(this._active);
        this._active.clear();
        players.forEach(([player, key]) => {
            this.players.release(key);
            this.handlers.disconnect(player);
        });
    }
}

module.exports = WebGamepadBackend;
