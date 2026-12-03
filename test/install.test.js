'use strict';

// Tests for the batch installer. Each test builds a miniature Scratch app (a real asar
// fixture) in a temp dir and drives install/install.js as a child process, so the CLI,
// exit codes and the files Electron will actually load are all covered.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const {buildAsar, makeApp, writeTree, validFiles} = require('./helpers/asar');
const {loadCatalog, selectExtensions} = require('../install/catalog');
const {buildSuitePreload, isSuitePreload} = require('../install/preload');
const tree = require('../install/app-tree');
const config = require('../install/config');

const REPO = path.join(__dirname, '..');
const INSTALLER = path.join(REPO, 'install', 'install.js');

function run(args, opts) {
    try {
        const out = execFileSync(process.execPath, [INSTALLER].concat(args), {
            encoding: 'utf8',
            stdio: 'pipe',
            cwd: (opts && opts.cwd) || REPO
        });
        return {code: 0, out};
    } catch (e) {
        return {code: e.status, out: String(e.stdout || '') + String(e.stderr || '')};
    }
}

function runInstaller(resources, extra) {
    return run(['--app', resources].concat(extra || []));
}

function runStatus(resources, extra) {
    return run(['--status', '--app', resources].concat(extra || []));
}

function runUninstall(resources, extra) {
    return run(['--uninstall', '--app', resources].concat(extra || []));
}

const catalog = () => loadCatalog(REPO);

test('catalog: default is every default=true extension, in catalog order', () => {
    const list = catalog();
    const selected = selectExtensions(list, {});
    assert.deepEqual(
        selected.map((ext) => ext.id),
        list.filter((ext) => ext.default).map((ext) => ext.id)
    );
    assert.ok(selected.length >= 3, 'the suite ships at least three extensions');
});

test('catalog: --only picks exactly those, --skip removes, both together is refused', () => {
    const list = catalog();
    assert.deepEqual(
        selectExtensions(list, {only: 'function'}).map((ext) => ext.id),
        ['function']
    );
    assert.deepEqual(
        selectExtensions(list, {skip: 'gamepad'}).map((ext) => ext.id),
        list.filter((ext) => ext.default && ext.id !== 'gamepad').map((ext) => ext.id)
    );
    assert.throws(() => selectExtensions(list, {only: 'function', skip: 'gamepad'}), /cannot be used together/);
    assert.throws(() => selectExtensions(list, {only: 'nope'}), /unknown extension: nope/);
    assert.throws(
        () =>
            selectExtensions(list, {
                skip: list.filter((e) => e.default).map((e) => e.id).join(',')
            }),
        /no extensions selected/
    );
});

test('generated preload requires the selected extensions in catalog order', () => {
    const list = catalog();
    const text = buildSuitePreload(
        list.filter((ext) => ext.id !== 'gamepad')
    );
    assert.ok(isSuitePreload(text));
    assert.ok(text.indexOf("'function'") < text.indexOf("'dictionary'"));
    assert.ok(text.includes("require(path.join(__dirname, 'function', 'function-preload.js'));"));
    assert.ok(text.includes("require(path.join(__dirname, 'ai', 'ai-preload.js'));"));
    assert.ok(!text.includes("'gamepad'"));
});

