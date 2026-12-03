'use strict';

// Module library (Python-style import): takes define-function / define-class / define-method blocks together with their bodies
// and writes them to a module file; loading it in another project makes the blocks appear, ready to call.
//
// Three decisions from the owner (2026-12-01):
//   * scope: real blocks (save / load / delete / list), not just a file dialog;
//   * granularity: `save module [name] containing [a, b, c]` - export by name list;
//   * conflicts: same name overwrites (the old definition block is deleted); **object data is not imported** (object tables are runtime data and stay behind).
//
// Storage: `<home>/ScratchModules/<module>.fnmod` by default, plain JSON you can read in an editor.
// File IO goes through Node's fs (extensions run in a preload context where `require('fs')` works - measured on 3.32.1, 2026-12-01),
// and tests inject an in-memory store instead of touching the disk.
//
// Why not `vm.toJSON()`: that serialises the whole project; what is needed here is one definition subtree, and extracting it by hand is more controllable -
// but the fields must use the `{name, value}` shape the VM understands; the array shape turns into null once stored (measured).

const os = require('os');
const path = require('path');

const FORMAT = 'scratch3-function-module';
const VERSION = 1;
const FILE_EXT = '.fnmod';
const DEFINE_OPCODES = /^(?:function_define[1-6]|objects_(?:defineClass(?:Bare)?|methodDefine[1-6]))$/;

/* ----------------------------------------------------------------- io */

const fsMaybe = () => {
    try {
        // Only use the disk when require actually works (there is no require in a browser).
        return require('fs');
    } catch (e) {
        return null;
    }
};

const defaultDir = () => {
    try {
        return path.join(os.homedir(), 'ScratchModules');
    } catch (e) {
        return null;
    }
};

/**
 * File store. A dir means the disk; without fs it falls back to memory (loading still works, the data just dies with Scratch).
 */
