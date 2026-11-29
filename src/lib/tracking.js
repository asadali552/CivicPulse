const categories = {
  'Road Infrastructure': 'Road issue',
  'Waste Management': 'Waste issue',
  'Water Supply': 'Water supply issue',
  'Drainage / Sewerage': 'Drainage issue',
  'Street Lighting': 'Street lighting issue',
  'Public Infrastructure': 'Public infrastructure issue',
};

const format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function localDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? format.format(date) : '';
}

export function trackingTitle(report) {
  const title = (report.title || '').trim().replace(/\s+/g, ' ');
  if (title.length <= 64 && title && !/reported by (?:a )?citizen|ready for review|issue reported/i.test(title)) return title;
  return categories[report.category] || 'Civic issue';
}

const statusStages = {
  Submitted: 0,
  Pending: 0,
  'Needs Review': 1,
  'Reopened - Needs Review': 1,
  Assigned: 1,
  Acknowledged: 1,
  'Contractor Offer Sent': 1,
  'In Progress': 2,
  'Resolution Submitted': 3,
  'Evidence Uploaded': 3,
  Verification: 3,
  Resolved: 4,
  Rejected: 1,
};

const stageLabels = ['Report received', 'Review & assignment', 'Work underway', 'Verification', 'Resolved'];

export function trackingStages(status) {
  const index = statusStages[status] ?? -1;
  return stageLabels.map((label, position) => ({
    label,
    state: position < index || (position === index && status === 'Resolved') ? 'complete'
      : position === index ? status === 'Rejected' ? 'stopped' : 'current' : 'pending',
  }));
}

export function trackingDeadline(report, now) {
  const due = Date.parse(report.sla_due_at);
  if (!Number.isFinite(due)) return null;
  if (report.status === 'Resolved') {
    const resolved = Date.parse(report.resolved_at);
    return Number.isFinite(resolved) ? (resolved > due ? 'Resolved after target' : 'Resolved by target') : null;
  }
  if (report.status === 'Rejected' || statusStages[report.status] == null) return null;
  return now > due ? 'Overdue' : 'On track';
}
