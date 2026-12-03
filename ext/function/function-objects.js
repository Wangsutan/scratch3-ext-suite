'use strict';

// Classes and objects: define a class (with inheritance), create objects, read/write fields, look up and call methods.
//
// Storage (all on the stage, so any sprite can use it, and saved with the project):
//   - object registry: index = object id, value = "class name#line number"
//   - <class name>$object table: a flat list with 1 + field count cells per row:
//       cell 1 is a marker (always 1, so a zero-field class still occupies a row), then the fields
//       row r, field k -> index (r - 1) * width + 1 + k
//
// Scratch gives extensions no createList, but targets have lookupOrCreateList(name, id) - measured
// on 3.32.1, 2026-12-01 - so lists are created on demand and serialised by the project itself.
//
// No caching (owner's rule, 2026-12-01): class and method definitions are read from the workspace every time, so block edits apply immediately;
// the object tables are **data**, not a lookup cache, and they stay.

const CLASS_OPCODE = /^objects_defineClass(?:Bare)?$/;
const METHOD_DEFINE_OPCODE = /^objects_methodDefine([1-6])$/;
const METHOD_CALL_OPCODE = /^objects_objectCall([1-6])$/;
const ADD_FIELD_OPCODE = /^objects_addField$/;
const ADD_EXTEND_OPCODE = /^objects_addExtend$/;

// List names show up in Scratch's variable pane, so they are localised (owner, 2026-12-02: some extensions forgot i18n).
// Reads accept all three spellings so older projects (with Chinese list names) keep their data; new lists use the current language's spelling.
const LISTS = {
    'zh-cn': {registry: '对象类表', classTable: '$对象表'},
    'zh-tw': {registry: '物件類別表', classTable: '$欄位'},
    en: {registry: 'object registry', classTable: '$fields'}
};
const ALL_REGISTRY_NAMES = Object.keys(LISTS).map((key) => LISTS[key].registry);
const ALL_TABLE_SUFFIXES = Object.keys(LISTS).map((key) => LISTS[key].classTable);
const REGISTRY_ID = 'FunctionObjectRegistry';
const FIELD_SLOTS = 3;
// How far an inheritance chain may walk (guards against cycles and accidental infinite loops).
const MAX_CHAIN = 16;

const text = (value) => (value === undefined || value === null ? '' : String(value).trim());

const {selectLocale} = require('./i18n-core');

const labelsFor = (locale) => LISTS[selectLocale(locale)];

const tableNameOf = (className, labels) => className + (labels || LISTS.en).classTable;
const tableIdOf = (className) => 'FunctionObjectTable:' + className;

// "class name#line number" - a name may contain #; split on the last one.
const parseSlot = (value) => {
    const raw = text(value);
    const at = raw.lastIndexOf('#');
    if (at <= 0) return null;
    const row = Number(raw.slice(at + 1));
    if (!Number.isFinite(row) || row < 1) return null;
    return {className: raw.slice(0, at), row: Math.floor(row)};
};

const listFor = (target, spec) => {
    if (!target) return null;
    if (typeof target.lookupOrCreateList === 'function') {
        return target.lookupOrCreateList(spec.name, spec.id);
    }
    target.lists = target.lists || {};
    if (!target.lists[spec.name]) {
        target.lists[spec.name] = {id: spec.id, name: spec.name, value: [], type: ''};
    }
    return target.lists[spec.name];
};

const stageOf = (runtime) => {
    const targets = (runtime && runtime.targets) || [];
    return targets.find((target) => target && target.isStage) || null;
};

// Find an existing list by any candidate name (all three spellings are tried) and reuse it instead of creating a new one.
const findExisting = (target, names) => {
    if (!target) return null;
    for (const name of names) {
        try {
            if (typeof target.lookupVariableByNameAndType === 'function') {
                const found = target.lookupVariableByNameAndType(name, 'list');
                if (found) return found;
            }
        } catch (e) {
            /* ignore: a build without this API falls back to the lists lookup below */
        }
        if (target.lists && target.lists[name]) return target.lists[name];
    }
    return null;
};

const registryOf = (runtime, labels) => {
    const stage = stageOf(runtime);
    const existing = findExisting(stage, ALL_REGISTRY_NAMES);
    if (existing) return existing;
    return listFor(stage, {name: (labels || LISTS.en).registry, id: REGISTRY_ID});
};

