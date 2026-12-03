'use strict';

// 文案：和函数扩展同一条语言规矩 —— 中文是一个语言，简体/繁体只是书写形式；
// 任何 zh* 标签都拿到中文，绝不回落英文。

const STRINGS = {
    en: {
        name: 'AI',
        menus: {BACKENDS: {ollama: 'Ollama (LAN)', openai: 'OpenAI compatible'}},
        blocks: {
            setBackend: 'set AI backend to [BACKEND]',
            setBase: 'set AI address to [URL]',
            setModel: 'set AI model to [MODEL]',
            setKey: 'set AI key to [KEY]',
            setTimeout: 'set AI timeout to [SECONDS] seconds',
            ask: 'ask AI [PROMPT]',
            askRemember: 'ask AI [PROMPT] and remember [TURNS] turns',
            clear: 'forget the AI conversation',
            historyCount: 'AI conversation length',
            config: 'AI settings',
            defaultPrompt: 'introduce yourself in one sentence'
        },
        errors: {
            emptyPrompt: '✗ the prompt is empty',
            notConfigured: '✗ set the AI address and model first',
            noKey: '✗ this backend needs a key',
            timeout: '✗ the AI did not answer within {SECONDS} s',
            netError: '✗ cannot reach {URL} ({DETAIL})',
            httpError: '✗ the AI answered HTTP {STATUS}',
            tooLarge: '✗ the answer is too large',
            noTransport: '✗ no network transport in this build',
            badUrl: '✗ the AI address is not a valid http(s) URL',
            noModel: '—',
            keySet: 'key ✓',
            keyUnset: 'key -'
        }
    },
    'zh-cn': {
        name: 'AI',
        menus: {BACKENDS: {ollama: 'Ollama（局域网）', openai: 'OpenAI 兼容'}},
        blocks: {
            setBackend: '把 AI 后端设为 [BACKEND]',
            setBase: '把 AI 地址设为 [URL]',
            setModel: '把 AI 模型设为 [MODEL]',
            setKey: '把 AI 密钥设为 [KEY]',
            setTimeout: '把 AI 超时设为 [SECONDS] 秒',
            ask: '问 AI [PROMPT]',
            askRemember: '问 AI [PROMPT]，记得最近 [TURNS] 轮',
            clear: '清空 AI 对话',
            historyCount: 'AI 对话条数',
            config: 'AI 设置',
            defaultPrompt: '用一句话介绍你自己'
        },
        errors: {
            emptyPrompt: '✗ 提示词是空的',
            notConfigured: '✗ 先设置 AI 地址和模型',
            noKey: '✗ 这个后端需要密钥',
            timeout: '✗ AI 在 {SECONDS} 秒内没有回答',
            netError: '✗ 连不上 {URL}（{DETAIL}）',
            httpError: '✗ AI 返回了 HTTP {STATUS}',
            tooLarge: '✗ 回答太长',
            noTransport: '✗ 这个版本没有网络通道',
            badUrl: '✗ AI 地址不是合法的 http(s) 地址',
            noModel: '—',
            keySet: '密钥 ✓',
            keyUnset: '密钥 -'
        }
    },
    'zh-tw': {
        name: 'AI',
        menus: {BACKENDS: {ollama: 'Ollama（區域網路）', openai: 'OpenAI 相容'}},
        blocks: {
            setBackend: '把 AI 後端設為 [BACKEND]',
            setBase: '把 AI 位址設為 [URL]',
            setModel: '把 AI 模型設為 [MODEL]',
            setKey: '把 AI 金鑰設為 [KEY]',
            setTimeout: '把 AI 逾時設為 [SECONDS] 秒',
            ask: '問 AI [PROMPT]',
            askRemember: '問 AI [PROMPT]，記得最近 [TURNS] 輪',
            clear: '清空 AI 對話',
            historyCount: 'AI 對話條數',
            config: 'AI 設定',
            defaultPrompt: '用一句話介紹你自己'
        },
        errors: {
            emptyPrompt: '✗ 提示詞是空的',
            notConfigured: '✗ 先設定 AI 位址和模型',
            noKey: '✗ 這個後端需要金鑰',
            timeout: '✗ AI 在 {SECONDS} 秒內沒有回答',
            netError: '✗ 連不上 {URL}（{DETAIL}）',
            httpError: '✗ AI 回傳了 HTTP {STATUS}',
            tooLarge: '✗ 回答太長',
            noTransport: '✗ 這個版本沒有網路通道',
            badUrl: '✗ AI 位址不是合法的 http(s) 位址',
            noModel: '—',
            keySet: '金鑰 ✓',
            keyUnset: '金鑰 -'
        }
    }
};

const LOCALE_TAGS = {en: 'en', 'zh-cn': 'zh-cn', 'zh-tw': 'zh-tw'};
// The locale rule lives in i18n-core.js, shared by every pack: any zh* tag lands on one of
// the two Chinese tables (hant / Hong Kong / Macau -> traditional, Cantonese included in the
// simplified bucket), and a Chinese tag never falls through to English.
const {selectLocale} = require('./i18n-core');

const pick = (locale) => selectLocale(locale);

const strings = (locale) => STRINGS[pick(locale)];
const errors = (locale) => STRINGS[pick(locale)].errors;
const fill = (template, params) =>
    String(template).replace(/\{([A-Z_]+)\}/g, (whole, key) =>
        params && params[key] !== undefined ? String(params[key]) : ''
    );

module.exports = {STRINGS, LOCALE_TAGS, pick, strings, errors, fill};
