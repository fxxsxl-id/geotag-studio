/**
 * GeoTag Studio — High-Resolution HTML5 Canvas Stamp Renderer
 * Renders 4 proportional geotag templates directly onto full-res photo canvases:
 *   1. classic   — Classic Map Bar (GPS Map Camera style + Mini-Map)
 *   2. pill      — Minimal Glass Pill
 *   3. survey    — Survey Resmi (Institutional / Field Documentation)
 *   4. telemetry — Telemetry Pro (Geospatial HUD + Graphic Compass)
 */

(function (GT) {
  'use strict';

  const {
    isValidLatLon,
    formatCoordByMode,
    formatDD,
    formatDMS,
    latLonToUtm,
    azimuthToCardinal,
    formatDisplayDateTime,
    formatGpsCameraDateTime
  } = GT.geo;

const tileCache = new Map();

/**
 * Helper: Rounded rectangle path
 */
function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Truncate text cleanly with ellipsis to fit maxWidth
 */
function fitText(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  let str = text;
  while (str.length > 1 && ctx.measureText(str + '…').width > maxWidth) {
    str = str.slice(0, -1);
  }
  return str.trimEnd() + '…';
}

/**
 * Word-wrap text into at most maxLines, ellipsizing the final line if needed
 */
function wrapTextLines(ctx, text, maxWidth, maxLines = 2) {
  if (!text) return [];
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const test = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (lines.length === maxLines - 1) {
        const remaining = [current, ...words.slice(i)].filter(Boolean).join(' ');
        lines.push(fitText(ctx, remaining, maxWidth));
        return lines;
      }
      if (current) lines.push(current);
      current = words[i];
    }
  }
  if (current) lines.push(fitText(ctx, current, maxWidth));
  return lines.slice(0, maxLines);
}

/**
 * Draw iconic Red Teardrop Map Pin (signature GPS Map Camera / Google Maps pin)
 */
function drawRedTeardropPin(ctx, cx, cy, pinHeight) {
  ctx.save();
  const r = pinHeight * 0.34;
  const headY = cy - pinHeight * 0.52;

  // Soft ground shadow ellipse
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + pinHeight * 0.04, r * 0.65, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Red teardrop body
  ctx.fillStyle = '#EA4335';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.5, pinHeight * 0.048);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.bezierCurveTo(
    cx - r * 1.12,
    cy - pinHeight * 0.32,
    cx - r * 1.18,
    headY - r * 0.35,
    cx,
    headY - r
  );
  ctx.bezierCurveTo(
    cx + r * 1.18,
    headY - r * 0.35,
    cx + r * 1.12,
    cy - pinHeight * 0.32,
    cx,
    cy
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner dark crimson hole
  ctx.fillStyle = '#7F1D1D';
  ctx.beginPath();
  ctx.arc(cx, headY, r * 0.38, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draw crisp Indonesian red-white flag icon (canvas vector, crisp on all OS)
 */
function drawIndonesiaFlag(ctx, x, y, w, h) {
  ctx.save();
  const r = Math.max(1.5, h * 0.14);
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.fillStyle = '#E11D48';
  ctx.fillRect(x, y, w, h / 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y + h / 2, w, h / 2);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1, h * 0.06);
  roundRectPath(ctx, x, y, w, h, r);
  ctx.stroke();
  ctx.restore();
}

/**
 * Slippy map coordinate math for Mini-Map tile stitcher
 */
function latLonToTileFloat(lat, lon, zoom) {
  const n = Math.pow(2, zoom);
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { x, y };
}

function loadCorsTile(url, fallbackUrl = null) {
  if (tileCache.has(url)) return tileCache.get(url);
  const fetchOne = (targetUrl) =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => resolve(null), 4000);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = targetUrl;
    });

  const promise = fetchOne(url).then(async (img) => {
    if (img) return img;
    if (fallbackUrl) {
      const fb = await fetchOne(fallbackUrl);
      if (fb) return fb;
    }
    tileCache.delete(url); // Do not cache transient failures permanently
    return null;
  });

  tileCache.set(url, promise);
  return promise;
}

/**
 * Render a crisp square Mini-Map centered on (lat, lon) onto an offscreen canvas.
 * Falls back gracefully to a vector geospatial grid if offline/CORS fails.
 */
