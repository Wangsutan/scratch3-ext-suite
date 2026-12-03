'use strict';

// Minimal streaming HTTP client: Node's http / https directly, never through the browser — so LAN Ollama and
// public APIs are both unaffected by CORS (Scratch desktop serves the page from file://, where fetch to the
// open internet is usually blocked).
// It only does what this project needs: POST a JSON body, call back per line, return when the stream ends;
// timeouts, byte caps and errors all normalise to {ok:false, text} — callers only care whether there is an answer.

const DEFAULT_TIMEOUT_MS = 60000;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ANSWER = 20000;

const loadModule = (name) => {
    try {
        return require(name);
    } catch (e) {
        return null;
    }
};

/**
 * @param {object} options
 * @param {string} options.url full address
 * @param {object} options.headers
 * @param {string} options.body already-serialised JSON
 * @param {number} [options.timeoutMs]
 * @param {(line: string) => string} [options.onLine] per-line round trip: returns the delta text
 * @returns {Promise<{ok: true, answer: string, deltas: number} | {ok: false, text: string}>}
 */
function postJsonLines(options) {
    const http = loadModule('http');
    const https = loadModule('https');
    const {URL} = loadModule('url') || {};
    if (!http || !https || !URL) {
        return Promise.resolve({ok: false, text: 'no-node-http'});
    }
    let parsedUrl;
    try {
        parsedUrl = new URL(options.url);
    } catch (e) {
        return Promise.resolve({ok: false, text: 'bad-url'});
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        return Promise.resolve({ok: false, text: 'bad-url'});
    }
    const transport = parsedUrl.protocol === 'https:' ? https : http;
    const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;

    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const req = transport.request(
            {
                protocol: parsedUrl.protocol,
                hostname: parsedUrl.hostname,
                port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
                path: parsedUrl.pathname + (parsedUrl.search || ''),
                method: 'POST',
                headers: Object.assign({'Content-Length': Buffer.byteLength(options.body)}, options.headers || {})
            },
            (res) => {
                const status = res.statusCode || 0;
                let answer = '';
                let deltas = 0;
                let buffered = '';
                let size = 0;
                res.setEncoding('utf8');
                res.on('data', (chunk) => {
                    size += Buffer.byteLength(chunk);
                    if (size > MAX_BYTES) {
                        req.destroy();
                        finish({ok: false, text: 'too-large'});
                        return;
                    }
                    buffered += chunk;
                    let index = buffered.indexOf('\n');
                    while (index >= 0) {
                        const line = buffered.slice(0, index);
                        buffered = buffered.slice(index + 1);
                        if (line.trim()) {
                            let delta = '';
                            try {
                                delta = options.onLine ? options.onLine(line) : '';
                            } catch (e) {
                                delta = '';
                            }
                            if (delta) {
                                deltas += 1;
                                if (answer.length < MAX_ANSWER) answer += delta;
                            }
                        }
                        index = buffered.indexOf('\n');
                    }
                });
                res.on('end', () => {
                    if (buffered.trim() && options.onLine) {
                        let delta = '';
                        try {
                            delta = options.onLine(buffered) || '';
                        } catch (e) {
                            delta = '';
                        }
                        if (delta) {
                            deltas += 1;
                            if (answer.length < MAX_ANSWER) answer += delta;
                        }
                    }
                    if (status < 200 || status >= 300) {
                        finish({ok: false, text: 'http-' + status, status, answer});
                        return;
                    }
                    finish({ok: true, answer, deltas});
                });
                res.on('error', () => finish({ok: false, text: 'response-error', status}));
            }
        );
        req.setTimeout(timeoutMs, () => {
            req.destroy();
            finish({ok: false, text: 'timeout'});
        });
        req.on('error', (err) => finish({ok: false, text: 'net-error: ' + String((err && err.message) || err)}));
        req.write(options.body);
        req.end();
    });
}

module.exports = {postJsonLines, DEFAULT_TIMEOUT_MS, MAX_ANSWER};
