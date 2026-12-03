'use strict';

// The parts of the install/uninstall flow that live on disk: extension file copying, the
// main-process preload patch, archive backup/parking helpers, host detection, and the
// read-only probes --status uses. The unpack/patch approach follows the gamepad installer
// (extract app.asar to app/, rename the archive away, add webPreferences.preload), extended
// to several extensions and to the package-style build that loads one extension itself.

const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');

const SEARCH_CHUNK = 1024 * 1024;

function jsFiles(dir) {
    return fs
        .readdirSync(dir)
        .filter((name) => name.endsWith('.js'))
        .sort();
}

function copyJs(from, to) {
    fs.mkdirSync(to, {recursive: true});
    for (const name of jsFiles(from)) {
        fs.copyFileSync(path.join(from, name), path.join(to, name));
    }
}

function copyDir(from, to) {
    fs.mkdirSync(to, {recursive: true});
    for (const entry of fs.readdirSync(from, {withFileTypes: true})) {
        const src = path.join(from, entry.name);
        const dst = path.join(to, entry.name);
        if (entry.isDirectory()) copyDir(src, dst);
        else fs.copyFileSync(src, dst);
    }
}

function mainPath(appDir) {
    return path.join(appDir, 'dist', 'main', 'main.js');
}

function readMain(appDir) {
    return fs.readFileSync(mainPath(appDir), 'utf8');
}

// What the main process currently says about the preload:
//   suite          -- already patched by this installer
//   gamepad        -- patched by the gamepad installer; the snippet can be upgraded in place
//   patchable      -- the webPreferences object exists and has no preload key yet
//   foreign-preload-- someone else's preload is already there; we must not guess
//   unpatchable    -- no webPreferences{contextIsolation:!1,nodeIntegration:!0} anchor
function classifyMain(src) {
    if (src.indexOf(config.PRELOAD_MARKER) !== -1) return 'suite';
    if (src.indexOf(config.LEGACY_PRELOAD_MARKER) !== -1) return 'gamepad';
    const match = config.PRELOAD_REGEX.exec(src);
    if (!match) return 'unpatchable';
    const start = match.index;
    const close = src.indexOf('}', start);
    const region = src.slice(start, close === -1 ? start + 400 : close);
    if (/\bpreload\s*:/.test(region)) return 'foreign-preload';
    return 'patchable';
}

// Returns one of {patched, already-patched, upgraded-from-gamepad, foreign-preload,
// patch-point-not-found}. A failed result changes nothing on disk.
function patchMain(appDir) {
    const target = mainPath(appDir);
    if (!fs.existsSync(target)) {
        config.fail('missing ' + target + ' (is this the Scratch 3 desktop build?)');
    }
    const src = fs.readFileSync(target, 'utf8');
    const state = classifyMain(src);

    if (state === 'suite') return 'already-patched';
    if (state === 'foreign-preload') return 'foreign-preload';
    if (state === 'unpatchable') return 'patch-point-not-found';

    let next;
    if (state === 'gamepad') {
        next = src.split(config.LEGACY_PRELOAD_SNIPPET).join(config.PRELOAD_SNIPPET);
        if (next === src) return 'patch-point-not-found';
    } else {
        next = src.replace(config.PRELOAD_REGEX, 'webPreferences:{' + config.PRELOAD_SNIPPET);
    }
    fs.writeFileSync(target, next);
    return state === 'gamepad' ? 'upgraded-from-gamepad' : 'patched';
}

function hasSuiteMarker(appDir) {
    try {
        return readMain(appDir).indexOf(config.PRELOAD_MARKER) !== -1;
    } catch (e) {
        return false;
    }
}

// Never overwrite an existing backup: app.asar.bak may be the only pristine copy of the app,
// and the asar is renamed away right after this runs.
function backupPath(asarPath) {
    let candidate = asarPath + '.bak';
    let n = 1;
    while (fs.existsSync(candidate)) {
        candidate = asarPath + '.bak.' + n;
        n++;
    }
    return candidate;
}

// Free name for a directory parked next to another one, in the .bak.N spirit of backupPath.
function freePath(base) {
    let candidate = base;
    let n = 1;
    while (fs.existsSync(candidate)) {
        candidate = base + '.' + n;
        n++;
    }
    return candidate;
}

// Archive backups next to resources/, earliest first. backupPath() names the first one
// `app.asar.bak` and later ones `app.asar.bak.N`. An uninstall restores the LAST entry: a
// second install backs up the archive that matched the tree being uninstalled, while the
// pristine one may be an older Scratch build.
function backupFiles(resources) {
    if (!fs.existsSync(resources)) return [];
    const found = [];
    for (const name of fs.readdirSync(resources)) {
        const m = /^app\.asar\.bak(?:\.(\d+))?$/.exec(name);
        if (m) found.push({name, order: m[1] ? Number(m[1]) : 0});
    }
    found.sort((a, b) => a.order - b.order);
    return found.map((entry) => path.join(resources, entry.name));
}

