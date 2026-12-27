export const RIDE_TYPES = {
  standard: { label: 'Standard', seats: 3, base: 120, perKm: 42 },
  comfort: { label: 'Comfort', seats: 3, base: 180, perKm: 58 },
  family: { label: 'Family', seats: 6, base: 240, perKm: 72 },
};
export function distanceKm(a, b) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// Straight line x 1.3 is a common estimate of road distance.
export function quote(from, to) {
  const km = Math.round(distanceKm(from, to) * 13) / 10;
  const minutes = Math.max(4, Math.round((km / 28) * 60));
  const fares = Object.fromEntries(Object.entries(RIDE_TYPES).map(([k, t]) =>
    [k, { label: t.label, seats: t.seats, fare: Math.round((t.base + t.perKm * km) / 10) * 10 }]));
  return { km, minutes, fares };
}
