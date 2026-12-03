'use strict';
/*
 * One method per arity for the palette's own blocks, split out of function.js.
 *
 * The palette offers `call`, `define`, `method define` and `object call` at 1..MAX_ARITY
 * parameter counts. Rather than write 24 methods by hand, `install()` creates them on the
 * prototype; each one is a two-line forwarder to the corresponding *For method, which lives
 * in function.js.
 */

/**
 * @param {Function} Extension the FunctionExtension class
 * @param {number} maxArity how high the palette goes (6 today)
 */
const install = (Extension, maxArity) => {
    for (let arity = 1; arity <= maxArity; arity++) {
        Extension.prototype['call' + arity] = function (args, util) {
            return this.callFor(arity, args, util);
        };
        Extension.prototype['define' + arity] = function (args, util) {
            return this.defineFor(arity, args, util);
        };
        // Class methods: definition (C-shaped, no state) and calls (object id + method name + parameters).
        Extension.prototype['methodDefine' + arity] = function (args, util) {
            return this.methodDefineFor(arity, args, util);
        };
        Extension.prototype['objectCall' + arity] = function (args, util) {
            return this.objectCallFor(arity, args, util);
        };
    }
};

module.exports = {install};
