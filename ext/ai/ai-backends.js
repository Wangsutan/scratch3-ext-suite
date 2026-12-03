'use strict';

// Backend descriptions and protocol parsing, shaped after the owner's llm-client (the .88 project llm-client):
//   * Ollama (LAN): POST {base}/api/chat, streaming with one JSON object per line, the delta in message.content
//   * OpenAI-compatible (DeepSeek etc.): POST {base}/chat/completions, SSE, lines start with "data: ",
//     the delta in choices[0].delta.content, terminated by [DONE]
// Both are called with stream: true — only the final complete answer is needed, but streaming lets the
// timeout be judged per line, and it matches the behaviour of the owner's ESP32 client.

const BACKENDS = {
    ollama: {
        id: 'ollama',
        name: 'Ollama',
        defaultBase: 'http://127.0.0.1:11434',
        chatPath: 'api/chat',
        needsKey: false,
        authHeader: null
    },
    openai: {
        id: 'openai',
        name: 'OpenAI',
        defaultBase: 'https://api.deepseek.com/v1',
        chatPath: 'chat/completions',
        needsKey: true,
        authHeader: 'Authorization'
    }
};

const isBackend = (id) => Object.prototype.hasOwnProperty.call(BACKENDS, id);

// Join base and path (base may or may not end with a slash, and may itself be a full URL).
const chatUrl = (backendId, base) => {
    const backend = BACKENDS[backendId] || BACKENDS.ollama;
    const root = String(base || backend.defaultBase).replace(/\/+$/, '');
    return root + '/' + backend.chatPath;
};

// Request body: model + messages (history + this turn) + stream.
const buildBody = (backendId, model, messages) => {
    const backend = BACKENDS[backendId] || BACKENDS.ollama;
    const body = {
        model: String(model || ''),
        messages: messages.map((item) => ({role: item.role, content: item.content})),
        stream: true
    };
    if (backend.id === 'openai') body.stream_options = {include_usage: false};
    return body;
};

const headersFor = (backendId, apiKey) => {
    const backend = BACKENDS[backendId] || BACKENDS.ollama;
    const headers = {'Content-Type': 'application/json'};
    if (backend.needsKey && backend.authHeader) {
        headers[backend.authHeader] = 'Bearer ' + String(apiKey || '');
    }
    return headers;
};

// One line -> delta text; an empty string when there is no delta. Lines may carry \r\n; the caller trims.
const parseLine = (backendId, line) => {
    const backend = BACKENDS[backendId] || BACKENDS.ollama;
    const text = String(line || '').trim();
    if (!text) return '';
    if (backend.id === 'ollama') {
        // Every Ollama line is complete JSON; the last line has done:true and no content.
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch (e) {
            return '';
        }
        if (parsed && parsed.error) throw new Error(String(parsed.error));
        const content = parsed && parsed.message && parsed.message.content;
        return typeof content === 'string' ? content : '';
    }
    // OpenAI-compatible: SSE
    if (text.slice(0, 5) !== 'data:') return '';
    const payload = text.slice(5).trim();
    if (!payload || payload === '[DONE]') return '';
    let parsed;
    try {
        parsed = JSON.parse(payload);
    } catch (e) {
        return '';
    }
    if (parsed && parsed.error) throw new Error(String(parsed.error.message || parsed.error));
    const choice = parsed && parsed.choices && parsed.choices[0];
    const content = choice && choice.delta && choice.delta.content;
    return typeof content === 'string' ? content : '';
};

module.exports = {BACKENDS, isBackend, chatUrl, buildBody, headersFor, parseLine};
