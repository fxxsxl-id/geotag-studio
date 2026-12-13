/**
 * GeoTag Studio — Main Application Controller
 * Orchestrates state, photo queue, EXIF parsing, two-way coordinate & map sync,
 * real-time stamp canvas preview, batch mapping, EXIF inspector, and exports.
 */

(function (GT) {
  'use strict';

  const {
    isValidLatLon,
    formatDD,
    formatDMS,
    latLonToUtm,
    parseSmartCoordinate,
    azimuthToCardinal,
    toDateTimeLocal,
    detectLocalTimezoneLabel,
    reverseGeocode,
    searchLocation,
    fetchElevation
  } = GT.geo;
  const { readPhotoExif, formatExposure } = GT.exif;
  const { EditorMapController, BatchMapController } = GT.map;
  const { renderPhotoToCanvas } = GT.stamp;
  const {
    exportSinglePhoto,
    exportBatchZip,
    exportGeoJSON,
    exportKML,
    exportCSV,
    buildExportFilename
  } = GT.exporter;
  const { createSamplePhotoFile } = GT.sample;

/* ==========================================================================
   Application State
   ========================================================================== */

const state = {
  mode: 'editor', // 'editor' | 'batch' | 'inspector'
  photos: [], // Array of PhotoItem
  activeId: null,
  zoom: 1,
  showOriginal: false,
  sampleCounter: 0,
  logoImage: null,
  stamp: {
    enabled: true,
    template: 'classic', // 'classic' (GPS Map Camera) | 'pill' | 'survey' | 'telemetry'
    position: 'bottom-full',
    scale: 100,
    opacity: 68,
    theme: 'dark',
    miniMapStyle: 'satellite',
    coordFormat: 'dd',
    showMiniMap: true,
    showCoord: true,
    showAddress: true,
    showDateTime: true,
    showTelemetry: true,
    showProject: true
  }
};

let editorMap = null;
let batchMap = null;
let renderTimer = null;
let geocodeTimer = null;
let searchTimer = null;

/* ==========================================================================
   DOM References
   ========================================================================== */

const $ = (id) => document.getElementById(id);

const dom = {
  photoFileInput: $('photoFileInput'),
  cameraFileInput: $('cameraFileInput'),
  logoFileInput: $('logoFileInput'),

  // Topbar
  queueCountPill: $('queueCountPill'),
  queueCountText: $('queueCountText'),
  topUploadBtn: $('topUploadBtn'),
  themeToggleBtn: $('themeToggleBtn'),
  themeIconSun: $('themeIconSun'),
  themeIconMoon: $('themeIconMoon'),
  openExportBtn: $('openExportBtn'),

  // Views
  viewEditor: $('viewEditor'),
  viewBatch: $('viewBatch'),
  viewInspector: $('viewInspector'),
  studioLayout: $('studioLayout'),

  // Coordinates & Location Inputs
  inputDD: $('inputDD'),
  inputDMS: $('inputDMS'),
  inputUTM: $('inputUTM'),
  copyDDBtn: $('copyDDBtn'),
  copyDMSBtn: $('copyDMSBtn'),
  copyUTMBtn: $('copyUTMBtn'),
  inputLocationTitle: $('inputLocationTitle'),
  inputAddress: $('inputAddress'),
  refreshGeocodeBtn: $('refreshGeocodeBtn'),

  // Telemetry & Time
  inputAltitude: $('inputAltitude'),
  fetchElevBtn: $('fetchElevBtn'),
  inputAccuracy: $('inputAccuracy'),
  inputAzimuth: $('inputAzimuth'),
  compassDial: $('compassDial'),
  compassNeedle: $('compassNeedle'),
  compassCardinal: $('compassCardinal'),
  inputDateTime: $('inputDateTime'),
  selectTimezone: $('selectTimezone'),
  nowTimeBtn: $('nowTimeBtn'),

  // Project & Logo
  inputProjectTitle: $('inputProjectTitle'),
  inputSurveyor: $('inputSurveyor'),
  inputNotes: $('inputNotes'),
  uploadLogoBtn: $('uploadLogoBtn'),
  logoPreviewThumb: $('logoPreviewThumb'),
  clearLogoBtn: $('clearLogoBtn'),

  // Stamp Controls
  toggleStampEnabled: $('toggleStampEnabled'),
  templateGrid: $('templateGrid'),
  anchorGrid: $('anchorGrid'),
  sliderScale: $('sliderScale'),
  scaleVal: $('scaleVal'),
  sliderOpacity: $('sliderOpacity'),
  opacityVal: $('opacityVal'),
  selectMiniMapStyle: $('selectMiniMapStyle'),
  selectStampTheme: $('selectStampTheme'),
  selectCoordFormat: $('selectCoordFormat'),
  chkMiniMap: $('chkMiniMap'),
  chkCoord: $('chkCoord'),
  chkAddress: $('chkAddress'),
  chkDateTime: $('chkDateTime'),
  chkTelemetry: $('chkTelemetry'),
  chkProject: $('chkProject'),

  // Center Stage
  centerDropArea: $('centerDropArea'),
  stageHeader: $('stageHeader'),
  fileStatusDot: $('fileStatusDot'),
  fileNameText: $('fileNameText'),
  fileDimText: $('fileDimText'),
  removeCurrentPhotoBtn: $('removeCurrentPhotoBtn'),
  emptyDropzone: $('emptyDropzone'),
  emptyUploadBtn: $('emptyUploadBtn'),
  emptyCameraBtn: $('emptyCameraBtn'),
  loadSampleBtn: $('loadSampleBtn'),
  canvasFrame: $('canvasFrame'),
  previewCanvas: $('previewCanvas'),
  compareBadge: $('compareBadge'),
  stageToolbarWrap: $('stageToolbarWrap'),
  zoomOutBtn: $('zoomOutBtn'),
  zoomVal: $('zoomVal'),
  zoomInBtn: $('zoomInBtn'),
  zoomResetBtn: $('zoomResetBtn'),
  rotateBtn: $('rotateBtn'),
  compareBtn: $('compareBtn'),
  filmstrip: $('filmstrip'),

  // Right Map Panel
  mapSearchInput: $('mapSearchInput'),
  mapSearchBtn: $('mapSearchBtn'),
  searchResultsDropdown: $('searchResultsDropdown'),
  editorLayerSwitcher: $('editorLayerSwitcher'),
  gpsLocateBtn: $('gpsLocateBtn'),
  mapFooterStatus: $('mapFooterStatus'),
  centerPinBtn: $('centerPinBtn'),
  copyGmapsBtn: $('copyGmapsBtn'),
  openGmapsBtn: $('openGmapsBtn'),

  // Batch Mode
  batchAddMoreBtn: $('batchAddMoreBtn'),
  statTotal: $('statTotal'),
  statTagged: $('statTagged'),
  statUntagged: $('statUntagged'),
  batchPhotoList: $('batchPhotoList'),
  applyCoordsToAllBtn: $('applyCoordsToAllBtn'),
  batchExportZipBtn: $('batchExportZipBtn'),
  batchGeoJsonBtn: $('batchGeoJsonBtn'),
  batchKmlBtn: $('batchKmlBtn'),
  batchCsvBtn: $('batchCsvBtn'),
  batchLayerSwitcher: $('batchLayerSwitcher'),

  // EXIF Inspector
  inspectorThumb: $('inspectorThumb'),
  inspectorFileName: $('inspectorFileName'),
  inspectorFileSub: $('inspectorFileSub'),
  copyExifSummaryBtn: $('copyExifSummaryBtn'),
  sanitizePrivacyBtn: $('sanitizePrivacyBtn'),
  exifCameraTable: $('exifCameraTable'),
  exifGpsTable: $('exifGpsTable'),
  exifRawTable: $('exifRawTable'),

  // Export Modal
  exportModalBackdrop: $('exportModalBackdrop'),
  closeExportModalBtn: $('closeExportModalBtn'),
  cancelExportBtn: $('cancelExportBtn'),
  confirmExportBtn: $('confirmExportBtn'),
  exportModeList: $('exportModeList'),
  exportFormatSelect: $('exportFormatSelect'),
  exportQualitySlider: $('exportQualitySlider'),
  exportQualityVal: $('exportQualityVal'),
  exportFilenamePreview: $('exportFilenamePreview'),
  modalGeoJsonBtn: $('modalGeoJsonBtn'),
  modalKmlBtn: $('modalKmlBtn'),
  modalCsvBtn: $('modalCsvBtn'),

  toastContainer: $('toastContainer')
};

/* ==========================================================================
   Helpers
   ========================================================================== */

function getActivePhoto() {
  return state.photos.find((p) => p.id === state.activeId) || null;
}

function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 200ms ease';
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

async function copyText(text, label) {
  if (!text) {
    showToast(`Tidak ada ${label} untuk disalin.`, 'warning');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} berhasil disalin!`, 'success');
  } catch {
    showToast('Gagal menyalin ke clipboard.', 'warning');
  }
}

function formatFileSize(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function makeThumbnailDataUrl(imgEl) {
  const c = document.createElement('canvas');
  const max = 180;
  const ratio = Math.min(max / imgEl.naturalWidth, max / imgEl.naturalHeight, 1);
  c.width = Math.round(imgEl.naturalWidth * ratio);
  c.height = Math.round(imgEl.naturalHeight * ratio);
  const ctx = c.getContext('2d');
  ctx.drawImage(imgEl, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.78);
}

/* ==========================================================================
   Theme Management
   ========================================================================== */

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('geotag_theme', theme);
  dom.themeIconSun.classList.toggle('hidden', theme === 'dark');
  dom.themeIconMoon.classList.toggle('hidden', theme !== 'dark');
}

function initTheme() {
  const saved = localStorage.getItem('geotag_theme');
  if (saved === 'dark' || saved === 'light') {
    applyTheme(saved);
  } else {
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }
}

/* ==========================================================================
   Photo Loading & Queue Management
   ========================================================================== */

async function addPhotoFiles(fileList, presetMeta = null) {
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
  if (files.length === 0) {
    showToast('Pilih berkas gambar yang valid (JPEG, PNG, WebP).', 'warning');
    return;
  }

  let firstNewId = null;
  const defaultTz = detectLocalTimezoneLabel();

  for (const file of files) {
    try {
      const objectUrl = URL.createObjectURL(file);
      const imageEl = await loadImageElement(objectUrl);
      const exif = await readPhotoExif(file);
      const thumbUrl = makeThumbnailDataUrl(imageEl);

      const id = `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const item = {
        id,
        file,
        name: file.name,
        size: file.size,
        width: imageEl.naturalWidth,
        height: imageEl.naturalHeight,
        objectUrl,
        imageEl,
        thumbUrl,
        rotation: 0,
        exif,
        meta: {
          lat: presetMeta?.lat ?? exif.lat,
          lon: presetMeta?.lon ?? exif.lon,
          altitude: presetMeta?.altitude ?? exif.altitude,
          azimuth: presetMeta?.azimuth ?? exif.azimuth,
          accuracy: presetMeta?.accuracy ?? null,
          dateTime: presetMeta?.dateTime || exif.dateTime || toDateTimeLocal(new Date()),
          timezone: defaultTz,
          locationTitle: presetMeta?.locationTitle || '',
          address: presetMeta?.address || '',
          projectTitle: presetMeta?.projectTitle || dom.inputProjectTitle.value.trim(),
          surveyor: presetMeta?.surveyor || dom.inputSurveyor.value.trim(),
          notes: presetMeta?.notes || ''
        }
      };

      state.photos.push(item);
      if (!firstNewId) firstNewId = id;

      // Auto reverse geocode if photo already has GPS EXIF and no preset address
      if (isValidLatLon(item.meta.lat, item.meta.lon) && !item.meta.address) {
        triggerReverseGeocodeForPhoto(item, false);
      }
    } catch (err) {
      console.error('[GeoTag Studio] Error loading file:', file.name, err);
      showToast(`Gagal memuat ${file.name}.`, 'danger');
    }
  }

  if (firstNewId) {
    selectPhoto(firstNewId);
    const active = getActivePhoto();
    if (files.length === 1 && active) {
      showToast(
        active.exif.hasGps
          ? `EXIF GPS terdeteksi pada ${active.name}!`
          : `${active.name} dimuat — klik peta untuk menetapkan lokasi.`,
        active.exif.hasGps ? 'success' : 'info'
      );
    } else {
      showToast(`${files.length} foto berhasil ditambahkan ke antrean.`, 'success');
    }
  }

  updateQueueUI();
}

