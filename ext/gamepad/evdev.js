'use strict';

// Linux backend: reads the evdev joystick nodes directly. The Chromium Gamepad API is not
// usable here (Electron's Linux sandbox hides the device from the renderer).
//
// Several pads: every matching device gets its own file descriptor and its own player
// number. /proc/bus/input/devices is re-read on a timer (and immediately after a device
// dies) so plugging a pad in or out is picked up without restarting Scratch. The device
// path is the device key: it survives a reconnect better than the scan order does.

const fs = require('fs');
const {BTN_NAMES, HAT_X, HAT_Y, pct} = require('./common');

const EVENT_SIZE = 24;
const AXIS_CODES = {0: 'leftX', 1: 'leftY', 2: 'rightX', 5: 'rightY'};

// Analog stick geometry, measured on the reference pad (Nintendo "Android" HID, 0502:1309,
// evtest absinfo): min 0, max 255, resting value 128, flat (dead zone) 15.
// NOTE: this is a per-device assumption, not a kernel guarantee — other pads report
// different ranges (e.g. -32768..32767). It matches every device this project targets.
const AXIS_MIN = 0;
const AXIS_MAX = 255;
const AXIS_CENTER = 128;
const AXIS_DEADZONE = 15;

// How often /proc is re-read looking for new pads. A pad that disappears is noticed at once
// (its read fails), so this only bounds how late a newly plugged pad shows up; 500 ms is
// both cheap and fast enough that the player sees it before finishing the action.
const SCAN_INTERVAL_MS = 500;

// Maps a raw evdev axis value (0..255) to -100..100, snapping the dead zone to exactly 0 so a
// resting stick reports 0 instead of the 0.4% that (128 - 127.5) / 127.5 would give.
// The Web backend's counterpart is common.axisFromUnit() (which takes -1..1); the dead zones
// are chosen to match: AXIS_DEADZONE 15 out of the 127.5 half range is the same 12% that
// WEB_AXIS_DEADZONE expresses directly.
function axisFromRaw(value) {
    if (Math.abs(value - AXIS_CENTER) <= AXIS_DEADZONE) return 0;
    const half = value > AXIS_CENTER ? AXIS_MAX - AXIS_CENTER : AXIS_CENTER - AXIS_MIN;
    return pct(((value - AXIS_CENTER) / half) * 100);
}

class EvdevBackend {
    /**
     * @param {object} handlers - state callbacks supplied by the extension:
     *   button(player, name, isDown), axis(player, name, value), hat(player, code, value),
     *   device(player, label), disconnect(player)
     * @param {import('./players').Players} players - player number registry
     * @param {object} [options] - {scanInterval} in ms, for tests
     */
    constructor(handlers, players, options) {
        this.handlers = handlers;
        this.players = players;
        this.devices = new Map(); // device path -> {fd, player, name}
        this._lastScan = 0;
        this._scanInterval =
            (options && options.scanInterval) === undefined
                ? SCAN_INTERVAL_MS
                : options.scanInterval;
        this._closed = false;
        this._warned = new Set(); // device paths already reported as having no slot left
    }

