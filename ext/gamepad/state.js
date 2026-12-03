'use strict';

// Per-player input state: one bucket per connected pad, plus the PLAYER-menu lookups that
// sit between a block argument and a bucket.
//
// A pad can vanish while something is held down (unplugged, switched off, or swapped for
// another controller). Leaving the state behind would make `A pressed?` report true forever,
// keep a mapped key held in Scratch's keyboard, and pin `stick x` to the last position, so
// resetPlayer drops every button, hat and axis of that player -- setButton also releases the
// key each button was mapped to.

const {HAT_X, HAT_NAMES} = require('./common');
const {ALL} = require('./players');

const AXES = ['leftX', 'leftY', 'rightX', 'rightY'];

class PlayerStates {
    /**
     * @param {import('./players').Players} players - the numbering registry
     * @param {import('./keymap').KeyMap} keys - the per-player button -> key table
     */
    constructor(players, keys) {
        this.players = players;
        this.keys = keys;
        this.buckets = Object.create(null);
    }

    of(player) {
        let state = this.buckets[player];
        if (!state) {
            state = this.buckets[player] = {
                buttons: Object.create(null),
                axes: {leftX: 0, leftY: 0, rightX: 0, rightY: 0},
                hats: {X: 0, Y: 0}
            };
        }
        return state;
    }

    // Player numbers a PLAYER menu value refers to. "all" means every connected player; any
    // other value is one number, connected or not (so `player 3 A pressed?` is simply false
    // while no third pad is plugged in). A number never invents a player bucket.
    playersFor(value) {
        if (value === ALL || value === undefined || value === null || value === '') {
            return this.players.numbers();
        }
        const player = Number(value);
        return Number.isInteger(player) && player > 0 ? [player] : [];
    }

    setButton(player, name, down) {
        const state = this.of(player);
        if (down === !!state.buttons[name]) return;
        state.buttons[name] = down;
        if (down) this.keys.press(player, name);
        else this.keys.release(player, name);
    }

    setHat(player, code, value) {
        const state = this.of(player);
        const axis = code === HAT_X ? 'X' : 'Y';
        const previous = HAT_NAMES[axis + state.hats[axis]];
        if (previous) this.setButton(player, previous, false);
        state.hats[axis] = value;
        const next = HAT_NAMES[axis + value];
        if (next) this.setButton(player, next, true);
    }

    // Owner decision, 2026-12-03: the player's key map is cleared as well, so the pad that fills
    // this slot later does not inherit a table it never asked for.
    resetPlayer(player) {
        const state = this.buckets[player];
        if (state) {
            for (const name of Object.keys(state.buttons)) this.setButton(player, name, false);
            for (const axis of Object.keys(state.axes)) state.axes[axis] = 0;
            // Cleared in place: replacing the object would leave any external reference to
            // the old one reading stale values. Same reason the axes above are assigned.
            state.hats.X = 0;
            state.hats.Y = 0;
        }
        this.keys.clearPlayer(player);
        delete this.buckets[player];
    }

    resetAll() {
        for (const player of Object.keys(this.buckets)) this.resetPlayer(Number(player));
        this.keys.releaseAll();
    }

    // One stick reading for a PLAYER menu value. "all" takes the player whose stick is
    // furthest out, not the sum: summing would blow past ±100 as soon as two players push
    // the same stick.
    stick(value, stickSide, axis) {
        const name = (stickSide === 'left' ? 'left' : 'right') + axis;
        let best = 0;
        for (const player of this.playersFor(value)) {
            const state = this.buckets[player];
            const reading = (state && state.axes[name]) || 0;
            if (Math.abs(reading) > Math.abs(best)) best = reading;
        }
        // "+ 0" turns -0 into 0, which would otherwise reach a reporter as "-0".
        return Math.round(best) + 0;
    }

    // Every connected player's bucket, merged for the debug handle: the value each stick
    // reporter would show ("all" = max absolute) and the union of pressed buttons.
    mergedAxes() {
        const merged = {leftX: 0, leftY: 0, rightX: 0, rightY: 0};
        for (const player of Object.keys(this.buckets)) {
            const axes = this.buckets[player].axes;
            for (const axis of AXES) {
                if (Math.abs(axes[axis]) > Math.abs(merged[axis])) merged[axis] = axes[axis];
            }
        }
        return merged;
    }

    pressedButtons(player) {
        if (player) {
            const state = this.buckets[player];
            return state ? Object.keys(state.buttons).filter((name) => state.buttons[name]) : [];
        }
        const all = new Set();
        for (const no of Object.keys(this.buckets)) {
            const buttons = this.buckets[no].buttons;
            for (const name of Object.keys(buttons)) if (buttons[name]) all.add(name);
        }
        return Array.from(all);
    }
}

module.exports = {PlayerStates};
