/**
 * Seed Generator for Local Google Drive & Google Sheets Copies
 *
 * Usage:
 *   node local-dev/seed-drive.js          (creates local-drive/ if missing)
 *   node local-dev/seed-drive.js --force  (wipes & resets local-drive/ to clean seed data)
 */

const fs = require('fs');
const path = require('path');
const {
    LocalDriveStore,
    LOCAL_DRIVE_BASE,
    DRIVE_FILES_ROOT,
    STATE_DIR,
    TRASH_DIR,
    PROPS_PATH,
    SHEET_EXT,
    formatDateInTz
} = require('./drive-store.js');

const PROJECTS = [
    'Project A (MYG)',
    'Project B (Yishun)',
    'Project C (Tampines)',
    'Befrienders'
];

// Master Roster: Trainees
// Columns:
// 0: Trainee Name | 1: Project | 2: Attending (Y/N) | 3: Meeting Location | 4: No. of Caregivers
// 5: Caregiver Name | 6: Meeting Fetching | 7: Dismissal Location | 8: Dismissal Fetching
// 9: Dietary Restrictions | 10: Remarks | 11: Outing Grouping | 12: Primary Volunteer
// 13: Notes | 14: Vol Paired | 15: 1-on-1 / Pairing Considerations | 16: [Sys] Gone Home | 17: [Att] Meeting
const TRAINEE_HEADERS = [
    'Trainee Name',
    'Project',
    'Attending (Y/N)',
    'Meeting Location',
    'No. of Caregivers',
    'Caregiver Name',
    'Meeting Fetching',
    'Dismissal Location',
    'Dismissal Fetching',
    'Dietary Restrictions',
    'Remarks',
    'Outing Grouping',
    'Primary Volunteer',
    'Notes',
    'Vol Paired',
    '1-on-1 / Pairing Considerations',
    '[Sys] Gone Home',
    '[Att] Meeting'
];

const VOLUNTEER_HEADERS = [
    'Volunteer Name',
    'Project',
    'Attending (Y/N)',
    'Meeting Location',
    'Dismissal Location',
    'Paired Trainee',
    'Outing Grouping',
    'Remarks',
    'Group IC',
    'Meeting IC',
    'Dismissal IC'
];

const MISC_HEADERS = [
    'Trainee Name',
    'CG Contact',
    'Outing Pairing',
    'Backup Vol',
    'Default Group'
];

