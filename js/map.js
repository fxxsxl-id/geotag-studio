/**
 * GeoTag Studio — Interactive Leaflet Map Picker & Batch Photo Map
 * Supports Street / Satellite / Topo basemaps, draggable glowing pin,
 * accuracy ring, camera azimuth FOV cone, and multi-photo batch markers.
 */

(function (GT) {
  'use strict';

  const { isValidLatLon, formatDD } = GT.geo;

const DEFAULT_CENTER = [-1.23792, 116.85294]; // Balikpapan, Kaltim
const DEFAULT_ZOOM = 14;

function createBaseLayers() {
  const L = window.L;
  return {
    street: L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      crossOrigin: true
    }),
    satellite: L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri',
        crossOrigin: true
      }
    ),
    topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: '&copy; OpenTopoMap (CC-BY-SA)',
      crossOrigin: true
    })
  };
}

function createPinIcon() {
  return window.L.divIcon({
    className: 'geo-pin-divicon',
    html: '<div class="geo-pin-wrapper"><div class="geo-pin-pulse"></div><div class="geo-pin-dot"></div></div>',
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });
}

/**
 * Compute geodesic destination point (used for camera FOV cone on map)
 */
function destinationPoint(lat, lon, bearingDeg, distanceMeters) {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dr = distanceMeters / R;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dr) + Math.cos(lat1) * Math.sin(dr) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dr) * Math.cos(lat1),
      Math.cos(dr) - Math.sin(lat1) * Math.sin(lat2)
    );

  return [(lat2 * 180) / Math.PI, (lon2 * 180) / Math.PI];
}

class EditorMapController {
  constructor(containerId, onCoordinatePick) {
    this.containerId = containerId;
    this.onCoordinatePick = onCoordinatePick;
    this.map = null;
    this.layers = null;
    this.activeLayerKey = 'satellite';
    this.marker = null;
    this.accuracyCircle = null;
    this.fovPolygon = null;
    this.init();
  }

  init() {
    if (!window.L) {
      console.warn('[GeoTag Studio] Leaflet library not loaded.');
      return;
    }
    const el = document.getElementById(this.containerId);
    if (!el) return;

    this.map = window.L.map(el, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      attributionControl: false
    });

    this.layers = createBaseLayers();
    this.layers[this.activeLayerKey].addTo(this.map);

    this.map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      this.setPosition(lat, lng, { pan: false });
      if (this.onCoordinatePick) {
        this.onCoordinatePick(lat, lng, 'map-click');
      }
    });
  }

  setBaseLayer(key) {
    if (!this.map || !this.layers || !this.layers[key]) return;
    if (this.activeLayerKey === key) return;
    this.map.removeLayer(this.layers[this.activeLayerKey]);
    this.layers[key].addTo(this.map);
    this.activeLayerKey = key;
  }

  setPosition(lat, lon, opts = {}) {
    if (!this.map) return;
    const { pan = true, zoom = null, accuracy = null, azimuth = null } = opts;

    if (!isValidLatLon(lat, lon)) {
      this.clearMarker();
      return;
    }

    const latlng = [lat, lon];

    if (!this.marker) {
      this.marker = window.L.marker(latlng, {
        draggable: true,
        icon: createPinIcon()
      }).addTo(this.map);

      this.marker.on('dragend', () => {
        const pos = this.marker.getLatLng();
        this.updateOverlays(pos.lat, pos.lng, this._lastAccuracy, this._lastAzimuth);
        if (this.onCoordinatePick) {
          this.onCoordinatePick(pos.lat, pos.lng, 'pin-drag');
        }
      });
    } else {
      this.marker.setLatLng(latlng);
    }

    this._lastAccuracy = accuracy;
    this._lastAzimuth = azimuth;
    this.updateOverlays(lat, lon, accuracy, azimuth);

    if (pan) {
      const targetZoom = zoom ?? Math.max(this.map.getZoom(), 15);
      this.map.setView(latlng, targetZoom, { animate: true, duration: 0.45 });
    }
  }

  updateOverlays(lat, lon, accuracy, azimuth) {
    if (!this.map || !isValidLatLon(lat, lon)) return;

    // Accuracy ring
    if (this.accuracyCircle) {
      this.map.removeLayer(this.accuracyCircle);
      this.accuracyCircle = null;
    }
    const accNum = Number(accuracy);
    if (accuracy !== null && accuracy !== '' && Number.isFinite(accNum) && accNum > 0) {
      this.accuracyCircle = window.L.circle([lat, lon], {
        radius: Math.min(accNum, 500),
        color: '#10b981',
        weight: 1.5,
        fillColor: '#10b981',
        fillOpacity: 0.14
      }).addTo(this.map);
    }

    // Camera FOV Azimuth Cone
    if (this.fovPolygon) {
      this.map.removeLayer(this.fovPolygon);
      this.fovPolygon = null;
    }
    if (azimuth !== null && azimuth !== '' && Number.isFinite(Number(azimuth))) {
      const az = ((Number(azimuth) % 360) + 360) % 360;
      const dist = 85; // 85m visual cone
      const spread = 24;
      const pts = [[lat, lon]];
      for (let a = az - spread; a <= az + spread; a += 6) {
        pts.push(destinationPoint(lat, lon, a, dist));
      }
      pts.push([lat, lon]);
      this.fovPolygon = window.L.polygon(pts, {
        color: '#38bdf8',
        weight: 1.5,
        fillColor: '#0284c7',
        fillOpacity: 0.24
      }).addTo(this.map);
    }
  }

  clearMarker() {
    if (!this.map) return;
    if (this.marker) {
      this.map.removeLayer(this.marker);
      this.marker = null;
    }
    if (this.accuracyCircle) {
      this.map.removeLayer(this.accuracyCircle);
      this.accuracyCircle = null;
    }
    if (this.fovPolygon) {
      this.map.removeLayer(this.fovPolygon);
      this.fovPolygon = null;
    }
  }

  centerOnMarker() {
    if (!this.map || !this.marker) return;
    this.map.setView(this.marker.getLatLng(), Math.max(this.map.getZoom(), 16), { animate: true });
  }

  invalidateSize() {
    if (this.map) {
      setTimeout(() => this.map.invalidateSize(), 60);
    }
  }
}

