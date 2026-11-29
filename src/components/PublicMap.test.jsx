import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import PublicMap from './PublicMap.jsx';

vi.mock('./MapCanvas.jsx', () => ({
  default: ({ reports, onSelect }) => <div aria-label="Map markers">
    {reports.map(report => <button key={report.id} onClick={() => onSelect(report)}>{report.id}</button>)}
  </div>,
}));

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
});

afterEach(() => vi.unstubAllGlobals());

test('opens a report in context and preserves filtering when details close', () => {
  const report = {
    id: 'CP-TEST', title: 'Broken streetlight', category: 'Street Lighting', severity: 'High',
    coordinates: { lat: 24.86, lng: 67.01 }, location: 'Karachi', status: 'Evidence Uploaded',
    sla_due_at: '2026-12-12T12:00:00Z', timeline: [{ step: 'Evidence Uploaded', done: true }],
  };
  const onTrack = vi.fn();
  const memory = { current: {} };
  render(<PublicMap reports={[report]} dataState="ready" memory={memory} onTrack={onTrack} />);
  const markers = within(screen.getByLabelText('Map markers'));
  fireEvent.click(screen.getByRole('button', { name: 'Roads' }));
  expect(markers.queryByRole('button')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Streetlights' }));
  fireEvent.click(markers.getByRole('button', { name: report.id }));

  const details = within(screen.getByRole('region', { name: 'Selected report' }));
  expect(details.getByRole('heading', { name: report.title })).toBeVisible();
  expect(details.getByText(/Target date/)).toBeVisible();
  fireEvent.click(details.getByRole('button', { name: 'Track this report' }));
  expect(onTrack).toHaveBeenCalledWith(report);
  fireEvent.click(details.getByRole('button', { name: 'Close report details' }));
  expect(screen.getByRole('button', { name: 'Streetlights' })).toHaveAttribute('aria-pressed', 'true');
  expect(memory.current.filters.category).toBe('Streetlights');
});