const MASTER_TRAINEES = [
    { name: 'Aiden Tan', project: 'Project A (MYG)', cgName: 'Mdm Lim (Mother)', cgContact: 'Mdm Lim +65 9123 4567', priVol: 'Rachel Lim', bakVol: 'Marcus Ng', defGroup: '1', dietary: 'No Seafood', remark: 'Loves taking photos; prefers shade', oneOnOne: 'Yes - Needs 1-on-1 supervision near water' },
    { name: 'Beatrice Koh', project: 'Project A (MYG)', cgName: 'Mr Koh (Father)', cgContact: 'Mr Koh 9234 5678', priVol: 'Daniel Wong', bakVol: 'Chloe Tan', defGroup: '1', dietary: 'None', remark: 'Very cheerful and independent', oneOnOne: '' },
    { name: 'Caleb Lim', project: 'Project A (MYG)', cgName: 'Mrs Lim (Mother)', cgContact: 'Mrs Lim 8345 6789', priVol: 'Chloe Tan', bakVol: 'Rachel Lim', defGroup: '1', dietary: 'Halal', remark: 'Brings own water bottle', oneOnOne: '' },
    { name: 'Danish Rahman', project: 'Project B (Yishun)', cgName: 'Encik Rahman (Father)', cgContact: 'Encik Rahman +65 9456 7890', priVol: 'Farah Aziz', bakVol: 'Kevin Chia', defGroup: '2', dietary: 'Halal', remark: 'Needs short breaks during long walks', oneOnOne: 'Yes - Easily overwhelmed in loud crowds' },
    { name: 'Esther Goh', project: 'Project B (Yishun)', cgName: 'Mdm Goh (Aunt)', cgContact: 'Mdm Goh 9567 8901', priVol: 'Kevin Chia', bakVol: 'Farah Aziz', defGroup: '2', dietary: 'Vegetarian', remark: 'Enjoys music and group games', oneOnOne: '' },
    { name: 'Felix Ong', project: 'Project B (Yishun)', cgName: 'Mr Ong (Brother)', cgContact: 'Mr Ong 8678 9012', priVol: 'Sarah Lee', bakVol: 'Jason Teo', defGroup: '2', dietary: 'None', remark: '', oneOnOne: '' },
    { name: 'Grace Chua', project: 'Project C (Tampines)', cgName: 'Mrs Chua (Mother)', cgContact: 'Mrs Chua 9789 0123', priVol: 'Jason Teo', bakVol: 'Priya Nair', defGroup: '3', dietary: 'No Peanuts', remark: 'Carries EpiPen in sling bag', oneOnOne: 'Yes - Nut allergy alert' },
    { name: 'Haziq Ismail', project: 'Project C (Tampines)', cgName: 'Puan Siti (Mother)', cgContact: 'Puan Siti 8890 1234', priVol: 'Priya Nair', bakVol: 'Wei Ming', defGroup: '3', dietary: 'Halal', remark: 'Friendly with new volunteers', oneOnOne: '' },
    { name: 'Iris Yeo', project: 'Project C (Tampines)', cgName: 'Mr Yeo (Father)', cgContact: 'Mr Yeo 9012 3456', priVol: 'Wei Ming', bakVol: 'Sarah Lee', defGroup: '3', dietary: 'None', remark: 'Prefers window seat on bus', oneOnOne: '' },
    { name: 'Jovin Sim', project: 'Befrienders', cgName: 'Mdm Sim (Mother)', cgContact: 'Mdm Sim 9111 2233', priVol: 'Marcus Ng', bakVol: 'Daniel Wong', defGroup: '4', dietary: 'No Beef', remark: 'Wheelchair user — ensure accessible route', oneOnOne: 'Yes - Wheelchair assistance' },
    { name: 'Kaitlyn Ho', project: 'Befrienders', cgName: 'Mrs Ho (Mother)', cgContact: 'Mrs Ho 8222 3344', priVol: 'Hannah Chew', bakVol: 'Marcus Ng', defGroup: '4', dietary: 'None', remark: '', oneOnOne: '' },
    { name: 'Lucas Phua', project: 'Project A (MYG)', cgName: 'Mr Phua (Father)', cgContact: 'Mr Phua 9333 4455', priVol: 'Daniel Wong', bakVol: 'Hannah Chew', defGroup: '4', dietary: 'None', remark: 'Pending caregiver confirmation', oneOnOne: '' },
    { name: 'Mei Ling Tan', project: 'Project B (Yishun)', cgName: 'Mdm Tan (Mother)', cgContact: 'Mdm Tan 8444 5566', priVol: 'Farah Aziz', bakVol: 'Sarah Lee', defGroup: '2', dietary: 'Vegetarian', remark: '', oneOnOne: '' }
];

const MASTER_VOLUNTEERS = [
    { name: 'Rachel Lim', project: 'Project A (MYG)', remark: 'First-aid certified' },
    { name: 'Daniel Wong', project: 'Project A (MYG)', remark: 'Experienced bus IC' },
    { name: 'Chloe Tan', project: 'Project A (MYG)', remark: '' },
    { name: 'Farah Aziz', project: 'Project B (Yishun)', remark: 'Fluent in Malay & English' },
    { name: 'Kevin Chia', project: 'Project B (Yishun)', remark: '' },
    { name: 'Sarah Lee', project: 'Project B (Yishun)', remark: 'Photography volunteer' },
    { name: 'Jason Teo', project: 'Project C (Tampines)', remark: 'Group lead' },
    { name: 'Priya Nair', project: 'Project C (Tampines)', remark: '' },
    { name: 'Wei Ming', project: 'Project C (Tampines)', remark: '' },
    { name: 'Marcus Ng', project: 'Befrienders', remark: 'Wheelchair trained' },
    { name: 'Hannah Chew', project: 'Befrienders', remark: 'New volunteer' }
];

