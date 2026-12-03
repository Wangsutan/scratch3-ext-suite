/*
 * Scratch 3 functions extension — entry point.
 *
 * Standalone: ext/function-preload.js registers it; nothing here needs another extension.
 * It adds a Functions category: PURE functions with declared types, callable from any reporter
 * slot, scoped to one sprite (or global).
 *
 * A function is defined with a C-shaped block whose inner stack IS the body:
 *
 *   define [local] function [double] with [x] : [float] returns [float]
 *   ┌
 *   |  return ( (x) * (2) )      <- real Scratch blocks, official operator included
 *   └
 *
 * Resolution (owner, 2026-12-01: no cache - every call reads the blocks):
 *   - on each call, scan every target's blocks and find function_define[1-6] by name literal + scope,
 *     read the parameter names/types/return type/SUBSTACK body off the block and run it on the spot;
 *   - no registry and no cross-call cache, so whether the defining script ever ran does not matter (the ordering problem disappears),
 *     and parameter/type edits take effect immediately without re-running the definition or restarting.
 *
 * Locals (`set local` / `local`) live in one call frame: one per recursion level, destroyed on return, invisible outside,
 * so functions stay pure.
 *
 * Delete function: pushes the name into this run's disabled set so calls stop resolving it; running define function again restores it.
 * (A block cannot delete another target's block, so disabling is the closest semantics available.)
 *
 * Defined functions appear as **draggable call blocks** in the Functions category: getInfo() scans the workspace,
 * and define/delete calls extensionManager.refreshBlocks() to rebuild the category.
 *
 * Default export: CommonJS class, `new FunctionExtension(runtime[, options])`.
 * `options.locale` — locale string or getter (the palette follows Scratch's language).
 * `options.extensionManager` — used to refresh the palette after a definition changes.
 */
'use strict';

const l10n = require('./function-i18n');
const {palette, MAX_ARITY, TYPES} = require('./function-blocks');
const objects = require('./function-objects');
const modules = require('./function-modules');
const {TYPE, checkValue} = require('./function-types');
const interp = require('./function-interp');

const asName = (value) => (value === undefined || value === null ? '' : String(value).trim());

// How deep a nested call chain may go. Scratch has no stack guard of its own.
const MAX_DEPTH = 64;

const DEFINE_OPCODE = /^function_define[1-6]$/;

class FunctionExtension {
    constructor(runtime, options) {
        this.runtime = runtime;
        this._locale = options && options.locale;
        this._manager = options && options.extensionManager;
        // Delete function only disables the name: a block cannot be removed, and the disabled set expresses "stop using this name".
        this._disabled = new Set();
        // Categories: 'functions' | 'objects' | 'modules'. One install registers three categories that share this logic,
        // and each exposes only its own blocks (owner, 2026-12-02: 46 blocks in one category was too crowded).
        this._category = (options && options.category) || 'functions';
        // Module library: stored under <home>/ScratchModules by default; tests inject an in-memory store (options.moduleStore).
        this._modules = (options && options.moduleStore) ||
            modules.makeStore({labels: {memory: () => this._l10nBlocks().moduleMemory}});
        // Collapse: the palette initially shows only the arities the project uses (otherwise 6+6 blocks fill it up).
        // Toggled by the "show all arities" command block (blockType:'button' is
        // dropped by the VM in 3.32.1 - measured 2026-12-01 - hence a command block).
        this._showAll = false;

        // Remember which global *this* instance published: the three categories share this
        // class, and dispose() must remove exactly the one it created (older code only ever
        // removed __scratchFunction, so an objects or modules instance left its global behind
        // and a later registration believed the extension was still live).
        this._publishedGlobal = null;
        if (typeof window !== 'undefined') {
            this._publishedGlobal =
                this._category === 'objects'
                    ? '__scratchObjects'
                    : this._category === 'modules'
                      ? '__scratchModules'
                      : '__scratchFunction';
            window[this._publishedGlobal] = this;
        }
    }

    /* ------------------------------------------------------------ identity */

    _targetId(util) {
        return this._spriteKeyOf(util && util.target);
    }

    _spriteKeyOf(target) {
        if (!target) return '';
        const sprite = target.sprite;
        if (sprite && Array.isArray(sprite.clones) && sprite.clones[0]) {
            const origin = sprite.clones[0];
            if (origin.id !== undefined && origin.id !== null) return String(origin.id);
        }
        if (target.id !== undefined && target.id !== null) return String(target.id);
        if (typeof target.getName === 'function') return String(target.getName());
        return '';
    }

    /* ----------------------------------------------------------- discovery */