const tableOf = (runtime, className, labels) => {
    const stage = stageOf(runtime);
    const existing = findExisting(stage, ALL_TABLE_SUFFIXES.map((suffix) => className + suffix));
    if (existing) return existing;
    return listFor(stage, {name: tableNameOf(className, labels), id: tableIdOf(className)});
};

// Classes and methods follow the same scope rules as functions: a local definition is visible to its sprite (clones included), a stage definition is global.
const scopeOf = (ext, target, block) => {
    const declared = ext._fieldValue(block, 'SCOPE');
    return target.isStage || declared === 'global' ? 'global' : 'local';
};

const matchesScope = (ext, target, block, callerKey) => {
    const scope = scopeOf(ext, target, block);
    return scope === 'global' || ext._spriteKeyOf(target) === callerKey;
};

/**
 * Find a class definition block. Same precedence as functions: this sprite's locals -> the stage -> other sprites' globals.
 * @returns {{target: object, block: object, id: string, name: string}|null}
 */
function findClass(ext, name, util) {
    const wanted = text(name);
    if (!wanted) return null;
    const runtime = (util && util.runtime) || ext.runtime;
    const targets = (runtime && runtime.targets) || [];
    const callerKey = ext._targetId(util);
    const found = [];
    for (const target of targets) {
        const all = target && target.blocks && target.blocks._blocks;
        if (!all) continue;
        for (const id of Object.keys(all)) {
            const block = all[id];
            if (!block || !CLASS_OPCODE.test(block.opcode)) continue;
            if (text(ext._inputLiteral(target, block.inputs && block.inputs.CLASS)) !== wanted) continue;
            if (!matchesScope(ext, target, block, callerKey)) continue;
            found.push({target, block, id, name: wanted});
        }
    }
    const priority = (item) => (scopeOf(ext, item.target, item.block) === 'local' ? 0 : item.target.isStage ? 1 : 2);
    found.sort((a, b) => priority(a) - priority(b));
    const local = found.find((item) => scopeOf(ext, item.target, item.block) === 'local');
    const stage = found.find((item) => item.target.isStage);
    const other = found.find((item) => scopeOf(ext, item.target, item.block) === 'global' && !item.target.isStage);
    return local || stage || other || null;
}

/** The effective parent of this class: an explicit extends block wins; otherwise the PARENT input of the define-class block.
 *  Two different parents for one class means multiple inheritance, which is rejected with an error. */
function effectiveParentOf(ext, record, util) {
    const dynamic = dynamicValuesFor(ext, ADD_EXTEND_OPCODE, 'PARENT', record.name, util);
    const distinct = [];
    for (const name of dynamic) {
        if (name && distinct.indexOf(name) < 0) distinct.push(name);
    }
    if (distinct.length > 1) {
        return {error: 'multiParent', params: {CLASS: record.name}};
    }
    if (distinct.length === 1) return {name: distinct[0]};
    const typed = text(ext._inputLiteral(record.target, record.block.inputs && record.block.inputs.PARENT));
    return {name: typed || ''};
}

/** The inheritance chain: this class first, then its parents. Cycles, overlong chains and multiple inheritance are cut off or reported.
 *  Returns {chain} or {error, params}. */
function chainOf(ext, record, util) {
    const chain = [];
    const seen = new Set();
    let current = record;
    while (current && chain.length < MAX_CHAIN && !seen.has(current.name)) {
        seen.add(current.name);
        chain.push(current);
        const parent = effectiveParentOf(ext, current, util);
        if (parent.error) return {error: parent.error, params: parent.params};
        current = parent.name ? findClass(ext, parent.name, util) : null;
    }
    return {chain};
}

const EMPTY_ORDER = {x: 0, y: 0, seq: Number.MAX_SAFE_INTEGER};

