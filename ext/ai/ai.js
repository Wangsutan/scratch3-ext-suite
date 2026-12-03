'use strict';

// Scratch 3 "AI" category: send a prompt to a large model and bring the answer back into a block.
//
// Backend shapes follow the owner's llm-client (the .88 project llm-client):
//   * Ollama (LAN)          POST {base}/api/chat          streaming, JSON per line, delta in message.content
//   * OpenAI-compatible     POST {base}/chat/completions  streaming SSE, delta in choices[0].delta.content
// Networking uses Node's http/https (ext/ai-http.js), not the browser -> no CORS limits,
// so both LAN Ollama and the public DeepSeek API work.
//
// Configuration (backend/address/model/key/timeout) lives in ~/ScratchAI.json, so one edit persists; blocks can also change it on the spot.
// "ask AI" is an **async reporter block**: it returns a Promise and the VM waits for it (same idea as the official text2speech).
//
// options.transport — a fake channel injected by tests; when absent the real HTTP client is used.
// options.configPath — config file path ('' means do not persist; used by tests).
// options.fs — a fake fs injected by tests.

const l10n = require('./ai-i18n');
const backends = require('./ai-backends');
const aiHttp = require('./ai-http');

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_HISTORY_CHARS = 12000;

const asText = (value) => (value === undefined || value === null ? '' : String(value));

class AIExtension {
    constructor(runtime, options) {
        this.runtime = runtime;
        this._options = options || {};
        this._transport = this._options.transport || ((request) => aiHttp.postJsonLines(request));
        this._locale = this._options.locale;
        this._configPath = this._options.configPath === undefined ? this._defaultConfigPath() : this._options.configPath;
        this._fs = this._options.fs || null;
        this._config = {
            backend: 'ollama',
            base: '',
            model: '',
            key: '',
            timeoutMs: DEFAULT_TIMEOUT_MS
        };
        this._history = [];
        this._lastAnswer = '';
        this._loadConfig();
        if (typeof window !== 'undefined') window.__scratchAI = this;
    }

    /**
     * Release what this instance holds.
     *
     * The conversation history and the published global both outlive a failed registration
     * otherwise: preload uses window.__scratchAI to decide whether the extension is already
     * live, so leaving it behind would block a retry from registering cleanly. A request that
     * is still in flight is left to finish or time out on its own; the transport owns its
     * socket and the answer is simply dropped.
     */
    dispose() {
        this._history = [];
        this._lastAnswer = '';
        if (typeof window !== 'undefined' && window.__scratchAI === this) {
            delete window.__scratchAI;
        }
    }

    /* ------------------------------------------------------------- config */

    _defaultConfigPath() {
        try {
            const os = require('os');
            const path = require('path');
            return path.join(os.homedir(), 'ScratchAI.json');
        } catch (e) {
            return '';
        }
    }

    _fileSystem() {
        if (this._fs) return this._fs;
        try {
            return require('fs');
        } catch (e) {
            return null;
        }
    }

    _loadConfig() {
        if (!this._configPath) return;
        const fs = this._fileSystem();
        if (!fs) return;
        try {
            if (!fs.existsSync(this._configPath)) return;
            const parsed = JSON.parse(fs.readFileSync(this._configPath, 'utf8'));
            for (const key of ['backend', 'base', 'model', 'key']) {
                if (typeof parsed[key] === 'string') this._config[key] = parsed[key];
            }
            if (Number.isFinite(Number(parsed.timeoutMs)) && Number(parsed.timeoutMs) >= 1000) {
                this._config.timeoutMs = Number(parsed.timeoutMs);
            }
        } catch (e) {
            /* a broken config is treated as unconfigured */
        }
    }

    _saveConfig() {
        if (!this._configPath) return;
        const fs = this._fileSystem();
        if (!fs) return;
        try {
            fs.writeFileSync(this._configPath, JSON.stringify(this._config, null, 1), 'utf8');
        } catch (e) {
            /* if it cannot be written, this session still works */
        }
    }

    /* ------------------------------------------------------------- blocks */

    getInfo() {
        // Note the use of _localeName(): _locale may be a getter, and passing it straight in counts as a non-Chinese tag.
        const L = l10n.strings(this._localeName());
        const colour = {color1: '#3F5C8A', color2: '#354D74', color3: '#2B3F5F'};
        return {
            id: 'ai',
            name: L.name,
            ...colour,
            blocks: [
                {opcode: 'setBackend', blockType: 'command', text: L.blocks.setBackend, arguments: {BACKEND: {type: 'string', menu: 'BACKENDS', defaultValue: 'ollama'}}},
                {opcode: 'setBase', blockType: 'command', text: L.blocks.setBase, arguments: {URL: {type: 'string', defaultValue: 'http://127.0.0.1:11434'}}},
                {opcode: 'setModel', blockType: 'command', text: L.blocks.setModel, arguments: {MODEL: {type: 'string', defaultValue: 'qwen2.5-coder:7b'}}},
                {opcode: 'setKey', blockType: 'command', text: L.blocks.setKey, arguments: {KEY: {type: 'string', defaultValue: ''}}},
                {opcode: 'setTimeout', blockType: 'command', text: L.blocks.setTimeout, arguments: {SECONDS: {type: 'number', defaultValue: 60}}},
                {opcode: 'config', blockType: 'reporter', text: L.blocks.config, arguments: {}},
                '---',
                {opcode: 'ask', blockType: 'reporter', text: L.blocks.ask, arguments: {PROMPT: {type: 'string', defaultValue: L.blocks.defaultPrompt}}},
                {opcode: 'askRemember', blockType: 'reporter', text: L.blocks.askRemember, arguments: {
                    PROMPT: {type: 'string', defaultValue: ''},
                    TURNS: {type: 'number', defaultValue: 3}
                }},
                '---',
                {opcode: 'clear', blockType: 'command', text: L.blocks.clear, arguments: {}},
                {opcode: 'historyCount', blockType: 'reporter', text: L.blocks.historyCount, arguments: {}}
            ],
            menus: {
                BACKENDS: {
                    acceptReporters: false,
                    items: Object.keys(backends.BACKENDS).map((id) => ({
                        text: L.menus.BACKENDS[id],
                        value: id
                    }))
                }
            }
        };
    }

