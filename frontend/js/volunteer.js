let currentActiveVols = [];
let currentVolPairedValue = [];
let originalVolData = {};
let preloadedNames = { trainee: [], volunteer: [] };
let isNamesLoaded = { trainee: false, volunteer: false };
let personDataCache = {};

function preloadPersonData(name, type) {
    const url = document.getElementById('volSheetSelector').value;
    if (!url || !type) return;
    const cacheKey = `${type}_${name || 'NEW'}`;
    if (!personDataCache[cacheKey]) {
        personDataCache[cacheKey] = apiCall('getPersonData', { url: url, type: type, name: name });
    }
}

function preloadNames(url) {
    if (!url) return;
    preloadedNames = { trainee: [], volunteer: [] };
    isNamesLoaded = { trainee: false, volunteer: false };
    
    apiCall('getNamesList', { url: url, type: 'trainee' }).then(res => {
        if(res.success) {
            preloadedNames.trainee = res.names;
            isNamesLoaded.trainee = true;
            if (currentVolTypeRequest === 'trainee') applyPreloadedNames();
        }
    });

    apiCall('getNamesList', { url: url, type: 'volunteer' }).then(res => {
        if(res.success) {
            preloadedNames.volunteer = res.names;
            isNamesLoaded.volunteer = true;
            if (currentVolTypeRequest === 'volunteer') applyPreloadedNames();
        }
    });
}

function applyPreloadedNames() {
    if (!currentVolTypeRequest) return;
    if (isNamesLoaded[currentVolTypeRequest]) {
        allNames = preloadedNames[currentVolTypeRequest];
        const list = document.getElementById('volNameList');
        const input = document.getElementById('volNameSearch');
        if (input && input.value.length > 0) {
            filterNames();
        } else if (list) {
            list.innerHTML = "";
            list.classList.add('hidden');
        }
    }
}

// MPA Specific Loader for Volunteer App to prevent pulling the massive comm.js bundle
function loadVolunteerEvents() {
  const hiddenInput = document.getElementById('volSheetSelector');
  const spinner = document.getElementById('volSheetSpinner');
  const nameEl = document.getElementById('volEventName');
  const dateTextEl = document.getElementById('volEventDateText');

  const renderSelectedEvent = (rawData) => {
      const data = window.filterActiveOutings ? window.filterActiveOutings(rawData) : (rawData || []);
      currentSheetList = data;
      if (!data || data.length === 0) {
          if (nameEl) nameEl.innerText = "No upcoming events";
          if (dateTextEl) dateTextEl.innerText = "N/A";
          if (hiddenInput) hiddenInput.value = "";
          if (typeof resetVolForm === 'function') resetVolForm();
          return;
      }

      const params = new URLSearchParams(window.location.search);
      const urlParam = params.get('url');

      let selectedItem = null;
      if (urlParam) {
          selectedItem = data.find(x => x.sheetUrl === urlParam);
      }
      if (!selectedItem && data.length > 0) {
          const closestUrl = window.getClosestEventUrl ? window.getClosestEventUrl(data) : data[0].sheetUrl;
          selectedItem = data.find(x => x.sheetUrl === closestUrl) || data[0];
      }

      if (selectedItem) {
          const oldUrl = hiddenInput ? hiddenInput.value : "";
          const newUrl = selectedItem.sheetUrl;
          
          if (hiddenInput) hiddenInput.value = newUrl;
          if (nameEl) nameEl.innerText = selectedItem.displayName || selectedItem.fullName || "Upcoming Event";
          if (dateTextEl) dateTextEl.innerText = selectedItem.formattedDate || "N/A";
          
          if (oldUrl !== newUrl) {
              if (typeof window.collabSetContext === 'function') {
                  window.collabSetContext('volunteer', newUrl);
              }
              if (typeof resetVolForm === 'function') resetVolForm();
              preloadNames(newUrl);
          }
      }
  };

  const localDataStr = localStorage.getItem('myg_sheetList');

  if (localDataStr) {
      try {
          const parsed = JSON.parse(localDataStr);
          const activeParsed = window.filterActiveOutings ? window.filterActiveOutings(parsed) : parsed;
          if (JSON.stringify(activeParsed) !== localDataStr) {
              localStorage.setItem('myg_sheetList', JSON.stringify(activeParsed));
          }
          if (activeParsed && activeParsed.length > 0) {
              renderSelectedEvent(activeParsed);
              if (spinner) spinner.classList.add('hidden');
              apiCall('getRecentOutingSheets', null).then(res => {
                  if (res && res.success) {
                      const activeRes = window.filterActiveOutings ? window.filterActiveOutings(res.data) : res.data;
                      if (JSON.stringify(activeRes) !== JSON.stringify(activeParsed)) {
                          localStorage.setItem('myg_sheetList', JSON.stringify(activeRes));
                          renderSelectedEvent(activeRes);
                      }
                  }
              });
              return;
          }
      } catch(e) {}
  }

  if (spinner) spinner.classList.remove('hidden');

  apiCall('getRecentOutingSheets', null).then(res => {
      if (spinner) spinner.classList.add('hidden');

      if (res && res.success && res.data) {
          const activeRes = window.filterActiveOutings ? window.filterActiveOutings(res.data) : res.data;
          localStorage.setItem('myg_sheetList', JSON.stringify(activeRes));
          renderSelectedEvent(activeRes);
      } else {
          if (nameEl) nameEl.innerText = "Error loading event";
          if (dateTextEl) dateTextEl.innerText = (res && res.message) ? res.message : "Please refresh";
      }
  });
}