function dateOffset(daysFromToday) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + daysFromToday);
    return d;
}

function makeDateCell(d) {
    return {
        __type: 'Date',
        iso: d.toISOString(),
        display: formatDateInTz(d, 'Asia/Singapore', 'dd MMM yyyy')
    };
}

function buildOutingInfoSheet({ eventName, dateObj, meetRows, dismissRows, reminderLines }) {
    const rows = Array.from({ length: 25 }, () => new Array(10).fill(''));
    rows[0][1] = 'WhatsApp Reminder Template';
    (reminderLines || []).forEach((line, idx) => {
        if (idx + 1 < 25) rows[idx + 1][1] = line;
    });

    // F4:G5 metadata (col index 5 = F, 6 = G, 7 = H)
    rows[3][5] = 'Name of Outing';
    rows[3][6] = eventName;
    rows[4][5] = 'Date';
    rows[4][6] = dateObj ? makeDateCell(dateObj) : '';

    // F7:H11 Meeting Locations
    rows[6][5] = 'Meeting Location';
    rows[6][6] = 'Time';
    rows[6][7] = 'Bus';
    for (let i = 0; i < 4; i++) {
        const m = meetRows[i] || ['', '', false];
        rows[7 + i][5] = m[0];
        rows[7 + i][6] = m[1];
        rows[7 + i][7] = Boolean(m[2]);
    }

    // F12:H16 Dismissal Locations
    rows[11][5] = 'Dismissal Location';
    rows[11][6] = 'Time';
    rows[11][7] = 'Bus';
    for (let i = 0; i < 4; i++) {
        const d = dismissRows[i] || ['', '', false];
        rows[12 + i][5] = d[0];
        rows[12 + i][6] = d[1];
        rows[12 + i][7] = Boolean(d[2]);
    }

    rows[16][5] = 'Timeline';
    rows[17][5] = '09:00 - Assemble & Attendance';
    rows[18][5] = '10:00 - Main Activity';
    rows[19][5] = '12:30 - Lunch';
    rows[20][5] = '15:30 - Wrap-up & Dismissal';

    return {
        name: 'OutingInformation',
        maxRows: 30,
        maxCols: 12,
        rows,
        formulas: []
    };
}

function buildMiscSheet() {
    const rows = [
        MISC_HEADERS,
        ...MASTER_TRAINEES.map(t => [t.name, t.cgContact, t.priVol, t.bakVol, t.defGroup])
    ];
    return { name: 'MISC PriVol', maxRows: 50, maxCols: 10, rows, formulas: [] };
}

function buildLookupSheet() {
    const rows = [
        ['Project'],
        ...PROJECTS.map(p => [p])
    ];
    return { name: 'Lookup', maxRows: 30, maxCols: 5, rows, formulas: [] };
}

function buildTemplateWorkbook() {
    const infoSheet = buildOutingInfoSheet({
        eventName: '[Event Name]',
        dateObj: null,
        meetRows: [
            ['Bishan MRT', '09:00', true],
            ['Woodlands MRT', '08:45', true],
            ['Direct to Venue', '09:30', false],
            ['', '', false]
        ],
        dismissRows: [
            ['Bishan MRT', '16:30', true],
            ['Woodlands MRT', '16:45', true],
            ['Direct from Venue', '16:00', false],
            ['', '', false]
        ],
        reminderLines: [
            'Hi Volunteers! 👋',
            '',
            'Friendly reminder to submit your attendance for our upcoming MINDS MYG outing.',
            'Please fill in your Meeting & Dismissal locations as soon as possible.',
            '',
            'Thank you for making our trainees smile! 💙'
        ]
    });

    const tRows = [
        TRAINEE_HEADERS,
        ...MASTER_TRAINEES.map(t => [
            t.name, t.project, '', '', 0, t.cgName, '', '', '', t.dietary, t.remark, '', t.priVol, '', '', t.oneOnOne, false, false
        ])
    ];

    const vRows = [
        VOLUNTEER_HEADERS,
        ...MASTER_VOLUNTEERS.map(v => [
            v.name, v.project, '', '', '', '', '', v.remark, false, false, false
        ])
    ];

    return {
        title: 'Outing Template',
        timeZone: 'Asia/Singapore',
        sheets: [
            infoSheet,
            { name: 'Trainee Attendance', maxRows: 100, maxCols: 26, rows: tRows, formulas: [] },
            { name: 'Volunteer Attendance', maxRows: 100, maxCols: 20, rows: vRows, formulas: [] },
            buildMiscSheet(),
            buildLookupSheet()
        ]
    };
}