async function buildMiniMapCanvas(lat, lon, sizePx, style = 'street') {
  const s = Math.max(64, Math.round(sizePx));
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');

  // Vector fallback background
  ctx.fillStyle = '#dbeafe';
  ctx.fillRect(0, 0, s, s);

  let drewTiles = false;
  if (isValidLatLon(lat, lon)) {
    const zoom = 15;
    const { x: fx, y: fy } = latLonToTileFloat(lat, lon, zoom);
    const tx = Math.floor(fx);
    const ty = Math.floor(fy);
    const fracX = fx - tx;
    const fracY = fy - ty;

    // Fetch 3x3 or 2x2 neighborhood around center
    const offsets = [-1, 0, 1];
    const jobs = [];
    for (const dx of offsets) {
      for (const dy of offsets) {
        const nx = tx + dx;
        const ny = ty + dy;
        const isSat = style === 'satellite';
        const url = isSat
          ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ny}/${nx}`
          : `https://tile.openstreetmap.org/${zoom}/${nx}/${ny}.png`;
        const fallbackUrl = isSat
          ? null
          : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ny}/${nx}`;
        jobs.push({ dx, dy, promise: loadCorsTile(url, fallbackUrl) });
      }
    }

    const loaded = await Promise.all(jobs.map(async (j) => ({ ...j, img: await j.promise })));
    const tileSize = Math.max(128, Math.round(s * 0.9));
    const centerDrawX = s / 2 - fracX * tileSize;
    const centerDrawY = s / 2 - fracY * tileSize;

    for (const item of loaded) {
      if (item.img) {
        ctx.drawImage(
          item.img,
          centerDrawX + item.dx * tileSize,
          centerDrawY + item.dy * tileSize,
          tileSize,
          tileSize
        );
        drewTiles = true;
      }
    }
  }

  if (!drewTiles) {
    // Crisp vector geospatial grid fallback (never taints canvas)
    const bg = ctx.createLinearGradient(0, 0, s, s);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#1e3a5f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = Math.max(1, s * 0.008);
    const step = s / 5;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, s);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(s, i * step);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.28, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Draw iconic GPS Map Camera Red Teardrop Pin at center
  const cx = s / 2;
  const cy = s / 2;
  drawRedTeardropPin(ctx, cx, cy, s * 0.32);

  // Subtle bottom-left map label ("Satelit" / "Maps") like GPS Map Camera
  const lblFont = Math.max(9, Math.round(s * 0.088));
  ctx.save();
  ctx.font = `700 ${lblFont}px Inter, sans-serif`;
  const lblTxt = style === 'satellite' ? 'Satelit' : 'Maps';
  const tw = ctx.measureText(lblTxt).width;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.56)';
  roundRectPath(ctx, 5, s - lblFont - 10, tw + 10, lblFont + 6, 4);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(lblTxt, 10, s - lblFont / 2 - 6.5);
  ctx.restore();

  return c;
}

/**
 * Draw crisp graphic compass dial (used in Telemetry Pro)
 */
function drawCompassGraphic(ctx, cx, cy, radius, azimuthDeg) {
  ctx.save();

  // Outer dial
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.lineWidth = Math.max(1.5, radius * 0.045);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Ticks
  for (let i = 0; i < 36; i++) {
    const angle = (i * 10 * Math.PI) / 180;
    const isMajor = i % 9 === 0;
    const inner = radius * (isMajor ? 0.78 : 0.88);
    const outer = radius * 0.95;
    ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.85)' : 'rgba(148,163,184,0.45)';
    ctx.lineWidth = Math.max(1, radius * (isMajor ? 0.04 : 0.02));
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(angle) * inner, cy - Math.cos(angle) * inner);
    ctx.lineTo(cx + Math.sin(angle) * outer, cy - Math.cos(angle) * outer);
    ctx.stroke();
  }

  // Cardinal labels
  ctx.font = `700 ${Math.round(radius * 0.24)}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ef4444';
  ctx.fillText('N', cx, cy - radius * 0.6);
  ctx.fillStyle = 'rgba(248,250,252,0.8)';
  ctx.fillText('S', cx, cy + radius * 0.62);
  ctx.fillText('E', cx + radius * 0.62, cy);
  ctx.fillText('W', cx - radius * 0.62, cy);

  // Rotating needle
  const az = Number.isFinite(Number(azimuthDeg)) ? Number(azimuthDeg) : 0;
  ctx.translate(cx, cy);
  ctx.rotate((az * Math.PI) / 180);

  // North half (red)
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.48);
  ctx.lineTo(radius * 0.12, 0);
  ctx.lineTo(-radius * 0.12, 0);
  ctx.closePath();
  ctx.fill();

  // South half (light)
  ctx.fillStyle = '#cbd5e1';
  ctx.beginPath();
  ctx.moveTo(0, radius * 0.44);
  ctx.lineTo(radius * 0.12, 0);
  ctx.lineTo(-radius * 0.12, 0);
  ctx.closePath();
  ctx.fill();

  // Center pivot
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.09, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Draw default agency emblem if user enabled Logo in Survey Resmi without uploading a custom PNG
 */
function drawDefaultEmblem(ctx, x, y, size) {
  ctx.save();
  const cx = x + size / 2;
  const cy = y + size / 2;
  ctx.fillStyle = 'rgba(2, 132, 199, 0.14)';
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = Math.max(2, size * 0.045);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Globe meridian + pin
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = Math.max(1.5, size * 0.035);
  ctx.beginPath();
  ctx.ellipse(cx, cy, size * 0.2, size * 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.42, cy);
  ctx.lineTo(cx + size * 0.42, cy);
  ctx.stroke();

  ctx.fillStyle = '#0284c7';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Resolve box color theme based on config.theme & config.opacity
 */
function getThemeColors(theme, opacity) {
  const a = Math.max(0, Math.min(1, opacity));
  if (theme === 'light') {
    return {
      bg: `rgba(248, 250, 252, ${a})`,
      border: `rgba(15, 23, 42, ${Math.min(0.2, a * 0.25)})`,
      title: '#0f172a',
      body: '#334155',
      muted: '#475569',
      accentBg: 'rgba(5, 150, 105, 0.14)',
      accentBorder: 'rgba(5, 150, 105, 0.4)',
      accentText: '#047857'
    };
  }
  if (theme === 'outline') {
    return {
      bg: `rgba(15, 23, 42, ${a * 0.32})`,
      border: 'rgba(255, 255, 255, 0.6)',
      title: '#ffffff',
      body: '#f1f5f9',
      muted: '#e2e8f0',
      accentBg: 'rgba(16, 185, 129, 0.28)',
      accentBorder: 'rgba(16, 185, 129, 0.7)',
      accentText: '#ecfdf5'
    };
  }
  // default: dark glass
  return {
    bg: `rgba(15, 23, 42, ${a})`,
    border: 'rgba(255, 255, 255, 0.16)',
    title: '#ffffff',
    body: '#e2e8f0',
    muted: '#cbd5e1',
    accentBg: 'rgba(16, 185, 129, 0.22)',
    accentBorder: 'rgba(52, 211, 153, 0.55)',
    accentText: '#a7f3d0'
  };
}

/**
 * Compute box X/Y from 6-anchor position
 */
function computeAnchorPos(anchor, W, H, boxW, boxH, margin) {
  const isTop = anchor.startsWith('top');
  const y = isTop ? margin : H - boxH - margin;
  let x = margin;
  if (anchor.endsWith('right')) x = W - boxW - margin;
  else if (anchor.endsWith('full')) x = (W - boxW) / 2;
  return { x, y };
}

/**
 * Main Exported Function: Render Photo + Optional Geotag Stamp onto target Canvas
 */
async function renderPhotoToCanvas(canvas, imgSource, meta, stampConfig, options = {}) {
  const { rotation = 0, showOriginal = false, maxDimension = null, logoImage = null } = options;

  const srcW = imgSource.naturalWidth || imgSource.width;
  const srcH = imgSource.naturalHeight || imgSource.height;
  const rot = ((rotation % 360) + 360) % 360;
  const swapped = rot === 90 || rot === 270;

  let outW = swapped ? srcH : srcW;
  let outH = swapped ? srcW : srcH;

  if (maxDimension && Math.max(outW, outH) > maxDimension) {
    const ratio = maxDimension / Math.max(outW, outH);
    outW = Math.round(outW * ratio);
    outH = Math.round(outH * ratio);
  }

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, outW, outH);

  // 1. Draw base photograph with rotation
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rot * Math.PI) / 180);
  if (swapped) {
    ctx.drawImage(imgSource, -outH / 2, -outW / 2, outH, outW);
  } else {
    ctx.drawImage(imgSource, -outW / 2, -outH / 2, outW, outH);
  }
  ctx.restore();

  // If Before/After original view OR stamp toggled OFF, stop here
  if (showOriginal || !stampConfig.enabled) {
    return canvas;
  }

  // 2. Proportional unit scaling so stamps look sharp at any megapixel resolution
  const baseUnit = (Math.min(outW, outH) / 1000) * (stampConfig.scale / 100);
  const margin = Math.round(28 * baseUnit);
  const template = stampConfig.template || 'classic';

  if (template === 'classic') {
    await drawClassicMapBar(ctx, outW, outH, baseUnit, margin, meta, stampConfig, logoImage);
  } else if (template === 'pill') {
    drawMinimalGlassPill(ctx, outW, outH, baseUnit, margin, meta, stampConfig);
  } else if (template === 'survey') {
    await drawSurveyResmi(ctx, outW, outH, baseUnit, margin, meta, stampConfig, logoImage);
  } else if (template === 'telemetry') {
    drawTelemetryPro(ctx, outW, outH, baseUnit, margin, meta, stampConfig);
  }

  return canvas;
}