function autoScrollAndFocus(input) { toggleSearchList(true); }

function setVolType(type, btn) { 
selectedVolType = type; 
currentVolTypeRequest = type; 
allNames = []; 
document.getElementById('volNameList').innerHTML = ""; 
resetSearch(); 
document.querySelectorAll('.vol-type-btn').forEach(b => { 
b.classList.remove('bg-green-600', 'text-white', 'border-transparent'); 
b.classList.add('bg-gray-50', 'dark:bg-black', 'text-gray-700', 'dark:text-gray-300', 'border-gray-300', 'dark:border-zinc-700'); 
}); 
btn.classList.remove('bg-gray-50', 'dark:bg-black', 'text-gray-700', 'dark:text-gray-300', 'border-gray-300', 'dark:border-zinc-700'); 
btn.classList.add('bg-green-600', 'text-white', 'border-transparent'); 
document.getElementById('volNameSection').classList.remove('hidden'); 
document.getElementById('volFormContainer').classList.add('hidden'); 
if (type === 'volunteer') { 
document.getElementById('addNewVolContainer').classList.remove('hidden');
preloadPersonData(null, type); 
} else { 
document.getElementById('addNewVolContainer').classList.add('hidden'); 
} 
loadVolNames(type); 
}

function resetVolForm() { 
const volNameSection = document.getElementById('volNameSection');
if (!volNameSection) return;
volNameSection.classList.add('hidden'); 
document.getElementById('volFormContainer').classList.add('hidden'); 
document.getElementById('volSubmitBtn').innerText = "Update Attendance"; 
selectedVolType = null; 
currentVolTypeRequest = null; 
allNames = []; 
originalVolData = {};
document.querySelectorAll('.vol-type-btn').forEach(b => { 
b.classList.remove('bg-green-600', 'text-white', 'border-transparent'); 
b.classList.add('bg-gray-50', 'dark:bg-black', 'text-gray-700', 'dark:text-gray-300', 'border-gray-300', 'dark:border-zinc-700'); 
}); 
resetSearch(); 
}

function resetSearch() { 
const input = document.getElementById('volNameSearch'); 
if(!input) return;
input.value = ""; 
toggleSearchList(false); 
toggleClearBtn('volNameSearch');
}

