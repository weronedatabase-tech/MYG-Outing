let currentManualPairingSheetUrl = null;
let manualPairingData = { trainees: [], volunteers: [], priVolMap: new Map() };
let pendingPairingUpdates = [];
let inFlightPairingUpdates = [];
let isManualPairingSyncing = false;
let manualPairingSyncTimeout = null;
let manualPairingPollInterval = null;
let lastPairingLocalChange = 0;
const pairingCardTimers = new Map();

let isFilteredManualPairingMode = false;
let filteredManualPairingSourceView = null;
let showOnlyUnpairedVols = false;

function hasLocalOrInFlightPairingUpdates() {
return pendingPairingUpdates.length > 0 || inFlightPairingUpdates.length > 0;
}

function isPairingOpPendingOrInFlight(traineeName, volName) {
const tNorm = String(traineeName || '').toLowerCase().trim();
const vNorm = String(volName || '').toLowerCase().trim();
const check = (list) => list.some(p => {
if (String(p.traineeName || '').toLowerCase().trim() !== tNorm) return false;
if (!p.op || !vNorm) return true;
return String(p.volName || '').toLowerCase().trim() === vNorm;
});
return check(pendingPairingUpdates) || check(inFlightPairingUpdates);
}

function queuePairingOp(traineeName, op, volName, volPaired) {
const idx = pendingPairingUpdates.findIndex(u =>
u.traineeName === traineeName &&
u.op &&
String(u.volName || '').toLowerCase() === String(volName || '').toLowerCase()
);
const entry = { traineeName, op, volName, volPaired };
if (idx > -1) {
pendingPairingUpdates[idx] = entry;
} else {
pendingPairingUpdates.push(entry);
}
}

function applyPairingDeltaToList(currentStr, op, volName) {
const vols = currentStr ? currentStr.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
const vNorm = String(volName || '').toLowerCase().trim();
if (!vNorm) return vols.join(', ');
if (op === 'add') {
if (!vols.some(v => v.toLowerCase() === vNorm)) vols.push(volName.trim());
} else if (op === 'remove') {
return vols.filter(v => v.toLowerCase() !== vNorm).join(', ');
}
return vols.join(', ');
}

// ==========================================
// MANUAL PAIRING LOGIC
// ==========================================

function syncPairingFilterCheckboxes() {
const volChk = document.getElementById('toggleVolUnpairedChk');
if (volChk) volChk.checked = !!showOnlyUnpairedVols;
const traineeChk = document.getElementById('toggleTraineeUnpairedChk');
if (traineeChk) traineeChk.checked = !!isFilteredManualPairingMode;
}

function openManualPairing(url) {
if(!url) return;

currentActiveView = 'manual-pairing';
isFilteredManualPairingMode = false;
showOnlyUnpairedVols = false;
currentManualPairingSheetUrl = url;
syncPairingFilterCheckboxes();

loadManualPairingData();
}

function openFilteredManualPairing(url, source = null, filterVols = false) {
if(!url) return;

if (!isAdminAuthenticated) {
requestAccess(null, () => openFilteredManualPairing(url, source, filterVols));
return;
}

currentActiveView = 'manual-pairing';
filteredManualPairingSourceView = source;
isFilteredManualPairingMode = true;
showOnlyUnpairedVols = !!filterVols;
currentManualPairingSheetUrl = url;
syncPairingFilterCheckboxes();

loadManualPairingData();
}

function loadManualPairingData() {
const overlay = document.getElementById('manualPairingLoadingOverlay');
if(overlay) overlay.classList.remove('hidden');

if (typeof window.collabSetContext === 'function') {
window.collabSetContext('pairing', currentManualPairingSheetUrl);
}

const isTrackerModal = !!document.getElementById('trackerPairingModal');

apiCall('fetchManualPairingData', { sheetUrl: currentManualPairingSheetUrl }).then(res => {
if(overlay) overlay.classList.add('hidden');
if (res && res.success && res.data) {
manualPairingData = res.data;
renderManualPairings();
startManualPairingPolling();
} else {
const errMsg = (res && res.message) ? res.message : 'Unable to load pairing data.';
if (isTrackerModal) {
if (typeof showFlashMessage === 'function') {
showFlashMessage('pairingGlobalStatus', `Error: ${errMsg}`, 'error');
}
const sourcePool = document.getElementById('dnd-source-pool');
const targetList = document.getElementById('dnd-target-list');
const retryHtml = `<div class="p-3 text-center space-y-2"><p class="text-xs text-red-600 dark:text-red-400 font-bold">${window.escapeHtml(errMsg)}</p><button type="button" onclick="loadManualPairingData()" class="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shadow-sm hover:bg-blue-600 transition-colors">Retry</button></div>`;
if (sourcePool) sourcePool.innerHTML = retryHtml;
if (targetList) targetList.innerHTML = '';
} else {
alert("Error: " + errMsg);
if (isFilteredManualPairingMode && filteredManualPairingSourceView === 'tracker.html') {
window.navigateTo('tracker.html', { url: currentManualPairingSheetUrl });
} else {
window.navigateTo('admin.html');
}
}
}
}).catch(err => {
if(overlay) overlay.classList.add('hidden');
const errMsg = (err && err.message) ? err.message : 'Connection error. Please try again.';
if (isTrackerModal) {
if (typeof showFlashMessage === 'function') {
showFlashMessage('pairingGlobalStatus', `Error: ${errMsg}`, 'error');
}
const sourcePool = document.getElementById('dnd-source-pool');
if (sourcePool) {
sourcePool.innerHTML = `<div class="p-3 text-center space-y-2"><p class="text-xs text-red-600 dark:text-red-400 font-bold">${window.escapeHtml(errMsg)}</p><button type="button" onclick="loadManualPairingData()" class="px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold shadow-sm hover:bg-blue-600 transition-colors">Retry</button></div>`;
}
} else {
alert("Error: " + errMsg);
}
});
}

function filterPairingPools() {
renderManualPairings();
}

window.toggleVolUnpairedFilter = function(forceState) {
showOnlyUnpairedVols = typeof forceState === 'boolean' ? forceState : !showOnlyUnpairedVols;
syncPairingFilterCheckboxes();
renderManualPairings();
};

