'use strict';

// Shared constants and helpers for the gamepad extension.

const IS_LINUX = typeof process !== 'undefined' && process.platform === 'linux';

// Linux input event codes (linux/input-event-codes.h).
// Button names follow the printing on the reference pad (Nintendo "Android", 0502:1309)
// rather than the kernel macros. Kernel names are positional, the pad's are not: the
// face buttons are printed in the Nintendo layout, so BTN_EAST(305) - the right-hand one -
// is printed "A" and BTN_SOUTH(304), the bottom one, is printed "B". X/Y happen to match.
// Also verified on the device: BTN_TL=310 is printed "L", BTN_TR=311 "R", BTN_TL2=312
// "ZL", BTN_TR2=313 "ZR", and BTN_MODE=316 "H".
const BTN_NAMES = {
    304: 'B',
    305: 'A',
    307: 'X',
    308: 'Y',
    310: 'L',
    311: 'R',
    312: 'ZL',
    313: 'ZR',
    314: '-',
    315: '+',
    316: 'HOME',
    317: 'L3',
    318: 'R3'
};

// W3C "standard gamepad" button indices (Windows / macOS via Web Gamepad API), in spec
// order: 0-3 face, 4-5 shoulders, 6-7 triggers, 8-9 select/start, 10-11 stick clicks,
// 12-15 d-pad, 16 guide. Kept in sync with BTN_NAMES so a pad reports the same names on
// every platform (see test/common.test.js, which enforces it).
//
// The four face entries are the same PRINTS as BTN_NAMES, not the W3C letters: index 0 is
// the bottom button (W3C "A", printed B on a Nintendo-layout pad), 1 is right (printed A),
// 2 is left (printed Y) and 3 is top (printed X). Naming them by position instead would
// make the same block mean different things on Linux and Windows.
const STD_BUTTONS = [
    'B',
    'A',
    'Y',
    'X',
    'L',
    'R',
    'ZL',
    'ZR',
    '-',
    '+',
    'L3',
    'R3',
    'UP',
    'DOWN',
    'LEFT',
    'RIGHT',
    'HOME'
];

const BUTTON_MENU = [
    'A',
    'B',
    'X',
    'Y',
    'UP',
    'DOWN',
    'LEFT',
    'RIGHT',
    'L',
    'R',
    'ZL',
    'ZR',
    '-',
    '+',
    'HOME',
    'L3',
    'R3'
];

// ABS_HAT0X / ABS_HAT0Y and their value -> button name mapping. evdev reports -1/0/1;
// 0 means centred and has no name, which is what tells gamepad.js to release the d-pad.
const HAT_X = 16;
const HAT_Y = 17;
const HAT_NAMES = {'X-1': 'LEFT', 'X1': 'RIGHT', 'Y-1': 'UP', Y1: 'DOWN'};

// Keys are stored as DOM KeyboardEvent.key values (" ", "ArrowUp", "Enter"), because that
// is what runtime.ioDevices.keyboard.postData() takes on the way in. The keyboard device
// keeps its own list in Scratch's spelling ("space", "up arrow", "enter"), which is what
// getKeyIsDown() expects on the way out -- hence the KEY_LABELS round trip below.
//
// KEY_LABELS is the single source of truth: the menu is derived from it so a new special
// key only has to be added in one place.
const KEY_LABELS = {
    ' ': 'space',
    'ArrowUp': 'up arrow',
    'ArrowDown': 'down arrow',
    'ArrowLeft': 'left arrow',
    'ArrowRight': 'right arrow',
    'Enter': 'enter'
};

// "map ... to key" menu: the special keys above, then every letter and digit. The label
// function exists so a locale can word the special keys its own way (e.g. "space" vs the locale word)
// while the letters and digits, which read the same everywhere, are appended unchanged.
const buildKeyMenu = (labelFor) =>
    Object.keys(KEY_LABELS)
        .map((domKey) => ({text: labelFor(domKey), value: domKey}))
        .concat(
            'abcdefghijklmnopqrstuvwxyz'.split('').map((ch) => ({text: ch, value: ch})),
            '0123456789'.split('').map((ch) => ({text: ch, value: ch}))
        );

const keyLabel = (domKey) => KEY_LABELS[domKey] || domKey;

// Clamp a percentage to -100..100 (already scaled to percent). The "+ 0" turns -0 into 0:
// Math.round(-0.2) is -0, which would otherwise reach a reporter block and display as "-0".
const pct = (value) => Math.max(-100, Math.min(100, Math.round(value))) + 0;

// Web Gamepad API axes arrive pre-normalised to -1..1, but real hardware still jitters around
// centre: the pads we tested report up to ~0.08 at rest, which showed up as a permanent 8 on
// the "stick x" reporter and made "when stick x > 0" fire on a stick nobody was touching.
// Snap that band to exactly 0, using the same 12% the evdev backend measures on the reference
// pad (flat 15 of the 127.5 half range), so one physical pad reports the same numbers on
// Windows/macOS as it does on Linux.
//
// Past the dead zone the mapping stays linear: the value is the stick's actual position, not a
// rescaled one, so a threshold like "if x > 50" means half deflection on every platform.
//
// Name note: this one takes the Web Gamepad API's -1..1, while evdev.js has axisFromRaw() for
// the kernel's 0..255 range. Same job, two domains -- the names carry the domain so a reader
// cannot pick the wrong one.
const WEB_AXIS_DEADZONE = 0.12;
const axisFromUnit = (value) => {
    const clamped = Math.max(-1, Math.min(1, Number(value) || 0));
    if (Math.abs(clamped) <= WEB_AXIS_DEADZONE) return 0;
    return pct(clamped * 100);
};

// No default key mapping: buttons post no keyboard events unless mapped.
const DEFAULT_KEY_MAP = {};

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

module.exports = {
    IS_LINUX,
    BTN_NAMES,
    STD_BUTTONS,
    BUTTON_MENU,
    KEY_LABELS,
    buildKeyMenu,
    keyLabel,
    pct,
    axisFromUnit,
    DEFAULT_KEY_MAP,
    BlockType,
    STRING,
    block,
    HAT_X,
    HAT_Y,
    HAT_NAMES
};
