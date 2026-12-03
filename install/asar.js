'use strict';

// Minimal asar reader, adapted from the scratch3-gamepad installer (install/asar.js), which
// is itself dependency-free so the installer can run on the app's own Electron binary with
// ELECTRON_RUN_AS_NODE=1. Two additions over that file: readFile() (inspect main.js inside
// the archive before anything is unpacked) and contains() (detect the custom build whose
// renderer loads the gamepad directly from ext/gamepad.js).

// Electron redirects every read of a path that looks like an archive (anything ending in
// `.asar`) into its own asar-aware filesystem, so opening the app's archive as a plain file
// throws "ENOENT, <name> not found in <archive>" before a single byte is read. Opt out.
process.noAsar = true;

const fs = require('fs');
const path = require('path');

const MAX_HEADER_SIZE = 256 * 1024 * 1024;
const SEARCH_CHUNK = 4 * 1024 * 1024;

function asarError(message) {
    return new Error('asar: ' + message);
}

// readSync returns 0 at end-of-file. A header or entry that promises more bytes than the
// file holds used to make `while (got < size) got += readSync(...)` spin forever, which the
// user sees as "the installer hangs". Every read of a promised length goes through here.
function readFully(fd, buf, off, len, pos, what) {
    let got = 0;
    while (got < len) {
        const n = fs.readSync(fd, buf, off + got, len - got, pos + got);
        if (n === 0) throw asarError('unexpected end of file while reading ' + what);
        got += n;
    }
    return got;
}

// Size of the data area a reader may touch: everything after the header. Entries whose
// offset+size run past it are corrupt, not merely unusual.
function dataSize(fd, dataStart, asarPath) {
    const total = fs.fstatSync(fd).size;
    if (total < dataStart) throw asarError('file is shorter than its header: ' + asarPath);
    return total - dataStart;
}

// Reads the JSON header and returns {header, dataStart}. Throws on a malformed archive.
function readHeader(asarPath) {
    const fd = fs.openSync(asarPath, 'r');
    try {
        const head = Buffer.alloc(8);
        if (fs.readSync(fd, head, 0, 8, 0) !== 8) {
            throw asarError('header is truncated: ' + asarPath);
        }
        const headerSize = head.readUInt32LE(4);
        // The size comes from the file itself, so a corrupt archive could ask for an
        // allocation big enough to take the process down.
        if (headerSize <= 8 || headerSize > MAX_HEADER_SIZE) {
            throw asarError('bad header size ' + headerSize + ' in ' + asarPath);
        }

        const pickle = Buffer.alloc(headerSize);
        readFully(fd, pickle, 0, headerSize, 8, 'the header of ' + asarPath);

        const stringLength = pickle.readUInt32LE(4);
        if (stringLength <= 0 || stringLength > headerSize - 8) {
            throw asarError('bad header string length ' + stringLength);
        }

        let header;
        try {
            header = JSON.parse(pickle.slice(8, 8 + stringLength).toString('utf8'));
        } catch (e) {
            throw asarError('header is not valid JSON: ' + e.message);
        }
        if (!header || typeof header !== 'object') {
            throw asarError('header has no file tree');
        }
        return {header, dataStart: 8 + headerSize};
    } finally {
        fs.closeSync(fd);
    }
}