    /** Every matching device node, in /proc order (i.e. in plug-in order). */
    findDevices() {
        const found = [];
        try {
            const blocks = fs.readFileSync('/proc/bus/input/devices', 'utf8').split('\n\n');
            for (const text of blocks) {
                if (!/Nintendo/.test(text)) continue;
                const name = text.match(/N: Name="([^"]+)"/);
                if (name && /Keyboard/.test(name[1])) continue;
                const handlers = text.match(/H: Handlers=(.*)/);
                const ev = handlers && handlers[1].match(/event(\d+)/);
                if (ev) {
                    found.push({
                        path: `/dev/input/event${ev[1]}`,
                        name: name ? name[1] : ''
                    });
                }
            }
        } catch (e) {
            // no /proc: no devices
        }
        return found;
    }

    /** The first matching device node, or null. Kept for probes and diagnostics. */
    findDevicePath() {
        const first = this.findDevices()[0];
        return first ? first.path : null;
    }

    /**
     * Re-read /proc: close devices that went away, open the new ones. A device that cannot
     * be opened (permissions, unplugged between the scan and the open) is simply skipped --
     * the next scan tries again.
     */
    scan() {
        this._lastScan = Date.now();
        const found = this.findDevices();
        const present = new Set(found.map((info) => info.path));
        for (const path of Array.from(this.devices.keys())) {
            if (!present.has(path)) this._closeDevice(path);
        }
        found.forEach((info) => {
            if (!this.devices.has(info.path)) this._openDevice(info);
        });
    }

    _openDevice(info) {
        const player = this.players.claim(info.path);
        // A fifth pad has no player number: leave its node closed, otherwise it would read
        // events nobody can ever ask about. Say so once per device -- scan() runs twice a
        // second and a warning per scan would bury the console.
        if (!player) {
            if (!this._warned.has(info.path)) {
                this._warned.add(info.path);
                console.warn(
                    '[scratch3-gamepad] more than four pads: ' +
                        info.path +
                        (info.name ? ' (' + info.name + ')' : '') +
                        ' is ignored'
                );
            }
            return false;
        }
        this._warned.delete(info.path);
        let fd;
        try {
            fd = fs.openSync(info.path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
        } catch (e) {
            this.players.release(info.path);
            return false;
        }
        this.devices.set(info.path, {fd, player, name: info.name});
        this.handlers.device(player, info.name ? `${info.path} (${info.name})` : info.path);
        return true;
    }

    _closeDevice(path) {
        const device = this.devices.get(path);
        if (!device) return;
        this.devices.delete(path);
        try {
            fs.closeSync(device.fd);
        } catch (e) {
            // closing a node that is already gone is fine
        }
        this.players.release(path);
        // Releases the buttons this player was holding, axes back to centre, and (by design)
        // drops the player's key map so the next pad in this slot starts clean.
        this.handlers.disconnect(device.player);
    }

    open() {
        this._closed = false;
        this._lastScan = 0;
        this.scan();
        return this.devices.size > 0;
    }

    poll() {
        if (this._closed) return;
        if (Date.now() - this._lastScan >= this._scanInterval) this.scan();
        for (const path of Array.from(this.devices.keys())) {
            if (!this.devices.has(path)) continue;
            this._readDevice(path);
        }
    }

    _readDevice(path) {
        const device = this.devices.get(path);
        if (!device) return;
        const buf = Buffer.allocUnsafe(EVENT_SIZE * 64);
        for (;;) {
            let n;
            try {
                n = fs.readSync(device.fd, buf, 0, buf.length, null);
            } catch (e) {
                if (e.code === 'EAGAIN' || e.code === 'EWOULDBLOCK') return;
                // ENODEV and friends: the pad is gone. Close it now and rescan on the next
                // poll, so a pad that was only briefly away is picked up again.
                this._closeDevice(path);
                this._lastScan = 0;
                return;
            }
            if (!n) {
                this._closeDevice(path);
                this._lastScan = 0;
                return;
            }
            for (let off = 0; off + EVENT_SIZE <= n; off += EVENT_SIZE) {
                this.handleEvent(
                    device.player,
                    buf.readUInt16LE(off + 16),
                    buf.readUInt16LE(off + 18),
                    buf.readInt32LE(off + 20)
                );
            }
            if (n < buf.length) return;
        }
    }

    handleEvent(player, type, code, value) {
        if (type === 1) {
            // EV_KEY
            const name = BTN_NAMES[code];
            // EV_KEY value: 0 = released, 1 = pressed, 2 = autorepeat. Treating 2 as a
            // release (the old `value === 1`) means a pad whose driver reports BTN_* like a
            // keyboard would look like it is being let go every repeat interval. The
            // extension drops a repeated "still pressed" (same previous state), so mapping
            // 2 to down is the safe reading.
            if (name) this.handlers.button(player, name, value !== 0);
            return;
        }
        if (type !== 3) return; // EV_ABS only past here
        if (code === HAT_X || code === HAT_Y) return this.handlers.hat(player, code, value);
        if (AXIS_CODES[code]) {
            this.handlers.axis(player, AXIS_CODES[code], axisFromRaw(value));
        }
    }

    close() {
        this._closed = true;
        for (const path of Array.from(this.devices.keys())) this._closeDevice(path);
    }
}

module.exports = EvdevBackend;
module.exports.axisFromRaw = axisFromRaw;
