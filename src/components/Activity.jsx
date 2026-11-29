import React, { useId, useState } from 'react';
import Icon from './Icon.jsx';
import { CivicButton, CivicState, StatusPill, EvidencePair } from './CivicUI.jsx';
import { CitySelect, PageFeedback } from './Community.jsx';
import { scopedPath, useCivicResource } from '../lib/useCivicHome.js';
import { useCivicPages } from '../lib/civicParticipation.js';
import { localDateTime, trackingTitle } from '../lib/tracking.js';

const sections = [
  ['impact', 'City impact', 'activity'], ['leaderboard', 'Leaderboard', 'trend'],
  ['resolutions', 'Resolutions', 'circle-check'], ['personal', 'My activity', 'layers'],
];
const savedSections = [['submitted', 'Submitted reports'], ['followed', 'Followed issues'],
  ['saved', 'Saved issues'], ['posts', 'Community posts'], ['comments', 'Comments']];
const numbers = new Intl.NumberFormat();
const percentages = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const months = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const percent = value => Number.isFinite(value) ? `${percentages.format(value)}%` : '—';

function dateWindow(days) {
  if (days === 'all') return {};
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - Number(days) + 1);
  return { start_date: start.toISOString().slice(0, 10), end_date: end.toISOString().slice(0, 10) };
}

function heading(report) {
  return trackingTitle({ ...report, title: report.summary || report.title });
}

function ResolutionCards({ rows, onTrack }) {
  return <div className="activity-resolutions">
    {rows.map(row => <article key={row.complaint_id}>
      <EvidencePair before={row.resolution_evidence?.before_image_url || row.image_url} after={row.resolution_evidence?.after_image_url} />
      <div className="activity-resolution-body">
        <span className="participation-verified"><Icon name="badge-check" />Verified resolution</span>
        <h3>{heading(row)}</h3>
        <p>{[row.location?.area, row.department, localDateTime(row.resolved_at)].filter(Boolean).join(' · ')}</p>
        <button className="participation-link" onClick={() => onTrack(row.complaint_id)}>Track {row.complaint_id} <Icon name="arrow-right" /></button>
      </div>
    </article>)}
  </div>;
}

function ReportTrend({ trends }) {
  const chartId = useId();
  const byMonth = new Map(trends.map(row => [row.month, row]));
  const first = Date.parse(`${trends[0].month}-01T00:00:00Z`);
  const last = Date.parse(`${trends.at(-1).month}-01T00:00:00Z`);
  const filled = [];
  for (const tick = new Date(first); tick <= last; tick.setUTCMonth(tick.getUTCMonth() + 1)) {
    const month = tick.toISOString().slice(0, 7);
    filled.push(byMonth.get(month) || { month, reports: 0, resolutions: 0 });
  }
  const max = Math.max(1, ...filled.flatMap(row => [row.reports, row.resolutions]));
  const step = Math.max(1, Math.ceil(max / 4));
  const points = name => filled.map((row, index) => [filled.length === 1 ? 212 : 28 + index * 368 / (filled.length - 1), 134 - 112 * row[name] / (step * 4)]);
  return <section className="participation-panel activity-trend">
    <div className="activity-chart-heading"><div><h2>Reports trend</h2><p>Reports received and resolutions recorded by month</p></div></div>
    <div className="activity-legend"><span><i />Reports</span><span><i />Resolutions</span></div>
    <svg viewBox="0 0 416 150" role="img" aria-labelledby={chartId}>
      <title id={chartId}>Monthly reports and resolutions. Exact counts are available below.</title>
      <defs><linearGradient id={`${chartId}-area`} x2="0" y2="1">
        <stop stopColor="#101E2B" stopOpacity=".18" /><stop offset="1" stopColor="#101E2B" stopOpacity=".015" />
      </linearGradient></defs>
      {[0, 1, 2, 3, 4].map(index => <g key={index}>
        <text x="0" y={138 - index * 28}>{numbers.format(index * step)}</text>
        <line x1="28" x2="396" y1={134 - index * 28} y2={134 - index * 28} />
      </g>)}
      {['reports', 'resolutions'].map((name, index) => {
        const values = points(name);
        const color = index ? '#739500' : 'var(--civic-ink)';
        const line = values.map(point => point.join(',')).join(' ');
        return <g key={name}>
          {!index && values.length > 1 && <polygon points={`28,134 ${line} 396,134`} fill={`url(#${chartId}-area)`} />}
          <polyline points={line} stroke={color} fill="none" strokeWidth="2.4" strokeLinejoin="round" />
          {values.map(([x, y]) => <circle key={x} cx={x} cy={y} r="2.6" fill={color} />)}
        </g>;
      })}
    </svg>
    <div className="activity-axis"><span>{months.format(first)}</span>{last !== first && <span>{months.format(last)}</span>}</div>
    <details className="activity-data"><summary>Monthly counts</summary>
      <table><thead><tr><th>Month</th><th>Reports</th><th>Resolved</th></tr></thead>
        <tbody>{filled.map(row => <tr key={row.month}><td>{months.format(new Date(`${row.month}-01T00:00:00Z`))}</td><td>{numbers.format(row.reports)}</td><td>{numbers.format(row.resolutions)}</td></tr>)}</tbody>
      </table>
    </details>
  </section>;
}