function buildGardensOutingWorkbook(dateObj) {
    const prettyDate = formatDateInTz(dateObj, 'Asia/Singapore', 'dd MMM yyyy');
    const infoSheet = buildOutingInfoSheet({
        eventName: 'Gardens by the Bay Outing',
        dateObj,
        meetRows: [
            ['Bishan MRT', '09:00', true],
            ['Woodlands MRT', '08:45', true],
            ['Direct to Venue', '09:30', false],
            ['', '', false]
        ],
        dismissRows: [
            ['Bishan MRT', '16:30', true],
            ['Woodlands MRT', '16:45', true],
            ['Direct from Venue', '16:00', false],
            ['', '', false]
        ],
        reminderLines: [
            `Hi Volunteers! 🌿`,
            ``,
            `We're excited for our Gardens by the Bay Outing on ${prettyDate}!`,
            `📍 Meeting Points:`,
            `• Bishan MRT (09:00 - Chartered Bus)`,
            `• Woodlands MRT (08:45 - Chartered Bus)`,
            `• Direct to Venue (09:30)`,
            ``,
            `Please wear comfortable walking shoes and bring a poncho/umbrella.`
        ]
    });

    const tHeaders = [...TRAINEE_HEADERS, '[Att] Lunch', '[Bus] Bishan MRT', '[Bus] Woodlands MRT'];
    const tOverrides = {
        'Aiden Tan':     { att: 'Y', meet: 'Bishan MRT', cg: 1, mFetch: 'Mother dropping off at Exit C', dis: 'Bishan MRT', dFetch: 'Mother fetching at 4:30pm', grp: '1', vol: 'Rachel Lim', gh: false, attM: true, attL: true, busB: 'Bus 1', busW: '' },
        'Beatrice Koh':  { att: 'Y', meet: 'Bishan MRT', cg: 0, mFetch: 'Independent via MRT', dis: 'Bishan MRT', dFetch: 'Father fetching', grp: '1', vol: 'Daniel Wong', gh: false, attM: true, attL: false, busB: 'Bus 1', busW: '' },
        'Caleb Lim':     { att: 'Y', meet: 'Direct to Venue', cg: 1, mFetch: 'Arriving by taxi', dis: 'Direct from Venue', dFetch: 'Mother fetching at entrance', grp: '1', vol: 'Chloe Tan', gh: false, attM: true, attL: true, busB: '', busW: '' },
        'Danish Rahman': { att: 'Y', meet: 'Woodlands MRT', cg: 0, mFetch: 'Father dropping off', dis: 'Woodlands MRT', dFetch: 'Father fetching', grp: '2', vol: 'Farah Aziz', gh: false, attM: true, attL: false, busB: '', busW: 'Bus 1' },
        'Esther Goh':    { att: 'Y', meet: 'Woodlands MRT', cg: 2, mFetch: 'Aunt + Cousin joining', dis: 'Woodlands MRT', dFetch: 'Leaving with Aunt', grp: '2', vol: 'Kevin Chia', gh: false, attM: false, attL: false, busB: '', busW: 'Bus 1' },
        'Felix Ong':     { att: 'Y', meet: 'Bishan MRT', cg: 0, mFetch: '', dis: 'Bishan MRT', dFetch: '', grp: '2', vol: '', gh: false, attM: true, attL: false, busB: 'Bus 2', busW: '' }, // Intentionally unpaired to test Unpaired badge!
        'Grace Chua':    { att: 'Y', meet: 'Direct to Venue', cg: 1, mFetch: 'Mother driving', dis: 'Direct from Venue', dFetch: 'Mother driving', grp: '3', vol: 'Jason Teo', gh: false, attM: true, attL: true, busB: '', busW: '' },
        'Haziq Ismail':  { att: 'Y', meet: 'Bishan MRT', cg: 0, mFetch: '', dis: 'Bishan MRT', dFetch: '', grp: '3', vol: 'Priya Nair', gh: false, attM: false, attL: false, busB: 'Bus 1', busW: '' },
        'Iris Yeo':      { att: 'Y', meet: 'Woodlands MRT', cg: 0, mFetch: '', dis: 'Woodlands MRT', dFetch: '', grp: '', vol: '', gh: false, attM: false, attL: false, busB: '', busW: '' }, // Unpaired & ungrouped!
        'Jovin Sim':     { att: 'Y', meet: 'Direct to Venue', cg: 1, mFetch: 'Accessible van dropoff', dis: 'Direct from Venue', dFetch: 'Accessible van pickup', grp: '4', vol: 'Marcus Ng, Hannah Chew', gh: false, attM: true, attL: true, busB: '', busW: '' },
        'Kaitlyn Ho':    { att: 'N', meet: '', cg: 0, mFetch: '', dis: '', dFetch: '', grp: '', vol: '', gh: false, attM: false, attL: false, busB: '', busW: '' },
        'Lucas Phua':    { att: '', meet: '', cg: 0, mFetch: '', dis: '', dFetch: '', grp: '', vol: '', gh: false, attM: false, attL: false, busB: '', busW: '' },
        'Mei Ling Tan':  { att: '', meet: '', cg: 0, mFetch: '', dis: '', dFetch: '', grp: '', vol: '', gh: false, attM: false, attL: false, busB: '', busW: '' }
    };

    const tRows = [
        tHeaders,
        ...MASTER_TRAINEES.map(t => {
            const o = tOverrides[t.name] || {};
            return [
                t.name, t.project, o.att ?? '', o.meet ?? '', o.cg ?? 0, t.cgName,
                o.mFetch ?? '', o.dis ?? '', o.dFetch ?? '', t.dietary, t.remark,
                o.grp ?? '', t.priVol, '', o.vol ?? '', t.oneOnOne,
                Boolean(o.gh), Boolean(o.attM), Boolean(o.attL), o.busB ?? '', o.busW ?? ''
            ];
        })
    ];

    const vOverrides = {
        'Rachel Lim':  { att: 'Y', meet: 'Bishan MRT', dis: 'Bishan MRT', pt: 'Aiden Tan', grp: '1', gIC: true, mIC: true, dIC: false },
        'Daniel Wong': { att: 'Y', meet: 'Bishan MRT', dis: 'Bishan MRT', pt: 'Beatrice Koh', grp: '1', gIC: false, mIC: false, dIC: true },
        'Chloe Tan':   { att: 'Y', meet: 'Direct to Venue', dis: 'Direct from Venue', pt: 'Caleb Lim', grp: '1', gIC: false, mIC: true, dIC: true },
        'Farah Aziz':  { att: 'Y', meet: 'Woodlands MRT', dis: 'Woodlands MRT', pt: 'Danish Rahman', grp: '2', gIC: true, mIC: true, dIC: true },
        'Kevin Chia':  { att: 'Y', meet: 'Woodlands MRT', dis: 'Woodlands MRT', pt: 'Esther Goh', grp: '2', gIC: false, mIC: false, dIC: false },
        'Sarah Lee':   { att: 'Y', meet: 'Bishan MRT', dis: 'Bishan MRT', pt: '', grp: '', gIC: false, mIC: false, dIC: false }, // Available unpaired volunteer
        'Jason Teo':   { att: 'Y', meet: 'Direct to Venue', dis: 'Direct from Venue', pt: 'Grace Chua', grp: '3', gIC: true, mIC: false, dIC: false },
        'Priya Nair':  { att: 'Y', meet: 'Bishan MRT', dis: 'Bishan MRT', pt: 'Haziq Ismail', grp: '3', gIC: false, mIC: false, dIC: false },
        'Wei Ming':    { att: 'Y', meet: 'Woodlands MRT', dis: 'Woodlands MRT', pt: '', grp: '', gIC: false, mIC: false, dIC: false }, // Available unpaired volunteer
        'Marcus Ng':   { att: 'Y', meet: 'Direct to Venue', dis: 'Direct from Venue', pt: 'Jovin Sim', grp: '4', gIC: true, mIC: false, dIC: false },
        'Hannah Chew': { att: 'Y', meet: 'Direct to Venue', dis: 'Direct from Venue', pt: 'Jovin Sim', grp: '4', gIC: false, mIC: false, dIC: false }
    };

    const vRows = [
        VOLUNTEER_HEADERS,
        ...MASTER_VOLUNTEERS.map(v => {
            const o = vOverrides[v.name] || {};
            return [
                v.name, v.project, o.att ?? '', o.meet ?? '', o.dis ?? '',
                o.pt ?? '', o.grp ?? '', v.remark, Boolean(o.gIC), Boolean(o.mIC), Boolean(o.dIC)
            ];
        })
    ];

    return {
        title: `Gardens by the Bay Outing ${prettyDate}`,
        timeZone: 'Asia/Singapore',
        sheets: [
            infoSheet,
            { name: 'Trainee Attendance', maxRows: 100, maxCols: 26, rows: tRows, formulas: [] },
            { name: 'Volunteer Attendance', maxRows: 100, maxCols: 20, rows: vRows, formulas: [] },
            buildMiscSheet(),
            buildLookupSheet()
        ]
    };
}

