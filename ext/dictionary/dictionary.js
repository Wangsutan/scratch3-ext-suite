/*
 * Scratch 3 dictionary extension — entry point.
 *
 * A standalone extension: it registers itself into the running Scratch VM through
 * ext/dictionary-preload.js and needs nothing from any other extension. It adds a Dictionary
 * category: named key/value maps that a project can fill, read and walk, without
 * hand-rolling two parallel lists and an "item # of" search for every lookup (the O(n)
 * pattern the platform forces today).
 *
 * Storage is per sprite, like Scratch's own "for this sprite only" variables: the same
 * dictionary name in two sprites is two different dictionaries, so a sprite can keep its
 * own table without a naming convention. Blocks are handed their target through the
 * extension API's BlockUtility (util.target), which is also how a clone gets its own copy
 * of the table.
 *
 * Two things this first version deliberately does NOT do (both are decisions for the
 * owner, not omissions):
 *   - it does not persist. Extension state is not part of project.json in Scratch 3, so a
 *     dictionary lives as long as the running project does; saving and reopening the .sb3
 *     starts empty. Snapshot blocks (dictionary <-> Scratch list) are the usual fix and
 *     are the obvious next step;
 *   - it does not share one table between sprites. A "for all sprites" scope would be a
 *     second switch on every block, and a block's dropdown cannot be rebuilt while Scratch
 *     runs, so that decision needs to be made up front rather than bolted on.
 *
 * Default export: CommonJS class, instantiated as `new DictionaryExtension(runtime[,
 * options])`. `options.locale` is optional: a locale string or a getter for one;
 * dictionary-preload.js hands over the VM's own getLocale, which is what makes the palette
 * follow Scratch's language.
 */
'use strict';

const l10n = require('./dictionary-i18n');
const {palette} = require('./dictionary-blocks');

// Keys and dictionary names are compared as strings: "1" and 1 are the same key, which is
// what a text field can offer and what a project that computed the key would expect.
const asName = (value) => (value === undefined || value === null ? '' : String(value));

// Values keep their number-ness when they are numbers, so a stored 3 comes back as a
// number and arithmetic on the reporter works; everything else is stored as text.
const asValue = (value) => {
    if (typeof value === 'number') return value;
    return value === undefined || value === null ? '' : String(value);
};

class DictionaryExtension {
    constructor(runtime, options) {
        this.runtime = runtime;
        // Kept, not resolved: the palette is rebuilt from scratch on every getInfo call,
        // and a getter lets a language switch show up in that rebuild.
        this._locale = options && options.locale;
        // target id -> Map(dictionary name -> Map(key -> value)). A Map per level keeps
        // insertion order, which is what "key [INDEX] of [NAME]" walks.
        this._byTarget = new Map();

        // Published handle: dictionary-preload.js uses it to tell "the category is already
        // registered" (a second injection, or a build that loaded the module itself) from
        // "register it now", so one VM never gets two Dictionary categories.
        if (typeof window !== 'undefined') {
            window.__scratchDictionary = this;
        }
    }

    /* ------------------------------------------------------------- storage */

    _store(util) {
        const id = this._targetId(util);
        let store = this._byTarget.get(id);
        if (!store) {
            store = new Map();
            this._byTarget.set(id, store);
        }
        return store;
    }

    _targetId(util) {
        const target = util && util.target;
        if (!target) return '';
        if (target.id !== undefined && target.id !== null) return String(target.id);
        if (typeof target.getName === 'function') return String(target.getName());
        return '';
    }

    // The dictionary a block names, created on first touch: "set [KEY] of [NAME]" is what
    // creates a dictionary, so no separate "create" block is needed.
    _dict(args, util) {
        const name = asName(args && args.NAME);
        const store = this._store(util);
        let dict = store.get(name);
        if (!dict) {
            dict = new Map();
            store.set(name, dict);
        }
        return dict;
    }

    /* -------------------------------------------------------------- blocks */