    // The literal text stored in an input slot, or null when it holds a reporter.
    _inputLiteral(target, input) {
        const blocks = target && target.blocks;
        if (!blocks || !input) return null;
        const fieldText = (block) => {
            if (!block || !block.fields) return null;
            const field = block.fields.TEXT || block.fields.NUM;
            if (!field) return null;
            const value = field.value !== undefined ? field.value : field[0];
            return value === undefined || value === null ? null : String(value);
        };
        if (Array.isArray(input)) {
            const primary = input[1];
            if (Array.isArray(primary)) return String(primary[1]);
            if (typeof primary === 'string') return fieldText(blocks.getBlock(primary));
            return null;
        }
        if (typeof input !== 'object' || !input.block) return null;
        if (input.shadow && input.block === input.shadow) return fieldText(blocks.getBlock(input.block));
        return null;
    }

    _fieldValue(block, name) {
        const field = block && block.fields && block.fields[name];
        if (!field) return undefined;
        return field.value !== undefined ? field.value : field[0];
    }

    // All definition blocks named `name`, best match first (own sprite → stage → other global).

    // Build the record a call needs, straight from the block (no cache).

    // Everything the palette needs to list one call block per defined function.
    _collectFunctions() {
        const runtime = this.runtime;
        const targets = (runtime && runtime.targets) || [];
        const seen = new Map();
        for (const target of targets) {
            const blocks = target && target.blocks;
            const all = blocks && blocks._blocks;
            if (!all) continue;
            for (const id of Object.keys(all)) {
                const block = all[id];
                if (!block || !DEFINE_OPCODE.test(block.opcode)) continue;
                const name = this._inputLiteral(target, block.inputs && block.inputs.NAME);
                if (!name || this._disabled.has(name)) continue;
                const arity = Number(block.opcode.slice(-1));
                const declared = this._fieldValue(block, 'SCOPE');
                const scope = target.isStage || declared === 'global' ? 'global' : 'local';
                const key = name + '#' + arity + '#' + scope;
                if (seen.has(key)) continue;
                seen.set(key, {name, arity, scope});
            }
        }
        return Array.from(seen.values()).sort((a, b) => a.name.localeCompare(b.name));
    }

    /* ------------------------------------------------------------- blocks */

    // define function: the block itself is the registration (nothing to store); this only re-enables the name and refreshes the palette.
    defineFor(arity, args, util) {
        const name = asName(args.NAME);
        if (name) this._disabled.delete(name);
        this._refreshPalette();
    }

    // delete function: disables the name and drops its palette entry (redefining restores it).
    deleteFunction(args, util) {
        const name = asName(args.NAME);
        if (name) this._disabled.add(name);
        this._refreshPalette();
    }

    // define method [name] of [class] (1..6 parameters): the body is the C-shaped block's stack, and defining stores no state.
    methodDefineFor(arity, args, util) {
        this._refreshPalette();
    }

    // call function [1..6]: every arity funnels through here.
    callFor(arity, args, util) {
        const values = [];
        for (let i = 1; i <= arity; i++) values.push(args['A' + i]);
        const answer = this._call(asName(args.NAME), values, util, 0, {steps: 0});
        return answer.ok ? answer.value : answer.text;
    }

    // The object facade: both the interpreter (blocks inside a body) and scripts (blocks dragged out) go through here,
    // so error text and type checks exist in one place.
    // The object/class table list names are localised (they show up in the variable pane).
    _listLabels() {
        return objects.labelsFor(this._localeName());
    }

    // The module library needs class definitions by name: reuse objects.findClass (the overwrite path uses it too).
    _findClassForModule(name, util) {
        return objects.findClass(this, name, util);
    }


    // call method of object [id]: look the method up along the object's own class chain every time (no cache).

    /* ------------------------------------------------- class / object blocks */

    /* ------------------------------------------------------- module library (import) */

    // save module [name] containing [list]: writes the definition blocks (bodies included) to a .fnmod file by name.

    // load module [name]: read the file -> inject the definition blocks into the caller's sprite (same name overwrites) -> callable at once.


    // module list (reporter): comma separated; you can also assemble it yourself.

    // module folder (reporter): tells the user where the files live.

    defineClass(args, util) {
        // A class definition is the block in the workspace itself, with no state; this only refreshes the palette.
        this._refreshPalette();
    }

    addField(args, util) {
        // add field works the same way: fields are rescanned on every object read, so this only refreshes the palette.
        this._refreshPalette();
    }

    addExtend(args, util) {
        // extends is declared by its block too; no state, palette refresh only.
        this._refreshPalette();
    }

    defineClassBare(args, util) {
        // The clean define-class form: block only, no state.
        this._refreshPalette();
    }

    newObject(args, util) {
        const created = objects.create(this, args.CLASS, util);
        return created.error ? this._error(created.error, created.params) : created.id;
    }

    objectField(args, util) {
        const read = objects.readField(this, args.OBJECT, args.FIELD, util);
        return read.error ? this._error(read.error, read.params) : read.value;
    }

    objectSet(args, util) {
        const written = objects.writeField(this, args.OBJECT, args.FIELD, args.VALUE, util);
        return written.error ? this._error(written.error, written.params) : '';
    }

