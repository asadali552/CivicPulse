import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import MapCanvas from './MapCanvas.jsx';
import ExploreDetails, { confirmations, issueArea, issueDate } from './ExploreDetails.jsx';
import { CategoryIcon, CivicButton, CivicDialog, CivicPhoto, CivicState, StatusPill } from './CivicUI.jsx';
import { api } from '../lib/api.js';
import useViewportReports from '../lib/useViewportReports.js';
import { cityOptions, DEFAULT_CENTER, hasCoordinates, MAP_CATEGORIES, mapCategory, matchesReport, reportCity, reportDate, statusLabel } from '../lib/map.js';

const exploreCategories = ['Roads', 'Water', 'Sanitation', 'Streetlights', 'Other']
  .map(name => MAP_CATEGORIES.find(category => category.name === name));
const categoryLabel = { Sanitation: 'Waste', Streetlights: 'Lighting' };
const emptyFilters = { category: '', severity: '', status: '', days: '', query: '', neighborhood: '' };
const inNeighborhood = (report, name) => !name || report.neighborhood?.toLowerCase() === name.toLowerCase();
const coordinatePair = item => [item.coordinates.lat, item.coordinates.lng];
const reportOrder = (a, b) => new Date(reportDate(b) || 0) - new Date(reportDate(a) || 0);
const dateLabel = date => date && Number.isFinite(new Date(date).getTime())
  ? new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium' }).format(new Date(date)) : null;

