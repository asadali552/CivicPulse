import React, { useId, useState } from 'react';
import Icon from './Icon.jsx';
import { EDITORIAL_PHOTO as editorial } from '../lib/editorial.js';
import { reportDate } from '../lib/map.js';
import { CategoryIcon, CivicButton, CivicDialog, CivicPhoto, CivicState, StatusPill } from './CivicUI.jsx';

function CitySelector({ location }) {
  const { city, cityId, catalog, locating, message, attribution } = location;
  const [open, setOpen] = useState(false);
  const selectId = useId();
  const title = city ? [city.name, city.country].filter(Boolean).join(', ') : 'All cities';
  return <>
    <button type="button" className="civic-city-trigger" onClick={() => setOpen(true)} aria-label={`Choose city, ${title}`}>
      <Icon name="map-pin" />{title}<Icon name="chevron-down" />
    </button>
    {open && <CivicDialog title="Choose your city" onClose={() => setOpen(false)}>
      <CivicButton onClick={location.locate} disabled={locating}><Icon name="locate-fixed" />{locating ? 'Finding your city…' : 'Use my location'}</CivicButton>
      {message && <p className="civic-state" role="status">{message}</p>}
      {attribution && <p className="civic-state">{attribution}</p>}
      <div className="civic-field"><label htmlFor={selectId}>City</label>
        <select id={selectId} value={cityId} onChange={event => { location.choose(event.target.value); setOpen(false); }}>
          <option value="">All cities</option>
          {catalog.cities.map(item => <option key={item.city_id} value={item.city_id}>{[item.name, item.country].filter(Boolean).join(', ')}</option>)}
        </select>
      </div>
      {!catalog.cities.length && <CivicState state={catalog.state} onRetry={location.retry} empty="No cities have been added to the catalog yet." />}
    </CivicDialog>}
  </>;
}

const facts = [
  ['total_reports', 'file-text', 'Reports'], ['resolved_reports', 'circle-check', 'Resolved'], ['resolution_rate', 'trend', 'Resolution rate'],
];

export function ImpactStrip({ resource }) {
  const data = resource.data;
  if (!data || !Number.isFinite(data.total_reports)) return <div className="civic-impact civic-impact-state">
    <CivicState state={resource.state} onRetry={resource.retry} empty="Impact statistics unavailable." />
  </div>;
  return <dl className="civic-impact" aria-label="City impact">{facts.map(([key, icon, label]) =>
    <div key={key}>
      <Icon name={icon} /><dt>{label}</dt>
      <dd>{Number.isFinite(data[key]) ? `${data[key].toLocaleString()}${key === 'resolution_rate' ? '%' : ''}` : '—'}</dd>
    </div>)}</dl>;
}

function SectionTitle({ title, icon, onMore }) {
  return <div className="civic-section-title"><h2>{icon && <Icon name={icon} />}{title}</h2>
    {onMore && <button type="button" className="civic-more" aria-label={`View all ${title.toLowerCase()}`} onClick={onMore}>View all <Icon name="arrow-right" /></button>}
  </div>;
}

function IssueCard({ report, onTrack }) {
  const title = report.title || report.id;
  const date = new Date(reportDate(report) || '');
  const timestamp = Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
  return <button type="button" className="civic-issue" onClick={() => onTrack(report)}>
    <span className="civic-issue-photo">
      <CivicPhoto src={report.beforeImage} alt="" fallback={<CategoryIcon category={report.category} />} />
    </span>
    <span className="civic-issue-body">
      <CategoryIcon category={report.category} label />
      <strong title={title}>{title}</strong>
      <span className="civic-issue-area"><Icon name="map-pin" />{report.neighborhood || report.location?.split(',')[0]}</span>
      <span className="civic-issue-meta"><StatusPill status={report.status} />{timestamp && <time dateTime={date.toISOString()}>{timestamp}</time>}</span>
    </span>
  </button>;
}

