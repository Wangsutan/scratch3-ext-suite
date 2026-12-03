/*
 * Loader for the Scratch 3 AI extension.
 *
 * Runs in the renderer as an Electron preload, finds the Scratch VM and registers ext/ai.js
 * through the internal API built-in extensions use. The waiting, retrying and give-up logic
 * lives in ./preload-core.js, shared by every pack.
 *
 * Manual install: point the app's BrowserWindow preload at this file, or add
 * `require('<dir>/ext/ai-preload.js');` to an existing preload — the profile guard makes a
 * second call a no-op.
 */
'use strict';

const path = require('path');
const {start} = require('./preload-core');

const MODULE = path.join(__dirname, 'ai.js');

const register = (target) => {
    let instance = null;
    try {
        const Ext = require(MODULE);
        // The VM knows which language Scratch is running in (getLocale reads the format-message
        // locale the GUI sets). Passing it as a getter rather than a value keeps that lookup
        // live across a language switch.
        const options =
            typeof target.getLocale === 'function' ? {locale: () => target.getLocale()} : undefined;
        instance = new Ext(target.runtime, options);
        const serviceName = target.extensionManager._registerInternalExtension(instance);
        target.extensionManager._loadedExtensions.set('ai', serviceName);
        return true;
    } catch (e) {
        // The constructor publishes window.__scratchAI before the manager call can fail, which
        // would make the retry loop think the extension is already live. Tear the half-built
        // instance down so a retry starts clean.
        if (instance && typeof instance.dispose === 'function') {
            try {
                instance.dispose();
            } catch (disposeError) {
                console.warn('[scratch3-ai] cleanup after failure threw:', disposeError);
            }
        }
        console.warn('[scratch3-ai] failed to register extension:', e);
        return false;
    }
};

start({
    globalName: '__scratchAI',
    label: 'scratch3-ai',
    categoryName: 'AI',
    register,
});