/* ==========================================================================
   TEMPLATE 1: GPS Map Camera (Authentic Split Map + Info Card)
   ========================================================================== */
async function drawClassicMapBar(ctx, W, H, u, margin, meta, cfg, logoImage) {
  const isLight = cfg.theme === 'light';
  const isOutline = cfg.theme === 'outline';
  const alpha = Math.max(0.15, Math.min(0.95, cfg.opacity / 100));

  const cardBg = isLight
    ? `rgba(255, 255, 255, ${alpha})`
    : isOutline
    ? `rgba(0, 0, 0, ${alpha * 0.38})`
    : `rgba(12, 16, 22, ${alpha})`;
  const cardBorder = isLight
    ? 'rgba(15, 23, 42, 0.18)'
    : isOutline
    ? 'rgba(255, 255, 255, 0.58)'
    : 'rgba(255, 255, 255, 0.14)';
  const titleColor = isLight ? '#0f172a' : '#ffffff';
  const bodyColor = isLight ? '#1e293b' : '#f1f5f9';
  const subColor = isLight ? '#475569' : '#cbd5e1';

  const isFull = cfg.position.endsWith('full');
  const totalW = isFull ? W - margin * 2 : Math.min(W - margin * 2, Math.round(W * 0.8));
  const gap = Math.round(12 * u);
  const padX = Math.round(20 * u);
  const padY = Math.round(15 * u);
  const radius = Math.round(11 * u);

  // Typography scale matching GPS Map Camera proportions
  const titleFont = Math.round(29 * u);
  const addrFont = Math.round(18.5 * u);
  const coordFont = Math.round(19.5 * u);
  const dateFont = Math.round(18 * u);
  const metaFont = Math.round(16 * u);

  // Determine square Mini-Map width (left split box)
  const miniMapSize = cfg.showMiniMap ? Math.min(Math.round(totalW * 0.25), Math.round(215 * u)) : 0;
  const infoW = cfg.showMiniMap ? totalW - miniMapSize - gap : totalW;

  // Check if Logo is uploaded
  const hasLogo = cfg.showProject && Boolean(logoImage);
  const logoSize = hasLogo ? Math.round(52 * u) : 0;
  const maxTextW = infoW - padX * 2 - (hasLogo ? logoSize + Math.round(12 * u) : 0);

  // Prepare Title (add ", Indonesia" feel if Indonesian location & not already ending with Indonesia)
  let titleText =
    cfg.showAddress && meta.locationTitle
      ? meta.locationTitle
      : cfg.showProject && meta.projectTitle
      ? meta.projectTitle
      : 'Lokasi Geotag';
  const isIndonesianCoords =
    isValidLatLon(meta.lat, meta.lon) &&
    meta.lat >= -11.5 &&
    meta.lat <= 6.5 &&
    meta.lon >= 94.5 &&
    meta.lon <= 141.5;
  if (
    cfg.showAddress &&
    meta.locationTitle &&
    isIndonesianCoords &&
    !/indonesia/i.test(titleText)
  ) {
    titleText = `${titleText}, Indonesia`;
  }

  // Word-wrap address into up to 2 crisp lines
  ctx.font = `400 ${addrFont}px Inter, Roboto, sans-serif`;
  const addrLines =
    cfg.showAddress && meta.address ? wrapTextLines(ctx, meta.address, maxTextW, 2) : [];

  // Authentic GPS Map Camera coordinate line
  let coordLine = '';
  if (cfg.showCoord) {
    if (isValidLatLon(meta.lat, meta.lon)) {
      if (cfg.coordFormat === 'dd') {
        coordLine = `Lat ${meta.lat.toFixed(6)}°   Long ${meta.lon.toFixed(6)}°`;
      } else if (cfg.coordFormat === 'dms') {
        coordLine = `GPS ${formatDMS(meta.lat, meta.lon)}`;
      } else {
        const utm = latLonToUtm(meta.lat, meta.lon);
        coordLine = utm ? `UTM ${utm.formatted}` : `Lat ${meta.lat.toFixed(6)}°   Long ${meta.lon.toFixed(6)}°`;
      }
    } else {
      coordLine = 'Lat --   Long --';
    }
  }

  // Authentic GPS Map Camera Date/Time line with Day + GMT offset
  const dateLine = cfg.showDateTime ? formatGpsCameraDateTime(meta.dateTime, meta.timezone) : '';

  // Telemetry & Note/Project extra line
  const extraParts = [];
  if (cfg.showTelemetry && meta.altitude !== null && meta.altitude !== '') {
    extraParts.push(`Elevasi ${meta.altitude} m`);
  }
  if (cfg.showTelemetry && meta.azimuth !== null && meta.azimuth !== '') {
    const c = azimuthToCardinal(meta.azimuth);
    extraParts.push(`Kompas ${Math.round(meta.azimuth)}° ${c.short}`);
  }
  if (cfg.showTelemetry && meta.accuracy !== null && meta.accuracy !== '') {
    extraParts.push(`Akurasi ±${meta.accuracy} m`);
  }
  const telemetryLine = extraParts.join('  ·  ');

  const noteParts = [];
  if (cfg.showProject && meta.projectTitle) noteParts.push(meta.projectTitle);
  if (cfg.showProject && meta.surveyor) noteParts.push(meta.surveyor);
  if (cfg.showProject && meta.notes) noteParts.push(meta.notes);
  const noteLine = noteParts.join('  |  ');

  // Calculate exact content height so Mini-Map & Info Card match height cleanly
  let textH = titleFont * 1.28;
  if (addrLines.length > 0) textH += addrLines.length * (addrFont * 1.32) + Math.round(4 * u);
  if (coordLine) textH += coordFont * 1.42;
  if (dateLine) textH += dateFont * 1.38;
  if (telemetryLine) textH += metaFont * 1.38;
  if (noteLine) textH += metaFont * 1.35;

  const boxH = Math.max(miniMapSize, Math.round(textH + padY * 2));
  const actualMapSize = cfg.showMiniMap ? boxH : 0;
  const finalInfoW = cfg.showMiniMap ? totalW - actualMapSize - gap : totalW;

  const { x: startX, y: startY } = computeAnchorPos(cfg.position, W, H, totalW, boxH, margin);

  // 1. Draw Left Square Mini-Map Card (separate box with subtle gap, signature GPS Map Camera)
  if (cfg.showMiniMap) {
    const mmStyle = cfg.miniMapStyle || 'satellite';
    const mmCanvas = await buildMiniMapCanvas(meta.lat, meta.lon, actualMapSize, mmStyle);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = Math.round(16 * u);
    ctx.shadowOffsetY = Math.round(4 * u);
    roundRectPath(ctx, startX, startY, actualMapSize, actualMapSize, radius);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, startX, startY, actualMapSize, actualMapSize, radius);
    ctx.clip();
    ctx.drawImage(mmCanvas, startX, startY, actualMapSize, actualMapSize);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = Math.max(1.5, 1.8 * u);
    roundRectPath(ctx, startX, startY, actualMapSize, actualMapSize, radius);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Draw Right Main Dark Translucent Info Panel
  const infoX = cfg.showMiniMap ? startX + actualMapSize + gap : startX;
  const infoY = startY;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.36)';
  ctx.shadowBlur = Math.round(18 * u);
  ctx.shadowOffsetY = Math.round(4 * u);
  ctx.fillStyle = cardBg;
  roundRectPath(ctx, infoX, infoY, finalInfoW, boxH, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = cardBorder;
  ctx.lineWidth = Math.max(1.2, 1.5 * u);
  roundRectPath(ctx, infoX, infoY, finalInfoW, boxH, radius);
  ctx.stroke();
  ctx.restore();

  // 3. Signature Top-Right Floating Pill Tab ("GPS Map Camera" style badge)
  const badgeFont = Math.round(13.5 * u);
  const badgeLabel = 'GPS Map Camera';
  ctx.font = `700 ${badgeFont}px Inter, sans-serif`;
  const badgeIconW = Math.round(16 * u);
  const badgeW = ctx.measureText(badgeLabel).width + badgeIconW + Math.round(22 * u);
  const badgeH = Math.round(26 * u);
  const badgeX = infoX + finalInfoW - badgeW - Math.round(10 * u);
  const badgeY = infoY - Math.round(badgeH * 0.56);

  ctx.save();
  ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.88)' : 'rgba(12, 16, 22, 0.88)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = Math.max(1, 1.2 * u);
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, Math.round(6 * u));
  ctx.fill();
  ctx.stroke();

  // Tiny red camera-pin icon inside badge
  const bPinX = badgeX + Math.round(12 * u);
  const bPinY = badgeY + badgeH / 2;
  ctx.fillStyle = '#EA4335';
  ctx.beginPath();
  ctx.arc(bPinX, bPinY, Math.round(4.8 * u), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(bPinX, bPinY, Math.round(1.9 * u), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeLabel, badgeX + badgeIconW + Math.round(8 * u), badgeY + badgeH / 2 + 0.5);
  ctx.restore();

  // 4. Render Text Lines inside Right Info Box
  const textX = infoX + padX;
  const innerMaxW = finalInfoW - padX * 2 - (hasLogo ? logoSize + Math.round(14 * u) : 0);
  let curY = infoY + Math.round((boxH - textH) / 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Subtle shadow for crisp legibility on transparent backgrounds
  ctx.save();
  if (!isLight) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.round(4 * u);
  }

  // Line 1: Bold City, Province, Country + Indonesian Flag
  ctx.font = `700 ${titleFont}px "Plus Jakarta Sans", Inter, Roboto, sans-serif`;
  ctx.fillStyle = titleColor;
  const flagW = isIndonesianCoords ? Math.round(titleFont * 1.1) : 0;
  const flagH = isIndonesianCoords ? Math.round(titleFont * 0.72) : 0;
  const flagGap = isIndonesianCoords ? Math.round(10 * u) : 0;
  const fittedTitle = fitText(ctx, titleText, innerMaxW - flagW - flagGap);
  ctx.fillText(fittedTitle, textX, curY);

  if (isIndonesianCoords) {
    const titleTw = ctx.measureText(fittedTitle).width;
    drawIndonesiaFlag(
      ctx,
      textX + titleTw + flagGap,
      curY + Math.round((titleFont - flagH) * 0.45),
      flagW,
      flagH
    );
  }
  curY += titleFont * 1.28;

  // Line 2-3: Wrapped Full Address
  if (addrLines.length > 0) {
    ctx.font = `400 ${addrFont}px Inter, Roboto, sans-serif`;
    ctx.fillStyle = bodyColor;
    const rewrapped = wrapTextLines(ctx, meta.address, innerMaxW, 2);
    for (const line of rewrapped) {
      ctx.fillText(line, textX, curY);
      curY += addrFont * 1.32;
    }
    curY += Math.round(4 * u);
  }

  // Line 4: Lat & Long Coordinates
  if (coordLine) {
    ctx.font = `600 ${coordFont}px Inter, Roboto, sans-serif`;
    ctx.fillStyle = titleColor;
    ctx.fillText(fitText(ctx, coordLine, innerMaxW), textX, curY);
    curY += coordFont * 1.42;
  }

  // Line 5: Date, Day, Time & GMT Offset
  if (dateLine) {
    ctx.font = `500 ${dateFont}px Inter, Roboto, sans-serif`;
    ctx.fillStyle = bodyColor;
    ctx.fillText(fitText(ctx, dateLine, innerMaxW), textX, curY);
    curY += dateFont * 1.38;
  }

  // Line 6: Telemetry (Elevation, Compass, Accuracy)
  if (telemetryLine) {
    ctx.font = `500 ${metaFont}px "JetBrains Mono", Inter, sans-serif`;
    ctx.fillStyle = subColor;
    ctx.fillText(fitText(ctx, telemetryLine, innerMaxW), textX, curY);
    curY += metaFont * 1.38;
  }

  // Line 7: Project / Surveyor / Notes
  if (noteLine) {
    ctx.font = `600 ${metaFont}px Inter, sans-serif`;
    ctx.fillStyle = isLight ? '#0369a1' : '#38bdf8';
    ctx.fillText(fitText(ctx, noteLine, innerMaxW), textX, curY);
  }

  ctx.restore();

  // Optional Uploaded Agency Logo (right corner inside info box)
  if (hasLogo) {
    const lx = infoX + finalInfoW - padX - logoSize;
    const ly = infoY + Math.round(padY + 6 * u);
    ctx.save();
    roundRectPath(ctx, lx, ly, logoSize, logoSize, Math.round(8 * u));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImage, lx + 4, ly + 4, logoSize - 8, logoSize - 8);
    ctx.restore();
  }
}