window.toggleTraineeUnpairedFilter = function(forceState) {
isFilteredManualPairingMode = typeof forceState === 'boolean' ? forceState : !isFilteredManualPairingMode;
syncPairingFilterCheckboxes();
renderManualPairings();
};

function triggerManualPairingPulse(sourceName, targetName, isPaired, isRemote = false) {
setTimeout(() => {
requestAnimationFrame(() => {
const querySource = (sourceName || '').replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const queryTarget = (targetName || '').replace(/\\/g, "\\\\").replace(/"/g, '\\"');

const sourceCard = querySource ? document.querySelector(`.dnd-dropzone[data-name="${querySource}"]`) : null;
const targetCard = queryTarget ? document.querySelector(`.dnd-dropzone[data-name="${queryTarget}"]`) : null;

[sourceCard, targetCard].forEach(card => {
if (card) {
   if (!isRemote) {
       const container = card.parentElement;
       if (container) {
           const containerRect = container.getBoundingClientRect();
           const cardRect = card.getBoundingClientRect();
           
           if (cardRect.height > 0) {
               const scrollTop = container.scrollTop + (cardRect.top - containerRect.top) - (containerRect.height / 2) + (cardRect.height / 2);
               
               container.scrollTo({
                   top: scrollTop,
                   behavior: 'smooth'
               });
           }
       }
   }
   
   const pulseClass = isPaired ? 'pulse-green' : 'pulse-red';
   
   card.classList.add(pulseClass);
   setTimeout(() => {
       card.classList.remove(pulseClass);
   }, 800);
}
});
});
}, isRemote ? 50 : 150);
}

function generatePairingPillHtml(pillName, traineeName, volName, isTraineeGoneHome = false) {
const goneHomeBadge = isTraineeGoneHome ? `<i class="fa-solid fa-house-user text-blue-500 ml-1" title="Gone Home"></i>` : '';

const jsSafeTrainee = window.escapeJsAttr(traineeName);
const jsSafeVol = window.escapeJsAttr(volName);

const removeBtn = isTraineeGoneHome ? '' : `<div class="remove-x flex items-center justify-center font-bold text-[10px] bg-transparent text-red-500 shadow-none border-none hover:bg-transparent hover:text-red-700 hover:scale-125 top-0 right-1" onclick="unpairTrainee('${jsSafeTrainee}', '${jsSafeVol}')">✕</div>`;

return `<div class="relative flex w-full align-top pointer-events-auto">
<div class="bg-gray-100 dark:bg-zinc-800 border-gray-300 dark:border-zinc-600 text-gray-900 dark:text-gray-100 text-[10px] md:text-[11px] pl-2 ${isTraineeGoneHome ? 'pr-2' : 'pr-6'} py-1 rounded shadow-sm border font-bold opacity-90 leading-tight break-words whitespace-normal text-left w-full flex items-center">
<span>${window.escapeHtml(pillName)}</span>${goneHomeBadge}
</div>
${removeBtn}
</div>`;
}

function generatePairingCardHtml(item, pairedNames) {
const isVol = item.role === 'VOLUNTEER';
let pairedPills = '';

pairedNames.forEach(pairedName => {
const tName = isVol ? pairedName : item.name;
const vName = isVol ? item.name : pairedName;

let isTraineeGoneHome = false;
if (isVol) {
const traineeObj = (manualPairingData.trainees || []).find(t => t.name === tName);
if (traineeObj && traineeObj.isGoneHome) {
isTraineeGoneHome = true;
}
}

pairedPills += generatePairingPillHtml(pairedName, tName, vName, isTraineeGoneHome);
});

const htmlSafeName = window.escapeHtml(item.name);
const jsSafeName = window.escapeJsAttr(item.name);

const displayName = htmlSafeName;
const isGoneHome = item.isGoneHome === true;

// Tier 3: Workload Balance Badge on Volunteer Cards
let workloadBadge = '';
if (isVol) {
const count = pairedNames.length;
const wlColor = count === 0
    ? 'bg-gray-100 text-gray-600 border-gray-300 dark:bg-zinc-800 dark:text-gray-400 dark:border-zinc-700'
    : count === 1
        ? 'bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-900/40 dark:text-emerald-300 dark:border-emerald-700'
        : count === 2
            ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/40 dark:text-amber-300 dark:border-amber-700'
            : 'bg-red-100 text-red-700 border-red-300 dark:bg-red-900/40 dark:text-red-300 dark:border-red-700';
workloadBadge = `<span class="inline-flex shrink-0 items-center justify-center min-w-[18px] h-4 px-1 rounded-full text-[9px] font-black border ${wlColor}" title="Paired with ${count} trainee${count === 1 ? '' : 's'}">${count}</span>`;
}

let sysBadge = '';
let opacityClass = '';

if (isGoneHome) {
sysBadge = `<i class="fa-solid fa-house-user text-blue-500 dark:text-blue-400 shrink-0 text-[10px] md:text-xs ml-0.5" title="Gone Home"></i>`;
opacityClass = 'opacity-50 grayscale pointer-events-none';
} else if (item.isAttendingUnknown) {
sysBadge = `<span class="bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400 border border-yellow-200 dark:border-yellow-800 text-[8px] uppercase font-black tracking-wider px-1 py-0.5 rounded shrink-0 shadow-sm pointer-events-none whitespace-nowrap">? ATTENDING</span>`;
}

let cgBadge = '';
if (!isVol && item.caregivers > 0) {
cgBadge = `<span class="inline-flex shrink-0 items-center justify-center min-w-[16px] h-4 px-1 bg-red-500 rounded-full text-[9px] font-black text-white shadow-sm">${item.caregivers > 1 ? item.caregivers + 'C' : 'C'}</span>`;
}

let starBadge = '';
if (!isVol && item.extra && item.extra.t_one_on_one) {
const oneOnOneRaw = String(item.extra.t_one_on_one).trim().toLowerCase();
if (oneOnOneRaw !== '' && !['no', 'n', 'false', '0'].includes(oneOnOneRaw)) {
starBadge = `<i class="fa-solid fa-star text-yellow-500 shrink-0 text-xs ml-1" title="1-1 Pairing Required: ${window.escapeHtml(String(item.extra.t_one_on_one))}"></i>`;
}
}

let remarksBadge = '';
let remarkContent = null;
if (item.extra && item.extra.remark) {
remarkContent = String(item.extra.remark).trim();
}

if (remarkContent) {
remarksBadge = `<i class="fa-solid fa-note-sticky text-yellow-500 dark:text-yellow-400 shrink-0 text-xs ml-1 cursor-help" title="${window.escapeHtml(remarkContent)}"></i>`;
}

let projectInfo = '';
if (item.project) {
projectInfo = `<span class="text-[10px] text-gray-500 dark:text-gray-400 font-medium">${window.escapeHtml(item.project)}</span>`;
if (!isVol && item.group) {
projectInfo += `<span class="ml-1.5 bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/40 dark:text-orange-300 dark:border-orange-800 border px-1.5 py-0.5 rounded font-black text-[8px] uppercase shadow-sm whitespace-nowrap">Grp ${window.escapeHtml(item.group)}</span>`;
}
} else if (!isVol && item.group) {
projectInfo = `<span class="bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/40 dark:text-orange-300 dark:border-orange-800 border px-1.5 py-0.5 rounded font-black text-[8px] uppercase shadow-sm whitespace-nowrap">Grp ${window.escapeHtml(item.group)}</span>`;
}

const addBtnHtml = isGoneHome ? '' : `<button class="shrink-0 text-xs text-gray-500 dark:text-gray-400 hover:text-primary transition-colors bg-gray-50 dark:bg-black hover:bg-gray-100 dark:hover:bg-zinc-800 px-1.5 py-0.5 rounded border border-gray-200 dark:border-zinc-700 shadow-sm pointer-events-auto flex items-center justify-center font-bold" onclick="event.stopPropagation(); openQuickPairModal('${jsSafeName}', '${item.role}')">+${isVol ? 'Trn' : 'Vol'}</button>`;

return `
<div class="dnd-draggable dnd-dropzone bg-white dark:bg-zinc-900 p-2 rounded-md border border-gray-200 dark:border-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.05)] cursor-grab active:cursor-grabbing hover:border-primary transition select-none flex flex-col min-h-[70px] gap-1.5 ${opacityClass}" data-name="${htmlSafeName}" data-role="${item.role}" data-source-array="${isVol ? 'volunteers' : 'trainees'}">
<div class="flex justify-between items-center w-full gap-2">
<div class="main-name-pill font-extrabold text-[11px] md:text-[12px] text-gray-900 dark:text-white leading-tight break-words whitespace-normal flex items-center gap-1 min-w-0 flex-1">
<span class="break-words">${displayName}</span>
${workloadBadge}
${starBadge}
${remarksBadge}
${cgBadge}
${sysBadge}
</div>
${addBtnHtml}
</div>
<div class="flex flex-row items-center w-full mt-0.5">
${projectInfo}
</div>
<div class="flex flex-col pointer-events-auto bg-gray-50/50 dark:bg-black/50 p-1.5 rounded min-h-[36px] border border-dashed border-gray-200 dark:border-zinc-700 mt-1 w-full gap-1.5">
${pairedPills || `<span class="text-[9px] md:text-[10px] font-medium text-gray-400 dark:text-gray-500 mt-0.5 pointer-events-none text-center w-full py-1">Drop ${isVol ? 'trainee' : 'volunteer'} here</span>`}
</div>
</div>
`;
}

function insertPairingCardSorted(container, newCardNode, itemData, role) {
const children = Array.from(container.children).filter(c => c.classList.contains('dnd-dropzone'));
let inserted = false;

const sortFn = (aProj, aName, bProj, bName) => {
const pA = aProj ? aProj.toString().toLowerCase().trim() : "zzzz";
const pB = bProj ? bProj.toString().toLowerCase().trim() : "zzzz";
const pCmp = pA.localeCompare(pB);
if (pCmp !== 0) return pCmp;
return (aName || "").toLowerCase().localeCompare((bName || "").toLowerCase());
};

for (let child of children) {
const childName = child.getAttribute('data-name').replace(/&quot;/g, '"');
const childItem = (manualPairingData[role === 'VOLUNTEER' ? 'volunteers' : 'trainees'] || []).find(x => x.name === childName);

if (childItem) {
    if (sortFn(itemData.project, itemData.name, childItem.project, childItem.name) < 0) {
        container.insertBefore(newCardNode, child);
        inserted = true;
        break;
    }
}
}
if (!inserted) {
container.appendChild(newCardNode);
}

const emptyMsg = container.querySelector('p');
if (emptyMsg && emptyMsg.innerText.includes('No active')) {
emptyMsg.remove();
}
}

function updateGlobalUnpairedCount() {
let count = 0;
(manualPairingData.trainees || []).forEach(t => {
const att = t.attending ? String(t.attending).toLowerCase().trim() : "";
if (att === 'y' && !t.isGoneHome && (!t.volPaired || t.volPaired.trim() === '')) {
count++;
}
});
if (typeof updateUnpairedNotification === 'function') updateUnpairedNotification(count);
}

function updatePairingCardDOM(name, role) {
const arr = role === 'VOLUNTEER' ? manualPairingData.volunteers : manualPairingData.trainees;
const item = (arr || []).find(x => x.name === name);
if (!item) return;

let pairedNames = [];
if (role === 'VOLUNTEER') {
(manualPairingData.trainees || []).forEach(t => {
 if (t.volPaired) {
     const vols = t.volPaired.split(/[,|\n]+/).map(v => v.trim().toLowerCase()).filter(v => v);
     if (vols.includes(name.toLowerCase())) pairedNames.push(t.name);
 }
});
} else {
pairedNames = item.volPaired ? item.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
}

const querySafeName = item.name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const cardSelector = `.dnd-dropzone[data-name="${querySafeName}"][data-role="${role}"]`;
const timerKey = `${role}::${item.name}`;
const prevTimer = pairingCardTimers.get(timerKey);
if (prevTimer) {
clearTimeout(prevTimer);
pairingCardTimers.delete(timerKey);
}
const matchedCards = Array.from(document.querySelectorAll(cardSelector));
const existingCard = matchedCards[0] || null;
for (let i = 1; i < matchedCards.length; i++) matchedCards[i].remove();

// Check if it should be in the DOM based on current filters
let shouldBeInDOM = true;

if (role === 'VOLUNTEER' && showOnlyUnpairedVols && pairedNames.length > 0) shouldBeInDOM = false;
if (role === 'TRAINEE' && isFilteredManualPairingMode && pairedNames.length > 0) shouldBeInDOM = false;
if (role === 'TRAINEE' && item.isGoneHome && isFilteredManualPairingMode) shouldBeInDOM = false;

const volSearchQuery = document.getElementById('pairingVolSearch')?.value.toLowerCase().trim() || "";
const traSearchQuery = document.getElementById('pairingTraineeSearch')?.value.toLowerCase().trim() || "";

if (role === 'VOLUNTEER' && volSearchQuery) {
if (!item.name.toLowerCase().includes(volSearchQuery) && !(item.project && item.project.toLowerCase().includes(volSearchQuery))) {
    shouldBeInDOM = false;
}
}
if (role === 'TRAINEE' && traSearchQuery) {
if (!item.name.toLowerCase().includes(traSearchQuery) && !(item.project && item.project.toLowerCase().includes(traSearchQuery)) && !(item.group && String(item.group).toLowerCase().includes(traSearchQuery))) {
    shouldBeInDOM = false;
}
}

const att = item.attending ? String(item.attending).toLowerCase().trim() : "";
if (role === 'TRAINEE' && att !== 'y') shouldBeInDOM = false;

const newHtml = generatePairingCardHtml(item, pairedNames);

if (existingCard) {
if (!shouldBeInDOM) {
    existingCard.dataset.collapsing = '1';
    existingCard.style.overflow = 'hidden';
    existingCard.style.minHeight = '0';
    existingCard.style.transition = 'opacity 0.2s ease, height 0.3s ease, margin 0.3s ease, padding 0.3s ease';
    existingCard.style.height = existingCard.offsetHeight + 'px';
    void existingCard.offsetHeight; 
    existingCard.style.opacity = '0';
    existingCard.style.height = '0px';
    existingCard.style.margin = '0px';
    existingCard.style.padding = '0px';
    existingCard.style.border = 'none';
    const timerId = setTimeout(() => {
        pairingCardTimers.delete(timerKey);
        if (existingCard.dataset.collapsing !== '1') return;
        if (existingCard.isConnected) existingCard.remove();
        const containerId = role === 'VOLUNTEER' ? 'dnd-source-pool' : 'dnd-target-list';
        const container = document.getElementById(containerId);
        if (container && container.querySelectorAll('.dnd-dropzone').length === 0) {
            container.innerHTML = `<p class="text-[10px] text-gray-500 font-bold p-2 text-center mt-2">No active ${role === 'VOLUNTEER' ? 'volunteers' : 'trainees'} matching search.</p>`;
        }
    }, 300);
    pairingCardTimers.set(timerKey, timerId);
} else {
    const temp = document.createElement('div');
    temp.innerHTML = newHtml;
    const newCardNode = temp.firstElementChild;
    existingCard.replaceWith(newCardNode);
    uiBindLongPress(newCardNode, () => {
        const p = (manualPairingData[role === 'VOLUNTEER' ? 'volunteers' : 'trainees'] || []).find(x => x.name === item.name);
        if (p) showPersonInfo(p);
    });
    if (typeof window.applyAllCollabRemoteFocus === 'function') window.applyAllCollabRemoteFocus();
}
} else {
if (shouldBeInDOM) {
    const temp = document.createElement('div');
    temp.innerHTML = newHtml;
    const newCardNode = temp.firstElementChild;
    
    newCardNode.style.opacity = '0';
    newCardNode.style.transform = 'translateY(-10px)';
    newCardNode.style.transition = 'opacity 0.3s ease, transform 0.3s ease';

    const containerId = role === 'VOLUNTEER' ? 'dnd-source-pool' : 'dnd-target-list';
    const container = document.getElementById(containerId);
    
    if (container) {
        insertPairingCardSorted(container, newCardNode, item, role);
        uiBindLongPress(newCardNode, () => {
            const p = (manualPairingData[role === 'VOLUNTEER' ? 'volunteers' : 'trainees'] || []).find(x => x.name === item.name);
            if (p) showPersonInfo(p);
        });
        if (typeof window.applyAllCollabRemoteFocus === 'function') window.applyAllCollabRemoteFocus();
        
        void newCardNode.offsetWidth;
        newCardNode.style.opacity = '1';
        newCardNode.style.transform = 'translateY(0)';
    }
}
}
}

function renderManualPairings() {
pairingCardTimers.forEach(timer => clearTimeout(timer));
pairingCardTimers.clear();

const sourcePool = document.getElementById('dnd-source-pool');
const targetList = document.getElementById('dnd-target-list');

const sourceScrollPos = sourcePool ? sourcePool.scrollTop : 0;
const targetScrollPos = targetList ? targetList.scrollTop : 0;

updateGlobalUnpairedCount();

const volPairingsMap = new Map();
(manualPairingData.trainees || []).forEach(t => {
if (t.volPaired) {
const pairedVols = t.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v);
pairedVols.forEach(v => {
const cleanVol = v.toLowerCase();
if (!volPairingsMap.has(cleanVol)) volPairingsMap.set(cleanVol, []);
volPairingsMap.get(cleanVol).push(t.name);
});
}
});

let trainees = (manualPairingData.trainees || []).filter(t => {
const att = t.attending ? String(t.attending).toLowerCase().trim() : "";
return att === 'y';
});

let vols = [...(manualPairingData.volunteers || [])]; 

if (showOnlyUnpairedVols) {
vols = vols.filter(v => {
const matched = volPairingsMap.get(v.name.toLowerCase());
return !matched || matched.length === 0;
});
}

const volSearchQuery = document.getElementById('pairingVolSearch')?.value.toLowerCase().trim() || "";
const traSearchQuery = document.getElementById('pairingTraineeSearch')?.value.toLowerCase().trim() || "";

if (volSearchQuery) {
vols = vols.filter(v => 
v.name.toLowerCase().includes(volSearchQuery) || 
(v.project && v.project.toLowerCase().includes(volSearchQuery))
);
}
if (traSearchQuery) {
trainees = trainees.filter(t => 
t.name.toLowerCase().includes(traSearchQuery) || 
(t.project && t.project.toLowerCase().includes(traSearchQuery)) ||
(t.group && String(t.group).toLowerCase().includes(traSearchQuery))
);
}

const sortFn = (a, b) => {
const projA = a.project ? a.project.toString().toLowerCase().trim() : "zzzz";
const projB = b.project ? b.project.toString().toLowerCase().trim() : "zzzz";
const projCmp = projA.localeCompare(projB);
if (projCmp !== 0) return projCmp;

const nameA = a.name ? a.name.toString().toLowerCase().trim() : "";
const nameB = b.name ? b.name.toString().toLowerCase().trim() : "";
return nameA.localeCompare(nameB);
};

vols.sort(sortFn);
trainees.sort(sortFn);

if (isFilteredManualPairingMode) {
trainees = trainees.filter(t => !t.isGoneHome && (!t.volPaired || t.volPaired.trim() === ''));
}

let sourceHtml = '';
vols.forEach(item => { 
const myTrainees = volPairingsMap.get(item.name.toLowerCase()) || [];
sourceHtml += generatePairingCardHtml(item, myTrainees); 
});

if (sourcePool) {
sourcePool.innerHTML = sourceHtml || '<p class="text-[10px] text-gray-500 font-bold p-2 text-center mt-2">No active volunteers matching search.</p>';
}

let targetHtml = '';
trainees.forEach(item => { 
const myVols = item.volPaired ? item.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
targetHtml += generatePairingCardHtml(item, myVols); 
});

if (targetList) {
if (isFilteredManualPairingMode && targetHtml === '') {
targetList.innerHTML = '<p class="text-[10px] text-green-500 font-bold p-2 text-center mt-2">All trainees are paired!</p>';
} else {
targetList.innerHTML = targetHtml || '<p class="text-[10px] text-gray-500 font-bold p-2 text-center mt-2">No active trainees matching search.</p>';
}
}

if (sourcePool) sourcePool.scrollTop = sourceScrollPos;
if (targetList) targetList.scrollTop = targetScrollPos;

document.querySelectorAll('.dnd-draggable').forEach(el => {
uiBindLongPress(el, () => {
const name = el.getAttribute('data-name').replace(/&quot;/g, '"');
const arr = el.getAttribute('data-source-array');
const p = (manualPairingData[arr] || []).find(x => x.name === name);
if (p) showPersonInfo(p);
});
});
if (typeof window.applyAllCollabRemoteFocus === 'function') {
window.applyAllCollabRemoteFocus();
}
}

