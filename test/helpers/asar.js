'use strict';

// Test fixtures: a miniature Electron asar, matching the layout the real app.asar uses, so
// the extractor and the preload-patch preflight are exercised on a real archive rather than
// on a mock.

const fs = require('fs');
const os = require('os');
const path = require('path');

// Builds a valid asar from a {relPath: Buffer|string} map.
// Layout: u32 4 | u32 headerSize | pickle { u32 payloadSize, u32 stringLen, json, pad }
function buildAsar(files) {
    const header = {files: {}};
    const chunks = [];
    let offset = 0;
    for (const [rel, content] of Object.entries(files)) {
        const parts = rel.split('/');
        let node = header.files;
        for (let i = 0; i < parts.length - 1; i++) {
            node[parts[i]] = node[parts[i]] || {files: {}};
            node = node[parts[i]].files;
        }
        const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
        node[parts[parts.length - 1]] = {size: buf.length, offset};
        chunks.push(buf);
        offset += buf.length;
    }

    const json = Buffer.from(JSON.stringify(header), 'utf8');
    const pad = (4 - ((json.length + 4) % 4)) % 4;
    const payload = Buffer.alloc(4 + json.length + pad);
    payload.writeUInt32LE(json.length, 0);
    json.copy(payload, 4);

    const headerPickle = Buffer.alloc(8 + payload.length);
    headerPickle.writeUInt32LE(payload.length, 0);
    payload.copy(headerPickle, 4);

    const prefix = Buffer.alloc(8);
    prefix.writeUInt32LE(4, 0);
    prefix.writeUInt32LE(headerPickle.length, 4);

    return Buffer.concat([prefix, headerPickle, ...chunks]);
}

// Creates <tmp>/resources/app.asar with the given files.
function makeApp(files) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-install-'));
    const resources = path.join(tmp, 'resources');
    fs.mkdirSync(resources, {recursive: true});
    fs.writeFileSync(path.join(resources, 'app.asar'), buildAsar(files));
    return {
        tmp,
        resources,
        appDir: path.join(resources, 'app'),
        asar: path.join(resources, 'app.asar')
    };
}

// Materialises a {relPath: content} map under dir, for already-extracted layouts.
function writeTree(dir, files) {
    for (const [rel, content] of Object.entries(files)) {
        const target = path.join(dir, rel);
        fs.mkdirSync(path.dirname(target), {recursive: true});
        fs.writeFileSync(target, content);
    }
}

const PATCHABLE_MAIN =
    'const w=new BrowserWindow({webPreferences:{contextIsolation:!1,nodeIntegration:!0},width:800});';

const validFiles = () => ({
    'package.json': '{"name":"scratch-desktop","version":"3.31.1"}',
    'dist/main/main.js': PATCHABLE_MAIN,
    'dist/renderer/index.html': '<html></html>'
});

module.exports = {buildAsar, makeApp, writeTree, PATCHABLE_MAIN, validFiles};