function loadVolNames(requestedType) { 
    const url = document.getElementById('volSheetSelector').value; 
    const input = document.getElementById('volNameSearch'); 
    const list = document.getElementById('volNameList'); 
    if(!url || !requestedType || url === "Select an Event") return; 

    input.disabled = false;
    input.placeholder = "Type to search...";
    
    if (isNamesLoaded[requestedType]) {
        allNames = preloadedNames[requestedType];
        list.innerHTML = "";
        list.classList.add('hidden');
        if (input.value.length > 0) filterNames();
        return;
    }

    allNames = [];
    list.innerHTML = Array(3).fill('<li class="px-4 py-3 border-b border-gray-200 dark:border-zinc-700"><div class="animate-pulse h-4 bg-gray-200 dark:bg-zinc-700 rounded w-2/3"></div></li>').join('');
    list.classList.remove('hidden');
}

function toggleSearchList(show) { 
const list = document.getElementById('volNameList'); 
if(!list) return;
if(show) { 
list.classList.remove('hidden'); 
if(document.getElementById('volNameSearch').value.length > 0) filterNames(); 
} else { 
setTimeout(() => list.classList.add('hidden'), 200); 
} 
}

function clearSearch() { 
const searchEl = document.getElementById('volNameSearch');
if(searchEl) searchEl.value = ""; 
filterNames(); 
toggleClearBtn('volNameSearch');
const formEl = document.getElementById('volFormContainer');
if(formEl) formEl.classList.add('hidden'); 
}

function filterNames() { 
    const input = document.getElementById('volNameSearch'); 
    const filter = input.value.toLowerCase(); 
    const list = document.getElementById('volNameList'); 
    if(filter.length > 0) { 
        list.classList.remove('hidden'); 
    } else { 
        list.classList.add('hidden'); 
        return; 
    } 
    list.innerHTML = ""; 
    
    if (currentVolTypeRequest && !isNamesLoaded[currentVolTypeRequest]) {
        list.innerHTML = Array(2).fill('<li class="px-4 py-3 border-b border-gray-200 dark:border-zinc-700"><div class="animate-pulse h-4 bg-gray-200 dark:bg-zinc-700 rounded w-2/3"></div></li>').join('');
        return;
    }
    
    const matches = allNames.filter(n => n.toLowerCase().includes(filter)); 
    const frag = document.createDocumentFragment();
    matches.forEach((name, index) => {
        if (index < 2) preloadPersonData(name, currentVolTypeRequest); 
        const li = document.createElement('li'); 
        li.className = "px-4 py-3 bg-white dark:bg-zinc-800 text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-zinc-700 hover:bg-cyan-600 hover:text-white cursor-pointer text-sm transition-colors last:border-0"; 
        li.innerText = name; 
        li.onmousedown = () => selectName(name); 
        frag.appendChild(li); 
    }); 
    if(matches.length === 0) { 
        const li = document.createElement('li'); 
        li.className = "px-4 py-3 text-sm text-gray-500 dark:text-gray-400 italic bg-white dark:bg-zinc-800"; 
        li.innerText = "No matches found."; 
        frag.appendChild(li); 
    }
    list.appendChild(frag); 
}

function selectName(name) { 
document.getElementById('volNameSearch').value = name; 
document.getElementById('volNameList').classList.add('hidden');
toggleClearBtn('volNameSearch'); 
loadVolData(name, false); 
}

function showAddNewForm() { 
const input = document.getElementById('volNameSearch'); 
input.value = "";
toggleClearBtn('volNameSearch'); 
document.getElementById('volNameList').classList.add('hidden'); 
loadVolData(null, true); 
}

function getValueFuzzy(dataObj, lookupKey) { 
if (!dataObj) return ""; 
if (dataObj[lookupKey] !== undefined) return dataObj[lookupKey]; 
const cleanLookup = lookupKey.toLowerCase().replace(/[^a-z0-9]/g, ""); 
for (let key in dataObj) { 
const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, ""); 
if (cleanKey === cleanLookup) return dataObj[key]; 
if (cleanLookup.includes("caregiver") && cleanKey.includes("caregiver")) return dataObj[key]; 
} 
return ""; 
}