function handleManualPairingDrop(sourceName, sourceRole, targetName) {
let volName = sourceRole === 'VOLUNTEER' ? sourceName : targetName;
let traineeName = sourceRole === 'TRAINEE' ? sourceName : targetName;

lastPairingLocalChange = Date.now();

let trainee = manualPairingData.trainees.find(t => t.name === traineeName);
if (!trainee || trainee.isGoneHome) return;

const tGroup = String(trainee.group || "").trim();
const cleanVolName = volName.toLowerCase();
let blockingTraineeName = null;

manualPairingData.trainees.forEach(otherT => {
if (otherT.name === traineeName || !otherT.volPaired) return;
const vols = otherT.volPaired.split(/[,|\n]+/).map(v => v.trim().toLowerCase()).filter(v => v);
if (vols.includes(cleanVolName)) {
const otherTGroup = String(otherT.group || "").trim();
if (tGroup !== "" && otherTGroup !== "" && tGroup !== otherTGroup) {
blockingTraineeName = otherT.name;
}
}
});

if (blockingTraineeName) {
showFlashMessage('pairingGlobalStatus', `Cannot pair! ${volName} is already paired with ${blockingTraineeName} in a different group.`, 'error');
return;
}

const currentVols = trainee.volPaired ? trainee.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
const exists = currentVols.some(v => v.toLowerCase() === cleanVolName);

if (!exists) {
currentVols.push(volName);
trainee.volPaired = currentVols.join(', ');

queuePairingOp(traineeName, 'add', volName, trainee.volPaired);

if (typeof window.collabSend === 'function') {
window.collabSend({
type: 'live:pairing',
sheetUrl: currentManualPairingSheetUrl,
updates: [{ traineeName: traineeName, op: 'add', volName: volName, volPaired: trainee.volPaired }]
});
}

updatePairingCardDOM(volName, 'VOLUNTEER');
updatePairingCardDOM(traineeName, 'TRAINEE');
updateGlobalUnpairedCount();

triggerManualPairingPulse(sourceName, targetName, true, false);
triggerManualPairingSync();
} else {
showFlashMessage('pairingGlobalStatus', "Already paired!", 'error');
}
}