// Trees parked by an interrupted run (see the `app.preinstall` path in install.js). They are
// derived copies of the archive, so --purge may delete them; otherwise they are only reported.
function parkedTrees(resources) {
    if (!fs.existsSync(resources)) return [];
    return fs
        .readdirSync(resources)
        .filter((name) => /^app\.preinstall/.test(name))
        .map((name) => path.join(resources, name));
}

function purgeParked(resources) {
    for (const tree of parkedTrees(resources)) fs.rmSync(tree, {recursive: true, force: true});
}

// Shared by both uninstall paths: park the tree (default) or delete it (--purge).
function disposeTree(appDir, opts) {
    if (opts && opts.purge) {
        fs.rmSync(appDir, {recursive: true, force: true});
        return null;
    }
    const parked = freePath(appDir + '.uninstalled');
    fs.renameSync(appDir, parked);
    return parked;
}

function fileContains(file, needle) {
    const data = Buffer.isBuffer(needle) ? needle : Buffer.from(String(needle));
    if (data.length === 0) return true;
    const fd = fs.openSync(file, 'r');
    try {
        const size = fs.fstatSync(fd).size;
        let carry = Buffer.alloc(0);
        for (let pos = 0; pos < size; pos += SEARCH_CHUNK) {
            const length = Math.min(SEARCH_CHUNK, size - pos);
            const chunk = Buffer.alloc(length);
            let got = 0;
            while (got < length) got += fs.readSync(fd, chunk, got, length - got, pos + got);
            const haystack = carry.length ? Buffer.concat([carry, chunk]) : chunk;
            if (haystack.indexOf(data) !== -1) return true;
            carry = haystack.slice(Math.max(0, haystack.length - data.length + 1));
        }
        return false;
    } finally {
        fs.closeSync(fd);
    }
}

// Does the extracted build carry the custom renderer loader (ext/gamepad.js hardcoded in the
// HOC)? Search only dist/: that is where the renderer bundles and their source maps live.
function hasHocGamepad(appDir) {
    const dist = path.join(appDir, 'dist');
    if (!fs.existsSync(dist)) return false;
    const stack = [dist];
    while (stack.length) {
        const dir = stack.pop();
        let entries;
        try {
            entries = fs.readdirSync(dir, {withFileTypes: true});
        } catch (e) {
            continue;
        }
        for (const entry of entries) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                stack.push(full);
                continue;
            }
            if (!/\.(js|map)$/.test(entry.name)) continue;
            try {
                if (fileContains(full, config.HOC_NEEDLE)) return true;
            } catch (e) {
                // An unreadable bundle cannot carry the loader; skip it.
            }
        }
    }
    return false;
}

// Default Linux locations, same idea as the gamepad installer's linux.sh. A resources/
// directory that still holds app.asar, or an already-extracted app/ tree, both count.
function autoDetectResources() {
    const home = os.homedir();
    const candidates = [
        path.join('/opt', 'Scratch 3', 'resources'),
        '/usr/lib/scratch3',
        path.join(home, '.local', 'share', 'scratch3', 'resources'),
        path.join(home, 'Scratch 3', 'resources'),
        '/usr/lib/scratch-desktop',
        '/opt/scratch-desktop/resources'
    ];
    for (const candidate of candidates) {
        if (
            fs.existsSync(path.join(candidate, 'app.asar')) ||
            fs.existsSync(path.join(candidate, 'app', 'package.json'))
        ) {
            return candidate;
        }
    }
    return null;
}

// Host label for --status, copied from the gamepad installer: a report from an unsupported
// Windows build should be visible in the first line instead of costing messages.
function describeHost() {
    const release = String(os.release() || '');
    if (process.platform === 'win32') {
        const build = Number(release.split('.')[2]) || 0;
        let label = 'Windows 10';
        if (build >= 22000) label = 'Windows 11';
        else if (build && build < 18362) label = 'Windows 10 (older than 1903)';
        const verdict =
            build && build < 17763 ? '  <- UNSUPPORTED: 1809 (build 17763) or later' : '';
        return label + ' build ' + (build || 'unknown') + verdict;
    }
    return process.platform + ' ' + (release || 'unknown');
}

module.exports = {
    jsFiles,
    copyJs,
    copyDir,
    mainPath,
    readMain,
    classifyMain,
    patchMain,
    hasSuiteMarker,
    backupPath,
    freePath,
    backupFiles,
    parkedTrees,
    purgeParked,
    disposeTree,
    fileContains,
    hasHocGamepad,
    autoDetectResources,
    describeHost
};
