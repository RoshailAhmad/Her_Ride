import * as L from '/vendor/leaflet/leaflet-src.esm.js';
const pin = (cls, svg, size, anchor) => L.divIcon({ className: 'pin ' + cls, html: svg, iconSize: size, iconAnchor: anchor });
const DOT = pin('dot', '<i></i>', [22, 22], [11, 11]);
const HEART = pin('heart', '<svg viewBox="0 0 40 46"><path d="M20 45C6 31 2 24 2 15.5a10.5 10.5 0 0 1 18-7.3 10.5 10.5 0 0 1 18 7.3C38 24 34 31 20 45Z"/><circle cx="20" cy="17" r="5"/></svg>', [40, 46], [20, 45]);
const CAR = pin('car', '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="22"/><path d="M12 27l2.6-7.4A3.6 3.6 0 0 1 18 17h12a3.6 3.6 0 0 1 3.4 2.6L36 27v7h-4v-3H16v3h-4z"/></svg>', [48, 48], [24, 24]);

export function createMap(el) {
  const map = L.map(el, { zoomControl: false, attributionControl: true }).setView([33.66, 73.04], 11);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  const layer = L.layerGroup().addTo(map); let car, key = '';
  new ResizeObserver(() => map.invalidateSize()).observe(el);
  return {
    // Fits the view only when the trip changes, so it never fights someone who is panning.
    show({ from, to, car: c, others = [] }) {
      const k = JSON.stringify([from, to, others]);
      if (k !== key) {
        key = k; layer.clearLayers(); car = null; const pts = [];
        if (from) { L.marker(from, { icon: DOT, alt: 'Pickup', keyboard: false }).addTo(layer); pts.push(from); }
        if (to) { L.marker(to, { icon: HEART, alt: 'Drop-off', keyboard: false }).addTo(layer); pts.push(to); }
        if (from && to) { L.polyline([from, to], { color: '#fff', weight: 9, opacity: .9 }).addTo(layer); L.polyline([from, to], { color: '#d81b60', weight: 5, dashArray: '1 11', lineCap: 'round' }).addTo(layer); }
        others.forEach((o) => L.marker(o, { icon: CAR, alt: 'Driver nearby', keyboard: false }).addTo(layer));
        if (c) pts.push(c);
        if (pts.length > 1) map.fitBounds(pts, { padding: Array(2).fill(Math.min(60, el.clientHeight / 9)), maxZoom: 14 }); else if (pts.length) map.setView(pts[0], 14);
      }
      if (c) car ? car.setLatLng(c) : (car = L.marker(c, { icon: CAR, alt: 'Your driver', zIndexOffset: 900, keyboard: false }).addTo(layer));
      else if (car) { car.remove(); car = null; }
    },
    remove: () => map.remove(),
  };
}
