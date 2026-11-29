import { cityOptions, groupMapReports, hasCoordinates, mapCategory, matchesReport } from './map.js';

const pothole = {
  id: 'CP-1', title: 'Large pothole', status: 'Submitted', severity: 'Critical',
  location: 'Karachi', category: 'Road Infrastructure', coordinates: { lat: 24.86, lng: 67.01 },
};
const light = {
  id: 'CP-2', title: 'Broken streetlight', status: 'Assigned', severity: 'Low',
  location: 'Near Nishtar Road', category: 'Street Lighting', coordinates: { lat: 30.158, lng: 71.525 },
};

test('finds supported cities by report location or coordinates', () => {
  expect(cityOptions([pothole, light]).map(city => city.name)).toEqual(['Karachi', 'Multan']);
  expect(hasCoordinates({ coordinates: { lat: null, lng: 67 } })).toBe(false);
});

test('combines citizen filters and uses display labels for backend statuses', () => {
  expect(mapCategory(light.category).name).toBe('Streetlights');
  expect(matchesReport(pothole, { category: 'Roads', severity: 'Critical', query: 'karachi pothole', status: 'Received' })).toBe(true);
  expect(matchesReport(pothole, { status: 'Assigned' })).toBe(false);
  expect(matchesReport(pothole, { days: '7' })).toBe(false);
});

test('clusters at lower zoom and retains same-coordinate reports at maximum zoom', () => {
  const sameLocation = { ...pothole, id: 'CP-3' };
  const slightlyApart = { ...pothole, id: 'CP-4', coordinates: { lat: 24.861, lng: 67.01 } };
  const project = () => ({ x: 100, y: 100 });
  expect(groupMapReports([pothole, sameLocation, slightlyApart], 12, project)[0].reports).toHaveLength(3);
  expect(groupMapReports([pothole, sameLocation, slightlyApart], 19, project).map(group => group.reports.length)).toEqual([2, 1]);
});