const distributionColors = ['#D78920', '#1884C5', '#9BBF29', '#8057B3', '#667677', '#BB5B5B', '#218268'];
function Distribution({ categories, total }) {
  const rows = Object.entries(categories).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  let offset = 0;
  const slices = rows.map(([label, value], index) => {
    const start = offset;
    offset += value * 100 / total;
    const color = distributionColors[index % distributionColors.length];
    return { label, value, color, part: `${color} ${start}% ${offset}%` };
  });
  return <section className="participation-panel activity-distribution">
    <h2>Issue distribution</h2>
    <div className="activity-distribution-content">
      <div className="activity-donut" aria-hidden="true" style={{ background: `conic-gradient(${slices.map(slice => slice.part).join(',')})` }}>
        <div><strong>{numbers.format(total)}</strong><small>Reports</small></div>
      </div>
      <ul>{slices.map(({ label, value, color }) => <li key={label}><i style={{ backgroundColor: color }} /><span>{label}</span><strong>{percent(100 * value / total)}</strong></li>)}</ul>
    </div>
  </section>;
}

function CityImpact({ resource }) {
  if (!resource.data) return <CivicState state={resource.state} onRetry={resource.retry} />;
  const data = resource.data;
  if (!data.total_reports && !data.trends?.length) {
    return <p className="participation-panel">No reports or resolutions in this period.</p>;
  }
  const metrics = [
    ['Total reports', data.total_reports, 'file-text'], ['Resolved', data.resolved_reports, 'circle-check'],
    ['Active reports', data.active_reports, 'clock'], ['Resolution rate', data.total_reports ? percent(data.resolution_rate) : '—', 'trend'],
  ];
  return <>
    <dl className="activity-metrics">
      {metrics.map(([label, value, icon]) => <div key={label}><Icon name={icon} /><dt>{label}</dt>
        <dd>{Number.isFinite(value) ? numbers.format(value) : value}</dd></div>)}
    </dl>
    <dl className="activity-secondary-metrics">
      <div><dt>Verified resolutions</dt><dd>{numbers.format(data.verified_resolutions)}</dd></div>
      <div><dt>Average resolution time</dt><dd>{Number.isFinite(data.average_resolution_hours) ? `${numbers.format(data.average_resolution_hours)} h` : 'Unavailable'}</dd>
        {data.resolution_time_sample_count > 0 && <small>Based on {numbers.format(data.resolution_time_sample_count)} completed reports</small>}</div>
    </dl>
    <div className="activity-charts">
      {data.trends?.length > 0 && <ReportTrend trends={data.trends} />}
      {data.total_reports > 0 && <Distribution categories={data.category_distribution} total={data.total_reports} />}
    </div>
    {data.departments?.some(row => row.department !== 'Unassigned') && <details className="participation-panel activity-data">
      <summary>Departmental performance</summary>
      <table><thead><tr><th>Department</th><th>Reports</th><th>Active</th><th>Resolved</th></tr></thead>
        <tbody>{data.departments.map(row => <tr key={row.department}><td>{row.department}</td><td>{row.reports}</td><td>{row.active}</td><td>{row.resolved}</td></tr>)}</tbody></table>
    </details>}
  </>;
}