/** Visual order of a block inside its script: root block position, then place in the stack. */
function scriptOrderOf(target, blockId) {
    const all = target && target.blocks && target.blocks._blocks;
    if (!all) return EMPTY_ORDER;
    let rootId = blockId;
    let guard = 0;
    while (all[rootId] && all[rootId].parent && all[all[rootId].parent] && guard++ < 4096) {
        rootId = all[rootId].parent;
    }
    const root = all[rootId];
    if (!root) return EMPTY_ORDER;
    const position = new Map();
    let seq = 0;
    const visit = (bid) => {
        let cursor = bid;
        let inner = 0;
        while (cursor && all[cursor] && inner++ < 4096) {
            const block = all[cursor];
            position.set(cursor, seq++);
            for (const inputName of ['SUBSTACK', 'SUBSTACK2']) {
                const input = block.inputs && block.inputs[inputName];
                if (input && typeof input[1] === 'string') visit(input[1]);
            }
            cursor = block.next;
        }
    };
    visit(rootId);
    const place = position.has(blockId) ? position.get(blockId) : Number.MAX_SAFE_INTEGER;
    return {x: Number(root.x) || 0, y: Number(root.y) || 0, seq: place};
}

/** Values declared by repeatable per-class blocks (add field / extends), in workspace order. */
function dynamicValuesFor(ext, opcodePattern, inputName, className, util) {
    const wanted = text(className);
    if (!wanted) return [];
    const runtime = (util && util.runtime) || ext.runtime;
    const targets = (runtime && runtime.targets) || [];
    const found = [];
    for (const target of targets) {
        const all = target && target.blocks && target.blocks._blocks;
        if (!all) continue;
        for (const id of Object.keys(all)) {
            const block = all[id];
            if (!block || !opcodePattern.test(block.opcode)) continue;
            if (text(ext._inputLiteral(target, block.inputs && block.inputs.CLASS)) !== wanted) continue;
            found.push({
                name: text(ext._inputLiteral(target, block.inputs && block.inputs[inputName])),
                order: scriptOrderOf(target, id),
                id
            });
        }
    }
    found.sort((a, b) => {
        const ao = a.order || EMPTY_ORDER;
        const bo = b.order || EMPTY_ORDER;
        if (ao.y !== bo.y) return ao.y - bo.y;
        if (ao.x !== bo.x) return ao.x - bo.x;
        if (ao.seq !== bo.seq) return ao.seq - bo.seq;
        return a.id < b.id ? -1 : 1;
    });
    const names = [];
    for (const item of found) {
        if (item.name && names.indexOf(item.name) < 0) names.push(item.name);
    }
    return names;
}

/** Fields one class gains from repeatable add-field blocks, in workspace order. */
const dynamicFieldsFor = (ext, className, util) =>
    dynamicValuesFor(ext, ADD_FIELD_OPCODE, 'FIELD', className, util);

/** All fields of a class including inherited ones: parents first in declaration order, then the fields declared by add-field blocks. */
function fieldsOf(ext, chain, util) {
    const fields = [];
    for (let i = chain.length - 1; i >= 0; i--) {
        const {target, block, name} = chain[i];
        for (let slot = 1; slot <= FIELD_SLOTS; slot++) {
            const field = text(ext._inputLiteral(target, block.inputs && block.inputs['F' + slot]));
            if (field && fields.indexOf(field) < 0) fields.push(field);
        }
        for (const field of dynamicFieldsFor(ext, name, util)) {
            if (fields.indexOf(field) < 0) fields.push(field);
        }
    }
    return fields;
}

/** Position of a field name inside a row (0-based); -1 when the field does not belong to this class. */
const fieldIndex = (fields, name) => fields.indexOf(text(name));

const columns = (fields) => fields.length + 1; // cell 1 is the marker

/** Create an instance: returns {id} or {error, params}. */
function create(ext, className, util) {
    const labels = ext._listLabels ? ext._listLabels() : LISTS.en;
    const name = text(className);
    if (!name) return {error: 'noClass', params: {NAME: text(className)}};
    const classRecord = findClass(ext, name, util);
    if (!classRecord) return {error: 'noClass', params: {NAME: name}};
    const runtime = (util && util.runtime) || ext.runtime;
    const chainResult = chainOf(ext, classRecord, util);
    if (chainResult.error) return {error: chainResult.error, params: chainResult.params};
    const fields = fieldsOf(ext, chainResult.chain, util);
    const table = tableOf(runtime, name, labels);
    const width = columns(fields);
    if (table.value.length % width !== 0) return {error: 'fieldsChanged', params: {CLASS: name}};
    const row = table.value.length / width + 1;
    for (let i = 0; i < width; i++) table.value.push(i === 0 ? 1 : '');
    const registry = registryOf(runtime, labels);
    registry.value.push(name + '#' + row);
    return {id: registry.value.length};
}