/* ==========================================================================
   TEMPLATE 2: Minimal Glass Pill
   ========================================================================== */
function drawMinimalGlassPill(ctx, W, H, u, margin, meta, cfg) {
  const colors = getThemeColors(cfg.theme, cfg.opacity / 100);
  const padX = Math.round(22 * u);
  const padY = Math.round(14 * u);
  const primaryFont = Math.round(21 * u);
  const subFont = Math.round(15.5 * u);

  const line1 = cfg.showCoord
    ? formatCoordByMode(meta.lat, meta.lon, cfg.coordFormat)
    : meta.locationTitle || 'Geotag Aktif';

  const subParts = [];
  if (cfg.showAddress && meta.locationTitle && cfg.showCoord) subParts.push(meta.locationTitle);
  if (cfg.showTelemetry && meta.altitude !== null && meta.altitude !== '')
    subParts.push(`▲ ${meta.altitude}m`);
  if (cfg.showTelemetry && meta.azimuth !== null && meta.azimuth !== '') {
    const c = azimuthToCardinal(meta.azimuth);
    subParts.push(`${Math.round(meta.azimuth)}° ${c.short}`);
  }
  if (cfg.showDateTime) subParts.push(formatDisplayDateTime(meta.dateTime, meta.timezone));
  const line2 = subParts.join(' · ');

  ctx.font = `700 ${primaryFont}px "JetBrains Mono", Inter, sans-serif`;
  const w1 = ctx.measureText(line1).width;
  ctx.font = `500 ${subFont}px Inter, sans-serif`;
  const w2 = line2 ? ctx.measureText(line2).width : 0;

  const pinBlock = Math.round(34 * u);
  const maxAllowed = W - margin * 2;
  const boxW = Math.min(maxAllowed, Math.max(w1, w2) + pinBlock + padX * 2);
  const boxH = line2 ? Math.round(padY * 2 + primaryFont * 1.25 + subFont * 1.35) : Math.round(padY * 2 + primaryFont * 1.2);

  const anchor = cfg.position.endsWith('full')
    ? cfg.position.startsWith('top')
      ? 'top-left'
      : 'bottom-left'
    : cfg.position;
  const { x, y } = computeAnchorPos(anchor, W, H, boxW, boxH, margin);

  // Pill background
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.32)';
  ctx.shadowBlur = Math.round(20 * u);
  ctx.fillStyle = colors.bg;
  roundRectPath(ctx, x, y, boxW, boxH, Math.min(boxH / 2, Math.round(28 * u)));
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = Math.max(1.5, 1.6 * u);
  ctx.stroke();
  ctx.restore();

  // Glowing pin circle
  const pinX = x + padX + Math.round(10 * u);
  const pinY = y + boxH / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
  ctx.beginPath();
  ctx.arc(pinX, pinY, Math.round(14 * u), 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0284c7';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, 2 * u);
  ctx.beginPath();
  ctx.arc(pinX, pinY, Math.round(7.5 * u), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  const textX = x + padX + pinBlock;
  const maxTextW = x + boxW - padX - textX;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.font = `700 ${primaryFont}px "JetBrains Mono", Inter, sans-serif`;
  ctx.fillStyle = colors.title;
  ctx.fillText(fitText(ctx, line1, maxTextW), textX, y + padY);

  if (line2) {
    ctx.font = `500 ${subFont}px Inter, sans-serif`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(fitText(ctx, line2, maxTextW), textX, y + padY + primaryFont * 1.28);
  }
}

/* ==========================================================================
   TEMPLATE 3: Survey Resmi (Institutional Documentation Bar)
   ========================================================================== */
async function drawSurveyResmi(ctx, W, H, u, margin, meta, cfg, logoImage) {
  const isDark = cfg.theme === 'dark';
  const a = Math.max(0.65, Math.min(1, cfg.opacity / 100));
  const bg = isDark ? `rgba(15, 23, 42, ${a})` : `rgba(248, 250, 252, ${a})`;
  const titleCol = isDark ? '#f8fafc' : '#0f172a';
  const bodyCol = isDark ? '#cbd5e1' : '#334155';
  const mutedCol = isDark ? '#94a3b8' : '#475569';

  const pad = Math.round(18 * u);
  const boxW = W - margin * 2;
  const accentStrip = Math.round(8 * u);

  const headSize = Math.round(23 * u);
  const monoSize = Math.round(16.5 * u);
  const subSize = Math.round(15.5 * u);

  const boxH = Math.round(138 * u);
  const isTop = cfg.position.startsWith('top');
  const x = margin;
  const y = isTop ? margin : H - boxH - margin;
  const radius = Math.round(12 * u);

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.32)';
  ctx.shadowBlur = Math.round(22 * u);
  ctx.fillStyle = bg;
  roundRectPath(ctx, x, y, boxW, boxH, radius);
  ctx.fill();
  ctx.restore();

  // Left official ocean-blue + emerald accent bar
  ctx.save();
  roundRectPath(ctx, x, y, boxW, boxH, radius);
  ctx.clip();
  const barGrad = ctx.createLinearGradient(x, y, x, y + boxH);
  barGrad.addColorStop(0, '#0284c7');
  barGrad.addColorStop(1, '#059669');
  ctx.fillStyle = barGrad;
  ctx.fillRect(x, y, accentStrip, boxH);
  ctx.restore();

  let leftX = x + accentStrip + pad;

  // Logo / Official Emblem on left
  const logoSize = Math.round(88 * u);
  if (cfg.showProject) {
    const ly = y + (boxH - logoSize) / 2;
    if (logoImage) {
      ctx.save();
      roundRectPath(ctx, leftX, ly, logoSize, logoSize, Math.round(10 * u));
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.clip();
      ctx.drawImage(logoImage, leftX + 4, ly + 4, logoSize - 8, logoSize - 8);
      ctx.restore();
    } else {
      drawDefaultEmblem(ctx, leftX, ly, logoSize);
    }
    leftX += logoSize + Math.round(18 * u);
  }

  // Mini-Map on right side
  let rightLimit = x + boxW - pad;
  if (cfg.showMiniMap) {
    const mmSize = Math.round(102 * u);
    const mmX = x + boxW - pad - mmSize;
    const mmY = y + (boxH - mmSize) / 2;
    const mmCanvas = await buildMiniMapCanvas(meta.lat, meta.lon, mmSize, cfg.miniMapStyle || 'satellite');
    ctx.save();
    roundRectPath(ctx, mmX, mmY, mmSize, mmSize, Math.round(10 * u));
    ctx.clip();
    ctx.drawImage(mmCanvas, mmX, mmY, mmSize, mmSize);
    ctx.restore();
    rightLimit = mmX - Math.round(18 * u);
  }

  const maxW = rightLimit - leftX;
  let cy = y + Math.round(16 * u);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Line 1: Official Project Title (or Location Title)
  const headerText = (meta.projectTitle || meta.locationTitle || 'DOKUMENTASI LAPANGAN').toUpperCase();
  ctx.font = `800 ${headSize}px "Plus Jakarta Sans", Inter, sans-serif`;
  ctx.fillStyle = titleCol;
  ctx.fillText(fitText(ctx, headerText, maxW), leftX, cy);
  cy += headSize * 1.28;

  // Line 2: UTM + DD Coordinates
  if (cfg.showCoord && isValidLatLon(meta.lat, meta.lon)) {
    const utm = latLonToUtm(meta.lat, meta.lon);
    const coordStr = utm
      ? `UTM: ${utm.formatted}   |   DD: ${formatDD(meta.lat, meta.lon, 6)}`
      : `GPS: ${formatDD(meta.lat, meta.lon, 6)}`;
    ctx.font = `600 ${monoSize}px "JetBrains Mono", Consolas, monospace`;
    ctx.fillStyle = isDark ? '#38bdf8' : '#0369a1';
    ctx.fillText(fitText(ctx, coordStr, maxW), leftX, cy);
    cy += monoSize * 1.38;
  }

  // Line 3: Location + DateTime + Telemetry
  const row3 = [];
  if (cfg.showAddress && (meta.address || meta.locationTitle)) {
    row3.push(meta.locationTitle || meta.address);
  }
  if (cfg.showDateTime) row3.push(formatDisplayDateTime(meta.dateTime, meta.timezone));
  if (cfg.showTelemetry && meta.altitude !== null && meta.altitude !== '')
    row3.push(`Elev: ${meta.altitude} mdpl`);
  if (cfg.showTelemetry && meta.azimuth !== null && meta.azimuth !== '') {
    const c = azimuthToCardinal(meta.azimuth);
    row3.push(`Az: ${Math.round(meta.azimuth)}° ${c.short}`);
  }
  ctx.font = `500 ${subSize}px Inter, sans-serif`;
  ctx.fillStyle = bodyCol;
  ctx.fillText(fitText(ctx, row3.join('  ·  '), maxW), leftX, cy);
  cy += subSize * 1.38;

  // Line 4: Surveyor & Field Notes
  const row4 = [];
  if (meta.surveyor) row4.push(`SURVEYOR: ${meta.surveyor}`);
  if (meta.notes) row4.push(`CATATAN: ${meta.notes}`);
  if (row4.length > 0) {
    ctx.font = `600 ${Math.round(subSize * 0.92)}px Inter, sans-serif`;
    ctx.fillStyle = mutedCol;
    ctx.fillText(fitText(ctx, row4.join('   ·   '), maxW), leftX, cy);
  }
}

