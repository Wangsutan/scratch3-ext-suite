'use strict';

// The extension catalog: which extensions this project can install, where their vendored
// sources live, and which ones are installed when the user passes no selection flags.

const fs = require('fs');
const path = require('path');
const {EXT_ROOT, fail} = require('./config');

const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

function loadCatalog(root) {
    const catalogPath = path.join(root, 'catalog.json');
    let raw;
    try {
        raw = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    } catch (e) {
        fail('cannot read catalog.json, or it is not valid JSON: ' + e.message);
    }
    if (!raw || !Array.isArray(raw.extensions) || raw.extensions.length === 0) {
        fail('catalog.json contains no extensions');
    }

    const seen = new Set();
    const list = [];
    for (const entry of raw.extensions) {
        if (!entry || typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) {
            fail('invalid extension id in catalog.json: ' + JSON.stringify(entry && entry.id));
        }
        if (seen.has(entry.id)) fail('duplicate extension id in catalog.json: ' + entry.id);
        if (typeof entry.default !== 'boolean') {
            fail('extension ' + entry.id + ' needs a boolean default');
        }
        if (
            typeof entry.preload !== 'string' ||
            entry.preload.includes('/') ||
            entry.preload.includes('\\')
        ) {
            fail('extension ' + entry.id + ' preload must be a filename under ext/' + entry.id + '/');
        }

        const dir = path.join(EXT_ROOT, entry.id);
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
            fail('extension directory missing: ' + dir + ' (run node tools/sync-ext.js first)');
        }
        const files = fs
            .readdirSync(dir)
            .filter((name) => name.endsWith('.js'))
            .sort();
        if (files.length === 0) fail('no .js files in the extension directory: ' + dir);
        if (!files.includes(entry.preload)) {
            fail('extension ' + entry.id + ' preload file does not exist: ' + path.join(dir, entry.preload));
        }

        list.push({
            id: entry.id,
            name: entry.name || entry.id,
            nameEn: entry.nameEn || entry.id,
            preload: entry.preload,
            default: entry.default,
            dir,
            files,
            source: entry.source || null
        });
        seen.add(entry.id);
    }
    return list;
}

function parseIdList(label, value, byId) {
    const ids = String(value)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    if (ids.length === 0) fail(label + ' must not be empty');
    for (const id of ids) {
        if (!byId.has(id)) {
            fail(
                label +
                    ' has an unknown extension: ' +
                    id +
                    ' (available: ' +
                    Array.from(byId.keys()).join(', ') +
                    ')'
            );
        }
    }
    return new Set(ids);
}

// Default (no flags) = every catalog entry whose default is true. --only picks exactly the
// named ids; --skip removes ids from the default set. The two flags are mutually exclusive:
// "install only these" and "install all but these" in one call is ambiguous and usually a
// mistake, so it is refused instead of guessed at.
function selectExtensions(list, opts) {
    const byId = new Map(list.map((ext) => [ext.id, ext]));
    if (opts.only && opts.skip) fail('--only and --skip cannot be used together');

    let selected;
    if (opts.only) {
        const wanted = parseIdList('--only', opts.only, byId);
        selected = list.filter((ext) => wanted.has(ext.id));
    } else {
        selected = list.filter((ext) => ext.default);
        if (opts.skip) {
            const unwanted = parseIdList('--skip', opts.skip, byId);
            selected = selected.filter((ext) => !unwanted.has(ext.id));
        }
    }
    if (selected.length === 0) fail('no extensions selected');
    return selected;
}

module.exports = {loadCatalog, selectExtensions};