    objectClass(args, util) {
        const found = objects.classOf(this, args.OBJECT, util);
        return found.error ? this._error(found.error, found.params) : found.value;
    }

    // These two only mean something inside a method body; dragged out as a script they answer with an explicit x instead of a silent 0.
    thisField(args, util) {
        return this._error('thisOutsideMethod', {});
    }

    setThisField(args, util) {
        return this._error('thisOutsideMethod', {});
    }

    // call method of object [id] (1..6 parameters): every arity funnels through here.
    objectCallFor(arity, args, util) {
        const values = [];
        for (let i = 1; i <= arity; i++) values.push(args['A' + i]);
        const answer = this._callMethod(asName(args.NAME), args.OBJECT, values, util, 0, {steps: 0});
        return answer.ok ? answer.value : answer.text;
    }


    // The shared part of one call: functions and methods both come through here (a method just has self).


    /* ------------------------------------------------ palette (per function) */

    // Rebuild the category after every define/delete: defined functions appear in Functions as draggable call blocks.
    // Arities the project uses: definition blocks, call blocks and the named call blocks the palette generates all count.

    // Method/object call arities are tracked separately: a function using one parameter does not mean methods show one.


    // The palette button: collapse / expand the arities.

    // Which arities the palette offers while collapsed.



    // One draggable reporter per defined function: the name is in the label, the slots are the
    // function's arity, and each gets its own opcode so scratch-blocks can draw them side by side.


    getInfo() {
        const L = l10n.strings(this._localeName());
        const info = palette(L, {
            category: this._category,
            arities: this._aritiesForPalette(),
            methodArities: this._methodAritiesForPalette(),
            toggle: {text: this._showAll ? L.blocks.collapseArity : L.blocks.expandArity}
        });
        // Named call blocks belong to the Functions category only.
        if (this._category === 'functions') {
            const named = this._collectFunctions().map((fn) => this._callBlockFor(fn, L));
            if (named.length) info.blocks = info.blocks.concat(['---'], named);
        }
        return info;
    }


    _localeName() {
        return l10n.pickLocale([this._locale]);
    }

    _typeLabel(type) {
        const dict = l10n.strings(this._localeName());
        return (dict.types && dict.types[type]) || String(type);
    }

    _l10nBlocks() {
        return l10n.strings(this._localeName()).blocks;
    }

    _error(code, params) {
        const dict = l10n.errors(this._localeName());
        const template = dict[code];
        if (!template) return '✗ ' + code;
        return l10n.fill(template, params);
    }

    /* ----------------------------------------------- extra blocks (no-ops) */



    // local / set local are handled by the interpreter inside a body; outside they are "read 0" and a no-op.




    listItem(args, util) {
        const list = this._list(args, util);
        if (!list) return this._error('listMissing', {NAME: String(args.LIST)});
        const index = Math.floor(Number(args.INDEX));
        if (!(index >= 1)) return this._error('badIndex', {INDEX: String(args.INDEX)});
        if (index > list.value.length) {
            return this._error('indexOutOfRange', {
                NAME: String(args.LIST),
                INDEX: String(index),
                COUNT: String(list.value.length)
            });
        }
        return list.value[index - 1];
    }

    listLength(args, util) {
        const list = this._list(args, util);
        if (!list) return this._error('listMissing', {NAME: String(args.LIST)});
        return list.value.length;
    }

    _list(args, util) {
        const target = util && util.target;
        const name = String(args.LIST);
        if (!target || !target.lists || !Object.prototype.hasOwnProperty.call(target.lists, name)) return null;
        return target.lists[name];
    }

    dispose() {
        this._disabled.clear();
        if (typeof window === 'undefined') return;
        const published = this._publishedGlobal;
        // Only remove the global when it still points at this instance: a retry may have
        // registered a replacement in the meantime.
        if (published && window[published] === this) delete window[published];
        this._publishedGlobal = null;
    }
}

// The per-arity block methods and the palette helpers live in their own files; see the
// require() calls at the bottom of this file.

// The palette/arity surface and the body-only block handlers live in their own files and are
// mixed in here, so `this` keeps working and function.js stays the call engine.
Object.assign(FunctionExtension.prototype, require('./function-palette')({MAX_ARITY, objects}));
Object.assign(FunctionExtension.prototype, require('./function-body-blocks'));
Object.assign(FunctionExtension.prototype, require('./function-modules-glue')({asName, modules}));
// One method per arity for the palette's own call/define/method blocks.
require('./function-arity-blocks').install(FunctionExtension, MAX_ARITY);
// The call engine (definition lookup, body walk, object/method calls).
Object.assign(FunctionExtension.prototype, require('./function-engine')({
    interp, objects, MAX_DEPTH, DEFINE_OPCODE, asName, checkValue, TYPE, TYPES,
}));

module.exports = FunctionExtension;
