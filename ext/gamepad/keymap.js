'use strict';

// Button -> keyboard key mapping, one table per player. Mapped keys are posted into
// Scratch's virtual keyboard device (runtime.ioDevices.keyboard), so key hats and key
// sensing blocks react.
//
// Three layers (docs/多手柄支持-方案-20261203.md section 4):
//
//   maps[player][button]    = domKey   each player's own button -> key table
//   buttons[player][button] = count    presses this player's button is still responsible for
//   counts[domKey]          = count    the keyboard is a single device, so a keyup may only
//                                      be posted when the LAST holder of that key lets go
//
// The middle layer is what keeps one player's release from posting a keyup under another
// player's fingers (the same rule that fixed audit M1, now with a player dimension): what
// the keyboard believes is counted per key, who is responsible is counted per player+button.

const {DEFAULT_KEY_MAP} = require('./common');

const table = () => Object.create(null);

class KeyMap {
    /**
     * @param {(domKey: string, isDown: boolean) => boolean} post - posts to the keyboard,
     *   returns true when it actually posted
     */
    constructor(post) {
        this._post = post;
        this.maps = Object.create(null); // player -> {button: domKey}
        this.buttons = Object.create(null); // player -> {button: press count}
        this.counts = Object.create(null); // domKey -> holders across all players
        this.posts = 0;
    }

    // A player's table is created on first use, so a pad that never maps anything costs
    // nothing. DEFAULT_KEY_MAP is empty today but stays the documented starting point.
    _table(player) {
        let map = this.maps[player];
        if (!map) map = this.maps[player] = Object.assign(table(), DEFAULT_KEY_MAP);
        return map;
    }

    _held(player) {
        let held = this.buttons[player];
        if (!held) held = this.buttons[player] = table();
        return held;
    }

    // Remapping a held button must release the old key first, otherwise the key stays
    // down forever (release() reads the new mapping and never sees the old one).
    // An empty domKey is ignored: use remove() to drop a mapping.
    set(player, button, domKey) {
        if (!domKey) return;
        const map = this._table(player);
        if (map[button] !== domKey) this.release(player, button);
        map[button] = domKey;
    }

    // Release first, then drop the mapping: release() needs the mapping to find the key.
    remove(player, button) {
        this.release(player, button);
        const map = this.maps[player];
        if (map) delete map[button];
    }

    // Unplugging a pad clears that player's mapping (owner decision, 2026-12-03): the keys go up
    // and the table goes away, so a pad plugged into the same slot later does not silently
    // inherit the previous player's key table.
    clearPlayer(player) {
        this.releasePlayer(player);
        delete this.maps[player];
    }

    clear() {
        this.releaseAll();
        this.maps = Object.create(null);
    }

    // The count tracks what the keyboard actually believes, so a failed keydown is not
    // recorded: held() would otherwise lie and the order of the keyup gets scrambled.
    press(player, button) {
        const map = this.maps[player];
        const domKey = map && map[button];
        if (!domKey) return;
        const count = (this.counts[domKey] || 0) + 1;
        if (count > 1) {
            this.counts[domKey] = count;
            const held = this._held(player);
            held[button] = (held[button] || 0) + 1;
            return;
        }
        if (this._post(domKey, true)) {
            this.counts[domKey] = 1;
            const held = this._held(player);
            held[button] = (held[button] || 0) + 1;
            this.posts++;
        }
    }

    // Only a key the keyboard was told to press can be released: an unmatched release
    // (e.g. after a failed keydown) must not post a stray keyup.
    release(player, button) {
        const held = this.buttons[player];
        const heldByButton = held && held[button];
        // A button nobody is holding has nothing to release, whatever other buttons or
        // players do with this key. This is the guard that keeps remove()/set()/clearPlayer()
        // from posting a keyup for a key somebody else is holding.
        if (!heldByButton) return;
        if (heldByButton > 1) held[button] = heldByButton - 1;
        else delete held[button];

        const map = this.maps[player];
        const domKey = map && map[button];
        if (!domKey) return;
        const count = (this.counts[domKey] || 0) - 1;
        if (count < 0) return;
        if (count > 0) {
            this.counts[domKey] = count;
            return;
        }
        delete this.counts[domKey];
        this._post(domKey, false);
    }

    // Forced teardown for one player: a button may be held more than once, so the player's
    // whole share is subtracted in one step; the keyup is posted only if it was the last.
    releasePlayer(player) {
        const held = this.buttons[player];
        delete this.buttons[player];
        if (!held) return;
        const map = this.maps[player] || {};
        Object.keys(held).forEach((button) => {
            const domKey = map[button];
            if (!domKey) return;
            const count = (this.counts[domKey] || 0) - held[button];
            if (count < 0) return;
            if (count > 0) {
                this.counts[domKey] = count;
                return;
            }
            delete this.counts[domKey];
            this._post(domKey, false);
        });
    }

    releaseAll() {
        const held = Object.keys(this.counts);
        this.counts = Object.create(null);
        this.buttons = Object.create(null);
        held.forEach((domKey) => this._post(domKey, false));
    }

    // The stored DOM key (" ", "ArrowUp", "Enter"), or undefined when the button is
    // unmapped. This is the value the keyboard device and callers have to see unchanged;
    // the display name lives in l10n.keyText, which may be localised.
    rawKey(player, button) {
        const map = this.maps[player];
        return map ? map[button] : undefined;
    }

    // Keys the keyboard currently believes are down, across all players.
    held() {
        return Object.keys(this.counts);
    }

    // One player's table, copied so callers cannot mutate state through it.
    snapshot(player) {
        return Object.assign({}, this.maps[player]);
    }
}

module.exports = KeyMap;
