/**
 * Local Google Drive & Google Sheets Filesystem Emulator
 *
 * Stores real folders, spreadsheet workbooks (*.sheet.json), and binary/text files
 * inside <repo>/local-drive/MYG-Outing-Drive/ so all GAS DriveApp & SpreadsheetApp
 * operations persist directly to disk and can be inspected locally.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const LOCAL_DRIVE_BASE = path.join(ROOT_DIR, 'local-drive');
const DRIVE_FILES_ROOT = path.join(LOCAL_DRIVE_BASE, 'MYG-Outing-Drive');
const STATE_DIR = path.join(LOCAL_DRIVE_BASE, '_state');
const TRASH_DIR = path.join(LOCAL_DRIVE_BASE, '_trash');
const INDEX_PATH = path.join(STATE_DIR, 'drive-index.json');
const PROPS_PATH = path.join(STATE_DIR, 'script-properties.json');

const MIME_SHEETS = 'application/vnd.google-apps.spreadsheet';
const MIME_FOLDER = 'application/vnd.google-apps.folder';
const SHEET_EXT = '.sheet.json';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_MAP = Object.fromEntries(MONTH_NAMES.map((m, idx) => [m.toLowerCase(), idx]));

function getPreviewOrigin() {
    return (process.env.LOCAL_PREVIEW_ORIGIN || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
}

function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

function makeId(prefix = 'loc') {
    return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function normalizeRelPath(p) {
    return p.split(path.sep).join('/').replace(/^\/+|\/+$/g, '');
}

function getKnownRootFolderIds() {
    const ids = new Set(['LOCAL_ROOT_FOLDER']);
    try {
        const cfgPath = path.join(ROOT_DIR, 'backend', 'config.js');
        const src = fs.readFileSync(cfgPath, 'utf8');
        const regex = /(?:EXP|DEV|PROD)_Drive_Folder_ID\s*=\s*['"]([^'"]+)['"]/g;
        let m;
        while ((m = regex.exec(src)) !== null) {
            if (m[1]) ids.add(m[1]);
        }
    } catch (e) {}
    return ids;
}

let activeDateCtor = Date;

function setDateConstructor(ctor) {
    if (typeof ctor === 'function') activeDateCtor = ctor;
}

function isDateLike(val) {
    return val instanceof Date || val instanceof activeDateCtor || Object.prototype.toString.call(val) === '[object Date]';
}

function formatDateInTz(date, timeZone = 'Asia/Singapore', format = 'yyyy-MM-dd') {
    const d = isDateLike(date) ? date : new Date(date);
    if (isNaN(d.getTime())) return String(date || '');

    let parts;
    try {
        const fmt = new Intl.DateTimeFormat('en-GB', {
            timeZone: timeZone || 'Asia/Singapore',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        });
        parts = Object.fromEntries(fmt.formatToParts(d).map(p => [p.type, p.value]));
    } catch (e) {
        parts = {
            year: String(d.getFullYear()),
            month: String(d.getMonth() + 1).padStart(2, '0'),
            day: String(d.getDate()).padStart(2, '0'),
            hour: String(d.getHours()).padStart(2, '0'),
            minute: String(d.getMinutes()).padStart(2, '0'),
            second: String(d.getSeconds()).padStart(2, '0')
        };
    }

    const yyyy = parts.year;
    const MM = parts.month;
    const dd = parts.day;
    const mIdx = Math.max(0, Math.min(11, parseInt(MM, 10) - 1));
    const MMM = MONTH_NAMES[mIdx];

    return format
        .replace(/yyyy/g, yyyy)
        .replace(/MMM/g, MMM)
        .replace(/MM/g, MM)
        .replace(/dd/g, dd)
        .replace(/HH/g, parts.hour || '00')
        .replace(/mm/g, parts.minute || '00')
        .replace(/ss/g, parts.second || '00');
}

function parseSheetDateString(val) {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    const m = trimmed.match(/^(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
    if (m) {
        const day = parseInt(m[1], 10);
        const monthIdx = MONTH_MAP[m[2].toLowerCase()];
        const year = parseInt(m[3], 10);
        const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00+08:00`;
        const dateObj = new Date(iso);
        if (!isNaN(dateObj.getTime())) {
            return {
                __type: 'Date',
                iso: dateObj.toISOString(),
                display: `${String(day).padStart(2, '0')} ${MONTH_NAMES[monthIdx]} ${year}`
            };
        }
    }
    return null;
}

function serializeCellValue(val) {
    if (val === null || val === undefined) return '';
    if (isDateLike(val)) {
        return {
            __type: 'Date',
            iso: val.toISOString(),
            display: formatDateInTz(val, 'Asia/Singapore', 'dd MMM yyyy')
        };
    }
    if (typeof val === 'object' && val.__type === 'Date') {
        return val;
    }
    if (typeof val === 'boolean' || typeof val === 'number') {
        return val;
    }
    const str = String(val);
    const parsedDate = parseSheetDateString(str);
    if (parsedDate) return parsedDate;
    return str;
}

function deserializeCellValue(stored) {
    if (stored === null || stored === undefined) return '';
    if (typeof stored === 'object' && stored.__type === 'Date') {
        return new activeDateCtor(stored.iso);
    }
    return stored;
}

function cellDisplayValue(stored, timeZone = 'Asia/Singapore') {
    if (stored === null || stored === undefined) return '';
    if (typeof stored === 'object' && stored.__type === 'Date') {
        return stored.display || formatDateInTz(new Date(stored.iso), timeZone, 'dd MMM yyyy');
    }
    if (typeof stored === 'boolean') return stored ? 'TRUE' : 'FALSE';
    return String(stored);
}

function guessMimeType(filePath) {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(SHEET_EXT)) return MIME_SHEETS;
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.csv')) return 'text/csv';
    if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
    if (lower.endsWith('.json')) return 'application/json';
    return 'application/octet-stream';
}

function displayNameFromFilename(fileName, mimeType) {
    if (mimeType === MIME_SHEETS && fileName.endsWith(SHEET_EXT)) {
        return fileName.slice(0, -SHEET_EXT.length);
    }
    return fileName;
}

function sanitizeFileName(name) {
    return String(name || 'Untitled').replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'Untitled';
}

function colLettersToIndex(letters) {
    let col = 0;
    const up = letters.toUpperCase();
    for (let i = 0; i < up.length; i++) {
        col = col * 26 + (up.charCodeAt(i) - 64);
    }
    return col;
}

function parseA1Notation(a1) {
    const clean = String(a1).trim().replace(/\$/g, '');
    const parts = clean.split(':');
    const parseCell = (ref) => {
        const m = ref.match(/^([A-Za-z]+)(\d+)$/);
        if (!m) throw new Error(`Invalid A1 range reference: ${a1}`);
        return { col: colLettersToIndex(m[1]), row: parseInt(m[2], 10) };
    };
    const start = parseCell(parts[0]);
    const end = parts[1] ? parseCell(parts[1]) : start;
    return {
        row: Math.min(start.row, end.row),
        col: Math.min(start.col, end.col),
        numRows: Math.abs(end.row - start.row) + 1,
        numCols: Math.abs(end.col - start.col) + 1
    };
}

class ArrayIterator {
    constructor(items) {
        this._items = items;
        this._idx = 0;
    }
    hasNext() {
        return this._idx < this._items.length;
    }
    next() {
        if (!this.hasNext()) throw new Error('Iterator exhausted');
        return this._items[this._idx++];
    }
}

// =========================================================
// DRIVE INDEX MANAGER (Maps Drive IDs <-> real paths on disk)
// =========================================================
class LocalDriveStore {
    constructor() {
        ensureDir(DRIVE_FILES_ROOT);
        ensureDir(STATE_DIR);
        ensureDir(TRASH_DIR);
        this.rootIds = getKnownRootFolderIds();
        this._openWorkbooks = new Map();
        this.index = this._loadIndex();
        this.syncIndexWithDisk();
    }

    _loadIndex() {
        try {
            if (fs.existsSync(INDEX_PATH)) {
                const parsed = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
                if (parsed && typeof parsed === 'object' && parsed.byId) {
                    return parsed;
                }
            }
        } catch (e) {}
        return { byId: {}, byRelPath: {} };
    }

    _saveIndex() {
        ensureDir(STATE_DIR);
        fs.writeFileSync(INDEX_PATH, JSON.stringify(this.index, null, 2), 'utf8');
    }

    syncIndexWithDisk() {
        ensureDir(DRIVE_FILES_ROOT);
        this.index = this._loadIndex();
        const seenRelPaths = new Set(['']);
        let dirty = false;

        // Ensure root entry exists
        const rootCanonicalId = 'LOCAL_ROOT_FOLDER';
        if (!this.index.byId[rootCanonicalId]) {
            this.index.byId[rootCanonicalId] = {
                id: rootCanonicalId,
                relPath: '',
                type: 'folder',
                mimeType: MIME_FOLDER
            };
            this.index.byRelPath[''] = rootCanonicalId;
            dirty = true;
        }

        const walk = (absDir, relDir) => {
            const entries = fs.readdirSync(absDir, { withFileTypes: true });
            for (const entry of entries) {
                if (entry.name.startsWith('.')) continue;
                const rel = normalizeRelPath(relDir ? `${relDir}/${entry.name}` : entry.name);
                const full = path.join(absDir, entry.name);
                seenRelPaths.add(rel);

                const isDir = entry.isDirectory();
                const expectedType = isDir ? 'folder' : 'file';
                const expectedMime = isDir ? MIME_FOLDER : guessMimeType(full);

                const existingId = this.index.byRelPath[rel];
                if (!existingId || !this.index.byId[existingId]) {
                    const id = makeId(isDir ? 'fld' : (expectedMime === MIME_SHEETS ? 'sht' : 'fil'));
                    this.index.byId[id] = { id, relPath: rel, type: expectedType, mimeType: expectedMime };
                    this.index.byRelPath[rel] = id;
                    dirty = true;
                } else {
                    const rec = this.index.byId[existingId];
                    if (rec.type !== expectedType || rec.mimeType !== expectedMime) {
                        rec.type = expectedType;
                        rec.mimeType = expectedMime;
                        dirty = true;
                    }
                }

                if (isDir) {
                    walk(full, rel);
                }
            }
        };

        walk(DRIVE_FILES_ROOT, '');

        // Prune deleted paths from index
        for (const [id, rec] of Object.entries(this.index.byId)) {
            if (id === rootCanonicalId) continue;
            if (!seenRelPaths.has(rec.relPath)) {
                delete this.index.byRelPath[rec.relPath];
                delete this.index.byId[id];
                this._openWorkbooks.delete(id);
                dirty = true;
            }
        }

        if (dirty) this._saveIndex();
    }

    resolveEntryById(id) {
        this.syncIndexWithDisk();
        if (this.rootIds.has(id)) {
            return this.index.byId['LOCAL_ROOT_FOLDER'];
        }
        return this.index.byId[id] || null;
    }

    getAbsPath(relPath) {
        return relPath ? path.join(DRIVE_FILES_ROOT, ...relPath.split('/')) : DRIVE_FILES_ROOT;
    }

    getEntryByRelPath(relPath) {
        this.syncIndexWithDisk();
        const norm = normalizeRelPath(relPath);
        const id = this.index.byRelPath[norm];
        return id ? this.index.byId[id] : null;
    }

    registerEntry(relPath, type, mimeType, preferredId = null) {
        const norm = normalizeRelPath(relPath);
        const existingId = this.index.byRelPath[norm];
        if (existingId && this.index.byId[existingId]) {
            this.index.byId[existingId].type = type;
            this.index.byId[existingId].mimeType = mimeType;
            this._saveIndex();
            return this.index.byId[existingId];
        }
        const id = preferredId || makeId(type === 'folder' ? 'fld' : (mimeType === MIME_SHEETS ? 'sht' : 'fil'));
        const rec = { id, relPath: norm, type, mimeType };
        this.index.byId[id] = rec;
        this.index.byRelPath[norm] = id;
        this._saveIndex();
        return rec;
    }

    renameEntry(id, newDiskName) {
        const rec = this.resolveEntryById(id);
        if (!rec || rec.relPath === '') throw new Error('Cannot rename root Drive folder');
        const oldRel = rec.relPath;
        const parentRel = normalizeRelPath(path.posix.dirname(oldRel) === '.' ? '' : path.posix.dirname(oldRel));
        const newRel = normalizeRelPath(parentRel ? `${parentRel}/${newDiskName}` : newDiskName);
        if (oldRel === newRel) return rec;

        const oldAbs = this.getAbsPath(oldRel);
        const newAbs = this.getAbsPath(newRel);
        fs.renameSync(oldAbs, newAbs);

        // Update index for this entry and any descendants (if folder)
        const prefix = oldRel + '/';
        for (const entry of Object.values(this.index.byId)) {
            if (entry.relPath === oldRel) {
                delete this.index.byRelPath[oldRel];
                entry.relPath = newRel;
                this.index.byRelPath[newRel] = entry.id;
            } else if (entry.relPath.startsWith(prefix)) {
                const oldChildRel = entry.relPath;
                const newChildRel = newRel + '/' + oldChildRel.slice(prefix.length);
                delete this.index.byRelPath[oldChildRel];
                entry.relPath = newChildRel;
                this.index.byRelPath[newChildRel] = entry.id;
            }
        }
        this._saveIndex();
        return rec;
    }

    trashEntry(id) {
        const rec = this.resolveEntryById(id);
        if (!rec || rec.relPath === '') return;
        const abs = this.getAbsPath(rec.relPath);
        if (fs.existsSync(abs)) {
            ensureDir(TRASH_DIR);
            const dest = path.join(TRASH_DIR, `${Date.now()}_${path.basename(abs)}`);
            fs.renameSync(abs, dest);
        }
        delete this.index.byRelPath[rec.relPath];
        delete this.index.byId[rec.id];
        this._saveIndex();
    }

    // ---- PropertiesService persistence ----
    readProperties() {
        ensureDir(STATE_DIR);
        try {
            if (fs.existsSync(PROPS_PATH)) {
                return JSON.parse(fs.readFileSync(PROPS_PATH, 'utf8'));
            }
        } catch (e) {}
        return { Admin: 'admin123' };
    }

    writeProperties(props) {
        ensureDir(STATE_DIR);
        fs.writeFileSync(PROPS_PATH, JSON.stringify(props, null, 2), 'utf8');
    }

    // ---- DriveApp API wrappers ----
    getFolderById(id) {
        const rec = this.resolveEntryById(id);
        if (!rec || rec.type !== 'folder') {
            throw new Error(`Folder not found in local Drive: ${id}`);
        }
        return new LocalDriveFolder(this, rec.id);
    }

    getFileById(id) {
        const rec = this.resolveEntryById(id);
        if (!rec || rec.type !== 'file') {
            throw new Error(`File not found in local Drive: ${id}`);
        }
        return new LocalDriveFile(this, rec.id);
    }

    openSpreadsheetById(id) {
        const rec = this.resolveEntryById(id);
        if (!rec || rec.type !== 'file' || rec.mimeType !== MIME_SHEETS) {
            throw new Error(`Spreadsheet not found in local Drive: ${id}`);
        }
        return new LocalSpreadsheet(this, rec.id);
    }

    openSpreadsheetByUrl(url) {
        const match = String(url || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (!match) throw new Error(`Invalid spreadsheet URL: ${url}`);
        return this.openSpreadsheetById(match[1]);
    }
}

class LocalDriveFolder {
    constructor(store, id) {
        this._store = store;
        this._id = id;
    }

    _rec() {
        const rec = this._store.resolveEntryById(this._id);
        if (!rec) throw new Error(`Folder no longer exists: ${this._id}`);
        return rec;
    }

    getId() {
        return this._id;
    }

    getName() {
        const rec = this._rec();
        return rec.relPath === '' ? 'MYG-Outing-Drive' : path.posix.basename(rec.relPath);
    }

    setName(newName) {
        this._store.renameEntry(this._id, sanitizeFileName(newName));
        return this;
    }

    getUrl() {
        return `${getPreviewOrigin()}/local-drive/folders/${this._id}`;
    }

    _listChildren() {
        const rec = this._rec();
        const abs = this._store.getAbsPath(rec.relPath);
        if (!fs.existsSync(abs)) return [];
        this._store.syncIndexWithDisk();
        const entries = fs.readdirSync(abs, { withFileTypes: true }).filter(e => !e.name.startsWith('.'));
        const results = [];
        for (const entry of entries) {
            const childRel = normalizeRelPath(rec.relPath ? `${rec.relPath}/${entry.name}` : entry.name);
            const childRec = this._store.getEntryByRelPath(childRel);
            if (childRec) results.push(childRec);
        }
        return results;
    }

    getFolders() {
        const folders = this._listChildren()
            .filter(c => c.type === 'folder')
            .map(c => new LocalDriveFolder(this._store, c.id));
        return new ArrayIterator(folders);
    }

    getFoldersByName(name) {
        const target = String(name || '');
        const folders = this._listChildren()
            .filter(c => c.type === 'folder' && path.posix.basename(c.relPath) === target)
            .map(c => new LocalDriveFolder(this._store, c.id));
        return new ArrayIterator(folders);
    }

    createFolder(name) {
        const rec = this._rec();
        const safeName = sanitizeFileName(name);
        const childRel = normalizeRelPath(rec.relPath ? `${rec.relPath}/${safeName}` : safeName);
        const childAbs = this._store.getAbsPath(childRel);
        ensureDir(childAbs);
        const created = this._store.registerEntry(childRel, 'folder', MIME_FOLDER);
        return new LocalDriveFolder(this._store, created.id);
    }

    getFiles() {
        const files = this._listChildren()
            .filter(c => c.type === 'file')
            .map(c => new LocalDriveFile(this._store, c.id));
        return new ArrayIterator(files);
    }

    getFilesByType(mimeType) {
        const files = this._listChildren()
            .filter(c => c.type === 'file' && c.mimeType === mimeType)
            .map(c => new LocalDriveFile(this._store, c.id));
        return new ArrayIterator(files);
    }

    getFilesByName(name) {
        const target = String(name || '');
        const files = this._listChildren()
            .filter(c => {
                if (c.type !== 'file') return false;
                const base = path.posix.basename(c.relPath);
                return base === target || displayNameFromFilename(base, c.mimeType) === target;
            })
            .map(c => new LocalDriveFile(this._store, c.id));
        return new ArrayIterator(files);
    }

    createFile(blob) {
        const rec = this._rec();
        const fileName = sanitizeFileName(blob && typeof blob.getName === 'function' ? blob.getName() : 'file.bin');
        const bytes = blob && typeof blob.getBytes === 'function' ? blob.getBytes() : Buffer.from('');
        const contentType = blob && typeof blob.getContentType === 'function' ? blob.getContentType() : guessMimeType(fileName);
        const childRel = normalizeRelPath(rec.relPath ? `${rec.relPath}/${fileName}` : fileName);
        const childAbs = this._store.getAbsPath(childRel);
        fs.writeFileSync(childAbs, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes));
        const created = this._store.registerEntry(childRel, 'file', contentType);
        return new LocalDriveFile(this._store, created.id);
    }
}

class LocalDriveFile {
    constructor(store, id) {
        this._store = store;
        this._id = id;
    }

    _rec() {
        const rec = this._store.resolveEntryById(this._id);
        if (!rec) throw new Error(`File no longer exists: ${this._id}`);
        return rec;
    }

    getId() {
        return this._id;
    }

    getMimeType() {
        return this._rec().mimeType;
    }

    getName() {
        const rec = this._rec();
        return displayNameFromFilename(path.posix.basename(rec.relPath), rec.mimeType);
    }

    setName(newName) {
        const rec = this._rec();
        const safe = sanitizeFileName(newName);
        const diskName = rec.mimeType === MIME_SHEETS && !safe.endsWith(SHEET_EXT) ? `${safe}${SHEET_EXT}` : safe;
        this._store.renameEntry(this._id, diskName);
        if (rec.mimeType === MIME_SHEETS) {
            try {
                const abs = this._store.getAbsPath(this._rec().relPath);
                const wb = JSON.parse(fs.readFileSync(abs, 'utf8'));
                wb.title = newName;
                fs.writeFileSync(abs, JSON.stringify(wb, null, 2), 'utf8');
            } catch (e) {}
        }
        return this;
    }

    getUrl() {
        const rec = this._rec();
        if (rec.mimeType === MIME_SHEETS) {
            return `${getPreviewOrigin()}/local-drive/spreadsheets/d/${this._id}/edit`;
        }
        return `${getPreviewOrigin()}/local-drive/files/${this._id}`;
    }

    makeCopy(name, destinationFolder) {
        const srcRec = this._rec();
        const srcAbs = this._store.getAbsPath(srcRec.relPath);
        const destRec = destinationFolder
            ? this._store.resolveEntryById(destinationFolder.getId())
            : this._store.getEntryByRelPath(path.posix.dirname(srcRec.relPath) === '.' ? '' : path.posix.dirname(srcRec.relPath));

        const safe = sanitizeFileName(name || this.getName());
        const diskName = srcRec.mimeType === MIME_SHEETS && !safe.endsWith(SHEET_EXT) ? `${safe}${SHEET_EXT}` : safe;
        const destRel = normalizeRelPath(destRec.relPath ? `${destRec.relPath}/${diskName}` : diskName);
        const destAbs = this._store.getAbsPath(destRel);

        if (srcRec.mimeType === MIME_SHEETS) {
            const wb = JSON.parse(fs.readFileSync(srcAbs, 'utf8'));
            wb.title = name || this.getName();
            fs.writeFileSync(destAbs, JSON.stringify(wb, null, 2), 'utf8');
        } else {
            fs.copyFileSync(srcAbs, destAbs);
        }

        const created = this._store.registerEntry(destRel, 'file', srcRec.mimeType);
        return new LocalDriveFile(this._store, created.id);
    }

    getParents() {
        const rec = this._rec();
        const parentRel = path.posix.dirname(rec.relPath) === '.' ? '' : path.posix.dirname(rec.relPath);
        const parentRec = this._store.getEntryByRelPath(parentRel);
        if (!parentRec) return new ArrayIterator([]);
        return new ArrayIterator([new LocalDriveFolder(this._store, parentRec.id)]);
    }

    setTrashed(trashed) {
        if (trashed) {
            this._store.trashEntry(this._id);
        }
        return this;
    }

    setSharing() {
        return this;
    }
}

// =========================================================
// SPREADSHEETAPP EMULATOR (Persisted *.sheet.json workbooks)
// =========================================================
class LocalSpreadsheet {
    constructor(store, id) {
        this._store = store;
        this._id = id;
        this._rec = store.resolveEntryById(id);
        if (!this._rec) throw new Error(`Spreadsheet not found: ${id}`);
        this._absPath = store.getAbsPath(this._rec.relPath);
        this._wb = this._loadShared();
    }

    _loadShared() {
        const latestRec = this._store.resolveEntryById(this._id);
        if (latestRec) {
            this._rec = latestRec;
            this._absPath = this._store.getAbsPath(latestRec.relPath);
        }
        const stat = fs.statSync(this._absPath);
        const cached = this._store._openWorkbooks.get(this._id);
        if (cached && cached.mtimeMs === stat.mtimeMs && cached.absPath === this._absPath) {
            return cached.wb;
        }
        const raw = fs.readFileSync(this._absPath, 'utf8');
        const wb = JSON.parse(raw);
        if (!Array.isArray(wb.sheets)) wb.sheets = [];
        wb.sheets.forEach(s => {
            if (!Array.isArray(s.rows)) s.rows = [];
            if (!Array.isArray(s.formulas)) s.formulas = [];
            if (!s.maxRows) s.maxRows = Math.max(s.rows.length + 20, 100);
            if (!s.maxCols) {
                const maxW = s.rows.reduce((m, r) => Math.max(m, Array.isArray(r) ? r.length : 0), 0);
                s.maxCols = Math.max(maxW, 26);
            }
        });
        this._store._openWorkbooks.set(this._id, { wb, mtimeMs: stat.mtimeMs, absPath: this._absPath });
        return wb;
    }

    _save() {
        const latestRec = this._store.resolveEntryById(this._id);
        if (latestRec) {
            this._rec = latestRec;
            this._absPath = this._store.getAbsPath(latestRec.relPath);
        }
        fs.writeFileSync(this._absPath, JSON.stringify(this._wb, null, 2), 'utf8');
        const stat = fs.statSync(this._absPath);
        this._store._openWorkbooks.set(this._id, { wb: this._wb, mtimeMs: stat.mtimeMs, absPath: this._absPath });
    }

    getId() {
        return this._id;
    }

    getUrl() {
        return `${getPreviewOrigin()}/local-drive/spreadsheets/d/${this._id}/edit`;
    }

    getSpreadsheetTimeZone() {
        return this._wb.timeZone || 'Asia/Singapore';
    }

    getSheetByName(name) {
        const found = this._wb.sheets.find(s => s.name === name);
        return found ? new LocalSheet(this, found) : null;
    }

    getSheets() {
        return this._wb.sheets.map(s => new LocalSheet(this, s));
    }
}

class LocalSheet {
    constructor(spreadsheet, sheetData) {
        this._ss = spreadsheet;
        this._data = sheetData;
    }

    getName() {
        return this._data.name;
    }

    _isNonEmpty(cell) {
        if (cell === null || cell === undefined || cell === '') return false;
        return true;
    }

    getLastRow() {
        const rows = this._data.rows;
        for (let r = rows.length - 1; r >= 0; r--) {
            const row = rows[r];
            if (Array.isArray(row) && row.some(c => this._isNonEmpty(c))) {
                return r + 1;
            }
        }
        return 0;
    }

    getLastColumn() {
        let maxCol = 0;
        const rows = this._data.rows;
        for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            if (!Array.isArray(row)) continue;
            for (let c = row.length - 1; c >= 0; c--) {
                if (this._isNonEmpty(row[c])) {
                    if (c + 1 > maxCol) maxCol = c + 1;
                    break;
                }
            }
        }
        return maxCol;
    }

    getMaxRows() {
        return Math.max(this._data.maxRows || 100, this._data.rows.length);
    }

    getMaxColumns() {
        return Math.max(this._data.maxCols || 26, this.getLastColumn());
    }

    insertColumnsAfter(afterPosition, howMany = 1) {
        const count = Math.max(1, Number(howMany) || 1);
        const idx = Math.max(0, Number(afterPosition) || 0);
        this._data.rows.forEach(row => {
            if (!Array.isArray(row)) return;
            while (row.length < idx) row.push('');
            row.splice(idx, 0, ...new Array(count).fill(''));
        });
        this._data.formulas.forEach(row => {
            if (!Array.isArray(row)) return;
            while (row.length < idx) row.push('');
            row.splice(idx, 0, ...new Array(count).fill(''));
        });
        this._data.maxCols = this.getMaxColumns() + count;
        this._ss._save();
        return this;
    }

    insertColumnAfter(afterPosition) {
        return this.insertColumnsAfter(afterPosition, 1);
    }

    deleteColumn(columnPosition) {
        const idx = Number(columnPosition) - 1;
        if (idx < 0) return this;
        this._data.rows.forEach(row => {
            if (Array.isArray(row) && idx < row.length) {
                row.splice(idx, 1);
            }
        });
        this._data.formulas.forEach(row => {
            if (Array.isArray(row) && idx < row.length) {
                row.splice(idx, 1);
            }
        });
        this._ss._save();
        return this;
    }

    getDataRange() {
        const lastRow = Math.max(1, this.getLastRow());
        const lastCol = Math.max(1, this.getLastColumn());
        return new LocalRange(this, 1, 1, lastRow, lastCol);
    }

    getRange(a1OrRow, col, numRows, numCols) {
        if (typeof a1OrRow === 'string') {
            const parsed = parseA1Notation(a1OrRow);
            return new LocalRange(this, parsed.row, parsed.col, parsed.numRows, parsed.numCols);
        }
        const r = Number(a1OrRow);
        const c = Number(col);
        const nr = numRows !== undefined ? Number(numRows) : 1;
        const nc = numCols !== undefined ? Number(numCols) : 1;
        return new LocalRange(this, r, c, Math.max(1, nr), Math.max(1, nc));
    }

    createTextFinder(findText) {
        return new LocalTextFinder(this, findText, {
            startRow: 1,
            startCol: 1,
            endRow: Math.max(1, this.getLastRow()),
            endCol: Math.max(1, this.getLastColumn())
        });
    }

    _ensureCell(rIdx, cIdx) {
        while (this._data.rows.length <= rIdx) this._data.rows.push([]);
        while (this._data.rows[rIdx].length <= cIdx) this._data.rows[rIdx].push('');
        while (this._data.formulas.length <= rIdx) this._data.formulas.push([]);
        while (this._data.formulas[rIdx].length <= cIdx) this._data.formulas[rIdx].push('');
        if (rIdx + 1 > (this._data.maxRows || 100)) this._data.maxRows = rIdx + 1;
        if (cIdx + 1 > (this._data.maxCols || 26)) this._data.maxCols = cIdx + 1;
    }

    _getStored(rIdx, cIdx) {
        if (rIdx < 0 || cIdx < 0 || rIdx >= this._data.rows.length) return '';
        const row = this._data.rows[rIdx];
        if (!Array.isArray(row) || cIdx >= row.length) return '';
        return row[cIdx];
    }

    _getFormula(rIdx, cIdx) {
        if (rIdx < 0 || cIdx < 0 || rIdx >= this._data.formulas.length) return '';
        const row = this._data.formulas[rIdx];
        if (!Array.isArray(row) || cIdx >= row.length) return '';
        return row[cIdx] || '';
    }

    _setStored(rIdx, cIdx, val) {
        this._ensureCell(rIdx, cIdx);
        if (typeof val === 'string' && val.startsWith('=')) {
            this._data.formulas[rIdx][cIdx] = val;
        } else {
            this._data.formulas[rIdx][cIdx] = '';
            this._data.rows[rIdx][cIdx] = serializeCellValue(val);
        }
    }
}

class LocalRange {
    constructor(sheet, row, col, numRows = 1, numCols = 1) {
        this._sheet = sheet;
        this._row = row;
        this._col = col;
        this._numRows = numRows;
        this._numCols = numCols;
    }

    getRow() { return this._row; }
    getColumn() { return this._col; }

    offset(rowOffset, colOffset, numRows, numCols) {
        return new LocalRange(
            this._sheet,
            this._row + (Number(rowOffset) || 0),
            this._col + (Number(colOffset) || 0),
            numRows !== undefined ? Number(numRows) : this._numRows,
            numCols !== undefined ? Number(numCols) : this._numCols
        );
    }

    getValue() {
        return deserializeCellValue(this._sheet._getStored(this._row - 1, this._col - 1));
    }

    getDisplayValue() {
        return cellDisplayValue(
            this._sheet._getStored(this._row - 1, this._col - 1),
            this._sheet._ss.getSpreadsheetTimeZone()
        );
    }

    setValue(val) {
        this._sheet._setStored(this._row - 1, this._col - 1, val);
        this._sheet._ss._save();
        return this;
    }

    getValues() {
        const out = [];
        for (let r = 0; r < this._numRows; r++) {
            const rowArr = [];
            for (let c = 0; c < this._numCols; c++) {
                rowArr.push(deserializeCellValue(this._sheet._getStored(this._row - 1 + r, this._col - 1 + c)));
            }
            out.push(rowArr);
        }
        return out;
    }

    getDisplayValues() {
        const tz = this._sheet._ss.getSpreadsheetTimeZone();
        const out = [];
        for (let r = 0; r < this._numRows; r++) {
            const rowArr = [];
            for (let c = 0; c < this._numCols; c++) {
                rowArr.push(cellDisplayValue(this._sheet._getStored(this._row - 1 + r, this._col - 1 + c), tz));
            }
            out.push(rowArr);
        }
        return out;
    }

    getFormulas() {
        const out = [];
        for (let r = 0; r < this._numRows; r++) {
            const rowArr = [];
            for (let c = 0; c < this._numCols; c++) {
                rowArr.push(this._sheet._getFormula(this._row - 1 + r, this._col - 1 + c));
            }
            out.push(rowArr);
        }
        return out;
    }

    setValues(grid) {
        for (let r = 0; r < grid.length; r++) {
            const row = grid[r];
            for (let c = 0; c < row.length; c++) {
                this._sheet._setStored(this._row - 1 + r, this._col - 1 + c, row[c]);
            }
        }
        this._sheet._ss._save();
        return this;
    }

    insertCheckboxes() {
        for (let r = 0; r < this._numRows; r++) {
            for (let c = 0; c < this._numCols; c++) {
                const curr = this._sheet._getStored(this._row - 1 + r, this._col - 1 + c);
                if (curr === '' || curr === null || curr === undefined) {
                    this._sheet._setStored(this._row - 1 + r, this._col - 1 + c, false);
                }
            }
        }
        this._sheet._ss._save();
        return this;
    }

    clearDataValidations() {
        return this;
    }

    createTextFinder(findText) {
        return new LocalTextFinder(this._sheet, findText, {
            startRow: this._row,
            startCol: this._col,
            endRow: this._row + this._numRows - 1,
            endCol: this._col + this._numCols - 1
        });
    }
}

class LocalTextFinder {
    constructor(sheet, findText, bounds) {
        this._sheet = sheet;
        this._findText = String(findText || '');
        this._bounds = bounds;
        this._matchCase = false;
        this._matchEntireCell = false;
        this._matches = null;
        this._cursor = 0;
    }

    matchCase(flag) {
        this._matchCase = Boolean(flag);
        this._matches = null;
        this._cursor = 0;
        return this;
    }

    matchEntireCell(flag) {
        this._matchEntireCell = Boolean(flag);
        this._matches = null;
        this._cursor = 0;
        return this;
    }

    _computeMatches() {
        if (this._matches !== null) return this._matches;
        const tz = this._sheet._ss.getSpreadsheetTimeZone();
        const needle = this._matchCase ? this._findText : this._findText.toLowerCase();
        const results = [];

        for (let r = this._bounds.startRow; r <= this._bounds.endRow; r++) {
            for (let c = this._bounds.startCol; c <= this._bounds.endCol; c++) {
                const disp = cellDisplayValue(this._sheet._getStored(r - 1, c - 1), tz);
                if (!disp) continue;
                const hay = this._matchCase ? disp : disp.toLowerCase();
                const matched = this._matchEntireCell ? hay === needle : hay.includes(needle);
                if (matched) {
                    results.push(new LocalRange(this._sheet, r, c, 1, 1));
                }
            }
        }
        this._matches = results;
        return results;
    }

    findNext() {
        const list = this._computeMatches();
        if (this._cursor >= list.length) return null;
        return list[this._cursor++];
    }

    findAll() {
        return this._computeMatches();
    }
}

module.exports = {
    LocalDriveStore,
    LOCAL_DRIVE_BASE,
    DRIVE_FILES_ROOT,
    STATE_DIR,
    TRASH_DIR,
    INDEX_PATH,
    PROPS_PATH,
    MIME_SHEETS,
    MIME_FOLDER,
    SHEET_EXT,
    formatDateInTz,
    setDateConstructor,
    cellDisplayValue,
    displayNameFromFilename
};
