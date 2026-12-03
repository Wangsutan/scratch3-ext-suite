'use strict';

// Player numbers for connected pads.
//
// Rule (design doc docs/多手柄支持-方案-20261203.md): a pad gets the LOWEST FREE number when
// it is plugged in; unplugging frees that number; players are NEVER renumbered afterwards.
// Renumbering would silently swap two players' identities in the middle of a game -- the
// second player's character would start moving with the first player's stick.
//
// A "device key" is whatever the backend can recognise a pad by across polls: the Web
// Gamepad API's slot index on Windows/macOS, the /dev/input/eventN path on Linux.

const MAX_PLAYERS = 4;
const ALL = 'all';

class Players {
    constructor(max) {
        this.max = max || MAX_PLAYERS;
        this._byKey = new Map(); // device key -> player number
        this._byNo = new Map(); // player number -> device key
    }

    /**
     * Player number for this device, claiming the lowest free one on first sight.
     * @returns {number} 1..max, or 0 when every slot is taken (the caller should ignore
     *   the device: the Web Gamepad API cannot expose more than four anyway).
     */
    claim(deviceKey) {
        if (deviceKey === null || deviceKey === undefined) return 0;
        const known = this._byKey.get(deviceKey);
        if (known) return known;
        for (let no = 1; no <= this.max; no++) {
            if (this._byNo.has(no)) continue;
            this._byKey.set(deviceKey, no);
            this._byNo.set(no, deviceKey);
            return no;
        }
        return 0;
    }

    /** Free the number this device held. Unknown devices are ignored. */
    release(deviceKey) {
        const no = this._byKey.get(deviceKey);
        if (!no) return 0;
        this._byKey.delete(deviceKey);
        this._byNo.delete(no);
        return no;
    }

    numberFor(deviceKey) {
        return this._byKey.get(deviceKey) || 0;
    }

    keyFor(no) {
        return this._byNo.get(no) || null;
    }

    /** Player numbers currently in use, ascending. */
    numbers() {
        return Array.from(this._byNo.keys()).sort((a, b) => a - b);
    }

    get count() {
        return this._byNo.size;
    }

    /** [1..max] with true/false, for menus and the pad-count block. */
    connected(no) {
        return this._byNo.has(no);
    }

    clear() {
        this._byKey.clear();
        this._byNo.clear();
    }
}

module.exports = {Players, MAX_PLAYERS, ALL};