function Leaderboard({ location }) {
  const [scope, setScope] = useState('national');
  const [days, setDays] = useState('90');
  const cities = location.catalog.cities.filter(city => city.country?.trim().toLowerCase() === 'pakistan');
  const city = cities.find(row => row.city_id === location.cityId);
  const resource = useCivicResource(scope === 'national' || city ? scopedPath('/activity/leaderboard', scope === 'city' ? city.city_id : '', { scope, days }) : '');
  const data = resource.data;
  return <section className="activity-leaderboard">
    <div className="participation-filter-row">
      <div className="participation-tabs" aria-label="Ranking scope">
        <button aria-pressed={scope === 'national'} onClick={() => setScope('national')}>National</button>
        <button aria-pressed={scope === 'city'} onClick={() => setScope('city')}>City departments</button>
      </div>
      {scope === 'city' && <CitySelect cities={cities} value={city?.city_id || ''} onChange={location.choose} empty="Choose a city" />}
      <label className="civic-field">Ranking period<select aria-label="Ranking period" value={days} onChange={event => setDays(event.target.value)}>
        {[30, 90, 180, 365].map(days => <option key={days} value={days}>Last {days} days</option>)}</select></label>
    </div>
    {scope === 'city' && !city ? <p className="participation-panel">Choose a city to see eligible departments.</p>
      : !data ? <CivicState state={resource.state} onRetry={resource.retry} /> : <>
        <p className="participation-muted">{dates.format(new Date(data.period.from))} – {dates.format(new Date(data.period.through))} · {data.qualified_count} eligible {scope === 'national' ? 'cities' : 'departments'}</p>
        {data.rankings.length ? <ol className="activity-rankings">{data.rankings.map(row => <li key={row.id} data-first={row.rank === 1}>
          <div className="activity-rank-title"><span aria-label={`Rank ${row.rank}`}>{row.rank}</span><div><h3>{row.name}</h3><p>{numbers.format(row.eligible_reports)} eligible reports</p></div>
            <div className="activity-score"><strong>{percentages.format(row.score)}</strong><small> out of 100</small></div></div>
          <dl><div><dt>Verified resolution</dt><dd>{percent(row.verified_resolution_rate)}</dd></div><div><dt>SLA compliance</dt><dd>{percent(row.sla_compliance_rate)}</dd></div>
            <div><dt>Backlog health</dt><dd>{percent(row.backlog_health_score)}</dd></div></dl>
        </li>)}</ol> : <p className="participation-panel">Insufficient data to award a rank in this period.</p>}
        {data.insufficient_data.length > 0 && <details className="participation-panel activity-data"><summary>Jurisdictions with insufficient data</summary>
          <ul>{data.insufficient_data.map(row => <li key={row.id}><strong>{row.name}</strong> · {row.eligible_reports} eligible reports · {Number.isFinite(row.sla_coverage_rate) ? `${percent(row.sla_coverage_rate)} deadline coverage` : 'No eligible deadline sample'}
            {Number.isFinite(row.backlog_sla_coverage_rate) && ` · ${percent(row.backlog_sla_coverage_rate)} active deadline coverage`}</li>)}</ul>
        </details>}
        <details className="participation-panel activity-data"><summary>How scores are calculated</summary>
          <p>The score combines verified resolution ({percent(100 * data.methodology.weights.verified_resolution_rate)}), SLA compliance ({percent(100 * data.methodology.weights.sla_compliance_rate)}) and backlog health ({percent(100 * data.methodology.weights.backlog_health_score)}).</p>
          <ul>
            <li>Verified resolution measures the share of eligible cases with recorded contractor and authority approval.</li>
            <li>SLA compliance measures the share of eligible cases with a verified completion by the recorded deadline. Overdue cases and missing deadlines earn no credit.</li>
            <li>Backlog health measures the share of active cases with deadlines that are still on time. A verified empty backlog scores 100.</li>
            <li>Ranking requires {data.methodology.minimum_eligible_reports} eligible cases and at least {data.methodology.minimum_sla_coverage}% recorded deadline coverage in the eligible and active samples. New active cases remain outside the eligible sample until their deadline passes.</li>
            <li>Demo, rejected and linked duplicate reports are excluded. Equal scores are ordered by verified resolution rate, sample size and jurisdiction identifier.</li>
          </ul>
        </details>
      </>}
  </section>;
}

