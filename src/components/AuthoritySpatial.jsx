import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import useViewportReports from '../lib/useViewportReports.js';
import { hasCoordinates, mapCategory, statusLabel } from '../lib/map.js';

const MapCanvas = lazy(() => import('./MapCanvas.jsx'));
const IssueDetails = lazy(() => import('./PublicMap.jsx').then(module => ({ default: module.IssueDetails })));

export default function AuthoritySpatial({ reports, onInspect, camera, truncated, normalize, filterReports, overview = false }) {
  const [selection, setSelection] = useState(null);
  const [queueOpen, setQueueOpen] = useState(() => !overview && window.matchMedia('(min-width: 1024px)').matches);
  const [target, setTarget] = useState(null);
  const [layer, setLayer] = useState('reports');
  const initialized = useRef(Boolean(camera.current));
  const { reports: viewportReports, warning, updateViewport } = useViewportReports({ enabled: truncated, normalize });
  const located = useMemo(() => {
    const combined = new Map(reports.filter(hasCoordinates).map(report => [report.id, report]));
    if (truncated) for (const report of filterReports(viewportReports)) {
      if (hasCoordinates(report) && !combined.has(report.id)) combined.set(report.id, report);
    }
    return [...combined.values()];
  }, [reports, filterReports, truncated, viewportReports]);
  const selected = located.find(report => report.id === selection?.id);
  const select = useCallback(report => setSelection(report), []);

  useEffect(() => {
    if (initialized.current || !located.length) return;
    initialized.current = true;
    const first = located[0].coordinates;
    const bounds = located.filter(({ coordinates }) => Math.abs(coordinates.lat - first.lat) < .4 && Math.abs(coordinates.lng - first.lng) < .4)
      .map(({ coordinates }) => [coordinates.lat, coordinates.lng]);
    setTarget({ bounds, center: [first.lat, first.lng], zoom: 13 });
  }, [located]);

  return <section className={`uf-authority-spatial${queueOpen ? ' has-queue' : ''}`} aria-label="Spatial work queue">
    <div className="uf-authority-map-stage">
    <Suspense fallback={<div className="uf-map-placeholder" role="status">Loading spatial map…</div>}>
      <MapCanvas reports={located} onSelect={select} camera={camera} target={target} layer={layer} onViewport={updateViewport} />
      {selected && <IssueDetails key={selected.id} report={selected} onClose={() => setSelection(null)} onTrack={onInspect} action="Open case workspace" />}
    </Suspense>
    {!overview && <div className="uf-authority-map-tools">
      <button className="uf-button" type="button" aria-expanded={queueOpen} onClick={() => setQueueOpen(value => !value)}><Icon name="list-filter" />{queueOpen ? 'Hide queue' : 'Show queue'}</button>
      <label><span className="sr-only">Map layer</span><select value={layer} onChange={event => setLayer(event.target.value)}><option value="reports">Report markers</option><option value="density">Report density</option><option value="severity">Severity heatmap</option></select></label>
    </div>}
    </div>
    {queueOpen && <aside className="uf-map-overview" aria-label="Mapped work queue">
      <div className="uf-overview-header"><div><h2>Priority work queue</h2><p>{located.length} mapped cases</p></div></div>
      <div className="uf-map-report-list">
        {warning && <p role="status">{warning}</p>}
        {!located.length && <p>No cases with coordinates match these filters.</p>}
        {located.slice(0, 40).map(report => <button type="button" key={report.id} aria-pressed={selected?.id === report.id} onClick={() => {
          select(report);
          setTarget({ center: [report.coordinates.lat, report.coordinates.lng], zoom: 16 });
        }}>
          <Icon name={mapCategory(report.category).icon} style={{ color: mapCategory(report.category).color }} />
          <span><strong>{report.title || report.id}</strong><small>{report.location} · {statusLabel(report.status)}</small></span>
          {report.severity && <span className="uf-queue-severity" data-severity={report.severity}>{report.severity}</span>}
        </button>)}
        {located.length > 40 && <p>Showing the first 40 cases in queue order.</p>}
      </div>
    </aside>}
  </section>;
}
