#!/usr/bin/env node
/*
 * Scratch 3 extension-suite installer.
 *
 * One command installs the functions/classes, dictionary and gamepad extensions into a
 * Scratch 3 desktop app, modelled on the gamepad project's installer: unpack app.asar into a
 * sibling app/ directory, put the extension files under app/ext/<id>/, generate one preload
 * that requires the selected extensions, and patch webPreferences.preload in the main
 * process. app.asar is renamed to app.asar.bak so Electron loads app/.
 *
 * Usage:
 *   node install/install.js --list
 *   node install/install.js --app <resources> [--all | --only a,b | --skip c]
 *   node install/install.js --status --app <resources>
 *   node install/install.js --uninstall [--purge] --app <resources>
 *   node install/install.js --dry-run --app <resources>
 *
 * <resources> may be the resources/ directory, its app.asar, or an already extracted app/.
 * With no --app, the installer looks in the usual Linux locations.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const asar = require('./asar');
const config = require('./config');
const {loadCatalog, selectExtensions} = require('./catalog');
const tree = require('./app-tree');
const {buildSuitePreload, isSuitePreload} = require('./preload');
const {readManifest, writeManifest, stateDir: stateDirOf} = require('./manifest');
const {reportStatus} = require('./report');
const {uninstallApp} = require('./uninstall');

const USAGE = [
    'Usage: node install/install.js [--app <resources>] [options]',
    '',
    '  --list              list the installable extensions; changes nothing',
    '  --app <path>        the resources directory, its app.asar, or an already extracted app/',
    '  --only <ids>        install only these extensions (comma separated, e.g. function,dictionary)',
    '  --skip <ids>        drop these extensions from the default set (default is all)',
    '  --dry-run           print what would be done, write nothing',
    '  --status            read-only self-check: what is installed, can Electron load it',
    '  --uninstall         restore app.asar and move the extracted tree away (to app.uninstalled)',
    '  --purge             with --uninstall: delete the extracted tree instead of parking it',
    '  --launcher <path>   Linux launcher script (default: auto-find /usr/bin/scratch3 etc.)',
    '  --json              --list/--status output as JSON',
    '  -h, --help          show this help',
    '',
    'Without --only/--skip, installs every extension with default=true in catalog.json.',
    'Example: sudo bash install/linux.sh',
    '      node install/install.js --app "/opt/Scratch 3/resources" --only function'
].join('\n');

function parseArgs(argv) {
    const args = {
        app: null,
        launcher: null,
        status: false,
        uninstall: false,
        purge: false,
        dryRun: false,
        list: false,
        only: null,
        skip: null,
        json: false,
        help: false
    };

    const valueOf = (a, i, name) => {
        const eq = a.indexOf('=');
        if (eq !== -1) return {value: a.slice(eq + 1), next: i};
        if (i + 1 >= argv.length) config.fail(name + ' needs a value');
        return {value: argv[i + 1], next: i + 1};
    };

    for (let i = 2; i < argv.length; i++) {
        const a = argv[i];
        const key = a.indexOf('=') === -1 ? a : a.slice(0, a.indexOf('='));
        let res;
        switch (key) {
            case '--app':
            case '-a':
                res = valueOf(a, i, '--app');
                args.app = res.value;
                i = res.next;
                break;
            case '--launcher':
                res = valueOf(a, i, '--launcher');
                args.launcher = res.value;
                i = res.next;
                break;
            case '--only':
                res = valueOf(a, i, '--only');
                args.only = res.value;
                i = res.next;
                break;
            case '--skip':
                res = valueOf(a, i, '--skip');
                args.skip = res.value;
                i = res.next;
                break;
            case '--status':
            case '-s':
                args.status = true;
                break;
            case '--uninstall':
            case '-u':
                args.uninstall = true;
                break;
            case '--purge':
                args.purge = true;
                break;
            case '--dry-run':
                args.dryRun = true;
                break;
            case '--list':
            case '-l':
                args.list = true;
                break;
            case '--json':
                args.json = true;
                break;
            case '--help':
            case '-h':
                args.help = true;
                break;
            default:
                config.fail('unknown argument: ' + a + ' (see --help)');
        }
    }

    if (args.purge && !args.uninstall) config.fail('--purge only works together with --uninstall');
    if (args.status && args.uninstall) config.fail('--status and --uninstall cannot be used together');
    return args;
}

function resolveAppPath(appArg) {
    let target = appArg;
    if (!target) {
        target = tree.autoDetectResources();
        if (!target) {
            config.fail(
                'cannot find the Scratch 3 install; pass --app with the resources directory (holding app.asar or app/)'
            );
        }
    }
    const p = path.resolve(target);
    if (!fs.existsSync(p)) config.fail('no such path: ' + p);

    if (fs.statSync(p).isFile()) {
        if (!p.endsWith('app.asar')) config.fail('expected an app.asar file, got: ' + p);
        const resources = path.dirname(p);
        return {resources, asar: p, appDir: path.join(resources, 'app')};
    }

    const asarFile = path.join(p, 'app.asar');
    if (fs.existsSync(asarFile)) {
        return {resources: p, asar: asarFile, appDir: path.join(p, 'app')};
    }
    const appDir = path.join(p, 'app');
    if (fs.existsSync(path.join(appDir, 'package.json'))) {
        return {resources: p, asar: null, appDir};
    }
    if (fs.existsSync(path.join(p, 'dist', 'main', 'main.js'))) {
        const resources = path.dirname(p);
        const siblingAsar = path.join(resources, 'app.asar');
        return {
            resources,
            asar: fs.existsSync(siblingAsar) ? siblingAsar : null,
            appDir: p
        };
    }
    // A failed first install can leave only app.asar.bak* behind; --uninstall is exactly
    // what puts that archive back, so this state must still resolve.
    if (tree.backupFiles(p).length) {
        return {resources: p, asar: null, appDir: path.join(p, 'app')};
    }
    config.fail('found neither app.asar nor app/ under ' + p);
}

function printCatalog(list, asJson) {
    if (asJson) {
        console.log(
            JSON.stringify(
                list.map((ext) => ({
                    id: ext.id,
                    name: ext.name,
                    nameEn: ext.nameEn,
                    preload: ext.preload,
                    default: ext.default,
                    files: ext.files.length,
                    source: ext.source
                })),
                null,
                2
            )
        );
        return;
    }
    const rows = list.map((ext) => ({
        id: ext.id,
        name: ext.name,
        fallback: ext.default ? 'yes' : 'no',
        preload: ext.preload,
        files: String(ext.files.length)
    }));
    const print = (a, b, c, d, e) =>
        console.log(
            [a, b, c, d, e]
                .map((v, i) => String(v).padEnd([10, 20, 6, 24, 6][i]))
                .join(' ')
                .trimEnd()
        );
    print('id', 'name', 'default', 'preload file', 'files');
    for (const row of rows) {
        print(row.id, row.name, row.fallback, row.preload, row.files);
    }
    console.log('');
    console.log('Without --only/--skip, installs every extension with default=yes.');
}

function preflight(resolved) {
    const resources = resolved.resources;
    const asarPath = fs.existsSync(path.join(resources, 'app.asar'))
        ? path.join(resources, 'app.asar')
        : null;
    const appDir = resolved.appDir;
    const appThere = fs.existsSync(appDir) && fs.statSync(appDir).isDirectory();

    let mainSrc;
    if (asarPath) {
        try {
            mainSrc = asar.readFile(asarPath, 'dist/main/main.js').toString('utf8');
        } catch (e) {
            config.fail('cannot read dist/main/main.js from ' + asarPath + ': ' + e.message);
        }
    } else if (appThere) {
        try {
            mainSrc = tree.readMain(appDir);
        } catch (e) {
            config.fail('cannot read ' + tree.mainPath(appDir) + ': ' + e.message);
        }
    } else {
        config.fail('no app.asar and no app/, cannot tell what this Scratch app looks like');
    }

    const mainState = tree.classifyMain(mainSrc);
    const hocGamepad = asarPath
        ? asar.contains(asarPath, config.HOC_NEEDLE)
        : tree.hasHocGamepad(appDir);

    return {resources, asarPath, appDir, appThere, mainSrc, mainState, hocGamepad};
}

function layoutFor(selected, hocGamepad) {
    const gamepad = selected.find((ext) => ext.id === 'gamepad');
    const flatGamepad = !!(hocGamepad && gamepad);
    const preloadExtensions = selected.filter((ext) => !(flatGamepad && ext.id === 'gamepad'));
    return {flatGamepad, preloadExtensions, gamepad: gamepad || null};
}

function whereText(ext, layout, resources) {
    if (layout.flatGamepad && ext.id === 'gamepad') {
        return path.join(resources, 'ext') + ' (this build\'s HOC loads gamepad.js directly)';
    }
    return path.join('<app>', 'ext', ext.id);
}

function dryRun(resolved, selected, args) {
    const pre = preflight(resolved);
    const layout = layoutFor(selected, pre.hocGamepad);
    const flatOnly = layout.preloadExtensions.length === 0;
    if (!flatOnly && pre.mainState === 'foreign-preload') {
        config.fail('main.js already has a different preload; refusing to overwrite. Nothing was changed.');
    }
    if (!flatOnly && pre.mainState === 'unpatchable') {
        config.fail('cannot find the webPreferences anchor; this Scratch build may differ. Nothing was changed.');
    }

    console.log('target: ' + pre.resources);
    console.log(
        '  build: ' +
            (pre.hocGamepad
                ? 'bundled HOC gamepad loader (the gamepad goes to <resources>/ext/, not into the preload)'
                : 'standard preload loading')
    );
    if (pre.asarPath) console.log('  app.asar: present, will be unpacked to app/ and the original archived as app.asar.bak');
    else if (pre.appThere) console.log('  app already extracted: ' + pre.appDir);
    console.log(
        '  main process: ' +
            ({
                suite: 'already patched by this installer (not written twice)',
                gamepad: 'patched by the gamepad installer (will be upgraded to this installer\'s marker)',
                patchable: 'will insert the preload patch',
                'foreign-preload': 'a different preload is already there',
                unpatchable: 'cannot find a patch point'
            }[pre.mainState] || pre.mainState)
    );
    console.log('  will install:');
    for (const ext of selected) {
        console.log(
            '    ' + ext.id.padEnd(12) + ext.name + ' -> ' + whereText(ext, layout, pre.resources)
        );
    }
    if (!flatOnly) {
        console.log('    <app>/ext/preload.js (generated, requires each extension\'s preload in the order above)');
        console.log('    dist/main/main.js (inserts webPreferences.preload, marker ' + config.PRELOAD_MARKER + ')');
    }
    if (pre.mainState === 'gamepad') console.log('    upgrade the marker written by the gamepad installer');
    console.log('No files were written (--dry-run).');
}

function ensureParent(file) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
}

function installFlatGamepad(resources, ext, prevManifest, state) {
    const targetDir = path.join(resources, 'ext');
    fs.mkdirSync(targetDir, {recursive: true});
    const previous = new Map(
        ((prevManifest && prevManifest.flatFiles) || []).map((entry) => [entry.path, entry])
    );
    const entries = [];

    for (const name of ext.files) {
        const target = path.join(targetDir, name);
        const old = previous.get(target) || null;
        let existed = fs.existsSync(target);
        let entryExisted = old ? old.existed : existed;
        let backup = old ? old.backup : null;

        if (existed && !old) {
            backup = path.join('backup', 'ext', name);
            ensureParent(path.join(state, backup));
            fs.copyFileSync(target, path.join(state, backup));
            entryExisted = true;
        }
        entries.push({path: target, existed: entryExisted, backup});
        fs.copyFileSync(path.join(ext.dir, name), target);
    }
    console.log('gamepad files written to ' + targetDir + ' (this build loads <resources>/ext/gamepad.js)');
    return entries;
}

function patchLauncher(resources, asarPath, appDir, opts, prevManifest, state) {
    if (process.platform !== 'linux') return prevManifest ? prevManifest.launcher || null : null;

    const candidates = [];
    if (opts.launcher) {
        candidates.push(path.resolve(opts.launcher));
    } else {
        candidates.push(path.join(path.dirname(resources), 'scratch3'));
        candidates.push('/usr/bin/scratch3');
        candidates.push('/usr/local/bin/scratch3');
        candidates.push(path.join(path.dirname(resources), 'scratch-desktop'));
    }

    for (const candidate of candidates) {
        let src;
        try {
            src = fs.readFileSync(candidate, 'utf8');
        } catch (e) {
            continue;
        }
        if (src.indexOf(asarPath) === -1) continue;

        const mode = fs.statSync(candidate).mode & 0o777;
        let backup =
            prevManifest && prevManifest.launcher && prevManifest.launcher.path === candidate
                ? prevManifest.launcher.backup
                : null;
        if (!backup) {
            backup = path.join('backup', 'launcher', path.basename(candidate) + '.bak');
            ensureParent(path.join(state, backup));
            fs.copyFileSync(candidate, path.join(state, backup));
            fs.chmodSync(path.join(state, backup), mode);
        }
        fs.writeFileSync(candidate, src.split(asarPath).join(appDir));
        fs.chmodSync(candidate, mode);
        console.log('launcher ' + candidate + ' repointed from app.asar to app/');
        return {path: candidate, backup};
    }
    console.log(
        'note: no launcher script referencing ' +
            asarPath +
            ' was found. If your launcher hardcodes the app.asar path, change it to ' +
            appDir +
            '.'
    );
    return prevManifest ? prevManifest.launcher || null : null;
}

function install(resolved, selected, opts) {
    const pre = preflight(resolved);
    const layout = layoutFor(selected, pre.hocGamepad);
    const flatOnly = layout.preloadExtensions.length === 0;
    if (flatOnly && !pre.hocGamepad) config.fail('nothing to install');
    if (!flatOnly && pre.mainState === 'foreign-preload') {
        config.fail('main.js already has a different preload; refusing to overwrite. Nothing was changed.');
    }
    if (!flatOnly && pre.mainState === 'unpatchable') {
        config.fail('cannot find the webPreferences anchor; this Scratch build may differ. Nothing was changed.');
    }

    const resources = pre.resources;
    const appDir = pre.appDir;
    const prevManifest = readManifest(resources);
    const state = stateDirOf(resources);

    let extracted = false;
    let parkedApp = null;
    let backupMade = null;
    // Step 0 of every rollback: put the archive back under its own name. Until this runs,
    // Scratch cannot start (app.asar is gone and app/ may be half-written). Idempotent.
    const restoreArchive = () => {
        if (!backupMade) return;
        try {
            if (!fs.existsSync(pre.asarPath)) fs.renameSync(backupMade, pre.asarPath);
            else fs.rmSync(backupMade, {force: true});
            backupMade = null;
        } catch (e) {
            console.error(
                'error: could not put the original archive back (' +
                    (e.code || e.message) +
                    '). It is still at ' +
                    backupMade +
                    '; rename it to ' +
                    pre.asarPath +
                    ' by hand, or run --uninstall.'
            );
        }
    };
    const undoExtraction = () => {
        restoreArchive();
        if (!extracted) return;
        fs.rmSync(appDir, {recursive: true, force: true});
        extracted = false;
        if (parkedApp) {
            fs.renameSync(parkedApp, appDir);
            parkedApp = null;
        }
    };

    // 1. Unpack app.asar (unless this is the flat-only case: gamepad on a build that loads
    //    it by itself, where nothing needs a preload and the archive can stay packed).
    if (!flatOnly) {
        if (pre.asarPath) {
            if (pre.appThere) {
                parkedApp = tree.freePath(appDir + '.preinstall');
                try {
                    fs.renameSync(appDir, parkedApp);
                } catch (e) {
                    config.fail(
                        'cannot move the old ' +
                            appDir +
                            ' aside (' +
                            (e.code || e.message) +
                            '); quit Scratch and try again. Nothing was changed.'
                    );
                }
                console.log('parked the old app/ at ' + parkedApp);
            }
            console.log('unpacking ' + pre.asarPath + '\n           -> ' + appDir);
            try {
                const count = asar.extract(pre.asarPath, appDir).files;
                console.log('unpacked ' + count + ' files.');
            } catch (e) {
                undoExtraction();
                config.fail(e.message);
            }
            extracted = true;

            const backup = tree.backupPath(pre.asarPath);
            try {
                fs.renameSync(pre.asarPath, backup);
            } catch (e) {
                undoExtraction();
                config.fail(
                    'cannot move ' +
                        pre.asarPath +
                        ' aside (' +
                        (e.code || e.message) +
                        '). Scratch 3 may still be running: quit it and run the installer again. Nothing was changed.'
                );
            }
            backupMade = backup;
            console.log('original app.asar backed up as ' + backup);
        } else if (!pre.appThere) {
            config.fail('no app.asar and no app/, not an installable Scratch app');
        } else {
            console.log('the app is already extracted: ' + appDir);
        }

        if (!fs.existsSync(path.join(appDir, 'package.json'))) {
            undoExtraction();
            config.fail('the extracted result does not look like a Scratch app (package.json is missing)');
        }
    }

    // Steps 2-6 can throw (a read-only file, a full disk, a launcher owned by root). Any of
    // those used to bubble straight out of install() and leave app.asar renamed to .bak, so
    // Scratch could not start while the output still promised it would. Everything below is
    // rolled back in reverse order; the archive goes back first.
    const extDir = path.join(appDir, 'ext');
    const extRollback = [];
    let flatEntries = [];
    let launcher = null;
    let preloadBackupRel = prevManifest && prevManifest.preloadBackup ? prevManifest.preloadBackup : null;
    try {
        if (!flatOnly) fs.mkdirSync(extDir, {recursive: true});
        for (const ext of layout.preloadExtensions) {
            const target = path.join(extDir, ext.id);
            const parked = fs.existsSync(target) ? tree.freePath(target + '.preinstall') : null;
            if (parked) fs.renameSync(target, parked);
            extRollback.push({target, parked});
            fs.mkdirSync(target, {recursive: true});
            for (const name of ext.files) {
                fs.copyFileSync(path.join(ext.dir, name), path.join(target, name));
            }
            console.log('installing extension ' + ext.id + ' -> ' + target + ' (' + ext.files.length + ' files)');
        }

        // 3. Generate the preload that requires them. A preload from a different installer is
        //    backed up (state dir) before being replaced; a second run over our own file does not
        //    make another backup.
        const preloadTarget = path.join(extDir, config.PRELOAD_NAME);
        let preloadBefore = null;
        if (!flatOnly && fs.existsSync(preloadTarget)) {
            preloadBefore = fs.readFileSync(preloadTarget);
            if (!isSuitePreload(preloadBefore.toString('utf8')) && !preloadBackupRel) {
                preloadBackupRel = path.join('backup', 'preload.js');
                ensureParent(path.join(state, preloadBackupRel));
                fs.writeFileSync(path.join(state, preloadBackupRel), preloadBefore);
            }
        }
        const undoExtensions = () => {
            for (const record of extRollback) {
                fs.rmSync(record.target, {recursive: true, force: true});
                if (record.parked) fs.renameSync(record.parked, record.target);
            }
            if (preloadBefore !== null) fs.writeFileSync(preloadTarget, preloadBefore);
            else if (fs.existsSync(preloadTarget)) fs.rmSync(preloadTarget, {force: true});
        };

        if (!flatOnly) {
            fs.writeFileSync(preloadTarget, buildSuitePreload(layout.preloadExtensions));
            console.log('generated ' + preloadTarget);
        }

        // 4. Patch the main process and prove the install can load before claiming it does.
        const patchResult = flatOnly ? 'skipped' : tree.patchMain(appDir);
        if (patchResult === 'foreign-preload' || patchResult === 'patch-point-not-found') {
            undoExtensions();
            undoExtraction();
            if (parkedApp) {
                fs.renameSync(parkedApp, appDir);
                parkedApp = null;
            }
            config.fail(
                'cannot patch dist/main/main.js with the preload (' +
                    patchResult +
                    '). Extension files rolled back, Scratch still starts as before.' +
                    (backupMade
                        ? ' The original archive is still backed up at ' + backupMade + '; --uninstall puts it back.'
                        : '')
            );
        }
        if (patchResult === 'patched') console.log('dist/main/main.js: preload inserted');
        else if (patchResult === 'upgraded-from-gamepad') {
            console.log('dist/main/main.js: upgraded the gamepad installer marker to this installer\'s marker');
        } else if (patchResult === 'already-patched') {
            console.log('dist/main/main.js: already patched by this installer (not written twice)');
        }

        // 5. Gamepad on a build with a hardcoded HOC loader goes flat into <resources>/ext/, the
        //    path that build requires; it is deliberately kept out of the generated preload.
        flatEntries = layout.flatGamepad
            ? installFlatGamepad(resources, layout.gamepad, prevManifest, state)
            : [];

        // 6. Package-style launchers pass app.asar as an argument; after unpacking that path no
        //    longer exists, so rewrite the launcher (with a backup) when it is found. A
        //    flat-only install leaves app.asar alone, so its launcher must not be touched.
        launcher =
            !flatOnly && pre.asarPath
                ? patchLauncher(resources, pre.asarPath, appDir, opts, prevManifest, state)
                : prevManifest
                  ? prevManifest.launcher || null
                  : null;

        // 7. Verify what Electron will actually load, then write the manifest. A verification
        //    failure rolls the visible changes back so the run ends in a state --uninstall can
        //    also recognise.
        const problem = verifyInstall(resolved, layout, flatOnly, flatEntries, launcher);
        if (problem) {
            for (const entry of flatEntries) {
                if (entry.backup && fs.existsSync(path.join(state, entry.backup))) {
                    fs.copyFileSync(path.join(state, entry.backup), entry.path);
                } else if (!entry.existed) {
                    fs.rmSync(entry.path, {force: true});
                }
            }
            if (launcher && launcher.backup && fs.existsSync(path.join(state, launcher.backup))) {
                fs.copyFileSync(path.join(state, launcher.backup), launcher.path);
            }
            undoExtensions();
            undoExtraction();
            config.fail(
                'this install would not take effect: ' +
                    problem +
                    '. Extension files and the extracted tree were rolled back; the original archive was left at ' +
                    (backupMade || 'app.asar (not moved)') +
                    '; --uninstall puts it back.'
            );
        }
    } catch (e) {
        // Reverse order: flat files, the launcher, the extension files, the archive, the tree.
        for (const entry of flatEntries) {
            try {
                if (entry.backup && fs.existsSync(path.join(state, entry.backup))) {
                    fs.copyFileSync(path.join(state, entry.backup), entry.path);
                } else if (!entry.existed) {
                    fs.rmSync(entry.path, {force: true});
                }
            } catch (inner) {
                console.error('warning: could not restore ' + entry.path + ' (' + (inner.code || inner.message) + ')');
            }
        }
        if (launcher && launcher.backup && fs.existsSync(path.join(state, launcher.backup))) {
            try {
                const mode = fs.statSync(path.join(state, launcher.backup)).mode & 0o777;
                fs.copyFileSync(path.join(state, launcher.backup), launcher.path);
                fs.chmodSync(launcher.path, mode);
            } catch (inner) {
                console.error(
                    'warning: could not restore ' + launcher.path + ' (' + (inner.code || inner.message) + ')'
                );
            }
        }
        try {
            undoExtensions();
        } catch (inner) {
            console.error('warning: could not undo the extension files (' + (inner.code || inner.message) + ')');
        }
        undoExtraction();
        config.fail('the install failed: ' + (e.message || e) + '. Everything was put back as it was before this run.');
    }

    const manifest = {
        name: 'scratch3-ext-suite',
        version: config.VERSION,
        installedAt: new Date().toISOString(),
        mode: flatOnly ? 'flat-only' : 'preload',
        resources,
        appDir,
        hocGamepad: pre.hocGamepad,
        extensions: selected.map((ext) => ext.id),
        preloadExtensions: layout.preloadExtensions.map((ext) => ext.id),
        preloadBackup: preloadBackupRel || null,
        flatFiles: flatEntries,
        launcher
    };
    writeManifest(resources, manifest);

    for (const record of extRollback) {
        if (record.parked) fs.rmSync(record.parked, {recursive: true, force: true});
    }
    if (parkedApp) {
        try {
            fs.rmSync(parkedApp, {recursive: true, force: true});
            console.log('discarding the parked ' + parkedApp + ' (rebuilt from the original archive)');
        } catch (e) {
            console.log('cannot delete the parked ' + parkedApp + ' (' + (e.code || e.message) + ')');
        }
    }

    console.log('');
    console.log(
        'done. installed: ' +
            selected.map((ext) => ext.id).join(', ') +
            (layout.flatGamepad ? ' (the gamepad goes to <resources>/ext/, loaded by the build\'s own HOC)' : '')
    );
    if (pre.hocGamepad && !layout.flatGamepad) {
        console.log('warning: this build loads <resources>/ext/gamepad.js itself; it was not refreshed this run.');
    }
    console.log('Quit and reopen Scratch 3 so the categories appear in the block palette.');
    if (process.platform === 'darwin') {
        console.log('note: if Gatekeeper complains, re-sign: codesign --force --deep --sign - <app path>');
    }
    return manifest;
}

function verifyInstall(resolved, layout, flatOnly, flatEntries, launcher) {
    const {resources, appDir} = resolved;
    if (!flatOnly) {
        if (fs.existsSync(path.join(resources, 'app.asar'))) {
            return (
                'the original app.asar is still at ' +
                path.join(resources, 'app.asar') +
                '; Electron prefers the archive, so the patched app/ will not run'
            );
        }
        if (!fs.existsSync(path.join(appDir, 'package.json'))) {
            return 'the extracted directory is missing package.json: ' + appDir;
        }
        const preload = path.join(appDir, 'ext', config.PRELOAD_NAME);
        if (!fs.existsSync(preload)) return 'missing ' + preload;
        if (!isSuitePreload(fs.readFileSync(preload, 'utf8'))) return preload + ' was not generated by this installer';
        if (!tree.hasSuiteMarker(appDir)) {
            return 'dist/main/main.js has no ' + config.PRELOAD_MARKER + ' marker';
        }
        for (const ext of layout.preloadExtensions) {
            const dir = path.join(appDir, 'ext', ext.id);
            const preloadFile = path.join(dir, ext.preload);
            if (!fs.existsSync(preloadFile)) return 'extension ' + ext.id + ' is missing ' + preloadFile;
            if (tree.jsFiles(dir).length === 0) return 'extension ' + ext.id + ' directory has no .js files';
        }
    }
    for (const entry of flatEntries) {
        if (!fs.existsSync(entry.path)) return 'missing ' + entry.path;
    }
    if (launcher) {
        let src = '';
        try {
            src = fs.readFileSync(launcher.path, 'utf8');
        } catch (e) {
            src = '';
        }
        if (src.indexOf(appDir) === -1) {
            return 'launcher ' + launcher.path + ' does not point at ' + appDir;
        }
    }
    return null;
}

function main(argv) {
    const args = parseArgs(argv);
    if (args.help) {
        console.log(USAGE);
        return 0;
    }
    const catalog = loadCatalog(config.PKG_ROOT);
    if (args.list) {
        printCatalog(catalog, args.json);
        return 0;
    }

    const resolved = resolveAppPath(args.app);
    if (args.status) return reportStatus(resolved, catalog, args);
    if (args.uninstall) return uninstallApp(resolved, {purge: args.purge, json: args.json});

    const selected = selectExtensions(catalog, args);
    if (args.dryRun) {
        dryRun(resolved, selected, args);
        return 0;
    }
    install(resolved, selected, args);
    return 0;
}

module.exports = {
    parseArgs,
    resolveAppPath,
    preflight,
    layoutFor,
    install,
    verifyInstall,
    main
};

if (require.main === module) {
    try {
        process.exitCode = main(process.argv);
    } catch (e) {
        console.error('error: ' + e.message);
        process.exitCode = e.exitCode || 1;
    }
}