    // Empties the named dictionary but keeps it, so the next "set" does not have to create
    // it again and the block reads the same whether or not the dictionary existed.
    clearDictionary(args, util) {
        this._dict(args, util).clear();
    }

    setValue(args, util) {
        this._dict(args, util).set(asName(args.KEY), asValue(args.VALUE));
    }

    // A missing key used to read as "" -- and "" inside say shows no speech bubble at all, so
    // the mistake was invisible: the learner saw a blank answer, not a missing key. Scratch
    // has no exceptions, so the answer itself carries the error, in the palette's language
    // and starting with a cross (see dictionary-i18n.js). "has key" stays a plain question
    // for the cases where the project wants to branch instead of shout.
    getValue(args, util) {
        const dict = this._dict(args, util);
        const key = asName(args.KEY);
        if (!dict.has(key)) {
            return this._error('missingKey', {NAME: asName(args.NAME), KEY: key});
        }
        return dict.get(key);
    }

    hasKey(args, util) {
        return this._dict(args, util).has(asName(args.KEY));
    }

    deleteKey(args, util) {
        this._dict(args, util).delete(asName(args.KEY));
    }

    keyCount(args, util) {
        return this._dict(args, util).size;
    }

    // The whole dictionary as one line of text: `{"hp": 7, "name": "cat"}`, and `{}` when it
    // has no keys -- an empty dictionary still prints as a dictionary, so "my dict is empty"
    // and "your block did nothing" stop looking the same. Keys keep insertion order, which is
    // the order the nth-key block walks. Values are JSON-quoted so a value containing a quote, a
    // comma or a line break cannot make the output ambiguous.
    printDictionary(args, util) {
        const dict = this._dict(args, util);
        if (dict.size === 0) return '{}';
        const parts = [];
        for (const [key, value] of dict) {
            const shown = typeof value === 'number' ? String(value) : JSON.stringify(String(value));
            parts.push(JSON.stringify(key) + ': ' + shown);
        }
        return '{' + parts.join(', ') + '}';
    }

    // 1-based, in insertion order -- the order Scratch lists use, so a project that walks a
    // dictionary reads like the one it replaces. Kept because it is the only way to walk the
    // keys (no block can return a list), but an out-of-range index now says so instead of
    // reading as "" for the same silent-show reason as getValue above.
    keyAtIndex(args, util) {
        const dict = this._dict(args, util);
        const raw = args && args.INDEX;
        const numeric = Number(raw);
        if (String(raw === undefined || raw === null ? '' : raw).trim() === '' || !Number.isFinite(numeric) || numeric < 1) {
            return this._error('badIndex', {INDEX: asName(raw)});
        }
        const index = Math.floor(numeric);
        if (index > dict.size) {
            return this._error('noSuchIndex', {
                NAME: asName(args.NAME),
                COUNT: dict.size,
                INDEX: index
            });
        }
        let position = 0;
        for (const key of dict.keys()) {
            position += 1;
            if (position === index) return key;
        }
        return '';
    }

    // The error template for the language Scratch is running in, with {NAME}/{KEY}/{INDEX}/
    // {COUNT} filled in. Placeholders are plain braces, not the [NAME] form used by block
    // text: these strings are answers, not blocks, and never reach the palette.
    _error(id, params) {
        let text = l10n.strings(this._localeName()).errors[id] || id;
        for (const [name, value] of Object.entries(params || {})) {
            text = text.split('{' + name + '}').join(String(value));
        }
        return text;
    }

    /* ------------------------------------------------------------- palette */

    // The palette, in the language Scratch is currently running in (see dictionary-blocks.js).
    getInfo() {
        return palette(l10n.strings(this._localeName()));
    }

    _localeName() {
        return l10n.pickLocale([this._locale]);
    }

    dispose() {
        this._byTarget.clear();
        if (typeof window !== 'undefined' && window.__scratchDictionary === this) {
            delete window.__scratchDictionary;
        }
    }
}

module.exports = DictionaryExtension;
