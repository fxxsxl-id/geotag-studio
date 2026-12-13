/**
 * GeoTag Studio — Geospatial Utilities & Coordinate Engines
 * Supports WGS84 Decimal Degrees (DD), DMS, UTM, Smart Coordinate Parsing,
 * Reverse Geocoding (Nominatim), Forward Search, and Elevation lookup.
 */

(function (GT) {
  'use strict';

  const MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const TZ_GMT_OFFSET = {
    WIB: 'GMT +07:00',
    WITA: 'GMT +08:00',
    WIT: 'GMT +09:00',
    UTC: 'GMT +00:00'
  };

/**
 * Clamp latitude and longitude to valid WGS84 ranges
 */
function isValidLatLon(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Format Decimal Degrees
 */
function formatDD(lat, lon, decimals = 6) {
  if (!isValidLatLon(lat, lon)) return '';
  return `${lat.toFixed(decimals)}, ${lon.toFixed(decimals)}`;
}

/**
 * Convert single decimal degree value to DMS object
 */
function decimalToDmsParts(val, isLat) {
  const abs = Math.abs(val);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  const dir = isLat ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
  return { deg, min, sec, dir };
}

/**
 * Format Lat/Lon to DMS string e.g. 1°14'16.5"S 116°51'10.6"E
 */
function formatDMS(lat, lon) {
  if (!isValidLatLon(lat, lon)) return '';
  const a = decimalToDmsParts(lat, true);
  const b = decimalToDmsParts(lon, false);
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${a.deg}°${pad2(a.min)}'${a.sec.toFixed(1)}"${a.dir} ${b.deg}°${pad2(b.min)}'${b.sec.toFixed(1)}"${b.dir}`;
}

/**
 * Accurate WGS84 Lat/Lon -> UTM conversion
 */
function latLonToUtm(lat, lon) {
  if (!isValidLatLon(lat, lon)) return null;
  if (lat < -80 || lat > 84) return null;

  const a = 6378137.0; // WGS84 semi-major axis
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e = Math.sqrt(f * (2 - f));
  const ePrimeSq = (e * e) / (1 - e * e);

  const zone = Math.floor((lon + 180) / 6) + 1;
  const lonOrigin = (zone - 1) * 6 - 180 + 3; // central meridian in degrees

  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const lonOriginRad = (lonOrigin * Math.PI) / 180;

  const N = a / Math.sqrt(1 - e * e * Math.sin(latRad) ** 2);
  const T = Math.tan(latRad) ** 2;
  const C = ePrimeSq * Math.cos(latRad) ** 2;
  const A = Math.cos(latRad) * (lonRad - lonOriginRad);

  const e2 = e * e;
  const e4 = e2 * e2;
  const e6 = e4 * e2;

  const M =
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * latRad) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * latRad) -
      ((35 * e6) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ePrimeSq) * A ** 5) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        Math.tan(latRad) *
        (A ** 2 / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ePrimeSq) * A ** 6) / 720));

  const hemi = lat >= 0 ? 'N' : 'S';
  if (lat < 0) northing += 10000000.0;

  return {
    zone,
    hemi,
    easting: Math.round(easting),
    northing: Math.round(northing),
    formatted: `${zone}${hemi} ${Math.round(easting)}E ${Math.round(northing)}N`
  };
}

/**
 * Smart Coordinate Parser:
 * Accepts DD ("-1.2379, 116.8529"), DMS ("1°14'16"S 116°51'10"E"),
 * or Google Maps URLs ("https://www.google.com/maps/@-1.2379,116.8529,16z")
 */