function unpairTrainee(traineeName, volName) {
lastPairingLocalChange = Date.now();

let trainee = manualPairingData.trainees.find(t => t.name === traineeName);
if (!trainee || trainee.isGoneHome) return;

let currentVols = trainee.volPaired ? trainee.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
const cleanVolToRemove = volName.toLowerCase();

currentVols = currentVols.filter(v => v.toLowerCase() !== cleanVolToRemove);
trainee.volPaired = currentVols.join(', ');

queuePairingOp(traineeName, 'remove', volName, trainee.volPaired);

if (typeof window.collabSend === 'function') {
window.collabSend({
type: 'live:pairing',
sheetUrl: currentManualPairingSheetUrl,
updates: [{ traineeName: traineeName, op: 'remove', volName: volName, volPaired: trainee.volPaired }]
});
}

updatePairingCardDOM(volName, 'VOLUNTEER');
updatePairingCardDOM(traineeName, 'TRAINEE');
updateGlobalUnpairedCount();

triggerManualPairingPulse(traineeName, volName, false, false);
triggerManualPairingSync();

if (typeof window.showToast === 'function') {
window.showToast(`Unpaired ${volName} from ${traineeName}`, 'info', {
    undoLabel: 'Undo',
    onUndo: () => handleManualPairingDrop(volName, 'VOLUNTEER', traineeName)
});
}
}