function toggleDependentFields(el) { 
const val = el.value; 
const deps = document.querySelectorAll('.attendance-dependent'); 
deps.forEach(d => { 
if(val === 'N') d.classList.add('hidden'); 
else d.classList.remove('hidden'); 
}); 
}

function toggleProjectList(show) { 
const list = document.getElementById('projectList'); 
if(show) { 
list.classList.remove('hidden'); 
filterProjects(); 
} else { 
setTimeout(() => list.classList.add('hidden'), 200); 
} 
}

function filterProjects() { 
const input = document.getElementById('newVolProjectSearch'); 
const filter = input.value.toLowerCase(); 
const list = document.getElementById('projectList'); 
list.innerHTML = ""; 
const matches = allProjects.filter(p => p.toLowerCase().includes(filter)); 
const frag = document.createDocumentFragment();
matches.forEach(proj => { 
const li = document.createElement('li'); 
li.className = "px-4 py-3 bg-white dark:bg-zinc-800 text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-zinc-700 hover:bg-cyan-600 hover:text-white cursor-pointer text-sm transition-colors last:border-0"; 
li.innerText = proj; 
li.onmousedown = () => selectProject(proj); 
frag.appendChild(li); 
}); 
if(matches.length === 0) { 
const li = document.createElement('li'); 
li.className = "px-4 py-3 text-sm text-gray-500 dark:text-gray-400 italic bg-white dark:bg-zinc-800"; 
li.innerText = "No matches found."; 
frag.appendChild(li); 
}
list.appendChild(frag); 
}

function selectProject(proj) { 
document.getElementById('newVolProjectSearch').value = proj; 
document.getElementById('projectList').classList.add('hidden'); 
toggleClearBtn('newVolProjectSearch');
}

function filterActiveVols() {
const input = document.getElementById('volPairedInput');
const list = document.getElementById('activeVolsList');
if(!input || !list) return;

const filter = input.value.toLowerCase().trim();
list.innerHTML = "";

if (filter.length === 0) {
 list.classList.add('hidden');
 return;
}

const matches = (currentActiveVols || []).filter(v => 
 v.toLowerCase().includes(filter) && !currentVolPairedValue.includes(v)
);

list.classList.remove('hidden');

const frag = document.createDocumentFragment();
matches.forEach(match => {
 const li = document.createElement('li');
 li.className = "px-3 py-2 bg-white dark:bg-zinc-800 text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-zinc-700 hover:bg-teal-600 hover:text-white cursor-pointer text-xs transition-colors last:border-0";
 li.innerText = match;
 li.onmousedown = (e) => { e.preventDefault(); addVolPaired(match); };
 frag.appendChild(li);
});

if (matches.length === 0) {
 const li = document.createElement('li');
 li.className = "px-3 py-2 text-xs text-gray-500 dark:text-gray-400 italic bg-white dark:bg-zinc-800";
 li.innerText = `Press Enter to add "${input.value.trim()}"`;
 li.onmousedown = (e) => { e.preventDefault(); addVolPaired(input.value.trim()); };
 frag.appendChild(li);
}
list.appendChild(frag);
}

function addVolPaired(name) {
if (!name) return;
if (!currentVolPairedValue.includes(name)) {
 currentVolPairedValue.push(name);
 updateVolPairedUI();
}
const input = document.getElementById('volPairedInput');
input.value = "";
input.focus();
filterActiveVols(); 
}

function removeVolPaired(name) {
currentVolPairedValue = currentVolPairedValue.filter(v => v !== name);
updateVolPairedUI();
filterActiveVols();
}

function updateVolPairedUI() {
const tagsContainer = document.getElementById('volPairedTags');
const hiddenInput = document.getElementById('volPairedHidden');

if(!tagsContainer || !hiddenInput) return;

tagsContainer.innerHTML = currentVolPairedValue.map(v => {
 const jsSafeVol = window.escapeJsAttr(v);
 return `<span class="bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-900/50 dark:text-teal-300 dark:border-teal-700/50 px-2 py-0.5 rounded text-xs flex items-center gap-1">${window.escapeHtml(v)} <i class="fa-solid fa-xmark cursor-pointer hover:text-red-500 ml-1" onclick="removeVolPaired('${jsSafeVol}')"></i></span>`;
}).join('');

if (currentVolPairedValue.length > 0) {
 tagsContainer.classList.add('mb-1');
} else {
 tagsContainer.classList.remove('mb-1');
}

hiddenInput.value = currentVolPairedValue.join(', ');
}

