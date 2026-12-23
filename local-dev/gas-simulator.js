/**
 * Local Google Apps Script (GAS) Runtime Simulator
 *
 * Loads and executes the REAL backend/config.js and backend/Code.js inside a Node vm
 * sandbox wired to LocalDriveStore (filesystem-backed Google Drive & Google Sheets).
 * Automatically hot-reloads whenever backend/Code.js or backend/config.js changes!
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { LocalDriveStore, MIME_SHEETS, formatDateInTz, setDateConstructor } = require('./drive-store.js');

const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT_DIR, 'backend', 'config.js');
const CODE_PATH = path.join(ROOT_DIR, 'backend', 'Code.js');

class LocalCacheService {
    constructor() {
        this._store = new Map();
    }

    _pruneExpired(key) {
        const entry = this._store.get(key);
        if (!entry) return null;
        if (entry.expiresAt && Date.now() > entry.expiresAt) {
            this._store.delete(key);
            return null;
        }
        return entry.value;
    }

    get(key) {
        return this._pruneExpired(String(key));
    }

    put(key, value, expirationInSeconds = 600) {
        const ttlMs = (Number(expirationInSeconds) || 600) * 1000;
        this._store.set(String(key), {
            value: String(value),
            expiresAt: Date.now() + ttlMs
        });
    }

    getAll(keys) {
        const out = {};
        (keys || []).forEach(k => {
            const v = this.get(k);
            if (v !== null) out[k] = v;
        });
        return out;
    }

    putAll(values, expirationInSeconds = 600) {
        for (const [k, v] of Object.entries(values || {})) {
            this.put(k, v, expirationInSeconds);
        }
    }

    remove(key) {
        this._store.delete(String(key));
    }

    removeAll(keys) {
        (keys || []).forEach(k => this._store.delete(String(k)));
    }

    clear() {
        this._store.clear();
    }
}

class LocalGasSimulator {
    constructor() {
        this.driveStore = new LocalDriveStore();
        this.scriptCache = new LocalCacheService();
        this._sandbox = null;
        this._loadedMtimes = { config: 0, code: 0 };
        this._lastOpenedSpreadsheet = null;
        this._ensureLoaded();
    }

    _buildSandbox() {
        const self = this;
        const store = this.driveStore;
        const scriptCache = this.scriptCache;

        const DriveApp = {
            Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', PRIVATE: 'PRIVATE' },
            Permission: { VIEW: 'VIEW', EDIT: 'EDIT' },
            getFolderById: (id) => store.getFolderById(id),
            getFileById: (id) => store.getFileById(id)
        };

        const SpreadsheetApp = {
            openById: (id) => {
                const ss = store.openSpreadsheetById(id);
                self._lastOpenedSpreadsheet = ss;
                return ss;
            },
            openByUrl: (url) => {
                const ss = store.openSpreadsheetByUrl(url);
                self._lastOpenedSpreadsheet = ss;
                return ss;
            },
            getActiveSpreadsheet: () => {
                if (self._lastOpenedSpreadsheet) return self._lastOpenedSpreadsheet;
                throw new Error('No active spreadsheet');
            },
            flush: () => {}
        };

        const PropertiesService = {
            getScriptProperties: () => ({
                getProperty: (key) => {
                    const props = store.readProperties();
                    return Object.prototype.hasOwnProperty.call(props, key) ? props[key] : null;
                },
                setProperty: (key, val) => {
                    const props = store.readProperties();
                    props[String(key)] = String(val);
                    store.writeProperties(props);
                },
                deleteProperty: (key) => {
                    const props = store.readProperties();
                    delete props[String(key)];
                    store.writeProperties(props);
                }
            })
        };

        const CacheService = {
            getScriptCache: () => scriptCache
        };

        const LockService = {
            getScriptLock: () => ({
                waitLock: () => true,
                releaseLock: () => {}
            })
        };

        const ContentService = {
            MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
            createTextOutput: (text) => ({
                _text: String(text ?? ''),
                _mime: 'text/plain',
                setMimeType(m) {
                    this._mime = m;
                    return this;
                },
                getContent() {
                    return this._text;
                }
            })
        };

        const Utilities = {
            formatDate: (date, timeZone, format) => formatDateInTz(date, timeZone, format),
            base64Decode: (str) => Buffer.from(String(str || ''), 'base64'),
            newBlob: (bytes, contentType, name) => ({
                getBytes: () => (Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || '')),
                getContentType: () => contentType || 'application/octet-stream',
                getName: () => name || 'blob.bin'
            })
        };

        const Session = {
            getScriptTimeZone: () => 'Asia/Singapore'
        };

        const MimeType = {
            GOOGLE_SHEETS: MIME_SHEETS
        };

        const ScriptApp = {
            getProjectTriggers: () => [],
            deleteTrigger: () => {},
            newTrigger: () => ({
                timeBased() { return this; },
                everyMinutes() { return this; },
                create() { return {}; }
            })
        };

        const Logger = {
            log: (...args) => console.log('[GAS Logger]', ...args)
        };

        const sandbox = {
            DriveApp,
            SpreadsheetApp,
            PropertiesService,
            CacheService,
            LockService,
            ContentService,
            Utilities,
            Session,
            MimeType,
            ScriptApp,
            Logger,
            console,
            Buffer,
            setTimeout,
            clearTimeout
        };

        return vm.createContext(sandbox);
    }

    _ensureLoaded(force = false) {
        const cfgStat = fs.statSync(CONFIG_PATH);
        const codeStat = fs.statSync(CODE_PATH);
        if (
            !force &&
            this._sandbox &&
            cfgStat.mtimeMs === this._loadedMtimes.config &&
            codeStat.mtimeMs === this._loadedMtimes.code
        ) {
            return false;
        }

        const cfgSrc = fs.readFileSync(CONFIG_PATH, 'utf8');
        const codeSrc = fs.readFileSync(CODE_PATH, 'utf8');

        const ctx = this._buildSandbox();
        setDateConstructor(vm.runInContext('Date', ctx));
        vm.runInContext(cfgSrc, ctx, { filename: 'backend/config.js' });
        vm.runInContext(codeSrc, ctx, { filename: 'backend/Code.js' });

        this._sandbox = ctx;
        this._loadedMtimes = { config: cfgStat.mtimeMs, code: codeStat.mtimeMs };
        if (force) {
            this.scriptCache.clear();
        }
        return true;
    }

    reload() {
        this.scriptCache.clear();
        this.driveStore.syncIndexWithDisk();
        return this._ensureLoaded(true);
    }

    flushCache() {
        this.scriptCache.clear();
        if (this.driveStore && this.driveStore._openWorkbooks) {
            this.driveStore._openWorkbooks.clear();
        }
    }

    handleGet() {
        this._ensureLoaded();
        const out = this._sandbox.doGet({});
        return out && typeof out.getContent === 'function' ? out.getContent() : String(out || '');
    }

    handlePost(rawBody) {
        const reloaded = this._ensureLoaded();
        if (reloaded) {
            this.scriptCache.clear();
            console.log('[LOCAL GAS] Hot-reloaded backend/Code.js & backend/config.js');
        }
        const contents = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody || {});
        const out = this._sandbox.doPost({
            postData: { contents }
        });
        return out && typeof out.getContent === 'function' ? out.getContent() : JSON.stringify({ success: false, message: 'No response from local GAS' });
    }
}

module.exports = {
    LocalGasSimulator
};
