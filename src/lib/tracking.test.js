import { localDateTime, trackingDeadline, trackingStages, trackingTitle } from './tracking.js';

test('keeps archived progress separate from reopened and rejected current states', () => {
  expect(trackingStages('Reopened - Needs Review').map(stage => stage.state)).toEqual(['complete', 'current', 'pending', 'pending', 'pending']);
  expect(trackingStages('Rejected').map(stage => stage.state)).toEqual(['complete', 'stopped', 'pending', 'pending', 'pending']);
  expect(trackingStages('Resolved').every(stage => stage.state === 'complete')).toBe(true);
});

test('reports late active cases and compares resolved cases using the actual completion date', () => {
  const sla_due_at = '2026-11-28T00:00:00+05:00';
  const now = Date.parse('2026-11-28T00:00:01+05:00');
  expect(trackingDeadline({ status: 'In Progress', sla_due_at }, now)).toBe('Overdue');
  expect(trackingDeadline({ status: 'Rejected', sla_due_at }, now)).toBeNull();
  expect(trackingDeadline({ status: 'Resolved', sla_due_at }, now)).toBeNull();
  expect(trackingDeadline({ status: 'Resolved', sla_due_at, resolved_at: '2026-11-27T18:00:00Z' }, now)).toBe('Resolved by target');
  expect(trackingDeadline({ status: 'Resolved', sla_due_at, resolved_at: '2026-11-27T21:00:00Z' }, now)).toBe('Resolved after target');
});

test('uses a concise title and formats equivalent timestamps identically', () => {
  expect(trackingTitle({ title: 'A pothole on the bridge' })).toBe('A pothole on the bridge');
  expect(trackingTitle({ title: 'Other issue reported by citizen', category: 'Water Supply' })).toBe('Water supply issue');
  expect(localDateTime('2026-11-27T19:00:00Z')).toBe(localDateTime('2026-11-28T00:00:00+05:00'));
  expect(localDateTime('invalid')).toBe('');
});
