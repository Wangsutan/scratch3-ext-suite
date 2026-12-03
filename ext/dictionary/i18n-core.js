'use strict';
/*
 * Locale selection shared by every pack in the suite.
 *
 * One rule, in one place: a zh* locale always resolves to Chinese text and never to
 * English — that is an owner red line, because falling back to English would leave
 * Chinese-language users (simplified, traditional and Cantonese alike) with English text.
 *
 *   hant / zh-tw / zh-hk / zh-mo  ->  'zh-tw'  (traditional written form)
 *   any other zh*                 ->  'zh-cn'  (simplified written form)
 *   anything else                 ->  'en'
 *
 * The rule is about the written form only; it says nothing about regions, so a locale that
 * is merely "Chinese" resolves to the simplified table and a traditional-written one to the
 * traditional table, with no English in between.
 *
 * The packs each keep their own word tables; this module only decides which table to read.
 */

const DEFAULT_LOCALE = 'en';
const SIMPLIFIED_LOCALE = 'zh-cn';
const TRADITIONAL_LOCALE = 'zh-tw';

// hant anywhere, or the traditional-writing regions as the language or region subtag.
const TRADITIONAL = /hant|[-_](tw|hk|mo)\b/;

/**
 * Normalise a locale string to one of the three table keys.
 * @param {unknown} value e.g. 'zh-Hans', 'zh_TW', 'en-US', undefined
 * @returns {'zh-cn'|'zh-tw'|'en'}
 */
const selectLocale = (value) => {
    const tag = typeof value === 'string' ? value.trim().toLowerCase().replace(/_/g, '-') : '';
    if (!tag.startsWith('zh')) return DEFAULT_LOCALE;
    return TRADITIONAL.test(tag) ? TRADITIONAL_LOCALE : SIMPLIFIED_LOCALE;
};

/**
 * Pick the first usable locale hint. A hint may be a string or a function returning one
 * (Scratch hands the extension a live getter, so the lookup follows a language switch).
 * @param {Array<string|Function|undefined|null>} hints
 * @returns {'zh-cn'|'zh-tw'|'en'}
 */
const pickLocale = (hints) => {
    for (const hint of hints || []) {
        let value = hint;
        if (typeof hint === 'function') {
            try {
                value = hint();
            } catch (e) {
                value = null;
            }
        }
        if (typeof value === 'string' && value.trim()) return selectLocale(value);
    }
    return DEFAULT_LOCALE;
};

/**
 * Read a table keyed by the three locale tags.
 * @param {object} table e.g. {en: {...}, 'zh-cn': {...}, 'zh-tw': {...}}
 * @param {unknown} locale
 */
const pickTable = (table, locale) => (table ? table[selectLocale(locale)] : undefined);

module.exports = {
    DEFAULT_LOCALE,
    SIMPLIFIED_LOCALE,
    TRADITIONAL_LOCALE,
    selectLocale,
    pickLocale,
    pickTable,
};