    _localeName() {
        if (typeof this._locale === 'function') {
            try {
                return this._locale();
            } catch (e) {
                return 'en';
            }
        }
        return this._locale || 'en';
    }

    _error(code, params) {
        const table = l10n.errors(this._localeName());
        return l10n.fill(table[code] || table.netError, params);
    }

    setBackend(args) {
        const id = asText(args.BACKEND);
        if (backends.isBackend(id)) this._config.backend = id;
        this._saveConfig();
    }

    setBase(args) {
        this._config.base = asText(args.URL).trim();
        this._saveConfig();
    }

    setModel(args) {
        this._config.model = asText(args.MODEL).trim();
        this._saveConfig();
    }

    setKey(args) {
        this._config.key = asText(args.KEY).trim();
        this._saveConfig();
    }

    setTimeout(args) {
        const seconds = Number(args.SECONDS);
        if (Number.isFinite(seconds) && seconds >= 1) this._config.timeoutMs = Math.round(seconds * 1000);
        this._saveConfig();
    }

    config() {
        const L = l10n.strings(this._localeName());
        const id = backends.BACKENDS[this._config.backend] ? this._config.backend : 'ollama';
        const backend = backends.BACKENDS[id];
        return [
            // Backend name uses the localised menu text instead of the English name
            (L.menus && L.menus.BACKENDS && L.menus.BACKENDS[id]) || backend.name,
            this._config.base || backend.defaultBase,
            this._config.model || L.errors.noModel,
            String(Math.round(this._config.timeoutMs / 1000)) + 's',
            this._config.key ? L.errors.keySet : L.errors.keyUnset
        ].join(' | ');
    }

    clear() {
        this._history = [];
    }

    historyCount() {
        return this._history.length;
    }

    // "ask AI": async reporter block - returns Promise<string>, the answer itself (failures produce the error text).
    ask(args) {
        if (this._hasTurnLimit(args)) {
            const turns = Math.max(0, Math.floor(Number(args.TURNS) || 0));
            const keep = turns * 2;
            if (this._history.length > keep) this._history = this._history.slice(this._history.length - keep);
        }
        return this._ask(asText(args.PROMPT));
    }

    _hasTurnLimit(args) {
        return args && Object.prototype.hasOwnProperty.call(args, 'TURNS');
    }

    _ask(prompt) {
        const question = prompt.trim();
        if (!question) return Promise.resolve(this._error('emptyPrompt'));
        const backendId = backends.isBackend(this._config.backend) ? this._config.backend : 'ollama';
        const backend = backends.BACKENDS[backendId];
        const base = this._config.base || backend.defaultBase;
        const model = this._config.model;
        if (!model) return Promise.resolve(this._error('notConfigured'));
        if (backend.needsKey && !this._config.key) {
            // Slight special case: Ollama needs no key; an OpenAI-compatible endpoint without a key fails straight away.
            return Promise.resolve(this._error('noKey'));
        }

        const messages = this._history.concat([{role: 'user', content: question}]);
        const request = {
            url: backends.chatUrl(backendId, base),
            headers: backends.headersFor(backendId, this._config.key),
            body: JSON.stringify(backends.buildBody(backendId, model, messages)),
            timeoutMs: this._config.timeoutMs,
            onLine: (line) => backends.parseLine(backendId, line)
        };

        return Promise.resolve(this._transport(request)).then(
            (result) => this._finish(result, backendId, base, question),
            (err) => this._error('netError', {URL: base, DETAIL: String((err && err.message) || err)})
        );
    }

    _finish(result, backendId, base, question) {
        const seconds = Math.round(this._config.timeoutMs / 1000);
        if (!result || result.ok === false) {
            const code = result && result.text ? String(result.text) : 'net-error';
            if (code === 'timeout') return this._error('timeout', {SECONDS: seconds});
            if (code === 'bad-url') return this._error('badUrl', {});
            if (code === 'no-node-http') return this._error('noTransport', {});
            if (code === 'too-large') return this._error('tooLarge', {});
            if (/^http-\d+$/.test(code)) return this._error('httpError', {STATUS: code.slice(5)});
            return this._error('netError', {URL: base, DETAIL: code});
        }
        const answer = String(result.answer || '').trim();
        this._lastAnswer = answer;
        if (answer) {
            this._history.push({role: 'user', content: question});
            this._history.push({role: 'assistant', content: answer});
            this._trimHistory();
        }
        return answer;
    }

    _trimHistory() {
        let size = this._history.reduce((sum, item) => sum + item.content.length, 0);
        while (size > MAX_HISTORY_CHARS && this._history.length > 2) {
            const dropped = this._history.splice(0, 2);
            size -= dropped.reduce((sum, item) => sum + item.content.length, 0);
        }
    }
}

module.exports = AIExtension;
module.exports.backends = backends;