function makeStore(options) {
    const opts = options || {};
    const dir = opts.dir === undefined ? defaultDir() : opts.dir;
    const fs = opts.fs === undefined ? fsMaybe() : opts.fs;
    const memory = new Map();
    const usable = !!(fs && dir);

    const fileOf = (name) => path.join(dir, String(name).replace(/[\\/:*?"<>|]/g, '_') + FILE_EXT);

    return {
        describe() {
            if (usable) return dir;
            const label = opts.labels && opts.labels.memory ? opts.labels.memory() : '';
            return label || 'memory';
        },
        list() {
            if (!usable) return Array.from(memory.keys()).sort();
            try {
                if (!fs.existsSync(dir)) return [];
                return fs
                    .readdirSync(dir)
                    .filter((file) => file.endsWith(FILE_EXT))
                    .map((file) => file.slice(0, -FILE_EXT.length))
                    .sort();
            } catch (e) {
                return [];
            }
        },
        read(name) {
            if (!usable) return memory.has(name) ? memory.get(name) : null;
            try {
                return fs.readFileSync(fileOf(name), 'utf8');
            } catch (e) {
                return null;
            }
        },
        write(name, text) {
            if (!usable) {
                memory.set(name, text);
                return {ok: true};
            }
            try {
                if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
                fs.writeFileSync(fileOf(name), text, 'utf8');
                return {ok: true};
            } catch (e) {
                return {ok: false, text: String(e && e.message ? e.message : e)};
            }
        },
        remove(name) {
            if (!usable) return {ok: memory.delete(name)};
            try {
                fs.unlinkSync(fileOf(name));
                return {ok: true};
            } catch (e) {
                return {ok: false, text: String(e && e.message ? e.message : e)};
            }
        }
    };
}

/* ------------------------------------------------------- block (de)serialising */

const literalText = (ext, target, input) => {
    if (!input) return '';
    // Two shapes: [1, shadowId] / {name, block, shadow}; literals are shadow blocks.
    let id = null;
    if (Array.isArray(input)) {
        id = typeof input[1] === 'string' ? input[1] : null;
    } else if (input && typeof input === 'object') {
        id = input.shadow || input.block || null;
    }
    if (!id) return '';
    const block = target.blocks && target.blocks.getBlock ? target.blocks.getBlock(id) : null;
    if (!block || !block.fields) return '';
    const field = block.fields.TEXT || block.fields.NUM;
    if (!field) return '';
    return String(field.value !== undefined ? field.value : field[0] === undefined ? '' : field[0]);
};

// Normalise VM field shapes to {name, value}; the array shape ([value, id]) is accepted too.
const normaliseFields = (fields) => {
    const out = {};
    for (const name of Object.keys(fields || {})) {
        const field = fields[name];
        if (Array.isArray(field)) {
            out[name] = {name, value: field[0] === undefined || field[0] === null ? '' : field[0]};
        } else if (field && typeof field === 'object') {
            out[name] = {name, value: field.value === undefined || field.value === null ? '' : field.value};
        } else {
            out[name] = {name, value: field === undefined || field === null ? '' : field};
        }
    }
    return out;
};

// Block ids referenced by the inputs (not the rest of the script behind next: a module carries only this run).
const childIds = (block) => {
    const ids = [];
    for (const name of Object.keys(block.inputs || {})) {
        const input = block.inputs[name];
        if (Array.isArray(input)) {
            if (typeof input[1] === 'string') ids.push(input[1]);
            if (typeof input[2] === 'string') ids.push(input[2]);
        } else if (input && typeof input === 'object') {
            if (input.block) ids.push(String(input.block));
            if (input.shadow && input.shadow !== input.block) ids.push(String(input.shadow));
        }
    }
    return ids;
};

// Collect the whole subtree below an entry block (shadow literals included), keep ids stable, and remap them only when applying.
const collectSubtree = (blocks, rootId) => {
    const seen = new Set();
    const out = [];
    const walk = (id) => {
        if (!id || seen.has(id)) return;
        const block = blocks.getBlock(id);
        if (!block) return;
        seen.add(id);
        out.push({
            id,
            opcode: block.opcode,
            shadow: !!block.shadow,
            inputs: JSON.parse(JSON.stringify(block.inputs || {})),
            fields: normaliseFields(block.fields)
        });
        for (const child of childIds(block)) walk(child);
    };
    walk(rootId);
    return out;
};

/* ------------------------------------------------------------ collect / apply */

/**
 * Collect one module: what an empty names list means is up to the caller (here it must not be empty).
 * @returns {{bundle?: object, error?: string, params?: object, empty?: Array<string>}}
 */
function collect(ext, name, names, util) {
    const runtime = (util && util.runtime) || ext.runtime;
    const targets = (runtime && runtime.targets) || [];
    const wanted = (names || []).map((item) => String(item).trim()).filter(Boolean);
    if (!name) return {error: 'emptyModule'};
    if (!wanted.length) return {error: 'emptyModuleNames'};

    const entries = [];
    const missing = [];
    for (const wantedName of wanted) {
        // Find the definition for this name: a function (visible by name + scope) or a class (same name).
        const found = ext._findDefinitions(wantedName, util);
        const classRecord = found.length ? null : ext._findClassForModule(wantedName, util);
        if (!found.length && !classRecord) {
            missing.push(wantedName);
            continue;
        }
        if (found.length) {
            const item = found[0];
            const blocks = collectSubtree(item.target.blocks, item.id);
            entries.push({kind: 'function', name: wantedName, blocks, opcode: item.block.opcode});
            continue;
        }
        // A class: its definition block plus its own methods ('*' as the method name takes them all).
        const blocks = collectSubtree(classRecord.target.blocks, classRecord.id);
        entries.push({kind: 'class', name: wantedName, blocks, opcode: classRecord.block.opcode});
    }

    // Class methods: also bring the methods belonging to the collected classes (when the name has '*' or the class itself was collected).
    const collectedClasses = entries.filter((entry) => entry.kind === 'class').map((entry) => entry.name);
    for (const target of targets) {
        const all = target && target.blocks && target.blocks._blocks;
        if (!all) continue;
        for (const id of Object.keys(all)) {
            const block = all[id];
            if (!block || !/^objects_methodDefine[1-6]$/.test(block.opcode)) continue;
            const className = literalText(ext, target, block.inputs && block.inputs.CLASS);
            if (collectedClasses.indexOf(className) < 0) continue;
            const already = entries.some((entry) => entry.kind === 'method' && entry.id === id);
            if (already) continue;
            entries.push({
                kind: 'method',
                id,
                name: literalText(ext, target, block.inputs && block.inputs.NAME),
                className,
                blocks: collectSubtree(target.blocks, id),
                opcode: block.opcode
            });
        }
    }

    if (!entries.length) return {error: 'noDefinitions', params: {NAMES: wanted.join(', ')}};
    return {
        bundle: {
            format: FORMAT,
            version: VERSION,
            name,
            createdAt: new Date().toISOString(),
            entries
        },
        missing
    };
}

/**
 * Inject the module's definitions into the caller's sprite. Same-name definitions are deleted first (the owner chose overwrite).
 * @returns {{ok: boolean, count?: number, error?: string, params?: object}}
 */
function apply(ext, bundle, util) {
    if (!bundle || bundle.format !== FORMAT) return {error: 'badModule'};
    const runtime = (util && util.runtime) || ext.runtime;
    const caller = util && util.target;
    if (!caller || !caller.blocks) return {error: 'badModule'};
    const blocks = caller.blocks;
    let count = 0;
    const prefix = 'fnmod' + Math.random().toString(36).slice(2, 8) + '_';

    let entryIndex = 0;
    for (const entry of bundle.entries || []) {
        entryIndex += 1;
        // Overwrite: delete this target's existing definition of the same kind first (only this target, never anyone else's).
        removeExisting(ext, caller, entry);

        // Each entry gets its own id range, otherwise a class and its methods inside one module overwrite each other
        // (caught by a unit test on 2026-12-01: after injecting, only the methods were left and the class had vanished).
        const idMap = new Map();
        entry.blocks.forEach((block, index) => idMap.set(block.id, prefix + entryIndex + '_' + index));
        const remap = (id) => (id ? idMap.get(id) || null : null);

        entry.blocks.forEach((block, index) => {
            const inputs = {};
            for (const name of Object.keys(block.inputs || {})) {
                const input = block.inputs[name];
                if (Array.isArray(input)) {
                    const copy = input.slice();
                    if (typeof copy[1] === 'string') copy[1] = remap(copy[1]) || copy[1];
                    if (typeof copy[2] === 'string') copy[2] = remap(copy[2]) || copy[2];
                    inputs[name] = copy;
                } else if (input && typeof input === 'object') {
                    inputs[name] = {
                        name: input.name,
                        block: input.block ? remap(input.block) : null,
                        shadow: input.shadow ? remap(input.shadow) : null
                    };
                }
            }
            try {
                blocks.createBlock({
                    id: idMap.get(block.id),
                    opcode: block.opcode,
                    next: null,
                    parent: null,
                    // A definition block must sit in the workspace to be visible and to take part in the lookup-at-call-time.
                    topLevel: index === 0,
                    shadow: !!block.shadow,
                    x: 60,
                    y: 60 + count * 120,
                    inputs,
                    fields: JSON.parse(JSON.stringify(block.fields || {}))
                });
            } catch (e) {
                /* createBlock failed: skip this block instead of failing the whole load */
            }
        });
        count += 1;
    }
    return {ok: true, count};
}

// Delete the caller's definition blocks that share an entry's name (functions by name, classes by class name, methods by class + method name).
function removeExisting(ext, target, entry) {
    const all = target.blocks && target.blocks._blocks;
    if (!all) return;
    const doomed = [];
    for (const id of Object.keys(all)) {
        const block = all[id];
        if (!block) continue;
        const opcode = String(block.opcode);
        if (!DEFINE_OPCODES.test(opcode)) continue;
        if (entry.kind === 'class' && /^objects_defineClass(?:Bare)?$/.test(opcode)) {
            if (literalText(ext, target, block.inputs && block.inputs.CLASS) === entry.name) doomed.push(id);
        } else if (entry.kind === 'function' && /^function_define[1-6]$/.test(opcode)) {
            if (literalText(ext, target, block.inputs && block.inputs.NAME) === entry.name) doomed.push(id);
        } else if (entry.kind === 'method' && /^objects_methodDefine[1-6]$/.test(opcode)) {
            const className = literalText(ext, target, block.inputs && block.inputs.CLASS);
            const methodName = literalText(ext, target, block.inputs && block.inputs.NAME);
            if (className === entry.className && methodName === entry.name) doomed.push(id);
        }
    }
    for (const id of doomed) {
        try {
            target.blocks.deleteBlock(id);
        } catch (e) {
            /* could not delete it: leave it - a failed overwrite only leaves one extra old definition */
        }
    }
}

module.exports = {
    FORMAT,
    VERSION,
    FILE_EXT,
    DEFINE_OPCODES,
    makeStore,
    collect,
    apply,
    defaultDir,
    literalText,
    collectSubtree
};
