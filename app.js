/* いきものログ: ローカル優先の観察記録PWA */
const $ = (selector) => document.querySelector(selector);
const DATABASE_NAME = 'ikimono-photo-log';
const DATABASE_VERSION = 6;
const SIGHTINGS = 'sightings';
const TAXA = 'taxa';
const SETTINGS = 'settings';
const TRAITS = 'traits';
const POINTS = 'points';
const JAF_URL = 'https://www.museum.kagoshima-u.ac.jp/staff/motomura/jaf.html';
const INITIAL_TAXONOMY = './data/fish-jaf-2026-07-06.json';
const INITIAL_TRAITS = './data/traits.json';

const state = { db: null, records: [], points: [], editingPoint: null, overviewGroups: new Map(), taxa: [], traits: [], traitsMetadata: null, overviewMap: null, overviewMarkers: new Map(), overviewInfoWindow: null, overviewInitStarted: false, pickerMap: null, pickerMarker: null, pickerInitStarted: false, pickerSelected: null, pointMap: null, pointMapMarker: null, pointMapMarkers: new Map(), pointMapInitStarted: false, pendingFiles: [], pendingMetas: [], coordsFromExif: false, cardUrls: [], previewUrl: null, detailUrl: null, folderHandle: null, taxonomyMetadata: null, viewMode: (() => { try { return localStorage.getItem('ikimono-view-mode') === 'list' ? 'list' : 'grid'; } catch (error) { return 'grid'; } })(), editingRecord: null, supabase: null, syncUser: null, syncing: false, lastSyncAt: null };
const elements = {
  dialog: $('#recordDialog'), detailDialog: $('#detailDialog'), settingsDialog: $('#settingsDialog'), form: $('#recordForm'), dialogEyebrow: $('#dialogEyebrow'), dialogTitle: $('#dialogTitle'), saveRecordButton: $('#saveRecordButton'), photoInput: $('#photoInput'), cameraInput: $('#cameraInput'), dropzone: $('#dropzone'), uploadStep: $('#uploadStep'), detailsStep: $('#detailsStep'), filePreview: $('#filePreview'), metadataStatus: $('#metadataStatus'), formTraits: $('#formTraits'), exportStatus: $('#exportStatus'), traitsStatus: $('#traitsStatus'), traitsFile: $('#traitsFileInput'),
  taxonGroup: $('#taxonGroupInput'), species: $('#speciesInput'), speciesDatalist: $('#speciesDatalist'), taxonMatchStatus: $('#taxonMatchStatus'), scientificName: $('#scientificNameInput'), order: $('#orderInput'), family: $('#familyInput'), capturedAt: $('#capturedAtInput'), place: $('#placeInput'), lat: $('#latInput'), lng: $('#lngInput'), notes: $('#notesInput'), needsIdInput: $('#needsIdInput'), pointSelect: $('#pointSelect'), pointsOverview: $('#pointsOverview'), pointsStatus: $('#pointsStatus'), pointsDialog: $('#pointsDialog'), pointName: $('#pointNameInput'), pointLat: $('#pointLatInput'), pointLng: $('#pointLngInput'), pointNotes: $('#pointNotesInput'), pointsManagerList: $('#pointsManagerList'), pointSaveButton: $('#pointSaveButton'), pointCancelEditButton: $('#pointCancelEditButton'), traitsDialog: $('#traitsDialog'), traitsBreadcrumb: $('#traitsBreadcrumb'), traitsSearch: $('#traitsSearchInput'), traitsSpeciesList: $('#traitsSpeciesList'), traitsDetail: $('#traitsDetail'), pointNameHint: $('#pointNameHint'), zoomDialog: $('#zoomDialog'), zoomStage: $('#zoomStage'), zoomImage: $('#zoomImage'), duplicatesDialog: $('#duplicatesDialog'), duplicatesList: $('#duplicatesList'), backToTop: $('#backToTopButton'),
  recordsGrid: $('#recordsGrid'), recordsList: $('#recordsList'), empty: $('#emptyState'), speciesFilter: $('#speciesFilter'), orderFilter: $('#orderFilter'), familyFilter: $('#familyFilter'), methodFilter: $('#methodFilter'), fromDate: $('#fromDateFilter'), toDate: $('#toDateFilter'), needsIdFilter: $('#needsIdFilter'), sort: $('#sortSelect'), clearFilter: $('#clearFilterButton'),
  recordCount: $('#recordCount'), speciesCount: $('#speciesCount'), orderCount: $('#orderCount'), familyCount: $('#familyCount'), listResult: $('#listResult'), mapHint: $('#mapHint'), toast: $('#toast'),
  taxonomyStatus: $('#taxonomyStatus'), taxonomyBadge: $('#taxonomyBadge'), taxonomyFile: $('#taxonomyFileInput'), folderStatus: $('#folderStatus'), chooseFolder: $('#chooseFolderButton'), identifyButton: $('#identifyButton'), aiStatus: $('#aiStatus'), aiCandidates: $('#aiCandidates'), useMapCenter: $('#useMapCenterButton'), pickerCoordinate: $('#pickerCoordinate'), authStatus: $('#authStatus'), syncStateBadge: $('#syncStateBadge'), authForm: $('#authForm'), authEmail: $('#authEmail'), authPassword: $('#authPassword'), signInButton: $('#signInButton'), signUpButton: $('#signUpButton'), signOutButton: $('#signOutButton'), syncNowButton: $('#syncNowButton')
};

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SIGHTINGS)) database.createObjectStore(SIGHTINGS, { keyPath: 'id' });
      if (!database.objectStoreNames.contains(TAXA)) {
        const store = database.createObjectStore(TAXA, { keyPath: 'id' });
        store.createIndex('japaneseName', 'japaneseName', { unique: false });
        store.createIndex('taxonGroup', 'taxonGroup', { unique: false });
      }
      if (!database.objectStoreNames.contains(SETTINGS)) database.createObjectStore(SETTINGS, { keyPath: 'key' });
      if (!database.objectStoreNames.contains(TRAITS)) database.createObjectStore(TRAITS, { keyPath: 'species' });
      if (!database.objectStoreNames.contains(POINTS)) database.createObjectStore(POINTS, { keyPath: 'id' });
    };
    request.onsuccess = () => { state.db = request.result; resolve(); };
    request.onerror = () => reject(request.error);
  });
}
function requestFromStore(storeName, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = state.db.transaction(storeName, mode);
    const request = operation(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
const getAll = (store) => requestFromStore(store, 'readonly', (objectStore) => objectStore.getAll());
const put = (store, value) => requestFromStore(store, 'readwrite', (objectStore) => objectStore.put(value));
const remove = (store, key) => requestFromStore(store, 'readwrite', (objectStore) => objectStore.delete(key));
const getSetting = (key) => requestFromStore(SETTINGS, 'readonly', (store) => store.get(key));
const setSetting = (key, value) => put(SETTINGS, { key, value, updatedAt: new Date().toISOString() });

function transactionDone(transaction) { return new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error); transaction.onabort = () => reject(transaction.error); }); }
async function replaceTaxa(entries, metadata) {
  const transaction = state.db.transaction([TAXA, SETTINGS], 'readwrite');
  const taxaStore = transaction.objectStore(TAXA);
  taxaStore.clear();
  entries.forEach((entry, index) => taxaStore.put({ ...entry, id: entry.id || `${entry.taxonGroup || 'other'}:import:${index}:${entry.japaneseName}` }));
  transaction.objectStore(SETTINGS).put({ key: 'taxonomyMetadata', value: metadata, updatedAt: new Date().toISOString() });
  await transactionDone(transaction);
  state.taxa = await getAll(TAXA);
  state.taxonomyMetadata = metadata;
  renderSpeciesDatalist(); renderTaxonomyStatus();
}

