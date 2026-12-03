/*
 * Loader for the Scratch 3 Functions extension.
 *
 * This file is the whole installation mechanism. It runs in the renderer as an Electron
 * preload, finds the Scratch VM in the React fiber tree, and registers ext/function.js
 * through the same internal API Scratch's built-in extensions use. The waiting, retrying
 * and give-up logic lives in ./preload-core.js, shared by every pack.
 *
 * Two ways to use it, both supported by this same file:
 *
 *   A. Directly, on a Scratch that has no preload yet. Point the app's BrowserWindow at it
 *      (see README "Manual install"):  preload: <dir>/ext/function-preload.js
 *
 *   B. From another preload, when the app already has one (a machine that also runs some
 *      other extension). Add one line to the end of that preload:
 *          require('<dir>/ext/function-preload.js');
 *      The profile guard makes a second call a no-op, so both modes can coexist.
 */
'use strict';

const path = require('path');
const {start} = require('./preload-core');

const MODULE = path.join(__dirname, 'function.js');

// One install, three categories (owner, 2026-12-02: 46 blocks in one category was too crowded).
// The three instances share the code under ext/: functions = define/call/locals/loop control;
// objects = classes/fields/methods; modules = the module library.
const CATEGORIES = ['functions', 'objects', 'modules'];

const register = (target) => {
    const instances = [];
    try {
        const Ext = require(MODULE);
        for (const category of CATEGORIES) {
            // The VM knows which language Scratch is running in (getLocale reads the
            // format-message locale the GUI sets). Passing it as a getter rather than a value
            // keeps that lookup live across a language switch.
            const options = {extensionManager: target.extensionManager, category};
            if (typeof target.getLocale === 'function') options.locale = () => target.getLocale();
            const instance = new Ext(target.runtime, options);
            // Enqueue before registering: if registration throws it must still be disposable
            // (otherwise the global published by the constructor lingers and the retry loop
            // thinks it already succeeded).
            instances.push(instance);
            const serviceName = target.extensionManager._registerInternalExtension(instance);
            // The service name must match getInfo()'s id (pitfall 1): function / objects / modules.
            const id = category === 'functions' ? 'function' : category;
            target.extensionManager._loadedExtensions.set(id, serviceName);
        }
        return true;
    } catch (e) {
        // The constructor publishes window.__scratchFunction before the manager call can fail,
        // which would make the retry loop think the extension is already live. Tear the
        // half-built instance(s) down so a retry starts clean.
        for (const instance of instances) {
            if (!instance || typeof instance.dispose !== 'function') continue;
            try {
                instance.dispose();
            } catch (disposeError) {
                console.warn('[scratch3-functions] cleanup after failure threw:', disposeError);
            }
        }
        console.warn('[scratch3-functions] failed to register extension:', e);
        return false;
    }
};

start({
    globalName: '__scratchFunction',
    label: 'scratch3-functions',
    categoryName: 'Functions',
    register,
});