class BatchMapController {
  constructor(containerId, onSelectPhoto) {
    this.containerId = containerId;
    this.onSelectPhoto = onSelectPhoto;
    this.map = null;
    this.layers = null;
    this.activeLayerKey = 'satellite';
    this.markerGroup = null;
  }

  ensureInit() {
    if (this.map || !window.L) return;
    const el = document.getElementById(this.containerId);
    if (!el) return;

    this.map = window.L.map(el, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: true
    });

    this.layers = createBaseLayers();
    this.layers[this.activeLayerKey].addTo(this.map);
    this.markerGroup = window.L.featureGroup().addTo(this.map);
  }

  setBaseLayer(key) {
    this.ensureInit();
    if (!this.map || !this.layers || !this.layers[key]) return;
    if (this.activeLayerKey === key) return;
    this.map.removeLayer(this.layers[this.activeLayerKey]);
    this.layers[key].addTo(this.map);
    this.activeLayerKey = key;
  }

  renderPhotos(photos, activeId) {
    this.ensureInit();
    if (!this.map || !this.markerGroup) return;

    this.markerGroup.clearLayers();
    const bounds = [];

    photos.forEach((p, idx) => {
      if (!isValidLatLon(p.meta.lat, p.meta.lon)) return;
      const isActive = p.id === activeId;
      bounds.push([p.meta.lat, p.meta.lon]);

      const icon = window.L.divIcon({
        className: 'batch-photo-marker',
        html: `
          <div style="
            width: 44px; height: 44px; border-radius: 10px;
            border: 3px solid ${isActive ? '#10b981' : '#ffffff'};
            box-shadow: 0 4px 14px rgba(15,23,42,0.45);
            overflow: hidden; background: #0f172a; position: relative;
            transform: ${isActive ? 'scale(1.12)' : 'scale(1)'};
          ">
            <img src="${p.thumbUrl}" style="width:100%;height:100%;object-fit:cover;display:block;" />
            <span style="
              position:absolute; top:2px; left:2px; background:rgba(15,23,42,0.8);
              color:#fff; font-size:9px; font-weight:700; padding:1px 4px; border-radius:4px;
            ">${idx + 1}</span>
          </div>
        `,
        iconSize: [44, 44],
        iconAnchor: [22, 22]
      });

      const marker = window.L.marker([p.meta.lat, p.meta.lon], { icon }).addTo(this.markerGroup);
      marker.bindTooltip(
        `<strong>${escapeHtml(p.name)}</strong><br/>${formatDD(p.meta.lat, p.meta.lon, 5)}`,
        { direction: 'top', offset: [0, -22] }
      );
      marker.on('click', () => {
        if (this.onSelectPhoto) this.onSelectPhoto(p.id);
      });
    });

    if (bounds.length === 1) {
      this.map.setView(bounds[0], 15);
    } else if (bounds.length > 1) {
      this.map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
    }
  }

  invalidateSize() {
    this.ensureInit();
    if (this.map) {
      setTimeout(() => this.map.invalidateSize(), 80);
    }
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

  GT.map = {
    EditorMapController,
    BatchMapController
  };
})(window.GeoTag = window.GeoTag || {});
