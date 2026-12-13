/**
 * GeoTag Studio — Export Engine
 * Supports:
 *   - High-res JPEG/PNG download with Visual Stamp + Embedded EXIF GPS
 *   - Original Photo (no stamp) + Embedded EXIF GPS
 *   - Privacy Sanitized Photo (All EXIF stripped)
 *   - Batch ZIP Archive (JSZip)
 *   - Spatial GIS Exports: GeoJSON, KML, CSV
 */

(function (GT) {
  'use strict';

  const { isValidLatLon, latLonToUtm, formatDD, formatDisplayDateTime } = GT.geo;
  const { writeExifToJpegDataUrl } = GT.exif;
  const { renderPhotoToCanvas } = GT.stamp;

function triggerDownload(blobOrUrl, filename) {
  const a = document.createElement('a');
  let objectUrl = null;
  if (blobOrUrl instanceof Blob) {
    objectUrl = URL.createObjectURL(blobOrUrl);
    a.href = objectUrl;
  } else {
    a.href = blobOrUrl;
  }
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (objectUrl) {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  const mime = head.match(/:(.*?);/)[1];
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function buildExportFilename(photo, mode = 'stamp', format = 'jpeg') {
  const ext = format === 'png' ? 'png' : 'jpg';
  const baseName = photo.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const locSlug = (photo.meta.locationTitle || '')
    .split(',')[0]
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .slice(0, 22);
  const prefix = mode === 'clean' ? 'CLEAN' : mode === 'exif-only' ? 'EXIF' : 'GEOTAG';
  return [prefix, baseName, locSlug].filter(Boolean).join('_') + `.${ext}`;
}

/**
 * Render a single photo into final DataURL / Blob with optional Stamp & EXIF GPS
 */
async function generateProcessedPhotoBlob(photo, stampConfig, options = {}) {
  const {
    mode = 'stamp', // 'stamp' | 'exif-only' | 'clean'
    format = 'jpeg', // 'jpeg' | 'png'
    quality = 0.94,
    logoImage = null
  } = options;

  const offscreen = document.createElement('canvas');
  const effectiveStamp = {
    ...stampConfig,
    enabled: mode === 'stamp' ? true : false
  };

  await renderPhotoToCanvas(offscreen, photo.imageEl, photo.meta, effectiveStamp, {
    rotation: photo.rotation || 0,
    showOriginal: mode !== 'stamp',
    maxDimension: null, // Full original resolution!
    logoImage
  });

  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  let dataUrl = offscreen.toDataURL(mime, quality);

  // Embed EXIF GPS into JPEG unless user explicitly requested Privacy Sanitize ('clean')
  if (format === 'jpeg' && mode !== 'clean') {
    dataUrl = writeExifToJpegDataUrl(dataUrl, {
      ...photo.meta,
      cameraMake: photo.exif?.cameraMake || '',
      cameraModel: photo.exif?.cameraModel || ''
    });
  }

  return dataUrlToBlob(dataUrl);
}

/**
 * Export & download 1 photo
 */
async function exportSinglePhoto(photo, stampConfig, options = {}) {
  const blob = await generateProcessedPhotoBlob(photo, stampConfig, options);
  const filename = buildExportFilename(photo, options.mode || 'stamp', options.format || 'jpeg');
  triggerDownload(blob, filename);
  return filename;
}

/**
 * Export all photos in queue as a ZIP archive (+ optional GeoJSON inside)
 */
async function exportBatchZip(photos, stampConfig, options = {}, onProgress = null) {
  if (!window.JSZip) {
    throw new Error('Pustaka JSZip belum termuat. Coba muat ulang halaman.');
  }
  const zip = new window.JSZip();
  const folder = zip.folder('geotag-studio-export');

  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    if (onProgress) onProgress(i + 1, photos.length, p.name);
    const blob = await generateProcessedPhotoBlob(p, stampConfig, options);
    const fname = `${String(i + 1).padStart(2, '0')}_${buildExportFilename(
      p,
      options.mode || 'stamp',
      options.format || 'jpeg'
    )}`;
    folder.file(fname, blob);
  }

  // Always include GeoJSON summary in batch ZIP if at least 1 photo has GPS
  const geojson = buildGeoJSONString(photos);
  folder.file('geotag_locations.geojson', geojson);

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const stampDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const zipName = `GeoTagStudio_Batch_${stampDate}.zip`;
  triggerDownload(zipBlob, zipName);
  return zipName;
}

/**
 * Build RFC 7946 GeoJSON FeatureCollection string
 */
function buildGeoJSONString(photos) {
  const features = photos
    .filter((p) => isValidLatLon(p.meta.lat, p.meta.lon))
    .map((p) => {
      const utm = latLonToUtm(p.meta.lat, p.meta.lon);
      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates:
            p.meta.altitude !== null && p.meta.altitude !== ''
              ? [Number(p.meta.lon.toFixed(6)), Number(p.meta.lat.toFixed(6)), Number(p.meta.altitude)]
              : [Number(p.meta.lon.toFixed(6)), Number(p.meta.lat.toFixed(6))]
        },
        properties: {
          filename: p.name,
          location_title: p.meta.locationTitle || '',
          address: p.meta.address || '',
          latitude: Number(p.meta.lat.toFixed(6)),
          longitude: Number(p.meta.lon.toFixed(6)),
          utm: utm ? utm.formatted : '',
          altitude_m: p.meta.altitude ?? null,
          azimuth_deg: p.meta.azimuth ?? null,
          accuracy_m: p.meta.accuracy ?? null,
          datetime: formatDisplayDateTime(p.meta.dateTime, p.meta.timezone),
          project: p.meta.projectTitle || '',
          surveyor: p.meta.surveyor || '',
          notes: p.meta.notes || ''
        }
      };
    });

  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

function exportGeoJSON(photos) {
  const str = buildGeoJSONString(photos);
  const blob = new Blob([str], { type: 'application/geo+json;charset=utf-8' });
  triggerDownload(blob, 'geotag_photos.geojson');
}

function exportKML(photos) {
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const placemarks = photos
    .filter((p) => isValidLatLon(p.meta.lat, p.meta.lon))
    .map((p) => {
      const alt = p.meta.altitude ?? 0;
      const desc = [
        p.meta.address ? `Alamat: ${p.meta.address}` : '',
        `Koordinat: ${formatDD(p.meta.lat, p.meta.lon, 6)}`,
        p.meta.dateTime ? `Waktu: ${formatDisplayDateTime(p.meta.dateTime, p.meta.timezone)}` : '',
        p.meta.projectTitle ? `Proyek: ${p.meta.projectTitle}` : '',
        p.meta.surveyor ? `Surveyor: ${p.meta.surveyor}` : '',
        p.meta.notes ? `Catatan: ${p.meta.notes}` : ''
      ]
        .filter(Boolean)
        .join('\n');

      return `    <Placemark>
      <name>${esc(p.meta.locationTitle || p.name)}</name>
      <description>${esc(desc)}</description>
      <Point>
        <coordinates>${p.meta.lon.toFixed(6)},${p.meta.lat.toFixed(6)},${alt}</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>GeoTag Studio Export</name>
${placemarks}
  </Document>
</kml>`;

  const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
  triggerDownload(blob, 'geotag_photos.kml');
}

function exportCSV(photos) {
  const headers = [
    'filename',
    'latitude',
    'longitude',
    'utm',
    'altitude_m',
    'azimuth_deg',
    'accuracy_m',
    'location_title',
    'address',
    'datetime',
    'project',
    'surveyor',
    'notes'
  ];

  const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const rows = photos.map((p) => {
    const hasGps = isValidLatLon(p.meta.lat, p.meta.lon);
    const utm = hasGps ? latLonToUtm(p.meta.lat, p.meta.lon) : null;
    return [
      p.name,
      hasGps ? p.meta.lat.toFixed(6) : '',
      hasGps ? p.meta.lon.toFixed(6) : '',
      utm ? utm.formatted : '',
      p.meta.altitude ?? '',
      p.meta.azimuth ?? '',
      p.meta.accuracy ?? '',
      p.meta.locationTitle || '',
      p.meta.address || '',
      formatDisplayDateTime(p.meta.dateTime, p.meta.timezone),
      p.meta.projectTitle || '',
      p.meta.surveyor || '',
      p.meta.notes || ''
    ]
      .map(csvCell)
      .join(',');
  });

  const csv = [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, 'geotag_photos.csv');
}

  GT.exporter = {
    buildExportFilename,
    generateProcessedPhotoBlob,
    exportSinglePhoto,
    exportBatchZip,
    buildGeoJSONString,
    exportGeoJSON,
    exportKML,
    exportCSV
  };
})(window.GeoTag = window.GeoTag || {});
