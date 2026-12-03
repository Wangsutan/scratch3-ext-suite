'use strict';
/*
 * The call engine of the Functions extension, split out of function.js.
 *
 * Calling a function means: find the definition block in the workspace (no registry, no
 * cache — see the note in function.js), read its parameters and body, then walk the body with
 * an interpreter that talks back through util. Methods call the same engine with a `self`.
 *
 * Mixed onto FunctionExtension.prototype by function.js, so `this` is the extension instance.
 * A factory because the methods need the interpreter and the object facade from function.js.
 */

module.exports = ({interp, objects, MAX_DEPTH, DEFINE_OPCODE, asName, checkValue, TYPE, TYPES}) => ({

    _call(name, values, util, depth, budget) {
        if (depth > MAX_DEPTH) return {ok: false, text: this._error('tooDeep', {})};
        if (!name) return {ok: false, text: this._error('emptyName', {})};
        if (this._disabled.has(name)) return {ok: false, text: this._error('deletedFunction', {NAME: name})};

        // No cache: every call looks the definition up in the workspace (block edits and project switches apply at once).
        const found = this._findDefinitions(name, util);
        if (!found.length) return {ok: false, text: this._error('unknownFunction', {NAME: name})};
        const item = found[0];
        const arity = Number(item.block.opcode.slice(-1));
        const def = this._recordFromBlock(item, arity);
        if (def.invalid) return {ok: false, text: this._error(def.invalid, {NAME: def.extra || name})};

        const params = {};
        for (let i = 0; i < def.params.length; i++) {
            const {name: paramName, type} = def.params[i];
            const checked = checkValue(type, values[i], {target: util && util.target});
            if (!checked.ok) {
                return {
                    ok: false,
                    text: this._error('badParam', {
                        NAME: name,
                        POS: String(i + 1),
                        EXPECTED: this._typeLabel(checked.expected),
                        GOT: checked.got
                    })
                };
            }
            params[paramName] = checked.value;
        }

        return this._invoke(def, name, params, util, depth, budget, null);
    },

    _invoke(def, displayName, params, util, depth, budget, self) {
        const body = this._bodyOf(def, util);
        if (body.error) return {ok: false, text: this._error(body.error, {NAME: displayName})};

        const runtime = (util && util.runtime) || this.runtime;
        const ctx = {
            params,
            // Locals live in this call frame; one per recursion level, gone on return.
            locals: Object.create(null),
            target: util && util.target,
            runtime,
            util: {
                target: util && util.target,
                runtime,
                stackFrame: {},
                thread: util && util.thread
            },
            budget,
            // self: {id, className} in a method call; a plain function has none, so the self block is unusable there,
            // and the function whitelist excludes state-changing blocks (see function-interp.js).
            selfId: self ? self.id : undefined,
            objectApi: this._objectApi(util, depth, budget),
            call: (childName, childValues) => this._call(childName, childValues, util, depth + 1, budget),
            callMethod: (objectId, methodName, values) =>
                this._callMethod(methodName, objectId, values, util, depth + 1, budget)
        };

        let value;
        try {
            interp.runStack(body.blocks, body.firstId, ctx);
            return {ok: false, text: this._error('noReturn', {NAME: displayName})};
        } catch (e) {
            if (e instanceof interp.ReturnSignal) {
                value = e.value;
            } else if (e instanceof interp.BreakSignal || e instanceof interp.ContinueSignal) {
                return {ok: false, text: this._error('notInLoop', {})};
            } else if (e instanceof interp.InterpError) {
                // Sub-calls and the object facade already produced their text; pass it through.
                if (e.code === 'nestedError' || e.code === 'objectsError') {
                    return {ok: false, text: String(e.params.TEXT)};
                }
                return {ok: false, text: this._error(e.code, e.params)};
            } else {
                return {
                    ok: false,
                    text: this._error('primitiveMissing', {OPCODE: e && e.message ? e.message : 'unknown'})
                };
            }
        }

        const checkedReturn = checkValue(def.returnType, value, {target: util && util.target});
        if (!checkedReturn.ok) {
            return {
                ok: false,
                text: this._error('badReturn', {
                    NAME: displayName,
                    EXPECTED: this._typeLabel(checkedReturn.expected),
                    GOT: checkedReturn.got
                })
            };
        }
        return {ok: true, value: checkedReturn.value};
    },

    _bodyOf(def, util) {
        const ownerId = def.ownerId || this._targetId(util);
        let owner = util && util.target;
        if (!owner || String(owner.id) !== ownerId) {
            const runtime = util && util.runtime;
            owner = runtime && runtime.targets
                ? runtime.targets.find((t) => String(t.id) === ownerId) || null
                : null;
        }
        const blocks = owner && owner.blocks;
        const block = blocks && def.blockId ? blocks.getBlock(def.blockId) : null;
        if (!block) return {error: 'bodyMissing'};
        const input = block.inputs && block.inputs.SUBSTACK;
        let firstId = '';
        if (Array.isArray(input)) {
            firstId = typeof input[1] === 'string' ? input[1] : '';
        } else if (input && typeof input === 'object') {
            firstId = input.block || '';
        }
        if (!firstId) return {error: 'noReturn'};
        return {firstId, blocks};
    },

    _callMethod(methodName, objectId, values, util, depth, budget) {
        if (depth > MAX_DEPTH) return {ok: false, text: this._error('tooDeep', {})};
        const name = asName(methodName);
        if (!name) return {ok: false, text: this._error('emptyName', {})};
        const located = objects.locate(this, objectId, util);
        if (located.error) return {ok: false, text: this._error(located.error, located.params)};
        const found = objects.findMethod(this, located.chain, name, values.length, util);
        if (!found) {
            return {ok: false, text: this._error('noMethod', {CLASS: located.className, NAME: name})};
        }
        const def = this._recordFromBlock(found, found.arity);
        if (def.invalid) return {ok: false, text: this._error(def.invalid, {NAME: def.extra || name})};

        const params = {};
        for (let i = 0; i < def.params.length; i++) {
            const {name: paramName, type} = def.params[i];
            const checked = checkValue(type, values[i], {target: util && util.target});
            if (!checked.ok) {
                return {
                    ok: false,
                    text: this._error('badParam', {
                        NAME: name,
                        POS: String(i + 1),
                        EXPECTED: this._typeLabel(checked.expected),
                        GOT: checked.got
                    })
                };
            }
            params[paramName] = checked.value;
        }
        return this._invoke(def, name, params, util, depth, budget, {id: located.id, className: located.className});
    },

    _objectApi(util, depth, budget) {
        // The interpreter wants {value} / {error, text}: errors are localised into text here and thrown as-is by the interpreter.
        const failed = (result) => ({error: true, text: this._error(result.error, result.params)});
        return {
            create: (className) => {
                const created = objects.create(this, className, util);
                return created.error ? failed(created) : {id: created.id};
            },
            read: (id, field) => {
                const read = objects.readField(this, id, field, util);
                return read.error ? failed(read) : {value: read.value};
            },
            write: (id, field, value) => {
                const written = objects.writeField(this, id, field, value, util);
                return written.error ? failed(written) : {value: written.value};
            },
            classOf: (id) => {
                const found = objects.classOf(this, id, util);
                return found.error ? failed(found) : {value: found.value};
            },
            call: (id, methodName, values) => this._callMethod(methodName, id, values, util, depth + 1, budget)
        };
    },

    _findDefinitions(name, util) {
        const runtime = util && util.runtime;
        const targets = (runtime && runtime.targets) || [];
        const callerKey = this._targetId(util);
        const found = [];
        for (const target of targets) {
            const blocks = target && target.blocks;
            const all = blocks && blocks._blocks;
            if (!all) continue;
            const key = this._spriteKeyOf(target);
            const isStage = !!target.isStage;
            for (const id of Object.keys(all)) {
                const block = all[id];
                if (!block || !DEFINE_OPCODE.test(block.opcode)) continue;
                if (this._inputLiteral(target, block.inputs && block.inputs.NAME) !== name) continue;
                const declared = this._fieldValue(block, 'SCOPE');
                const scope = isStage || declared === 'global' ? 'global' : 'local';
                if (scope === 'local' && key !== callerKey) continue;
                found.push({target, block, id, scope, key});
            }
        }
        const priority = (item) => (item.scope === 'local' ? 0 : item.target.isStage ? 1 : 2);
        found.sort((a, b) => priority(a) - priority(b));
        const best = {local: null, stage: null, other: null};
        for (const item of found) {
            const bucket = item.scope === 'local' ? 'local' : item.target.isStage ? 'stage' : 'other';
            best[bucket] = item;
        }
        return [best.local, best.stage, best.other].filter(Boolean);
    },

    _recordFromBlock(item, arity) {
        const {target, block, id} = item;
        const params = [];
        const seen = new Set();
        for (let i = 1; i <= arity; i++) {
            const paramName = asName(this._inputLiteral(target, block.inputs && block.inputs['A' + i]));
            const type = this._fieldValue(block, 'TA' + i);
            if (!paramName) continue;
            if (seen.has(paramName)) return {invalid: 'dupParam', extra: paramName};
            seen.add(paramName);
            params.push({name: paramName, type: TYPES.includes(type) ? type : TYPE.ANY});
        }
        const returnType = this._fieldValue(block, 'RT');
        const declaredScope = this._fieldValue(block, 'SCOPE');
        const scope = target.isStage || declaredScope === 'global' ? 'global' : 'local';
        return {
            params,
            returnType: TYPES.includes(returnType) ? returnType : TYPE.ANY,
            blockId: id,
            // The body runs inside the target that owns the block: for a clone that is the clone itself (its _blocks are copies),
            // so the owner must be target.id, not the sprite's visibility key.
            ownerId: String(target.id),
            scope
        };
    },
});
