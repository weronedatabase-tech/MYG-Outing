/**
 * Local Preview Server for MINDS MYG Outings Organiser
 *
 * Features:
 * - Runs the REAL server.js (API, WebSockets, Cache, FIFO queue) backed by the
 *   REAL backend/Code.js running locally against local-drive/ (Drive & Sheets copies).
 * - Guarantees ZERO production GAS/Drive calls (neutralizes GAS URLs in browser config).
 * - Disables Service Worker & HTTP caching so frontend/HTML edits appear immediately.
 * - Live-reloads open browser tabs on HTML/CSS/JS edits, hot-reloads backend/Code.js,
 *   and auto-restarts server.js on server edits.
 * - Built-in Local Google Drive & Google Sheets Web Inspector at /local-drive/
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const { fork } = require('child_process');
const express = require('express');
const compression = require('compression');
const { seedLocalDrive } = require('./seed-drive.js');
const {
    LocalDriveStore,
    DRIVE_FILES_ROOT,
    MIME_SHEETS,
    cellDisplayValue,
    displayNameFromFilename
} = require('./drive-store.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const INTERNAL_PORT = Number(process.env.LOCAL_INTERNAL_PORT) || (PORT + 100);
const PREVIEW_ORIGIN = `http://localhost:${PORT}`;

const ALLOWED_HTML_FILES = new Set([
    'index.html',
    'volunteer.html',
    'tracker.html',
    'admin.html',
    'pairing.html',
    'grouping.html',
    'settings.html'
]);

const ALLOWED_STATIC_ROOT_FILES = new Set([
    ...ALLOWED_HTML_FILES,
    'manifest.json'
]);

// Ensure local-drive/ exists before booting
const seedResult = seedLocalDrive({ force: false });
if (seedResult.seeded) {
    console.log(`[LOCAL DRIVE] Initialized local Google Drive & Sheets at ${seedResult.driveRoot}`);
}

const driveStore = new LocalDriveStore();

// =========================================================
// CHILD WORKER (REAL server.js + LOCAL GAS SIMULATOR)
// =========================================================
let workerProc = null;
let isShuttingDown = false;
let workerReady = false;

function waitForWorkerHealth(timeoutMs = 10000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
        const check = () => {
            const req = http.get({ hostname: '127.0.0.1', port: INTERNAL_PORT, path: '/api/health', timeout: 1000 }, (res) => {
                res.resume();
                if (res.statusCode === 200) {
                    workerReady = true;
                    return resolve();
                }
                retry();
            });
            req.on('error', retry);
            req.on('timeout', () => { req.destroy(); retry(); });
        };
        const retry = () => {
            if (Date.now() - start > timeoutMs) {
                return reject(new Error('Timed out waiting for internal server.js worker'));
            }
            setTimeout(check, 150);
        };
        check();
    });
}

function startWorker() {
    workerReady = false;
    const child = fork(path.join(__dirname, 'worker-bootstrap.js'), [], {
        cwd: ROOT_DIR,
        env: {
            ...process.env,
            PORT: String(INTERNAL_PORT),
            LOCAL_PREVIEW_ORIGIN: PREVIEW_ORIGIN
        },
        stdio: 'inherit'
    });

    child.on('exit', (code, signal) => {
        if (workerProc === child) {
            workerProc = null;
            workerReady = false;
        }
        if (!isShuttingDown && signal !== 'SIGTERM') {
            console.warn(`[LOCAL PREVIEW] Worker exited (code=${code}, signal=${signal}). Restarting in 1s...`);
            setTimeout(() => {
                if (!isShuttingDown && !workerProc) startWorker();
            }, 1000);
        }
    });

    workerProc = child;
    return child;
}

async function restartWorker() {
    const old = workerProc;
    workerProc = null;
    workerReady = false;
    if (old && !old.killed) {
        await new Promise((resolve) => {
            const timer = setTimeout(() => {
                try { old.kill('SIGKILL'); } catch (e) {}
                resolve();
            }, 3000);
            old.once('exit', () => {
                clearTimeout(timer);
                resolve();
            });
            try { old.kill('SIGTERM'); } catch (e) { clearTimeout(timer); resolve(); }
        });
    }
    startWorker();
    await waitForWorkerHealth();
}

function triggerWorkerCacheFlush() {
    return new Promise((resolve) => {
        const body = JSON.stringify({ action: 'forceBackendRefresh', data: {} });
        const req = http.request({
            hostname: '127.0.0.1',
            port: INTERNAL_PORT,
            path: '/api',
            method: 'POST',
            headers: {
                'Content-Type': 'text/plain;charset=utf-8',
                'Content-Length': Buffer.byteLength(body)
            }
        }, (res) => {
            res.resume();
            res.on('end', resolve);
        });
        req.on('error', resolve);
        req.write(body);
        req.end();
    });
}

// =========================================================
// LIVE RELOAD SSE HUB
// =========================================================
const sseClients = new Set();

function broadcastLocalEvent(eventName, payload = {}) {
    const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
        try {
            res.write(data);
        } catch (e) {
            sseClients.delete(res);
        }
    }
}

// =========================================================
// HTML INJECTION: SLIM LOCAL PREVIEW BAR + LIVE RELOAD
// =========================================================
const LOCAL_DEV_SNIPPET = `
<!-- Local Preview Mode Helper (injected in memory only; source HTML untouched) -->
<div id="mygLocalDevBar" style="position:fixed;bottom:10px;right:10px;z-index:99999;display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:9999px;background:rgba(17,24,39,0.92);color:#f9fafb;font-family:system-ui,-apple-system,sans-serif;font-size:11px;font-weight:700;border:1px solid rgba(250,204,21,0.55);box-shadow:0 6px 20px rgba(0,0,0,0.35);backdrop-filter:blur(6px);">
  <span style="width:7px;height:7px;border-radius:9999px;background:#facc15;display:inline-block;"></span>
  <span style="color:#fde047;letter-spacing:0.03em;">LOCAL SIM</span>
  <a href="/local-drive" target="_blank" rel="noopener" style="color:#93c5fd;text-decoration:none;padding:2px 6px;border-radius:6px;background:rgba(59,130,246,0.18);">Drive &amp; Sheets</a>
  <button type="button" id="mygLocalResetBtn" style="color:#fca5a5;background:rgba(239,68,68,0.18);border:none;border-radius:6px;padding:2px 6px;font-size:11px;font-weight:700;cursor:pointer;" title="Reset local Drive & Sheets to clean seed data">Reset</button>
  <button type="button" onclick="document.getElementById('mygLocalDevBar').style.display='none'" style="color:#9ca3af;background:transparent;border:none;cursor:pointer;font-size:12px;line-height:1;padding:0 2px;" title="Hide bar">&times;</button>
</div>
<script>
(function() {
  var btn = document.getElementById('mygLocalResetBtn');
  if (btn) {
    btn.addEventListener('click', function() {
      if (!confirm('Reset all local Google Drive folders & Sheets back to clean seed data?')) return;
      btn.disabled = true;
      btn.textContent = 'Resetting...';
      fetch('/__local/reset-drive', { method: 'POST' })
        .then(function(r) { return r.json(); })
        .then(function() {
          try { localStorage.removeItem('myg_sheetList'); } catch(e) {}
          window.location.reload();
        })
        .catch(function() { btn.disabled = false; btn.textContent = 'Reset'; });
    });
  }
  if (typeof EventSource !== 'undefined') {
    var es = new EventSource('/__local/events');
    es.addEventListener('reload', function(ev) {
      try {
        var info = JSON.parse(ev.data || '{}');
        console.log('[LOCAL PREVIEW] Change detected:', info.file || 'files', '— reloading...');
      } catch(e) {}
      window.location.reload();
    });
    es.addEventListener('backend-reloaded', function(ev) {
      console.log('[LOCAL PREVIEW] backend/Code.js hot-reloaded — reloading view...');
      window.location.reload();
    });
  }
})();
</script>
`;

// =========================================================
// EXPRESS APP (LOCAL PREVIEW + DRIVE/SHEETS VIEWER + PROXY)
// =========================================================
const app = express();

// Never cache anything in local preview mode
app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
});

// Match production compression on local static assets & HTML (skip SSE & already-compressed proxied /api)
app.use(compression({
    threshold: 512,
    filter: (req, res) => {
        if (req.path === '/__local/events' || req.path === '/api' || req.path.startsWith('/api/')) {
            return false;
        }
        return compression.filter(req, res);
    }
}));

// Live-reload SSE endpoint
app.get('/__local/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    res.write('event: connected\ndata: {"ok":true}\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
});

// Reset local Drive & Sheets endpoint
app.post('/__local/reset-drive', async (req, res) => {
    try {
        const result = seedLocalDrive({ force: true });
        driveStore.syncIndexWithDisk();
        if (workerProc && workerProc.connected) {
            workerProc.send({ type: 'flush-gas-cache' });
        }
        await triggerWorkerCacheFlush();
        broadcastLocalEvent('reload', { file: 'local-drive (reset)' });
        res.json({ success: true, ...result });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// Proxy /api and /api/* directly to internal real server.js
function proxyToInternalServer(req, res) {
    const proxyReq = http.request({
        hostname: '127.0.0.1',
        port: INTERNAL_PORT,
        path: req.originalUrl,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${INTERNAL_PORT}` }
    }, (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
    });

    proxyReq.on('error', (err) => {
        console.error('[LOCAL PROXY ERROR]', err.message);
        if (!res.headersSent) {
            res.status(502).json({ success: false, message: 'Internal server worker restarting, please retry.' });
        }
    });

    req.pipe(proxyReq, { end: true });
}

app.all('/api', proxyToInternalServer);
app.all('/api/*', proxyToInternalServer);

// Local-safe /backend/config.js override (NEVER allows direct browser failover to production GAS)
app.get('/backend/config.js', (req, res) => {
    let raw = fs.readFileSync(path.join(ROOT_DIR, 'backend', 'config.js'), 'utf8');
    // Neutralize external GAS URLs in browser copy so browser can never hit production GAS directly
    raw = raw
        .replace(/const\s+API_URL\s*=.*?;/g, "const API_URL = ''; // Disabled in Local Preview (uses local server /api)")
        .replace(/const\s+GAS_BACKEND_URL\s*=.*?;/g, "const GAS_BACKEND_URL = ''; // Disabled in Local Preview")
        .replace(/const\s+REALTIME_SERVER_URL\s*=.*?;/g, "const REALTIME_SERVER_URL = ''; // Auto-detects localhost origin");
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(raw);
});

// No-cache dev Service Worker (clears any old PWA caches so local edits show immediately)
app.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.send(`// Local Preview Mode: bypasses PWA caching so every edit reloads immediately
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => Promise.all(names.map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', () => {});
`);
});

// =========================================================
// LOCAL GOOGLE DRIVE & SHEETS WEB INSPECTOR (/local-drive/*)
// =========================================================
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function renderLocalDriveShell(title, bodyHtml) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>${escapeHtml(title)} — Local Drive Simulator</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #e2e8f0; }
  header { position: sticky; top: 0; z-index: 20; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 20px; background: #1e293b; border-bottom: 1px solid #334155; }
  header h1 { margin: 0; font-size: 16px; display: flex; align-items: center; gap: 8px; }
  .pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #facc15; color: #111827; font-weight: 800; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 8px; font-size: 12px; font-weight: 700; text-decoration: none; border: 1px solid #475569; background: #334155; color: #f8fafc; cursor: pointer; }
  .btn:hover { background: #475569; }
  .btn-primary { background: #2563eb; border-color: #3b82f6; }
  .btn-primary:hover { background: #1d4ed8; }
  .btn-danger { background: #991b1b; border-color: #dc2626; }
  .btn-danger:hover { background: #b91c1c; }
  main { max-width: 1400px; margin: 0 auto; padding: 20px; }
  .crumbs { display: flex; gap: 6px; align-items: center; font-size: 13px; color: #94a3b8; margin-bottom: 16px; flex-wrap: wrap; }
  .crumbs a { color: #60a5fa; text-decoration: none; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; overflow: hidden; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 8px 12px; border-bottom: 1px solid #334155; text-align: left; white-space: nowrap; }
  th { background: #0f172a; color: #94a3b8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; position: sticky; top: 0; }
  tr:hover td { background: rgba(51, 65, 85, 0.45); }
  a.item-link { color: #f8fafc; text-decoration: none; font-weight: 600; }
  a.item-link:hover { color: #60a5fa; text-decoration: underline; }
  .tabs { display: flex; gap: 6px; padding: 10px 14px; background: #0f172a; border-bottom: 1px solid #334155; overflow-x: auto; }
  .tab { padding: 6px 12px; border-radius: 8px; font-size: 12px; font-weight: 700; text-decoration: none; color: #cbd5e1; background: #1e293b; border: 1px solid #334155; white-space: nowrap; }
  .tab.active { background: #16a34a; border-color: #22c55e; color: #fff; }
  .sheet-wrap { overflow: auto; max-height: 72vh; }
  .sheet-grid td, .sheet-grid th { border-right: 1px solid #334155; max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
  .row-num { color: #64748b; background: #0f172a; text-align: right; font-variant-numeric: tabular-nums; width: 42px; }
  .bool-true { color: #4ade80; font-weight: 800; }
  .bool-false { color: #64748b; }
  .meta-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; font-size: 12px; color: #94a3b8; flex-wrap: wrap; }
  code { background: #0f172a; padding: 2px 6px; border-radius: 5px; color: #fde047; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1><span class="pill">LOCAL DRIVE</span> ${escapeHtml(title)}</h1>
  <div class="actions">
    <a class="btn btn-primary" href="/">Open MYG App</a>
    <a class="btn" href="/local-drive">Drive Root</a>
    <button class="btn" onclick="location.reload()">Refresh</button>
    <button class="btn btn-danger" onclick="resetDrive()">Reset Seed Data</button>
  </div>
</header>
<main>${bodyHtml}</main>
<script>
function resetDrive() {
  if (!confirm('Reset all local Drive folders & Sheets back to clean seed data?')) return;
  fetch('/__local/reset-drive', { method: 'POST' })
    .then(r => r.json())
    .then(() => location.href = '/local-drive');
}
</script>
</body>
</html>`;
}

function renderFolderPage(folderId, res) {
    driveStore.syncIndexWithDisk();
    const rec = driveStore.resolveEntryById(folderId || 'LOCAL_ROOT_FOLDER');
    if (!rec || rec.type !== 'folder') {
        return res.status(404).send(renderLocalDriveShell('Not Found', '<p>Local Drive folder not found.</p>'));
    }
    const absDir = driveStore.getAbsPath(rec.relPath);
    const entries = fs.readdirSync(absDir, { withFileTypes: true })
        .filter(e => !e.name.startsWith('.'))
        .sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : (a.isDirectory() ? -1 : 1)));

    // Breadcrumbs
    const parts = rec.relPath ? rec.relPath.split('/') : [];
    const crumbs = [`<a href="/local-drive">MYG-Outing-Drive</a>`];
    let acc = '';
    parts.forEach((p, idx) => {
        acc = acc ? `${acc}/${p}` : p;
        const cRec = driveStore.getEntryByRelPath(acc);
        if (idx === parts.length - 1 || !cRec) {
            crumbs.push(`<span>/</span><span>${escapeHtml(p)}</span>`);
        } else {
            crumbs.push(`<span>/</span><a href="/local-drive/folders/${encodeURIComponent(cRec.id)}">${escapeHtml(p)}</a>`);
        }
    });

    const rowsHtml = entries.map(entry => {
        const childRel = rec.relPath ? `${rec.relPath}/${entry.name}` : entry.name;
        const childRec = driveStore.getEntryByRelPath(childRel);
        if (!childRec) return '';
        const stat = fs.statSync(path.join(absDir, entry.name));
        const isDir = entry.isDirectory();
        const isSheet = childRec.mimeType === MIME_SHEETS;
        const icon = isDir ? '📁' : (isSheet ? '📊' : (entry.name.endsWith('.png') ? '🖼️' : '📄'));
        const href = isDir
            ? `/local-drive/folders/${encodeURIComponent(childRec.id)}`
            : (isSheet
                ? `/local-drive/spreadsheets/d/${encodeURIComponent(childRec.id)}/edit`
                : `/local-drive/files/${encodeURIComponent(childRec.id)}`);
        const label = displayNameFromFilename(entry.name, childRec.mimeType);
        const typeLabel = isDir ? 'Folder' : (isSheet ? 'Google Sheet (Local JSON)' : childRec.mimeType);
        const sizeStr = isDir ? '—' : `${(stat.size / 1024).toFixed(1)} KB`;
        return `<tr>
            <td>${icon} <a class="item-link" href="${href}">${escapeHtml(label)}</a></td>
            <td>${escapeHtml(typeLabel)}</td>
            <td>${sizeStr}</td>
            <td>${escapeHtml(stat.mtime.toLocaleString())}</td>
            <td><code>${escapeHtml(childRec.id)}</code></td>
        </tr>`;
    }).join('');

    const props = driveStore.readProperties();
    const html = `
        <div class="crumbs">${crumbs.join(' ')}</div>
        <div class="meta-bar">
            <div>Disk path: <code>${escapeHtml(absDir)}</code></div>
            <div>Simulated Admin Password: <code>${escapeHtml(props.Admin || '(unset)')}</code></div>
        </div>
        <div class="card">
            <table>
                <thead><tr><th>Name</th><th>Type</th><th>Size</th><th>Modified</th><th>Drive ID</th></tr></thead>
                <tbody>${rowsHtml || '<tr><td colspan="5" style="color:#94a3b8;">Empty folder</td></tr>'}</tbody>
            </table>
        </div>
    `;
    res.send(renderLocalDriveShell(rec.relPath ? path.posix.basename(rec.relPath) : 'MYG-Outing-Drive', html));
}

app.get('/local-drive', (req, res) => renderFolderPage('LOCAL_ROOT_FOLDER', res));
app.get('/local-drive/folders/:id', (req, res) => renderFolderPage(req.params.id, res));

app.get('/local-drive/spreadsheets/d/:id/edit', (req, res) => {
    driveStore.syncIndexWithDisk();
    const rec = driveStore.resolveEntryById(req.params.id);
    if (!rec || rec.mimeType !== MIME_SHEETS) {
        return res.status(404).send(renderLocalDriveShell('Not Found', '<p>Spreadsheet not found.</p>'));
    }
    const absPath = driveStore.getAbsPath(rec.relPath);
    const wb = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    const sheets = Array.isArray(wb.sheets) ? wb.sheets : [];
    const activeTabName = req.query.tab || (sheets[0] ? sheets[0].name : '');
    const activeSheet = sheets.find(s => s.name === activeTabName) || sheets[0];

    // CSV export
    if (req.query.format === 'csv' && activeSheet) {
        const tz = wb.timeZone || 'Asia/Singapore';
        const csv = (activeSheet.rows || []).map(row =>
            (row || []).map(cell => {
                const s = cellDisplayValue(cell, tz);
                return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
            }).join(',')
        ).join('\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${activeSheet.name.replace(/[^a-z0-9_-]/gi, '_')}.csv"`);
        return res.send(csv);
    }

    const parentRel = path.posix.dirname(rec.relPath) === '.' ? '' : path.posix.dirname(rec.relPath);
    const parentRec = driveStore.getEntryByRelPath(parentRel);

    const tabsHtml = sheets.map(s => {
        const cls = activeSheet && s.name === activeSheet.name ? 'tab active' : 'tab';
        return `<a class="${cls}" href="?tab=${encodeURIComponent(s.name)}">${escapeHtml(s.name)}</a>`;
    }).join('');

    let gridHtml = '<p style="padding:16px;">No tabs in workbook.</p>';
    if (activeSheet) {
        const tz = wb.timeZone || 'Asia/Singapore';
        const rows = activeSheet.rows || [];
        const maxCols = rows.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 1);
        const colLetters = (idx) => {
            let n = idx + 1;
            let s = '';
            while (n > 0) {
                const rem = (n - 1) % 26;
                s = String.fromCharCode(65 + rem) + s;
                n = Math.floor((n - 1) / 26);
            }
            return s;
        };
        const headCols = Array.from({ length: maxCols }, (_, c) => `<th>${colLetters(c)}</th>`).join('');
        const bodyRows = rows.map((r, rIdx) => {
            const cells = Array.from({ length: maxCols }, (_, cIdx) => {
                const raw = Array.isArray(r) ? r[cIdx] : '';
                const disp = cellDisplayValue(raw, tz);
                const cls = raw === true ? 'bool-true' : (raw === false ? 'bool-false' : '');
                return `<td class="${cls}" title="${escapeHtml(disp)}">${escapeHtml(disp)}</td>`;
            }).join('');
            return `<tr><td class="row-num">${rIdx + 1}</td>${cells}</tr>`;
        }).join('');
        gridHtml = `<div class="sheet-wrap"><table class="sheet-grid"><thead><tr><th class="row-num">#</th>${headCols}</tr></thead><tbody>${bodyRows}</tbody></table></div>`;
    }

    const title = wb.title || displayNameFromFilename(path.posix.basename(rec.relPath), rec.mimeType);
    const html = `
        <div class="crumbs">
            <a href="/local-drive">MYG-Outing-Drive</a>
            ${parentRec && parentRel ? `<span>/</span><a href="/local-drive/folders/${encodeURIComponent(parentRec.id)}">${escapeHtml(path.posix.basename(parentRel))}</a>` : ''}
            <span>/</span><span>${escapeHtml(title)}</span>
        </div>
        <div class="meta-bar">
            <div>Disk file: <code>${escapeHtml(absPath)}</code></div>
            <div>
                ${activeSheet ? `<a class="btn" href="?tab=${encodeURIComponent(activeSheet.name)}&format=csv">Download Tab CSV</a>` : ''}
            </div>
        </div>
        <div class="card">
            <div class="tabs">${tabsHtml}</div>
            ${gridHtml}
        </div>
    `;
    res.send(renderLocalDriveShell(title, html));
});

app.get('/local-drive/files/:id', (req, res) => {
    driveStore.syncIndexWithDisk();
    const rec = driveStore.resolveEntryById(req.params.id);
    if (!rec || rec.type !== 'file') {
        return res.status(404).send('File not found in local Drive');
    }
    const absPath = driveStore.getAbsPath(rec.relPath);
    if (!fs.existsSync(absPath)) {
        return res.status(404).send('File missing on disk');
    }
    res.sendFile(absPath);
});

// =========================================================
// STATIC FRONTEND SERVING (WITH IN-MEMORY LIVE RELOAD BAR)
// =========================================================
app.use('/frontend', express.static(path.join(ROOT_DIR, 'frontend'), { dotfiles: 'deny', etag: false, maxAge: 0 }));
app.use('/assets', express.static(path.join(ROOT_DIR, 'assets'), { dotfiles: 'deny', etag: false, maxAge: 0 }));

app.get('/favicon.ico', (req, res) => {
    res.sendFile(path.join(ROOT_DIR, 'assets', 'icon-192.png'));
});

function serveHtmlWithLocalBar(fileName, req, res) {
    const filePath = path.join(ROOT_DIR, fileName);
    let html = fs.readFileSync(filePath, 'utf8');
    const isEmbed = req.query.embed === 'true';
    if (!isEmbed) {
        if (html.includes('</body>')) {
            html = html.replace('</body>', `${LOCAL_DEV_SNIPPET}\n</body>`);
        } else {
            html += LOCAL_DEV_SNIPPET;
        }
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
}

app.get('/', (req, res) => serveHtmlWithLocalBar('index.html', req, res));

app.get('/:file', (req, res, next) => {
    const file = String(req.params.file || '');
    if (ALLOWED_HTML_FILES.has(file)) {
        return serveHtmlWithLocalBar(file, req, res);
    }
    if (ALLOWED_STATIC_ROOT_FILES.has(file)) {
        return res.sendFile(path.join(ROOT_DIR, file));
    }
    return next();
});

app.use((req, res) => {
    res.status(404).send('Not Found');
});

// =========================================================
// HTTP SERVER + RAW WEBSOCKET TUNNEL PROXY TO server.js
// =========================================================
const server = http.createServer(app);

server.on('upgrade', (req, clientSocket, head) => {
    const targetSocket = net.connect(INTERNAL_PORT, '127.0.0.1', () => {
        let rawReq = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
        for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const key = req.rawHeaders[i];
            const val = key.toLowerCase() === 'host' ? `127.0.0.1:${INTERNAL_PORT}` : req.rawHeaders[i + 1];
            rawReq += `${key}: ${val}\r\n`;
        }
        rawReq += '\r\n';
        targetSocket.write(rawReq);
        if (head && head.length > 0) targetSocket.write(head);
        targetSocket.pipe(clientSocket);
        clientSocket.pipe(targetSocket);
    });

    const cleanup = () => {
        try { clientSocket.destroy(); } catch (e) {}
        try { targetSocket.destroy(); } catch (e) {}
    };
    targetSocket.on('error', cleanup);
    clientSocket.on('error', cleanup);
});

// =========================================================
// FILE WATCHERS (FRONTEND LIVE RELOAD + BACKEND HOT RELOAD)
// =========================================================
const debounceTimers = new Map();
function debounced(key, delayMs, fn) {
    if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key));
    debounceTimers.set(key, setTimeout(() => {
        debounceTimers.delete(key);
        fn();
    }, delayMs));
}

function setupWatchers() {
    const watchSafe = (targetPath, handler) => {
        try {
            fs.watch(targetPath, { persistent: false }, (eventType, filename) => {
                if (!filename || filename.startsWith('.')) return;
                handler(eventType, String(filename));
            });
        } catch (e) {
            console.warn(`[WATCH] Could not watch ${targetPath}: ${e.message}`);
        }
    };

    // Root HTML & server.js
    watchSafe(ROOT_DIR, (evt, filename) => {
        if (ALLOWED_HTML_FILES.has(filename)) {
            debounced(`html:${filename}`, 120, () => {
                console.log(`[LOCAL PREVIEW] ${filename} updated — reloading browser...`);
                broadcastLocalEvent('reload', { file: filename });
            });
        } else if (filename === 'server.js') {
            debounced('server.js', 250, async () => {
                console.log('[LOCAL PREVIEW] server.js updated — restarting internal worker...');
                try {
                    await restartWorker();
                    broadcastLocalEvent('reload', { file: 'server.js' });
                } catch (err) {
                    console.error('[LOCAL PREVIEW] Worker restart failed:', err.message);
                }
            });
        }
    });

    // Frontend JS & CSS
    watchSafe(path.join(ROOT_DIR, 'frontend', 'js'), (evt, filename) => {
        debounced(`js:${filename}`, 120, () => {
            console.log(`[LOCAL PREVIEW] frontend/js/${filename} updated — reloading browser...`);
            broadcastLocalEvent('reload', { file: `frontend/js/${filename}` });
        });
    });

    watchSafe(path.join(ROOT_DIR, 'frontend', 'css'), (evt, filename) => {
        debounced(`css:${filename}`, 120, () => {
            console.log(`[LOCAL PREVIEW] frontend/css/${filename} updated — reloading browser...`);
            broadcastLocalEvent('reload', { file: `frontend/css/${filename}` });
        });
    });

    // Backend GAS Code.js & config.js
    watchSafe(path.join(ROOT_DIR, 'backend'), (evt, filename) => {
        if (filename === 'Code.js' || filename === 'config.js') {
            debounced(`backend:${filename}`, 180, async () => {
                console.log(`[LOCAL PREVIEW] backend/${filename} updated — hot-reloading simulated GAS...`);
                if (workerProc && workerProc.connected) {
                    workerProc.send({ type: 'reload-gas' });
                }
                await triggerWorkerCacheFlush();
                broadcastLocalEvent('backend-reloaded', { file: `backend/${filename}` });
            });
        }
    });
}

// =========================================================
// STARTUP & GRACEFUL SHUTDOWN
// =========================================================
async function boot() {
    startWorker();
    await waitForWorkerHealth();
    setupWatchers();

    server.listen(PORT, '0.0.0.0', () => {
        const props = driveStore.readProperties();
        console.log('');
        console.log('==============================================================');
        console.log('  MINDS MYG Outings Organiser — LOCAL PREVIEW & SIMULATOR');
        console.log('==============================================================');
        console.log(`  App Preview URL : ${PREVIEW_ORIGIN}`);
        console.log(`  Local Drive UI  : ${PREVIEW_ORIGIN}/local-drive`);
        console.log(`  Local Drive Dir : ${DRIVE_FILES_ROOT}`);
        console.log(`  Admin Password  : ${props.Admin || 'admin123'}`);
        console.log(`  GAS Simulation  : Active (executes real backend/Code.js)`);
        console.log(`  Production GAS  : BLOCKED (safe local sandbox)`);
        console.log(`  Auto-Reload     : Watching *.html, frontend/*, backend/*, server.js`);
        console.log('==============================================================');
        console.log('');
    });
}

async function shutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`\n[LOCAL PREVIEW] Received ${signal}. Shutting down...`);
    for (const res of sseClients) {
        try { res.end(); } catch (e) {}
    }
    sseClients.clear();
    server.close();
    if (workerProc && !workerProc.killed) {
        workerProc.kill('SIGTERM');
    }
    setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

boot().catch((err) => {
    console.error('[LOCAL PREVIEW] Failed to start:', err);
    process.exit(1);
});