function text(value) { return (value ?? '').toString().trim(); }
function safeName(value, fallback) { return text(value).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '・').replace(/[. ]+$/g, '').slice(0, 80) || fallback; }
function toLocalDateTime(value) { if (!value) return ''; const date = value instanceof Date ? value : new Date(value); if (Number.isNaN(date.getTime())) return ''; const pad = (number) => String(number).padStart(2, '0'); return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`; }
function formatDate(value) { if (!value) return '撮影日時なし'; const date = new Date(value); return Number.isNaN(date.getTime()) ? '撮影日時なし' : new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date); }
function numberOrNull(value) { const number = Number.parseFloat(value); return Number.isFinite(number) ? number : null; }
function validCoordinates(lat, lng) { return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180; }
function escapeHTML(value = '') { return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }
function showToast(message) { elements.toast.textContent = message; elements.toast.classList.add('show'); window.setTimeout(() => elements.toast.classList.remove('show'), 3600); }
function activeRecords() { return state.records.filter((record) => !record.deletedAt); }


/* ===== 登録ポイント（採集場所） ===== */
const POINT_MATCH_DEGREES = 0.001; // 約100m。これより近い座標は同じポイントとみなす
function activePoints() { return state.points.filter((point) => !point.deletedAt).sort((a, b) => a.name.localeCompare(b.name, 'ja')); }
function findPoint(id) { if (!id) return null; return activePoints().find((point) => point.id === id) || null; }
function pointRecordCount(pointId) { return activeRecords().filter((record) => record.pointId === pointId).length; }
function nearestPoint(lat, lng, maxDegrees = POINT_MATCH_DEGREES) {
  if (!validCoordinates(lat, lng)) return null;
  let best = null, bestDistance = Infinity;
  activePoints().forEach((point) => { if (!validCoordinates(point.latitude, point.longitude)) return; const distance = Math.max(Math.abs(point.latitude - lat), Math.abs(point.longitude - lng)); if (distance < bestDistance) { bestDistance = distance; best = point; } });
  return bestDistance <= maxDegrees ? best : null;
}
async function loadPoints() { state.points = await getAll(POINTS); }
// 記録が0件のまま24時間以上経ったポイントは自動で片付ける（削除フラグ方式なので、次回の同期で他の端末からも消える）
async function cleanupEmptyPoints() {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  let changed = false;
  for (const point of activePoints()) {
    if (pointRecordCount(point.id) > 0) continue;
    const created = Date.parse(point.createdAt) || 0;
    if (!created || created > cutoff) continue; // 作りたてのポイントは消さない
    await put(POINTS, { ...point, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    changed = true;
  }
  if (changed) { await loadPoints(); renderPointOptions(); renderPointsOverview(); renderPointsManager(); }
  return changed;
}
function renderPointOptions() {
  if (!elements.pointSelect) return;
  const current = elements.pointSelect.value;
  elements.pointSelect.replaceChildren(new Option('選択しない（場所を自由入力）', ''));
  const lastUsed = new Map();
  activeRecords().forEach((record) => { if (!record.pointId) return; const t = record.capturedAt || record.createdAt || ''; if (t > (lastUsed.get(record.pointId) || '')) lastUsed.set(record.pointId, t); });
  const sortedPoints = [...activePoints()].sort((a, b) => (lastUsed.get(b.id) || '').localeCompare(lastUsed.get(a.id) || '') || (a.createdAt || '').localeCompare(b.createdAt || ''));
  sortedPoints.forEach((point) => elements.pointSelect.add(new Option(`${point.name}（${pointRecordCount(point.id)}件）`, point.id)));
  elements.pointSelect.value = findPoint(current) ? current : '';
}
function renderPointsStatus() { if (elements.pointsStatus) elements.pointsStatus.textContent = activePoints().length ? `${activePoints().length}件のポイントを登録しています。` : 'ポイントはまだ登録されていません。記録入力画面の「この地点をポイント登録」から追加できます。'; }
function renderPointsOverview() {
  renderPointsStatus();
  if (!elements.pointsOverview) return;
  const points = activePoints();
  elements.pointsOverview.replaceChildren();
  if (!points.length) { elements.pointsOverview.innerHTML = '<p class="muted">登録ポイントはまだありません。よく行く場所を登録すると、地図のピンが地点ごとにまとまります。</p>'; return; }
  points.forEach((point) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'point-chip';
    button.textContent = `📍 ${point.name}（${pointRecordCount(point.id)}件）`;
    button.addEventListener('click', () => focusPoint(point));
    elements.pointsOverview.append(button);
  });
}
function syncPointSelectWithCoordinates() {
  if (!elements.pointSelect || !elements.pointSelect.value) return;
  const point = findPoint(elements.pointSelect.value); if (!point) { elements.pointSelect.value = ''; return; }
  const lat = numberOrNull(elements.lat.value), lng = numberOrNull(elements.lng.value);
  if (!validCoordinates(lat, lng) || Math.max(Math.abs(point.latitude - lat), Math.abs(point.longitude - lng)) > POINT_MATCH_DEGREES) elements.pointSelect.value = '';
}
function applyPointSelection() {
  const point = findPoint(elements.pointSelect.value);
  if (!point) return;
  state.coordsFromExif = false;
  elements.place.value = point.name;
  elements.lat.value = point.latitude.toFixed(6); elements.lng.value = point.longitude.toFixed(6);
  initializePickerMap(); refreshPickerMapLayout(true);
}
async function registerPointFromForm() {
  const lat = numberOrNull(elements.lat.value), lng = numberOrNull(elements.lng.value);
  if (!validCoordinates(lat, lng)) return showToast('先に写真のGPS・地図タップ・緯度経度入力で地点を決めてください。');
  const existing = nearestPoint(lat, lng);
  if (existing) { elements.pointSelect.value = existing.id; elements.place.value = existing.name; return showToast(`近くに登録済みのポイント「${existing.name}」があるため、そちらを選びました。`); }
  let name = elements.place.value.trim();
  if (!name) { name = text(window.prompt('ポイント名を入力してください（例：辰ノ口 磯場A）') || ''); if (!name) return; }
  const now = new Date().toISOString();
  const point = { id: crypto.randomUUID(), name, latitude: lat, longitude: lng, notes: '', createdAt: now, updatedAt: now, deletedAt: null };
  await put(POINTS, point); await loadPoints(); renderPointOptions(); renderPointsOverview(); renderPointsManager();
  elements.pointSelect.value = point.id; elements.place.value = point.name;
  showToast(`ポイント「${point.name}」を登録しました。`);
}
function resetPointForm() { state.editingPoint = null; elements.pointName.value = ''; elements.pointLat.value = ''; elements.pointLng.value = ''; elements.pointNotes.value = ''; elements.pointSaveButton.textContent = 'ポイントを保存'; elements.pointCancelEditButton.hidden = true; if (state.pointMapMarker) state.pointMapMarker.setVisible(false); if (elements.pointNameHint) elements.pointNameHint.textContent = ''; }
function openPointsDialog(prefill = null) {
  renderPointsManager();
  if (prefill && validCoordinates(prefill.lat, prefill.lng) && !state.editingPoint) { elements.pointLat.value = prefill.lat.toFixed(6); elements.pointLng.value = prefill.lng.toFixed(6); if (prefill.name) elements.pointName.value = prefill.name; }
  if (!elements.pointsDialog.open) elements.pointsDialog.showModal();
  initPointMap(); refreshPointMapLayout(); renderPointMapMarkers();
  if (prefill && validCoordinates(prefill.lat, prefill.lng) && !state.editingPoint) setPointMarkerPosition(prefill.lat, prefill.lng);
}
function renderPointsManager() {
  if (!elements.pointsManagerList) return;
  const points = activePoints();
  elements.pointsManagerList.replaceChildren();
  if (!points.length) { elements.pointsManagerList.innerHTML = '<p class="muted">登録ポイントはまだありません。上のフォーム、または記録入力画面から登録できます。</p>'; return; }
  points.forEach((point) => {
    const row = document.createElement('div'); row.className = 'point-row';
    const info = document.createElement('div');
    info.innerHTML = `<strong>${escapeHTML(point.name)}</strong><br><span class="muted">${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)} ・ 記録 ${pointRecordCount(point.id)}件</span>${point.notes ? `<br><span class="muted">${escapeHTML(point.notes)}</span>` : ''}`;
    const actions = document.createElement('div'); actions.className = 'point-row-actions';
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'edit-button'; edit.textContent = '編集';
    edit.addEventListener('click', () => startEditPoint(point));
    const del = document.createElement('button'); del.type = 'button'; del.className = 'edit-button point-delete'; del.textContent = '削除';
    del.addEventListener('click', async () => { if (!confirm(`ポイント「${point.name}」を削除しますか？\n登録済みの記録（場所名・座標）は残ります。`)) return; await put(POINTS, { ...point, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }); if (state.editingPoint?.id === point.id) resetPointForm(); await loadPoints(); renderPointOptions(); renderPointsOverview(); renderPointsManager(); renderPointMapMarkers(); refreshView(); showToast('ポイントを削除しました。'); autoSync(); });
    actions.append(edit, del); row.append(info, actions); elements.pointsManagerList.append(row);
  });
}
async function savePointFromManager() {
  const name = elements.pointName.value.trim(); const lat = numberOrNull(elements.pointLat.value), lng = numberOrNull(elements.pointLng.value);
  if (!name) return showToast('ポイント名を入力してください。');
  if (!validCoordinates(lat, lng)) return showToast('緯度・経度を正しく入力してください。');
  const now = new Date().toISOString();
  const point = state.editingPoint ? { ...state.editingPoint, name, latitude: lat, longitude: lng, notes: elements.pointNotes.value.trim(), updatedAt: now } : { id: crypto.randomUUID(), name, latitude: lat, longitude: lng, notes: elements.pointNotes.value.trim(), createdAt: now, updatedAt: now, deletedAt: null };
  await put(POINTS, point);
  // 編集中ポイントの座標・名前が変わったら、そのポイントに紐づく記録の表示名も追随させる
  if (state.editingPoint) { for (const record of state.records.filter((r) => r.pointId === point.id && !r.deletedAt)) { const updated = { ...record, place: point.name, latitude: point.latitude, longitude: point.longitude, updatedAt: now }; await put(SIGHTINGS, updated); } }
  resetPointForm(); await loadPoints(); await loadAndRender(); renderPointsManager(); renderPointMapMarkers();
  if (state.pointMap) state.pointMap.setCenter({ lat: point.latitude, lng: point.longitude });
  showToast(`ポイント「${name}」を保存しました。`);
  autoSync();
}

/* ===== 地名の候補（座標→近くの川・海・湖、なければ市町村） ===== */
async function fetchWithTimeout(url, options = {}, ms = 9000) { const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), ms); try { return await fetch(url, { ...options, signal: controller.signal }); } finally { clearTimeout(timer); } }
function haversineMeters(lat1, lng1, lat2, lng2) { const R = 6371000, rad = (d) => d * Math.PI / 180; const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1); const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(a)); }
async function suggestPlaceName(lat, lng) {
  try {
    const query = `[out:json][timeout:8];(nwr(around:1200,${lat},${lng})["name"]["waterway"];nwr(around:1200,${lat},${lng})["name"]["natural"~"^(water|bay|strait)$"];nwr(around:1600,${lat},${lng})["name"]["place"~"^(sea|ocean)$"];);out tags center 30;`;
    const response = await fetchWithTimeout('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` });
    if (response.ok) {
      const data = await response.json(); let best = null, bestDistance = Infinity;
      for (const el of data.elements || []) { const name = el.tags?.name; if (!name) continue; const elLat = el.lat ?? el.center?.lat, elLng = el.lon ?? el.center?.lon; if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) continue; const distance = haversineMeters(lat, lng, elLat, elLng); if (distance < bestDistance) { bestDistance = distance; best = name; } }
      if (best) return { name: best, kind: '近くの川・湖・海の名前' };
    }
  } catch (error) { console.warn(error); }
  try {
    const response = await fetchWithTimeout(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&accept-language=ja`, { headers: { Accept: 'application/json' } });
    if (response.ok) {
      const data = await response.json(); const address = data.address || {}; const feature = text(data.name);
      const municipality = address.city || address.town || address.village || address.county || '';
      const district = address.suburb || address.neighbourhood || address.quarter || '';
      if (feature && feature !== address.road) return { name: feature, kind: '近くの地名' };
      const combined = [municipality, district].filter(Boolean).join(' ');
      if (combined) return { name: combined, kind: '市町村・地区名' };
      if (municipality) return { name: municipality, kind: '市町村名' };
    }
  } catch (error) { console.warn(error); }
  return null;
}
async function maybeSuggestPointName(force = false) {
  if (!elements.pointNameHint) return;
  if (!force && elements.pointName.value.trim()) return;
  const lat = numberOrNull(elements.pointLat.value), lng = numberOrNull(elements.pointLng.value);
  if (!validCoordinates(lat, lng)) { if (force) elements.pointNameHint.textContent = '先に地図クリックか緯度・経度で地点を決めてください。'; return; }
  elements.pointNameHint.textContent = '地名の候補を取得中…';
  const suggestion = await suggestPlaceName(lat, lng);
  if (suggestion && (force || !elements.pointName.value.trim())) { elements.pointName.value = suggestion.name; elements.pointNameHint.textContent = `候補「${suggestion.name}」（${suggestion.kind}）を入れました。違えば書き換えてください。`; }
  else elements.pointNameHint.textContent = '地名の候補が見つかりませんでした。名前を入力してください。';
}
async function maybeSuggestRecordPlaceName(lat, lng) { if (elements.place.value.trim()) return; const suggestion = await suggestPlaceName(lat, lng); if (suggestion && !elements.place.value.trim()) elements.place.value = suggestion.name; }

/* ===== ポイント管理の地図（ピンで場所を管理） ===== */
function setPointMarkerPosition(lat, lng) { if (!state.pointMapMarker) return; state.pointMapMarker.setPosition({ lat, lng }); state.pointMapMarker.setVisible(true); }
function setPointCoordinates(lat, lng) { elements.pointLat.value = lat.toFixed(6); elements.pointLng.value = lng.toFixed(6); setPointMarkerPosition(lat, lng); maybeSuggestPointName(false); }
async function initPointMap() {
  if (state.pointMap || state.pointMapInitStarted) return;
  state.pointMapInitStarted = true;
  const element = $('#pointMap'); if (!element) return;
  const ready = await loadGoogleMaps();
  if (!ready || !window.google?.maps) { showMapUnavailable(element, mapsUnavailableMessage()); return; }
  const firstPoint = activePoints()[0];
  const initial = validCoordinates(numberOrNull(elements.pointLat.value), numberOrNull(elements.pointLng.value)) ? { lat: numberOrNull(elements.pointLat.value), lng: numberOrNull(elements.pointLng.value) } : (firstPoint ? { lat: firstPoint.latitude, lng: firstPoint.longitude } : null);
  state.pointMap = new google.maps.Map(element, { center: initial || DEFAULT_MAP_CENTER, zoom: initial ? 13 : 5, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
  state.pointMapMarker = new google.maps.Marker({ map: state.pointMap, visible: false, draggable: true });
  state.pointMapMarker.addListener('dragend', () => { const position = state.pointMapMarker.getPosition(); if (position) setPointCoordinates(position.lat(), position.lng()); });
  state.pointMap.addListener('click', (event) => setPointCoordinates(event.latLng.lat(), event.latLng.lng()));
  renderPointMapMarkers();
  if (initial) setPointMarkerPosition(initial.lat, initial.lng);
}
function refreshPointMapLayout() {
  const apply = () => { if (state.pointMap && window.google?.maps) { google.maps.event.trigger(state.pointMap, 'resize'); const lat = numberOrNull(elements.pointLat.value), lng = numberOrNull(elements.pointLng.value); if (validCoordinates(lat, lng)) state.pointMap.setCenter({ lat, lng }); } };
  window.requestAnimationFrame(() => window.requestAnimationFrame(apply));
  window.setTimeout(apply, 250);
}
function renderPointMapMarkers() {
  if (!state.pointMap || !window.google?.maps) return;
  state.pointMapMarkers.forEach((marker) => marker.setMap(null));
  state.pointMapMarkers = new Map();
  activePoints().forEach((point) => {
    const marker = new google.maps.Marker({ position: { lat: point.latitude, lng: point.longitude }, map: state.pointMap, title: point.name });
    marker.addListener('click', () => startEditPoint(point));
    state.pointMapMarkers.set(point.id, marker);
  });
}
function startEditPoint(point) {
  state.editingPoint = point;
  elements.pointName.value = point.name; elements.pointLat.value = point.latitude.toFixed(6); elements.pointLng.value = point.longitude.toFixed(6); elements.pointNotes.value = point.notes || '';
  elements.pointSaveButton.textContent = '変更を保存'; elements.pointCancelEditButton.hidden = false;
  setPointMarkerPosition(point.latitude, point.longitude);
  if (state.pointMap) { state.pointMap.setCenter({ lat: point.latitude, lng: point.longitude }); state.pointMap.setZoom(14); }
  elements.pointName.focus();
}

/* ===== 同定形質ビューア ===== */
function traitTaxonomy(entry) { const taxon = state.taxa.find((t) => t.japaneseName === entry.species) || state.taxa.find((t) => t.scientificName && entry.scientificName && t.scientificName === entry.scientificName); return { order: taxon?.order || '', family: taxon?.family || '', genus: text(entry.scientificName).split(/\s+/)[0] || '' }; }
function enrichedTraits() { return state.traits.map((entry) => ({ entry, ...traitTaxonomy(entry) })); }
const TRAITS_UNKNOWN = '__unknown__';
let traitsPath = { order: '', family: '', genus: '' };
function traitsKey(value) { return value || TRAITS_UNKNOWN; }
function traitsLabel(key) { return key === TRAITS_UNKNOWN ? '分類不明' : key; }
function traitGenusLabel(key) { if (key === TRAITS_UNKNOWN) return '分類不明'; const names = [...new Set(enrichedTraits().filter((item) => traitsKey(item.genus) === key).map((item) => item.entry.species))]; return names.length ? `${key}（${names[0]}${names.length > 1 ? 'など' : ''}）` : key; }
function renderTraitsBreadcrumb() {
  if (!elements.traitsBreadcrumb) return;
  elements.traitsBreadcrumb.replaceChildren();
  const addCrumb = (label, onClick, current = false) => { const button = document.createElement('button'); button.type = 'button'; button.className = `traits-crumb${current ? ' current' : ''}`; button.textContent = label; if (onClick) button.addEventListener('click', onClick); elements.traitsBreadcrumb.append(button); };
  const addSep = () => { const sep = document.createElement('span'); sep.className = 'traits-crumb-sep'; sep.textContent = '›'; elements.traitsBreadcrumb.append(sep); };
  addCrumb('すべての分類', () => { traitsPath = { order: '', family: '', genus: '' }; renderTraitsViewer(''); }, !traitsPath.order);
  if (traitsPath.order) { addSep(); addCrumb(traitsLabel(traitsPath.order), () => { traitsPath = { order: traitsPath.order, family: '', genus: '' }; renderTraitsViewer(''); }, !traitsPath.family); }
  if (traitsPath.family) { addSep(); addCrumb(traitsLabel(traitsPath.family), () => { traitsPath = { ...traitsPath, genus: '' }; renderTraitsViewer(''); }, !traitsPath.genus); }
  if (traitsPath.genus) { addSep(); addCrumb(traitGenusLabel(traitsPath.genus), null, true); }
}
function openTraitsDialog() { if (!elements.traitsDialog) return; elements.traitsSearch.value = ''; traitsPath = { order: '', family: '', genus: '' }; elements.traitsDetail.innerHTML = '<p class="muted">目→科→属→種の順に選んでください。種を選ぶと、識別ポイントと類似種との見分け方、出典が表示されます。上の検索窓から種名で直接探すこともできます。</p>'; renderTraitsViewer(''); if (!elements.traitsDialog.open) elements.traitsDialog.showModal(); }
function renderTraitsViewer(query) {
  if (!elements.traitsSpeciesList) return;
  const normalized = text(query).toLowerCase();
  const all = enrichedTraits();
  elements.traitsSpeciesList.replaceChildren();
  const showSpecies = (entries) => {
    entries.forEach((entry) => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'traits-chip'; chip.textContent = entry.species;
      chip.addEventListener('click', () => { elements.traitsSpeciesList.querySelectorAll('.traits-chip').forEach((el) => el.classList.remove('active')); chip.classList.add('active'); elements.traitsDetail.innerHTML = traitsHTML(entry) || '<p class="muted">この種の形質データはまだありません。</p>'; });
      elements.traitsSpeciesList.append(chip);
    });
  };
  if (normalized) {
    if (elements.traitsBreadcrumb) elements.traitsBreadcrumb.innerHTML = '<span class="traits-crumb current">検索結果</span>';
    const entries = all.filter((item) => item.entry.species.toLowerCase().includes(normalized) || text(item.entry.scientificName).toLowerCase().includes(normalized)).map((item) => item.entry);
    if (!entries.length) { elements.traitsSpeciesList.innerHTML = '<p class="muted">該当する種がありません。登録されている種だけが対象です。</p>'; return; }
    showSpecies(entries);
    if (entries.length === 1) elements.traitsSpeciesList.querySelector('.traits-chip')?.click();
    return;
  }
  renderTraitsBreadcrumb();
  const showLevel = (levelLabel, pool, keyOf, pick, labelOf = traitsLabel) => {
    const label = document.createElement('p'); label.className = 'traits-level-label'; label.textContent = levelLabel; elements.traitsSpeciesList.append(label);
    const values = [...new Set(pool.map((item) => traitsKey(keyOf(item))))].sort((a, b) => labelOf(a).localeCompare(labelOf(b), 'ja'));
    if (!values.length) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = '該当する分類がありません。'; elements.traitsSpeciesList.append(empty); return; }
    const chipsWrap = document.createElement('div'); chipsWrap.className = 'traits-species-list'; chipsWrap.style.margin = '6px 0 0'; chipsWrap.style.maxHeight = 'none';
    values.forEach((value) => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'traits-chip'; chip.textContent = `${labelOf(value)}（${pool.filter((item) => traitsKey(keyOf(item)) === value).length}種）`;
      chip.addEventListener('click', () => { pick(value); elements.traitsDetail.innerHTML = '<p class="muted">下の階層を選んでください。種を選ぶと、識別ポイントと類似種との見分け方が表示されます。</p>'; renderTraitsViewer(''); });
      chipsWrap.append(chip);
    });
    elements.traitsSpeciesList.append(chipsWrap);
  };
  if (!traitsPath.order) showLevel('目を選んでください', all, (item) => item.order, (value) => { traitsPath = { order: value, family: '', genus: '' }; });
  else if (!traitsPath.family) showLevel('科を選んでください', all.filter((item) => traitsKey(item.order) === traitsPath.order), (item) => item.family, (value) => { traitsPath = { ...traitsPath, family: value, genus: '' }; });
  else if (!traitsPath.genus) showLevel('属を選んでください（属名＋代表種の和名）', all.filter((item) => traitsKey(item.order) === traitsPath.order && traitsKey(item.family) === traitsPath.family), (item) => item.genus, (value) => { traitsPath = { ...traitsPath, genus: value }; }, (value) => traitGenusLabel(value));
  else {
    const entries = all.filter((item) => traitsKey(item.order) === traitsPath.order && traitsKey(item.family) === traitsPath.family && traitsKey(item.genus) === traitsPath.genus).map((item) => item.entry);
    const label = document.createElement('p'); label.className = 'traits-level-label'; label.textContent = '種を選んでください'; elements.traitsSpeciesList.append(label);
    const chipsWrap = document.createElement('div'); chipsWrap.className = 'traits-species-list'; chipsWrap.style.margin = '6px 0 0'; chipsWrap.style.maxHeight = 'none'; elements.traitsSpeciesList.append(chipsWrap);
    entries.forEach((entry) => {
      const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'traits-chip'; chip.textContent = entry.species;
      chip.addEventListener('click', () => { chipsWrap.querySelectorAll('.traits-chip').forEach((el) => el.classList.remove('active')); chip.classList.add('active'); elements.traitsDetail.innerHTML = traitsHTML(entry) || '<p class="muted">この種の形質データはまだありません。</p>'; });
      chipsWrap.append(chip);
    });
    if (!entries.length) chipsWrap.innerHTML = '<p class="muted">該当する種がありません。</p>';
  }
}

async function createPointsFromRecords() {
  const groups = new Map();
  activeRecords().filter((record) => validCoordinates(record.latitude, record.longitude)).forEach((record) => {
    const key = record.place.trim() ? `place:${record.place.trim()}` : `coord:${record.latitude.toFixed(4)},${record.longitude.toFixed(4)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  });
  let created = 0, linked = 0;
  for (const records of groups.values()) {
    const first = records[0];
    let point = nearestPoint(first.latitude, first.longitude) || activePoints().find((candidate) => candidate.name === first.place.trim() && first.place.trim());
    if (!point) {
      const now = new Date().toISOString();
      point = { id: crypto.randomUUID(), name: first.place.trim() || `地点 ${first.latitude.toFixed(4)}, ${first.longitude.toFixed(4)}`, latitude: first.latitude, longitude: first.longitude, notes: '', createdAt: now, updatedAt: now, deletedAt: null };
      await put(POINTS, point); state.points.push(point); created += 1;
    }
    for (const record of records) { if (record.pointId !== point.id) { await put(SIGHTINGS, { ...record, pointId: point.id, updatedAt: new Date().toISOString() }); linked += 1; } }
  }
  await loadPoints(); await loadAndRender(); renderPointsManager();
  showToast(created || linked ? `ポイントを ${created} 件作成し、記録 ${linked} 件を紐付けました。` : '新しく作成できるポイントはありませんでした。');
}

