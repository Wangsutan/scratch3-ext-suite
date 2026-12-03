'use strict';

// Block-palette localisation for the Dictionary extension.
//
// The extension is self-contained: nothing here requires another extension's modules.
// Scratch translates its own block text through scratch-l10n, whose catalogue is baked into
// the app bundle when Scratch is built. An extension registered at runtime cannot add
// messages to that catalogue, so the palette text lives here as plain dictionaries and
// dictionary.js builds getInfo() from whichever one the VM's locale selects.
//
// Only the wording is localised: block text and the category name. The values a project
// stores (dictionary names, keys, values) are whatever the user typed, so a project made in
// one language runs unchanged in another. Dictionary names are not translated either: they
// are data, not wording.
//
// Chinese is one language; 简体 and 繁體 are two written forms of it, not two sets of users.
// The word lists are named after the written form only. Every 'zh*' tag is served Chinese
// text -- a Chinese tag never falls through to English, because "this reader gets English"
// would be a statement about who counts as a Chinese reader, not about a missing
// translation. When a tag has no word list of its own (zh-yue, zh-latn, ...) it borrows one
// of the two Chinese lists: the 繁體 list for the 繁體 family (zh-tw / zh-hk / zh-mo /
// zh-hant*), the 简体 list for everything else that starts with 'zh'.

const STRINGS = {
    en: {
        name: 'Dictionary',
        blocks: {
            clearDictionary: 'clear dictionary [NAME]',
            setValue: 'set [KEY] of [NAME] to [VALUE]',
            getValue: 'value of [KEY] in [NAME]',
            hasKey: '[NAME] has key [KEY]?',
            deleteKey: 'delete key [KEY] from [NAME]',
            printDictionary: 'print dictionary [NAME]',
            keyCount: 'number of keys in [NAME]',
            keyAtIndex: 'key [INDEX] of [NAME]'
        },
        // Text a reporter answers with when the question has no answer. It is a string on
        // purpose: Scratch has no exceptions, and an empty string is what made "say value of
        // [nope] in [dict]" show nothing at all -- a silent wrong answer is the one thing a
        // learner cannot debug. The wording starts with a cross so it is recognisable at a
        // glance in a speech bubble.
        errors: {
            missingKey: '✗ dictionary {NAME} has no key {KEY}',
            noSuchIndex: '✗ dictionary {NAME} has {COUNT} keys, so there is no key {INDEX}',
            badIndex: '✗ {INDEX} is not a position (counting starts at 1)'
        }
    },
    // Wording follows Scratch's own Simplified Chinese blocks: half-width "?" (Scratch does
    // not use "？"), "里" for "in", and a bare "字典" prefix rather than a repeated
    // "在字典 … 中" -- the palette is read at a glance, so the label stays short.
    'zh-cn': {
        name: '字典',
        blocks: {
            clearDictionary: '清空字典 [NAME]',
            setValue: '把字典 [NAME] 的 [KEY] 设为 [VALUE]',
            getValue: '字典 [NAME] 里 [KEY] 的值',
            hasKey: '字典 [NAME] 里有 [KEY] 吗?',
            deleteKey: '从字典 [NAME] 删除 [KEY]',
            printDictionary: '打印字典 [NAME]',
            keyCount: '字典 [NAME] 的键数',
            keyAtIndex: '字典 [NAME] 的第 [INDEX] 个键'
        },
        errors: {
            missingKey: '✗ 字典 {NAME} 里没有键 {KEY}',
            noSuchIndex: '✗ 字典 {NAME} 只有 {COUNT} 个键，没有第 {INDEX} 个',
            badIndex: '✗ {INDEX} 不是序号（从 1 开始数）'
        }
    },
    // 繁體中文. Wording follows Scratch's own zh-tw blocks: full-width "？" and "裡" for
    // "in", "設為"/"鍵數"/"個" in 繁體.
    'zh-tw': {
        name: '字典',
        blocks: {
            clearDictionary: '清空字典 [NAME]',
            setValue: '把字典 [NAME] 的 [KEY] 設為 [VALUE]',
            getValue: '字典 [NAME] 裡 [KEY] 的值',
            hasKey: '字典 [NAME] 裡有 [KEY] 嗎？',
            deleteKey: '從字典 [NAME] 刪除 [KEY]',
            printDictionary: '列印字典 [NAME]',
            keyCount: '字典 [NAME] 的鍵數',
            keyAtIndex: '字典 [NAME] 的第 [INDEX] 個鍵'
        },
        errors: {
            missingKey: '✗ 字典 {NAME} 裡沒有鍵 {KEY}',
            noSuchIndex: '✗ 字典 {NAME} 只有 {COUNT} 個鍵，沒有第 {INDEX} 個',
            badIndex: '✗ {INDEX} 不是序號（從 1 開始數）'
        }
    }
};

// The locale rule lives in i18n-core.js (shared by every pack): a zh* locale always
// resolves to Chinese text, traditional written forms to zh-tw, everything else to en.
const {DEFAULT_LOCALE, selectLocale, pickLocale: corePickLocale} = require('./i18n-core');

// Pick the first usable locale out of the hints, in priority order. A hint may be a string
// or a function returning one (the loader passes the VM's getLocale as a function, so a
// language switch is visible the next time the extension manager calls getInfo). A hint
// that throws is skipped: a broken lookup must not take the palette down with it.
const pickLocale = (hints) => corePickLocale(hints);

// The dictionary for a locale (already resolved strings are accepted as well).
const strings = (locale) => STRINGS[selectLocale(locale)];

module.exports = {STRINGS, DEFAULT_LOCALE, selectLocale, pickLocale, strings};
