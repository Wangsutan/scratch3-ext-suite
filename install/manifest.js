'use strict';

// The install manifest lives next to resources/ (NOT inside app/), so an uninstall can still
// find it after the extracted tree has been parked, and --status can report what is actually
// installed without guessing from file names.

const fs = require('fs');
const path = require('path');
const {MANIFEST_NAME, STATE_DIR_NAME} = require('./config');

function manifestPath(resources) {
    return path.join(resources, MANIFEST_NAME);
}

function stateDir(resources) {
    return path.join(resources, STATE_DIR_NAME);
}

function readManifest(resources) {
    try {
        return JSON.parse(fs.readFileSync(manifestPath(resources), 'utf8'));
    } catch (e) {
        return null;
    }
}

function writeManifest(resources, data) {
    fs.writeFileSync(manifestPath(resources), JSON.stringify(data, null, 2) + '\n');
}

function removeManifest(resources) {
    fs.rmSync(manifestPath(resources), {force: true});
}

module.exports = {manifestPath, stateDir, readManifest, writeManifest, removeManifest};