document.addEventListener('keydown', function(e) {
if (e.target && e.target.id === 'volPairedInput') {
 if (e.key === 'Enter' || e.key === ',') {
     e.preventDefault();
     if (e.target.value.trim()) {
         addVolPaired(e.target.value.trim());
     }
 }
}
});

document.addEventListener('click', function(e) {
const list = document.getElementById('activeVolsList');
const input = document.getElementById('volPairedInput');
if(list && !list.classList.contains('hidden') && e.target !== input && !list.contains(e.target)) {
 list.classList.add('hidden');
}
});

function loadVolData(name, isManualNew) { 
const url = document.getElementById('volSheetSelector').value; 
const container = document.getElementById('volFormContainer'); 
const fieldsDiv = document.getElementById('dynamicFields'); 
const title = document.getElementById('formTitle'); 
const submitBtn = document.getElementById('volSubmitBtn'); 
const projectContainer = document.getElementById('newVolProjectContainer'); 

container.classList.remove('hidden'); 

fieldsDiv.innerHTML = Array(4).fill('<div class="mb-2"><div class="animate-pulse h-3 bg-gray-200 dark:bg-zinc-700 rounded w-1/4 mb-1.5"></div><div class="animate-pulse h-10 bg-gray-100 dark:bg-zinc-800 rounded w-full"></div></div>').join(''); 

if (isManualNew) { 
title.innerText = "Add New Volunteer"; 
submitBtn.innerText = "Add New Volunteer & Update Attendance"; 
projectContainer.classList.remove('hidden'); 
document.getElementById('newVolProjectSearch').value = ""; 
document.getElementById('newVolProjectSearch').required = true; 
toggleClearBtn('newVolProjectSearch');
} else { 
title.innerText = "Loading details..."; 
submitBtn.innerText = "Update Attendance"; 
projectContainer.classList.add('hidden'); 
document.getElementById('newVolProjectSearch').required = false; 
} 

const cacheKey = `${selectedVolType}_${name || 'NEW'}`;
let fetchPromise = personDataCache[cacheKey] || apiCall('getPersonData', { url: url, type: selectedVolType, name: name });
fetchPromise.then(res => { 
fieldsDiv.innerHTML = ''; 
if(res.success) { 
    const data = res.data; 
    originalVolData = JSON.parse(JSON.stringify(data || {}));
    
    const config = res.config; 
    const meetingOpts = res.meetingOpts || []; 
    const dismissalOpts = res.dismissalOpts || []; 
    const isNew = res.isNew || isManualNew; 
    allProjects = res.projectOpts || []; 
    
    const htmlSafeName = window.escapeHtml(name || '');
    title.innerHTML = isNew ? `Add New: <span class="text-green-500">Volunteer</span>` : `Update: <span class="text-blue-500">${htmlSafeName}</span>`; 
    if(isNew) submitBtn.innerText = "Add New Volunteer & Update Attendance"; 
    else submitBtn.innerText = "Update Attendance"; 
    
    let fieldsToShow = (config && config.length > 0) ? config : res.headers.map(h => h.replace(/\[.*?\]/g,"").trim()); 
    if (isNew) { 
        const nameFieldExists = fieldsToShow.some(f => f.toLowerCase().includes("name")); 
        if (!nameFieldExists) { 
            const rawNameHeader = res.headers.find(h => h.toLowerCase().includes("name")) || "Volunteer Name"; 
            fieldsToShow.unshift(rawNameHeader.replace(/\[.*?\]/g,"").trim()); 
        } 
    } 
    
    fieldsToShow.forEach(header => { 
        let rawVal = isNew ? "" : (getValueFuzzy(data, header)); 
        let val = rawVal != null ? String(rawVal) : "";
        let safeHeader = window.escapeHtml(header);
        let safeVal = window.escapeHtml(val);
        let cleanH = header.toLowerCase().replace(/[^a-z0-9]/g, ""); 
        let isNameField = cleanH.includes("name"); 
        if(isNew && cleanH.includes("project")) return; 
        let isReadOnly = isNameField && !isNew; 
        if(isNew && isNameField) { val = ""; safeVal = ""; }
        if(!isNew && isNameField) { val = name || ""; safeVal = window.escapeHtml(val); }
        let inputHtml = ""; 
        let wrapperClass = "mb-1"; 
        if (!isNameField && !cleanH.includes("attending")) { wrapperClass += " attendance-dependent"; } 
        
        if (cleanH.includes("attending")) { 
            inputHtml = ` <select name="${safeHeader}" onchange="toggleDependentFields(this)" class="w-full bg-gray-50 dark:bg-black border border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white rounded p-2 text-sm focus:border-green-500 shadow-sm"> <option value="" ${val===""?"selected":""}>Select...</option> <option value="Y" ${val.toLowerCase()==="y"?"selected":""}>Y (Yes)</option> <option value="N" ${val.toLowerCase()==="n"?"selected":""}>N (No)</option> </select>`; 
        } else if (cleanH.includes("meetinglocation") || cleanH.includes("dismissallocation")) { 
            const isDismissal = cleanH.includes("dismissal"); 
            const optionsList = isDismissal ? dismissalOpts : meetingOpts; 
            const placeholder = isDismissal ? "Select Dismissal..." : "Select Meeting..."; 
            let optionsHtml = optionsList.map(opt => { 
                const isSelected = val.toString().trim().toLowerCase() === opt.toString().trim().toLowerCase(); 
                const safeOpt = window.escapeHtml(opt);
                return `<option value="${safeOpt}" ${isSelected ? "selected" : ""}>${safeOpt}</option>`; 
            }).join(""); 
            const valTrimmed = val.toString().trim(); 
            if (valTrimmed !== "") { 
                const listHasValue = optionsList.some(opt => opt.toString().trim().toLowerCase() === valTrimmed.toLowerCase()); 
                if (!listHasValue) { 
                    optionsHtml += `<option value="${safeVal}" selected>${safeVal} (Current)</option>`; 
                } 
            } 
            inputHtml = ` <select name="${safeHeader}" class="w-full bg-gray-50 dark:bg-black border border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white rounded p-2 text-sm focus:border-green-500 shadow-sm"> <option value="">${placeholder}</option> ${optionsHtml} </select>`; 
        } else if (cleanH.includes("vol") && cleanH.includes("paired")) {
            currentActiveVols = res.activeVolunteers || [];
            currentVolPairedValue = val.toString().split(/[,|\n]+/).map(s=>s.trim()).filter(s=>s);
            
            inputHtml = `
            <div class="w-full bg-gray-50 dark:bg-black border ${isReadOnly ? 'border-gray-200 dark:border-zinc-800 text-gray-500' : 'border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white focus-within:border-green-500'} rounded p-2 text-sm shadow-sm">
                <div id="volPairedTags" class="flex flex-wrap gap-1 ${currentVolPairedValue.length > 0 ? 'mb-1' : ''}">
                    ${currentVolPairedValue.map(v => {
                        const jsSafeVol = window.escapeJsAttr(v);
                        return `<span class="bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-900/50 dark:text-teal-300 dark:border-teal-700/50 px-2 py-0.5 rounded text-xs flex items-center gap-1">${window.escapeHtml(v)} <i class="fa-solid fa-xmark cursor-pointer hover:text-red-500 ml-1" onclick="removeVolPaired('${jsSafeVol}')"></i></span>`;
                    }).join('')}
                </div>
                <input type="hidden" name="${safeHeader}" id="volPairedHidden" value="${window.escapeHtml(currentVolPairedValue.join(', '))}">
                <div class="relative">
                    <input type="text" id="volPairedInput" ${isReadOnly ? 'readonly' : ''} class="w-full bg-transparent outline-none placeholder-gray-400 dark:placeholder-gray-500 text-sm" placeholder="Search volunteer..." autocomplete="off" oninput="filterActiveVols()" onfocus="filterActiveVols()">
                    <ul id="activeVolsList" class="absolute z-50 w-full bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg mt-1 shadow-xl hidden max-h-40 overflow-y-auto pb-6"></ul>
                </div>
            </div>
            `;
        } else if (cleanH.includes("remark")) { 
            inputHtml = `<textarea name="${safeHeader}" rows="8" ${isReadOnly ? 'readonly' : ''} class="w-full bg-gray-50 dark:bg-black border ${isReadOnly ? 'border-gray-200 dark:border-zinc-800 text-gray-500' : 'border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white focus:border-green-500'} rounded p-2 text-sm resize-y [color-scheme:light] dark:[color-scheme:dark] shadow-sm">${safeVal}</textarea>`; 
        } else { 
            let type = "text"; 
            if(cleanH.includes("date")) type = "date"; 
            if(cleanH.includes("time")) type = "time"; 
            inputHtml = `<input name="${safeHeader}" type="${type}" value="${safeVal}" ${isReadOnly ? 'readonly' : ''} class="w-full bg-gray-50 dark:bg-black border ${isReadOnly ? 'border-gray-200 dark:border-zinc-800 text-gray-500' : 'border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white focus:border-green-500'} rounded p-2 text-sm [color-scheme:light] dark:[color-scheme:dark] shadow-sm">`; 
        } 
        fieldsDiv.innerHTML += `<div class="${wrapperClass}"><label class="block text-xs font-bold text-gray-500 dark:text-gray-400 mb-1">${safeHeader}</label>${inputHtml}</div>`; 
    }); 
    
    const attSelect = document.querySelector('select[name*="Attending"], select[name*="attending"]'); 
    if(attSelect) toggleDependentFields(attSelect); 
} else { 
    fieldsDiv.innerHTML = '<div class="text-red-500 dark:text-red-400 font-bold">Error: ' + window.escapeHtml(res.message) + '</div>'; 
} 
}); 
}

