#!/usr/bin/env node
/*
 * Refresh ext/<id>/ from the source repositories named in catalog.json.
 *
 * The installer ships vendored copies so it works on a machine that has no clones of the
 * extension projects. This tool is how those copies are produced/updated -- it reads the
 * catalog's pinned commit for each extension, so a release is reproducible.
 *
 * Usage:
 *   node tools/sync-ext.js             # sync from the pinned commits
 *   node tools/sync-ext.js --update    # first move each pin to that repo's current HEAD
 *   node tools/sync-ext.js --list      # show what would be synced
 *
 * Only the top-level *.js files of each project's ext/ directory are copied (the installer
 * copies the same set). Source repositories are read only: no checkout, no writes, no
 * working-tree changes.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CATALOG = path.join(ROOT, 'catalog.json');

function readCatalog() {
    return JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
}

function writeCatalog(data) {
    fs.writeFileSync(CATALOG, JSON.stringify(data, null, 2) + '\n');
}

function git(repo, args) {
    return execFileSync('git', ['-C', repo].concat(args), {encoding: 'utf8'});
}

function sourceRepo(extension) {
    const repo = path.resolve(ROOT, extension.source.repo);
    if (!fs.existsSync(path.join(repo, '.git'))) {
        throw new Error('source repo of extension ' + extension.id + ' is not a git repo: ' + repo);
    }
    return repo;
}

function topLevelExtFiles(repo, commit) {
    const listing = git(repo, ['ls-tree', '-r', '--name-only', commit, 'ext']).split('\n');
    return listing
        .filter((line) => line.startsWith('ext/'))
        .filter((line) => !line.slice('ext/'.length).includes('/'))
        .map((line) => line.slice('ext/'.length))
        .sort();
}

function syncOne(extension, update) {
    const repo = sourceRepo(extension);
    if (update) {
        extension.source.commit = git(repo, ['rev-parse', 'HEAD']).trim();
    }
    const commit = git(repo, ['rev-parse', '--verify', extension.source.commit + '^{commit}']).trim();
    const files = topLevelExtFiles(repo, commit);
    if (files.length === 0) throw new Error('ext/ of extension ' + extension.id + ' is empty at ' + commit);
    if (!files.includes(extension.preload)) {
        throw new Error(
            'ext/ of extension ' + extension.id + ' has no preload ' + extension.preload + ' at ' + commit
        );
    }

    const dest = path.join(ROOT, 'ext', extension.id);
    fs.rmSync(dest, {recursive: true, force: true});
    fs.mkdirSync(dest, {recursive: true});
    for (const name of files) {
        if (!name.endsWith('.js')) continue;
        const data = execFileSync('git', ['-C', repo, 'show', commit + ':ext/' + name], {
            encoding: 'buffer',
            maxBuffer: 64 * 1024 * 1024
        });
        fs.writeFileSync(path.join(dest, name), data);
    }
    console.log('synced ' + extension.id + ' <- ' + repo + '@' + commit.slice(0, 12));
    return {id: extension.id, commit, files: files.filter((name) => name.endsWith('.js'))};
}

function main() {
    const lower = process.argv.slice(2).map((arg) => arg.toLowerCase());
    const update = lower.includes('--update');
    const listOnly = lower.includes('--list');
    const catalog = readCatalog();
    if (!catalog.extensions || catalog.extensions.length === 0) {
        throw new Error('catalog.json has no extensions');
    }
    if (listOnly) {
        for (const extension of catalog.extensions) {
            console.log(
                extension.id.padEnd(12) +
                    extension.source.repo.padEnd(24) +
                    extension.source.commit
            );
        }
        return;
    }
    for (const extension of catalog.extensions) syncOne(extension, update);
    if (update) writeCatalog(catalog);
    console.log('done. Remember to run node --test and git diff to check the ext/ changes.');
}

try {
    main();
} catch (e) {
    console.error('error: ' + e.message);
    process.exitCode = 1;
}