function parseSmartCoordinate(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();

  // 1. Google Maps URL patterns: @lat,lon or q=lat,lon or ll=lat,lon or !3dlat!4dlon
  const gmapsAt = text.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (gmapsAt) {
    const lat = parseFloat(gmapsAt[1]);
    const lon = parseFloat(gmapsAt[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }
  const gmapsQ = text.match(/[?&](?:q|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (gmapsQ) {
    const lat = parseFloat(gmapsQ[1]);
    const lon = parseFloat(gmapsQ[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }
  const gmapsBang = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (gmapsBang) {
    const lat = parseFloat(gmapsBang[1]);
    const lon = parseFloat(gmapsBang[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  // 2. DMS pattern: 1°14'16.5"S 116°51'10.6"E
  const dmsRegex = /(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['’m]\s*(\d{1,2}(?:\.\d+)?)\s*["”s]?\s*([NSEW])/gi;
  const dmsMatches = [...text.matchAll(dmsRegex)];
  if (dmsMatches.length >= 2) {
    const toDec = (m) => {
      const deg = parseFloat(m[1]);
      const min = parseFloat(m[2]);
      const sec = parseFloat(m[3]);
      const dir = m[4].toUpperCase();
      let val = deg + min / 60 + sec / 3600;
      if (dir === 'S' || dir === 'W') val = -val;
      return { val, dir };
    };
    const p1 = toDec(dmsMatches[0]);
    const p2 = toDec(dmsMatches[1]);
    let lat, lon;
    if (p1.dir === 'N' || p1.dir === 'S') {
      lat = p1.val;
      lon = p2.val;
    } else {
      lon = p1.val;
      lat = p2.val;
    }
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  // 3. Plain DD: "-1.2379, 116.8529" or "-1.2379 116.8529"
  const ddMatch = text.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (ddMatch) {
    const lat = parseFloat(ddMatch[1]);
    const lon = parseFloat(ddMatch[2]);
    if (isValidLatLon(lat, lon)) return { lat, lon };
  }

  return null;
}

/**
 * Convert Azimuth degrees (0..360) to cardinal label
 */
function azimuthToCardinal(deg) {
  if (deg === null || deg === undefined || deg === '' || Number.isNaN(Number(deg))) {
    return { short: '--', id: '-' };
  }
  const norm = ((Number(deg) % 360) + 360) % 360;
  const dirs = [
    { short: 'N', id: 'Utara' },
    { short: 'NE', id: 'Timur Laut' },
    { short: 'E', id: 'Timur' },
    { short: 'SE', id: 'Tenggara' },
    { short: 'S', id: 'Selatan' },
    { short: 'SW', id: 'Barat Daya' },
    { short: 'W', id: 'Barat' },
    { short: 'NW', id: 'Barat Laut' }
  ];
  return dirs[Math.round(norm / 45) % 8];
}

/**
 * Format coordinate according to selected stamp display format
 */
function formatCoordByMode(lat, lon, mode = 'dd') {
  if (!isValidLatLon(lat, lon)) return 'Belum ada koordinat GPS';
  if (mode === 'dms') return formatDMS(lat, lon);
  if (mode === 'utm') {
    const u = latLonToUtm(lat, lon);
    return u ? `UTM ${u.formatted}` : formatDD(lat, lon, 5);
  }
  return formatDD(lat, lon, 6);
}

/**
 * Format datetime-local string ("2026-12-13T14:15") to Indonesian display string
 */
function formatDisplayDateTime(dtLocal, tz = 'WITA') {
  if (!dtLocal) return '';
  const d = new Date(dtLocal);
  if (Number.isNaN(d.getTime())) return dtLocal;
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_ID[d.getMonth()];
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${year} · ${hh}:${mm} ${tz}`;
}

/**
 * Authentic GPS Map Camera Date/Time format:
 * e.g. "Minggu, 13/12/2026 14:15 WITA (GMT +08:00)"
 */
function formatGpsCameraDateTime(dtLocal, tz = 'WITA') {
  if (!dtLocal) return '';
  const d = new Date(dtLocal);
  if (Number.isNaN(d.getTime())) return dtLocal;
  const dayName = DAYS_ID[d.getDay()];
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const gmt = TZ_GMT_OFFSET[tz] || tz;
  return `${dayName}, ${dd}/${mm}/${yyyy} ${hh}:${min} ${gmt}`;
}

/**
 * Convert Date to datetime-local input value "YYYY-MM-DDTHH:MM"
 */
function toDateTimeLocal(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Detect Indonesian timezone label from browser offset
 */
function detectLocalTimezoneLabel() {
  const offsetHours = -new Date().getTimezoneOffset() / 60;
  if (offsetHours === 7) return 'WIB';
  if (offsetHours === 8) return 'WITA';
  if (offsetHours === 9) return 'WIT';
  return 'UTC';
}

/**
 * Reverse Geocoding via OpenStreetMap Nominatim
 */
async function reverseGeocode(lat, lon) {
  if (!isValidLatLon(lat, lon)) return null;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&accept-language=id&zoom=18&addressdetails=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const addr = data.address || {};

    const city =
      addr.city ||
      addr.town ||
      addr.county ||
      addr.municipality ||
      addr.regency ||
      addr.village ||
      addr.suburb ||
      '';
    const province = addr.state || addr.region || '';
    const title = [city, province].filter(Boolean).join(', ') || data.name || 'Lokasi Terpilih';

    const streetParts = [
      addr.road || addr.pedestrian || addr.neighbourhood,
      addr.village || addr.suburb || addr.hamlet,
      addr.city_district || addr.district,
      city,
      province
    ].filter(Boolean);

    // Deduplicate consecutive identical parts
    const uniqueParts = streetParts.filter((v, i, arr) => arr.indexOf(v) === i);
    const fullAddress = uniqueParts.length > 0 ? uniqueParts.join(', ') : data.display_name || '';

    return {
      title,
      address: fullAddress,
      raw: data
    };
  } catch (err) {
    console.warn('[GeoTag Studio] Reverse geocode unavailable:', err.message);
    return null;
  }
}

/**
 * Forward Geocoding Search via Nominatim
 */
async function searchLocation(query) {
  if (!query || query.trim().length < 2) return [];
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query.trim())}&limit=5&accept-language=id&addressdetails=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return [];
    const list = await res.json();
    return list.map((item) => ({
      title: item.name || item.display_name.split(',')[0],
      subtitle: item.display_name,
      lat: parseFloat(item.lat),
      lon: parseFloat(item.lon)
    }));
  } catch (err) {
    console.warn('[GeoTag Studio] Location search error:', err.message);
    return [];
  }
}

/**
 * Fetch Terrain Elevation (meters above sea level) via Open-Meteo Elevation API
 */
async function fetchElevation(lat, lon) {
  if (!isValidLatLon(lat, lon)) return null;
  try {
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat.toFixed(5))}&longitude=${encodeURIComponent(lon.toFixed(5))}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && Array.isArray(data.elevation) && typeof data.elevation[0] === 'number') {
      return Math.round(data.elevation[0]);
    }
    return null;
  } catch (err) {
    console.warn('[GeoTag Studio] Elevation lookup failed:', err.message);
    return null;
  }
}

  GT.geo = {
    isValidLatLon,
    formatDD,
    decimalToDmsParts,
    formatDMS,
    latLonToUtm,
    parseSmartCoordinate,
    azimuthToCardinal,
    formatCoordByMode,
    formatDisplayDateTime,
    formatGpsCameraDateTime,
    toDateTimeLocal,
    detectLocalTimezoneLabel,
    reverseGeocode,
    searchLocation,
    fetchElevation
  };
})(window.GeoTag = window.GeoTag || {});