// Extracts every entry in the archive to outDir. Returns {files, unpacked}.
function extract(asarPath, outDir) {
    if (!fs.existsSync(asarPath)) throw asarError('no such archive: ' + asarPath);
    const {header, dataStart} = readHeader(asarPath);

    const fd = fs.openSync(asarPath, 'r');
    const unpackedDir = asarPath + '.unpacked';
    let files = 0;
    let unpacked = 0;

    try {
        const walk = (node, relDir) => {
            const entries = (node && node.files) || {};
            for (const name of Object.keys(entries)) {
                const entry = entries[name];
                const rel = relDir ? path.join(relDir, name) : name;
                const target = path.join(outDir, rel);

                if (entry.files) {
                    fs.mkdirSync(target, {recursive: true});
                    walk(entry, rel);
                    continue;
                }
                if (entry.link) {
                    fs.mkdirSync(path.dirname(target), {recursive: true});
                    try {
                        fs.symlinkSync(entry.link, target);
                    } catch (e) {
                        // An existing link is fine; a broken one is the app's problem.
                    }
                    continue;
                }

                fs.mkdirSync(path.dirname(target), {recursive: true});
                if (entry.unpacked) {
                    const from = path.join(unpackedDir, rel);
                    if (!fs.existsSync(from)) {
                        throw asarError('missing unpacked file: ' + from);
                    }
                    fs.copyFileSync(from, target);
                    unpacked++;
                } else {
                    const size = Number(entry.size || 0);
                    const offset = dataStart + Number(entry.offset || 0);
                    if (!Number.isFinite(size) || size < 0 || !Number.isFinite(offset)) {
                        throw asarError('bad entry for ' + rel);
                    }
                    const buf = Buffer.alloc(size);
                    readFully(fd, buf, 0, size, offset, rel + ' in ' + asarPath);
                    fs.writeFileSync(target, buf);
                }
                if (entry.executable) {
                    try {
                        fs.chmodSync(target, 0o755);
                    } catch (e) {
                        // Windows and some mounted filesystems do not support this.
                    }
                }
                files++;
            }
        };

        walk(header, '');
    } finally {
        fs.closeSync(fd);
    }

    return {files, unpacked};
}

// Reads one regular file out of an archive without unpacking the rest of it. Used by the
// preflight check: a build whose main.js cannot take the preload must be refused before
// app.asar is renamed away.
function readFile(asarPath, relPath) {
    const {header, dataStart} = readHeader(asarPath);
    const parts = String(relPath).split('/').filter(Boolean);
    let node = header;
    for (const part of parts) {
        node = node && node.files && node.files[part];
    }
    if (!node || node.files || node.link) {
        throw asarError('not a regular file in archive: ' + relPath);
    }
    const fd = fs.openSync(asarPath, 'r');
    try {
        const size = Number(node.size || 0);
        const offset = dataStart + Number(node.offset || 0);
        if (!Number.isFinite(size) || size < 0 || !Number.isFinite(offset)) {
            throw asarError('bad entry for ' + relPath);
        }
        const buf = Buffer.alloc(size);
        readFully(fd, buf, 0, size, offset, relPath + ' in ' + asarPath);
        return buf;
    } finally {
        fs.closeSync(fd);
    }
}

// Raw byte search over the archive (chunked, with overlap) -- used to recognise builds that
// carry their own gamepad loader. Same-length semantics as grep: no parsing, no extraction.
function contains(asarPath, needle) {
    const data = Buffer.isBuffer(needle) ? needle : Buffer.from(String(needle));
    if (data.length === 0) return true;
    const fd = fs.openSync(asarPath, 'r');
    try {
        const size = fs.fstatSync(fd).size;
        let carry = Buffer.alloc(0);
        for (let pos = 0; pos < size; pos += SEARCH_CHUNK) {
            const length = Math.min(SEARCH_CHUNK, size - pos);
            const chunk = Buffer.alloc(length);
            readFully(fd, chunk, 0, length, pos, asarPath);
            const haystack = carry.length ? Buffer.concat([carry, chunk]) : chunk;
            if (haystack.indexOf(data) !== -1) return true;
            carry = haystack.slice(Math.max(0, haystack.length - data.length + 1));
        }
        return false;
    } finally {
        fs.closeSync(fd);
    }
}

// Data area bounds, for callers that validate entries before reading them.
function statData(asarPath) {
    const {dataStart} = readHeader(asarPath);
    const fd = fs.openSync(asarPath, 'r');
    try {
        return {dataStart, dataSize: dataSize(fd, dataStart, asarPath)};
    } finally {
        fs.closeSync(fd);
    }
}

module.exports = {readHeader, extract, readFile, contains, statData, readFully};