async function initializeTaxonomy() {
  state.taxa = await getAll(TAXA);
  const metadata = await getSetting('taxonomyMetadata');
  state.taxonomyMetadata = metadata?.value || null;
  if (!state.taxa.length) {
    try {
      const response = await fetch(INITIAL_TAXONOMY);
      if (!response.ok) throw new Error('taxonomy fetch failed');
      const payload = await response.json();
      await replaceTaxa(payload.entries, { sourceName: payload.sourceName, sourceUrl: payload.sourceUrl, sourceVersion: payload.sourceVersion, importedAt: payload.importedAt, taxonGroup: payload.taxonGroup });
    } catch (error) {
      console.warn(error);
      elements.taxonomyStatus.textContent = '初期辞書を読み込めませんでした。ローカルサーバーで開くか、Excelを取り込んでください。';
    }
  }
  renderSpeciesDatalist(); renderTaxonomyStatus();
}
function renderTaxonomyStatus() {
  const metadata = state.taxonomyMetadata;
  elements.taxonomyStatus.textContent = metadata ? `${metadata.sourceName || '分類辞書'}：${metadata.sourceVersion || '版情報なし'}（${state.taxa.length.toLocaleString()}件）` : `分類辞書は未設定です（${state.taxa.length}件）。`;
  elements.taxonomyBadge.textContent = metadata?.taxonGroup === 'fish' ? '魚類' : metadata?.taxonGroup || '未設定';
}
function renderSpeciesDatalist() {
  const group = elements.taxonGroup?.value || 'fish';
  const fragment = document.createDocumentFragment();
  state.taxa.filter((entry) => entry.taxonGroup === group).sort((a, b) => a.japaneseName.localeCompare(b.japaneseName, 'ja')).forEach((entry) => { const option = document.createElement('option'); option.value = entry.japaneseName; option.label = `${entry.scientificName} / ${entry.order}・${entry.family}`; fragment.append(option); });
  elements.speciesDatalist.replaceChildren(fragment);
}
function findTaxon(japaneseName, taxonGroup) { const name = text(japaneseName); return state.taxa.find((entry) => entry.japaneseName === name && (!taxonGroup || entry.taxonGroup === taxonGroup)) || null; }
function applyTaxonFromName() {
  const entry = findTaxon(elements.species.value, elements.taxonGroup.value);
  if (!entry) { elements.taxonMatchStatus.textContent = elements.species.value ? '分類辞書に完全一致する種名がありません。学名・目・科を手入力できます。' : ''; elements.taxonMatchStatus.className = 'taxon-match-status field-wide'; renderFormTraits(); return null; }
  elements.scientificName.value = entry.scientificName; elements.order.value = entry.order; elements.family.value = entry.family;
  elements.taxonMatchStatus.textContent = `分類辞書より自動入力：${entry.order} / ${entry.family} / ${entry.scientificName}`;
  elements.taxonMatchStatus.className = 'taxon-match-status field-wide matched';
  renderFormTraits();
  return entry;
}

/* ===== 同定形質（同定のポイント） ===== */
function cleanReference(ref) {
  if (!ref || typeof ref !== 'object') return null;
  const title = text(ref.title);
  if (!title) return null;
  const yearNumber = Number(ref.year);
  return { title, authors: text(ref.authors), year: Number.isFinite(yearNumber) && yearNumber > 0 ? Math.trunc(yearNumber) : text(ref.year), journal: text(ref.journal), doi: text(ref.doi), url: text(ref.url), note: text(ref.note) };
}
function cleanTraitsEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const species = text(entry.species);
  if (!species) return null;
  const points = Array.isArray(entry.points) ? entry.points.map((point) => text(point)).filter(Boolean) : [];
  const similar = Array.isArray(entry.similar) ? entry.similar.map((item) => ({ species: text(item?.species), difference: text(item?.difference) })).filter((item) => item.species && item.difference) : [];
  const references = Array.isArray(entry.references) ? entry.references.map(cleanReference).filter(Boolean) : [];
  return { species, scientificName: text(entry.scientificName), points, similar, cautions: text(entry.cautions), source: text(entry.source), references };
}
async function storeTraitsEntries(entries, metadata) {
  const transaction = state.db.transaction([TRAITS, SETTINGS], 'readwrite');
  const store = transaction.objectStore(TRAITS);
  entries.forEach((entry) => store.put(entry));
  if (metadata) transaction.objectStore(SETTINGS).put({ key: 'traitsMetadata', value: metadata, updatedAt: new Date().toISOString() });
  await transactionDone(transaction);
  state.traits = await getAll(TRAITS);
  if (metadata) state.traitsMetadata = metadata;
  renderTraitsStatus();
}
async function initializeTraits() {
  state.traits = await getAll(TRAITS);
  const metadata = await getSetting('traitsMetadata');
  state.traitsMetadata = metadata?.value || null;
  try {
    const response = await fetch(INITIAL_TRAITS);
    if (!response.ok) throw new Error('traits fetch failed');
    const payload = await response.json();
    const entries = (Array.isArray(payload.entries) ? payload.entries : []).map(cleanTraitsEntry).filter(Boolean);
    const bundledVersion = text(payload.sourceVersion);
    const storedVersion = (await getSetting('bundledTraitsVersion'))?.value || '';
    const isFirstLoad = !state.traits.length;
    if (entries.length && (isFirstLoad || (bundledVersion && bundledVersion !== storedVersion))) {
      // バンドル版が新しい場合はバンドル分だけを種名で上書きする。ユーザーが取り込んだ独自エントリは残す。
      await storeTraitsEntries(entries, isFirstLoad ? { sourceName: payload.sourceName || '同定形質データ', sourceVersion: payload.sourceVersion || '', importedAt: payload.importedAt || new Date().toISOString() } : null);
      await setSetting('bundledTraitsVersion', bundledVersion);
    }
  } catch (error) {
    console.warn(error);
  }
  renderTraitsStatus();
}
function renderTraitsStatus() {
  if (!elements.traitsStatus) return;
  const metadata = state.traitsMetadata;
  elements.traitsStatus.textContent = state.traits.length ? `${metadata?.sourceName || '同定形質データ'}：${state.traits.length}種分の同定ポイントを登録しています。` : '同定形質データはまだ登録されていません。JSONを取り込むと、同定のポイントを表示できます。';
}
function findTraits(species) { const name = text(species); if (!name) return null; return state.traits.find((entry) => entry.species === name) || null; }
function traitsHTML(entry) {
  if (!entry) return '';
  const points = entry.points.length ? `<p class="traits-label">識別ポイント</p><ul>${entry.points.map((point) => `<li>${escapeHTML(point)}</li>`).join('')}</ul>` : '';
  const similar = entry.similar.length ? `<p class="traits-label">類似種との見分け方</p><ul>${entry.similar.map((item) => `<li><strong>${escapeHTML(item.species)}</strong>：${escapeHTML(item.difference)}</li>`).join('')}</ul>` : '';
  const cautions = entry.cautions ? `<p class="traits-label">注意点</p><p>${escapeHTML(entry.cautions)}</p>` : '';
  const source = entry.source ? `<p class="traits-source">出典：${escapeHTML(entry.source)}</p>` : '';
  const references = Array.isArray(entry.references) ? entry.references : [];
  const referencesHTML = references.length ? `<p class="traits-label">参考文献・出典</p><ul class="traits-references">${references.map((ref) => {
    const citation = `${ref.authors ? `${escapeHTML(ref.authors)} ` : ''}(${escapeHTML(String(ref.year || ''))}) ${escapeHTML(ref.title)}${ref.journal ? `．${escapeHTML(ref.journal)}` : ''}`;
    const link = ref.doi ? `<a href="https://doi.org/${escapeHTML(ref.doi)}" target="_blank" rel="noreferrer">DOI: ${escapeHTML(ref.doi)}</a>` : (ref.url ? `<a href="${escapeHTML(ref.url)}" target="_blank" rel="noreferrer">リンク</a>` : '');
    const note = ref.note ? `<br><span class="traits-ref-note">${escapeHTML(ref.note)}</span>` : '';
    return `<li>${citation}${link ? `<br>${link}` : ''}${note}</li>`;
  }).join('')}</ul>` : '';
  if (!points && !similar && !cautions && !referencesHTML) return '';
  return `<div class="traits-box"><p class="eyebrow">IDENTIFICATION</p><h3 class="traits-title">同定のポイント${entry.scientificName ? ` <span class="traits-scientific">${escapeHTML(entry.scientificName)}</span>` : ''}</h3>${points}${similar}${cautions}${referencesHTML}${source}</div>`;
}
function renderFormTraits() {
  if (!elements.formTraits) return;
  const html = traitsHTML(findTraits(elements.species.value));
  elements.formTraits.innerHTML = html;
  elements.formTraits.hidden = !html;
}
async function importTraitsFile(file) {
  try {
    const payload = JSON.parse(await file.text());
    const rawEntries = Array.isArray(payload) ? payload : payload.entries;
    if (!Array.isArray(rawEntries) || !rawEntries.length) throw new Error('No entries');
    const entries = rawEntries.map(cleanTraitsEntry).filter(Boolean);
    if (!entries.length) throw new Error('No valid entries');
    await storeTraitsEntries(entries, { sourceName: payload.sourceName || file.name, sourceVersion: payload.sourceVersion || file.name, importedAt: new Date().toISOString() });
    renderFormTraits();
    showToast(`${entries.length}種分の同定形質を取り込みました。`);
  } catch (error) { console.error(error); showToast('同定形質を取り込めませんでした。指定形式のJSONを選んでください。'); } finally { elements.traitsFile.value = ''; }
}

