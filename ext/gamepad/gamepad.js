/*
 * Scratch 3 gamepad extension — entry point.
 *
 * Registers as a real Scratch extension (same internal registration path as built-ins).
 * Backend is chosen per platform: Linux reads evdev directly (see evdev.js); Windows and
 * macOS poll the Web Gamepad API (see web.js). Buttons can optionally be mapped to
 * keyboard keys; mapped keys are posted into Scratch's virtual keyboard (see keymap.js),
 * so key hats and key sensing blocks react. No mapping is active by default.
 *
 * Several pads can be connected at once: each one gets a player number (1..4, see
 * players.js) and its own buttons, sticks, hats and key map (see state.js). Blocks address a
 * player through the PLAYER menu; "all" means any-player for the questions and batch-apply
 * for the mapping commands (docs/多手柄支持-方案-20261203.md section 3). The palette itself lives in
 * blocks.js and the DevTools handle in debug.js.
 *
 * Default export: CommonJS class, instantiated as `new GamepadExtension(runtime[, options])`.
 * `options.locale` is optional: a locale string or a getter for one. preload.js hands over
 * the VM's own getLocale, which is what makes the palette follow Scratch's language.
 */
'use strict';

const {IS_LINUX, keyLabel} = require('./common');
const l10n = require('./l10n');
const EvdevBackend = require('./evdev');
const WebGamepadBackend = require('./web');
const KeyMap = require('./keymap');
const {Players, MAX_PLAYERS, ALL} = require('./players');
const {PlayerStates} = require('./state');
const {palette} = require('./blocks');
const {buildDebugAPI} = require('./debug');

class GamepadExtension {
    constructor(runtime, options) {
        this.runtime = runtime;
        // Kept, not resolved: the palette is rebuilt from scratch on every getInfo call,
        // and a getter lets a language switch show up in that rebuild.
        this._locale = options && options.locale;
        this._players = new Players(MAX_PLAYERS);
        this._keys = new KeyMap((domKey, isDown) => this._postKey(domKey, isDown));
        this._states = new PlayerStates(this._players, this._keys);
        this._deviceNames = Object.create(null);
        this._hatHits = 0;

        // Edge-activated hats are evaluated every frame; toggle each step so a held
        // button can re-trigger its hat (same trick scratch3_makeymakey uses).
        this._frameToggle = false;
        this._frameTimer = setInterval(
            () => (this._frameToggle = !this._frameToggle),
            (runtime && runtime.currentStepTime) || 33
        );

        const handlers = {
            button: (player, name, down) => this._states.setButton(player, name, down),
            axis: (player, name, value) => (this._states.of(player).axes[name] = value),
            hat: (player, code, value) => this._states.setHat(player, code, value),
            device: (player, label) => (this._deviceNames[player] = label),
            disconnect: (player) => {
                // The pad's inputs and its key map go away with it; the device label too.
                this._states.resetPlayer(player);
                delete this._deviceNames[player];
            }
        };
        // both backends exist so tests can drive either one; only the platform's backend is
        // polled by the timer. They share one number registry: whichever one runs, the
        // extension and the backend agree on who is player 2.
        this._evdev = new EvdevBackend(handlers, this._players);
        this._web = new WebGamepadBackend(handlers, this._players);
        this.backend = IS_LINUX ? this._evdev : this._web;
        this._timer = setInterval(() => this.backend.poll(), 16);

        if (typeof window !== 'undefined') {
            this._debug = buildDebugAPI(this);
            window.__scratchGamepad = this._debug;
        }
    }

    /* ------------------------------------------------------------- plumbing */

    _postKey(domKey, isDown) {
        const io = this.runtime && this.runtime.ioDevices;
        const kb = io && io.keyboard;
        if (!kb || typeof kb.postData !== 'function') return false;
        kb.postData({key: domKey, isDown});
        return true;
    }

    /* ------------------------------------------------------------- blocks */

    whenButtonPressed(args) {
        const toggle = this._frameToggle;
        if (!toggle) return false;
        const hit = this._states.playersFor(args.PLAYER).some((player) => {
            const state = this._states.buckets[player];
            return !!(state && state.buttons[args.BUTTON]);
        });
        if (hit) this._hatHits++;
        return hit;
    }

    buttonPressed(args) {
        return this._states.playersFor(args.PLAYER).some((player) => {
            const state = this._states.buckets[player];
            return !!(state && state.buttons[args.BUTTON]);
        });
    }

    stickX(args) {
        return this._states.stick(args.PLAYER, args.STICK, 'X');
    }

    stickY(args) {
        return this._states.stick(args.PLAYER, args.STICK, 'Y');
    }

    connected(args) {
        const player = args && args.PLAYER;
        if (player === undefined || player === ALL) return this._players.count > 0;
        return this._players.connected(Number(player));
    }

    gamepadCount() {
        return this._players.count;
    }

    // "all" applies the mapping to every connected player's own table; the tables stay
    // independent, so remapping player 1 later does not touch player 2.
    mapButtonToKey(args) {
        for (const player of this._states.playersFor(args.PLAYER)) {
            this._keys.set(player, args.BUTTON, args.KEY);
        }
    }

    unmapButton(args) {
        for (const player of this._states.playersFor(args.PLAYER)) {
            this._keys.remove(player, args.BUTTON);
        }
    }

    clearKeyMap() {
        this._keys.clear();
    }

    keyForButton(args) {
        // Display only, so localised ("space", "up arrow"). keyDown() below must use the Scratch
        // spelling instead -- that is the string getKeyIsDown() understands. With "all"
        // the first player that has a mapping answers, which is what makes the block read
        // the same for a single-pad project.
        let domKey;
        for (const player of this._states.playersFor(args.PLAYER)) {
            domKey = this._keys.rawKey(player, args.BUTTON);
            if (domKey) break;
        }
        return domKey ? l10n.keyText(this._localeName(), domKey) : '';
    }

    keyDown(args) {
        const io = this.runtime && this.runtime.ioDevices;
        const kb = io && io.keyboard;
        if (!kb || typeof kb.getKeyIsDown !== 'function') return false;
        return kb.getKeyIsDown(keyLabel(args.KEY));
    }

    // The palette, in the language Scratch is currently running in (see blocks.js).
    getInfo() {
        return palette(l10n.strings(this._localeName()));
    }

    _localeName() {
        return l10n.pickLocale([this._locale]);
    }

    // Release every resource, including the renderer-side debug handle: preload.js uses
    // that global to decide whether the extension is already registered, so leaving it
    // behind would block re-registration after a dispose.
    dispose() {
        if (this._timer) {
            clearInterval(this._timer);
            this._timer = null;
        }
        if (this._frameTimer) {
            clearInterval(this._frameTimer);
            this._frameTimer = null;
        }
        this._states.resetAll();
        this._evdev.close();
        this._web.close();
        if (typeof window !== 'undefined' && window.__scratchGamepad === this._debug) {
            delete window.__scratchGamepad;
        }
        this._debug = null;
    }
}

module.exports = GamepadExtension;
