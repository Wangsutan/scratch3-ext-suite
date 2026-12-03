'use strict';

// The Functions palette, in the language Scratch is currently running in.
//
// One declarative table, kept apart from function.js so wording never touches the
// interpreter. Self-contained: block types, the spec helper and the menus are defined here.
//
// Shape decisions (owner, 2026-12-01):
//   * parameter count is FIXED and offered as six separate blocks (1 … 6), because an
//     extension block's argument list cannot change while Scratch runs -- so "1 to 6" is
//     six blocks rather than one block that grows;
//   * the definition block is a C-shaped block (`conditional`) whose inner stack IS the
//     function body: real Scratch blocks, so the official operators, text, maths, variables
//     and list blocks are what a body is written with (nothing is re-implemented here);
//   * types are menus ON the definition block, one per parameter plus the return type, so a
//     signature is readable without documentation;
//   * only the by-name list readers are kept here, because an official list menu can only
//     name a list that already exists and cannot hold a parameter.

const BlockType = {
    BOOLEAN: 'Boolean',
    COMMAND: 'command',
    CONDITIONAL: 'conditional',
    HAT: 'hat',
    REPORTER: 'reporter'
};
const STRING = 'string';
const block = (opcode, blockType, text, args) => ({opcode, blockType, text, arguments: args});

const {COMMAND, CONDITIONAL, REPORTER} = BlockType;

// Field slots on a class definition (v1 is fixed at 3; more means adding a slot).
const FIELD_SLOTS = 3;

// A text input. The default value is what a freshly dropped block shows and what gets stored,
// so it doubles as the field's role ('f' = function name, 'a1' = parameter name).
const text = (defaultValue) => ({type: STRING, defaultValue});

// A menu over a fixed set: labels are localised in getInfo().menus, values never change.
const menu = (name, defaultValue) => ({type: STRING, menu: name, defaultValue});

const TYPES = ['int', 'float', 'text', 'bool', 'list', 'any'];
const MAX_ARITY = 6;

/**
 * @param {object} L - the strings for the current locale (function-i18n.strings)
 * @param {object} [opts]
 * @param {number[]} [opts.arities] - which parameter counts to offer (1…6, default all).
 *   The palette would otherwise be 12 blocks of define/call before anything useful appears;
 *   function.js narrows this to the counts the project actually uses (owner, 2026-12-01).
 * @param {object|null} [opts.button] - `{text}` for a button that re-opens the full 1…6 set
 * @returns {object} the getInfo() payload
 */
