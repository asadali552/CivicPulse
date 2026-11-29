import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from './App.jsx';
import { api, upload } from './lib/api.js';

vi.mock('./lib/api.js', () => ({ api: vi.fn(), upload: vi.fn() }));
vi.mock('./components/MapCanvas.jsx', () => ({
  default: () => <div aria-label="Map canvas" />,
}));

const report = {
  complaint_id: 'CP-LIVE', summary: 'Broken streetlight', description: 'Lamp is out at the intersection.',
  category: 'Street Lighting', severity: 'High', status: 'Submitted', data_label: 'Live',
  department: 'Electrical Department', location: { area: 'Karachi', latitude: 24.86, longitude: 67.01 },
  status_history: [{ status: 'Submitted', at: '2026-11-28T10:00:00Z' }],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.stubGlobal('localStorage', { getItem: vi.fn(), setItem: vi.fn() });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  api.mockImplementation(async path => {
    if (path === '/auth/me') throw Object.assign(new Error('Unauthorized'), { status: 401 });
    if (path === '/complaints') return { complaints: [report] };
    if (path === '/geo/cities') return { cities: [] };
    if (path.startsWith('/activity/city-impact')) return { total_reports: 1, resolved_reports: 0, resolution_rate: 0 };
    if (path.startsWith('/activity/resolutions')) return { resolutions: [] };
    if (path.startsWith('/community/posts')) return { posts: [] };
    if (path === '/track/CP-LIVE') return { complaint: report };
    throw new Error(`Unexpected API call: ${path}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('submits an edited report without a photo and opens its tracking record', async () => {
  upload.mockResolvedValue({ ...report, reporter_verification_token: 'test-token' });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Report an issue' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Continue without a photo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Review report' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Add a location and description');
  fireEvent.change(screen.getByLabelText(/Where is the problem/), { target: { value: 'Karachi' } });
  fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: report.description } });
  fireEvent.change(screen.getByLabelText('Issue category'), { target: { value: 'Street Lighting' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review report' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));

  await screen.findByRole('heading', { name: 'Report submitted' });
  const [path, data, options] = upload.mock.calls.at(-1);
  expect(path).toBe('/complaints/with-image');
  expect(data.get('category_hint')).toBe('Street Lighting');
  expect(data.has('image')).toBe(false);
  expect(options.headers['Idempotency-Key']).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Track this report' }));
  expect(screen.getByRole('heading', { name: report.summary })).toBeVisible();
  expect(within(screen.getByRole('main')).getByText('Report received')).toBeVisible();
});

test('moves from the authorized spatial queue into a case workspace', async () => {
  api.mockImplementation(async path => {
    if (path === '/auth/me') return { role: 'admin', account_role: 'administrator', permissions: ['operations:all'], csrf_token: 'test' };
    if (path === '/complaints') return { complaints: [report] };
    if (path === '/dashboard') return { stats: { active_issues: 1 }, insight: 'Review the open case.' };
    if (path === '/operations/queue?include_overview=true') return {
      items: [report], overview: { metrics: {total: 1, active: 1, resolved: 0, review: 1, overdue: 0, proofs: 0, verified: 0}, departments: {} },
    };
    if (path === '/operations/incidents/CP-LIVE') return { complaint: report, contractor_matches: [], offers: [] };
    return {};
  });

  render(<App />);
  await screen.findByRole('heading', { name: 'City operations' });
  fireEvent.click(screen.getByRole('button', { name: 'Open spatial map' }));
  fireEvent.click(await screen.findByRole('button', { name: /Broken streetlight/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Open case workspace' }));
  expect(await screen.findByRole('heading', { name: 'Spatial map' })).toBeVisible();
  expect(await screen.findByRole('dialog', { name: report.summary })).toBeVisible();
  expect(api).toHaveBeenCalledWith('/operations/incidents/CP-LIVE', expect.any(Object));
});

test('shows the authenticated contractor their assigned work and location', async () => {
  api.mockImplementation(async path => {
    if (path === '/auth/me') return { role: 'contractor', account_role: 'contractor', permissions: ['assignments:own'], csrf_token: 'test' };
    if (path === '/complaints') return { complaints: [] };
    if (path === '/offers') return {
      contractor: { name: 'Field Services' },
      offers: [{ offer_id: 'OFF-1', complaint_id: 'CP-LIVE', issue_title: report.summary, status: 'In Progress',
        work_location_area: 'Karachi', work_latitude: 24.861, work_longitude: 67.01, budget_cap: 1000, sla_hours: 24 }],
    };
    return {};
  });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Broken streetlight/ }));
  expect(await screen.findByRole('heading', { name: report.summary })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open work location' })).toHaveAttribute('href', expect.stringContaining('mlat=24.861'));
  expect(screen.getByRole('button', { name: 'Submit completed work for review' })).toBeVisible();
});
