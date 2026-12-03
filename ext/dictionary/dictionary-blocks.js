'use strict';

// The Dictionary palette, in the language Scratch is currently running in.
//
// Kept apart from dictionary.js so the palette is one declarative table: renaming a block or
// wording an input never means touching the storage code. The extension manager calls
// palette() again after a language change (refreshBlocks), which is why the locale is passed
// in rather than cached. Self-contained: the block types and the spec helper are defined
// here, so this project needs no shared module from another extension.
//
// Every input is a plain text field on purpose -- there is no menu listing the dictionaries
// that exist. A block's dropdown cannot be rebuilt while Scratch runs (measured on 3.32.1
// while adding a player menu), so a dictionary list menu would show whatever existed when
// the category was first added. A text field accepts a reporter too, which is what lets a
// project compute the dictionary name.

// Scratch's own block types. The capitalisation is the VM's, not ours: booleans really are
// "Boolean" while the others are lower case, so these must be copied verbatim.
const BlockType = {
    BOOLEAN: 'Boolean',
    COMMAND: 'command',
    HAT: 'hat',
    REPORTER: 'reporter'
};
const STRING = 'string';
const block = (opcode, blockType, text, args) => ({opcode, blockType, text, arguments: args});

const {BOOLEAN, COMMAND, REPORTER} = BlockType;

// A text input. defaultValue is what a freshly dropped block shows; it is stored in the
// project the moment the block is saved, so 'dict' / 'key' / '1' are neutral on purpose
// (they are names, not wording -- nothing here is translated).
const text = (defaultValue) => ({type: STRING, defaultValue});

/**
 * @param {object} L - the dictionary for the current locale (dictionary-i18n.strings)
 * @returns {object} the getInfo() payload
 */
function palette(L) {
    return {
        id: 'dictionary',
        name: L.name,
        // A colour of its own: the palette already uses the 10 built-in hues, and reusing
        // one would make two categories look like one. Teal, darker per nesting level.
        color1: '#2F7D8C',
        color2: '#276876',
        color3: '#1F525D',
        blocks: [
            block('clearDictionary', COMMAND, L.blocks.clearDictionary, {
                NAME: text('dict')
            }),
            block('setValue', COMMAND, L.blocks.setValue, {
                NAME: text('dict'),
                KEY: text('key'),
                VALUE: text('')
            }),
            block('getValue', REPORTER, L.blocks.getValue, {
                NAME: text('dict'),
                KEY: text('key')
            }),
            block('hasKey', BOOLEAN, L.blocks.hasKey, {
                NAME: text('dict'),
                KEY: text('key')
            }),
            block('deleteKey', COMMAND, L.blocks.deleteKey, {
                NAME: text('dict'),
                KEY: text('key')
            }),
            '---',
            // Print is a reporter, not a command: Scratch has no console to write to, so the
            // useful shape is "hand me the dictionary as text" -- drop it into say / join / has
            // and the whole table (or "{}") shows up there. A command would have to pick a
            // speaker for itself, which is not what a print block should decide.
            block('printDictionary', REPORTER, L.blocks.printDictionary, {NAME: text('dict')}),
            block('keyCount', REPORTER, L.blocks.keyCount, {NAME: text('dict')}),
            block('keyAtIndex', REPORTER, L.blocks.keyAtIndex, {
                NAME: text('dict'),
                INDEX: text('1')
            })
        ]
    };
}

module.exports = {palette};