function PersonalActivity({ user, onSignIn, onTrack, onPostLink }) {
  const [filter, setFilter] = useState('submitted');
  const permitted = user?.permissions?.includes('activity:personal');
  const activity = useCivicPages(permitted ? `/activity/me?section=${filter}&limit=15` : '', 'items', { viewer: user?.user_id });
  return <section>
    {!user ? <div className="participation-panel"><p>Sign in to see your reports, saved issues and contributions.</p><CivicButton onClick={onSignIn}>Sign in</CivicButton></div>
      : !permitted ? <p className="participation-panel">Personal activity is available with a citizen account.</p> : <>
        <nav className="participation-tabs" aria-label="My activity filters">
          {savedSections.map(([key, label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </nav>
        <ul className="activity-personal-list">
          {activity.items.map(row => <li key={row.comment_id || row.post_id || row.complaint_id}>
            <button onClick={() => row.post_id ? onPostLink(row.post_id) : onTrack(row.complaint_id)}>
              <span><strong>{row.topic || (row.comment_id ? row.message : heading(row))}</strong>
                <small>{[row.complaint_id, row.location?.area, localDateTime(row.created_at)].filter(Boolean).join(' · ')}</small></span>
              {row.complaint_id && <StatusPill status={row.status} />}<Icon name="arrow-right" />
            </button>
          </li>)}
        </ul>
        <PageFeedback resource={activity} empty="Your activity will appear here." />
      </>}
  </section>;
}

export default function Activity({ location, user, onSignIn, onTrack, onPostLink, onTracking }) {
  const [section, setSection] = useState('impact');
  const [leaderboardOpened, setLeaderboardOpened] = useState(false);
  const [period, setPeriod] = useState('30');
  const [custom, setCustom] = useState({ start_date: '', end_date: '' });
  const [applied, setApplied] = useState(null);
  const hasPeriod = period !== 'custom' || applied;
  const impact = useCivicResource(section === 'impact' && hasPeriod
    ? scopedPath('/activity/city-impact', location.cityId, period === 'custom' ? applied : dateWindow(period)) : '');
  const resolutions = useCivicPages(section === 'resolutions'
    ? scopedPath('/activity/resolutions', location.cityId, { limit: '9' }) : '', 'resolutions');
  const tabs = sections.map(([key, label, icon]) => <button key={key} aria-pressed={key === section} onClick={() => {
    if (key === 'leaderboard') setLeaderboardOpened(true);
    setSection(key);
  }}><Icon name={icon} />{label}</button>);

  return <div className="participation-layout activity-layout">
    <aside className="participation-rail"><nav aria-label="Activity sections">{tabs}</nav></aside>
    <div className="participation-core">
      <div className="participation-heading activity-heading">
        <div className="activity-heading-copy">
          <h1>{sections.find(([key]) => key === section)[1]}</h1>
          <button type="button" className="participation-link" onClick={onTracking}><Icon name="search" />Track a report</button>
        </div>
        <nav className="participation-tabs activity-mobile-tabs" aria-label="Activity views">{tabs}</nav>
        {['impact', 'resolutions'].includes(section) && <div className="participation-filter-row">
          <CitySelect cities={location.catalog.cities} value={location.cityId} onChange={location.choose} />
          {section === 'impact' && <label className="civic-field">Date range<select aria-label="Date range" value={period} onChange={event => setPeriod(event.target.value)}>
            <option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option>
            <option value="all">All time</option><option value="custom">Custom dates</option>
          </select></label>}
        </div>}
      </div>
      {section === 'impact' && period === 'custom' && <form className="participation-filter-row activity-date-form" onSubmit={event => { event.preventDefault(); setApplied(custom); }}>
        <label className="civic-field">From<input type="date" required value={custom.start_date} max={custom.end_date || undefined}
          onChange={event => setCustom({ ...custom, start_date: event.target.value })} /></label>
        <label className="civic-field">Through<input type="date" required value={custom.end_date} min={custom.start_date || undefined}
          onChange={event => setCustom({ ...custom, end_date: event.target.value })} /></label><CivicButton type="submit" variant="navy">Apply</CivicButton>
      </form>}
      {section === 'impact' && hasPeriod && <CityImpact resource={impact} />}
      {leaderboardOpened && <div hidden={section !== 'leaderboard'}><Leaderboard location={location} /></div>}
      {section === 'resolutions' && <section aria-label="Verified resolutions">
        <ResolutionCards rows={resolutions.items} onTrack={onTrack} /><PageFeedback resource={resolutions} empty="No verified resolutions to show." /></section>}
      {section === 'personal' && <PersonalActivity user={user} onSignIn={onSignIn} onTrack={onTrack} onPostLink={onPostLink} />}
    </div>
  </div>;
}