/** Resolve an object id to {className, classDef, chain, fields, table, row}; invalid ids return {error, params}. */
function locate(ext, id, util) {
    const labels = ext._listLabels ? ext._listLabels() : LISTS.en;
    const runtime = (util && util.runtime) || ext.runtime;
    const registry = registryOf(runtime, labels);
    const slot = Number(id);
    if (!registry || !Number.isFinite(slot) || Math.floor(slot) !== slot || slot < 1 || slot > registry.value.length) {
        return {error: 'badObject', params: {OBJECT: String(id)}};
    }
    const parsed = parseSlot(registry.value[slot - 1]);
    if (!parsed) return {error: 'badObject', params: {OBJECT: String(id)}};
    const classRecord = findClass(ext, parsed.className, util);
    if (!classRecord) return {error: 'noClass', params: {NAME: parsed.className}};
    const chainResult = chainOf(ext, classRecord, util);
    if (chainResult.error) return {error: chainResult.error, params: chainResult.params};
    const chain = chainResult.chain;
    const fields = fieldsOf(ext, chain, util);
    const table = tableOf(runtime, parsed.className, labels);
    const width = columns(fields);
    if (table.value.length % width !== 0) return {error: 'fieldsChanged', params: {CLASS: parsed.className}};
    if (parsed.row > table.value.length / width) {
        return {error: 'badObject', params: {OBJECT: String(id)}};
    }
    return {className: parsed.className, classRecord, chain, fields, table, row: parsed.row, id: slot};
}

const slotIndex = (located, fieldName) => {
    const index = fieldIndex(located.fields, fieldName);
    if (index < 0) return -1;
    return (located.row - 1) * columns(located.fields) + 1 + index;
};

/** Read a field: {ok: true, value} or {error, params}. */
function readField(ext, id, fieldName, util) {
    const located = locate(ext, id, util);
    if (located.error) return located;
    const index = slotIndex(located, fieldName);
    if (index < 0) return {error: 'noField', params: {CLASS: located.className, FIELD: text(fieldName)}};
    const value = located.table.value[index];
    return {value: value === undefined ? 0 : value};
}

/** Write a field: {ok: true} or {error, params}. This is the allowed half of "half-pure": only methods may write. */
function writeField(ext, id, fieldName, value, util) {
    const located = locate(ext, id, util);
    if (located.error) return located;
    const index = slotIndex(located, fieldName);
    if (index < 0) return {error: 'noField', params: {CLASS: located.className, FIELD: text(fieldName)}};
    located.table.value[index] = value;
    return {value};
}

/** Object id -> class name (missing ids raise an error). */
function classOf(ext, id, util) {
    const located = locate(ext, id, util);
    if (located.error) return located;
    return {value: located.className};
}

/** Look up a method along the inheritance chain: {target, block, id, arity} or null. */
function findMethod(ext, chain, methodName, arity, util) {
    const wanted = text(methodName);
    if (!wanted) return null;
    const runtime = (util && util.runtime) || ext.runtime;
    const targets = (runtime && runtime.targets) || [];
    const callerKey = ext._targetId(util);
    for (const cls of chain) {
        for (const target of targets) {
            const all = target && target.blocks && target.blocks._blocks;
            if (!all) continue;
            for (const id of Object.keys(all)) {
                const block = all[id];
                if (!block) continue;
                const match = METHOD_DEFINE_OPCODE.exec(block.opcode);
                if (!match || Number(match[1]) !== arity) continue;
                if (text(ext._inputLiteral(target, block.inputs && block.inputs.CLASS)) !== cls.name) continue;
                if (text(ext._inputLiteral(target, block.inputs && block.inputs.NAME)) !== wanted) continue;
                if (!matchesScope(ext, target, block, callerKey)) continue;
                return {target, block, id, arity, ownerClassName: cls.name};
            }
        }
    }
    return null;
}

module.exports = {
    CLASS_OPCODE,
    METHOD_DEFINE_OPCODE,
    METHOD_CALL_OPCODE,
    ADD_FIELD_OPCODE,
    ADD_EXTEND_OPCODE,
    FIELD_SLOTS,
    LISTS,
    labelsFor,
    tableNameOf,
    ALL_REGISTRY_NAMES,
    ALL_TABLE_SUFFIXES,
    tableIdOf,
    text,
    findClass,
    chainOf,
    fieldsOf,
    create,
    locate,
    readField,
    writeField,
    classOf,
    findMethod
};