async function triggerReverseGeocodeForPhoto(photo, notify = false) {
  if (!photo || !isValidLatLon(photo.meta.lat, photo.meta.lon)) return;
  const res = await reverseGeocode(photo.meta.lat, photo.meta.lon);
  if (res) {
    photo.meta.locationTitle = res.title;
    photo.meta.address = res.address;
    if (photo.id === state.activeId) {
      dom.inputLocationTitle.value = photo.meta.locationTitle;
      dom.inputAddress.value = photo.meta.address;
      scheduleCanvasRender();
    }
    if (notify) showToast('Alamat diperbarui dari koordinat.', 'success');
  } else if (notify) {
    showToast('Tidak dapat menjangkau layanan alamat saat ini.', 'warning');
  }
}

function selectPhoto(id) {
  const photo = state.photos.find((p) => p.id === id);
  state.activeId = photo ? photo.id : null;
  state.zoom = 1;
  state.showOriginal = false;
  dom.compareBtn.classList.remove('active');
  dom.compareBadge.classList.add('hidden');
  applyZoomTransform();

  syncFormFromActivePhoto();
  updateStageVisibility();
  updateQueueUI();
  scheduleCanvasRender(true);

  if (photo && isValidLatLon(photo.meta.lat, photo.meta.lon)) {
    editorMap?.setPosition(photo.meta.lat, photo.meta.lon, {
      pan: true,
      accuracy: photo.meta.accuracy,
      azimuth: photo.meta.azimuth
    });
  } else {
    editorMap?.clearMarker();
  }

  if (state.mode === 'batch') renderBatchView();
  if (state.mode === 'inspector') renderInspectorView();
}

