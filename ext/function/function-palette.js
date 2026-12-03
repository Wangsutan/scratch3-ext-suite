'use strict';
/*
 * Palette and arity handling for the Functions extension, split out of function.js.
 *
 * Which parameter counts the category offers, and the collapse/expand toggle. function.js
 * mixes these onto FunctionExtension.prototype (see the Object.assign there), so `this` is
 * the extension instance; the file boundary is only for readability.
 *
 * A factory rather than a plain object because the methods read MAX_ARITY and the object
 * facade, which live in function.js: passing them in keeps this file free of a require cycle.
 */

// Small stable hash so a per-function block keeps its opcode across palette refreshes.
const stableHash = (text) => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return h.toString(36);
};

module.exports = ({MAX_ARITY, objects}) => ({
    _aritiesInUse() {
        if (this._category === 'objects') return this._methodAritiesInUse();
        const runtime = this.runtime;
        const targets = (runtime && runtime.targets) || [];
        const seen = new Set();
        for (const target of targets) {
            const blocks = target && target.blocks;
            const all = blocks && blocks._blocks;
            if (!all) continue;
            for (const id of Object.keys(all)) {
                const opcode = String((all[id] && all[id].opcode) || '');
                const match = /^function_(?:define|call)([1-6])$/.exec(opcode) ||
                    /^function_callOf[lg]([1-6])_/.exec(opcode);
                if (match) seen.add(Number(match[1]));
            }
        }
        return Array.from(seen).sort((a, b) => a - b);
    },

    _methodAritiesInUse() {
        const runtime = this.runtime;
        const targets = (runtime && runtime.targets) || [];
        const seen = new Set();
        for (const target of targets) {
            const all = target && target.blocks && target.blocks._blocks;
            if (!all) continue;
            for (const id of Object.keys(all)) {
                const match = objects.METHOD_DEFINE_OPCODE.exec(String(all[id] && all[id].opcode)) ||
                    objects.METHOD_CALL_OPCODE.exec(String(all[id] && all[id].opcode));
                if (match) seen.add(Number(match[1]));
            }
        }
        return Array.from(seen).sort((a, b) => a - b);
    },

    _methodAritiesForPalette() {
        if (this._showAll) {
            return Array.from({length: MAX_ARITY}, (unused, i) => i + 1);
        }
        const inUse = this._methodAritiesInUse();
        return inUse.length ? inUse : [1];
    },

    toggleArity() {
        this._showAll = !this._showAll;
        this._refreshPalette();
    },

    _aritiesForPalette() {
        if (this._showAll) {
            return Array.from({length: MAX_ARITY}, (unused, i) => i + 1);
        }
        const inUse = this._aritiesInUse();
        // Before anything is used keep at least the one-parameter entry, otherwise "hidden"
        // means "nothing to drag".
        return inUse.length ? inUse : [1];
    },

    _refreshPalette() {
        const manager = this._manager;
        if (!manager || typeof manager.refreshBlocks !== 'function') return;
        try {
            const result = manager.refreshBlocks();
            if (result && typeof result.catch === 'function') result.catch(() => {});
        } catch (e) {
            /* ignore when there is no refresh channel: the palette updates on its next registration (or a Scratch restart) */
        }
    },

    _callBlockFor(fn, L) {
        const key = fn.name + '#' + fn.arity + '#' + fn.scope;
        const hash = stableHash(key);
        const opcode = 'callOf' + fn.scope.charAt(0) + fn.arity + '_' + hash;
        const method = 'callNamed_' + hash;
        if (typeof this[method] !== 'function') {
            // Same resolution path as call function, with the name fixed by the label.
            this[method] = (args, util) => this.callFor(fn.arity, Object.assign({NAME: fn.name}, args), util);
        }
        const args = {};
        for (let i = 1; i <= fn.arity; i++) args['A' + i] = {type: 'string', defaultValue: ''};
        // The brackets and separators around the parameter slots follow the locale text: full-width for Chinese, half-width elsewhere (the fixed parts
        // of this block are only the slots, and {name}/{scope} are substituted above).
        const chinese = L.blocks.callNamed.indexOf('\uFF08') >= 0;
        const open = chinese ? '\uFF08' : '(';
        const close = chinese ? '\uFF09' : ')';
        const sep = chinese ? '\uFF0C' : ', ';
        const slots = fn.arity
            ? open + Array.from({length: fn.arity}, (unused, i) => '[A' + (i + 1) + ']').join(sep) + close
            : '';
        const text = L.blocks.callNamed
            .replace('{name}', fn.name)
            .replace('{scope}', fn.scope === 'global' ? L.scopes.global : L.scopes.local)
            .replace('{slots}', slots);
        return {opcode, blockType: 'reporter', text, arguments: args, func: method};
    },
});
