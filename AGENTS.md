# MYG-Outing Project Rules

Extends the global local-first testing, browser review, and production release rules with MYG-Outing specifics:

## Local Preview & Simulation
- **Start local preview + simulated GAS/Drive/Sheets:** `npm run local` (`http://localhost:3000`)
- **Local Drive & Sheets web inspector:** `http://localhost:3000/local-drive`
- **Reset local Drive & Sheets seed data:** `npm run local:reset`
- **Default local admin password:** `admin123` (stored in `local-drive/_state/script-properties.json`)
- **Production GitHub repo:** `weronedatabase-tech/MYG-Outing` (never push until user approves)

## MYG-Outing Production Compatibility Checklist
- **Google Apps Script (`backend/Code.js`, `backend/config.js`)**: Must stay pure GAS V8 (`DriveApp`, `SpreadsheetApp`, `PropertiesService`, `CacheService`, `LockService`, `ContentService`, `Utilities`, `Session`, `ScriptApp`). Never place local-only scripts inside `backend/` because `.github/workflows/deploy-gas.yml` deploys `./backend` directly.
- **Google Drive & Google Sheets**: Preserve folder conventions (`01. Template Files`, `YYYYMMDD_<EventName>`), required tabs (`OutingInformation`, `Trainee Attendance`, `Volunteer Attendance`, `MISC PriVol`, `Lookup`), column positions/headers, date parsing, and formula preservation.
- **Static Allowlist & Pages**: Keep `ALLOWED_ROOT_FILES` in `server.js` synced with `.github/workflows/deploy-pages.yml` if root HTML/static files are added or renamed. Keep `local-drive/` gitignored.