export function IssueDetails({ report, onClose, onTrack, action = 'Track this report' }) {
  const start = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const category = mapCategory(report.category);
  const currentIndex = report.timeline.reduce((last, event, index) => event.done ? index : last, -1);
  return (
    <section className={`uf-issue-details${expanded ? ' is-expanded' : ''}`} aria-label="Selected report">
      <button type="button" className="uf-sheet-handle" aria-label={expanded ? 'Collapse details' : 'Expand details'} aria-expanded={expanded}
        onPointerDown={event => { start.current = event.clientY; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerCancel={() => { start.current = null; }}
        onPointerUp={event => {
          if (start.current == null) return;
          const delta = event.clientY - start.current;
          if (Math.abs(delta) > 24) setExpanded(delta < 0);
        }}
        onClick={event => {
          if (event.detail === 0 || start.current == null || Math.abs(event.clientY - start.current) <= 24) setExpanded(value => !value);
          start.current = null;
        }}
      ><span /></button>
      <div className="uf-detail-header">
        <span>{report.id}{report.data_label === 'Demo' ? ' · Demo report' : ''}</span>
        <button className="uf-icon-button" type="button" aria-label="Close report details" onClick={onClose}><Icon name="x" /></button>
      </div>
      <div className="uf-detail-content">
        {report.beforeImage && <img className="uf-detail-photo" src={report.beforeImage} alt="Reported issue" loading="lazy" />}
        <p className="uf-category-label" style={{ '--category': category.color }}><Icon name={category.icon} />{report.category || category.name}</p>
        <h2>{report.title || report.id}</h2>
        <p className="uf-detail-location"><Icon name="map-pin" />{report.location}</p>
        <div className="uf-detail-tags">
          {report.status && <span className="uf-status-pill" data-state={report.status}>{statusLabel(report.status)}</span>}
          {report.severity && <span className={report.severity === 'Critical' ? 'is-critical' : ''}>{report.severity} severity</span>}
        </div>
        <dl>
          {dateLabel(reportDate(report)) && <div><dt>Reported</dt><dd>{dateLabel(reportDate(report))}</dd></div>}
          {report.department && <div><dt>Responsible team</dt><dd>{report.department}</dd></div>}
          {dateLabel(report.sla_due_at) && <div><dt>Target date</dt><dd>{dateLabel(report.sla_due_at)}</dd></div>}
        </dl>
        {report.timeline.length > 0 && <details className="uf-detail-timeline">
          <summary>Status timeline</summary>
          <ol>{report.timeline.map((event, index) => (
            <li key={index} aria-current={index === currentIndex ? 'step' : undefined}>
              <strong>{statusLabel(event.step)}</strong>{event.time && <span>{event.time}</span>}
            </li>
          ))}</ol>
        </details>}
        {report.afterImage && <details className="uf-detail-timeline">
          <summary>{report.fully_verified ? 'Verified resolution evidence' : 'Resolution evidence'}</summary>
          <img src={report.afterImage} alt="After the repair" className="uf-detail-photo" loading="lazy" />
        </details>}
      </div>
      <div className="uf-detail-footer"><button className="uf-button uf-button-primary" type="button" onClick={() => onTrack(report)}>{action}<Icon name="arrow-right" /></button></div>
    </section>
  );
}

function catalogTarget(city, reports) {
  const bounds = city?.bounds;
  if (bounds) return {
    bounds: [[bounds.south, bounds.west], [bounds.north, bounds.east]],
    center: [(bounds.south + bounds.north) / 2, (bounds.west + bounds.east) / 2],
  };
  if (reports.length) return { bounds: reports.map(coordinatePair), center: coordinatePair(reports[0]), zoom: 13 };
  return { center: [30.4, 69.3], zoom: 5 };
}

export function MapPreview({ reports, city, onTrack }) {
  const camera = useRef(null);
  const [selected, setSelected] = useState(null);
  const located = useMemo(() => reports.filter(hasCoordinates), [reports]);
  const target = useMemo(() => catalogTarget(city, located), [city, located]);
  const currentSelection = located.find(report => report.id === selected?.id);

  return <div className="uf-map-preview">
    <MapCanvas reports={located} onSelect={setSelected} camera={camera} target={target} preview />
    {currentSelection && <button type="button" className="uf-preview-selection" onClick={() => onTrack(currentSelection)}>
      <span>{currentSelection.title}</span><Icon name="arrow-right" />
    </button>}
  </div>;
}

export default function PublicMap({ reports, dataState, truncated, normalize, memory, onTrack, onRetry, demoEnabled, cityScope, cityCatalog, onCityChange, shellSearch, user, role, onSignIn, onShare, onUpdate }) {
  const scopeId = cityScope?.city_id;
  const camera = useRef(memory.current.scopeId === scopeId ? memory.current.camera : null);
  const [filters, setFilters] = useState(memory.current.filters || emptyFilters);
  const [city, setCity] = useState(memory.current.city || '');
  const [target, setTarget] = useState(null);
  const [selection, setSelection] = useState(null);
  const [layer, setLayer] = useState(memory.current.layer || 'reports');
  const [expanded, setExpanded] = useState(false);
  const [mode, setMode] = useState('map');
  const [sheet, setSheet] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [order, setOrder] = useState('recent');
  const [visible, setVisible] = useState(30);
  const [updatedReports, setUpdatedReports] = useState({});
  const [lookup, setLookup] = useState(null);
  const focusReturn = useRef(null);
  const pointer = useRef(null);
  const dragged = useRef(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState(filters.query);
  const initialized = useRef(Boolean(camera.current));
  const previousScope = useRef(scopeId);
  const { reports: viewportReports, warning: viewportWarning, updateViewport, viewport } = useViewportReports({ enabled: truncated, normalize, cityId: scopeId, neighborhood: filters.neighborhood, summarize: !Object.values(filters).some(Boolean) });

  useEffect(() => {
    if (shellSearch) {
      setQuery(shellSearch.text);
      setSearchOpen(true);
    }
  }, [shellSearch]);

  useEffect(() => {
    const timer = setTimeout(() => setFilters(current => current.query === query ? current : { ...current, query }), 180);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    memory.current = { filters, city, layer, scopeId, camera: camera.current };
  }, [filters, city, layer, memory, scopeId, viewport]);

  useEffect(() => {
    const id = filters.query.trim().toUpperCase();
    if (!normalize || !/^CP-[A-Z0-9-]+$/.test(id) || reports.some(report => report.id === id)) return;
    const controller = new AbortController();
    api(`/complaints/${encodeURIComponent(id)}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setLookup({ id, report: normalize(data) });
    }).catch(() => {});
    return () => controller.abort();
  }, [filters.query, normalize, reports]);

  const allReports = useMemo(() => {
    const combined = new Map(reports.map(report => [report.id, report]));
    if (truncated) for (const report of viewportReports) combined.set(report.id, report);
    if (lookup && lookup.id === filters.query.trim().toUpperCase()) combined.set(lookup.id, lookup.report);
    return [...combined.values()].map(report => updatedReports[report.id] || report)
      .filter(report => (!scopeId || report.cityId === scopeId) && (demoEnabled || report.data_label !== 'Demo'));
  }, [scopeId, demoEnabled, reports, truncated, viewportReports, lookup, filters.query, updatedReports]);
  const located = useMemo(() => allReports.filter(hasCoordinates), [allReports]);
  const cities = useMemo(() => cityOptions(located), [located]);
  const filtered = useMemo(() => allReports.filter(report => (cityScope || !city || reportCity(report) === city)
    && matchesReport(report, filters) && inNeighborhood(report, filters.neighborhood)).sort(
    order === 'confirmed' ? (a, b) => (confirmations(b) || 0) - (confirmations(a) || 0) || reportOrder(a, b) : reportOrder
  ), [allReports, city, cityScope, filters, order]);
  const mapReports = useMemo(() => filtered.filter(hasCoordinates), [filtered]);
  const neighborhoods = [...new Set([...(cityScope?.neighborhoods || []), ...allReports.map(report => report.neighborhood).filter(Boolean)])].sort();
  const statuses = [...new Set(allReports.map(report => statusLabel(report.status)).filter(Boolean))].sort();
  const severities = [...new Set(allReports.map(report => report.severity).filter(Boolean))].sort();
  const selected = allReports.find(report => report.id === selection?.id) || selection;
  const cityTarget = useCallback(name => {
    const places = name ? located.filter(report => reportCity(report) === name) : located;
    const distinctPoints = [...new Map(places.map(report => [coordinatePair(report).join(','), coordinatePair(report)])).values()];
    return { bounds: distinctPoints, center: distinctPoints[0] || cities.find(item => item.name === name)?.center || DEFAULT_CENTER };
  }, [cities, located]);

  useEffect(() => {
    if (previousScope.current !== scopeId) {
      previousScope.current = scopeId;
      initialized.current = false;
      setCity('');
      setFilters(current => ({ ...current, neighborhood: '' }));
      setSelection(null);
      setTarget(catalogTarget(cityScope, located));
    }
    if (initialized.current) return;
    if (cityScope && (located.length || cityScope.bounds)) {
      initialized.current = true;
      setCity('');
      setTarget(catalogTarget(cityScope, located));
      return;
    }
    if (!located.length) return;
    initialized.current = true;
    setTarget(catalogTarget(null, located));
  }, [cities, cityScope, cityTarget, located, scopeId]);

  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const exit = event => { if (event.key === 'Escape' && !document.querySelector('.explore-details, dialog[open]')) setExpanded(false); };
    window.addEventListener('keydown', exit);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', exit);
    };
  }, [expanded]);

  const select = useCallback(report => {
    focusReturn.current = document.activeElement;
    setSelection(report);
    setSearchOpen(false);
  }, []);

  const focusReport = report => {
    select(report);
    if (hasCoordinates(report)) setTarget({ center: coordinatePair(report), zoom: Math.max(camera.current?.zoom || 0, 13.6) });
  };

  const changeCity = value => {
    if (cityCatalog?.length) {
      onCityChange?.(value);
      return;
    }
    const name = value;
    setCity(name);
    setFilters(current => ({ ...current, neighborhood: '' }));
    setSelection(null);
    setTarget(cityTarget(name));
  };

  const reset = () => {
    setFilters(emptyFilters);
    setQuery('');
    setCity('');
    setLayer('reports');
    setSelection(null);
    setTarget(cityScope ? catalogTarget(cityScope, located) : cities[0] ? cityTarget(cities[0].name) : catalogTarget(null, located));
  };

  const availableCities = cityCatalog?.length ? cityCatalog : cities;
  const queryCities = availableCities.filter(item => query.trim() && item.name.toLowerCase().includes(query.trim().toLowerCase()));
  const coordinateSearch = query.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  const searchPoint = coordinateSearch?.slice(1).map(Number);
  const validPoint = searchPoint && Math.abs(searchPoint[0]) <= 85 && Math.abs(searchPoint[1]) <= 180;
  const match = filtered.find(report => report.id.toLowerCase() === query.trim().toLowerCase());
  const setFilter = (key, value) => setFilters(current => ({ ...current, [key]: value }));
  const counts = mapReports.length;
  const heading = cityScope?.name || city;
  const citiesLabel = heading ? `Find and follow civic issues in ${heading}.` : 'Find and follow civic issues near you.';
  const detail = selected && (cityScope ? selected.cityId === scopeId : (!city || reportCity(selected) === city))
    && matchesReport(selected, filters) && inNeighborhood(selected, filters.neighborhood) ? selected : null;

  const closeDetails = useCallback(() => {
    setSelection(null);
    const target = focusReturn.current;
    requestAnimationFrame(() => {
      if (target?.isConnected) target.focus({ preventScroll: true });
    });
  }, []);

  function moveSheet(direction) {
    setSheet(value => Math.max(0, Math.min(2, value + direction)));
  }

  const resizeSheet = event => {
    if (pointer.current == null) return;
    const distance = event.clientY - pointer.current;
    pointer.current = null;
    if (Math.abs(distance) > 24) {
      dragged.current = true;
      moveSheet(distance < 0 ? 1 : -1);
    }
  };

  const selectMode = value => {
    setMode(value);
    if (value === 'list') setExpanded(false);
  };

  const filterControls = <div className="explore-filter-fields">
    {availableCities.length > 0 && <label className="civic-field">City
      <select aria-label="City" value={cityCatalog?.length ? scopeId || '' : city} onChange={event => changeCity(event.target.value)}>
        <option value="">All cities</option>
        {availableCities.map(item => <option key={item.city_id || item.name} value={item.city_id || item.name}>{item.name}</option>)}
      </select></label>}
    <label className="civic-field">Neighborhood<select aria-label="Neighborhood" value={filters.neighborhood || ''} onChange={event => setFilter('neighborhood', event.target.value)}>
      <option value="">All neighborhoods</option>{neighborhoods.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label className="civic-field">Severity<select aria-label="Severity" value={filters.severity} onChange={event => setFilter('severity', event.target.value)}>
      <option value="">Any severity</option>{severities.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label className="civic-field">Status<select aria-label="Status" value={filters.status} onChange={event => setFilter('status', event.target.value)}>
      <option value="">Any status</option>{statuses.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <label className="civic-field">Reported<select aria-label="Reported" value={filters.days} onChange={event => setFilter('days', event.target.value)}>
      <option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
    </select></label>
    <CivicButton onClick={() => { reset(); setFiltersOpen(false); }}>Reset filters</CivicButton>
  </div>;

  return <section className={`explore-workspace ${expanded ? 'is-full-map' : ''} ${mode === 'list' ? 'is-list-mode' : ''} ${detail ? 'has-detail' : ''}`}
    aria-label="Public city map" data-sheet={sheet}>
    <header className="explore-head">
      <div><h1>Explore your city</h1><p>{citiesLabel}</p></div>
      <div className="explore-search" onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
      }}>
        <form className="civic-search-field" role="search" onSubmit={event => {
          event.preventDefault();
          if (validPoint) { setTarget({ center: searchPoint, zoom: 15 }); setQuery(''); setSearchOpen(false); }
          else if (match || (query === filters.query && filtered.length === 1)) focusReport(match || filtered[0]);
          else if (queryCities.length === 1) { changeCity(queryCities[0].city_id || queryCities[0].name); setQuery(''); setSearchOpen(false); }
          else setSearchOpen(true);
        }}>
          <Icon name="search" />
          <input aria-label="Search places or reports" value={query} placeholder="Search area, issue or ID"
            onFocus={() => setSearchOpen(true)} onChange={event => { setQuery(event.target.value); setSearchOpen(true); }}
            onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); }} />
          {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); setSearchOpen(false); }}><Icon name="x" /></button>}
        </form>
        {searchOpen && queryCities.length > 0 && <div className="explore-search-results">
          {queryCities.map(item => <button key={item.city_id || item.name} type="button" onClick={() => {
            changeCity(item.city_id || item.name); setQuery(''); setSearchOpen(false);
          }}>{item.name}</button>)}
        </div>}
      </div>
      <div className="explore-categories" aria-label="Report categories">
        {[{ name: 'All' }, ...exploreCategories].map(category => <button key={category.name} type="button" aria-label={category.name}
          aria-pressed={(filters.category || 'All') === category.name} onClick={() => setFilter('category', category.name === 'All' ? '' : category.name)}>
          {category.icon && <Icon name={category.icon} style={{ color: category.color }} />}
          {categoryLabel[category.name] || category.name}
        </button>)}
      </div>
    </header>

    <section className="explore-map" aria-label="Interactive map" inert={mode === 'list' || undefined}>
      <MapCanvas reports={mapReports} camera={camera} target={target} layer={layer} onSelect={select}
        onViewport={updateViewport} selectedId={detail?.id} />
    </section>
    <div className="explore-map-toolbar">
      <div className="explore-mode" aria-label="View mode">
        <button aria-pressed={mode === 'map'} onClick={() => selectMode('map')} type="button">Map</button>
        <button aria-pressed={mode === 'list'} onClick={() => selectMode('list')} type="button">List</button>
      </div>
      {mode === 'map' && <>
        <CivicButton variant="icon" aria-label={expanded ? 'Exit full screen' : 'Full screen map'} onClick={() => setExpanded(value => !value)}>
          <Icon name={expanded ? 'minimize' : 'maximize'} />
        </CivicButton>
        <details className="explore-layers">
          <summary aria-label="Layers"><Icon name="layers" /></summary>
          <div><label className="civic-field">Map layer<select value={layer} onChange={event => setLayer(event.target.value)}>
            <option value="reports">Report markers</option><option value="density">Report density</option><option value="severity">Severity heatmap</option>
          </select></label>
          <CivicButton onClick={() => setTarget(catalogTarget(cityScope, located))}>Reset camera</CivicButton></div>
        </details>
      </>}
    </div>

    {!expanded && <aside className="explore-feed" aria-label="City overview">
      <div className="explore-sheet-controls">
        <button type="button" aria-label={sheet === 2 ? 'Collapse nearby issues' : 'Expand nearby issues'}
          onPointerDown={event => { dragged.current = false; pointer.current = event.clientY; event.currentTarget.setPointerCapture?.(event.pointerId); }}
          onPointerUp={resizeSheet} onPointerCancel={() => { pointer.current = null; }}
          onClick={() => { if (!dragged.current) setSheet(value => (value + 1) % 3); dragged.current = false; }}><span /></button>
      </div>
      <div className="explore-feed-header">
        <div aria-live="polite"><h2>Nearby issues</h2>
          <div className="explore-feed-counts"><span>{filtered.length} {filtered.length === 1 ? 'issue' : 'issues'}{truncated ? ' loaded' : ''}</span>
            <span>{counts} mapped</span></div>
        </div>
        <label className="explore-sort"><span className="sr-only">Sort issues</span><select value={order} onChange={event => setOrder(event.target.value)}>
          <option value="recent">Recent</option><option value="confirmed">Most confirmed</option>
        </select></label>
        <CivicButton variant="icon" aria-label="Filters" onClick={() => setFiltersOpen(true)}><Icon name="list-filter" /></CivicButton>
        <div className="explore-sheet-buttons">
          <button type="button" disabled={sheet === 0} aria-label="Shrink nearby issues" onClick={() => moveSheet(-1)}><Icon name="chevron-down" /></button>
          <button type="button" disabled={sheet === 2} aria-label="Grow nearby issues" onClick={() => moveSheet(1)}><Icon name="chevron-up" /></button>
        </div>
      </div>
      <div className="explore-feed-scroll">
        {dataState === 'loading' && <CivicState state="loading" />}
        {dataState === 'error' && <CivicState state="error" onRetry={onRetry} />}
        {viewportWarning && <p className="civic-state" role="status">{viewportWarning}</p>}
        {dataState === 'ready' && !filtered.length && <CivicState empty="No issues match these filters." />}
        {filtered.slice(0, visible).map(report => <button type="button" className="explore-issue-card" key={report.id}
          aria-pressed={detail?.id === report.id} onClick={() => focusReport(report)}>
          <span className="explore-issue-photo"><CivicPhoto src={report.beforeImage} alt="" fallback={<CategoryIcon category={report.category} />} /></span>
          <span className="explore-issue-copy">
            <span className="explore-issue-title"><CategoryIcon category={report.category} /><strong>{report.title || report.id}</strong></span>
            <small><Icon name="map-pin" />{issueArea(report)}</small>
            {issueDate(report) && <small><Icon name="clock" />{issueDate(report)}</small>}
            {confirmations(report) != null && <small aria-label={`${confirmations(report)} confirmations`}><Icon name="users" />{confirmations(report)}</small>}
          </span>
          <StatusPill status={report.status} />
        </button>)}
        {filtered.length > visible && <CivicButton onClick={() => setVisible(value => value + 30)}>Show more issues</CivicButton>}
      </div>
    </aside>}

    {detail && <ExploreDetails key={detail.id} report={detail} onClose={closeDetails} onTrack={onTrack} onShare={onShare}
      onSignIn={onSignIn} user={user} role={role} onUpdate={raw => {
        const updated = normalize(raw);
        setUpdatedReports(current => ({ ...current, [updated.id]: updated }));
        onUpdate?.(updated);
      }} />}
    {filtersOpen && <CivicDialog title="Filter issues" onClose={() => setFiltersOpen(false)}>
      {filterControls}<CivicButton className="report-primary" onClick={() => setFiltersOpen(false)}>Show issues</CivicButton>
    </CivicDialog>}
  </section>;
}
