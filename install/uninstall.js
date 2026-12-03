'use strict';

// Undo an install: put the newest app.asar backup back, restore the launcher and any flat
// <resources>/ext/ files the HOC build case overwrote, then park (or --purge delete) the
// extracted tree. The archive is renamed back FIRST because that alone already undoes the
// patch (Electron loads app.asar in preference to app/).

const fs = require('fs');
const path = require('path');
const config = require('./config');
const tree = require('./app-tree');
const {readManifest, removeManifest, stateDir} = require('./manifest');

function restoreLauncher(manifest, resources) {
    if (!manifest || !manifest.launcher) return;
    const state = stateDir(resources);
    const backup = manifest.launcher.backup ? path.join(state, manifest.launcher.backup) : null;
    if (!backup || !fs.existsSync(backup)) {
        console.log(
            'warning: the launcher backup is gone (' +
                (backup || 'none recorded') +
                '), ' +
                manifest.launcher.path +
                ' may still point at app/; change it back to app.asar by hand.'
        );
        return;
    }
    const mode = fs.statSync(backup).mode & 0o777;
    fs.copyFileSync(backup, manifest.launcher.path);
    try {
        fs.chmodSync(manifest.launcher.path, mode);
    } catch (e) {
        // Windows / mounts without exec bits are fine.
    }
    console.log('launcher restored: ' + manifest.launcher.path);
}

function restoreFlatFiles(manifest, resources) {
    if (!manifest || !Array.isArray(manifest.flatFiles)) return;
    const state = stateDir(resources);
    for (const entry of manifest.flatFiles) {
        if (entry.backup) {
            const src = path.join(state, entry.backup);
            if (fs.existsSync(src)) {
                fs.copyFileSync(src, entry.path);
                console.log('restored ' + entry.path);
            } else {
                console.log('warning: the backup is gone ' + src + ', ' + entry.path + ' left as is.');
            }
        } else if (!entry.existed) {
            fs.rmSync(entry.path, {force: true});
            console.log('removed the file this run added: ' + entry.path);
        }
    }
}

function removeStateDir(resources) {
    const state = stateDir(resources);
    if (!fs.existsSync(state)) return;
    try {
        fs.rmSync(state, {recursive: true, force: true});
    } catch (e) {
        console.log('warning: cannot delete the state directory ' + state + ' (' + (e.code || e.message) + ')');
    }
}

function uninstallApp(resolved, opts) {
    const resources = resolved.resources;
    const appDir = resolved.appDir;
    const asar = path.join(resources, 'app.asar');
    const manifest = readManifest(resources);
    const asarThere = fs.existsSync(asar);
    const appThere = fs.existsSync(appDir) && fs.statSync(appDir).isDirectory();
    const backups = tree.backupFiles(resources);

    if (!appThere && asarThere) {
        if (!manifest) {
            console.log('nothing to undo: app.asar is there, app/ is not (not the shape this installer produces).');
            return 0;
        }
        // flat-only: only <resources>/ext/ and possibly the launcher were touched.
        restoreLauncher(manifest, resources);
        restoreFlatFiles(manifest, resources);
        removeStateDir(resources);
        removeManifest(resources);
        console.log('');
        console.log('done. Undid this installer\'s changes to <resources>/ext/; app.asar was never touched.');
        return 0;
    }
    if (!appThere) {
        // The failure path in install.js removes the extracted tree but leaves the original
        // archive at app.asar.bak*; --uninstall is how that archive gets put back.
        if (!asarThere && backups.length) {
            const restore = backups[backups.length - 1];
            try {
                fs.renameSync(restore, asar);
            } catch (e) {
                config.fail(
                    'cannot rename ' +
                        restore +
                        ' back to app.asar (' +
                        (e.code || e.message) +
                        '); quit Scratch and rerun --uninstall. Nothing was changed.'
                );
            }
            console.log('restored ' + restore + '\n           -> ' + asar);
            restoreLauncher(manifest, resources);
            restoreFlatFiles(manifest, resources);
            removeStateDir(resources);
            removeManifest(resources);
            console.log('\ndone. Scratch 3 is back in archive form.');
            return 0;
        }
        config.fail('nothing to undo: neither app/ nor app.asar is here.');
    }

    // An extracted tree next to the archive is dead weight, because Electron loads the
    // archive: dropping it needs no backup.
    if (asarThere) {
        let parked = null;
        try {
            parked = tree.disposeTree(appDir, opts);
        } catch (e) {
            config.fail(
                'cannot ' +
                    (opts.purge ? 'delete ' : 'move aside ') +
                    appDir +
                    ' (' +
                    (e.code || e.message) +
                    '); quit Scratch and rerun --uninstall. Nothing was changed.'
            );
        }
        restoreLauncher(manifest, resources);
        restoreFlatFiles(manifest, resources);
        removeStateDir(resources);
        removeManifest(resources);
        if (opts.purge) tree.purgeParked(resources);
        console.log(
            'moved away the app/ tree Electron was not loading' + (parked ? ' (parked at ' + parked + ')' : '') + '.'
        );
        console.log('\ndone. Scratch 3 still loads app.asar; quit and reopen it.');
        return 0;
    }

    if (backups.length === 0) {
        config.fail(
            'there is no app.asar.bak* here, so this installer did not move the original archive; ' +
                appDir +
                ' cannot be turned back into an archive here; reinstall Scratch 3. Nothing was changed.'
        );
    }

    const restore = backups[backups.length - 1];
    try {
        fs.renameSync(restore, asar);
    } catch (e) {
        config.fail(
            'cannot rename ' +
                restore +
                ' back to app.asar (' +
                (e.code || e.message) +
                '); quit Scratch and rerun --uninstall. Nothing was changed.'
        );
    }
    console.log('restored ' + restore + '\n           -> ' + asar);

    restoreLauncher(manifest, resources);
    restoreFlatFiles(manifest, resources);
    removeStateDir(resources);

    let parked = null;
    try {
        parked = tree.disposeTree(appDir, opts);
    } catch (e) {
        config.fail(
            'the original archive is restored, but ' +
                appDir +
                ' cannot be moved aside (' +
                (e.code || e.message) +
                '). Scratch will load the archive next time and the extensions are inert; quit Scratch and rerun --uninstall to finish.'
        );
    }
    console.log(parked ? 'extracted tree parked at ' + parked + '.' : 'extracted tree deleted.');
    if (opts.purge) tree.purgeParked(resources);
    removeManifest(resources);

    const extras = backups.slice(0, -1);
    if (extras.length) {
        console.log(
            'older archive backups left alone: ' +
                extras.join(', ') +
                ' (backups of older Scratch builds; delete them yourself once you no longer need to uninstall)'
        );
    }
    console.log('\ndone. Scratch 3 is back in archive form; quit and reopen it.');
    return 0;
}

module.exports = {uninstallApp};