function submitAttendance(e) { 
e.preventDefault(); 

const volInput = document.getElementById('volPairedInput');
if (volInput && volInput.value.trim()) {
addVolPaired(volInput.value.trim());
}

let dataObj = {}; 
const formData = new FormData(document.getElementById('attendanceForm')); 
formData.forEach((value, key) => dataObj[key] = value); 

let target = document.getElementById('volNameSearch').value; 
if (!target || target === "") { 
for (let k in dataObj) { 
    if (k.toLowerCase().includes("name")) { 
        target = dataObj[k]; 
        break; 
    } 
} 
}

// Compute Delta payload accurately using fuzzy key matching against normalized originalVolData
let deltaObj = {};
let isChanged = false;
const isNewSubmission = document.getElementById("formTitle").innerText.includes("Add New");
for (let key in dataObj) {
const prevVal = isNewSubmission ? "" : String(getValueFuzzy(originalVolData, key) ?? "").trim();
const currVal = String(dataObj[key] ?? "").trim();
if (currVal !== prevVal) {
    deltaObj[key] = dataObj[key];
    isChanged = true;
}
}

// If completely identical to original data, bypass API
if (!isChanged) {
showOverlay('success', 'No changes detected.');
setTimeout(() => { closeOverlay(); }, 1500);
return;
}

// Ensure critical identifiers are passed in the delta for processing
for (let k in dataObj) {
if (k.toLowerCase().includes("name") || k.toLowerCase().includes("project")) {
    deltaObj[k] = dataObj[k];
}
}

// Optimistic UI: Show success instantly
showOverlay("success", "Attendance submitted securely.");
const url = document.getElementById("volSheetSelector").value;
const isNewAddition = document.getElementById("formTitle").innerText.includes("Add New");

// Optimistically update the local cache so re-selecting is instant and shows the new state
const cacheKey = `${selectedVolType}_${target || 'NEW'}`;
if (personDataCache[cacheKey]) {
    personDataCache[cacheKey] = personDataCache[cacheKey].then(oldRes => {
        if (oldRes && oldRes.success) {
            let newRes = JSON.parse(JSON.stringify(oldRes));
            for (let k in deltaObj) {
                newRes.data[k] = deltaObj[k];
            }
            return newRes;
        }
        return oldRes;
    });
}

const payloadType = selectedVolType;

// Optimistically inject the new name into local arrays so it's instantly searchable
if (isNewAddition && target) {
    if (preloadedNames[payloadType] && !preloadedNames[payloadType].includes(target)) {
        preloadedNames[payloadType].push(target);
        preloadedNames[payloadType].sort();
    }
    if (currentVolTypeRequest === payloadType && allNames && !allNames.includes(target)) {
        allNames.push(target);
        allNames.sort();
    }
}

if (selectedVolType === "volunteer" && isNewAddition) {
    resetVolForm();
    document.getElementById("volNameSearch").value = "";
} else {
    // If we're updating an existing person, we could also hide the form
    document.getElementById('volFormContainer').classList.add('hidden');
    document.getElementById("volNameSearch").value = "";
    toggleClearBtn('volNameSearch');
}

setTimeout(() => { closeOverlay(); }, 1200);

const payload = { sheetUrl: url, type: payloadType, data: deltaObj, targetName: target }; 

// Instant WebSocket broadcast so Tracker, Pairing, Grouping, and other Volunteer tabs update immediately
if (typeof window.collabSend === 'function') {
    window.collabSend({
        type: 'live:personAttendance',
        sheetUrl: url,
        personType: payloadType,
        targetName: target,
        data: deltaObj
    });
}

// Background sync (Fire and forget)
apiCall("submitAttendanceData", payload).then(res => { 
if(res.success) {
    // Refresh the definitive list from the backend in the background
    apiCall("getNamesList", { url: url, type: payloadType }).then(r => { 
        if(r.success) {
            preloadedNames[payloadType] = r.names;
            if (currentVolTypeRequest === payloadType) {
                allNames = r.names;
            }
        } 
    }); 
} else {
    console.error("Background sync failed:", res.message);
    setTimeout(() => showOverlay("error", "Sync Error: " + res.message), 500);
}
}).catch(e => console.error("Sync Error", e));
}