function removePhoto(id) {
  const idx = state.photos.findIndex((p) => p.id === id);
  if (idx === -1) return;
  const [removed] = state.photos.splice(idx, 1);
  if (removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);

  if (state.activeId === id) {
    const next = state.photos[idx] || state.photos[idx - 1] || null;
    selectPhoto(next ? next.id : null);
  } else {
    updateQueueUI();
    if (state.mode === 'batch') renderBatchView();
  }
  showToast(`Foto "${removed.name}" dihapus.`, 'info');
}

/* ==========================================================================
   Two-Way Form <-> State <-> Map Synchronization
   ========================================================================== */

function syncFormFromActivePhoto() {
  const photo = getActivePhoto();
  if (!photo) {
    dom.inputDD.value = '';
    dom.inputDMS.value = '';
    dom.inputUTM.value = '';
    dom.inputLocationTitle.value = '';
    dom.inputAddress.value = '';
    dom.inputAltitude.value = '';
    dom.inputAccuracy.value = '';
    dom.inputAzimuth.value = '';
    dom.inputDateTime.value = '';
    dom.inputNotes.value = '';
    updateCompassVisual(null);
    dom.mapFooterStatus.textContent = 'Klik peta untuk set pin';
    return;
  }

  const m = photo.meta;
  updateCoordinateInputs(m.lat, m.lon);
  dom.inputLocationTitle.value = m.locationTitle || '';
  dom.inputAddress.value = m.address || '';
  dom.inputAltitude.value = m.altitude ?? '';
  dom.inputAccuracy.value = m.accuracy ?? '';
  dom.inputAzimuth.value = m.azimuth ?? '';
  dom.inputDateTime.value = m.dateTime || '';
  dom.selectTimezone.value = m.timezone || 'WITA';
  dom.inputProjectTitle.value = m.projectTitle || '';
  dom.inputSurveyor.value = m.surveyor || '';
  dom.inputNotes.value = m.notes || '';
  updateCompassVisual(m.azimuth);
  updateStageMetaHeader(photo);
}

function updateCoordinateInputs(lat, lon) {
  if (isValidLatLon(lat, lon)) {
    dom.inputDD.value = formatDD(lat, lon, 6);
    dom.inputDMS.value = formatDMS(lat, lon);
    const utm = latLonToUtm(lat, lon);
    dom.inputUTM.value = utm ? utm.formatted : 'Di luar rentang UTM';
    dom.mapFooterStatus.textContent = formatDD(lat, lon, 5);
  } else {
    dom.inputDD.value = '';
    dom.inputDMS.value = '';
    dom.inputUTM.value = '';
    dom.mapFooterStatus.textContent = 'Klik peta untuk set pin';
  }
}

function updateCompassVisual(azimuth) {
  const hasAz = azimuth !== null && azimuth !== '' && Number.isFinite(Number(azimuth));
  const deg = hasAz ? ((Number(azimuth) % 360) + 360) % 360 : 0;
  dom.compassNeedle.style.transform = `rotate(${deg}deg)`;
  dom.compassCardinal.textContent = hasAz ? azimuthToCardinal(deg).short : '--';
}

function updateActiveCoordinate(lat, lon, source = 'manual') {
  const photo = getActivePhoto();
  if (!photo) {
    showToast('Unggah foto atau klik "Coba Foto Contoh" terlebih dahulu.', 'warning');
    return;
  }
  if (!isValidLatLon(lat, lon)) return;

  photo.meta.lat = lat;
  photo.meta.lon = lon;

  updateCoordinateInputs(lat, lon);
  updateStageMetaHeader(photo);
  updateQueueUI();

  if (source !== 'map-click' && source !== 'pin-drag') {
    editorMap?.setPosition(lat, lon, {
      pan: true,
      accuracy: photo.meta.accuracy,
      azimuth: photo.meta.azimuth
    });
  } else {
    editorMap?.updateOverlays(lat, lon, photo.meta.accuracy, photo.meta.azimuth);
  }

  scheduleCanvasRender();

  // Debounced Reverse Geocoding (600ms)
  clearTimeout(geocodeTimer);
  geocodeTimer = setTimeout(() => {
    triggerReverseGeocodeForPhoto(photo, false);
  }, 600);
}

/* ==========================================================================
   Stage & Canvas Rendering
   ========================================================================== */

function updateStageVisibility() {
  const hasPhoto = Boolean(getActivePhoto());
  dom.emptyDropzone.classList.toggle('hidden', hasPhoto);
  dom.canvasFrame.classList.toggle('hidden', !hasPhoto);
  dom.stageHeader.classList.toggle('hidden', !hasPhoto);
  dom.stageToolbarWrap.classList.toggle('hidden', !hasPhoto);
  dom.openExportBtn.disabled = !hasPhoto;
}

function updateStageMetaHeader(photo) {
  if (!photo) return;
  const hasGps = isValidLatLon(photo.meta.lat, photo.meta.lon);
  dom.fileStatusDot.className = `status-dot ${hasGps ? 'ok' : 'warn'}`;
  dom.fileNameText.textContent = photo.name;
  dom.fileDimText.textContent = `${photo.width}×${photo.height} · ${formatFileSize(photo.size)}`;
}

function scheduleCanvasRender(immediate = false) {
  clearTimeout(renderTimer);
  const run = async () => {
    const photo = getActivePhoto();
    if (!photo) return;
    await renderPhotoToCanvas(dom.previewCanvas, photo.imageEl, photo.meta, state.stamp, {
      rotation: photo.rotation,
      showOriginal: state.showOriginal,
      maxDimension: 1400, // Crisp fast live preview
      logoImage: state.logoImage
    });
  };

  if (immediate) run();
  else renderTimer = setTimeout(run, 40);
}

function applyZoomTransform() {
  dom.canvasFrame.style.transform = `scale(${state.zoom})`;
  dom.zoomVal.textContent = `${Math.round(state.zoom * 100)}%`;
}

