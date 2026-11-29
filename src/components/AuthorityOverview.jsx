import React from 'react';

export default function AuthorityOverview({ stats, onOverdue }) {
  if (!stats) return <p className="uf-panel p-4 text-sm" role="status">Operational metrics are unavailable.</p>;
  const accountability = stats.accountability || {};
  const departments = Object.entries(accountability.department_workload || {}).sort((first, second) => second[1] - first[1]);
  const categories = Object.entries(stats.category_counts || {}).sort((first, second) => second[1] - first[1]);
  const metrics = [
    ['Resolved reports', stats.resolution_rate, '%'],
    ['SLA compliance', accountability.sla_compliance_percent, '%'],
    ['Median response', accountability.median_response_hours, ' h'],
    ['Median resolution', accountability.median_resolution_hours, ' h'],
  ];
  return <section className="uf-authority-overview" aria-labelledby="authority-overview-title">
    <div className="uf-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="authority-overview-title" className="text-base font-bold">Operations overview</h2>
        <button type="button" className="uf-button" onClick={onOverdue}>View overdue cases</button>
      </div>
      <dl className="uf-overview-metrics">
        {metrics.map(([title, value, unit]) => <div key={title}><dt>{title}</dt><dd>{value == null ? 'Unavailable' : `${value.toLocaleString()}${unit}`}</dd></div>)}
      </dl>
    </div>
    <div className="uf-overview-tables">
      {[['Department workload', departments, 'Active cases'], ['Reports by category', categories, 'Reports']].map(([title, rows, unit]) => <section key={title} className="uf-panel p-4 min-w-0">
        <h3 className="text-sm font-bold">{title}</h3>
        {rows.length ? <table>
          <thead><tr><th scope="col">Name</th><th scope="col">{unit}</th></tr></thead>
          <tbody>{rows.map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{value}</td></tr>)}</tbody>
        </table> : <p className="mt-2 text-xs text-slate-400">No records available.</p>}
      </section>)}
    </div>
  </section>;
}