// ==========================================
// REAL-TIME COLLABORATIVE WEBSOCKET LISTENERS
// ==========================================
(function initVolunteerRealtimeListeners() {
if (typeof window.collabOn !== 'function') return;

window.collabOn('delta:personAttendance', (msg) => {
const currentUrl = document.getElementById('volSheetSelector')?.value;
if (!currentUrl || msg.sheetUrl !== currentUrl) return;

const pType = String(msg.personType || msg.role || '').toLowerCase();
const tName = msg.targetName;
if (!tName) return;

// Add newly added volunteer/trainee name to live search lists immediately
if (preloadedNames[pType] && !preloadedNames[pType].includes(tName)) {
preloadedNames[pType].push(tName);
preloadedNames[pType].sort();
if (currentVolTypeRequest === pType && Array.isArray(allNames) && !allNames.includes(tName)) {
allNames.push(tName);
allNames.sort();
}
}

// Invalidate or patch local personDataCache for that person so next lookup is fresh
const cacheKey = `${pType}_${tName}`;
delete personDataCache[cacheKey];
delete personDataCache[`${pType}_NEW`];
});

window.collabOn('delta:pairing', (msg) => {
const currentUrl = document.getElementById('volSheetSelector')?.value;
if (!currentUrl || msg.sheetUrl !== currentUrl) return;
if (Array.isArray(msg.updates)) {
msg.updates.forEach(u => {
delete personDataCache[`trainee_${u.traineeName}`];
});
}
});

window.collabOn('state:pairingData', (msg) => {
const currentUrl = document.getElementById('volSheetSelector')?.value;
if (!currentUrl || msg.sheetUrl !== currentUrl) return;
personDataCache = {};
});
})();