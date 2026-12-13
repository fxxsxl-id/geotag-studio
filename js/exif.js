/**
 * GeoTag Studio — EXIF GPS Reader, Writer & Privacy Sanitizer
 * Uses exifr (for reading JPEG/PNG/WebP/HEIC) & piexifjs (for writing EXIF GPS into JPEG).
 */

(function (GT) {
  'use strict';

  const { isValidLatLon, toDateTimeLocal } = GT.geo;

/**
 * Parse photo EXIF metadata cleanly using exifr (if available)
 */
async function readPhotoExif(file) {
  const result = {
    hasGps: false,
    lat: null,
    lon: null,
    altitude: null,
    azimuth: null,
    dateTime: null,
    cameraMake: '',
    cameraModel: '',
    lensModel: '',
    iso: null,
    fNumber: null,
    exposureTime: null,
    focalLength: null,
    software: '',
    rawTags: {}
  };

  try {
    if (window.exifr) {
      const parsed = await window.exifr.parse(file, {
        tiff: true,
        exif: true,
        gps: true,
        iptc: false,
        xmp: true
      });

      if (parsed) {
        result.rawTags = parsed;

        if (isValidLatLon(parsed.latitude, parsed.longitude)) {
          result.hasGps = true;
          result.lat = parsed.latitude;
          result.lon = parsed.longitude;
        }

        if (typeof parsed.GPSAltitude === 'number' && Number.isFinite(parsed.GPSAltitude)) {
          const sign = parsed.GPSAltitudeRef === 1 ? -1 : 1;
          result.altitude = Math.round(parsed.GPSAltitude * sign);
        }

        if (typeof parsed.GPSImgDirection === 'number' && Number.isFinite(parsed.GPSImgDirection)) {
          result.azimuth = Math.round(parsed.GPSImgDirection);
        }

        const dt = parsed.DateTimeOriginal || parsed.CreateDate || parsed.ModifyDate;
        if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
          result.dateTime = toDateTimeLocal(dt);
        }

        result.cameraMake = parsed.Make ? String(parsed.Make).trim() : '';
        result.cameraModel = parsed.Model ? String(parsed.Model).trim() : '';
        result.lensModel = parsed.LensModel ? String(parsed.LensModel).trim() : '';
        result.iso = parsed.ISO || null;
        result.fNumber = parsed.FNumber || null;
        result.exposureTime = parsed.ExposureTime || null;
        result.focalLength = parsed.FocalLength || null;
        result.software = parsed.Software ? String(parsed.Software).trim() : '';
      }
    }
  } catch (err) {
    console.warn('[GeoTag Studio] EXIF read note:', err.message);
  }

  // Fallback to file lastModified if no DateTimeOriginal
  if (!result.dateTime && file && file.lastModified) {
    result.dateTime = toDateTimeLocal(new Date(file.lastModified));
  }

  return result;
}

/**
 * Convert decimal degrees to EXIF rational DMS format [[d,1],[m,1],[s*100,100]]
 */
function degToExifRational(deg) {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFloat = (abs - d) * 60;
  const m = Math.floor(minFloat);
  const s = Math.round((minFloat - m) * 60 * 100);
  return [
    [d, 1],
    [m, 1],
    [s, 100]
  ];
}

/**
 * Format datetime-local string to EXIF standard "YYYY:MM:DD HH:MM:SS"
 */
function toExifDateString(dtLocal) {
  const d = dtLocal ? new Date(dtLocal) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}:${pad(d.getMonth() + 1)}:${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

/**
 * Embed GPS & metadata EXIF headers into a JPEG Data URL using piexifjs
 */
function writeExifToJpegDataUrl(jpegDataUrl, meta) {
  if (!window.piexif || !jpegDataUrl || !jpegDataUrl.startsWith('data:image/jpeg')) {
    return jpegDataUrl;
  }

  try {
    const zeroth = {};
    const exif = {};
    const gps = {};

    zeroth[window.piexif.ImageIFD.Software] = 'GeoTag Studio';
    if (meta.cameraMake) zeroth[window.piexif.ImageIFD.Make] = sanitizeAscii(meta.cameraMake);
    if (meta.cameraModel) zeroth[window.piexif.ImageIFD.Model] = sanitizeAscii(meta.cameraModel);

    const descParts = [meta.locationTitle, meta.projectTitle, meta.notes].filter(Boolean);
    if (descParts.length > 0) {
      zeroth[window.piexif.ImageIFD.ImageDescription] = sanitizeAscii(descParts.join(' | '));
    }

    const exifDt = toExifDateString(meta.dateTime);
    if (exifDt) {
      zeroth[window.piexif.ImageIFD.DateTime] = exifDt;
      exif[window.piexif.ExifIFD.DateTimeOriginal] = exifDt;
      exif[window.piexif.ExifIFD.DateTimeDigitized] = exifDt;
    }

    if (isValidLatLon(meta.lat, meta.lon)) {
      gps[window.piexif.GPSIFD.GPSVersionID] = [2, 3, 0, 0];
      gps[window.piexif.GPSIFD.GPSLatitudeRef] = meta.lat >= 0 ? 'N' : 'S';
      gps[window.piexif.GPSIFD.GPSLatitude] = degToExifRational(meta.lat);
      gps[window.piexif.GPSIFD.GPSLongitudeRef] = meta.lon >= 0 ? 'E' : 'W';
      gps[window.piexif.GPSIFD.GPSLongitude] = degToExifRational(meta.lon);

      if (meta.altitude !== null && meta.altitude !== '' && !Number.isNaN(Number(meta.altitude))) {
        const alt = Number(meta.altitude);
        gps[window.piexif.GPSIFD.GPSAltitudeRef] = alt < 0 ? 1 : 0;
        gps[window.piexif.GPSIFD.GPSAltitude] = [Math.round(Math.abs(alt) * 10), 10];
      }

      if (meta.azimuth !== null && meta.azimuth !== '' && !Number.isNaN(Number(meta.azimuth))) {
        const az = ((Number(meta.azimuth) % 360) + 360) % 360;
        gps[window.piexif.GPSIFD.GPSImgDirectionRef] = 'T';
        gps[window.piexif.GPSIFD.GPSImgDirection] = [Math.round(az * 10), 10];
      }
    }

    const exifObj = { '0th': zeroth, Exif: exif, GPS: gps };
    const exifBytes = window.piexif.dump(exifObj);
    return window.piexif.insert(exifBytes, jpegDataUrl);
  } catch (err) {
    console.warn('[GeoTag Studio] Failed to embed EXIF:', err);
    return jpegDataUrl;
  }
}

/**
 * Strip non-ASCII chars for strict EXIF ASCII fields
 */
function sanitizeAscii(str) {
  return String(str)
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * Format exposure time nicely (e.g. 0.004 -> "1/250 s")
 */
function formatExposure(val) {
  if (!val || typeof val !== 'number') return '—';
  if (val >= 1) return `${val.toFixed(1)} s`;
  const denom = Math.round(1 / val);
  return `1/${denom} s`;
}

  GT.exif = {
    readPhotoExif,
    writeExifToJpegDataUrl,
    formatExposure
  };
})(window.GeoTag = window.GeoTag || {});
