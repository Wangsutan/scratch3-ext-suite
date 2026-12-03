'use strict';

// Interpreter for a function body.
//
// A body is a real Scratch stack (inside the C-shaped define-function block), so the official
// operator / text / maths / variable / list blocks are what a body is written with. Running
// it means: walk the stack, and for every reporter look up the *official* primitive in the
// VM and call it with the values this walk produced. Nothing is re-implemented, so Scratch's
// own semantics (case-insensitive '=', round's tie rule, list indexing, ...) come along for
// free.
//
// What is allowed inside a body is a whitelist, because a "pure function" must not say,
// move, wait or touch the clock (owner, 2026-12-01: pure blocks only). Anything else answers with
// notAllowed instead of silently running.
//
// Loops are supported (repeat / repeat until); there is no break/continue block in Scratch, so
// repeat-until + return is how an early exit is written.

// Pure reporters: operators, text, maths, variable reads and list reads.
const REPORTERS = new Set([
    'operator_add', 'operator_subtract', 'operator_multiply', 'operator_divide',
    'operator_random', 'operator_lt', 'operator_equals', 'operator_gt',
    'operator_and', 'operator_or', 'operator_not', 'operator_join',
    'operator_letter_of', 'operator_length', 'operator_contains', 'operator_mod',
    'operator_round', 'operator_mathop',
    'data_variable', 'data_item', 'data_itemoflist', 'data_lengthoflist',
    'data_listcontainsitem', 'data_itemnumoflist', 'data_listcontents'
]);

// Statements: branches and loops only (plus our own return).
// NOTE the names: the VM prefixes an extension's block opcodes with the category id, so the
// palette's 'returnValue' / 'breakLoop' / 'continueLoop' are `function_returnValue` /
// `function_breakLoop` / `function_continueLoop` inside a project. Getting this wrong makes
// every body "not allowed" -- which is exactly what the first real project showed.
const STATEMENTS = new Set([
    'control_if', 'control_if_else', 'control_repeat', 'control_repeat_until',
    'function_returnValue', 'function_breakLoop', 'function_continueLoop',
    // Writes a local into the call frame: valid for this call only, one per recursion level.
    'function_setLocal',
    // Object field writes are allowed only inside a method (half-pure, owner 2026-12-01). Classes and objects are a separate category,
    // so those blocks carry the objects_ opcode prefix.
    'objects_objectSet', 'objects_setThisField'
]);

// Every block that may appear anywhere inside a body.
const ALLOWED = new Set([
    ...REPORTERS, ...STATEMENTS,
    'function_param', 'function_local', 'function_listItem', 'function_listLength',
    'function_call1', 'function_call2', 'function_call3',
    'function_call4', 'function_call5', 'function_call6',
    // Objects: read a field / read the class name / create / call a method. Field writes and creation are blocked in plain functions (see the guard).
    'objects_objectField', 'objects_objectClass', 'objects_newObject', 'objects_thisField',
    'objects_objectCall1', 'objects_objectCall2', 'objects_objectCall3',
    'objects_objectCall4', 'objects_objectCall5', 'objects_objectCall6'
]);

// State-changing blocks: inside a plain function body only reads are allowed (owner: a plain function may only read objects; writes belong in a method or a script).
const MUTATING = new Set(['objects_newObject', 'objects_objectSet', 'objects_setThisField']);
const guardPure = (opcode, ctx) => {
    if (!MUTATING.has(opcode)) return;
    if (ctx.selfId !== undefined && ctx.selfId !== null) return;   // inside a method: allowed
    fail('objectWriteInFunction', {});
};

const STEP_BUDGET = 200000;

// Turn the object facade's {error, params} into an interpreter error: hand the already-localised text through unchanged.
const failObject = (answer) => {
    throw new InterpError('objectsError', {TEXT: answer.text || String(answer.error)});
};

// Cast.toBoolean's rules, copied so `if` behaves exactly as it does in a normal script.
const toBoolean = (value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        if (value === '' || value === '0' || value.toLowerCase() === 'false') return false;
        return true;
    }
    return Boolean(value);
};

// Cast.toNumber's rules for the few places the interpreter itself needs a number (loop
// counts and list indexes).
const toNumber = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

class InterpError extends Error {
    constructor(code, params) {
        super(code);
        this.code = code;
        this.params = params || {};
    }
}

