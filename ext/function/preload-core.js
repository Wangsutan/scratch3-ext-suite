'use strict';
/*
 * Shared loader for the Scratch 3 extension packs.
 *
 * Every pack's preload ends up doing the same three things: wait for the Scratch VM to
 * appear, register the extension through the VM's internal API, and give up gracefully if
 * either step never succeeds. That logic used to be copy-pasted into each preload (about
 * 130 identical lines per pack, with small drifts — one pack was missing the window and
 * document guards, another printed the wrong category name). It lives here once.
 *
 * A pack's preload is now a thin wrapper: build the extension instance(s), hand this module
 * a `register(target)` callback, and it takes care of the rest.
 *
 * The VM instance is found by walking the React fiber tree rendered into #app and looking
 * for a component whose props carry a VM (the desktop GUI wrapper receives `vm`).
 *
 * Everything the loader touches (window, document, timers, console) can be injected through
 * `options.env`, which is what the unit tests use; in a renderer the real globals are used.
 */

const DEFAULT_VM_WAIT_ATTEMPTS = 600;
const DEFAULT_REGISTER_RETRIES = 5;
const DEFAULT_INTERVAL_MS = 400;
const MAX_FIBER_VISITS = 200000;

const isLiveVm = (candidate) =>
    !!(candidate && candidate.runtime && candidate.runtime.ioDevices && candidate.extensionManager);

/**
 * Start the loader.
 *
 * @param {object} options
 * @param {string} options.globalName    global the extension publishes once registered,
 *                                       e.g. '__scratchFunction'. Also the double-load guard.
 * @param {string} options.label         log prefix, e.g. 'scratch3-function'.
 * @param {string} options.categoryName  human name used in the give-up warnings.
 * @param {(target: object) => boolean} options.register  registers the extension(s);
 *                                       return true on success, false to retry.
 * @param {number} [options.vmWaitAttempts]
 * @param {number} [options.registerRetries]
 * @param {number} [options.intervalMs]
 * @param {object} [options.env]         {window, document, setInterval, clearInterval, console}
 * @returns {{started: boolean, stop: () => void, findVm: () => object|null, state: object}}
 */
function start(options) {
    const opts = options || {};
    const globalName = opts.globalName;
    const label = opts.label || 'scratch-extension';
    const categoryName = opts.categoryName || 'category';
    const register = opts.register;
    const vmWaitAttempts = opts.vmWaitAttempts || DEFAULT_VM_WAIT_ATTEMPTS;
    const registerRetries = opts.registerRetries || DEFAULT_REGISTER_RETRIES;
    const intervalMs = opts.intervalMs || DEFAULT_INTERVAL_MS;

    if (typeof globalName !== 'string' || !globalName) throw new TypeError('globalName is required');
    if (typeof register !== 'function') throw new TypeError('register must be a function');

    const env = opts.env || {};
    // `getWindow` lets a harness swap the window between ticks (the host-window guard below);
    // a renderer just uses the real global.
    const currentWindow = () =>
        typeof env.getWindow === 'function'
            ? env.getWindow()
            : 'window' in env
              ? env.window
              : typeof window !== 'undefined'
                ? window
                : undefined;
    const win = currentWindow();
    const doc = 'document' in env ? env.document : typeof document !== 'undefined' ? document : undefined;
    // Chromium throws "Illegal invocation" when a timer runs with the wrong receiver, so
    // borrow the global through a forwarding function instead of a bare reference.
    const timers = {
        setInterval: env.setInterval || ((...args) => globalThis.setInterval(...args)),
        clearInterval: env.clearInterval || ((...args) => globalThis.clearInterval(...args)),
    };
    const log = env.console || console;

    const state = {
        ticks: 0,
        vmLacks: 0,
        registerFailures: 0,
        registered: false,
        stopped: false,
        gaveUp: null, // 'vm' | 'register' | null
    };

    const noop = {started: false, stop() {}, findVm: () => null, state};

    // A preload belongs to exactly one renderer window. On a host without a window (a test
    // harness, a non-renderer context) there is nothing to do.
    if (!win) return noop;
    // Already loaded (mode A + mode B, a re-injection, or a custom build).
    if (win[globalName]) return noop;

    const hostWindow = win;
    let timer = null;
    let vm = null;

    const findVm = () => {
        // The cached VM is only reused while it still looks alive; the desktop app keeps one
        // VM for its whole lifetime, but re-checking is cheap and avoids registering against
        // a torn-down instance.
        if (vm && isLiveVm(vm)) return vm;
        vm = null;
        if (typeof doc === 'undefined' || !doc || typeof doc.getElementById !== 'function') return null;
        const root = doc.getElementById('app');
        if (!root) return null;
        const key = Object.keys(root).find(
            (k) => k.indexOf('__reactContainer') === 0 || k.indexOf('_reactRootContainer') === 0
        );
        if (!key) return null;
        const node = root[key];
        const fiber =
            node && node.tag === 3
                ? node
                : node && node._internalRoot
                  ? node._internalRoot.current
                  : (node && node.current) || null;
        if (!fiber) return null;
        // No de-duplication by reference would risk re-visiting nodes if the tree ever
        // contains a cycle; a Set keeps the walk linear in practice.
        const seen = new Set([fiber]);
        const stack = [fiber];
        let visited = 0;
        while (stack.length && visited < MAX_FIBER_VISITS) {
            const f = stack.pop();
            visited++;
            const props = f.memoizedProps;
            if (props && isLiveVm(props.vm)) {
                vm = props.vm;
                return vm;
            }
            if (f.child && !seen.has(f.child)) {
                seen.add(f.child);
                stack.push(f.child);
            }
            if (f.sibling && !seen.has(f.sibling)) {
                seen.add(f.sibling);
                stack.push(f.sibling);
            }
        }
        return null;
    };

    const stop = () => {
        state.stopped = true;
        if (timer !== null) {
            timers.clearInterval(timer);
            timer = null;
        }
    };

    const tick = () => {
        state.ticks++;
        // The globals this preload started with can disappear (a destroyed window) or be
        // replaced (a test harness, a second injection): stop instead of guessing.
        if (typeof win === 'undefined' || win !== hostWindow) {
            stop();
            return;
        }
        if (win[globalName]) {
            stop();
            return;
        }
        const current = currentWindow();
        if (!current || current !== hostWindow) {
            stop();
            return;
        }
        const target = findVm();
        if (!target) {
            state.vmLacks++;
            // Without a VM there is nothing to register against; keep waiting.
            if (state.vmLacks >= vmWaitAttempts) {
                state.gaveUp = 'vm';
                log.warn(
                    '[' + label + '] gave up waiting for the Scratch VM after ' +
                        state.vmLacks + ' attempts; the ' + categoryName + ' category will not appear'
                );
                stop();
            }
            return;
        }
        if (register(target)) {
            state.registered = true;
            stop();
            return;
        }
        // Registration threw (bad install, missing module, ...). Give it a few more goes.
        state.registerFailures++;
        if (state.registerFailures >= registerRetries) {
            state.gaveUp = 'register';
            log.warn(
                '[' + label + '] extension registration failed ' + state.registerFailures +
                    ' times; giving up. Re-run the install and check ext/ is complete.'
            );
            stop();
        }
    };

    timer = timers.setInterval(tick, intervalMs);

    return {started: true, stop, findVm, tick, state};
}

module.exports = {start, isLiveVm};