function buildZooOutingWorkbook(dateObj) {
    const prettyDate = formatDateInTz(dateObj, 'Asia/Singapore', 'dd MMM yyyy');
    const infoSheet = buildOutingInfoSheet({
        eventName: 'Singapore Zoo Outing',
        dateObj,
        meetRows: [
            ['Ang Mo Kio MRT', '08:30', true],
            ['Direct to Zoo Entrance', '09:15', false],
            ['', '', false],
            ['', '', false]
        ],
        dismissRows: [
            ['Ang Mo Kio MRT', '16:00', true],
            ['Direct from Zoo Entrance', '15:30', false],
            ['', '', false],
            ['', '', false]
        ],
        reminderLines: [
            `Hi Team! 🦁`,
            ``,
            `Singapore Zoo Outing is coming up on ${prettyDate}!`,
            `This outing is ready for Auto Pair & Auto Group testing.`,
            `Please bring sunblock, cap, and plenty of water!`
        ]
    });

    // Attendees confirmed, but intentionally UNPAIRED & UNGROUPED so Auto Pair / Auto Group can be tested immediately
    const attendingNames = new Set(['Aiden Tan', 'Beatrice Koh', 'Caleb Lim', 'Danish Rahman', 'Esther Goh', 'Grace Chua', 'Haziq Ismail', 'Jovin Sim']);
    const tRows = [
        TRAINEE_HEADERS,
        ...MASTER_TRAINEES.map((t, idx) => {
            const att = attendingNames.has(t.name) ? 'Y' : (idx === 10 ? 'N' : '');
            const meet = att === 'Y' ? (idx % 2 === 0 ? 'Ang Mo Kio MRT' : 'Direct to Zoo Entrance') : '';
            const dis = att === 'Y' ? (idx % 2 === 0 ? 'Ang Mo Kio MRT' : 'Direct from Zoo Entrance') : '';
            return [
                t.name, t.project, att, meet, att === 'Y' && idx % 3 === 0 ? 1 : 0, t.cgName,
                '', dis, '', t.dietary, t.remark, '', t.priVol, '', '', t.oneOnOne, false, false
            ];
        })
    ];

    const vRows = [
        VOLUNTEER_HEADERS,
        ...MASTER_VOLUNTEERS.map((v, idx) => {
            const att = idx < 9 ? 'Y' : '';
            const meet = att === 'Y' ? (idx % 2 === 0 ? 'Ang Mo Kio MRT' : 'Direct to Zoo Entrance') : '';
            const dis = att === 'Y' ? (idx % 2 === 0 ? 'Ang Mo Kio MRT' : 'Direct from Zoo Entrance') : '';
            return [
                v.name, v.project, att, meet, dis, '', '', v.remark, false, false, false
            ];
        })
    ];

    return {
        title: `Singapore Zoo Outing ${prettyDate}`,
        timeZone: 'Asia/Singapore',
        sheets: [
            infoSheet,
            { name: 'Trainee Attendance', maxRows: 100, maxCols: 26, rows: tRows, formulas: [] },
            { name: 'Volunteer Attendance', maxRows: 100, maxCols: 20, rows: vRows, formulas: [] },
            buildMiscSheet(),
            buildLookupSheet()
        ]
    };
}

