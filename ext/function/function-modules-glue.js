'use strict';
/*
 * Module-library blocks (save / load / delete / list / folder) for the Functions extension,
 * split out of function.js. The file IO itself lives in function-modules.js; these are the
 * block handlers that glue it to the palette.
 *
 * A factory rather than a plain object because the handlers need asName and the modules
 * module, which live in function.js.
 */

module.exports = ({asName, modules}) => ({
    saveModule(args, util) {
        const moduleName = asName(args.MODULE);
        const names = String(args.NAMES === undefined || args.NAMES === null ? '' : args.NAMES)
            .split(/[,，;；\s]+/)
            .map((item) => item.trim())
            .filter(Boolean);
        const collected = modules.collect(this, moduleName, names, util);
        if (collected.error) return this._error(collected.error, collected.params);
        const written = this._modules.write(moduleName, JSON.stringify(collected.bundle, null, 1));
        if (!written.ok) return this._error('moduleWriteFailed', {DETAIL: written.text});
        this._refreshPalette();
        return '';
    },

    loadModule(args, util) {
        const moduleName = asName(args.MODULE);
        const text = this._modules.read(moduleName);
        if (text === null || text === undefined) return this._error('noModule', {NAME: moduleName});
        let bundle = null;
        try {
            bundle = JSON.parse(text);
        } catch (e) {
            return this._error('badModule', {});
        }
        const applied = modules.apply(this, bundle, util);
        if (applied.error) return this._error(applied.error, applied.params);
        this._refreshPalette();
        return '';
    },

    deleteModule(args, util) {
        const moduleName = asName(args.MODULE);
        const removed = this._modules.remove(moduleName);
        if (!removed.ok) return this._error('moduleDeleteFailed', {DETAIL: removed.text});
        return '';
    },

    moduleList() {
        return this._modules.list().join(', ');
    },

    moduleHome() {
        return this._modules.describe();
    },
});
