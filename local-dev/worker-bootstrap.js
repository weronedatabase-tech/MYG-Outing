/**
 * Internal Worker Bootstrap for Running the REAL server.js Against Local GAS Simulator
 *
 * Intercepts global.fetch BEFORE requiring ../server.js so that:
 * 1. server.js runs 100% unmodified (identical caching, WebSockets, queues, auth).
 * 2. Every call to Google Apps Script (script.google.com) is handled in-process by
 *    LocalGasSimulator executing the real backend/Code.js against local-drive/.
 * 3. Outbound calls to production script.google.com are strictly blocked.
 */

const path = require('path');
const { LocalGasSimulator } = require('./gas-simulator.js');

const simulator = new LocalGasSimulator();
const originalFetch = typeof global.fetch === 'function' ? global.fetch.bind(global) : null;

global.fetch = async function localSimulatedFetch(url, options = {}) {
    const urlStr = String(url || '');
    if (urlStr.includes('script.google.com')) {
        const method = String(options.method || 'GET').toUpperCase();
        let responseText;
        try {
            if (method === 'POST') {
                responseText = simulator.handlePost(options.body || '{}');
            } else {
                responseText = simulator.handleGet();
            }
        } catch (err) {
            console.error('[LOCAL GAS ERROR]', err);
            responseText = JSON.stringify({ success: false, message: 'Local GAS Error: ' + err.message });
        }

        return {
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
            text: async () => responseText,
            json: async () => JSON.parse(responseText)
        };
    }

    if (originalFetch) {
        return originalFetch(url, options);
    }
    throw new Error(`Unexpected outbound fetch in local mode: ${urlStr}`);
};

// Handle IPC messages from local-server.js (hot reload / cache flush)
process.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'reload-gas') {
        try {
            simulator.reload();
            console.log('[LOCAL WORKER] Reloaded backend/Code.js & cleared GAS ScriptCache');
        } catch (err) {
            console.error('[LOCAL WORKER] Failed to reload backend/Code.js:', err.message);
        }
    } else if (msg.type === 'flush-gas-cache') {
        simulator.flushCache();
        simulator.driveStore.syncIndexWithDisk();
    }
});

// Boot the REAL production server.js on the internal port
require(path.resolve(__dirname, '..', 'server.js'));
