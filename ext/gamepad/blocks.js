'use strict';

// The block palette, in the language Scratch is currently running in.
//
// Kept apart from gamepad.js so the palette is one declarative table: adding a block or
// renaming a menu item never means touching the input plumbing. The extension manager calls
// this again after a language change (refreshBlocks), which is why the locale is passed in
// rather than cached.

const {BUTTON_MENU, buildKeyMenu, BlockType, block, STRING} = require('./common');
const {MAX_PLAYERS, ALL} = require('./players');

const {BOOLEAN, COMMAND, HAT, REPORTER} = BlockType;

// The PLAYER menu always offers "all" plus one entry per slot. It does not shrink to the
// number of pads: Scratch 3.32.1 cannot rebuild a block's dropdown while it runs (measured,
// docs/multi-gamepad-verification-20261203.md), so the count is reported by the pad-count block instead.
const PLAYER_VALUES = [ALL].concat(
    Array.from({length: MAX_PLAYERS}, (unused, i) => String(i + 1))
);

/**
 * @param {object} L - the dictionary for the current locale (l10n.strings)
 * @returns {object} the getInfo() payload
 */
function palette(L) {
    const player = {type: STRING, menu: 'PLAYERS', defaultValue: ALL};
    // The stick reporters take a concrete player only: "any player" there means "the one whose
    // stick is furthest out", which two teachers in a row read as "add them up" -- the label
    // cannot carry the rule, so the option is not offered (owner decision, 2026-11-30).
    const onePlayer = {type: STRING, menu: 'PLAYERS_ONLY', defaultValue: '1'};
    const button = {type: STRING, menu: 'BUTTONS', defaultValue: 'A'};
    const stick = {type: STRING, menu: 'STICKS', defaultValue: 'left'};
    const key = {type: STRING, menu: 'KEYS', defaultValue: ' '};
    // Menu items are {text, value} pairs: the text is what the block shows, the value is
    // what the block stores, so a project made in English keeps its values in Chinese.
    // Button prints (A, B, ZL, ...) have no entry and show as they are.
    const playerMenu = PLAYER_VALUES.map((value) => ({
        text: value === ALL ? L.playerAny : L.playerLabel.replace('{n}', value),
        value
    }));
    // Without the "any player" entry: the same labels, minus the first one.
    const onePlayerMenu = playerMenu.filter((item) => item.value !== ALL);
    const buttonMenu = BUTTON_MENU.map((name) => ({text: L.buttons[name] || name, value: name}));
    const stickMenu = ['left', 'right'].map((side) => ({text: L.sticks[side], value: side}));
    return {
        id: 'gamepad',
        name: L.name,
        color1: '#6E5BD6',
        color2: '#5B4ABF',
        color3: '#4A3BA6',
        blocks: [
            block('whenButtonPressed', HAT, L.blocks.whenButtonPressed, {
                PLAYER: player,
                BUTTON: button
            }),
            block('buttonPressed', BOOLEAN, L.blocks.buttonPressed, {
                PLAYER: player,
                BUTTON: button
            }),
            block('stickX', REPORTER, L.blocks.stickX, {PLAYER: onePlayer, STICK: stick}),
            block('stickY', REPORTER, L.blocks.stickY, {PLAYER: onePlayer, STICK: stick}),
            block('connected', BOOLEAN, L.blocks.connected, {PLAYER: player}),
            block('gamepadCount', REPORTER, L.blocks.gamepadCount),
            '---',
            block('mapButtonToKey', COMMAND, L.blocks.mapButtonToKey, {
                PLAYER: player,
                BUTTON: button,
                KEY: key
            }),
            block('unmapButton', COMMAND, L.blocks.unmapButton, {PLAYER: player, BUTTON: button}),
            block('clearKeyMap', COMMAND, L.blocks.clearKeyMap),
            block('keyForButton', REPORTER, L.blocks.keyForButton, {
                PLAYER: player,
                BUTTON: button
            }),
            block('keyDown', BOOLEAN, L.blocks.keyDown, {KEY: key})
        ],
        menus: {
            PLAYERS: {items: playerMenu, acceptReporters: false},
            PLAYERS_ONLY: {items: onePlayerMenu, acceptReporters: false},
            BUTTONS: {items: buttonMenu},
            STICKS: {items: stickMenu, acceptReporters: false},
            KEYS: {items: buildKeyMenu((domKey) => L.keys[domKey]), acceptReporters: false}
        }
    };
}

module.exports = {palette, PLAYER_VALUES};
