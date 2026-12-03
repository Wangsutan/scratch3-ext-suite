#!/usr/bin/env node
/**
 * Guard: no Chinese prose in the vendored extension code.
 *
 * The packs under ext/ are synced from the upstream repositories, so this lint runs on
 * the synced copy as a last line of defence: it fails when a comment or an in-code
 * message sneaks in Chinese again.
 *
 * What is allowed (and therefore not reported):
 *   - the locale tables themselves: `*-i18n.js`, `l10n.js`. Those files ARE the product's
 *     Chinese copy; deleting or "Englishing" them would break the i18n promise that every
 *     zh* locale resolves to Chinese (never falling back to English).
 *   - locale data rows inside other files, e.g. `'zh-cn': {...}` / `'zh-tw': {...}` —
 *     the list names in function-objects.js are shown in Scratch's variable pane.
 *   - real file paths that happen to contain Chinese (`docs/多手柄支持-方案-20261203.md`).
 *     A path is data: renaming it here would break the reference.
 *
 * Everything else — comments, JSDoc, message strings — must be English.
 *
 * Usage: node tools/lint-english.mjs [--fix-hint]
 * Exit code: 0 clean, 1 offenders found, 2 nothing to scan.
 */
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// A locale data row: the key is a language tag.
const LOCALE_ROW = /^\s*['"]?(zh-cn|zh-tw|zh-hans|zh-hant|zh-hk|zh-mo|zh-sg|zh|en)['"]?\s*:/;
// A real path that contains Chinese characters (markdown doc reference in a comment).
const CJK_PATH = /docs\/[^\s'"`)]*[\u3400-\u4dbf\u4e00-\u9fff][^\s'"`)]*/;

const isLocaleFile = (p) => /(i18n|l10n)\.js$/.test(p);

function walk(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...walk(p));
        else if (p.endsWith('.js')) out.push(p);
    }
    return out;
}

const files = walk('ext').filter((p) => !isLocaleFile(p));
if (files.length === 0) {
    console.error('lint-english: no extension sources found under ext/');
    process.exit(2);
}

const offenders = [];
for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
        if (!CJK.test(line)) return;
        if (LOCALE_ROW.test(line)) return;
        if (CJK_PATH.test(line)) return;
        offenders.push({file: relative(process.cwd(), file), line: i + 1, text: line.trim()});
    });
}

if (offenders.length === 0) {
    console.log(`lint-english: ${files.length} files, no Chinese outside locale data`);
    process.exit(0);
}

for (const o of offenders) {
    console.error(`${o.file}:${o.line}: ${o.text.slice(0, 120)}`);
}
console.error(
    `\nlint-english: ${offenders.length} offending line(s) in ${new Set(offenders.map((o) => o.file)).size} file(s).\n` +
        'Comments and in-code messages must be English. Locale tables (*-i18n.js, l10n.js), locale data rows\n' +
        "('zh-cn'/’zh-tw’ keys) and real Chinese file paths are allowed. Fix upstream, then re-run tools/sync-ext.js."
);

if (process.argv.includes('--fix-hint')) {
    console.error('Hint: the packs are vendored copies; edit the upstream repository and sync again.');
}
process.exit(1);
