/**
 * GeoTag Studio — Procedural Sample Survey Photo Generator
 * Generates a realistic high-res coastal infrastructure photograph with embedded
 * real EXIF GPS metadata (Balikpapan, Kalimantan Timur) for instant zero-friction demo.
 */

(function (GT) {
  'use strict';

  const { writeExifToJpegDataUrl } = GT.exif;

function dataUrlToBlob(dataUrl) {
  const [header, base64] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)[1];
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function createSamplePhotoFile(variant = 0) {
  const presets = [
    {
      filename: 'Survei_Pesisir_Balikpapan.jpg',
      lat: -1.23792,
      lon: 116.85294,
      altitude: 18,
      azimuth: 142,
      dateTime: '2026-12-13T14:15',
      locationTitle: 'Balikpapan, Kalimantan Timur',
      address: 'Jl. Jenderal Sudirman, Klandasan Ulu, Kec. Balikpapan Kota, Kalimantan Timur',
      projectTitle: 'Survei Infrastruktur Pesisir',
      surveyor: 'Tim Geospasial Kaltim',
      notes: 'Titik pantau jembatan pesisir — kondisi cerah',
      skyTop: '#2563eb',
      skyBottom: '#bae6fd',
      seaTop: '#0284c7',
      seaBottom: '#0f766e'
    },
    {
      filename: 'Survei_Lahan_Samarinda.jpg',
      lat: -0.494823,
      lon: 117.143615,
      altitude: 27,
      azimuth: 65,
      dateTime: '2026-12-13T10:30',
      locationTitle: 'Samarinda, Kalimantan Timur',
      address: 'Kawasan Tepian Mahakam, Kec. Samarinda Ulu, Kota Samarinda, Kalimantan Timur',
      projectTitle: 'Dokumentasi Batas Lahan',
      surveyor: 'Tim Geospasial Kaltim',
      notes: 'Patok batas sektor utara — akses jalan baik',
      skyTop: '#0ea5e9',
      skyBottom: '#e0f2fe',
      seaTop: '#0369a1',
      seaBottom: '#115e59'
    }
  ];

  const cfg = presets[variant % presets.length];
  const W = 1600;
  const H = 1066;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // 1. Sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.56);
  skyGrad.addColorStop(0, cfg.skyTop);
  skyGrad.addColorStop(0.65, '#60a5fa');
  skyGrad.addColorStop(1, cfg.skyBottom);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, H * 0.56);

  // Soft sunlit cumulus clouds
  const drawCloud = (cx, cy, scale) => {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    const puffs = [
      [0, 0, 70],
      [60, -14, 58],
      [115, 6, 52],
      [-55, 10, 48],
      [30, 18, 60]
    ];
    puffs.forEach(([px, py, r]) => {
      ctx.beginPath();
      ctx.arc(cx + px * scale, cy + py * scale, r * scale, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  };
  drawCloud(280, 180, 1.3);
  drawCloud(960, 140, 1.15);
  drawCloud(1360, 210, 0.9);

  // 2. Distant hills / coastal skyline
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.5);
  ctx.quadraticCurveTo(240, H * 0.39, 520, H * 0.47);
  ctx.quadraticCurveTo(840, H * 0.36, 1180, H * 0.46);
  ctx.quadraticCurveTo(1420, H * 0.41, W, H * 0.48);
  ctx.lineTo(W, H * 0.56);
  ctx.lineTo(0, H * 0.56);
  ctx.closePath();
  ctx.fill();

  // Closer lush green coastline on right
  const hillGrad = ctx.createLinearGradient(0, H * 0.42, 0, H * 0.62);
  hillGrad.addColorStop(0, '#166534');
  hillGrad.addColorStop(1, '#14532d');
  ctx.fillStyle = hillGrad;
  ctx.beginPath();
  ctx.moveTo(640, H * 0.54);
  ctx.quadraticCurveTo(960, H * 0.42, 1320, H * 0.45);
  ctx.quadraticCurveTo(1490, H * 0.47, W, H * 0.51);
  ctx.lineTo(W, H * 0.63);
  ctx.lineTo(640, H * 0.58);
  ctx.closePath();
  ctx.fill();

  // Subtle coastal buildings along shoreline
  ctx.fillStyle = '#e2e8f0';
  for (let i = 0; i < 18; i++) {
    const bx = 760 + i * 44;
    const bh = 14 + ((i * 19) % 28);
    const bw = 20 + ((i * 7) % 14);
    ctx.fillStyle = i % 3 === 0 ? '#f8fafc' : i % 3 === 1 ? '#cbd5e1' : '#e0f2fe';
    ctx.fillRect(bx, H * 0.525 - bh, bw, bh);
  }

  // 3. Bay water
  const seaGrad = ctx.createLinearGradient(0, H * 0.53, 0, H);
  seaGrad.addColorStop(0, cfg.seaTop);
  seaGrad.addColorStop(0.55, cfg.seaBottom);
  seaGrad.addColorStop(1, '#0c4a6e');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(0, H * 0.53, W, H * 0.47);

  // Water shimmer ripples
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 65; i++) {
    const rx = (i * 197) % W;
    const ry = H * 0.56 + ((i * 73) % (H * 0.4));
    const rw = 26 + (i % 5) * 18;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rw, ry);
    ctx.stroke();
  }

  // 4. Perspective Coastal Bridge & Highway (iconic survey foreground)
  // Bridge side concrete deck
  ctx.fillStyle = '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(140, H);
  ctx.lineTo(1060, H * 0.555);
  ctx.lineTo(1165, H * 0.565);
  ctx.lineTo(740, H);
  ctx.closePath();
  ctx.fill();

  // Asphalt roadway
  const roadGrad = ctx.createLinearGradient(420, H, 1110, H * 0.55);
  roadGrad.addColorStop(0, '#334155');
  roadGrad.addColorStop(1, '#475569');
  ctx.fillStyle = roadGrad;
  ctx.beginPath();
  ctx.moveTo(220, H);
  ctx.lineTo(1075, H * 0.558);
  ctx.lineTo(1145, H * 0.563);
  ctx.lineTo(665, H);
  ctx.closePath();
  ctx.fill();

  // Road center dashed yellow line
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 5;
  ctx.setLineDash([28, 22]);
  ctx.beginPath();
  ctx.moveTo(445, H);
  ctx.lineTo(1110, H * 0.56);
  ctx.stroke();
  ctx.setLineDash([]);

  // Bridge concrete pillars into water
  ctx.fillStyle = '#64748b';
  const pillars = [
    [540, 860, 26, 170],
    [710, 760, 20, 140],
    [850, 680, 16, 110],
    [965, 620, 12, 85]
  ];
  pillars.forEach(([px, py, pw, ph]) => {
    ctx.fillRect(px, py, pw, ph);
  });

  // Bridge street lamp posts along right rail
  ctx.strokeStyle = '#e2e8f0';
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const lx = 630 + t * 485;
    const ly = H * 0.96 - t * (H * 0.39);
    const lh = 92 - t * 58;
    ctx.lineWidth = 3.5 - t * 1.8;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx, ly - lh);
    ctx.lineTo(lx - (18 - t * 10), ly - lh);
    ctx.stroke();
  }

  // Left foreground embankment & tropical foliage silhouette
  ctx.fillStyle = '#14532d';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.72);
  ctx.quadraticCurveTo(130, H * 0.66, 260, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  // Subtle photographic vignette for depth
  const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(15, 23, 42, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  // Convert to JPEG & inject real EXIF GPS metadata
  let dataUrl = canvas.toDataURL('image/jpeg', 0.93);
  dataUrl = writeExifToJpegDataUrl(dataUrl, {
    lat: cfg.lat,
    lon: cfg.lon,
    altitude: cfg.altitude,
    azimuth: cfg.azimuth,
    dateTime: cfg.dateTime,
    cameraMake: 'GeoTag DemoCam',
    cameraModel: 'GT-Pro Survey 24MP',
    locationTitle: cfg.locationTitle,
    projectTitle: cfg.projectTitle,
    notes: cfg.notes
  });

  const blob = dataUrlToBlob(dataUrl);
  const file = new File([blob], cfg.filename, { type: 'image/jpeg', lastModified: Date.now() });
  return { file, preset: cfg };
}

  GT.sample = {
    createSamplePhotoFile
  };
})(window.GeoTag = window.GeoTag || {});