function updateQueueUI() {
  const total = state.photos.length;
  dom.queueCountPill.classList.toggle('hidden', total === 0);
  dom.queueCountText.textContent = `${total} Foto`;

  dom.filmstrip.classList.toggle('hidden', total <= 1);
  if (total > 1) {
    dom.filmstrip.innerHTML = '';
    state.photos.forEach((p) => {
      const hasGps = isValidLatLon(p.meta.lat, p.meta.lon);
      const item = document.createElement('div');
      item.className = `film-item ${p.id === state.activeId ? 'active' : ''}`;
      item.title = `${p.name} (${hasGps ? 'Ter-geotag' : 'Belum ada GPS'})`;
      item.innerHTML = `
        <img src="${p.thumbUrl}" alt="" />
        <span class="film-badge ${hasGps ? 'gps' : 'nogps'}"></span>
        <button class="film-remove" title="Hapus">×</button>
      `;
      item.addEventListener('click', (e) => {
        if (e.target.classList.contains('film-remove')) {
          e.stopPropagation();
          removePhoto(p.id);
        } else {
          selectPhoto(p.id);
        }
      });
      dom.filmstrip.appendChild(item);
    });
  }
}

/* ==========================================================================
   Mode Switching (Editor / Batch Peta / Inspektor EXIF)
   ========================================================================== */

function switchMode(newMode) {
  state.mode = newMode;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === newMode);
  });

  dom.viewEditor.classList.toggle('active', newMode === 'editor');
  dom.viewBatch.classList.toggle('active', newMode === 'batch');
  dom.viewInspector.classList.toggle('active', newMode === 'inspector');

  if (newMode === 'editor') {
    editorMap?.invalidateSize();
  } else if (newMode === 'batch') {
    renderBatchView();
    batchMap?.invalidateSize();
  } else if (newMode === 'inspector') {
    renderInspectorView();
  }
}

/* ==========================================================================
   MODE 2: Batch Map View
   ========================================================================== */

function renderBatchView() {
  const total = state.photos.length;
  const tagged = state.photos.filter((p) => isValidLatLon(p.meta.lat, p.meta.lon)).length;
  dom.statTotal.textContent = total;
  dom.statTagged.textContent = tagged;
  dom.statUntagged.textContent = total - tagged;

  dom.batchPhotoList.innerHTML = '';
  if (total === 0) {
    dom.batchPhotoList.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:12.5px;">Belum ada foto. Klik <strong>+ Tambah</strong> untuk mengunggah beberapa foto sekaligus.</div>`;
  } else {
    state.photos.forEach((p, idx) => {
      const hasGps = isValidLatLon(p.meta.lat, p.meta.lon);
      const row = document.createElement('div');
      row.className = `batch-item ${p.id === state.activeId ? 'active' : ''}`;
      row.innerHTML = `
        <img class="batch-item-thumb" src="${p.thumbUrl}" alt="" />
        <div class="batch-item-info">
          <div class="batch-item-name">${idx + 1}. ${p.name}</div>
          <div class="batch-item-coord mono" style="color:${hasGps ? 'var(--color-geo-emerald)' : 'var(--color-warning)'}">
            ${hasGps ? formatDD(p.meta.lat, p.meta.lon, 5) : 'Belum ada koordinat GPS'}
          </div>
        </div>
        <button class="btn btn-sm btn-outline edit-jump-btn">Edit</button>
      `;
      row.addEventListener('click', (e) => {
        selectPhoto(p.id);
        if (e.target.classList.contains('edit-jump-btn')) {
          switchMode('editor');
        }
      });
      dom.batchPhotoList.appendChild(row);
    });
  }

  batchMap?.renderPhotos(state.photos, state.activeId);
}

/* ==========================================================================
   MODE 3: EXIF Inspector & Privacy Sanitizer
   ========================================================================== */

function renderTableRows(tableEl, rows) {
  tableEl.innerHTML = rows
    .map(
      ([k, v]) => `<tr><th>${k}</th><td class="mono">${v === null || v === undefined || v === '' ? '—' : String(v)}</td></tr>`
    )
    .join('');
}

function renderInspectorView() {
  const photo = getActivePhoto();
  if (!photo) {
    dom.inspectorThumb.src = '';
    dom.inspectorFileName.textContent = 'Belum ada foto dipilih';
    dom.inspectorFileSub.textContent = 'Unggah atau pilih foto di tab Editor untuk melihat audit EXIF lengkap.';
    renderTableRows(dom.exifCameraTable, [['Status', 'Belum ada foto']]);
    renderTableRows(dom.exifGpsTable, [['Status GPS', '—']]);
    renderTableRows(dom.exifRawTable, [['Info', 'Tidak ada tag EXIF']]);
    return;
  }

  dom.inspectorThumb.src = photo.thumbUrl;
  dom.inspectorFileName.textContent = photo.name;
  dom.inspectorFileSub.textContent = `${photo.width} × ${photo.height} px · ${formatFileSize(photo.size)} · ${photo.file.type || 'image/jpeg'}`;

  const ex = photo.exif || {};
  const m = photo.meta;
  const hasGps = isValidLatLon(m.lat, m.lon);
  const utm = hasGps ? latLonToUtm(m.lat, m.lon) : null;

  renderTableRows(dom.exifCameraTable, [
    ['Nama Berkas', photo.name],
    ['Resolusi Asli', `${photo.width} × ${photo.height} px`],
    ['Ukuran Berkas', formatFileSize(photo.size)],
    ['Merk Kamera', ex.cameraMake || '—'],
    ['Model Kamera', ex.cameraModel || '—'],
    ['Lensa', ex.lensModel || '—'],
    ['ISO / Bukaan', ex.iso || ex.fNumber ? `ISO ${ex.iso || '?'} · f/${ex.fNumber || '?'}` : '—'],
    ['Kecepatan Rana', formatExposure(ex.exposureTime)],
    ['Panjang Fokal', ex.focalLength ? `${ex.focalLength} mm` : '—'],
    ['Perangkat Lunak', ex.software || '—']
  ]);

  renderTableRows(dom.exifGpsTable, [
    ['Status GPS Awal', ex.hasGps ? 'Ada EXIF GPS Asli' : 'Tidak Ada di File Asli'],
    ['Koordinat DD', hasGps ? formatDD(m.lat, m.lon, 6) : 'Belum ditetapkan'],
    ['Koordinat DMS', hasGps ? formatDMS(m.lat, m.lon) : '—'],
    ['Koordinat UTM', utm ? utm.formatted : '—'],
    ['Elevasi', m.altitude !== null && m.altitude !== '' ? `${m.altitude} mdpl` : '—'],
    ['Azimuth / Kompas', m.azimuth !== null && m.azimuth !== '' ? `${m.azimuth}° (${azimuthToCardinal(m.azimuth).id})` : '—'],
    ['Lokasi', m.locationTitle || '—'],
    ['Alamat', m.address || '—'],
    ['Tanggal & Waktu', m.dateTime ? `${m.dateTime.replace('T', ' ')} ${m.timezone}` : '—']
  ]);

  const rawEntries = Object.entries(ex.rawTags || {})
    .filter(([, val]) => val !== undefined && val !== null && (typeof val !== 'object' || val instanceof Date))
    .slice(0, 60)
    .map(([k, v]) => [k, v instanceof Date ? v.toISOString() : String(v).slice(0, 120)]);

  if (rawEntries.length === 0) {
    renderTableRows(dom.exifRawTable, [
      ['Catatan', 'Berkas ini tidak memiliki tag EXIF mentah atau telah dibersihkan sebelumnya. Saat diekspor sebagai JPEG, GeoTag Studio akan menyematkan tag EXIF GPS baru secara otomatis.']
    ]);
  } else {
    renderTableRows(dom.exifRawTable, rawEntries);
  }
}