function setManualPairingSyncButtonState(state) {
const btn = document.getElementById('btn-sync-manual-pairing');
if(!btn) return;
const textSpan = btn.querySelector('.btn-text'); const spinner = btn.querySelector('.btn-spinner');

btn.className = "text-[10px] md:text-xs px-1.5 py-1 rounded font-bold transition flex items-center justify-center border shadow-sm focus:outline-none shrink-0"; 
spinner.className = "fa-solid fa-circle-notch fa-spin btn-spinner ml-1 hidden"; 

if (state === 'loading' || state === 'saving') { 
btn.classList.add('bg-yellow-50', 'text-yellow-700', 'border-yellow-200', 'dark:bg-yellow-900/30', 'dark:text-yellow-400', 'dark:border-yellow-800'); 
textSpan.textContent = state === 'loading' ? "Loading..." : "Saving..."; 
spinner.classList.remove('hidden'); 
} else if (state === 'saved') { 
btn.classList.add('bg-green-50', 'text-green-700', 'border-green-200', 'dark:bg-green-900/30', 'dark:text-green-400', 'dark:border-green-800'); 
textSpan.textContent = "Saved"; 
setTimeout(() => {
if (pendingPairingUpdates.length === 0) {
btn.className = "text-[10px] md:text-xs px-1.5 py-1 rounded font-bold transition flex items-center border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-gray-700 dark:text-gray-300 shadow-sm focus:outline-none shrink-0";
textSpan.textContent = "Saved";
}
}, 2000);
} else if (state === 'error') { 
btn.classList.add('bg-red-50', 'text-red-700', 'border-red-200', 'dark:bg-red-900/30', 'dark:text-red-400', 'dark:border-red-800'); 
textSpan.textContent = "Save Failed"; 
}
}