export function Resolutions({ resource, onTrack, onMore }) {
  const rows = resource.data || [];
  return <section className="civic-resolutions">
    <SectionTitle title="Recent resolutions" icon="circle-check" onMore={onMore} />
    {rows.length ? <div className="civic-resolution-list">{rows.map(report => <button type="button" className="civic-resolution" key={report.id} onClick={() => onTrack(report)}>
      <span className="civic-evidence">
        {[['Before', report.beforeImage], ['After', report.afterImage]].map(([label, src]) =>
          <span key={label}><CivicPhoto src={src} alt={`${label} the repair`} fallback={<Icon name="image-off" />} /><span>{label}</span></span>)}
      </span>
      <span className="civic-resolution-copy"><span className="civic-verified"><Icon name="badge-check" />Verified resolution</span><strong>{report.title || report.id}</strong>
        <span className="civic-issue-area"><Icon name="map-pin" />{report.neighborhood || report.location?.split(',')[0]}</span></span>
    </button>)}</div> : <CivicState state={resource.state} onRetry={resource.retry} empty="No verified resolutions to show yet." />}
  </section>;
}

export function CommunityUpdates({ resource, onMore, limit }) {
  const posts = resource.data?.posts || [];
  return <section className="civic-updates">
    <SectionTitle title="Community updates" icon="users" onMore={onMore} />
    {posts.length ? <div className="civic-update-list">{posts.slice(0, limit).map(post => <article className="civic-update" key={post.post_id}>
      <div className="civic-update-author"><span><Icon name={post.official ? 'landmark' : 'user'} /></span>
        <div><strong>{post.author_name || 'UrbanFix member'} {post.official && <Icon name="badge-check" />}</strong>
          <small>{post.official ? 'Official update' : 'Community discussion'}</small></div>
      </div>
      <h3>{post.topic}</h3><p>{post.message}</p>
      {post.media?.[0]?.startsWith('/api/community/') && <CivicPhoto src={post.media[0]} alt="Photo shared with this update" />}
    </article>)}</div> : <CivicState state={resource.state} onRetry={resource.retry} empty="No community updates here yet." />}
  </section>;
}

export default function CitizenHome({ location, issues, impact, resolutions, community, preview, onReport, onMap, onTracking, onTrack, navigate }) {
  const reports = issues.data || [];
  return <div className="civic-home">
    <section className="civic-hero civic-hero--editorial" aria-labelledby="hero-title">
      <div className="civic-hero-copy">
        <CitySelector location={location} />
        <h1 id="hero-title">Your city.<br /><mark>Your tomorrow.</mark></h1>
        <p>Discover, report and improve your neighborhood together.</p>
        <div className="civic-hero-actions">
          <CivicButton variant="navy" onClick={onReport}>Report an issue <Icon name="arrow-right" /></CivicButton>
          <CivicButton onClick={onMap}><Icon name="map" />Explore city</CivicButton>
        </div>
      </div>
      <figure className="civic-hero-photo">
        <img src={editorial.url} srcSet={`${editorial.compactUrl} 800w, ${editorial.url} 1600w`}
          sizes="(max-width: 639px) 100vw, 62vw" alt={editorial.location} fetchPriority="high" width="1600" height="900" />
        <figcaption>{editorial.location} · <a href={editorial.source}>{editorial.credit}</a> · <a href={editorial.license}>CC BY-SA 4.0</a></figcaption>
      </figure>
    </section>

    <div className="civic-discovery">
      <div className="civic-discovery-main">
        <ImpactStrip resource={impact} />
        <section className="civic-nearby">
          <SectionTitle title={location.city ? 'Around your neighborhood' : 'Nearby issues'} onMore={onMap} />
          {reports.length ? <div className="civic-issue-row">{reports.slice(0, 3).map(report => <IssueCard key={report.id} report={report} onTrack={onTrack} />)}</div>
            : <CivicState state={issues.state} onRetry={issues.retry} empty="No public reports here yet." />}
        </section>
      </div>
      <section className="civic-map-card" aria-label="Live city map">
        {preview}
        <div className="civic-map-heading"><span><Icon name="map" />Live city map</span>
          <button type="button" className="civic-more" onClick={onMap}>View on map <Icon name="external-link" /></button></div>
      </section>
    </div>
    <div className="civic-home-updates">
      <Resolutions resource={resolutions} onTrack={onTrack} onMore={() => navigate('activity')} />
      <CommunityUpdates resource={community} limit={1} onMore={() => navigate('local-community')} />
    </div>
    <CivicButton className="civic-track-link" onClick={onTracking}><Icon name="search" />Track a Report</CivicButton>
  </div>;
}