class ReturnSignal extends Error {
    constructor(value) {
        super('return');
        this.value = value;
    }
}

// break / continue. Scratch has no such blocks, so these two are ours (owner, 2026-12-01);
// they are thrown as signals and only the loop runners catch them, which is what makes them
// mean "the innermost loop" -- exactly like every other language.
class BreakSignal extends Error {
    constructor() {
        super('break');
    }
}

class ContinueSignal extends Error {
    constructor() {
        super('continue');
    }
}

const fail = (code, params) => {
    throw new InterpError(code, params);
};

/**
 * Run a stack of statements.
 *
 * @param {object} blocks the target's Blocks container
 * @param {string} firstId id of the first block of the stack
 * @param {object} ctx {params, target, runtime, util, steps}
 * @returns {undefined} a return ends the walk by throwing ReturnSignal
 */
function runStack(blocks, firstId, ctx) {
    let id = firstId;
    while (id) {
        ctx.budget.steps += 1;
        if (ctx.budget.steps > STEP_BUDGET) fail('tooComplex', {});
        const block = blocks.getBlock(id);
        if (!block) return;
        const opcode = block.opcode;
        if (!ALLOWED.has(opcode)) fail('notAllowed', {OPCODE: opcode});
        guardPure(opcode, ctx);
        switch (opcode) {
        case 'control_if': {
            if (toBoolean(readInput(blocks, 'CONDITION', block, ctx))) {
                runStack(blocks, substack(blocks, 'SUBSTACK', block), ctx);
            }
            break;
        }
        case 'control_if_else': {
            const branch = toBoolean(readInput(blocks, 'CONDITION', block, ctx))
                ? 'SUBSTACK'
                : 'SUBSTACK2';
            runStack(blocks, substack(blocks, branch, block), ctx);
            break;
        }
        case 'control_repeat': {
            const times = Math.floor(toNumber(readInput(blocks, 'TIMES', block, ctx)));
            const body = substack(blocks, 'SUBSTACK', block);
            if (times > 0 && body) {
                for (let i = 0; i < times; i++) {
                    ctx.budget.steps += 1;
                    if (ctx.budget.steps > STEP_BUDGET) fail('loopTooLong', {});
                    try {
                        runStack(blocks, body, ctx);
                    } catch (e) {
                        if (e instanceof ContinueSignal) continue;
                        if (e instanceof BreakSignal) break;
                        throw e;
                    }
                }
            }
            break;
        }
        case 'control_repeat_until': {
            const body = substack(blocks, 'SUBSTACK', block);
            if (!body) break;
            // The condition is re-evaluated every iteration, as in Scratch.
            while (!toBoolean(readInput(blocks, 'CONDITION', block, ctx))) {
                ctx.budget.steps += 1;
                if (ctx.budget.steps > STEP_BUDGET) fail('loopTooLong', {});
                try {
                    runStack(blocks, body, ctx);
                } catch (e) {
                    if (e instanceof ContinueSignal) continue;
                    if (e instanceof BreakSignal) break;
                    throw e;
                }
            }
            break;
        }
        case 'function_returnValue':
            throw new ReturnSignal(readInput(blocks, 'VALUE', block, ctx));
        case 'function_breakLoop':
            throw new BreakSignal();
        case 'objects_objectSet': {
            const answer = ctx.objectApi.write(
                readInput(blocks, 'OBJECT', block, ctx),
                readInput(blocks, 'FIELD', block, ctx),
                readInput(blocks, 'VALUE', block, ctx)
            );
            if (answer.error) failObject(answer);
            break;
        }
        case 'objects_setThisField': {
            if (ctx.selfId === undefined || ctx.selfId === null) fail('thisOutsideMethod', {});
            const answer = ctx.objectApi.write(
                ctx.selfId,
                readInput(blocks, 'FIELD', block, ctx),
                readInput(blocks, 'VALUE', block, ctx)
            );
            if (answer.error) failObject(answer);
            break;
        }
        case 'function_setLocal': {
            const name = String(readInput(blocks, 'NAME', block, ctx));
            ctx.locals[name] = readInput(blocks, 'VALUE', block, ctx);
            break;
        }
        case 'function_continueLoop':
            throw new ContinueSignal();
        default:
            // A reporter used as a statement: evaluate it for its errors' sake, then drop it.
            evalReporter(blocks, id, ctx);
            break;
        }
        id = block.next;
    }
}

