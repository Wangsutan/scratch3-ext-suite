'use strict';

// Block-palette localisation for the Gamepad extension.
//
// Scratch translates its own block text through scratch-l10n, whose catalogue is baked
// into the app bundle when Scratch is built. An extension registered at runtime cannot add
// messages to that catalogue, so the palette text lives here as plain dictionaries and
// gamepad.js builds getInfo() from whichever one the VM's locale selects.
//
// Only the wording is localised. The placeholders ([PLAYER], [BUTTON], [STICK], [KEY]) are the
// same in every locale, and the *values* behind menus and fields never change, so a project
// saved in one language keeps running in another.
//
// Two kinds of label are deliberately left alone:
//   * button prints (A B X Y L R ZL ZR - + HOME L3 R3) name what is moulded on the shell;
//     the same pad is sold with the same prints in every country, so they are not words;
//   * the d-pad does get translated for zh-cn (上/下/左/右): those are words, not prints,
//     and the values stored in a project stay UP/DOWN/LEFT/RIGHT.
//
// Adding a locale means adding a dictionary with exactly the keys `en` has;
// test/l10n.test.js fails on a missing or extra key rather than letting it fall back.

const {keyLabel} = require('./common');
const {ALL} = require('./players');

const STRINGS = {
    en: {
        name: 'Gamepad',
        blocks: {
            whenButtonPressed: 'when [PLAYER] [BUTTON] pressed',
            buttonPressed: '[PLAYER] [BUTTON] pressed?',
            stickX: 'stick [PLAYER] [STICK] x',
            stickY: 'stick [PLAYER] [STICK] y',
            connected: '[PLAYER] gamepad connected?',
            gamepadCount: 'gamepad count',
            mapButtonToKey: 'map [PLAYER] [BUTTON] to key [KEY]',
            unmapButton: 'unmap [PLAYER] [BUTTON]',
            clearKeyMap: 'clear key map',
            keyForButton: 'key mapped to [PLAYER] [BUTTON]',
            keyDown: 'key [KEY] down?'
        },
        // Player menu text. The first entry means "any player" (any-player for the
        // questions, batch-apply for the mapping commands), so it reads "any"; the stored
        // value stays 'all' because projects already saved by 1.6.0 carry it.
        playerAny: 'any player',
        playerLabel: 'Player {n}',
        sticks: {left: 'left', right: 'right'},
        buttons: {UP: 'UP', DOWN: 'DOWN', LEFT: 'LEFT', RIGHT: 'RIGHT'},
        keys: {
            ' ': 'space',
            ArrowUp: 'up arrow',
            ArrowDown: 'down arrow',
            ArrowLeft: 'left arrow',
            ArrowRight: 'right arrow',
            Enter: 'enter'
        }
    },
    // Wording follows Scratch's own Simplified Chinese blocks: "当按下 … 键", a half-width
    // "?" (Scratch does not use "？"), "空格" for space and ↑ ↓ ← → for the arrow keys.
    // "enter" stays untranslated because Scratch's own key menu shows it that way too --
    // there is no Chinese string for it in scratch-l10n to match.
    'zh-cn': {
        name: '游戏手柄',
        blocks: {
            whenButtonPressed: '当按下 [PLAYER] 的 [BUTTON] 键',
            buttonPressed: '[PLAYER] 的 [BUTTON] 按下?',
            stickX: '摇杆 [PLAYER] [STICK] x',
            stickY: '摇杆 [PLAYER] [STICK] y',
            connected: '[PLAYER] 手柄已连接?',
            gamepadCount: '手柄数量',
            mapButtonToKey: '把 [PLAYER] 的 [BUTTON] 映射到 [KEY] 键',
            unmapButton: '取消 [PLAYER] 的 [BUTTON] 的映射',
            clearKeyMap: '清除所有按键映射',
            keyForButton: '[PLAYER] 的 [BUTTON] 映射到的按键',
            keyDown: '按下 [KEY] 键?'
        },
        playerAny: '任一玩家',
        playerLabel: '玩家{n}',
        sticks: {left: '左摇杆', right: '右摇杆'},
        buttons: {UP: '上', DOWN: '下', LEFT: '左', RIGHT: '右'},
        keys: {
            ' ': '空格',
            ArrowUp: '↑',
            ArrowDown: '↓',
            ArrowLeft: '←',
            ArrowRight: '→',
            Enter: 'enter'
        }
    },
    // 繁體中文. Wording follows Scratch's own zh-tw blocks: the passive "… 鍵被按下", the
    // full-width "？", "空白" for space and 向上/向下/向左/向右 for the arrow keys.
    'zh-tw': {
        name: '遊戲手把',
        blocks: {
            whenButtonPressed: '當按下 [PLAYER] 的 [BUTTON] 鍵',
            buttonPressed: '[PLAYER] 的 [BUTTON] 鍵被按下？',
            stickX: '搖桿 [PLAYER] [STICK] x',
            stickY: '搖桿 [PLAYER] [STICK] y',
            connected: '[PLAYER] 手把已連線？',
            gamepadCount: '手把數量',
            mapButtonToKey: '將 [PLAYER] 的 [BUTTON] 對應到 [KEY] 鍵',
            unmapButton: '取消 [PLAYER] 的 [BUTTON] 的對應',
            clearKeyMap: '清除所有按鍵對應',
            keyForButton: '[PLAYER] 的 [BUTTON] 對應到的按鍵',
            keyDown: '[KEY] 鍵被按下？'
        },
        playerAny: '任一玩家',
        playerLabel: '玩家{n}',
        sticks: {left: '左摇杆', right: '右摇杆'},
        buttons: {UP: '上', DOWN: '下', LEFT: '左', RIGHT: '右'},
        keys: {
            ' ': '空白',
            ArrowUp: '向上',
            ArrowDown: '向下',
            ArrowLeft: '向左',
            ArrowRight: '向右',
            Enter: 'enter'
        }
    }
};

// The locale rule lives in i18n-core.js, shared by every pack: Chinese is one language,
// 简体 and 繁體 are two written forms of it, and a zh* tag never falls through to English
// (that would be a statement about who counts as a Chinese reader, not about a missing
// translation).
const {DEFAULT_LOCALE, selectLocale, pickLocale: corePickLocale} = require('./i18n-core');

// Pick the first usable locale out of the hints, in priority order. A hint may be a string
// or a function returning one (preload.js passes the VM's getLocale as a function, so a
// language switch is visible the next time the extension manager calls getInfo). A hint
// that throws is skipped: a broken lookup must not take the palette down with it.
const pickLocale = (hints) => corePickLocale(hints);

// The dictionary for a locale (already resolved strings are accepted as well).
const strings = (locale) => STRINGS[selectLocale(locale)];

// Display text for a key: the localised name of a special key, or the plain character.
// This is *display* text only -- the value posted to Scratch's keyboard device comes from
// common.keyLabel, which always uses Scratch's own English spelling ("space", "up arrow").
const keyText = (locale, domKey) => strings(locale).keys[domKey] || keyLabel(domKey);

// Display text for the player menu: "any" / 1 / 2 / … The first entry covers every player,
// which is why it reads "any" and not "all". The stored values never change
// ('all', '1', …), so the wording is free to differ between languages.
const playerText = (locale, value) => {
    const dict = strings(locale);
    return value === ALL ? dict.playerAny : dict.playerLabel.replace('{n}', String(value));
};

module.exports = {
    STRINGS,
    DEFAULT_LOCALE,
    selectLocale,
    pickLocale,
    strings,
    keyText,
    playerText
};
