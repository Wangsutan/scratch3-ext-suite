'use strict';

// The type system for the Functions extension.
//
// Scratch has no type annotations: a value is a number, a string or a boolean, and a list is
// not a value at all -- it is a named container on a target. This module is the one place
// that decides what "integer / float / text / boolean / list" mean for a function parameter or a
// return value, so the blocks, the evaluator and the error text all agree.
//
// Two rules that matter for teaching:
//
//   * integer is a VALUE test, not a spelling test. JS has one number type, so 3 and 3.0 are the
//     same number; "3.0" typed into a field is integer-valued and therefore accepted. What
//     is rejected is 3.5 or "abc".
//   * boolean is strict. Scratch's own booleans are true/false, but a boolean stored in a
//     variable comes back as the string "true"; accepting that silently would hide a real
//     mistake, so only true/false pass. The error text tells the learner what arrived.
//
// Lists are passed BY NAME (Scratch cannot pass a list as a value), so list means "a string
// that names a list which exists on this target", resolved at call time.

const TYPE = {
    ANY: 'any',
    INT: 'int',
    FLOAT: 'float',
    TEXT: 'text',
    BOOL: 'bool',
    LIST: 'list'
};

const TYPE_VALUES = [TYPE.INT, TYPE.FLOAT, TYPE.TEXT, TYPE.BOOL, TYPE.LIST, TYPE.ANY];

// Number-like detection that does not accept booleans or empty strings: Number('') is 0 and
// Number(true) is 1, and neither should pass as a number here.
const asNumber = (value) => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
};

const isBooleanValue = (value) => typeof value === 'boolean';

// A short, human-readable rendering of a value for the error text ("it is 3.5", "it is abc").
const describe = (value) => {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (value === undefined || value === null) return '';
    return String(value);
};

/**
 * Check one value against one declared type.
 *
 * @param {string} type one of TYPE_VALUES
 * @param {*} value the value handed in (what a Scratch block passes)
 * @param {object} ctx {target} -- needed by TYPE.LIST to look the list up
 * @returns {{ok: true, value: *}|{ok: false, expected: string, got: string}}
 *   On success `value` is the normalised value the evaluator should use (numbers become
 *   numbers, text becomes a string); on failure the two strings are ready for the error text.
 */
const checkValue = (type, value, ctx) => {
    switch (type) {
    case TYPE.ANY:
        return {ok: true, value};
    case TYPE.INT: {
        const number = asNumber(value);
        if (number !== null && Number.isInteger(number)) return {ok: true, value: number};
        return {ok: false, expected: TYPE.INT, got: describe(value)};
    }
    case TYPE.FLOAT: {
        // Any JS number counts, including the ±Infinity a division by zero produces in
        // Scratch (1/0 shows Infinity there, so rejecting it would be surprising). NaN is
        // the one exception: it has no Scratch spelling and would travel as "NaN".
        if (typeof value === 'number') {
            if (Number.isNaN(value)) return {ok: false, expected: TYPE.FLOAT, got: describe(value)};
            return {ok: true, value};
        }
        const parsed = asNumber(value);
        if (parsed !== null) return {ok: true, value: parsed};
        return {ok: false, expected: TYPE.FLOAT, got: describe(value)};
    }
    case TYPE.TEXT: {
        if (typeof value === 'string') return {ok: true, value};
        if (typeof value === 'number' && Number.isFinite(value)) return {ok: true, value: String(value)};
        return {ok: false, expected: TYPE.TEXT, got: describe(value)};
    }
    case TYPE.BOOL: {
        if (isBooleanValue(value)) return {ok: true, value};
        return {ok: false, expected: TYPE.BOOL, got: describe(value)};
    }
    case TYPE.LIST: {
        const name = typeof value === 'string' ? value : String(value === undefined || value === null ? '' : value);
        // A target keeps its lists in `lists`, keyed by name (scratch-vm's Target shape), so
        // existence is a plain own-property test. lookupOrCreateList() would create the list on
        // demand and turn a typo into an empty list that fails later in a confusing place.
        const target = ctx && ctx.target;
        if (target && target.lists && Object.prototype.hasOwnProperty.call(target.lists, name)) {
            return {ok: true, value: name};
        }
        return {ok: false, expected: TYPE.LIST, got: name};
    }
    default:
        return {ok: false, expected: String(type), got: describe(value)};
    }
};

module.exports = {TYPE, TYPE_VALUES, asNumber, isBooleanValue, describe, checkValue};