// The first block of a branch input (SUBSTACK / SUBSTACK2), or '' when the branch is empty.
function substack(blocks, name, block) {
    const input = block.inputs && block.inputs[name];
    if (!input) return '';
    if (Array.isArray(input)) {
        return typeof input[1] === 'string' ? input[1] : '';
    }
    return input.block || '';
}

// An input has TWO shapes in this VM, and both appear in practice:
//   * project JSON / unit fixtures:  [1, shadowId] | [1, [10, "2"]] | [2, blockId] | [3, blockId, shadowId]
//   * the runtime block store:       {name, block, shadow}   (block === shadow when the slot
//     holds only a literal)
// A literal is a *shadow block* (opcode 'text' / 'math_number' / ...), never something to run:
// executing it would make every dropped number "not allowed inside a function", which is
// exactly what the first real project (func-demo.sb3) showed.
const SHADOW_FIELD = {
    text: 'TEXT',
    math_number: 'NUM',
    math_integer: 'NUM',
    math_whole_number: 'NUM',
    math_positive_number: 'NUM',
    math_angle: 'NUM',
    colour_picker: 'COLOUR'
};

function shadowValue(blocks, id) {
    const block = typeof id === 'string' ? blocks.getBlock(id) : null;
    if (!block) return '';
    const fieldName = SHADOW_FIELD[block.opcode];
    const field = fieldName && block.fields ? block.fields[fieldName] : null;
    return field && field.value !== undefined ? field.value : '';
}

// The value of an input slot, in either shape (see the note above).
function readInput(blocks, name, block, ctx) {
    const input = block.inputs && block.inputs[name];
    if (!input) return '';

    if (Array.isArray(input)) {
        const type = input[0];
        const primary = input[1];
        // The inline form [1, [10, "2"]] appears in project JSON and in the unit tests.
        if (Array.isArray(primary)) return primary[1];
        if (type === 1) return shadowValue(blocks, primary);
        if (typeof primary === 'string') {
            // type 3 falls back to its shadow when the block it names is gone.
            if (type === 3 && !blocks.getBlock(primary)) return shadowValue(blocks, input[2]);
            return evalReporter(blocks, primary, ctx);
        }
        return '';
    }

    // Runtime shape: {name, block, shadow}. block === shadow means "literal only".
    if (typeof input === 'object') {
        if (!input.block) return '';
        if (input.shadow && input.block === input.shadow) return shadowValue(blocks, input.shadow);
        if (!blocks.getBlock(input.block)) return shadowValue(blocks, input.shadow);
        return evalReporter(blocks, input.block, ctx);
    }
    return '';
}

/**
 * Evaluate one reporter block.
 *
 * @param {object} blocks the target's Blocks container
 * @param {string} id block id
 * @param {object} ctx the interpreter context
 * @returns {*} the value the block reports
 */