function triggerManualPairingSync() {
setManualPairingSyncButtonState('saving');
if (manualPairingSyncTimeout) clearTimeout(manualPairingSyncTimeout);
manualPairingSyncTimeout = setTimeout(() => {
executeManualPairingSync();
}, 250); 
}

async function executeManualPairingSync() {
if (isManualPairingSyncing) return; 
if (pendingPairingUpdates.length === 0) return;

isManualPairingSyncing = true;
setManualPairingSyncButtonState('saving');

const updatesToSync = [...pendingPairingUpdates];
inFlightPairingUpdates = updatesToSync;
pendingPairingUpdates = [];

try {
const res = await apiCall('syncManualPairingUpdates', { sheetUrl: currentManualPairingSheetUrl, updates: updatesToSync });

if (res.success) {
setManualPairingSyncButtonState('saved');
} else {
throw new Error(res.message);
}
} catch(e) {
console.error(e);
setManualPairingSyncButtonState('error');
updatesToSync.forEach(u => {
const idx = pendingPairingUpdates.findIndex(p =>
p.traineeName === u.traineeName &&
String(p.volName || '').toLowerCase() === String(u.volName || '').toLowerCase()
);
if (idx === -1) pendingPairingUpdates.push(u);
});
} finally {
inFlightPairingUpdates = [];
isManualPairingSyncing = false;
if (pendingPairingUpdates.length > 0) {
triggerManualPairingSync();
}
}
}

function startManualPairingPolling() {
if (manualPairingPollInterval) clearInterval(manualPairingPollInterval);

// Safety-net poller: paused automatically whenever WebSocket is connected or Quick Pairing modal is closed!
manualPairingPollInterval = setInterval(async () => {
const trackerModal = document.getElementById('trackerPairingModal');
if (trackerModal && trackerModal.classList.contains('hidden')) return;
if (window.LiveSync && window.LiveSync.isWebSocketConnected) return;
if (isManualPairingSyncing || (window.dndState && (window.dndState.el || window.dndState.isDragging))) return;
if (hasLocalOrInFlightPairingUpdates()) return;
if (document.hidden) return;

const fetchStartTime = Date.now();

try {
const res = await apiCall('fetchManualPairingData', { sheetUrl: currentManualPairingSheetUrl });
if(res.success && !isManualPairingSyncing && !hasLocalOrInFlightPairingUpdates()) {
if (lastPairingLocalChange > fetchStartTime) return;

const newDataStr = JSON.stringify(res.data);
const oldDataStr = JSON.stringify(manualPairingData);

if (newDataStr !== oldDataStr) {
 manualPairingData = res.data;
 renderManualPairings();
}
}
} catch(e) { }
}, 10000); 
}

async function manualSyncManualPairing() {
if (isManualPairingSyncing) return; 

if (pendingPairingUpdates.length > 0) {
await executeManualPairingSync();
}

setManualPairingSyncButtonState('loading');
const overlay = document.getElementById('manualPairingLoadingOverlay');
if(overlay) overlay.classList.remove('hidden');

const fetchStartTime = Date.now();

try {
const res = await apiCall('fetchManualPairingData', { sheetUrl: currentManualPairingSheetUrl });
if(overlay) overlay.classList.add('hidden');
if (res.success) {
if (lastPairingLocalChange > fetchStartTime) return;

manualPairingData = res.data;
renderManualPairings();
setManualPairingSyncButtonState('saved');
} else {
setManualPairingSyncButtonState('error');
}
} catch (e) {
if(overlay) overlay.classList.add('hidden');
setManualPairingSyncButtonState('error');
}
}

// ==========================================
// QUICK PAIR MODAL LOGIC
// ==========================================
let quickPairContext = { sourceName: '', sourceRole: '', targetList: [] };