/* ==========================================================================
   Export Modal Logic
   ========================================================================== */

function getSelectedExportMode() {
  const checked = document.querySelector('input[name="exportMode"]:checked');
  return checked ? checked.value : 'stamp';
}

function updateExportModalPreview() {
  const photo = getActivePhoto();
  const mode = getSelectedExportMode();
  const format = dom.exportFormatSelect.value;

  document.querySelectorAll('#exportModeList .export-option').forEach((opt) => {
    const radio = opt.querySelector('input');
    opt.classList.toggle('active', radio.checked);
  });

  if (mode === 'batch-zip') {
    dom.exportFilenamePreview.textContent = `GeoTagStudio_Batch_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.zip (${state.photos.length} foto + GeoJSON)`;
  } else if (photo) {
    dom.exportFilenamePreview.textContent = buildExportFilename(photo, mode, format);
  }
}

function openExportModal() {
  if (!getActivePhoto()) {
    showToast('Unggah foto terlebih dahulu sebelum mengekspor.', 'warning');
    return;
  }
  updateExportModalPreview();
  dom.exportModalBackdrop.classList.remove('hidden');
}

function closeExportModal() {
  dom.exportModalBackdrop.classList.add('hidden');
}

async function handleConfirmExport() {
  const photo = getActivePhoto();
  if (!photo) return;

  const mode = getSelectedExportMode();
  const format = dom.exportFormatSelect.value;
  const quality = Number(dom.exportQualitySlider.value) / 100;
  const btn = dom.confirmExportBtn;

  btn.disabled = true;
  const origLabel = btn.textContent;
  btn.textContent = 'Memproses...';

  try {
    if (mode === 'batch-zip') {
      const zipName = await exportBatchZip(
        state.photos,
        state.stamp,
        { mode: state.stamp.enabled ? 'stamp' : 'exif-only', format, quality, logoImage: state.logoImage },
        (done, total) => {
          btn.textContent = `Memproses ${done}/${total}...`;
        }
      );
      showToast(`Berhasil mengunduh ${zipName}!`, 'success');
    } else {
      const fname = await exportSinglePhoto(photo, state.stamp, {
        mode,
        format,
        quality,
        logoImage: state.logoImage
      });
      showToast(`Berhasil mengunduh ${fname}!`, 'success');
    }
    closeExportModal();
  } catch (err) {
    console.error('[GeoTag Studio] Export failed:', err);
    showToast(`Gagal mengekspor: ${err.message}`, 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = origLabel;
  }
}

/* ==========================================================================
   Geolocation (GPS Saya) & Search
   ========================================================================== */

function triggerDeviceGps(notify = true) {
  if (!navigator.geolocation) {
    showToast('Browser tidak mendukung Geolocation API.', 'danger');
    return;
  }
  if (notify) showToast('Mencari lokasi GPS perangkat...', 'info');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude, altitude, accuracy } = pos.coords;
      const photo = getActivePhoto();
      if (photo) {
        if (typeof accuracy === 'number') {
          photo.meta.accuracy = Math.round(accuracy);
          dom.inputAccuracy.value = photo.meta.accuracy;
        }
        if (typeof altitude === 'number') {
          photo.meta.altitude = Math.round(altitude);
          dom.inputAltitude.value = photo.meta.altitude;
        }
        updateActiveCoordinate(latitude, longitude, 'gps');
      } else {
        editorMap?.setPosition(latitude, longitude, { pan: true, accuracy });
      }
      showToast(`Lokasi GPS terkunci (±${Math.round(accuracy || 5)}m)!`, 'success');
    },
    (err) => {
      showToast(`Gagal mengambil GPS: ${err.message}`, 'warning');
    },
    { enableHighAccuracy: true, timeout: 10000 }
  );
}

async function performMapSearch() {
  const q = dom.mapSearchInput.value.trim();
  if (!q) {
    dom.searchResultsDropdown.classList.add('hidden');
    return;
  }

  // First check if user typed raw coordinates or Google Maps URL
  const parsed = parseSmartCoordinate(q);
  if (parsed) {
    dom.searchResultsDropdown.classList.add('hidden');
    updateActiveCoordinate(parsed.lat, parsed.lon, 'search');
    showToast('Koordinat diterapkan ke peta!', 'success');
    return;
  }

  const results = await searchLocation(q);
  dom.searchResultsDropdown.innerHTML = '';
  if (results.length === 0) {
    dom.searchResultsDropdown.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:var(--text-muted);">Lokasi tidak ditemukan. Coba kata kunci lain atau tempel koordinat DD.</div>`;
    dom.searchResultsDropdown.classList.remove('hidden');
    return;
  }

  results.forEach((item) => {
    const btn = document.createElement('button');
    btn.className = 'search-result-item';
    btn.innerHTML = `
      <span class="search-result-title">${item.title}</span>
      <span class="search-result-sub">${item.subtitle}</span>
    `;
    btn.addEventListener('click', () => {
      dom.searchResultsDropdown.classList.add('hidden');
      dom.mapSearchInput.value = item.title;
      if (getActivePhoto()) {
        updateActiveCoordinate(item.lat, item.lon, 'search');
      } else {
        editorMap?.setPosition(item.lat, item.lon, { pan: true, zoom: 15 });
      }
    });
    dom.searchResultsDropdown.appendChild(btn);
  });

  dom.searchResultsDropdown.classList.remove('hidden');
}

/* ==========================================================================
   Event Wiring & Initialization
   ========================================================================== */

