export const DEFAULT_CENTER = [30.1575, 71.5249];

export const MAP_CATEGORIES = [
  { name: 'Roads', color: '#936016', icon: 'route', match: /road|pothole|footpath/i },
  { name: 'Sanitation', color: '#287353', icon: 'trash-2', match: /waste|sanitation|garbage|dump/i },
  { name: 'Water', color: '#216da1', icon: 'droplets', match: /water|drain|sewer|flood|manhole/i },
  { name: 'Streetlights', color: '#7450a1', icon: 'lightbulb', match: /light/i },
  { name: 'Other', color: '#59677a', icon: 'map-pin' },
];

const CITIES = [
  ['Karachi', 24.8615, 67.0099], ['Multan', ...DEFAULT_CENTER],
  ['Hyderabad', 25.396, 68.3578], ['Lahore', 31.5204, 74.3587],
  ['Islamabad', 33.6844, 73.0479], ['Rawalpindi', 33.5651, 73.0169],
  ['Faisalabad', 31.4504, 73.135], ['Peshawar', 34.0151, 71.5249],
  ['Quetta', 30.1798, 66.975], ['Sukkur', 27.7244, 68.8228],
];

const CITY_PATTERNS = CITIES.map(([name]) => new RegExp(`\\b${name}\\b`, 'i'));

const STATUS_LABELS = {
  Submitted: 'Received',
  Pending: 'Received',
  'Needs Review': 'Under review',
  'Reopened - Needs Review': 'Under review',
  'Contractor Offer Sent': 'Assignment pending',
  Acknowledged: 'Assigned',
  'In Progress': 'In progress',
  'Evidence Uploaded': 'Verification pending',
};

export const statusLabel = status => STATUS_LABELS[status] || status;
export const reportDate = report => report.created_at || report.reportedAt;
export const mapCategory = value => MAP_CATEGORIES.find(category => category.match?.test(value)) || MAP_CATEGORIES.at(-1);
export const hasCoordinates = ({ coordinates }) => {
  const { lat, lng } = coordinates || {};
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
};

export function reportCity(report) {
  const namedCity = CITIES.find((_, index) => CITY_PATTERNS[index].test(report.location || ''));
  if (namedCity || !hasCoordinates(report)) return namedCity?.[0];
  const { lat, lng } = report.coordinates;
  const nearest = CITIES.map(([name, cityLat, cityLng]) => [name, Math.hypot(lat - cityLat, (lng - cityLng) * Math.cos(lat * Math.PI / 180))])
    .sort((first, second) => first[1] - second[1])[0];
  return nearest[1] < 0.35 ? nearest[0] : undefined;
}

export function cityOptions(reports) {
  const counts = new Map();
  for (const report of reports) {
    if (!hasCoordinates(report)) continue;
    const name = reportCity(report);
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  return CITIES.filter(([name]) => counts.has(name))
    .map(([name, lat, lng]) => ({ name, center: [lat, lng], count: counts.get(name) }))
    .sort((first, second) => second.count - first.count);
}

export function matchesReport(report, { category, severity, status, days, query }) {
  if (category && mapCategory(report.category).name !== category) return false;
  if (severity && report.severity !== severity) return false;
  if (status && statusLabel(report.status) !== status) return false;
  const age = Date.now() - new Date(reportDate(report)).getTime();
  if (days && (!Number.isFinite(age) || age > Number(days) * 86400000)) return false;
  if (!query?.trim()) return true;
  const searchable = [report.id, report.title, report.location, report.category, reportCity(report)].join(' ').toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(word => searchable.includes(word));
}

export function groupMapReports(reports, zoom, project) {
  const groups = new Map();
  for (const report of reports) {
    const { lat, lng } = report.coordinates;
    const { x, y } = project([lat, lng], zoom);
    const key = zoom >= 19 ? `${lat},${lng}` : `${Math.floor(x / 64)},${Math.floor(y / 64)}`;
    if (!groups.has(key)) groups.set(key, { reports: [], lat: 0, lng: 0 });
    const group = groups.get(key);
    group.reports.push(report);
    group.lat += lat;
    group.lng += lng;
  }
  return [...groups.values()].map(group => ({
    reports: group.reports,
    center: [group.lat / group.reports.length, group.lng / group.reports.length],
  }));
}
