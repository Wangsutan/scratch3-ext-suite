/*
 * Universal preload loader for the Scratch 3 Gamepad extension.
 *
 * Injected into a stock Scratch 3 desktop app by install.js (it patches the app's main
 * process to add `webPreferences.preload`). Runs with Node access in the renderer
 * (contextIsolation is disabled in this app) and waits for the VM, then registers the
 * extension through the same internal API built-in extensions use. The waiting, retrying
 * and give-up logic lives in ./preload-core.js, shared by every pack.
 */
'use strict';

const path = require('path');
const {start} = require('./preload-core');

const EXT = path.join(__dirname, 'gamepad.js');

const register = (target) => {
    let instance = null;
    try {
        const Ext = require(EXT);
        // The VM knows which language Scratch is running in (getLocale reads the format-message
        // locale the GUI sets). Passing it as a getter rather than a value keeps that lookup
        // live across a language switch.
        const options =
            typeof target.getLocale === 'function' ? {locale: () => target.getLocale()} : undefined;
        instance = new Ext(target.runtime, options);
        const serviceName = target.extensionManager._registerInternalExtension(instance);
        target.extensionManager._loadedExtensions.set('gamepad', serviceName);
        return true;
    } catch (e) {
        // The constructor publishes window.__scratchGamepad before the manager call can fail,
        // which would make the retry loop think the extension is already live. Tear the
        // half-built instance down so a retry starts clean.
        if (instance && typeof instance.dispose === 'function') {
            try {
                instance.dispose();
            } catch (disposeError) {
                console.warn('[scratch3-gamepad] cleanup after failure threw:', disposeError);
            }
        }
        console.warn('[scratch3-gamepad] failed to register extension:', e);
        return false;
    }
};

start({
    globalName: '__scratchGamepad',
    label: 'scratch3-gamepad',
    categoryName: 'Gamepad',
    register,
});
