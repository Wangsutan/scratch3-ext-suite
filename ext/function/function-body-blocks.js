'use strict';
/*
 * Block handlers that only mean something inside a function body, split out of function.js.
 *
 * The interpreter handles the real work (see function-interp.js); dragged onto a script these
 * return a harmless zero or nothing at all instead of failing, so a stray block cannot break
 * a project.
 */

module.exports = {
    returnValue() {
        // Read by the interpreter; outside a function it is a harmless no-op
    },

    param() {
        return '';
    },

    // local / set local are handled by the interpreter inside a body; outside they are
    // "read 0" and a no-op.
    local() {
        return 0;
    },

    setLocal() {
        // no-op
    },

    breakLoop() {
        // no-op
    },

    continueLoop() {
        // no-op
    },
};