function palette(L, opts) {
    const options = opts || {};
    const category = options.category || 'functions';
    const all = Array.from({length: MAX_ARITY}, (unused, i) => i + 1);
    const arities = (options.arities && options.arities.length ? options.arities : null) || all;
    const methodArities = (options.methodArities && options.methodArities.length ? options.methodArities : null) || all;
    const typeMenu = (defaultValue) => menu('TYPES', defaultValue);

    // The body of an arity-N block: NAME, then N pairs of (name, type), then the return type.
    // Local / global. A function defined on the stage is always global (there is no "stage-only"
    // function: the stage is the one target everybody shares).
    const SCOPE = {type: STRING, menu: 'SCOPES', defaultValue: 'local'};

    const defineArgs = (arity) => {
        const args = {SCOPE, NAME: text('f')};
        for (let i = 1; i <= arity; i++) {
            args['A' + i] = text('a' + i);
            args['TA' + i] = typeMenu('float');
        }
        args.RT = typeMenu('float');
        return args;
    };

    // The call of an arity-N block: NAME, then N value slots (reporters allowed).
    const callArgs = (arity) => {
        const args = {NAME: text('f')};
        for (let i = 1; i <= arity; i++) args['A' + i] = text('');
        return args;
    };

    // Class / object / method (v1): inheritance is part of the syntax - `define class C extends P` - and methods are looked up along the parent chain.
    const defineClassArgs = {SCOPE, CLASS: text('C'), PARENT: text('')};
    for (let slot = 1; slot <= FIELD_SLOTS; slot++) defineClassArgs['F' + slot] = text('');

    const methodDefineArgs = (arity) => {
        const args = {SCOPE, CLASS: text('C'), NAME: text('m')};
        for (let i = 1; i <= arity; i++) {
            args['A' + i] = text('a' + i);
            args['TA' + i] = typeMenu('float');
        }
        args.RT = typeMenu('float');
        return args;
    };
    const objectCallArgs = (arity) => {
        const args = {OBJECT: text('1'), NAME: text('m')};
        for (let i = 1; i <= arity; i++) args['A' + i] = text('');
        return args;
    };

    const blocks = [];
    const wantFunctions = category === 'functions';
    const wantObjects = category === 'objects';
    const wantModules = category === 'modules';

    if (wantFunctions) {
        for (const arity of arities) {
            // C-shaped: the substack is the function body (see the header note). `branchCount`
            // is what makes scratch-vm add the input_statement slot.
            const define = block('define' + arity, CONDITIONAL, L.blocks['define' + arity], defineArgs(arity));
            define.branchCount = 1;
            blocks.push(define);
        }
        blocks.push('---');
        for (const arity of arities) {
            blocks.push(block('call' + arity, REPORTER, L.blocks['call' + arity], callArgs(arity)));
        }
    }
    if (wantFunctions && options.toggle) {
        // Collapse / expand: the Scratch palette has no notion of groups, and blockType:'button' is
        // dropped by the VM altogether in 3.32.1 (measured 2026-12-01: it never reaches blockInfo), so this uses a command block:
        // drop it into the script, click it, and the category is rebuilt.
        blocks.push(block('toggleArity', COMMAND, options.toggle.text));
    }
    // --- Classes and objects (its own category) ---
    if (wantObjects) {
        // Order inside the classes-and-objects category (owner, 2026-12-02): define a class first (clean form -> classic three-slot form), then add
        // to the class (extends -> fields), then create objects and read/write fields, then the self block, and finally method definition and calls.
        blocks.push(block('defineClassBare', COMMAND, L.blocks.defineClassBare, {CLASS: text('C')}));
        blocks.push(block('defineClass', COMMAND, L.blocks.defineClass, defineClassArgs));
        blocks.push('---');
        // Extends and fields can also be declared on their own; multiple inheritance is rejected (chained inheritance still works).
        blocks.push(block('addExtend', COMMAND, L.blocks.addExtend, {CLASS: text('C'), PARENT: text('')}));
        blocks.push(block('addField', COMMAND, L.blocks.addField, {CLASS: text('C'), FIELD: text('hp')}));
        blocks.push('---');
        blocks.push(block('newObject', REPORTER, L.blocks.newObject, {CLASS: text('C')}));
        blocks.push(block('objectField', REPORTER, L.blocks.objectField, {OBJECT: text('1'), FIELD: text('f')}));
        blocks.push(block('objectSet', COMMAND, L.blocks.objectSet, {OBJECT: text('1'), FIELD: text('f'), VALUE: text('0')}));
        blocks.push(block('objectClass', REPORTER, L.blocks.objectClass, {OBJECT: text('1')}));
        blocks.push('---');
        blocks.push(block('thisField', REPORTER, L.blocks.thisField, {FIELD: text('f')}));
        blocks.push(block('setThisField', COMMAND, L.blocks.setThisField, {FIELD: text('f'), VALUE: text('0')}));
        blocks.push('---');
        for (const arity of methodArities) {
            const define = block('methodDefine' + arity, CONDITIONAL, L.blocks['methodDefine' + arity], methodDefineArgs(arity));
            define.branchCount = 1;
            blocks.push(define);
        }
    }
    if (wantObjects && options.toggle) {
        blocks.push(block('toggleArity', COMMAND, options.toggle.text));
    }
    if (wantObjects) {
        blocks.push('---');
        for (const arity of methodArities) {
            blocks.push(block('objectCall' + arity, REPORTER, L.blocks['objectCall' + arity], objectCallArgs(arity)));
        }
    }
    if (wantFunctions) {
        blocks.push('---', block('returnValue', COMMAND, L.blocks.returnValue, {VALUE: text('')}));
    }
    // The only reporter that is not a duplicate of an official block: Scratch has no notion of
    // a function parameter, so reading one needs a block of our own. It is shadowed by the
    // definition's parameter list (see function-interp.js).
    if (wantFunctions) blocks.push(block('param', REPORTER, L.blocks.param, {NAME: text('a1')}));
    // Locals live for one call only (one frame per recursion level) and vanish on return, so functions stay pure.
    if (wantFunctions) {
        blocks.push(block('setLocal', COMMAND, L.blocks.setLocal, {NAME: text('i'), VALUE: text('0')}));
        blocks.push(block('local', REPORTER, L.blocks.local, {NAME: text('i')}));
    }
    // Loop control: Scratch has no break/continue blocks, so these two are ours. They only
    // mean something inside repeat / repeat until (the interpreter throws a signal the loop
    // runners catch; outside a loop the call answers with an error).
    if (wantFunctions) {
        blocks.push(block('breakLoop', COMMAND, L.blocks.breakLoop));
        blocks.push(block('continueLoop', COMMAND, L.blocks.continueLoop));
        blocks.push('---');
        blocks.push(block('listItem', REPORTER, L.blocks.listItem, {
            LIST: text('list'),
            INDEX: text('1')
        }));
        blocks.push(block('listLength', REPORTER, L.blocks.listLength, {LIST: text('list')}));
    }
    // --- Module library (Python-style import, its own category) ---
    if (wantModules) blocks.push(block('saveModule', COMMAND, L.blocks.saveModule, {MODULE: text('mylib'), NAMES: text('f, g')}));
    if (wantModules) {
        blocks.push(block('loadModule', COMMAND, L.blocks.loadModule, {MODULE: text('mylib')}));
        blocks.push(block('deleteModule', COMMAND, L.blocks.deleteModule, {MODULE: text('mylib')}));
        blocks.push(block('moduleList', REPORTER, L.blocks.moduleList));
        blocks.push(block('moduleHome', REPORTER, L.blocks.moduleHome));
    }
    if (wantFunctions) blocks.push('---', block('deleteFunction', COMMAND, L.blocks.deleteFunction, {NAME: text('f')}));

    // Category list (owner, 2026-12-02: one install, three categories; 46 blocks in one category was too crowded)
    const CATEGORIES = {
        functions: {id: 'function', color: ['#B75345', '#9E4438', '#84372D']},
        objects: {id: 'objects', color: ['#4C6FA8', '#3F5D8E', '#334B74']},
        modules: {id: 'modules', color: ['#3F8A6E', '#35755D', '#2B604D']}
    };
    const meta = CATEGORIES[category] || CATEGORIES.functions;

    return {
        id: meta.id,
        name: (L.names && L.names[category]) || L.name,
        color1: meta.color[0],
        color2: meta.color[1],
        color3: meta.color[2],
        blocks,
        menus: {
            TYPES: {items: TYPES.map((value) => ({text: L.types[value], value}))},
            SCOPES: {
                items: ['local', 'global'].map((value) => ({text: L.scopes[value], value})),
                acceptReporters: false
            }
        }
    };
}

module.exports = {palette, TYPES, MAX_ARITY, FIELD_SLOTS, };

const CATEGORY_IDS = {functions: 'function', objects: 'objects', modules: 'modules'};
module.exports.CATEGORY_IDS = CATEGORY_IDS;
