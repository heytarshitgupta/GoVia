export const DEMO_LOCATIONS = [
  { id: 'chitkara', name: 'Chitkara University', area: 'Rajpura, Punjab', latitude: 30.5157, longitude: 76.6592 },
  { id: 'sector17', name: 'Chandigarh Sector 17', area: 'City Centre, Chandigarh', latitude: 30.7401, longitude: 76.7826 },
  { id: 'railway', name: 'Chandigarh Railway Station', area: 'Daria, Chandigarh', latitude: 30.7022, longitude: 76.8215 },
  { id: 'elante', name: 'Elante Mall', area: 'Industrial Area, Chandigarh', latitude: 30.7054, longitude: 76.8010 },
  { id: 'airport', name: 'Chandigarh Airport', area: 'Mohali, Punjab', latitude: 30.6735, longitude: 76.7885 },
  { id: 'phase7', name: 'Mohali Phase 7', area: 'SAS Nagar, Mohali', latitude: 30.7206, longitude: 76.7029 },
  { id: 'rajpura', name: 'Rajpura', area: 'Patiala District, Punjab', latitude: 30.4777, longitude: 76.5938 },
];

export const DEFAULT_CENTER = [30.7000, 76.7300];
export const DEFAULT_DRIVER_POSITION = { latitude: 30.7206, longitude: 76.7029 };

export function locationById(id) {
  return DEMO_LOCATIONS.find((location) => location.id === id) || null;
}

export function nearestDemoLocation(latitude, longitude) {
  let best = null;
  let bestDistance = Infinity;
  const toRad = (value) => (value * Math.PI) / 180;
  for (const location of DEMO_LOCATIONS) {
    const dLat = toRad(location.latitude - latitude);
    const dLng = toRad(location.longitude - longitude);
    const h = Math.sin(dLat / 2) ** 2
      + Math.cos(toRad(latitude)) * Math.cos(toRad(location.latitude)) * Math.sin(dLng / 2) ** 2;
    const distance = 2 * 6371 * Math.asin(Math.sqrt(h));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = location;
    }
  }
  return best;
}