function openQuickPairModal(sourceName, sourceRole) {
quickPairContext.sourceName = sourceName;
quickPairContext.sourceRole = sourceRole;

const modal = document.getElementById('quickPairModal');
const title = document.getElementById('quickPairModalTitle');
const input = document.getElementById('quickPairSearch');

if(!modal || !title || !input) return;

const htmlSafeSource = sourceName.replace(/"/g, '&quot;');
title.innerHTML = `Pairing with <span class="text-primary">${htmlSafeSource}</span>`;
input.value = '';

const sortFn = (a, b) => {
const projA = a.project ? a.project.toString().toLowerCase().trim() : "zzzz";
const projB = b.project ? b.project.toString().toLowerCase().trim() : "zzzz";
const projCmp = projA.localeCompare(projB);
if (projCmp !== 0) return projCmp;

const nameA = a.name ? a.name.toString().toLowerCase().trim() : "";
const nameB = b.name ? b.name.toString().toLowerCase().trim() : "";
return nameA.localeCompare(nameB);
};

if (sourceRole === 'VOLUNTEER') {
quickPairContext.targetList = (manualPairingData.trainees || [])
.filter(t => {
const att = t.attending ? String(t.attending).toLowerCase().trim() : "";
return att === 'y' && !t.isGoneHome;
})
.sort(sortFn)
.map(t => t.name);
} else {
quickPairContext.targetList = (manualPairingData.volunteers || [])
.sort(sortFn)
.map(v => v.name);
}

filterQuickPairList();
modal.classList.remove('hidden');
setTimeout(() => input.focus(), 100);
}

function closeQuickPairModal() {
const modal = document.getElementById('quickPairModal');
if(modal) modal.classList.add('hidden');
}

function filterQuickPairList() {
const input = document.getElementById('quickPairSearch').value.toLowerCase().trim();
const listEl = document.getElementById('quickPairList');
listEl.innerHTML = '';

const matches = quickPairContext.targetList.filter(name => name.toLowerCase().includes(input));

if (matches.length === 0) {
listEl.innerHTML = '<li class="text-xs text-gray-500 p-2 text-center">No matches found</li>';
return;
}

const frag = document.createDocumentFragment();
matches.forEach(name => {
let isPaired = false;
const traineeName = quickPairContext.sourceRole === 'TRAINEE' ? quickPairContext.sourceName : name;
const volName = quickPairContext.sourceRole === 'VOLUNTEER' ? quickPairContext.sourceName : name;

const trainee = manualPairingData.trainees.find(t => t.name === traineeName);
if (trainee && trainee.volPaired) {
const vols = trainee.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v);
isPaired = vols.some(v => v.toLowerCase() === volName.toLowerCase());
}

const li = document.createElement('li');
li.className = `p-3 rounded border text-sm font-bold flex justify-between items-center transition-colors ${isPaired ? 'bg-gray-100 dark:bg-zinc-800 border-gray-200 dark:border-zinc-700 opacity-60 cursor-not-allowed' : 'bg-white dark:bg-black border-gray-200 dark:border-zinc-700 hover:border-primary cursor-pointer'}`;

li.innerHTML = `<span>${name.replace(/"/g, '&quot;')}</span> ${isPaired ? '<i class="fa-solid fa-check text-green-500"></i>' : ''}`;

if (!isPaired) {
li.onclick = () => {
handleManualPairingDrop(quickPairContext.sourceName, quickPairContext.sourceRole, name);
closeQuickPairModal();
};
}
frag.appendChild(li);
});
listEl.appendChild(frag);
}

