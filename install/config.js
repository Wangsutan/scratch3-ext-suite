'use strict';

// Paths and constants shared by the installer's modules. Written in the same style as the
// gamepad project's installer (install/config.js), but for a suite of extensions: the
// catalog lists what may be installed, ext/ holds the vendored extension sources, and the
// generated preload loads the selected extensions from one BrowserWindow preload.

const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.resolve(__dirname, '..');
const VERSION = (() => {
    try {
        return fs.readFileSync(path.join(PKG_ROOT, 'VERSION'), 'utf8').trim() || 'unknown';
    } catch (e) {
        return 'unknown';
    }
})();

const CATALOG_PATH = path.join(PKG_ROOT, 'catalog.json');
const EXT_ROOT = path.join(PKG_ROOT, 'ext');

// The generated preload lives at <app>/ext/preload.js, one directory next to the extension
// sources it requires. The snippet injected into dist/main/main.js is the same shape the
// gamepad installer writes, with its own marker so both installers can recognise each other.
const PRELOAD_NAME = 'preload.js';
const PRELOAD_REGEX = /webPreferences:\{(?=[^}]*contextIsolation:!1,nodeIntegration:!0)/;
const PRELOAD_SNIPPET = 'preload:__dirname+"/../../ext/preload.js"/*scratch3-ext-suite*/,';
const PRELOAD_MARKER = '/*scratch3-ext-suite*/';
const LEGACY_PRELOAD_SNIPPET = 'preload:__dirname+"/../../ext/preload.js"/*scratch3-gamepad*/,';
const LEGACY_PRELOAD_MARKER = '/*scratch3-gamepad*/';
const PRELOAD_HEADER = 'scratch3-ext-suite preload';

const MANIFEST_NAME = 'scratch3-ext-suite.json';
const STATE_DIR_NAME = '.scratch3-ext-suite';


// A string that only exists in the custom renderer build that loads the gamepad extension
// straight from <resources>/ext/gamepad.js (the Arch scratch3 package on omarchy, and the
// older patch-hoc builds). On those builds the gamepad must stay in <resources>/ext/ and is
// NOT put into the generated preload, or it would register twice.
const HOC_NEEDLE = 'maybeLoadGamepad';

function fail(message, exitCode) {
    const error = new Error(message);
    error.exitCode = exitCode || 1;
    throw error;
}

module.exports = {
    PKG_ROOT,
    VERSION,
    CATALOG_PATH,
    EXT_ROOT,
    PRELOAD_NAME,
    PRELOAD_REGEX,
    PRELOAD_SNIPPET,
    PRELOAD_MARKER,
    LEGACY_PRELOAD_SNIPPET,
    LEGACY_PRELOAD_MARKER,
    PRELOAD_HEADER,
    MANIFEST_NAME,
    STATE_DIR_NAME,
    HOC_NEEDLE,
    fail
};
