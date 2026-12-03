#!/usr/bin/env node
/*
 * Probe a RUNNING Scratch 3 over CDP and report which suite extensions are live.
 *
 * Usage:
 *   node tools/probe.mjs                          # CDP on 127.0.0.1:19223
 *   node tools/probe.mjs --port=19224
 *   node tools/probe.mjs --expect=function,dictionary,gamepad
 *   node tools/probe.mjs --json
 *
 * Reads only: finds the VM through the React fiber tree (same route as the preloads),
 * reads extensionManager._loadedExtensions and the palette category labels. Exit code 0
 * only when every expected extension is registered.
 *
 * Requires Node >= 22 (global fetch + WebSocket) and a Scratch started with
 * --remote-debugging-port=<port>.
 */
'use strict';

const PORT =
    Number((process.argv.find((arg) => arg.startsWith('--port=')) || '').split('=')[1]) || 19223;
const EXPECT = (
    (process.argv.find((arg) => arg.startsWith('--expect=')) || '').split('=')[1] || 'function,dictionary,gamepad'
)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
const JSON_OUT = process.argv.includes('--json');

// globals each extension publishes on window; used only as a second signal next to
// extensionManager._loadedExtensions, which is the authoritative registration list.
const GLOBAL_NAMES = {
    function: '__scratchFunction',
    objects: '__scratchObjects',
    modules: '__scratchModules',
    dictionary: '__scratchDictionary',
    gamepad: '__scratchGamepad',
    ai: '__scratchAI'
};

const EXPRESSION = `(() => {
  const expect = ${JSON.stringify(EXPECT)};
  const globalNames = ${JSON.stringify(GLOBAL_NAMES)};
  const isLive = (c) => !!(c && c.runtime && c.runtime.ioDevices && c.extensionManager);
  let vm = null;
  const root = document.getElementById('app');
  const key = root && Object.keys(root).find(
    (k) => k.indexOf('__reactContainer') === 0 || k.indexOf('_reactRootContainer') === 0
  );
  if (key) {
    const node = root[key];
    const fiber = node && node.tag === 3
      ? node
      : node && node._internalRoot ? node._internalRoot.current : (node && node.current) || null;
    if (fiber) {
      const seen = new Set([fiber]);
      const stack = [fiber];
      let visited = 0;
      while (stack.length && visited < 200000) {
        const f = stack.pop();
        visited++;
        const p = f.memoizedProps;
        if (p && isLive(p.vm)) { vm = p.vm; break; }
        if (f.child && !seen.has(f.child)) { seen.add(f.child); stack.push(f.child); }
        if (f.sibling && !seen.has(f.sibling)) { seen.add(f.sibling); stack.push(f.sibling); }
      }
    }
  }
  const loaded = vm && vm.extensionManager && vm.extensionManager._loadedExtensions
    ? Array.from(vm.extensionManager._loadedExtensions.keys())
    : [];
  const globals = {};
  for (const id of expect) {
    globals[id] = !!(globalNames[id] && window[globalNames[id]]);
  }
  const primitives = vm && vm.runtime && vm.runtime._primitives
    ? Object.keys(vm.runtime._primitives).filter(
        (k) => expect.some((id) => k.indexOf(id + '_') === 0)
      )
    : [];
  const primitivesByExtension = {};
  for (const key of primitives) {
    const id = key.slice(0, key.indexOf('_'));
    primitivesByExtension[id] = (primitivesByExtension[id] || 0) + 1;
  }
  const categories = vm && vm.runtime && vm.runtime._blockInfo
    ? vm.runtime._blockInfo.map((category) => ({
        id: category.id,
        blocks: (category.blocks || []).length
      }))
    : [];
  const palettes = Array.from(document.querySelectorAll('.blocklyTreeRowContentContainer'))
    .map((el) => (el.textContent || '').trim())
    .filter(Boolean);
  return JSON.stringify({vm: !!vm, loaded, globals, primitives, primitivesByExtension, categories, palettes});
})()`;

async function evaluate(url, expression) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out opening the WebSocket')), 15000);
        ws.addEventListener('open', () => {
            clearTimeout(timer);
            resolve();
        });
        ws.addEventListener('error', () => {
            clearTimeout(timer);
            reject(new Error('WebSocket connection failed: ' + url));
        });
    });
    try {
        return await new Promise((resolve, reject) => {
            const id = 1;
            const timer = setTimeout(() => reject(new Error('timed out on CDP evaluate')), 30000);
            ws.addEventListener('message', (event) => {
                let message;
                try {
                    message = JSON.parse(event.data);
                } catch (e) {
                    return;
                }
                if (message.id !== id) return;
                clearTimeout(timer);
                if (message.error) reject(new Error('CDP: ' + JSON.stringify(message.error)));
                else resolve(message.result);
            });
            ws.send(
                JSON.stringify({
                    id,
                    method: 'Runtime.evaluate',
                    params: {expression, returnByValue: true, awaitPromise: true}
                })
            );
        });
    } finally {
        ws.close();
    }
}

async function main() {
    let pages;
    try {
        const response = await fetch('http://127.0.0.1:' + PORT + '/json/list');
        pages = await response.json();
    } catch (e) {
        throw new Error('cannot reach 127.0.0.1:' + PORT + '; start Scratch with --remote-debugging-port=' + PORT);
    }
    const page =
        pages.find((p) => p.type === 'page' && String(p.url).startsWith('file:')) ||
        pages.find((p) => p.type === 'page');
    if (!page) throw new Error('no page on the debugging port');

    const result = await evaluate(page.webSocketDebuggerUrl, EXPRESSION);
    if (!result || !result.result || typeof result.result.value !== 'string') {
        throw new Error('no result came back from the page: ' + JSON.stringify(result && result.result));
    }
    const report = JSON.parse(result.result.value);
    const ok = EXPECT.every(
        (id) => report.loaded.includes(id) || report.globals[id] === true
    );

    if (JSON_OUT) {
        console.log(JSON.stringify({port: PORT, expect: EXPECT, ok, report}, null, 2));
    } else {
        console.log('CDP page: ' + page.url);
        console.log('VM: ' + (report.vm ? 'found' : 'not found'));
        console.log('registered extensions: ' + (report.loaded.length ? report.loaded.join(', ') : '(empty)'));
        console.log(
            'extension globals: ' +
                Object.keys(report.globals)
                    .map((id) => id + '=' + (report.globals[id] ? '✓' : '✗'))
                    .join(' ')
        );
        console.log('extension primitives: ' + report.primitives.length + ' ' + JSON.stringify(report.primitivesByExtension));
        console.log(
            'runtime categories: ' +
                (report.categories.length
                    ? report.categories.map((c) => c.id + '(' + c.blocks + ')').join(' / ')
                    : '(none read)')
        );
        console.log('palette DOM categories: ' + (report.palettes.length ? report.palettes.join(' / ') : '(none read)'));
        console.log('');
        for (const id of EXPECT) {
            const live = report.loaded.includes(id) || report.globals[id] === true;
            console.log('  ' + id.padEnd(12) + (live ? '✓ loaded' : '✗ not loaded'));
        }
        console.log('');
        console.log(ok ? 'result: every expected extension is loaded' : 'result: some extension is not loaded');
    }
    return ok ? 0 : 1;
}

main()
    .then((code) => {
        process.exitCode = code;
    })
    .catch((e) => {
        console.error('error: ' + e.message);
        process.exitCode = 1;
    });