/* ===== 記録の書き出し（バックアップ） ===== */
const TAXON_GROUP_LABELS = { fish: '魚類', bird: '鳥類', insect: '昆虫類', other: 'その他' };
const METHOD_LABELS = { net: '網', fishing: '釣り', diving: 'ダイビング', other: 'その他' };
const METHOD_ICONS = { net: '🕸', fishing: '🎣', diving: '🤿', other: '👀' };
function methodLabel(value) { return METHOD_LABELS[value] || ''; }
function selectedMethod() { return document.querySelector('input[name="method"]:checked')?.value || ''; }
function setMethodSelection(value) { const target = document.querySelector(`input[name="method"][value="${METHOD_LABELS[value] ? value : ''}"]`); if (target) target.checked = true; }
const EXPORT_COLUMNS = ['ID', '種名', '学名', '目', '科', '分類群', '観察方法', '撮影日時', '場所', 'ポイントID', '緯度', '経度', 'メモ', 'ファイル名', '作成日時', '更新日時', '同定待ち'];
function exportRow(record) {
  return [record.id, record.species || '', record.scientificName || '', record.order || '', record.family || '', TAXON_GROUP_LABELS[record.taxonGroup] || record.taxonGroup || '', methodLabel(record.method), record.capturedAt || '', record.place || '', record.pointId || '', validCoordinates(record.latitude, record.longitude) ? record.latitude : '', validCoordinates(record.latitude, record.longitude) ? record.longitude : '', record.notes || '', record.filename || '', record.createdAt || '', record.updatedAt || '', record.needsId ? 'はい' : ''];
}
function exportDatePart() { const now = new Date(); const pad = (number) => String(number).padStart(2, '0'); return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`; }
function downloadBlob(blob, filename) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 4000); }
function exportableRecords() { return activeRecords().slice().sort((a, b) => new Date(a.capturedAt || a.createdAt) - new Date(b.capturedAt || b.createdAt)); }
function exportRecordsCsv() {
  const records = exportableRecords();
  if (!records.length) return showToast('書き出せる記録がありません。');
  const escapeCell = (value) => { const cell = String(value ?? ''); return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell; };
  const csv = [EXPORT_COLUMNS, ...records.map(exportRow)].map((row) => row.map(escapeCell).join(',')).join('\r\n');
  downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `ikimono-log_${exportDatePart()}.csv`);
  showToast(`${records.length}件の記録をCSVに書き出しました。`);
}
function exportRecordsExcel() {
  const records = exportableRecords();
  if (!records.length) return showToast('書き出せる記録がありません。');
  if (!window.XLSX) return showToast('Excelライブラリを読み込めませんでした。インターネット接続を確認してください。');
  const sheet = window.XLSX.utils.aoa_to_sheet([EXPORT_COLUMNS, ...records.map(exportRow)]);
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, sheet, '観察記録');
  window.XLSX.writeFile(workbook, `ikimono-log_${exportDatePart()}.xlsx`);
  showToast(`${records.length}件の記録をExcelに書き出しました。`);
}
function exportRecordsJson() {
  const records = exportableRecords();
  if (!records.length) return showToast('書き出せる記録がありません。');
  const payload = { app: 'ikimono-photo-log', exportedAt: new Date().toISOString(), recordCount: records.length, records: records.map((record) => { const { image, ...rest } = record; return rest; }) };
  downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `ikimono-log_${exportDatePart()}.json`);
  showToast(`${records.length}件の記録をJSONに書き出しました（写真は含まれません）。`);
}


/* ===== 完全バックアップ（写真込み）／復元：ブラウザやURLをまたぐ引っ越し用 ===== */
function blobToDataUrl(blob) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); }); }
async function dataUrlToBlob(dataUrl) { const response = await fetch(dataUrl); return response.blob(); }
async function exportFullBackup() {
  const records = state.records.slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (!records.length && !state.points.length) return showToast('バックアップできる記録がありません。');
  showToast('完全バックアップを作成しています…写真が多いと少し時間がかかります。');
  const sightings = [];
  for (const record of records) {
    const { image, ...rest } = record;
    sightings.push({ ...rest, imageDataUrl: image ? await blobToDataUrl(image) : null });
  }
  const payload = { app: 'ikimono-photo-log', kind: 'full-backup', version: 1, exportedAt: new Date().toISOString(), sightings, points: state.points };
  downloadBlob(new Blob([JSON.stringify(payload)], { type: 'application/json' }), `ikimono-log-full-backup_${exportDatePart()}.json`);
  showToast(`完全バックアップを書き出しました（記録 ${sightings.length} 件／ポイント ${state.points.length} 件、写真込み）。`);
}
async function importFullBackup(file) {
  try {
    const payload = JSON.parse(await file.text());
    if (payload?.app !== 'ikimono-photo-log' || payload?.kind !== 'full-backup' || !Array.isArray(payload.sightings)) throw new Error('invalid backup');
    if (!confirm(`完全バックアップから復元します。\n記録 ${payload.sightings.length} 件／ポイント ${(payload.points || []).length} 件を取り込みます（同じIDの記録はバックアップ側で上書きされます）。よろしいですか？`)) return;
    let restored = 0;
    for (const entry of payload.sightings) {
      const { imageDataUrl, ...rest } = entry;
      const image = imageDataUrl ? await dataUrlToBlob(imageDataUrl) : rest.image || null;
      if (!image) { console.warn('image missing, skip', rest.id); continue; }
      await put(SIGHTINGS, { ...rest, image });
      restored += 1;
    }
    let restoredPoints = 0;
    for (const point of (Array.isArray(payload.points) ? payload.points : [])) { if (point?.id && point?.name) { await put(POINTS, point); restoredPoints += 1; } }
    await loadAndRender(); renderPointsManager();
    showToast(`復元が完了しました（記録 ${restored} 件／ポイント ${restoredPoints} 件）。`);
  } catch (error) { console.error(error); showToast('復元できませんでした。完全バックアップのJSONファイルを選んでください。'); }
}


/* ===== 書き出しフォルダ（record.json＋写真）からの取り込み ===== */
async function importExportFolder(fileList) {
  const files = [...fileList];
  const byDir = new Map();
  for (const file of files) {
    const rel = file.webkitRelativePath || file.name;
    const dir = rel.slice(0, rel.lastIndexOf('/'));
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir).push(file);
  }
  const recordJsonFiles = files.filter((file) => file.name === 'record.json');
  if (!recordJsonFiles.length) return showToast('record.jsonが見つかりませんでした。書き出しフォルダ（写真フォルダなど）を選んでください。');
  if (!confirm(`書き出しフォルダから ${recordJsonFiles.length} 件の記録を取り込みます。よろしいですか？`)) return;
  let imported = 0, skipped = 0;
  for (const jsonFile of recordJsonFiles) {
    try {
      const data = JSON.parse(await jsonFile.text());
      const rel = jsonFile.webkitRelativePath || jsonFile.name;
      const siblings = byDir.get(rel.slice(0, rel.lastIndexOf('/'))) || [];
      const imageFile = siblings.find((file) => file.name === (data.imageFile || data.filename)) || siblings.find((file) => file !== jsonFile && /^image\//.test(file.type || ''));
      if (!imageFile || !data.species) { skipped += 1; continue; }
      const { exportedAt, imageFile: _imageFileName, ...rest } = data;
      const record = { ...rest, id: rest.id || createId(), taxonGroup: rest.taxonGroup || 'fish', pointId: rest.pointId || null, method: rest.method || '', filename: rest.filename || imageFile.name, deletedAt: null, image: imageFile };
      await put(SIGHTINGS, record);
      imported += 1;
    } catch (error) { console.error(error); skipped += 1; }
  }
  await loadAndRender();
  showToast(`取り込みが完了しました（記録 ${imported} 件${skipped ? `／読み込めなかったもの ${skipped} 件` : ''}）。`);
}

async function readPhotoMetadata(file) {
  const fallbackDate = new Date(file.lastModified);
  if (!window.exifr) return { date: fallbackDate, latitude: null, longitude: null };
  try { const metadata = await window.exifr.parse(file, { tiff: true, exif: true, gps: true, translateValues: false }); return { date: metadata?.DateTimeOriginal || metadata?.CreateDate || metadata?.ModifyDate || fallbackDate, latitude: numberOrNull(metadata?.latitude ?? metadata?.GPSLatitude), longitude: numberOrNull(metadata?.longitude ?? metadata?.GPSLongitude) }; } catch { return { date: fallbackDate, latitude: null, longitude: null }; }
}
function revokePreview() { if (state.previewUrl) URL.revokeObjectURL(state.previewUrl); state.previewUrl = null; }
function resetDialog() { revokePreview(); state.pendingFiles = []; state.pendingMetas = []; state.coordsFromExif = false; state.editingRecord = null; elements.form.reset(); elements.taxonGroup.value = 'fish'; elements.dialogEyebrow.textContent = 'NEW SIGHTING'; elements.dialogTitle.textContent = '写真を記録'; elements.saveRecordButton.textContent = '記録を保存'; elements.uploadStep.hidden = false; elements.detailsStep.hidden = true; elements.metadataStatus.textContent = ''; elements.filePreview.replaceChildren(); elements.taxonMatchStatus.textContent = ''; if (elements.formTraits) { elements.formTraits.innerHTML = ''; elements.formTraits.hidden = true; } elements.aiStatus.textContent = ''; elements.aiCandidates.replaceChildren(); state.pickerSelected = null; if (state.pickerMarker) state.pickerMarker.setVisible(false); elements.pickerCoordinate.textContent = ''; renderPointOptions(); renderSpeciesDatalist(); }
function openRecordDialog() { resetDialog(); elements.dialog.showModal(); }
function closeRecordDialog() { elements.dialog.close(); resetDialog(); }
function openEditDialog(record) {
  resetDialog();
  state.editingRecord = record;
  state.pendingFiles = [record.image];
  elements.dialogEyebrow.textContent = 'EDIT SIGHTING';
  elements.dialogTitle.textContent = '記録を編集';
  elements.saveRecordButton.textContent = '変更を保存';
  elements.uploadStep.hidden = true;
  elements.detailsStep.hidden = false;
  state.previewUrl = record.image ? URL.createObjectURL(record.image) : null;
  elements.filePreview.innerHTML = `${state.previewUrl ? `<img src="${state.previewUrl}" alt="記録した写真のプレビュー">` : ''}<p><strong>${escapeHTML(record.filename || '写真')}</strong><br>写真は変更せず、記録情報を編集します（写真をタップすると拡大できます）</p>`;
  wirePreviewZoom(() => state.editingRecord?.image);
  elements.taxonGroup.value = record.taxonGroup || 'fish';
  renderSpeciesDatalist();
  elements.needsIdInput.checked = Boolean(record.needsId);
  elements.species.value = record.species || '';
  elements.scientificName.value = record.scientificName || '';
  elements.order.value = record.order || '';
  elements.family.value = record.family || '';
  elements.capturedAt.value = toLocalDateTime(record.capturedAt);
  elements.place.value = record.place || '';
  elements.lat.value = validCoordinates(record.latitude, record.longitude) ? record.latitude.toFixed(6) : '';
  elements.lng.value = validCoordinates(record.latitude, record.longitude) ? record.longitude.toFixed(6) : '';
  elements.notes.value = record.notes || '';
  setMethodSelection(record.method || '');
  renderPointOptions(); if (record.pointId && findPoint(record.pointId)) elements.pointSelect.value = record.pointId;
  elements.metadataStatus.textContent = '保存済みの記録を編集中です。写真はそのまま保持されます。';
  applyTaxonFromName();
  elements.dialog.showModal();
  initializePickerMap();
  refreshPickerMapLayout(true);
}
async function handleFiles(fileList) {
  const accepted = [...fileList].filter((file) => file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name));
  if (!accepted.length) return showToast('画像ファイルを選択してください。');
  state.pendingFiles = accepted; elements.uploadStep.hidden = true; elements.detailsStep.hidden = false; elements.metadataStatus.textContent = '写真データから撮影情報を読み取っています…';
  revokePreview(); state.previewUrl = URL.createObjectURL(accepted[0]); elements.filePreview.innerHTML = `<img src="${state.previewUrl}" alt="選択した写真のプレビュー"><p><strong>${escapeHTML(accepted[0].name)}</strong><br>${accepted.length > 1 ? `ほか ${accepted.length - 1} 枚も、同じ種名・場所で保存します（種が違う写真は1枚ずつ保存してください）` : '1 枚選択'}を保存します（写真をタップすると拡大できます）</p>`;
  wirePreviewZoom(() => state.pendingFiles[0]);
  state.pendingMetas = [];
  for (const file of accepted) { try { state.pendingMetas.push(await readPhotoMetadata(file)); } catch (error) { console.warn(error); state.pendingMetas.push(null); } }
  const metadata = state.pendingMetas[0] || { date: new Date(accepted[0].lastModified), latitude: null, longitude: null };
  elements.capturedAt.value = toLocalDateTime(metadata.date);
  state.coordsFromExif = validCoordinates(metadata.latitude, metadata.longitude);
  if (validCoordinates(metadata.latitude, metadata.longitude)) { elements.lat.value = metadata.latitude.toFixed(6); elements.lng.value = metadata.longitude.toFixed(6); const matched = nearestPoint(metadata.latitude, metadata.longitude, 0.0005); if (matched) { renderPointOptions(); elements.pointSelect.value = matched.id; elements.place.value = matched.name; elements.metadataStatus.textContent = `撮影日時と位置情報を読み取りました。登録ポイント「${matched.name}」に近いため自動で選びました。`; } else elements.metadataStatus.textContent = '撮影日時と位置情報を写真データから読み取りました。地図上で地点を調整できます。'; } else elements.metadataStatus.textContent = '撮影日時を読み取りました。位置情報は地図をタップするか、緯度・経度を入力できます。';
  initializePickerMap(); refreshPickerMapLayout(true);
}

const DEFAULT_MAP_CENTER = { lat: 35.6812, lng: 139.7671 };
const MAP_KEY_MISSING_MESSAGE = 'Google Mapsを表示するには、app-config.js の googleMapsApiKey にAPIキーを設定してください（手順は GOOGLE_MAPS_SETUP.md）。緯度・経度は手入力できます。';
const MAP_LOAD_FAILED_MESSAGE = 'Google Mapsを読み込めませんでした。インターネット接続とAPIキーの設定をご確認ください。緯度・経度は手入力できます。';
let googleMapsPromise = null;
function mapsUnavailableMessage() { return text(window.IKIMONO_CONFIG?.googleMapsApiKey) ? MAP_LOAD_FAILED_MESSAGE : MAP_KEY_MISSING_MESSAGE; }
function showMapUnavailable(element, message) {
  if (!element) return;
  element.replaceChildren();
  const note = document.createElement('div'); note.className = 'map-unavailable'; note.textContent = message; element.append(note);
}
function loadGoogleMaps() {
  if (window.google?.maps) return Promise.resolve(true);
  if (googleMapsPromise) return googleMapsPromise;
  const apiKey = text(window.IKIMONO_CONFIG?.googleMapsApiKey);
  if (!apiKey) return Promise.resolve(false);
  googleMapsPromise = new Promise((resolve) => {
    const callbackName = '__ikimonoGoogleMapsReady';
    const timer = window.setTimeout(() => resolve(false), 15000);
    window.gm_authFailure = () => { window.clearTimeout(timer); showMapUnavailable($('#map'), MAP_LOAD_FAILED_MESSAGE); showMapUnavailable($('#locationPickerMap'), MAP_LOAD_FAILED_MESSAGE); resolve(false); };
    window[callbackName] = () => { window.clearTimeout(timer); resolve(true); };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&callback=${callbackName}&language=ja&region=JP`;
    script.async = true; script.defer = true;
    script.onerror = () => { window.clearTimeout(timer); resolve(false); };
    document.head.append(script);
  });
  return googleMapsPromise;
}
async function initializeMap() {
  if (state.overviewMap || state.overviewInitStarted) return;
  state.overviewInitStarted = true;
  const element = $('#map'); if (!element) return;
  const ready = await loadGoogleMaps();
  if (!ready || !window.google?.maps) { showMapUnavailable(element, mapsUnavailableMessage()); return; }
  state.overviewMap = new google.maps.Map(element, { center: DEFAULT_MAP_CENTER, zoom: 5, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
  state.overviewInfoWindow = new google.maps.InfoWindow();
  renderMap();
}
function groupKeyForRecord(record) { const point = record.pointId ? findPoint(record.pointId) : null; return point ? `point:${point.id}` : `coord:${record.latitude.toFixed(5)},${record.longitude.toFixed(5)}`; }
function buildOverviewGroups() {
  const groups = new Map();
  activeRecords().filter((record) => validCoordinates(record.latitude, record.longitude)).forEach((record) => {
    const point = record.pointId ? findPoint(record.pointId) : null;
    const key = groupKeyForRecord(record);
    if (!groups.has(key)) groups.set(key, { key, point, lat: point ? point.latitude : record.latitude, lng: point ? point.longitude : record.longitude, title: point ? point.name : (record.place || record.species), records: [] });
    groups.get(key).records.push(record);
  });
  state.overviewGroups = groups;
  return groups;
}
function openOverviewPopup(group, marker) {
  if (!state.overviewInfoWindow || !state.overviewMap) return;
  const speciesCounts = new Map();
  group.records.forEach((record) => speciesCounts.set(record.species, (speciesCounts.get(record.species) || 0) + 1));
  const speciesList = [...speciesCounts.entries()].slice(0, 6).map(([species, count]) => `${escapeHTML(species)}${count > 1 ? ` ×${count}` : ''}`).join('、');
  const more = speciesCounts.size > 6 ? ` ほか${speciesCounts.size - 6}種` : '';
  state.overviewInfoWindow.setContent(`<strong>${escapeHTML(group.title)}</strong><br>${group.records.length}件の記録<br>${speciesList}${more}`);
  state.overviewInfoWindow.open(state.overviewMap, marker);
}
function renderMap() {
  const groups = buildOverviewGroups();
  const locatedCount = [...groups.values()].reduce((sum, group) => sum + group.records.length, 0);
  elements.mapHint.textContent = locatedCount ? `${locatedCount}件の記録を ${groups.size} 地点のピンにまとめて表示しています。ピンの数字は記録件数です。` : '位置情報付きの写真を追加すると、ここにピンが表示されます。';
  if (!state.overviewMap) return;
  state.overviewMarkers.forEach((marker) => marker.setMap(null));
  state.overviewMarkers = new Map();
  groups.forEach((group) => {
    const marker = new google.maps.Marker({ position: { lat: group.lat, lng: group.lng }, map: state.overviewMap, title: group.title, label: group.records.length > 1 ? { text: String(group.records.length), color: '#ffffff', fontWeight: '700', fontSize: '11px' } : undefined });
    marker.addListener('click', () => openOverviewPopup(group, marker));
    state.overviewMarkers.set(group.key, marker);
  });
  const groupList = [...groups.values()];
  if (!groupList.length) { state.overviewMap.setCenter(DEFAULT_MAP_CENTER); state.overviewMap.setZoom(5); }
  else if (groupList.length === 1) { state.overviewMap.setCenter({ lat: groupList[0].lat, lng: groupList[0].lng }); state.overviewMap.setZoom(13); }
  else { const bounds = new google.maps.LatLngBounds(); groupList.forEach((group) => bounds.extend({ lat: group.lat, lng: group.lng })); state.overviewMap.fitBounds(bounds, 40); }
}
function focusMap(record) {
  document.querySelector('.map-panel').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!state.overviewMap) return;
  const group = state.overviewGroups.get(groupKeyForRecord(record));
  const lat = group ? group.lat : record.latitude, lng = group ? group.lng : record.longitude;
  state.overviewMap.setCenter({ lat, lng });
  state.overviewMap.setZoom(15);
  const marker = group ? state.overviewMarkers.get(group.key) : null;
  if (marker && group) openOverviewPopup(group, marker);
}
function focusPoint(point) {
  document.querySelector('.map-panel').scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!state.overviewMap) { showToast('地図がまだ読み込まれていません。APIキー設定後に表示されます。'); return; }
  state.overviewMap.setCenter({ lat: point.latitude, lng: point.longitude });
  state.overviewMap.setZoom(15);
  const group = state.overviewGroups.get(`point:${point.id}`);
  const marker = state.overviewMarkers.get(`point:${point.id}`);
  if (marker && group) openOverviewPopup(group, marker);
}
async function initializePickerMap() {
  if (state.pickerMap || state.pickerInitStarted) return;
  state.pickerInitStarted = true;
  const element = $('#locationPickerMap'); if (!element) return;
  const ready = await loadGoogleMaps();
  if (!ready || !window.google?.maps) { showMapUnavailable(element, mapsUnavailableMessage()); return; }
  const initial = state.pickerSelected || (validCoordinates(numberOrNull(elements.lat.value), numberOrNull(elements.lng.value)) ? { lat: numberOrNull(elements.lat.value), lng: numberOrNull(elements.lng.value) } : null);
  state.pickerMap = new google.maps.Map(element, { center: initial || DEFAULT_MAP_CENTER, zoom: initial ? 14 : 5, mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
  state.pickerMarker = new google.maps.Marker({ map: state.pickerMap, visible: false });
  state.pickerMap.addListener('click', (event) => setPickerCoordinates({ lat: event.latLng.lat(), lng: event.latLng.lng() }));
  syncPickerMarker(Boolean(initial));
}
function refreshPickerMapLayout(fitToPoint = false) {
  const apply = () => {
    if (state.pickerMap && window.google?.maps) google.maps.event.trigger(state.pickerMap, 'resize');
    if (fitToPoint) syncPickerMarker(true); else syncPickerMarker(false);
  };
  window.requestAnimationFrame(() => window.requestAnimationFrame(apply));
  window.setTimeout(apply, 250);
}
function setPickerCoordinates(latLng) { state.coordsFromExif = false; elements.lat.value = latLng.lat.toFixed(6); elements.lng.value = latLng.lng.toFixed(6); syncPointSelectWithCoordinates(); syncPickerMarker(false); maybeSuggestRecordPlaceName(latLng.lat, latLng.lng); }
function syncPickerMarker(fit) {
  const lat = numberOrNull(elements.lat.value), lng = numberOrNull(elements.lng.value);
  if (!validCoordinates(lat, lng)) { elements.pickerCoordinate.textContent = ''; state.pickerSelected = null; if (state.pickerMarker) state.pickerMarker.setVisible(false); return; }
  state.pickerSelected = { lat, lng };
  elements.pickerCoordinate.textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  if (!state.pickerMap || !state.pickerMarker) return;
  state.pickerMarker.setPosition({ lat, lng }); state.pickerMarker.setVisible(true);
  if (fit) { state.pickerMap.setCenter({ lat, lng }); state.pickerMap.setZoom(14); }
}

function fillSelect(select, values, allLabel) { const current = select.value; select.replaceChildren(new Option(allLabel, '')); values.forEach((value) => select.add(new Option(value, value))); select.value = values.includes(current) ? current : ''; }
function renderFilters() {
  const records = activeRecords(); const orders = [...new Set(records.map((record) => text(record.order)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja')); fillSelect(elements.orderFilter, orders, 'すべての目');
  const selectedOrder = elements.orderFilter.value; const families = [...new Set(records.filter((record) => !selectedOrder || record.order === selectedOrder).map((record) => text(record.family)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja')); fillSelect(elements.familyFilter, families, 'すべての科');
}
function visibleRecords() {
  const speciesQuery = elements.speciesFilter.value.trim().toLocaleLowerCase('ja'); const order = elements.orderFilter.value; const family = elements.familyFilter.value;
  const method = elements.methodFilter.value;
  const fromDate = elements.fromDate.value; const toDate = elements.toDate.value; const needsOnly = elements.needsIdFilter.checked;
  const filtered = activeRecords().filter((record) => { const day = (record.capturedAt || record.createdAt || '').slice(0, 10); return (!speciesQuery || [record.species, record.scientificName].filter(Boolean).join(' ').toLocaleLowerCase('ja').includes(speciesQuery)) && (!order || record.order === order) && (!family || record.family === family) && (!method || record.method === method) && (!needsOnly || record.needsId) && (!fromDate || day >= fromDate) && (!toDate || day <= toDate); });
  return filtered.sort((a, b) => { if (elements.sort.value === 'species') return a.species.localeCompare(b.species, 'ja'); const aDate = a.capturedAt || a.createdAt, bDate = b.capturedAt || b.createdAt; return elements.sort.value === 'oldest' ? new Date(aDate) - new Date(bDate) : new Date(bDate) - new Date(aDate); });
}
function revokeCardUrls() { state.cardUrls.forEach((url) => URL.revokeObjectURL(url)); state.cardUrls = []; }
function renderRecords() {
  revokeCardUrls(); const records = activeRecords(); const visible = visibleRecords();
  elements.recordsGrid.replaceChildren(); if (elements.recordsList) elements.recordsList.replaceChildren();
  elements.empty.hidden = records.length > 0; elements.clearFilter.hidden = !(elements.speciesFilter.value || elements.orderFilter.value || elements.familyFilter.value || elements.methodFilter.value || elements.fromDate.value || elements.toDate.value || elements.needsIdFilter.checked); elements.listResult.textContent = records.length ? `${visible.length} / ${records.length} 件` : '';
  const listMode = state.viewMode === 'list' && elements.recordsList;
  if (elements.recordsList) { elements.recordsList.hidden = !listMode; elements.recordsGrid.hidden = Boolean(listMode); }
  const container = listMode ? elements.recordsList : elements.recordsGrid;
  if (records.length && !visible.length) { container.innerHTML = '<p class="muted">条件に一致する記録はありません。</p>'; return; }
  if (listMode) {
    visible.forEach((record) => {
      const row = document.createElement('div'); row.className = 'record-row'; row.setAttribute('role', 'button'); row.tabIndex = 0;
      row.innerHTML = `<span class="record-row-date">${escapeHTML(formatDate(record.capturedAt))}</span><span class="record-row-main"><strong>${escapeHTML(record.species)}</strong><span>${escapeHTML([record.order, record.family, record.scientificName].filter(Boolean).join(' · ') || '分類情報なし')}${methodLabel(record.method) ? ` ・ ${escapeHTML(methodLabel(record.method))}` : ''}${record.needsId ? ' ・ 🔍同定待ち' : ''}</span></span><span class="record-row-place">${escapeHTML(record.place || '場所の記録なし')}</span>`;
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'edit-button'; edit.textContent = '編集';
      edit.addEventListener('click', (event) => { event.stopPropagation(); openEditDialog(record); });
      row.append(edit);
      row.addEventListener('click', () => openDetail(record));
      elements.recordsList.append(row);
    });
    return;
  }
  const template = $('#recordTemplate');
  visible.forEach((record) => { const card = template.content.cloneNode(true); const image = card.querySelector('.record-image'); if (record.image) { const url = URL.createObjectURL(record.image); state.cardUrls.push(url); image.src = url; } else { image.remove(); } image.alt = `${record.species}の写真`; card.querySelector('.record-species').textContent = record.species; card.querySelector('.record-taxon').textContent = [record.order, record.family, record.scientificName].filter(Boolean).join(' · ') || '分類情報なし'; card.querySelector('.record-date').textContent = formatDate(record.capturedAt); const methodEl = card.querySelector('.record-method'); if (methodLabel(record.method)) { methodEl.textContent = `${METHOD_ICONS[record.method] || ''} ${methodLabel(record.method)}`; methodEl.hidden = false; } const needsEl = card.querySelector('.record-needs-id'); if (needsEl) needsEl.hidden = !record.needsId; card.querySelector('.record-place').textContent = record.place || (validCoordinates(record.latitude, record.longitude) ? `${record.latitude.toFixed(4)}, ${record.longitude.toFixed(4)}` : '場所の記録なし'); const notes = card.querySelector('.record-notes'); notes.textContent = record.notes || ''; notes.hidden = !record.notes; card.querySelector('.card-image-button').addEventListener('click', () => openDetail(record)); card.querySelector('.edit-button').addEventListener('click', () => openEditDialog(record)); const mapButton = card.querySelector('.show-on-map-button'); if (!validCoordinates(record.latitude, record.longitude)) { mapButton.disabled = true; mapButton.textContent = '位置情報なし'; } else mapButton.addEventListener('click', () => focusMap(record)); card.querySelector('.delete-button').addEventListener('click', () => deleteSighting(record)); elements.recordsGrid.append(card); });
}
function setViewMode(mode) { state.viewMode = mode === 'list' ? 'list' : 'grid'; try { localStorage.setItem('ikimono-view-mode', state.viewMode); } catch (error) { console.warn(error); } $('#gridViewButton')?.classList.toggle('active', state.viewMode === 'grid'); $('#listViewButton')?.classList.toggle('active', state.viewMode === 'list'); renderRecords(); }
function renderSummary() { const records = activeRecords(); elements.recordCount.textContent = records.length; elements.speciesCount.textContent = new Set(records.map((record) => record.species).filter(Boolean)).size; elements.orderCount.textContent = new Set(records.map((record) => record.order).filter(Boolean)).size; elements.familyCount.textContent = new Set(records.map((record) => record.family).filter(Boolean)).size; }
function refreshView() { for (const step of [renderSummary, renderFilters, renderRecords, renderPointsOverview, renderMap]) { try { step(); } catch (error) { console.error(error); } } }
async function loadAndRender() { state.records = await getAll(SIGHTINGS); await loadPoints(); refreshView(); }

async function ensureFolderPermission(handle, request) { if (!handle) return false; const options = { mode: 'readwrite' }; if ((await handle.queryPermission(options)) === 'granted') return true; return request && (await handle.requestPermission(options)) === 'granted'; }
async function chooseFolder() {
  if (!window.showDirectoryPicker) return showToast('この機能はChromeまたはEdgeで利用できます。');
  try {
    const selectedHandle = await window.showDirectoryPicker({ id: 'ikimono-photo-log-export', mode: 'readwrite', startIn: 'desktop' });
    // ユーザーがデスクトップを選んだ場合は「写真」を作成し、既に写真を選んだ場合はそのまま使う。
    state.folderHandle = selectedHandle.name === '写真' ? selectedHandle : await selectedHandle.getDirectoryHandle('写真', { create: true });
    await setSetting('exportDirectoryHandle', state.folderHandle);
    renderFolderStatus();
    showToast('保存先を設定しました。次の記録から「写真」の目別フォルダへ書き出します。');
  } catch (error) { if (error.name !== 'AbortError') { console.error(error); showToast('保存先フォルダを設定できませんでした。デスクトップを選んでください。'); } }
}
function renderFolderStatus() { elements.folderStatus.textContent = state.folderHandle ? `保存先：デスクトップ\\${state.folderHandle.name}（目ごとにフォルダを作成）` : '保存先未設定：記録はブラウザ内に保存されます。'; }
async function exportRecord(record) {
  if (!state.folderHandle || !(await ensureFolderPermission(state.folderHandle, true))) return null;
  const existingPath = record.exportedPath?.split('/').filter(Boolean);
  const orderFolderName = existingPath?.[0] || safeName(record.order, '未分類');
  const datePart = (record.capturedAt || record.createdAt).slice(0, 10).replaceAll('-', '');
  const recordFolderName = existingPath?.[1] || safeName(`${datePart}_${record.species}_${record.id.slice(0, 8)}`, `record_${record.id.slice(0, 8)}`);
  const orderFolder = await state.folderHandle.getDirectoryHandle(orderFolderName, { create: true });
  const recordFolder = await orderFolder.getDirectoryHandle(recordFolderName, { create: true });
  const imageName = safeName(record.filename, 'photo.jpg'); const imageWriter = await (await recordFolder.getFileHandle(imageName, { create: true })).createWritable(); await imageWriter.write(record.image); await imageWriter.close();
  const { image, ...recordData } = record; const jsonWriter = await (await recordFolder.getFileHandle('record.json', { create: true })).createWritable(); await jsonWriter.write(JSON.stringify({ ...recordData, exportedAt: new Date().toISOString(), imageFile: imageName }, null, 2)); await jsonWriter.close();
  return `${orderFolderName}/${recordFolderName}`;
}
async function handleSubmit(event) {
  event.preventDefault(); if (!state.editingRecord && !state.pendingFiles.length) return showToast('写真を選んでください。'); if (!elements.species.value.trim()) return showToast('種名を入力してください。');
  if (!state.editingRecord && state.pendingFiles.length > 1 && !confirm(`${state.pendingFiles.length}枚の写真を、すべて「${elements.species.value.trim()}」として保存します。\n撮影日時は写真ごとに自動で使い分けますが、種名・場所・観察方法は全枚共通です。\n種が違う写真が混ざっている場合は、キャンセルして1枚ずつ保存してください。`)) return;
  const latitude = numberOrNull(elements.lat.value), longitude = numberOrNull(elements.lng.value); if ((elements.lat.value || elements.lng.value) && !validCoordinates(latitude, longitude)) return showToast('緯度・経度を正しく入力してください。');
  const selectedPoint = findPoint(elements.pointSelect.value); const pointId = selectedPoint && validCoordinates(latitude, longitude) && Math.max(Math.abs(selectedPoint.latitude - latitude), Math.abs(selectedPoint.longitude - longitude)) <= POINT_MATCH_DEGREES ? selectedPoint.id : null;
  const taxon = applyTaxonFromName(); const common = { pointId, species: elements.species.value.trim(), taxonGroup: elements.taxonGroup.value, scientificName: elements.scientificName.value.trim(), order: elements.order.value.trim(), family: elements.family.value.trim(), capturedAt: elements.capturedAt.value ? new Date(elements.capturedAt.value).toISOString() : null, place: elements.place.value.trim(), latitude, longitude, method: selectedMethod(), notes: elements.notes.value.trim(), needsId: elements.needsIdInput.checked, taxonSource: taxon ? { sourceUrl: taxon.sourceUrl, sourceVersion: taxon.sourceVersion, matchedAt: new Date().toISOString() } : null };
  try {
    if (state.editingRecord) {
      const updatedRecord = { ...state.editingRecord, ...common, image: state.editingRecord.image, filename: state.editingRecord.filename, updatedAt: new Date().toISOString() };
      await put(SIGHTINGS, updatedRecord);
      closeRecordDialog(); showToast('記録の変更を保存しました。');
      try { const exportedPath = await exportRecord(updatedRecord); if (exportedPath) { updatedRecord.exportedPath = exportedPath; await put(SIGHTINGS, updatedRecord); } } catch (exportError) { console.error(exportError); showToast('記録は保存しましたが、フォルダへの書き出しは失敗しました。保存先フォルダの設定を確認してください。'); }
      try { await loadAndRender(); } catch (error) { console.error(error); }
      autoSync();
      return;
    }
    const savedRecords = [];
    for (let i = 0; i < state.pendingFiles.length; i++) {
      const file = state.pendingFiles[i]; const meta = state.pendingMetas[i];
      const own = {};
      // 複数枚保存でも、撮影日時は写真ごとにその写真のEXIFを使う（全枚に1枚目の日時が付く事故を防ぐ）
      if (meta?.date) { const ownDate = meta.date instanceof Date ? meta.date : new Date(meta.date); if (!Number.isNaN(ownDate.getTime())) own.capturedAt = ownDate.toISOString(); }
      // 座標がEXIF自動入力のままなら、写真ごとのGPSを使う（手で直した場合はフォームの座標を全枚に使う）
      if (state.coordsFromExif && meta && validCoordinates(meta.latitude, meta.longitude)) { own.latitude = meta.latitude; own.longitude = meta.longitude; own.pointId = selectedPoint && Math.max(Math.abs(selectedPoint.latitude - meta.latitude), Math.abs(selectedPoint.longitude - meta.longitude)) <= POINT_MATCH_DEGREES ? selectedPoint.id : null; }
      const record = { ...common, ...own, id: crypto.randomUUID(), image: file, filename: file.name, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      await put(SIGHTINGS, record); savedRecords.push(record);
    }
    closeRecordDialog(); showToast(`${savedRecords.length}件を保存しました。`);
    let exported = 0, exportFailed = false;
    for (const record of savedRecords) { try { const exportedPath = await exportRecord(record); if (exportedPath) { record.exportedPath = exportedPath; await put(SIGHTINGS, record); exported += 1; } } catch (exportError) { console.error(exportError); exportFailed = true; } }
    if (state.folderHandle && (exported || exportFailed)) showToast(exportFailed ? 'フォルダへの書き出しで失敗した記録があります。保存先フォルダの設定を確認してください。' : `${exported}件を目別フォルダにも書き出しました。`);
    try { await loadAndRender(); } catch (error) { console.error(error); }
    autoSync();
  } catch (error) { console.error(error); showToast('保存できませんでした。保存先フォルダの権限またはブラウザの保存容量をご確認ください。'); }
}
async function deleteSighting(record) { if (!confirm(`「${record.species}」の記録をアプリから削除しますか？\n目別フォルダへ書き出したファイルは残ります。`)) return; const deleted = { ...record, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }; await put(SIGHTINGS, deleted); await loadAndRender(); showToast('記録を削除しました。次回の同期で他の端末からも削除されます。'); autoSync(); }
function openDetail(record) { if (state.detailUrl) URL.revokeObjectURL(state.detailUrl); state.detailUrl = record.image ? URL.createObjectURL(record.image) : ''; $('#detailContent').innerHTML = `<div class="detail-content"><button class="icon-button detail-close" aria-label="閉じる">×</button><img class="detail-photo" style="cursor:zoom-in" src="${state.detailUrl}" alt="${escapeHTML(record.species)}の写真"><p class="muted zoom-note" style="margin:6px 0 0;font-size:12px">📷 写真をタップ／クリックすると拡大できます</p><div class="detail-info"><p class="eyebrow">SIGHTING DETAIL</p><h2>${escapeHTML(record.species)}</h2><p class="detail-taxon">${escapeHTML([record.order, record.family, record.scientificName].filter(Boolean).join(' · ') || '分類情報なし')}</p><p>🗓 ${escapeHTML(formatDate(record.capturedAt))}</p>${methodLabel(record.method) ? `<p>${METHOD_ICONS[record.method] || ''} 観察方法：${escapeHTML(methodLabel(record.method))}</p>` : ''}${record.needsId ? '<p>🔍 同定待ち（あとで詳しく同定する）</p>' : ''}<p>⌖ ${escapeHTML(record.place || (validCoordinates(record.latitude, record.longitude) ? `${record.latitude.toFixed(6)}, ${record.longitude.toFixed(6)}` : '場所の記録なし'))}</p>${record.notes ? `<p>${escapeHTML(record.notes)}</p>` : ''}${(() => { const point = record.pointId ? findPoint(record.pointId) : null; return point ? `<p>📍 登録ポイント：${escapeHTML(point.name)}</p>` : ''; })()}${record.exportedPath ? `<p class="export-path">端末保存先：${escapeHTML(record.exportedPath)}</p>` : ''}${traitsHTML(findTraits(record.species))}</div></div>`; elements.detailDialog.showModal(); $('#detailContent .detail-close').addEventListener('click', () => elements.detailDialog.close()); const detailPhoto = $('#detailContent .detail-photo'); if (record.image) detailPhoto.addEventListener('click', () => openZoom(record.image)); else { detailPhoto.remove(); $('#detailContent .zoom-note')?.remove(); } }

function splitRank(value) { const parts = text(value).split(/\r?\n/).map((part) => part.trim()).filter(Boolean); return { japanese: parts[0] || '', latin: parts.slice(1).join(' ') }; }
async function importTaxonomyFile(file) {
  try {
    let payload;
    if (file.name.toLowerCase().endsWith('.json')) payload = JSON.parse(await file.text());
    else {
      if (!window.XLSX) throw new Error('XLSX parser unavailable'); const workbook = window.XLSX.read(await file.arrayBuffer(), { type: 'array' }); const name = workbook.SheetNames.find((sheetName) => sheetName.includes('全種リスト')) || workbook.SheetNames[0]; const rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[name], { defval: '' }); const entries = rows.map((row, index) => { const order = splitRank(row['目']); return { id: `fish:import:${Date.now()}:${index}`, taxonGroup: 'fish', japaneseName: text(row['和名']), scientificName: text(row['学名']), order: order.japanese, orderLatin: order.latin, family: text(row['科']), familyLatin: text(row['Family']), romanizedName: text(row['和名ヘボン式表記']), sourceUrl: JAF_URL, sourceVersion: file.name }; }).filter((entry) => entry.japaneseName && entry.scientificName); payload = { entries, taxonGroup: 'fish', sourceName: '日本産魚類全種リスト（JAFリスト）', sourceUrl: JAF_URL, sourceVersion: file.name, importedAt: new Date().toISOString() };
    }
    if (!Array.isArray(payload.entries) || !payload.entries.length) throw new Error('No entries'); const cleaned = payload.entries.map((entry, index) => ({ ...entry, id: entry.id || `${entry.taxonGroup || payload.taxonGroup || 'other'}:import:${index}`, taxonGroup: entry.taxonGroup || payload.taxonGroup || 'other', japaneseName: text(entry.japaneseName), scientificName: text(entry.scientificName), order: text(entry.order), family: text(entry.family) })).filter((entry) => entry.japaneseName);
    await replaceTaxa(cleaned, { sourceName: payload.sourceName || file.name, sourceUrl: payload.sourceUrl || '', sourceVersion: payload.sourceVersion || file.name, importedAt: payload.importedAt || new Date().toISOString(), taxonGroup: payload.taxonGroup || cleaned[0].taxonGroup }); showToast(`${cleaned.length.toLocaleString()}件の分類情報を更新しました。`);
  } catch (error) { console.error(error); showToast('分類情報を取り込めませんでした。JAF Excelまたは指定形式のJSONを選んでください。'); } finally { elements.taxonomyFile.value = ''; }
}
/* ===== AI同定補助（ボタン押下時のみ、写真を Supabase Edge Function 経由で Gemini に送る） ===== */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
async function downscaleToBase64(blob) {
  // 送信前に長辺1568pxへ縮小する（同定精度のため細部を残す。1280px では精度が落ちたため戻した）。縮小できない環境では元の画像をそのまま送る
  try {
    let bitmap = null;
    try { bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (error) { bitmap = await createImageBitmap(blob); }
    const scale = Math.min(1, 1568 / Math.max(bitmap.width, bitmap.height));
    if (scale < 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
      const context = canvas.getContext('2d');
      if (context) {
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const resized = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        if (resized) return { base64: await blobToBase64(resized), mimeType: 'image/jpeg' };
      }
    }
  } catch (error) { console.warn(error); }
  return { base64: await blobToBase64(blob), mimeType: blob.type || 'image/jpeg' };
}
function normalizeSciName(value) {
  return text(value).toLowerCase().replace(/[.,]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
}
function matchCandidateToTaxa(candidate) {
  const group = elements.taxonGroup.value;
  const sci = normalizeSciName(candidate.scientificName);
  if (sci) { const hit = state.taxa.find((entry) => entry.taxonGroup === group && normalizeSciName(entry.scientificName) === sci); if (hit) return hit; }
  const ja = text(candidate.japaneseName);
  if (ja) { const hit = state.taxa.find((entry) => entry.taxonGroup === group && entry.japaneseName === ja); if (hit) return hit; }
  return null;
}
function renderAiCandidates(result) {
  const candidates = Array.isArray(result.candidates) ? result.candidates : [];
  elements.aiCandidates.replaceChildren();
  if (!candidates.length) {
    elements.aiStatus.textContent = result.note || '候補が得られませんでした。写真の写りによっては同定が難しいことがあります。';
    elements.aiStatus.className = 'ai-status warning';
    return;
  }
  if (typeof result.model === 'string' && result.model.includes('lite')) {
    elements.aiStatus.textContent = '混雑のため簡易モデル（lite）で判定しています。いつもより精度が落ちるので、候補は慎重に確認してください。時間をおいて再試行すると通常モデルで判定できます。';
    elements.aiStatus.className = 'ai-status warning';
  } else {
    elements.aiStatus.textContent = '候補をタップすると種名・分類が入力されます。必ず写真と見比べて、形質でも確認してください。';
    elements.aiStatus.className = 'ai-status';
  }
  for (const candidate of candidates) {
    const entry = matchCandidateToTaxa(candidate);
    const card = document.createElement(entry ? 'button' : 'div');
    card.className = `ai-candidate${entry ? '' : ' unmatched'}`;
    if (entry) card.type = 'button';
    const confidence = typeof candidate.confidence === 'number' ? ` ・ 目安 ${Math.round(candidate.confidence * 100)}%` : '';
    card.innerHTML = `<strong>${escapeHTML(entry?.japaneseName || candidate.japaneseName || '名称不明')}</strong> <em>${escapeHTML(candidate.scientificName || '')}</em><span class="ai-badge">${entry ? 'JAFリスト掲載種' : '辞書に一致なし（要確認）'}</span><br><span class="ai-conf">候補${confidence}</span>${candidate.points ? `<br>${escapeHTML(candidate.points)}` : ''}${candidate.caution ? `<br><span class="ai-caution">注意：${escapeHTML(candidate.caution)}</span>` : ''}`;
    if (entry) card.addEventListener('click', () => { elements.species.value = entry.japaneseName; applyTaxonFromName(); showToast(`「${entry.japaneseName}」を入力しました。写真と形質を確認してください。`); });
    elements.aiCandidates.append(card);
  }
  if (result.note) { const note = document.createElement('p'); note.className = 'ai-note'; note.textContent = result.note; elements.aiCandidates.append(note); }
}
async function identifyWithAi() {
  const imageBlob = state.editingRecord?.image || state.pendingFiles[0];
  if (!imageBlob) { elements.aiStatus.textContent = 'まず写真を選んでください。'; elements.aiStatus.className = 'ai-status warning'; return; }
  const client = getSupabaseClient();
  if (!client) { elements.aiStatus.textContent = 'AI同定には Supabase 同期の設定（app-config.js）が必要です。'; elements.aiStatus.className = 'ai-status warning'; return; }
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) { elements.aiStatus.textContent = 'AI同定にはログインが必要です。設定（歯車）からログインしてください。'; elements.aiStatus.className = 'ai-status warning'; return; }
  elements.identifyButton.disabled = true;
  elements.aiStatus.textContent = '写真をAIに送って候補を調べています…';
  elements.aiStatus.className = 'ai-status';
  elements.aiCandidates.replaceChildren();
  try {
    const { base64, mimeType } = await downscaleToBase64(imageBlob);
    const config = window.IKIMONO_CONFIG || {};
    const response = await fetch(`${config.supabaseUrl}/functions/v1/${config.aiFunctionName || 'identify-fish'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: config.supabaseAnonKey || '' },
      body: JSON.stringify({ image: base64, mimeType, place: elements.place.value.trim(), latitude: numberOrNull(elements.lat.value), longitude: numberOrNull(elements.lng.value), method: selectedMethod() }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    renderAiCandidates(result);
  } catch (error) {
    console.error(error);
    elements.aiStatus.textContent = `候補を取得できませんでした：${error.message}`;
    elements.aiStatus.className = 'ai-status warning';
  } finally { elements.identifyButton.disabled = false; }
}
function clearFilters() { elements.speciesFilter.value = ''; elements.orderFilter.value = ''; elements.familyFilter.value = ''; elements.methodFilter.value = ''; elements.fromDate.value = ''; elements.toDate.value = ''; elements.needsIdFilter.checked = false; refreshView(); }

/* ===== Supabase 同期 ===== */
function supabaseConfigured() { return Boolean(text(window.IKIMONO_CONFIG?.supabaseUrl) && text(window.IKIMONO_CONFIG?.supabaseAnonKey)); }
function getSupabaseClient() {
  if (state.supabase) return state.supabase;
  if (!supabaseConfigured() || !window.supabase) return null;
  state.supabase = window.supabase.createClient(window.IKIMONO_CONFIG.supabaseUrl, window.IKIMONO_CONFIG.supabaseAnonKey);
  return state.supabase;
}
function renderAuthStatus() {
  const status = elements.authStatus, badge = elements.syncStateBadge;
  if (!status || !badge) return;
  const setHidden = (element, hidden) => { if (element) element.hidden = hidden; };
  if (!supabaseConfigured()) {
    status.textContent = 'Supabase未設定です。app-config.js にプロジェクトURLとanon keyを設定すると同期を使えます（手順は SUPABASE_SETUP.md）。';
    badge.textContent = '構成待ち';
    setHidden(elements.authForm, true); setHidden(elements.signInButton, true); setHidden(elements.signUpButton, true); setHidden(elements.signOutButton, true); setHidden(elements.syncNowButton, true);
    return;
  }
  if (!window.supabase) {
    status.textContent = 'Supabaseライブラリを読み込めませんでした。インターネット接続を確認して、ページを再読み込みしてください。';
    badge.textContent = '読込エラー';
    setHidden(elements.authForm, true); setHidden(elements.signInButton, true); setHidden(elements.signUpButton, true); setHidden(elements.signOutButton, true); setHidden(elements.syncNowButton, true);
    return;
  }
  if (state.syncUser) {
    status.textContent = `${state.syncUser.email} でログイン中です。${state.lastSyncAt ? `最終同期：${formatDate(state.lastSyncAt)}` : 'まだ同期していません。'}`;
    badge.textContent = state.syncing ? '同期中' : 'ログイン中';
    setHidden(elements.authForm, true); setHidden(elements.signInButton, true); setHidden(elements.signUpButton, true); setHidden(elements.signOutButton, false); setHidden(elements.syncNowButton, false);
  } else {
    status.textContent = 'ログインすると、この端末の記録をSupabaseへ同期できます。初めての場合は「アカウント作成」から登録してください。';
    badge.textContent = '未ログイン';
    setHidden(elements.authForm, false); setHidden(elements.signInButton, false); setHidden(elements.signUpButton, false); setHidden(elements.signOutButton, true); setHidden(elements.syncNowButton, false);
  }
}
async function initializeSync() {
  const last = await getSetting('lastSyncAt');
  state.lastSyncAt = last?.value || null;
  renderAuthStatus();
  const client = getSupabaseClient();
  if (!client) return;
  try {
    const { data } = await client.auth.getSession();
    state.syncUser = data.session?.user || null;
  } catch (error) { console.warn(error); }
  renderAuthStatus();
  client.auth.onAuthStateChange((_event, session) => { state.syncUser = session?.user || null; renderAuthStatus(); });
}
// 自動同期：ログイン済み・オンライン・未同期のときだけ静かに同期する（手動同期と違い、未ログインでもダイアログやトーストを出さない）
function autoSync() {
  if (!state.syncUser || state.syncing || !navigator.onLine) return;
  if (!getSupabaseClient()) return;
  syncNow();
}
function readAuthInputs() {
  const email = elements.authEmail.value.trim(), password = elements.authPassword.value;
  if (!email || !password) { showToast('メールアドレスとパスワードを入力してください。'); return null; }
  if (password.length < 6) { showToast('パスワードは6文字以上で入力してください。'); return null; }
  return { email, password };
}
async function handleSignIn() {
  const client = getSupabaseClient(); if (!client) return showToast('Supabaseの接続情報を設定してください。');
  const inputs = readAuthInputs(); if (!inputs) return;
  const { data, error } = await client.auth.signInWithPassword(inputs);
  if (error) { console.warn(error); return showToast('ログインできませんでした。メールアドレスとパスワードを確認してください。'); }
  state.syncUser = data.user; elements.authPassword.value = '';
  renderAuthStatus(); showToast('ログインしました。同期を開始します。');
  syncNow();
}
async function handleSignUp() {
  const client = getSupabaseClient(); if (!client) return showToast('Supabaseの接続情報を設定してください。');
  const inputs = readAuthInputs(); if (!inputs) return;
  const { data, error } = await client.auth.signUp(inputs);
  if (error) { console.warn(error); return showToast(`アカウントを作成できませんでした：${error.message}`); }
  elements.authPassword.value = '';
  if (data.session) {
    state.syncUser = data.user; renderAuthStatus(); showToast('アカウントを作成しました。同期を開始します。');
    syncNow();
  } else {
    showToast('確認メールを送信しました。メール内のリンクを開いてからログインしてください。');
  }
}
async function handleSignOut() {
  const client = getSupabaseClient(); if (!client) return;
  await client.auth.signOut();
  state.syncUser = null; renderAuthStatus();
  showToast('ログアウトしました。ローカルの記録はそのまま残っています。');
}
function recordToRow(record, userId) {
  return {
    id: record.id, user_id: userId,
    taxon_group: record.taxonGroup || 'other',
    species: record.species || '',
    scientific_name: record.scientificName || null,
    order: record.order || null,
    family: record.family || null,
    captured_at: record.capturedAt || null,
    place: record.place || null,
    point_id: record.pointId || null,
    method: record.method || null,
    latitude: validCoordinates(record.latitude, record.longitude) ? record.latitude : null,
    longitude: validCoordinates(record.latitude, record.longitude) ? record.longitude : null,
    notes: record.notes || null,
    needs_id: Boolean(record.needsId),
    filename: record.filename || null,
    image_path: record.imagePath || null,
    taxon_source: record.taxonSource || null,
    exported_path: record.exportedPath || null,
    created_at: record.createdAt || record.updatedAt,
    updated_at: record.updatedAt,
    deleted_at: record.deletedAt || null
  };
}
function rowToRecord(row, imageBlob) {
  return {
    id: row.id, taxonGroup: row.taxon_group || 'other', species: row.species || '',
    scientificName: row.scientific_name || '', order: row.order || '', family: row.family || '',
    capturedAt: row.captured_at || null, place: row.place || '', pointId: row.point_id || null, method: row.method || '',
    latitude: row.latitude, longitude: row.longitude,
    notes: row.notes || '', needsId: Boolean(row.needs_id), filename: row.filename || 'photo.jpg', image: imageBlob,
    imagePath: row.image_path || null, taxonSource: row.taxon_source || null,
    exportedPath: row.exported_path || undefined,
    createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at || null
  };
}
function pointToRow(point, userId) {
  return { id: point.id, user_id: userId, name: point.name || '', latitude: validCoordinates(point.latitude, point.longitude) ? point.latitude : null, longitude: validCoordinates(point.latitude, point.longitude) ? point.longitude : null, notes: point.notes || null, created_at: point.createdAt || point.updatedAt, updated_at: point.updatedAt, deleted_at: point.deletedAt || null };
}
function rowToPoint(row) {
  return { id: row.id, name: row.name || '', latitude: row.latitude, longitude: row.longitude, notes: row.notes || '', createdAt: row.created_at, updatedAt: row.updated_at, deletedAt: row.deleted_at || null };
}
async function syncPoints(client, userId) {
  const { data: remoteRows, error } = await client.from('points').select('*').eq('user_id', userId);
  if (error) throw error;
  const remoteById = new Map(remoteRows.map((row) => [row.id, row]));
  const localPoints = await getAll(POINTS);
  const localById = new Map(localPoints.map((point) => [point.id, point]));
  let pushed = 0, pulled = 0;
  for (const point of localPoints) {
    const remote = remoteById.get(point.id);
    const localTime = Date.parse(point.updatedAt) || 0;
    const remoteTime = remote ? Date.parse(remote.updated_at) || 0 : -1;
    if (point.deletedAt) {
      if (!remote || remote.deleted_at) continue; // リモートに無い／既に削除済みのポイントは送る必要がない
      // 削除は更新時刻に関わらずリモートへ優先して伝える（古いコピーに巻き戻されて復活するのを防ぐ）
    } else if (remote && remoteTime >= localTime) continue;
    const row = pointToRow(point, userId);
    const { error: upsertError } = await client.from('points').upsert(row);
    if (upsertError) throw upsertError;
    remoteById.set(point.id, row); pushed += 1;
  }
  for (const row of remoteById.values()) {
    const local = localById.get(row.id);
    const remoteTime = Date.parse(row.updated_at) || 0;
    const localTime = local ? Date.parse(local.updatedAt) || 0 : -1;
    if (row.deleted_at) { if (local) { await remove(POINTS, row.id); pulled += 1; } continue; }
    if (local?.deletedAt) continue; // ローカルの削除を優先し、古いリモートコピーで復活させない
    if (local && localTime >= remoteTime) continue;
    await put(POINTS, rowToPoint(row)); pulled += 1;
  }
  const remaining = await getAll(POINTS);
  for (const point of remaining) {
    if (!point.deletedAt) continue;
    const remote = remoteById.get(point.id);
    if (!remote || remote.deleted_at) await remove(POINTS, point.id);
  }
  await loadPoints();
  return { pushed, pulled };
}

async function syncNow() {
  const client = getSupabaseClient();
  if (!client) { showToast('Supabaseの接続情報を設定すると同期を開始できます。'); if (!elements.settingsDialog.open) elements.settingsDialog.showModal(); renderAuthStatus(); return; }
  if (state.syncing) return;
  if (!state.syncUser) { showToast('同期するには設定からログインしてください。'); if (!elements.settingsDialog.open) elements.settingsDialog.showModal(); return; }
  if (!navigator.onLine) { showToast('オフラインのため同期できません。接続を確認してください。'); return; }
  state.syncing = true; renderAuthStatus();
  try {
    const userId = state.syncUser.id;
    const pointSync = await syncPoints(client, userId);
    const { data: remoteRows, error: fetchError } = await client.from('sightings').select('*').eq('user_id', userId);
    if (fetchError) throw fetchError;
    const remoteById = new Map(remoteRows.map((row) => [row.id, row]));
    const localRecords = await getAll(SIGHTINGS);
    const localById = new Map(localRecords.map((record) => [record.id, record]));
    let pushed = 0, pulled = 0;

    // 送信：ローカルの方が新しい記録をアップロードする
    for (const record of localRecords) {
      const remote = remoteById.get(record.id);
      const localTime = Date.parse(record.updatedAt) || 0;
      const remoteTime = remote ? Date.parse(remote.updated_at) || 0 : -1;
      if (record.deletedAt) {
        if (!remote || remote.deleted_at) continue; // リモートに無い／既に削除済みの記録は送る必要がない
        // 削除は更新時刻に関わらずリモートへ優先して伝える（古いコピーに巻き戻されて復活するのを防ぐ）
      } else if (remote && remoteTime >= localTime) continue;
      if (!record.deletedAt) {
        const desiredPath = `${userId}/${record.id}/${safeName(record.filename, 'photo.jpg')}`;
        if (record.imagePath !== desiredPath) {
          if (!record.image) throw new Error('image missing for ' + record.id);
          const { error: uploadError } = await client.storage.from('photos').upload(desiredPath, record.image, { upsert: true, contentType: record.image.type || 'image/jpeg' });
          if (uploadError) throw uploadError;
          record.imagePath = desiredPath;
          await put(SIGHTINGS, record);
        }
      }
      const row = recordToRow(record, userId);
      const { error: upsertError } = await client.from('sightings').upsert(row);
      if (upsertError) throw upsertError;
      remoteById.set(record.id, row);
      pushed += 1;
    }

    // 受信：リモートの方が新しい記録をダウンロードする
    for (const row of remoteById.values()) {
      const local = localById.get(row.id);
      const remoteTime = Date.parse(row.updated_at) || 0;
      const localTime = local ? Date.parse(local.updatedAt) || 0 : -1;
      if (row.deleted_at) {
        if (local) { await remove(SIGHTINGS, row.id); pulled += 1; }
        continue;
      }
      if (local?.deletedAt) continue; // ローカルの削除を優先し、古いリモートコピーで復活させない
      if (local && localTime >= remoteTime) continue;
      let imageBlob = local?.image || null;
      if (!imageBlob || local.imagePath !== row.image_path) {
        if (!row.image_path) { console.warn('image_path missing, skip pull', row.id); continue; }
        const { data: blob, error: downloadError } = await client.storage.from('photos').download(row.image_path);
        if (downloadError) throw downloadError;
        imageBlob = blob;
      }
      await put(SIGHTINGS, rowToRecord(row, imageBlob));
      pulled += 1;
    }

    // 削除の後片付け：リモートへ伝播した削除済み記録は、写真を消してローカルからも完全に消す
    const remaining = await getAll(SIGHTINGS);
    for (const record of remaining) {
      if (!record.deletedAt) continue;
      const remote = remoteById.get(record.id);
      if (!remote || remote.deleted_at) {
        if (remote?.image_path) await client.storage.from('photos').remove([remote.image_path]);
        await remove(SIGHTINGS, record.id);
      }
    }

    state.lastSyncAt = new Date().toISOString();
    await setSetting('lastSyncAt', state.lastSyncAt);
    await loadAndRender();
    await cleanupEmptyPoints();
    showToast(`同期が完了しました（記録 送信 ${pushed} 件／受信 ${pulled} 件、ポイント 送信 ${pointSync.pushed} 件／受信 ${pointSync.pulled} 件）。`);
  } catch (error) {
    console.error(error);
    showToast('同期に失敗しました。接続を確認して、もう一度お試しください。ローカルの記録はそのまま残っています。');
  } finally {
    state.syncing = false; renderAuthStatus();
  }
}

/* ===== 重複チェック（種名・撮影日時・場所が同じ記録を探す） ===== */
let dupUrls = [];
function revokeDupUrls() { dupUrls.forEach((url) => URL.revokeObjectURL(url)); dupUrls = []; }
async function findDuplicates() {
  revokeDupUrls();
  const groups = new Map();
  for (const record of activeRecords()) {
    const key = `${record.species}|${(record.capturedAt || '').slice(0, 16)}|${record.place || ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  const dupGroups = [...groups.values()].filter((group) => group.length > 1);
  const list = elements.duplicatesList; list.replaceChildren();
  if (!dupGroups.length) list.innerHTML = '<p class="muted">重複の疑いがある記録は見つかりませんでした。</p>';
  for (const group of dupGroups) {
    const section = document.createElement('section'); section.className = 'dup-group';
    const head = document.createElement('h4'); head.textContent = `${group[0].species} ・ ${formatDate(group[0].capturedAt)} ・ ${group[0].place || '場所なし'}（${group.length}件）`; section.append(head);
    for (const record of group) {
      const row = document.createElement('div'); row.className = 'dup-row';
      if (record.image) { const url = URL.createObjectURL(record.image); dupUrls.push(url); const img = document.createElement('img'); img.src = url; img.alt = `${record.species}の写真`; row.append(img); }
      const info = document.createElement('div'); info.className = 'dup-info'; info.innerHTML = `<strong>${escapeHTML(record.filename || '写真')}</strong><br><span class="muted">${escapeHTML(formatDate(record.capturedAt))} ・ ${escapeHTML(record.place || '場所なし')}</span>`; row.append(info);
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'edit-button'; edit.textContent = '編集'; edit.addEventListener('click', () => { elements.duplicatesDialog.close(); openEditDialog(record); }); row.append(edit);
      const del = document.createElement('button'); del.type = 'button'; del.className = 'edit-button point-delete'; del.textContent = '削除'; del.addEventListener('click', async () => { await deleteSighting(record); row.remove(); }); row.append(del);
      section.append(row);
    }
    list.append(section);
  }
  if (!elements.duplicatesDialog.open) elements.duplicatesDialog.showModal();
}

/* ===== 写真の拡大表示（ピンチ／ホイール／ドラッグ） ===== */
const zoomState = { scale: 1, tx: 0, ty: 0, pointers: new Map(), lastPinchDistance: 0, url: null };
function applyZoomTransform() { elements.zoomImage.style.transform = `translate(${zoomState.tx}px, ${zoomState.ty}px) scale(${zoomState.scale})`; }
function resetZoom() { zoomState.scale = 1; zoomState.tx = 0; zoomState.ty = 0; applyZoomTransform(); }
function setZoom(newScale, clientX, clientY) {
  const rect = elements.zoomStage.getBoundingClientRect();
  const cx = clientX - (rect.left + rect.width / 2), cy = clientY - (rect.top + rect.height / 2);
  const clamped = Math.min(8, Math.max(1, newScale));
  const ratio = clamped / zoomState.scale;
  zoomState.tx = cx - (cx - zoomState.tx) * ratio;
  zoomState.ty = cy - (cy - zoomState.ty) * ratio;
  if (clamped === 1) { zoomState.tx = 0; zoomState.ty = 0; }
  zoomState.scale = clamped; applyZoomTransform();
}
function wirePreviewZoom(getBlob) {
  const img = elements.filePreview.querySelector('img');
  if (!img) return;
  img.style.cursor = 'zoom-in';
  img.addEventListener('click', () => { const blob = getBlob(); if (blob) openZoom(blob); });
}
function openZoom(imageBlob) {
  if (!imageBlob) return;
  if (zoomState.url) URL.revokeObjectURL(zoomState.url);
  zoomState.url = URL.createObjectURL(imageBlob);
  elements.zoomImage.src = zoomState.url;
  resetZoom();
  if (!elements.zoomDialog.open) elements.zoomDialog.showModal();
}
function bindZoomEvents() {
  const stage = elements.zoomStage;
  stage.addEventListener('pointerdown', (event) => { try { stage.setPointerCapture(event.pointerId); } catch (error) { /* noop */ } zoomState.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY }); if (zoomState.pointers.size === 2) { const [a, b] = [...zoomState.pointers.values()]; zoomState.lastPinchDistance = Math.hypot(a.x - b.x, a.y - b.y); } });
  stage.addEventListener('pointermove', (event) => {
    if (!zoomState.pointers.has(event.pointerId)) return;
    const prev = zoomState.pointers.get(event.pointerId);
    zoomState.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (zoomState.pointers.size === 1) { zoomState.tx += event.clientX - prev.x; zoomState.ty += event.clientY - prev.y; applyZoomTransform(); }
    else if (zoomState.pointers.size === 2) { const [a, b] = [...zoomState.pointers.values()]; const dist = Math.hypot(a.x - b.x, a.y - b.y); if (zoomState.lastPinchDistance > 0 && dist > 0) setZoom(zoomState.scale * (dist / zoomState.lastPinchDistance), (a.x + b.x) / 2, (a.y + b.y) / 2); zoomState.lastPinchDistance = dist; }
  });
  const endPointer = (event) => { zoomState.pointers.delete(event.pointerId); if (zoomState.pointers.size < 2) zoomState.lastPinchDistance = 0; };
  stage.addEventListener('pointerup', endPointer); stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener('wheel', (event) => { event.preventDefault(); setZoom(zoomState.scale * (event.deltaY < 0 ? 1.15 : 1 / 1.15), event.clientX, event.clientY); }, { passive: false });
  stage.addEventListener('dblclick', (event) => { if (zoomState.scale > 1) resetZoom(); else setZoom(2.5, event.clientX, event.clientY); });
  const zoomCenter = (factor) => { const rect = stage.getBoundingClientRect(); setZoom(zoomState.scale * factor, rect.left + rect.width / 2, rect.top + rect.height / 2); };
  $('#zoomInButton').addEventListener('click', () => zoomCenter(1.4));
  $('#zoomOutButton').addEventListener('click', () => zoomCenter(1 / 1.4));
  $('#zoomResetButton').addEventListener('click', resetZoom);
  $('#zoomCloseButton').addEventListener('click', () => elements.zoomDialog.close());
  elements.zoomDialog.addEventListener('close', () => { if (zoomState.url) { URL.revokeObjectURL(zoomState.url); zoomState.url = null; } zoomState.pointers.clear(); zoomState.lastPinchDistance = 0; });
}

function bindEvents() {
  $('#newRecordButton').addEventListener('click', openRecordDialog); $('#heroRecordButton').addEventListener('click', openRecordDialog); $('#emptyRecordButton').addEventListener('click', openRecordDialog); $('#closeDialogButton').addEventListener('click', closeRecordDialog); $('#backToUploadButton').addEventListener('click', resetDialog); $('#settingsButton').addEventListener('click', () => elements.settingsDialog.showModal()); $('#closeSettingsButton').addEventListener('click', () => elements.settingsDialog.close());
  elements.photoInput.addEventListener('change', (event) => handleFiles(event.target.files)); elements.cameraInput.addEventListener('change', (event) => { handleFiles(event.target.files); event.target.value = ''; }); elements.dropzone.addEventListener('dragover', (event) => { event.preventDefault(); elements.dropzone.classList.add('dragover'); }); elements.dropzone.addEventListener('dragleave', () => elements.dropzone.classList.remove('dragover')); elements.dropzone.addEventListener('drop', (event) => { event.preventDefault(); elements.dropzone.classList.remove('dragover'); handleFiles(event.dataTransfer.files); });
  elements.form.addEventListener('submit', handleSubmit); elements.pointSelect.addEventListener('change', applyPointSelection); $('#registerPointButton').addEventListener('click', registerPointFromForm); $('#managePointsFromFormButton').addEventListener('click', () => { const lat = numberOrNull(elements.lat.value), lng = numberOrNull(elements.lng.value); openPointsDialog(validCoordinates(lat, lng) ? { lat, lng, name: elements.place.value.trim() } : null); }); $('#openPointsButton').addEventListener('click', () => openPointsDialog()); $('#openPointsFromSettingsButton').addEventListener('click', () => openPointsDialog()); $('#openPointsToolbarButton').addEventListener('click', () => openPointsDialog()); $('#openTraitsButton').addEventListener('click', openTraitsDialog); $('#openTraitsFromSettingsButton').addEventListener('click', openTraitsDialog); $('#closeTraitsButton').addEventListener('click', () => elements.traitsDialog.close()); elements.traitsDialog.addEventListener('click', (event) => { if (event.target === elements.traitsDialog) elements.traitsDialog.close(); }); elements.traitsSearch.addEventListener('input', () => renderTraitsViewer(elements.traitsSearch.value)); $('#gridViewButton').addEventListener('click', () => setViewMode('grid')); $('#listViewButton').addEventListener('click', () => setViewMode('list')); if (state.viewMode === 'list') { $('#gridViewButton').classList.remove('active'); $('#listViewButton').classList.add('active'); } $('#suggestPointNameButton').addEventListener('click', () => maybeSuggestPointName(true)); $('#createPointsFromRecordsButton').addEventListener('click', createPointsFromRecords); $('#closePointsButton').addEventListener('click', () => elements.pointsDialog.close()); elements.pointSaveButton.addEventListener('click', savePointFromManager); elements.pointCancelEditButton.addEventListener('click', resetPointForm); elements.pointsDialog.addEventListener('click', (event) => { if (event.target === elements.pointsDialog) elements.pointsDialog.close(); }); elements.pointsDialog.addEventListener('close', () => resetPointForm()); elements.taxonGroup.addEventListener('change', () => { renderSpeciesDatalist(); applyTaxonFromName(); }); elements.species.addEventListener('input', applyTaxonFromName); [elements.lat, elements.lng].forEach((input) => input.addEventListener('change', () => { state.coordsFromExif = false; syncPointSelectWithCoordinates(); syncPickerMarker(false); }));
  elements.speciesFilter.addEventListener('input', renderRecords); elements.orderFilter.addEventListener('change', () => { renderFilters(); renderRecords(); }); elements.familyFilter.addEventListener('change', renderRecords); elements.methodFilter.addEventListener('change', renderRecords); elements.fromDate.addEventListener('change', renderRecords); elements.toDate.addEventListener('change', renderRecords); elements.needsIdFilter.addEventListener('change', renderRecords); elements.sort.addEventListener('change', renderRecords); elements.clearFilter.addEventListener('click', clearFilters);
  const updateBackToTop = () => { elements.backToTop.hidden = window.scrollY < 600; };
  window.addEventListener('scroll', updateBackToTop, { passive: true }); updateBackToTop();
  elements.backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  elements.chooseFolder.addEventListener('click', chooseFolder); elements.taxonomyFile.addEventListener('change', (event) => event.target.files[0] && importTaxonomyFile(event.target.files[0])); elements.traitsFile.addEventListener('change', (event) => event.target.files[0] && importTraitsFile(event.target.files[0])); $('#exportCsvButton').addEventListener('click', exportRecordsCsv); $('#exportExcelButton').addEventListener('click', exportRecordsExcel); $('#exportJsonButton').addEventListener('click', exportRecordsJson); $('#exportFullBackupButton').addEventListener('click', exportFullBackup); $('#findDuplicatesButton').addEventListener('click', findDuplicates); $('#closeDuplicatesButton').addEventListener('click', () => elements.duplicatesDialog.close()); elements.duplicatesDialog.addEventListener('close', revokeDupUrls); $('#fullBackupFileInput').addEventListener('change', (event) => { if (event.target.files[0]) importFullBackup(event.target.files[0]); event.target.value = ''; }); $('#exportFolderInput').addEventListener('change', (event) => { if (event.target.files.length) importExportFolder(event.target.files); event.target.value = ''; }); elements.identifyButton.addEventListener('click', identifyWithAi); elements.useMapCenter.addEventListener('click', () => { if (!state.pickerMap) return; const center = state.pickerMap.getCenter(); setPickerCoordinates({ lat: center.lat(), lng: center.lng() }); }); $('#syncButton').addEventListener('click', syncNow); elements.signInButton.addEventListener('click', handleSignIn); elements.signUpButton.addEventListener('click', handleSignUp); elements.signOutButton.addEventListener('click', handleSignOut); elements.syncNowButton.addEventListener('click', syncNow);
  elements.dialog.addEventListener('click', (event) => { if (event.target === elements.dialog) closeRecordDialog(); }); elements.settingsDialog.addEventListener('click', (event) => { if (event.target === elements.settingsDialog) elements.settingsDialog.close(); }); elements.detailDialog.addEventListener('click', (event) => { if (event.target === elements.detailDialog) elements.detailDialog.close(); }); elements.detailDialog.addEventListener('close', () => { if (state.detailUrl) URL.revokeObjectURL(state.detailUrl); state.detailUrl = null; }); bindZoomEvents();
}
(async function start() { try { await openDatabase(); bindEvents(); initializeMap(); await initializeTaxonomy(); await initializeTraits(); const folder = await getSetting('exportDirectoryHandle'); state.folderHandle = folder?.value || null; renderFolderStatus(); await loadAndRender(); await initializeSync(); await cleanupEmptyPoints(); autoSync(); if ('serviceWorker' in navigator && window.isSecureContext) {
      let reloadingForUpdate = false;
      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController || reloadingForUpdate) return; reloadingForUpdate = true; window.location.reload(); });
      navigator.serviceWorker.register('./sw.js').then((registration) => registration.update()).catch(console.warn);
    } } catch (error) { console.error(error); showToast('アプリを開始できませんでした。ブラウザの保存領域をご確認ください。'); } })();