function buildPastOutingWorkbook(dateObj) {
    const prettyDate = formatDateInTz(dateObj, 'Asia/Singapore', 'dd MMM yyyy');
    const infoSheet = buildOutingInfoSheet({
        eventName: 'Sentosa Beach Outing',
        dateObj,
        meetRows: [['HarbourFront MRT', '09:00', false], ['', '', false], ['', '', false], ['', '', false]],
        dismissRows: [['HarbourFront MRT', '15:30', false], ['', '', false], ['', '', false], ['', '', false]],
        reminderLines: [`Past outing archive (${prettyDate}) — filtered out from active outings dropdown.`]
    });
    return {
        title: `Sentosa Beach Outing ${prettyDate}`,
        timeZone: 'Asia/Singapore',
        sheets: [
            infoSheet,
            { name: 'Trainee Attendance', maxRows: 50, maxCols: 20, rows: [TRAINEE_HEADERS], formulas: [] },
            { name: 'Volunteer Attendance', maxRows: 50, maxCols: 20, rows: [VOLUNTEER_HEADERS], formulas: [] },
            buildMiscSheet(),
            buildLookupSheet()
        ]
    };
}

function writeJson(filePath, obj) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
}

function seedLocalDrive({ force = false } = {}) {
    const templateDir = path.join(DRIVE_FILES_ROOT, '01. Template Files');
    if (!force && fs.existsSync(templateDir) && fs.existsSync(PROPS_PATH)) {
        // Already seeded
        const store = new LocalDriveStore();
        store.syncIndexWithDisk();
        return { seeded: false, driveRoot: DRIVE_FILES_ROOT };
    }

    if (force && fs.existsSync(LOCAL_DRIVE_BASE)) {
        fs.rmSync(LOCAL_DRIVE_BASE, { recursive: true, force: true });
    }

    fs.mkdirSync(DRIVE_FILES_ROOT, { recursive: true });
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.mkdirSync(TRASH_DIR, { recursive: true });

    // 1. Template Folder
    fs.mkdirSync(templateDir, { recursive: true });
    writeJson(path.join(templateDir, `Outing Template${SHEET_EXT}`), buildTemplateWorkbook());
    fs.writeFileSync(
        path.join(templateDir, 'Volunteer_Briefing_Notes.txt'),
        'MINDS MYG Outing Briefing Checklist\n1. Verify trainee dietary & allergy notes.\n2. Confirm meeting & dismissal points.\n3. Mark live attendance at every juncture.\n',
        'utf8'
    );

    // 2. Upcoming Outing 1 (Today + 4 days)
    const d1 = dateOffset(4);
    const d1Code = formatDateInTz(d1, 'Asia/Singapore', 'yyyyMMdd');
    const d1Pretty = formatDateInTz(d1, 'Asia/Singapore', 'dd MMM yyyy');
    const dir1 = path.join(DRIVE_FILES_ROOT, `${d1Code}_Gardens by the Bay Outing`);
    fs.mkdirSync(dir1, { recursive: true });
    writeJson(path.join(dir1, `Gardens by the Bay Outing ${d1Pretty}${SHEET_EXT}`), buildGardensOutingWorkbook(d1));
    fs.copyFileSync(
        path.join(templateDir, 'Volunteer_Briefing_Notes.txt'),
        path.join(dir1, 'Volunteer_Briefing_Notes.txt')
    );

    // 3. Upcoming Outing 2 (Today + 11 days)
    const d2 = dateOffset(11);
    const d2Code = formatDateInTz(d2, 'Asia/Singapore', 'yyyyMMdd');
    const d2Pretty = formatDateInTz(d2, 'Asia/Singapore', 'dd MMM yyyy');
    const dir2 = path.join(DRIVE_FILES_ROOT, `${d2Code}_Singapore Zoo Outing`);
    fs.mkdirSync(dir2, { recursive: true });
    writeJson(path.join(dir2, `Singapore Zoo Outing ${d2Pretty}${SHEET_EXT}`), buildZooOutingWorkbook(d2));
    fs.copyFileSync(
        path.join(templateDir, 'Volunteer_Briefing_Notes.txt'),
        path.join(dir2, 'Volunteer_Briefing_Notes.txt')
    );

    // 4. Past Outing Archive (Today - 10 days — tests date threshold filtering)
    const dPast = dateOffset(-10);
    const dPastCode = formatDateInTz(dPast, 'Asia/Singapore', 'yyyyMMdd');
    const dPastPretty = formatDateInTz(dPast, 'Asia/Singapore', 'dd MMM yyyy');
    const dirPast = path.join(DRIVE_FILES_ROOT, `${dPastCode}_Sentosa Beach Outing`);
    fs.mkdirSync(dirPast, { recursive: true });
    writeJson(path.join(dirPast, `Sentosa Beach Outing ${dPastPretty}${SHEET_EXT}`), buildPastOutingWorkbook(dPast));

    // 5. Simulated GAS Script Properties (Default Admin password + Default Settings)
    const defaultProps = {
        Admin: 'admin123',
        VOL_APP_SETTINGS: JSON.stringify({
            traineeCols: [
                'Trainee Name',
                'Attending (Y/N)',
                'Meeting Location',
                'No. of Caregivers',
                'Meeting Fetching',
                'Dismissal Location',
                'Dismissal Fetching',
                'Dietary Restrictions',
                'Remarks',
                'Vol Paired'
            ],
            volCols: [
                'Volunteer Name',
                'Project',
                'Attending (Y/N)',
                'Meeting Location',
                'Dismissal Location',
                'Remarks'
            ]
        })
    };
    writeJson(PROPS_PATH, defaultProps);

    // 6. Build Drive ID index
    const store = new LocalDriveStore();
    store.syncIndexWithDisk();

    return {
        seeded: true,
        driveRoot: DRIVE_FILES_ROOT,
        outings: [
            `${d1Code}_Gardens by the Bay Outing`,
            `${d2Code}_Singapore Zoo Outing`,
            `${dPastCode}_Sentosa Beach Outing (Past Archive)`
        ]
    };
}

if (require.main === module) {
    const force = process.argv.includes('--force') || process.argv.includes('-f');
    const result = seedLocalDrive({ force });
    if (result.seeded) {
        console.log(`[LOCAL DRIVE] Seeded fresh local Google Drive & Sheets at: ${result.driveRoot}`);
        console.log(`[LOCAL DRIVE] Outings created:\n  - ${result.outings.join('\n  - ')}`);
        console.log(`[LOCAL DRIVE] Default Admin Password: admin123`);
    } else {
        console.log(`[LOCAL DRIVE] Existing local Drive detected at: ${result.driveRoot} (use --force to reset)`);
    }
}

module.exports = { seedLocalDrive };