function evalReporter(blocks, id, ctx) {
    ctx.budget.steps += 1;
    if (ctx.budget.steps > STEP_BUDGET) fail('tooComplex', {});
    const block = blocks.getBlock(id);
    if (!block) return '';
    const opcode = block.opcode;
    if (!ALLOWED.has(opcode)) fail('notAllowed', {OPCODE: opcode});
    guardPure(opcode, ctx);

    // Calling a function inside a body: recursion and nested calls go back through the extension's own
    // call path (ctx.call), which applies the same type checks, its own depth cap and shares
    // this call's step budget.
    if (/^function_call[1-6]$/.test(opcode)) {
        if (typeof ctx.call !== 'function') fail('notAllowed', {OPCODE: opcode});
        const name = String(readInput(blocks, 'NAME', block, ctx));
        const arity = Number(opcode.slice(-1));
        const values = [];
        for (let i = 1; i <= arity; i++) values.push(readInput(blocks, 'A' + i, block, ctx));
        const answer = ctx.call(name, values);
        if (!answer.ok) throw new InterpError('nestedError', {TEXT: answer.text});
        return answer.value;
    }

    // Objects: read a field, read the class name, create, call a method. All of it lives on ctx.objectApi (the facade function.js provides),
    // and error text reuses the extension's own i18n.
    if (opcode === 'objects_objectField') {
        const answer = ctx.objectApi.read(readInput(blocks, 'OBJECT', block, ctx), readInput(blocks, 'FIELD', block, ctx));
        if (answer.error) failObject(answer);
        return answer.value;
    }
    if (opcode === 'objects_objectClass') {
        const answer = ctx.objectApi.classOf(readInput(blocks, 'OBJECT', block, ctx));
        if (answer.error) failObject(answer);
        return answer.value;
    }
    if (opcode === 'objects_newObject') {
        const answer = ctx.objectApi.create(readInput(blocks, 'CLASS', block, ctx));
        if (answer.error) failObject(answer);
        return answer.id;
    }
    if (opcode === 'objects_thisField') {
        if (ctx.selfId === undefined || ctx.selfId === null) fail('thisOutsideMethod', {});
        const answer = ctx.objectApi.read(ctx.selfId, readInput(blocks, 'FIELD', block, ctx));
        if (answer.error) failObject(answer);
        return answer.value;
    }
    if (/^objects_objectCall[1-6]$/.test(opcode)) {
        const arity = Number(opcode.slice(-1));
        const values = [];
        for (let i = 1; i <= arity; i++) values.push(readInput(blocks, 'A' + i, block, ctx));
        const answer = ctx.objectApi.call(
            readInput(blocks, 'OBJECT', block, ctx),
            readInput(blocks, 'NAME', block, ctx),
            values
        );
        if (!answer.ok) throw new InterpError('nestedError', {TEXT: answer.text});
        return answer.value;
    }

    // local [name]: a local in the call frame, read as 0 when never assigned (same as a Scratch variable's initial value).
    if (opcode === 'function_local') {
        const name = String(readInput(blocks, 'NAME', block, ctx));
        return Object.prototype.hasOwnProperty.call(ctx.locals, name) ? ctx.locals[name] : 0;
    }

    // A parameter, looked up in the frame the call set up. This is the one reporter that is
    // not an official block, because Scratch has no notion of a function parameter.
    if (opcode === 'function_param') {
        const name = String(readInput(blocks, 'NAME', block, ctx));
        if (!Object.prototype.hasOwnProperty.call(ctx.params, name)) {
            fail('unknownParam', {NAME: name});
        }
        return ctx.params[name];
    }

    // Our own list readers: the list NAME may be a reporter (that is how a list arrives as a
    // parameter -- an official list menu can only name a list that already exists).
    if (opcode === 'function_listItem' || opcode === 'function_listLength') {
        const name = String(readInput(blocks, 'LIST', block, ctx));
        const list = ctx.target && ctx.target.lists && ctx.target.lists[name];
        if (!list) fail('listMissing', {NAME: name});
        if (opcode === 'function_listLength') return list.value.length;
        const index = Math.floor(toNumber(readInput(blocks, 'INDEX', block, ctx)));
        if (!(index >= 1)) fail('badIndex', {INDEX: String(index)});
        if (index > list.value.length) {
            fail('indexOutOfRange', {NAME: name, INDEX: String(index), COUNT: String(list.value.length)});
        }
        return list.value[index - 1];
    }

    // Everything else goes through the VM's own primitive: that is what makes the behaviour
    // identical to the same block used in a normal script.
    const primitive = ctx.runtime && typeof ctx.runtime.getOpcodeFunction === 'function'
        ? ctx.runtime.getOpcodeFunction(opcode)
        : null;
    if (typeof primitive !== 'function') fail('primitiveMissing', {OPCODE: opcode});

    // Field arguments: the official data primitives read VARIABLE/LIST as {id, name}
    // (verified on 3.32.1: passing the name string makes data_variable answer 0), everything
    // else is a plain value.
    const args = {};
    for (const [name, field] of Object.entries(block.fields || {})) {
        args[name] = name === 'VARIABLE' || name === 'LIST'
            ? {id: field.id, name: field.value}
            : field.value;
    }
    for (const name of Object.keys(block.inputs || {})) args[name] = readInput(blocks, name, block, ctx);
    return primitive(args, ctx.util);
}

module.exports = {
    runStack,
    evalReporter,
    InterpError,
    ReturnSignal,
    BreakSignal,
    ContinueSignal,
    ALLOWED,
    REPORTERS,
    STATEMENTS,
    toBoolean,
    toNumber,
    STEP_BUDGET
};
