import L from 'leaflet';

/* ---------- Konfigurasi basemap ---------- */
// CARTO hanya dipakai kalau key terisi (kebijakan CARTO: tanpa key tile diganti watermark total).
// Kosong -> Esri World Street Map (gratis, tanpa key). Sama dengan config.js lama (CARTO_API_KEY kosong).
const CARTO_API_KEY = '';

export function addBasemap(map: L.Map) {
  if (CARTO_API_KEY) {
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?api_key=${encodeURIComponent(CARTO_API_KEY)}`, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: 'abcd', maxZoom: 20,
    }).addTo(map);
  } else {
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ, USGS, NRCAN, Esri Japan, METI, Esri China (Hong Kong), Esri (Thailand), TomTom',
      maxZoom: 19,
    }).addTo(map);
  }
}

