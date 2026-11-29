import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

export default function useViewportReports({ enabled, normalize, cityId, neighborhood, summarize }) {
  const [viewport, setViewport] = useState(null);
  const scope = `${cityId || ''}|${neighborhood || ''}`;
  const [loadedScope, setLoadedScope] = useState('');
  const [reports, setReports] = useState([]);
  const [warning, setWarning] = useState('');
  const updateViewport = useCallback(bounds => {
    const west = Math.max(-180, bounds.getWest());
    const east = Math.min(180, bounds.getEast());
    const south = Math.max(-90, bounds.getSouth());
    const north = Math.min(90, bounds.getNorth());
    if (west >= east || south >= north) return;
    setViewport(new URLSearchParams({ west: west.toFixed(5), east: east.toFixed(5), south: south.toFixed(5), north: north.toFixed(5) }).toString());
  }, []);

  useEffect(() => {
    if (!enabled || !viewport) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams(viewport);
        if (cityId) query.set('city_id', cityId);
        if (neighborhood) query.set('neighborhood', neighborhood);
        const result = await api(`/complaints/map?${query}&limit=1000`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setReports(result.complaints.map(normalize));
        setLoadedScope(scope);
        setWarning(result.truncated ? 'Map results are capped. Zoom in to see more detail.' : '');
        if (result.truncated && summarize) {
          try {
            const clusterSummary = await api(`/complaints/map/clusters?${query}`, { signal: controller.signal });
            const represented = clusterSummary.clusters?.reduce((sum, cluster) => sum + cluster.count, 0);
            if (!controller.signal.aborted && represented > result.complaints.length) {
              setWarning(`At least ${represented} mapped records in this area. Zoom in to load more.`);
            }
          } catch { /* Keep the capped-results notice if cluster summary is unavailable. */ }
        }
      } catch {
        if (!controller.signal.aborted) {
          setReports([]);
          setLoadedScope(scope);
          setWarning('Could not refresh this area. Move the map to retry.');
        }
      }
    }, 240);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, normalize, viewport, cityId, neighborhood, scope, summarize]);

  return { reports: enabled && loadedScope === scope ? reports : [], warning: enabled && loadedScope === scope ? warning : '', updateViewport, viewport };
}