// ==========================================
// REAL-TIME COLLABORATIVE WEBSOCKET LISTENERS
// ==========================================
(function initPairingRealtimeListeners() {
if (typeof window.collabOn !== 'function') return;

// 1. Live Pairing Deltas from Collaborators
window.collabOn('delta:pairing', (msg) => {
if (msg.senderId && msg.senderId === window.collabClientId) return;
if (!currentManualPairingSheetUrl || msg.sheetUrl !== currentManualPairingSheetUrl) return;
if (!Array.isArray(msg.updates) || !manualPairingData || !manualPairingData.trainees) return;

let anyChanged = false;
msg.updates.forEach(u => {
if (isPairingOpPendingOrInFlight(u.traineeName, u.volName)) return;
const trainee = manualPairingData.trainees.find(t => t.name === u.traineeName);
if (!trainee) return;

let nextVolPaired;
if (u.op && u.volName) {
nextVolPaired = applyPairingDeltaToList(trainee.volPaired, u.op, u.volName);
} else {
nextVolPaired = u.volPaired != null ? String(u.volPaired).trim() : "";
}
if (trainee.volPaired === nextVolPaired) return;

const oldVols = trainee.volPaired ? trainee.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
const newVols = nextVolPaired ? nextVolPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v) : [];
trainee.volPaired = nextVolPaired;
if (trainee.extra) trainee.extra.t_paired_vol = nextVolPaired;
anyChanged = true;

const allAffectedVols = new Set([...oldVols, ...newVols]);
const isPaired = newVols.length >= oldVols.length;

allAffectedVols.forEach(vName => {
const matchedVol = (manualPairingData.volunteers || []).find(v => v.name.toLowerCase() === vName.toLowerCase());
const canonicalVolName = matchedVol ? matchedVol.name : vName;
updatePairingCardDOM(canonicalVolName, 'VOLUNTEER');
triggerManualPairingPulse(u.traineeName, canonicalVolName, isPaired, true);
});

updatePairingCardDOM(u.traineeName, 'TRAINEE');
});

if (anyChanged) {
updateGlobalUnpairedCount();
const qpModal = document.getElementById('quickPairModal');
if (qpModal && !qpModal.classList.contains('hidden')) {
filterQuickPairList();
}
}
});

// 2. Live Gone Home / Attendance Deltas from Tracker
window.collabOn('delta:commAttendance', (msg) => {
if (!currentManualPairingSheetUrl || msg.sheetUrl !== currentManualPairingSheetUrl) return;
if (!msg.multipleUpdates || !msg.multipleUpdates['__GONE_HOME__'] || !manualPairingData.trainees) return;

let changed = false;
msg.multipleUpdates['__GONE_HOME__'].forEach(item => {
const trainee = manualPairingData.trainees.find(t => t.name === item.name);
const nextGone = item.status === true || String(item.status).toLowerCase() === 'true';
if (trainee && trainee.isGoneHome !== nextGone) {
trainee.isGoneHome = nextGone;
changed = true;
updatePairingCardDOM(trainee.name, 'TRAINEE');
if (trainee.volPaired) {
const vols = trainee.volPaired.split(/[,|\n]+/).map(v => v.trim()).filter(v => v);
vols.forEach(vName => {
const matchedVol = (manualPairingData.volunteers || []).find(v => v.name.toLowerCase() === vName.toLowerCase());
if (matchedVol) updatePairingCardDOM(matchedVol.name, 'VOLUNTEER');
});
}
}
});
if (changed) {
updateGlobalUnpairedCount();
}
});

// 3. Live Grouping Deltas Reflected on Pairing Cards
window.collabOn('delta:grouping', (msg) => {
if (!currentManualPairingSheetUrl || msg.sheetUrl !== currentManualPairingSheetUrl) return;
if (!Array.isArray(msg.updates) || !manualPairingData.trainees) return;

msg.updates.forEach(u => {
if (u.role === 'TRAINEE' && u.group !== undefined) {
const trainee = manualPairingData.trainees.find(t => t.name === u.name);
if (trainee && String(trainee.group || '') !== String(u.group || '')) {
trainee.group = u.group;
if (trainee.extra) trainee.extra.t_group = u.group;
updatePairingCardDOM(trainee.name, 'TRAINEE');
}
}
});
});

// 4. Live Person Details / Attendance Updates
window.collabOn('delta:personAttendance', (msg) => {
if (!currentManualPairingSheetUrl || msg.sheetUrl !== currentManualPairingSheetUrl) return;
if (!manualPairingData) return;

const targetName = msg.targetName;
const data = msg.data || {};
const role = String(msg.personType || msg.role || '').toUpperCase();
if (!targetName || !role) return;
const normName = String(targetName).toLowerCase().trim();

let attVal = undefined;
for (const k in data) {
const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
if (cleanK.includes('attending')) attVal = String(data[k]).toLowerCase().trim();
}

if (role === 'TRAINEE') {
let person = (manualPairingData.trainees || []).find(p => p.name.toLowerCase().trim() === normName);
let changed = false;
if (!person && attVal === 'y') {
person = {
name: targetName,
role: 'TRAINEE',
caregivers: 0,
attending: 'y',
volPaired: '',
project: '',
group: '',
isGoneHome: false,
extra: { role: 'TRAINEE' }
};
manualPairingData.trainees.push(person);
changed = true;
}
if (person) {
if (!person.extra) person.extra = {};
for (const k in data) {
const val = data[k];
const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
if (cleanK.includes('attending')) {
const nextAtt = String(val).toLowerCase().trim();
if (person.attending !== nextAtt) { person.attending = nextAtt; changed = true; }
person.isAttendingN = nextAtt === 'n';
person.isAttendingUnknown = nextAtt === '';
if (nextAtt === 'n' && person.volPaired) { person.volPaired = ''; changed = true; }
} else if (cleanK.includes('caregiver')) {
const cg = parseInt(val, 10) || 0;
if (person.caregivers !== cg) { person.caregivers = cg; changed = true; }
} else if (cleanK.includes('group')) {
const grp = String(val || '').trim();
if (String(person.group || '') !== grp) { person.group = grp; person.extra.t_group = grp; changed = true; }
} else if (cleanK.includes('vol') && cleanK.includes('paired')) {
const vp = String(val || '').trim();
if (String(person.volPaired || '') !== vp) { person.volPaired = vp; person.extra.t_paired_vol = vp; changed = true; }
} else if (cleanK.includes('remark')) {
if (person.extra.remark !== val) { person.extra.remark = val; person.extra.remarks = val; changed = true; }
} else if (cleanK.includes('11') || cleanK.includes('oneonone')) {
if (person.extra.t_one_on_one !== val) { person.extra.t_one_on_one = val; changed = true; }
}
person.extra[k] = val;
}
if (changed) {
renderManualPairings();
updateGlobalUnpairedCount();
}
}
} else if (role === 'VOLUNTEER') {
if (attVal === 'n' || attVal === '') {
const beforeLen = (manualPairingData.volunteers || []).length;
manualPairingData.volunteers = (manualPairingData.volunteers || []).filter(v => v.name.toLowerCase().trim() !== normName);
let changed = manualPairingData.volunteers.length !== beforeLen;
if (attVal === 'n') {
(manualPairingData.trainees || []).forEach(t => {
if (t.volPaired && t.volPaired.toLowerCase().includes(normName)) {
const vols = t.volPaired.split(/[,|\n]+/).map(x => x.trim()).filter(x => x);
t.volPaired = vols.filter(x => x.toLowerCase() !== normName).join(', ');
if (t.extra) t.extra.t_paired_vol = t.volPaired;
changed = true;
}
});
}
if (changed) {
renderManualPairings();
updateGlobalUnpairedCount();
}
} else {
let person = (manualPairingData.volunteers || []).find(v => v.name.toLowerCase().trim() === normName);
let changed = false;
if (!person && attVal === 'y') {
person = { name: targetName, role: 'VOLUNTEER', project: data['Project'] || '', groupIC: false, meetIC: false, dismissIC: false, extra: { role: 'VOLUNTEER' } };
manualPairingData.volunteers.push(person);
changed = true;
}
if (person) {
if (!person.extra) person.extra = {};
for (const k in data) {
const val = data[k];
const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
if (cleanK.includes('project') && val) { if (person.project !== val) { person.project = val; changed = true; } }
else if (cleanK.includes('meetinglocation')) { person.extra.v_meet = val; changed = true; }
else if (cleanK.includes('dismissallocation')) { person.extra.v_dismiss = val; changed = true; }
else if (cleanK.includes('remark')) { person.extra.remark = val; person.extra.remarks = val; changed = true; }
person.extra[k] = val;
}
if (changed) renderManualPairings();
}
}
}
});

// 5. Full Authoritative Pairing State Broadcast
window.collabOn('state:pairingData', (msg) => {
if (!currentManualPairingSheetUrl || msg.sheetUrl !== currentManualPairingSheetUrl) return;
if (!msg.data || isManualPairingSyncing || hasLocalOrInFlightPairingUpdates()) return;
if (window.dndState && (window.dndState.el || window.dndState.isDragging)) return;
if (!document.getElementById('dnd-source-pool')) return;

const newDataStr = JSON.stringify(msg.data);
const oldDataStr = JSON.stringify(manualPairingData);
if (newDataStr !== oldDataStr) {
manualPairingData = msg.data;
renderManualPairings();
}
});

// 6. Reconnect / Wake Sync
window.collabOn('collab:reconnected', () => {
if (currentManualPairingSheetUrl && document.getElementById('dnd-source-pool')) {
if (typeof window.collabSetContext === 'function') {
window.collabSetContext('pairing', currentManualPairingSheetUrl);
}
if (!isManualPairingSyncing && !hasLocalOrInFlightPairingUpdates()) {
apiCall('fetchManualPairingData', { sheetUrl: currentManualPairingSheetUrl }).then(res => {
if (res && res.success && !isManualPairingSyncing && !hasLocalOrInFlightPairingUpdates()) {
manualPairingData = res.data;
renderManualPairings();
}
});
}
}
});
})();