function bindEvents() {
  // Theme toggle
  dom.themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Mode tabs
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode));
  });
  dom.queueCountPill.addEventListener('click', () => switchMode('batch'));

  // Collapsible left cards
  document.querySelectorAll('.panel-left .card-header').forEach((hdr) => {
    hdr.addEventListener('click', () => {
      hdr.closest('.card').classList.toggle('collapsed');
    });
  });

  // Upload triggers
  dom.topUploadBtn.addEventListener('click', () => dom.photoFileInput.click());
  dom.emptyUploadBtn.addEventListener('click', () => dom.photoFileInput.click());
  dom.batchAddMoreBtn.addEventListener('click', () => dom.photoFileInput.click());
  dom.emptyCameraBtn.addEventListener('click', () => {
    dom.cameraFileInput.click();
    triggerDeviceGps(false);
  });

  dom.photoFileInput.addEventListener('change', (e) => {
    addPhotoFiles(e.target.files);
    e.target.value = '';
  });
  dom.cameraFileInput.addEventListener('change', (e) => {
    addPhotoFiles(e.target.files);
    e.target.value = '';
  });

  // Sample photo loader
  dom.loadSampleBtn.addEventListener('click', async () => {
    dom.loadSampleBtn.disabled = true;
    try {
      const { file, preset } = await createSamplePhotoFile(state.sampleCounter++);
      await addPhotoFiles([file], preset);
    } finally {
      dom.loadSampleBtn.disabled = false;
    }
  });

  // Drag & Drop on Center Stage
  ['dragenter', 'dragover'].forEach((ev) => {
    dom.centerDropArea.addEventListener(ev, (e) => {
      e.preventDefault();
      dom.emptyDropzone.classList.add('drag-over');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dom.centerDropArea.addEventListener(ev, (e) => {
      e.preventDefault();
      dom.emptyDropzone.classList.remove('drag-over');
    });
  });
  dom.centerDropArea.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) {
      addPhotoFiles(e.dataTransfer.files);
    }
  });

  // Remove current photo
  dom.removeCurrentPhotoBtn.addEventListener('click', () => {
    if (state.activeId) removePhoto(state.activeId);
  });

  // Smart coordinate inputs (DD & DMS)
  const handleCoordInputCommit = (el) => {
    const parsed = parseSmartCoordinate(el.value);
    if (parsed) {
      updateActiveCoordinate(parsed.lat, parsed.lon, 'manual');
      showToast('Koordinat diperbarui!', 'success');
    } else if (el.value.trim()) {
      showToast('Format koordinat tidak dikenali. Gunakan contoh: -1.2379, 116.8529', 'warning');
    }
  };
  dom.inputDD.addEventListener('change', () => handleCoordInputCommit(dom.inputDD));
  dom.inputDMS.addEventListener('change', () => handleCoordInputCommit(dom.inputDMS));

  dom.copyDDBtn.addEventListener('click', () => copyText(dom.inputDD.value, 'Koordinat DD'));
  dom.copyDMSBtn.addEventListener('click', () => copyText(dom.inputDMS.value, 'Koordinat DMS'));
  dom.copyUTMBtn.addEventListener('click', () => copyText(dom.inputUTM.value, 'Koordinat UTM'));

  // Location & Address inputs
  dom.inputLocationTitle.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.locationTitle = dom.inputLocationTitle.value;
    scheduleCanvasRender();
  });
  dom.inputAddress.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.address = dom.inputAddress.value;
    scheduleCanvasRender();
  });
  dom.refreshGeocodeBtn.addEventListener('click', () => {
    const p = getActivePhoto();
    if (p) triggerReverseGeocodeForPhoto(p, true);
  });

  // Telemetry & Time inputs
  dom.inputAltitude.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.altitude = dom.inputAltitude.value === '' ? null : Number(dom.inputAltitude.value);
    scheduleCanvasRender();
  });
  dom.fetchElevBtn.addEventListener('click', async () => {
    const p = getActivePhoto();
    if (!p || !isValidLatLon(p.meta.lat, p.meta.lon)) {
      showToast('Tetapkan koordinat terlebih dahulu.', 'warning');
      return;
    }
    const elev = await fetchElevation(p.meta.lat, p.meta.lon);
    if (elev !== null) {
      p.meta.altitude = elev;
      dom.inputAltitude.value = elev;
      scheduleCanvasRender();
      showToast(`Elevasi medan: ${elev} mdpl`, 'success');
    } else {
      showToast('Gagal mengambil data elevasi saat ini.', 'warning');
    }
  });

  dom.inputAccuracy.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.accuracy = dom.inputAccuracy.value === '' ? null : Number(dom.inputAccuracy.value);
    if (isValidLatLon(p.meta.lat, p.meta.lon)) {
      editorMap?.updateOverlays(p.meta.lat, p.meta.lon, p.meta.accuracy, p.meta.azimuth);
    }
    scheduleCanvasRender();
  });

  const applyAzimuthChange = (val) => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.azimuth = val === '' || val === null ? null : ((Number(val) % 360) + 360) % 360;
    updateCompassVisual(p.meta.azimuth);
    if (isValidLatLon(p.meta.lat, p.meta.lon)) {
      editorMap?.updateOverlays(p.meta.lat, p.meta.lon, p.meta.accuracy, p.meta.azimuth);
    }
    scheduleCanvasRender();
  };
  dom.inputAzimuth.addEventListener('input', () => applyAzimuthChange(dom.inputAzimuth.value));
  dom.compassDial.addEventListener('click', () => {
    const cur = dom.inputAzimuth.value === '' ? 0 : Number(dom.inputAzimuth.value);
    const next = (cur + 45) % 360;
    dom.inputAzimuth.value = next;
    applyAzimuthChange(next);
  });

  dom.inputDateTime.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.dateTime = dom.inputDateTime.value;
    scheduleCanvasRender();
  });
  dom.selectTimezone.addEventListener('change', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.timezone = dom.selectTimezone.value;
    scheduleCanvasRender();
  });
  dom.nowTimeBtn.addEventListener('click', () => {
    const nowStr = toDateTimeLocal(new Date());
    dom.inputDateTime.value = nowStr;
    const p = getActivePhoto();
    if (p) {
      p.meta.dateTime = nowStr;
      scheduleCanvasRender();
    }
  });

  // Project & Logo
  dom.inputProjectTitle.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.projectTitle = dom.inputProjectTitle.value;
    scheduleCanvasRender();
  });
  dom.inputSurveyor.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.surveyor = dom.inputSurveyor.value;
    scheduleCanvasRender();
  });
  dom.inputNotes.addEventListener('input', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.meta.notes = dom.inputNotes.value;
    scheduleCanvasRender();
  });

  dom.uploadLogoBtn.addEventListener('click', () => dom.logoFileInput.click());
  dom.logoFileInput.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    try {
      const img = await loadImageElement(url);
      state.logoImage = img;
      dom.logoPreviewThumb.innerHTML = `<img src="${url}" alt="Logo" />`;
      dom.clearLogoBtn.classList.remove('hidden');
      scheduleCanvasRender();
      showToast('Logo instansi diterapkan ke stamp!', 'success');
    } catch {
      showToast('Gagal memuat file logo.', 'danger');
    }
    e.target.value = '';
  });
  dom.clearLogoBtn.addEventListener('click', () => {
    state.logoImage = null;
    dom.logoPreviewThumb.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" style="color:var(--text-muted);"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`;
    dom.clearLogoBtn.classList.add('hidden');
    scheduleCanvasRender();
  });

  // Stamp Customization Controls
  dom.toggleStampEnabled.addEventListener('change', () => {
    state.stamp.enabled = dom.toggleStampEnabled.checked;
    scheduleCanvasRender();
  });

  dom.templateGrid.querySelectorAll('.template-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.templateGrid.querySelectorAll('.template-card').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.stamp.template = btn.dataset.template;
      // Survey Resmi looks best with light theme by default if user hasn't customized
      if (state.stamp.template === 'survey' && dom.selectStampTheme.value === 'dark') {
        dom.selectStampTheme.value = 'light';
        state.stamp.theme = 'light';
      } else if (state.stamp.template !== 'survey' && dom.selectStampTheme.value === 'light') {
        dom.selectStampTheme.value = 'dark';
        state.stamp.theme = 'dark';
      }
      scheduleCanvasRender();
    });
  });

  dom.anchorGrid.querySelectorAll('.anchor-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.anchorGrid.querySelectorAll('.anchor-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.stamp.position = btn.dataset.anchor;
      scheduleCanvasRender();
    });
  });

  dom.sliderScale.addEventListener('input', () => {
    state.stamp.scale = Number(dom.sliderScale.value);
    dom.scaleVal.textContent = `${state.stamp.scale}%`;
    scheduleCanvasRender();
  });

  dom.sliderOpacity.addEventListener('input', () => {
    state.stamp.opacity = Number(dom.sliderOpacity.value);
    dom.opacityVal.textContent = `${state.stamp.opacity}%`;
    scheduleCanvasRender();
  });

  dom.selectMiniMapStyle.addEventListener('change', () => {
    state.stamp.miniMapStyle = dom.selectMiniMapStyle.value;
    scheduleCanvasRender(true);
  });

  dom.selectStampTheme.addEventListener('change', () => {
    state.stamp.theme = dom.selectStampTheme.value;
    scheduleCanvasRender();
  });

  dom.selectCoordFormat.addEventListener('change', () => {
    state.stamp.coordFormat = dom.selectCoordFormat.value;
    scheduleCanvasRender();
  });

  const bindCheck = (el, key) => {
    el.addEventListener('change', () => {
      state.stamp[key] = el.checked;
      scheduleCanvasRender();
    });
  };
  bindCheck(dom.chkMiniMap, 'showMiniMap');
  bindCheck(dom.chkCoord, 'showCoord');
  bindCheck(dom.chkAddress, 'showAddress');
  bindCheck(dom.chkDateTime, 'showDateTime');
  bindCheck(dom.chkTelemetry, 'showTelemetry');
  bindCheck(dom.chkProject, 'showProject');

  // Stage Toolbar Controls
  dom.zoomInBtn.addEventListener('click', () => {
    state.zoom = Math.min(2.5, Number((state.zoom + 0.15).toFixed(2)));
    applyZoomTransform();
  });
  dom.zoomOutBtn.addEventListener('click', () => {
    state.zoom = Math.max(0.5, Number((state.zoom - 0.15).toFixed(2)));
    applyZoomTransform();
  });
  dom.zoomResetBtn.addEventListener('click', () => {
    state.zoom = 1;
    applyZoomTransform();
  });
  dom.rotateBtn.addEventListener('click', () => {
    const p = getActivePhoto();
    if (!p) return;
    p.rotation = (p.rotation + 90) % 360;
    scheduleCanvasRender(true);
  });
  dom.compareBtn.addEventListener('click', () => {
    state.showOriginal = !state.showOriginal;
    dom.compareBtn.classList.toggle('active', state.showOriginal);
    dom.compareBadge.classList.toggle('hidden', !state.showOriginal);
    scheduleCanvasRender(true);
  });

  // Map Panel Controls
  dom.mapSearchBtn.addEventListener('click', performMapSearch);
  dom.mapSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      performMapSearch();
    }
  });
  dom.mapSearchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    if (!dom.mapSearchInput.value.trim()) {
      dom.searchResultsDropdown.classList.add('hidden');
      return;
    }
    searchTimer = setTimeout(() => {
      if (dom.mapSearchInput.value.trim().length >= 3) performMapSearch();
    }, 550);
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.map-search-bar')) {
      dom.searchResultsDropdown.classList.add('hidden');
    }
  });

  dom.editorLayerSwitcher.querySelectorAll('.layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.editorLayerSwitcher.querySelectorAll('.layer-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      editorMap?.setBaseLayer(btn.dataset.layer);
    });
  });

  dom.batchLayerSwitcher.querySelectorAll('.layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.batchLayerSwitcher.querySelectorAll('.layer-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      batchMap?.setBaseLayer(btn.dataset.layer);
    });
  });

  dom.gpsLocateBtn.addEventListener('click', () => triggerDeviceGps(true));
  dom.centerPinBtn.addEventListener('click', () => editorMap?.centerOnMarker());

  dom.copyGmapsBtn.addEventListener('click', () => {
    const p = getActivePhoto();
    if (!p || !isValidLatLon(p.meta.lat, p.meta.lon)) {
      showToast('Belum ada koordinat GPS pada foto ini.', 'warning');
      return;
    }
    copyText(`https://www.google.com/maps?q=${p.meta.lat.toFixed(6)},${p.meta.lon.toFixed(6)}`, 'Tautan Google Maps');
  });

  dom.openGmapsBtn.addEventListener('click', () => {
    const p = getActivePhoto();
    if (!p || !isValidLatLon(p.meta.lat, p.meta.lon)) {
      showToast('Belum ada koordinat GPS pada foto ini.', 'warning');
      return;
    }
    window.open(`https://www.google.com/maps?q=${p.meta.lat.toFixed(6)},${p.meta.lon.toFixed(6)}`, '_blank', 'noopener');
  });

  // Batch Mode Actions
  dom.applyCoordsToAllBtn.addEventListener('click', () => {
    const active = getActivePhoto();
    if (!active || !isValidLatLon(active.meta.lat, active.meta.lon)) {
      showToast('Pilih foto aktif yang sudah memiliki koordinat terlebih dahulu.', 'warning');
      return;
    }
    let count = 0;
    state.photos.forEach((p) => {
      if (!isValidLatLon(p.meta.lat, p.meta.lon)) {
        p.meta.lat = active.meta.lat;
        p.meta.lon = active.meta.lon;
        p.meta.locationTitle = active.meta.locationTitle;
        p.meta.address = active.meta.address;
        p.meta.altitude = active.meta.altitude;
        count++;
      }
    });
    if (count > 0) {
      renderBatchView();
      updateQueueUI();
      showToast(`Koordinat diterapkan ke ${count} foto tanpa GPS!`, 'success');
    } else {
      showToast('Semua foto sudah memiliki koordinat GPS.', 'info');
    }
  });

  dom.batchExportZipBtn.addEventListener('click', async () => {
    if (state.photos.length === 0) {
      showToast('Belum ada foto di antrean.', 'warning');
      return;
    }
    dom.batchExportZipBtn.disabled = true;
    const orig = dom.batchExportZipBtn.textContent;
    try {
      const zipName = await exportBatchZip(
        state.photos,
        state.stamp,
        { mode: state.stamp.enabled ? 'stamp' : 'exif-only', format: 'jpeg', quality: 0.93, logoImage: state.logoImage },
        (d, t) => {
          dom.batchExportZipBtn.textContent = `Memproses ${d}/${t}...`;
        }
      );
      showToast(`Berhasil mengunduh ${zipName}!`, 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    } finally {
      dom.batchExportZipBtn.disabled = false;
      dom.batchExportZipBtn.textContent = orig;
    }
  });

  const handleSpatialExport = (fn, label) => {
    if (state.photos.filter((p) => isValidLatLon(p.meta.lat, p.meta.lon)).length === 0) {
      showToast('Belum ada foto yang memiliki koordinat GPS.', 'warning');
      return;
    }
    fn(state.photos);
    showToast(`Berhasil mengekspor ${label}!`, 'success');
  };

  dom.batchGeoJsonBtn.addEventListener('click', () => handleSpatialExport(exportGeoJSON, 'GeoJSON'));
  dom.batchKmlBtn.addEventListener('click', () => handleSpatialExport(exportKML, 'KML'));
  dom.batchCsvBtn.addEventListener('click', () => handleSpatialExport(exportCSV, 'CSV'));
  dom.modalGeoJsonBtn.addEventListener('click', () => handleSpatialExport(exportGeoJSON, 'GeoJSON'));
  dom.modalKmlBtn.addEventListener('click', () => handleSpatialExport(exportKML, 'KML'));
  dom.modalCsvBtn.addEventListener('click', () => handleSpatialExport(exportCSV, 'CSV'));

  // EXIF Inspector Actions
  dom.copyExifSummaryBtn.addEventListener('click', () => {
    const p = getActivePhoto();
    if (!p) return;
    const hasGps = isValidLatLon(p.meta.lat, p.meta.lon);
    const summary = [
      `Berkas: ${p.name} (${p.width}x${p.height})`,
      `Lokasi: ${p.meta.locationTitle || '-'}`,
      `Alamat: ${p.meta.address || '-'}`,
      `Koordinat DD: ${hasGps ? formatDD(p.meta.lat, p.meta.lon, 6) : '-'}`,
      `Koordinat DMS: ${hasGps ? formatDMS(p.meta.lat, p.meta.lon) : '-'}`,
      `Elevasi: ${p.meta.altitude ?? '-'} mdpl`,
      `Waktu: ${p.meta.dateTime || '-'} ${p.meta.timezone}`
    ].join('\n');
    copyText(summary, 'Ringkasan EXIF');
  });

  dom.sanitizePrivacyBtn.addEventListener('click', async () => {
    const p = getActivePhoto();
    if (!p) {
      showToast('Pilih foto terlebih dahulu.', 'warning');
      return;
    }
    const fname = await exportSinglePhoto(p, state.stamp, { mode: 'clean', format: 'jpeg', quality: 0.94 });
    showToast(`Foto bersih tanpa EXIF diunduh (${fname})!`, 'success');
  });

  // Export Modal
  dom.openExportBtn.addEventListener('click', openExportModal);
  dom.closeExportModalBtn.addEventListener('click', closeExportModal);
  dom.cancelExportBtn.addEventListener('click', closeExportModal);
  dom.exportModalBackdrop.addEventListener('click', (e) => {
    if (e.target === dom.exportModalBackdrop) closeExportModal();
  });
  dom.exportModeList.addEventListener('change', updateExportModalPreview);
  dom.exportFormatSelect.addEventListener('change', updateExportModalPreview);
  dom.exportQualitySlider.addEventListener('input', () => {
    dom.exportQualityVal.textContent = `${dom.exportQualitySlider.value}%`;
  });
  dom.confirmExportBtn.addEventListener('click', handleConfirmExport);

  // Mobile Bottom Pane Switcher
  document.querySelectorAll('#mobilePaneBar .mobile-pane-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#mobilePaneBar .mobile-pane-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      dom.studioLayout.setAttribute('data-mobile-pane', btn.dataset.pane);
      if (btn.dataset.pane === 'map') editorMap?.invalidateSize();
    });
  });

  // Keep Leaflet maps crisp across viewport resize / phone rotation
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      editorMap?.invalidateSize();
      batchMap?.invalidateSize();
    }, 140);
  });

  // Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      dom.photoFileInput.click();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (getActivePhoto()) openExportModal();
      return;
    }
    if (e.key === 'Escape') {
      closeExportModal();
      dom.searchResultsDropdown.classList.add('hidden');
      return;
    }

    if (isTyping) return;

    if (e.code === 'Space' && getActivePhoto() && !state.showOriginal) {
      e.preventDefault();
      state.showOriginal = true;
      dom.compareBtn.classList.add('active');
      dom.compareBadge.classList.remove('hidden');
      scheduleCanvasRender(true);
    } else if (e.key.toLowerCase() === 'g') {
      triggerDeviceGps(true);
    } else if (e.key === '[' && state.photos.length > 1) {
      const idx = state.photos.findIndex((p) => p.id === state.activeId);
      const prev = state.photos[(idx - 1 + state.photos.length) % state.photos.length];
      selectPhoto(prev.id);
    } else if (e.key === ']' && state.photos.length > 1) {
      const idx = state.photos.findIndex((p) => p.id === state.activeId);
      const next = state.photos[(idx + 1) % state.photos.length];
      selectPhoto(next.id);
    }
  });

  document.addEventListener('keyup', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.code === 'Space' && getActivePhoto() && state.showOriginal) {
      state.showOriginal = false;
      dom.compareBtn.classList.remove('active');
      dom.compareBadge.classList.add('hidden');
      scheduleCanvasRender(true);
    }
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

function bootstrap() {
  initTheme();
  dom.selectTimezone.value = detectLocalTimezoneLabel();

  editorMap = new EditorMapController('editorMap', (lat, lon, source) => {
    updateActiveCoordinate(lat, lon, source);
  });

  batchMap = new BatchMapController('batchMap', (photoId) => {
    selectPhoto(photoId);
    renderBatchView();
  });

  bindEvents();
  updateStageVisibility();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
})(window.GeoTag = window.GeoTag || {});