/* ==========================================================================
   TEMPLATE 4: Telemetry Pro (Geospatial HUD + Graphic Compass)
   ========================================================================== */
function drawTelemetryPro(ctx, W, H, u, margin, meta, cfg) {
  const a = Math.max(0.35, Math.min(0.92, cfg.opacity / 100));
  const bg = `rgba(15, 23, 42, ${a})`;
  const border = 'rgba(56, 189, 248, 0.45)';
  const fontMono = Math.round(17 * u);
  const fontSmall = Math.round(14.5 * u);

  // Subtle corner framing brackets
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = Math.max(1.5, 2 * u);
  const br = Math.round(28 * u);
  const m = Math.round(margin * 0.75);
  // Top-left bracket
  ctx.beginPath();
  ctx.moveTo(m, m + br);
  ctx.lineTo(m, m);
  ctx.lineTo(m + br, m);
  ctx.stroke();
  // Top-right bracket
  ctx.beginPath();
  ctx.moveTo(W - m - br, m);
  ctx.lineTo(W - m, m);
  ctx.lineTo(W - m, m + br);
  ctx.stroke();
  ctx.restore();

  // Top-Right Telemetry HUD Badges
  if (cfg.showTelemetry) {
    const hudLines = [];
    if (meta.azimuth !== null && meta.azimuth !== '') {
      const c = azimuthToCardinal(meta.azimuth);
      hudLines.push(`HEADING: ${Math.round(meta.azimuth)}° ${c.short}`);
    }
    if (meta.altitude !== null && meta.altitude !== '') {
      hudLines.push(`ELEVATION: ${meta.altitude} m`);
    }
    const accTxt = meta.accuracy ? `ACC: ±${meta.accuracy}m` : 'WGS84';
    hudLines.push(`GPS: ${isValidLatLon(meta.lat, meta.lon) ? '3D FIX' : 'NO FIX'} · ${accTxt}`);

    let topY = margin;
    ctx.font = `700 ${fontSmall}px "JetBrains Mono", Consolas, monospace`;
    hudLines.forEach((line) => {
      const tw = ctx.measureText(line).width;
      const bw = tw + Math.round(24 * u);
      const bh = Math.round(30 * u);
      const bx = W - margin - bw;

      ctx.save();
      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = Math.max(1, 1.3 * u);
      roundRectPath(ctx, bx, topY, bw, bh, Math.round(7 * u));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#e0f2fe';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(line, bx + bw / 2, topY + bh / 2 + 0.5);
      ctx.restore();

      topY += bh + Math.round(7 * u);
    });
  }

  // Bottom-Left Graphic Compass Rose
  if (cfg.showTelemetry) {
    const compR = Math.round(56 * u);
    drawCompassGraphic(ctx, margin + compR, H - margin - compR, compR, meta.azimuth ?? 0);
  }

  // Bottom-Right Technical Data Block
  const dataLines = [];
  if (cfg.showCoord) {
    dataLines.push(`POS : ${formatCoordByMode(meta.lat, meta.lon, cfg.coordFormat)}`);
    if (cfg.coordFormat !== 'utm' && isValidLatLon(meta.lat, meta.lon)) {
      const utm = latLonToUtm(meta.lat, meta.lon);
      if (utm) dataLines.push(`UTM : ${utm.formatted}`);
    }
  }
  if (cfg.showAddress && meta.locationTitle) {
    dataLines.push(`LOC : ${meta.locationTitle}`);
  }
  if (cfg.showDateTime) {
    dataLines.push(`TIME: ${formatDisplayDateTime(meta.dateTime, meta.timezone)}`);
  }

  if (dataLines.length > 0) {
    ctx.font = `600 ${fontMono}px "JetBrains Mono", Consolas, monospace`;
    const maxLineW = Math.min(
      W * 0.62,
      Math.max(...dataLines.map((l) => ctx.measureText(l).width))
    );
    const padX = Math.round(18 * u);
    const padY = Math.round(14 * u);
    const lineH = Math.round(fontMono * 1.42);
    const bw = maxLineW + padX * 2;
    const bh = dataLines.length * lineH + padY * 2;
    const bx = W - margin - bw;
    const by = H - margin - bh;

    ctx.save();
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(1.2, 1.5 * u);
    roundRectPath(ctx, bx, by, bw, bh, Math.round(10 * u));
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    dataLines.forEach((line, idx) => {
      ctx.fillStyle = idx === 0 ? '#34d399' : '#f8fafc';
      ctx.fillText(fitText(ctx, line, maxLineW), bx + padX, by + padY + idx * lineH);
    });
    ctx.restore();
  }
}

  GT.stamp = {
    renderPhotoToCanvas
  };
})(window.GeoTag = window.GeoTag || {});