test('default install extracts, copies all four extensions and patches main.js', (t) => {
    const {tmp, resources, appDir, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    const res = runInstaller(resources);
    assert.equal(res.code, 0, res.out);

    assert.ok(fs.existsSync(appDir), 'app/ extracted');
    for (const id of ['function', 'dictionary', 'gamepad', 'ai']) {
        const dir = path.join(appDir, 'ext', id);
        assert.ok(fs.existsSync(dir), 'missing ext/' + id);
        assert.ok(tree.jsFiles(dir).length > 1, 'extension ' + id + ' has files');
    }
    assert.ok(
        fs.existsSync(path.join(appDir, 'ext', 'function', 'function-modules.js')),
        'function extension ships the module library'
    );

    const preload = fs.readFileSync(path.join(appDir, 'ext', 'preload.js'), 'utf8');
    assert.ok(isSuitePreload(preload));
    assert.ok(preload.includes("path.join(__dirname, 'function', 'function-preload.js')"));
    assert.ok(preload.includes("path.join(__dirname, 'dictionary', 'dictionary-preload.js')"));
    assert.ok(preload.includes("path.join(__dirname, 'gamepad', 'preload.js')"));
    assert.ok(preload.includes("path.join(__dirname, 'ai', 'ai-preload.js')"));

    const main = fs.readFileSync(path.join(appDir, 'dist/main/main.js'), 'utf8');
    assert.ok(main.includes('preload:__dirname+"/../../ext/preload.js"'));
    assert.ok(main.includes(config.PRELOAD_MARKER));

    assert.equal(fs.existsSync(asar), false, 'archive moved away');
    assert.ok(fs.existsSync(asar + '.bak'), 'archive backed up');

    const manifest = JSON.parse(
        fs.readFileSync(path.join(resources, 'scratch3-ext-suite.json'), 'utf8')
    );
    assert.equal(manifest.mode, 'preload');
    assert.deepEqual(manifest.extensions, ['function', 'dictionary', 'gamepad', 'ai']);

    const status = runStatus(resources);
    assert.equal(status.code, 0, status.out);
    assert.ok(status.out.includes('verdict: OK'), status.out);
});

test('--only function installs one extension and writes one require line', (t) => {
    const {tmp, resources, appDir} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    const res = runInstaller(resources, ['--only', 'function']);
    assert.equal(res.code, 0, res.out);

    assert.ok(fs.existsSync(path.join(appDir, 'ext', 'function')));
    assert.equal(fs.existsSync(path.join(appDir, 'ext', 'dictionary')), false);
    assert.equal(fs.existsSync(path.join(appDir, 'ext', 'gamepad')), false);
    const preload = fs.readFileSync(path.join(appDir, 'ext', 'preload.js'), 'utf8');
    assert.ok(preload.includes("'function'"));
    assert.ok(!preload.includes("'dictionary'"));
    assert.ok(!preload.includes("'gamepad'"));
});

test('--skip gamepad leaves the gamepad out of the preload and the tree', (t) => {
    const {tmp, resources, appDir} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    const res = runInstaller(resources, ['--skip', 'gamepad']);
    assert.equal(res.code, 0, res.out);
    assert.equal(fs.existsSync(path.join(appDir, 'ext', 'gamepad')), false);
    const preload = fs.readFileSync(path.join(appDir, 'ext', 'preload.js'), 'utf8');
    assert.ok(preload.includes("'function'"));
    assert.ok(preload.includes("'dictionary'"));
    assert.ok(!preload.includes("'gamepad'"));
});

test('a second run is idempotent: no re-extract, no double marker', (t) => {
    const {tmp, resources, appDir} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    assert.equal(runInstaller(resources).code, 0);
    const first = fs.readFileSync(path.join(appDir, 'dist/main/main.js'), 'utf8');

    const second = runInstaller(resources);
    assert.equal(second.code, 0, second.out);
    assert.ok(second.out.includes('already patched by this installer'), second.out);
    assert.equal(fs.readFileSync(path.join(appDir, 'dist/main/main.js'), 'utf8'), first);
    assert.equal(first.split(config.PRELOAD_MARKER).length - 1, 1);
    assert.equal(fs.readdirSync(resources).filter((n) => n.includes('.preinstall')).length, 0);
});

test('unknown ids fail before touching the archive', (t) => {
    const {tmp, resources, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    const res = runInstaller(resources, ['--only', 'function,nope']);
    assert.notEqual(res.code, 0);
    assert.ok(res.out.includes('unknown extension'), res.out);
    assert.ok(fs.existsSync(asar), 'archive untouched');
    assert.equal(fs.existsSync(path.join(resources, 'app')), false);
});

test('--dry-run prints the plan and writes nothing', (t) => {
    const {tmp, resources, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const before = fs.readdirSync(resources).sort().join(',');

    const res = runInstaller(resources, ['--dry-run']);
    assert.equal(res.code, 0, res.out);
    assert.ok(res.out.includes('--dry-run'), res.out);
    assert.ok(res.out.includes('function'));
    assert.equal(fs.readdirSync(resources).sort().join(','), before);
    assert.ok(fs.existsSync(asar));
});

test('a foreign preload is refused with the archive still packed', (t) => {
    const files = validFiles();
    files['dist/main/main.js'] =
        'const w=new BrowserWindow({webPreferences:{preload:"/x/other.js",contextIsolation:!1,nodeIntegration:!0}});';
    const {tmp, resources, asar} = makeApp(files);
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));

    const res = runInstaller(resources);
    assert.notEqual(res.code, 0);
    assert.ok(res.out.includes('has a different preload'), res.out);
    assert.ok(fs.existsSync(asar), 'archive untouched');
    assert.equal(fs.existsSync(path.join(resources, 'app')), false);
});

test('HOC build: gamepad goes to <resources>/ext and stays out of the preload', (t) => {
    const files = validFiles();
    files['dist/renderer/app.js'] = 'function maybeLoadGamepad(){ return "/x/ext/gamepad.js"; }';
    const {tmp, resources, appDir} = makeApp(files);
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    fs.mkdirSync(path.join(resources, 'ext'), {recursive: true});
    fs.writeFileSync(path.join(resources, 'ext', 'gamepad.js'), 'OLD GAMEPAD');

    const res = runInstaller(resources);
    assert.equal(res.code, 0, res.out);
    assert.ok(fs.existsSync(path.join(appDir, 'ext', 'function')));
    assert.ok(fs.existsSync(path.join(appDir, 'ext', 'dictionary')));
    assert.ok(fs.existsSync(path.join(appDir, 'ext', 'ai')));
    assert.equal(fs.existsSync(path.join(appDir, 'ext', 'gamepad')), false);
    const preload = fs.readFileSync(path.join(appDir, 'ext', 'preload.js'), 'utf8');
    assert.ok(preload.includes("'ai'"));
    assert.ok(!preload.includes("'gamepad'"));
    assert.notEqual(fs.readFileSync(path.join(resources, 'ext', 'gamepad.js'), 'utf8'), 'OLD GAMEPAD');

    const manifest = JSON.parse(
        fs.readFileSync(path.join(resources, 'scratch3-ext-suite.json'), 'utf8')
    );
    assert.equal(manifest.hocGamepad, true);
    assert.ok(manifest.flatFiles.some((entry) => entry.path.endsWith('gamepad.js') && entry.backup));

    // Uninstall restores the gamepad file that was overwritten.
    assert.equal(runUninstall(resources).code, 0);
    assert.equal(fs.readFileSync(path.join(resources, 'ext', 'gamepad.js'), 'utf8'), 'OLD GAMEPAD');
});

test('HOC build, --only gamepad: flat-only install leaves app.asar packed', (t) => {
    const files = validFiles();
    files['dist/renderer/app.js'] = 'function maybeLoadGamepad(){}';
    const {tmp, resources, asar} = makeApp(files);
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    fs.mkdirSync(path.join(resources, 'ext'), {recursive: true});
    fs.writeFileSync(path.join(resources, 'ext', 'gamepad.js'), 'OLD');

    const res = runInstaller(resources, ['--only', 'gamepad']);
    assert.equal(res.code, 0, res.out);
    assert.ok(fs.existsSync(asar), 'archive untouched');
    assert.equal(fs.existsSync(path.join(resources, 'app')), false);
    assert.notEqual(fs.readFileSync(path.join(resources, 'ext', 'gamepad.js'), 'utf8'), 'OLD');

    const status = runStatus(resources);
    assert.equal(status.code, 0, status.out);
    assert.ok(status.out.includes('flat-only'), status.out);

    assert.equal(runUninstall(resources).code, 0);
    assert.equal(fs.readFileSync(path.join(resources, 'ext', 'gamepad.js'), 'utf8'), 'OLD');
    assert.ok(fs.existsSync(asar));
});

test('a package launcher that names app.asar is repointed to app/ and restored', (t) => {
    const {tmp, resources, appDir, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const launcher = path.join(tmp, 'bin', 'scratch3');
    fs.mkdirSync(path.dirname(launcher), {recursive: true});
    const original = '#!/bin/sh\nexec electron39 "' + asar + '" "$@"\n';
    fs.writeFileSync(launcher, original);
    fs.chmodSync(launcher, 0o755);

    const res = runInstaller(resources, ['--launcher', launcher]);
    assert.equal(res.code, 0, res.out);
    const patched = fs.readFileSync(launcher, 'utf8');
    assert.ok(patched.includes(appDir), patched);
    assert.ok(!patched.includes('app.asar'), patched);

    const status = runStatus(resources);
    assert.equal(status.code, 0, status.out);

    const un = runUninstall(resources, []);
    assert.equal(un.code, 0, un.out);
    assert.equal(fs.readFileSync(launcher, 'utf8'), original, 'launcher restored byte for byte');
    assert.ok(fs.existsSync(appDir + '.uninstalled'), 'tree parked');
});

test('--uninstall restores the archive byte for byte', (t) => {
    const {tmp, resources, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const original = fs.readFileSync(asar);

    assert.equal(runInstaller(resources).code, 0);
    const res = runUninstall(resources);
    assert.equal(res.code, 0, res.out);
    assert.deepEqual(fs.readFileSync(asar), original);
    assert.equal(fs.existsSync(path.join(resources, 'app')), false);
    assert.ok(fs.existsSync(path.join(resources, 'app.uninstalled')));
    assert.equal(fs.existsSync(path.join(resources, 'scratch3-ext-suite.json')), false);

    const status = runStatus(resources);
    assert.equal(status.code, 1);
    assert.ok(status.out.includes('NOT INSTALLED'), status.out);
});

test('--status is read-only and calls out the archive-shadowing state', (t) => {
    const {tmp, resources, appDir, asar} = makeApp(validFiles());
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    writeTree(appDir, {
        'package.json': '{"name":"scratch-desktop","version":"3.32.1"}',
        'dist/main/main.js':
            'const w=new BrowserWindow({webPreferences:{preload:__dirname+' +
            '"/../../ext/preload.js"/*scratch3-ext-suite*/,contextIsolation:!1,nodeIntegration:!0}});',
        'ext/preload.js': '// suite'
    });
    const before = fs.readdirSync(resources).sort().join(',');

    const res = runStatus(resources);
    assert.equal(res.code, 1);
    assert.ok(res.out.includes('BROKEN'), res.out);
    assert.ok(res.out.includes('both exist'), res.out);
    assert.equal(fs.readdirSync(resources).sort().join(','), before, 'nothing created or removed');
    assert.ok(fs.existsSync(asar));
});

test('main.js classification and patch helpers', (t) => {
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-patch-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const appDir = path.join(tmp, 'app');
    fs.mkdirSync(path.join(appDir, 'dist', 'main'), {recursive: true});

    const write = (src) => fs.writeFileSync(path.join(appDir, 'dist', 'main', 'main.js'), src);
    const patchable = 'webPreferences:{contextIsolation:!1,nodeIntegration:!0}';
    const legacy = 'webPreferences:{preload:__dirname+"/../../ext/preload.js"/*scratch3-gamepad*/,contextIsolation:!1,nodeIntegration:!0}';

    write(patchable);
    assert.equal(tree.classifyMain(patchable), 'patchable');
    assert.equal(tree.patchMain(appDir), 'patched');
    assert.ok(tree.readMain(appDir).includes(config.PRELOAD_MARKER));
    assert.equal(tree.patchMain(appDir), 'already-patched');

    write(legacy);
    assert.equal(tree.classifyMain(legacy), 'gamepad');
    assert.equal(tree.patchMain(appDir), 'upgraded-from-gamepad');
    assert.ok(!tree.readMain(appDir).includes(config.LEGACY_PRELOAD_MARKER));
    assert.equal(tree.readMain(appDir).split(config.PRELOAD_MARKER).length - 1, 1);

    write('webPreferences:{preload:"/x.js",contextIsolation:!1,nodeIntegration:!0}');
    assert.equal(tree.classifyMain(tree.readMain(appDir)), 'foreign-preload');
    assert.equal(tree.patchMain(appDir), 'foreign-preload');

    write('webPreferences:{contextIsolation:!0}');
    assert.equal(tree.classifyMain('webPreferences:{contextIsolation:!0}'), 'unpatchable');
    assert.equal(tree.patchMain(appDir), 'patch-point-not-found');
});

test('rejects a path that is not the Scratch app', (t) => {
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-empty-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const res = run(['--app', tmp]);
    assert.notEqual(res.code, 0);
    assert.ok(res.out.includes('found neither app.asar nor app/'), res.out);
});

// --- Failure-path tests (H1): an exception between steps 2 and 6 must leave the app in its
// pre-install shape: app.asar back in place, no leftover app/ tree, no half-installed ext/.

function hocApp(options) {
    const files = validFiles();
    files['dist/renderer/app.js'] = 'function maybeLoadGamepad(){ return "/x/ext/gamepad.js"; }';
    const made = makeApp(files);
    fs.mkdirSync(path.join(made.resources, 'ext'), {recursive: true});
    fs.writeFileSync(path.join(made.resources, 'ext', 'gamepad.js'), 'OLD GAMEPAD');
    if (options && options.readonly) {
        // Step 5 copies the gamepad pack over this file; a write-protected file makes the
        // copy throw EACCES after the archive was already renamed to app.asar.bak.
        fs.chmodSync(path.join(made.resources, 'ext'), 0o555);
        made.restore = () => fs.chmodSync(path.join(made.resources, 'ext'), 0o755);
    }
    return made;
}

test('an exception after the archive is renamed puts app.asar back and leaves no app/ tree', (t) => {
    const made = hocApp({readonly: true});
    t.after(() => {
        made.restore();
        fs.rmSync(made.tmp, {recursive: true, force: true});
    });
    const original = fs.readFileSync(made.asar);

    const res = runInstaller(made.resources);
    assert.notEqual(res.code, 0, res.out);
    assert.ok(fs.existsSync(made.asar), 'app.asar is back: ' + res.out);
    assert.deepEqual(fs.readFileSync(made.asar), original, 'app.asar bytes are unchanged');
    assert.equal(fs.existsSync(made.appDir), false, 'no half-installed app/ tree');
    assert.deepEqual(
        fs.readdirSync(made.resources).filter((n) => /\.bak|preinstall|uninstalled/.test(n)),
        [],
        'no backup or parked leftovers'
    );
    assert.ok(res.out.includes('failed') || res.out.includes('rolled back'), res.out);
});

test('a failure while the backup is still on disk does not report "Scratch still starts"', (t) => {
    const made = hocApp({readonly: true});
    t.after(() => {
        made.restore();
        fs.rmSync(made.tmp, {recursive: true, force: true});
    });

    const res = runInstaller(made.resources);
    assert.notEqual(res.code, 0, res.out);
    // The old message said "Scratch still starts as before" for paths it never restored.
    assert.ok(!/Scratch still starts as before/.test(res.out), res.out);
    // Either the install rolled back completely (archive back, NOT INSTALLED) or it failed
    // before touching the archive; never a state that --status calls BROKEN or RECOVERABLE.
    const status = runStatus(made.resources);
    assert.ok(!status.out.includes('RECOVERABLE'), status.out);
    assert.ok(!status.out.includes('BROKEN'), status.out);
    assert.ok(status.out.includes('NOT INSTALLED') || status.out.includes('INSTALLED'), status.out);
});

test('a packaged launcher stays on app.asar when the install fails later', (t) => {
    const made = hocApp({readonly: true});
    const launcher = path.join(made.tmp, 'scratch3');
    const script = '#!/bin/sh\nexec "' + made.asar + '" "$@"\n';
    fs.writeFileSync(launcher, script);
    fs.chmodSync(launcher, 0o755);
    t.after(() => {
        made.restore();
        fs.rmSync(made.tmp, {recursive: true, force: true});
    });

    const res = runInstaller(made.resources, ['--launcher', launcher]);
    assert.notEqual(res.code, 0, res.out);
    assert.equal(fs.readFileSync(launcher, 'utf8'), script, 'launcher restored to app.asar');
    assert.ok(fs.existsSync(made.asar), 'app.asar is back');
});

// H2: a truncated archive used to spin forever in the readSync loop (got never reached size).
test('a truncated archive throws instead of hanging (readHeader, readFile, extract)', (t) => {
    const asarModule = require('../install/asar');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-trunc-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const good = buildAsar({'dist/main/main.js': 'x'.repeat(200), 'package.json': '{}'});
    const cut = path.join(tmp, 'cut.asar');
    fs.writeFileSync(cut, good.subarray(0, 24));
    assert.throws(() => asarModule.readHeader(cut), /asar:/);
    assert.throws(() => asarModule.readFile(cut, 'dist/main/main.js'), /asar:/);
    assert.throws(() => asarModule.extract(cut, path.join(tmp, 'out')), /asar:/);
});

// Data section short of what the header promises: same loop, needs the same guard.
test('a header that promises more data than the file holds throws', (t) => {
    const asarModule = require('../install/asar');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-short-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const good = buildAsar({'dist/main/main.js': 'y'.repeat(200)});
    // Keep the whole header, drop the data area.
    const cut = path.join(tmp, 'short.asar');
    fs.writeFileSync(cut, good.subarray(0, good.length - 150));
    const deadline = Date.now() + 2000;
    assert.throws(() => asarModule.readFile(cut, 'dist/main/main.js'), /asar:/, 'data read must fail fast');
    assert.throws(
        () => asarModule.extract(cut, path.join(tmp, 'out')),
        /asar:/,
        'extract must fail fast'
    );
    assert.ok(Date.now() < deadline);
});

// verifyInstall is the gate the step-7 failure path uses. It is pure (reads the tree, writes
// nothing), so it can be driven directly instead of monkeypatching inside a child process.
test('verifyInstall reports a missing flat entry and a missing launcher target', (t) => {
    const made = hocApp({});
    t.after(() => fs.rmSync(made.tmp, {recursive: true, force: true}));
    const {verifyInstall} = require('../install/install');
    const layout = {preloadExtensions: [], flatGamepad: true, gamepad: {files: []}};
    const missingFlat = path.join(made.resources, 'ext', 'nope.js');
    // flatOnly skips the app/ checks; this is the HOC build shape (archive stays packed).
    assert.equal(
        verifyInstall(made, layout, true, [{path: missingFlat}], null),
        'missing ' + missingFlat
    );
    const launcher = path.join(made.tmp, 'scratch3');
    fs.writeFileSync(launcher, 'exec /usr/lib/scratch3/resources/app.asar');
    assert.ok(
        /^launcher .* does not point at /.test(
            verifyInstall(made, layout, true, [], {path: launcher})
        )
    );
});

// H1's second lie: the step-7 message used to say "All changes were rolled back" while
// app.asar was still parked in .bak. The message now names the archive and --uninstall.
test('the verification-failure message names the archive instead of claiming a full rollback', () => {
    const source = fs.readFileSync(path.join(REPO, 'install', 'install.js'), 'utf8');
    assert.ok(/would not take effect:/.test(source));
    assert.ok(/--uninstall puts it back/.test(source));
    assert.ok(!/All changes were rolled back/.test(source));
});

test('--uninstall puts back an archive left behind by a failed first install', (t) => {
    const os = require('node:os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-recover-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const resources = path.join(tmp, 'resources');
    fs.mkdirSync(resources, {recursive: true});
    fs.writeFileSync(path.join(resources, 'app.asar.bak'), 'ORIGINAL ARCHIVE');

    const status = runStatus(resources);
    assert.equal(status.code, 1);
    assert.ok(status.out.includes('RECOVERABLE'), status.out);

    const res = runUninstall(resources);
    assert.equal(res.code, 0, res.out);
    assert.equal(fs.readFileSync(path.join(resources, 'app.asar'), 'utf8'), 'ORIGINAL ARCHIVE');
    assert.equal(fs.existsSync(path.join(resources, 'app.asar.bak')), false);

    const after = runStatus(resources);
    assert.ok(after.out.includes('NOT INSTALLED'), after.out);
});

// H3: tools/install-docs.sh renders packaging/*.desktop and packaging/*.hook with sed. A path
// with a space or a quote in it must still produce a desktop entry that runs the real file
// and a pacman hook whose Exec is a plain argument list (pacman runs it as root, no shell).
test('the docs launcher quotes its arguments and the hook does not go through sh -c', (t) => {
    const {execFileSync} = require('node:child_process');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'suite-docs-'));
    t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
    const dest = path.join(tmp, 'doc s');
    fs.mkdirSync(dest, {recursive: true});
    execFileSync('sh', [path.join(REPO, 'tools', 'install-docs.sh'), '--install-launcher', '--dest', dest], {
        env: {...process.env, XDG_DATA_HOME: path.join(tmp, 'xdg')},
        stdio: 'pipe'
    });
    const entry = fs.readFileSync(
        path.join(tmp, 'xdg', 'applications', 'scratch3-ext-docs.desktop'),
        'utf8'
    );
    const exec = /^Exec=(.*)$/m.exec(entry)[1];
    assert.ok(!/^@|@REPO@|@DOCS@/.test(exec), exec);
    assert.ok(exec.startsWith('"'), 'the program path is quoted: ' + exec);
    assert.ok(exec.endsWith('"' + path.join(dest, 'index.html') + '"'), 'the argument is quoted: ' + exec);

    const hookTemplate = fs.readFileSync(path.join(REPO, 'packaging', '90-scratch3-ext-docs.hook'), 'utf8');
    const hookExec = /^Exec = (.*)$/m.exec(hookTemplate)[1];
    assert.ok(!/sh\s+-c/.test(hookExec), 'pacman runs Exec without a shell: ' + hookExec);
});

