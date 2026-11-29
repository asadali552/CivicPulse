import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LngLatBounds, Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import Icon from './Icon.jsx';
import { markerPaths } from '../lib/mapMarkerIcons.js';
import { DEFAULT_CENTER, hasCoordinates, mapCategory } from '../lib/map.js';

setWorkerUrl(mapWorkerUrl);

const style = import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';
const lngLat = ([lat, lng]) => [lng, lat];
const animation = () => ({ duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240 });
const severityWeights = { Critical: 1, High: .65, Medium: .37, Low: .18 };

async function loadMarkerIcons(map, isCurrent) {
  await Promise.all(Object.entries(markerPaths).map(async ([name, path]) => {
    const icon = new Image(48, 48);
    icon.src = `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`,
    )}`;
    await icon.decode();
    if (isCurrent()) map.addImage(`urban-${name}`, icon, { pixelRatio: 3 });
  }));
}

function setReportLayers(map, hasIcons) {
  map.addSource('urban-reports', {
    type: 'geojson', data: { type: 'FeatureCollection', features: [] },
    cluster: true, clusterRadius: 42, clusterMaxZoom: 18,
  });
  map.addSource('urban-density', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'urban-heat', type: 'heatmap', source: 'urban-density',
    paint: { 'heatmap-radius': 34, 'heatmap-opacity': .84 },
  });
  map.addLayer({
    id: 'urban-points', type: 'circle', source: 'urban-reports', filter: ['!', ['has', 'point_count']],
    paint: { 'circle-radius': 12, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2,
      'circle-stroke-color': ['case', ['get', 'critical'], '#c43333', '#fff'] },
  });
  if (hasIcons) map.addLayer({
    id: 'urban-category', type: 'symbol', source: 'urban-reports', filter: ['!', ['has', 'point_count']],
    layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true },
  });
  map.addLayer({
    id: 'urban-clusters', type: 'circle', source: 'urban-reports', filter: ['has', 'point_count'],
    paint: { 'circle-radius': 18, 'circle-color': '#101E2B', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' },
  });
  map.addLayer({
    id: 'urban-count', type: 'symbol', source: 'urban-reports', filter: ['has', 'point_count'],
    layout: { 'text-field': ['to-string', ['get', 'point_count_abbreviated']], 'text-size': 12, 'text-allow-overlap': true },
    paint: { 'text-color': '#fff' },
  });
}

export default function VectorMap({ reports, onSelect, onViewport, camera, target, layer = 'reports', preview, onFallback, selectedId, pickLocation }) {
  const element = useRef(null);
  const instance = useRef(null);
  const userMarker = useRef(null);
  const latest = useRef(null);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [overlap, setOverlap] = useState([]);
  latest.current = { onViewport, reports, onSelect, onFallback, pickLocation };

  const data = useMemo(() => ({
    type: 'FeatureCollection',
    features: reports.filter(hasCoordinates).map(report => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [report.coordinates.lng, report.coordinates.lat] },
      properties: {
        id: report.id, color: mapCategory(report.category).color,
        icon: `urban-${mapCategory(report.category).icon}`,
        critical: report.severity === 'Critical' && report.status !== 'Resolved',
        weight: severityWeights[report.severity] || .25,
      },
    })),
  }), [reports]);

  useEffect(() => {
    let map;
    try {
      map = new MapLibreMap({
        container: element.current, style, center: lngLat(camera.current?.center || DEFAULT_CENTER),
        zoom: camera.current?.zoom || 12, minZoom: 4, maxZoom: 19, scrollZoom: !preview,
        dragRotate: false, pitchWithRotate: false, renderWorldCopies: false,
      });
    } catch {
      latest.current.onFallback();
      return;
    }
    instance.current = map;
    const timeout = setTimeout(() => latest.current.onFallback(), 10000);
    const viewport = () => {
      const { lat, lng } = map.getCenter();
      camera.current = { center: [lat, lng], zoom: map.getZoom() };
      latest.current.onViewport?.(map.getBounds());
    };
    map.once('style.load', async () => {
      try {
        const isCurrent = () => instance.current === map;
        const hasIcons = await loadMarkerIcons(map, isCurrent).then(() => true, () => false);
        if (!isCurrent()) return;
        setReportLayers(map, hasIcons);
        setReady(true);
        viewport();
      } catch {
        latest.current.onFallback();
      }
    });
    map.once('load', () => {
      clearTimeout(timeout);
      setLoaded(true);
    });
    map.on('error', () => setError('Some map data is unavailable.'));
    map.on('moveend', () => { viewport(); setOverlap([]); });
    map.on('click', async event => {
      if (latest.current.pickLocation) {
        map.easeTo({ center: event.lngLat, ...animation() });
        return;
      }
      const source = map.getSource('urban-reports');
      if (!source) return;
      const hits = map.queryRenderedFeatures(
        [[event.point.x - 7, event.point.y - 7], [event.point.x + 7, event.point.y + 7]],
        { layers: ['urban-clusters', 'urban-points'] },
      );
      const cluster = hits.find(hit => hit.properties.cluster);
      if (cluster) {
        try {
          const zoom = await source.getClusterExpansionZoom(cluster.properties.cluster_id);
          if (instance.current === map) map.easeTo({ center: cluster.geometry.coordinates, zoom, ...animation() });
        } catch {
          if (instance.current === map) setError('That cluster changed. Try again.');
        }
        return;
      }
      const ids = new Set(hits.map(hit => hit.properties.id));
      const matches = latest.current.reports.filter(report => ids.has(report.id));
      if (matches.length > 1) setOverlap(matches);
      else if (matches.length === 1) latest.current.onSelect(matches[0]);
    });
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(element.current);
    return () => {
      clearTimeout(timeout);
      resize.disconnect();
      userMarker.current?.remove();
      userMarker.current = null;
      instance.current = null;
      map.remove();
    };
  }, [camera, preview]);

  useEffect(() => {
    const map = instance.current;
    if (!ready || !map || !target) return;
    if (target.bounds?.length > 1) {
      const bounds = target.bounds.reduce((extent, point) => extent.extend(lngLat(point)), new LngLatBounds());
      const padding = Math.max(22, Math.min(55, Math.round(map.getCanvas().clientWidth * .10)));
      map.fitBounds(bounds, { padding, maxZoom: 15, ...animation() });
    } else if (target.center) {
      map.easeTo({ center: lngLat(target.center), zoom: target.zoom || 13, ...animation() });
    }
  }, [ready, target]);

  useEffect(() => {
    const map = instance.current;
    if (!ready || !map) return;
    map.getSource('urban-reports').setData(data);
    map.getSource('urban-density').setData(data);
    setOverlap([]);
    for (const id of ['urban-points', 'urban-category', 'urban-clusters', 'urban-count']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', layer === 'reports' ? 'visible' : 'none');
    }
    map.setLayoutProperty('urban-heat', 'visibility', layer === 'reports' ? 'none' : 'visible');
    map.setPaintProperty('urban-heat', 'heatmap-weight', layer === 'severity' ? ['get', 'weight'] : .35);
    map.setPaintProperty('urban-heat', 'heatmap-color', [
      'interpolate', ['linear'], ['heatmap-density'], 0, 'transparent', .3,
      layer === 'severity' ? '#f1a269' : '#a5d3e8', 1, layer === 'severity' ? '#ce432b' : '#087eb6',
    ]);
  }, [data, layer, ready]);

  useEffect(() => {
    const map = instance.current;
    if (!ready || !map) return;
    const selected = ['==', ['get', 'id'], selectedId || ''];
    map.setPaintProperty('urban-points', 'circle-radius', ['case', selected, 17, 12]);
    map.setPaintProperty('urban-points', 'circle-stroke-width', ['case', selected, 4, 2]);
    map.setPaintProperty('urban-points', 'circle-stroke-color',
      ['case', selected, '#C5EB65', ['get', 'critical'], '#c43333', '#fff']);
  }, [ready, selectedId]);

  const locate = () => {
    const map = instance.current;
    if (!navigator.geolocation) return setError('Location is unavailable on this device.');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!map || instance.current !== map) return;
      const center = [coords.longitude, coords.latitude];
      userMarker.current?.remove();
      userMarker.current = new Marker({ color: '#185b43' }).setLngLat(center).addTo(map);
      map.easeTo({ center, zoom: 15, ...animation() });
    }, () => {
      if (instance.current === map) setError('Could not find your location. Check location permissions.');
    }, { timeout: 10000 });
  };

  return <div className="urban-map-canvas">
    <div ref={element} className="urban-map-tiles urban-vector-map" aria-label="Interactive civic report map" />
    {pickLocation && <>
      <Icon name="map-pin" className="location-picker-pin" />
      <button type="button" className="urban-pin-confirm civic-button" disabled={!ready} onClick={() => {
        const point = instance.current?.getCenter();
        if (point) pickLocation({ latitude: point.lat, longitude: point.lng });
      }}>Use pin location</button>
    </>}
    <div className="urban-map-zoom" aria-label="Map controls">
      <button type="button" aria-label="Zoom in" onClick={() => instance.current?.zoomIn(animation())}>+</button>
      <button type="button" aria-label="Zoom out" onClick={() => instance.current?.zoomOut(animation())}>−</button>
      {!preview && <button type="button" aria-label="Use my location" onClick={locate}><Icon name="locate-fixed" /></button>}
    </div>
    {!loaded && !error && <div className="urban-map-notice" role="status">Loading vector map…
      <button type="button" onClick={onFallback}>Use raster map</button>
    </div>}
    {error && <div className="urban-map-notice" role="status">{error}
      <button type="button" onClick={onFallback}>Use raster map</button>
      <button type="button" onClick={() => setError('')}>Dismiss</button>
    </div>}
    {overlap.length > 0 && <div className="urban-map-overlap">
      <button type="button" onClick={() => setOverlap([])}>Close</button>
      {overlap.map(report => <button type="button" key={report.id} onClick={() => {
        setOverlap([]);
        onSelect(report);
      }}>{report.title || report.id}</button>)}
    </div>}
  </div>;
}
