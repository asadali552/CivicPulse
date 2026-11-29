import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Icon from './Icon.jsx';
import { markerPaths } from '../lib/mapMarkerIcons.js';
import { DEFAULT_CENTER, groupMapReports, hasCoordinates, mapCategory } from '../lib/map.js';

const tileUrl = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const tileAttribution = import.meta.env.VITE_MAP_TILE_ATTRIBUTION
  || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
const motion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function addBasemap(map) {
  return L.tileLayer(tileUrl, { attribution: tileAttribution, maxZoom: 19, className: 'urban-basemap' }).addTo(map);
}

function reportMarker(report, latLng) {
  const category = mapCategory(report.category);
  const critical = report.severity === 'Critical' && report.status !== 'Resolved';
  const icon = L.divIcon({
    className: 'urban-marker',
    html: `<span class="urban-marker-symbol${critical ? ' is-critical' : ''}" style="--marker:${category.color}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${markerPaths[category.icon]}</svg></span>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
  const marker = L.marker(latLng, { icon });
  const label = report.title || report.id;
  const tooltip = document.createElement('span');
  tooltip.textContent = label;
  marker.bindTooltip(tooltip);
  marker.on('add', () => marker.getElement()?.setAttribute('aria-label', label));
  return marker;
}

function drawHeat(canvas, map, reports, weighted) {
  const size = map.getSize();
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = size.x * scale;
  canvas.height = size.y * scale;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.scale(scale, scale);
  for (const report of reports) {
    const { lat, lng } = report.coordinates;
    const { x, y } = map.latLngToContainerPoint([lat, lng]);
    const radius = 44;
    const opacity = weighted ? { Critical: .78, High: .48, Medium: .26, Moderate: .26, Low: .12 }[report.severity] || .18 : .28;
    const color = weighted ? '206, 67, 43' : '8, 126, 182';
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${color}, ${opacity})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

export default function RasterMap({ reports, onSelect, onViewport, camera, target, layer = 'reports', preview = false }) {
  const node = useRef(null);
  const heat = useRef(null);
  const mapRef = useRef(null);
  const markers = useRef(null);
  const activeCallback = useRef(null);
  const [tileError, setTileError] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [nearby, setNearby] = useState([]);
  const tilesRef = useRef(null);
  const locationRequest = useRef(0);
  const userLocation = useRef(null);
  activeCallback.current = onViewport;

  useEffect(() => {
    const map = L.map(node.current, {
      zoomControl: false, scrollWheelZoom: !preview, preferCanvas: true, minZoom: 4, maxZoom: 19,
      attributionControl: false, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1,
    }).setView(camera.current?.center || DEFAULT_CENTER, camera.current?.zoom || 12);
    L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);
    const tiles = addBasemap(map);
    tiles.on('tileerror', () => setTileError(true));
    tiles.on('tileload', () => setTileError(false));
    tilesRef.current = tiles;
    mapRef.current = map;
    markers.current = L.layerGroup().addTo(map);
    const viewportChanged = () => {
      const point = map.getCenter();
      camera.current = { center: [point.lat, point.lng], zoom: map.getZoom() };
      activeCallback.current?.(map.getBounds());
    };
    map.on('moveend', viewportChanged);
    viewportChanged();
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(node.current);
    return () => {
      locationRequest.current += 1;
      resize.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [camera, preview]);

  useEffect(() => {
    const map = mapRef.current;
    if (!target || !map) return;
    if (target.bounds?.length > 1) map.fitBounds(target.bounds, { padding: [55, 75], maxZoom: 15, animate: motion() });
    else if (target.center) map.setView(target.center, target.zoom || 13, { animate: motion() });
  }, [target]);

  useEffect(() => {
    const map = mapRef.current;
    const markerLayer = markers.current;
    if (!map || !markerLayer) return;
    const located = reports.filter(hasCoordinates);
    const render = () => {
      markerLayer.clearLayers();
      const bounds = map.getBounds().pad(.08);
      const visible = located.filter(report => bounds.contains([report.coordinates.lat, report.coordinates.lng]));
      if (layer !== 'reports') {
        drawHeat(heat.current, map, visible, layer === 'severity');
        return;
      }
      const zoom = map.getZoom();
      for (const group of groupMapReports(visible, zoom, (point, level) => map.project(point, level))) {
        if (group.reports.length === 1) {
          const [report] = group.reports;
          reportMarker(report, group.center).on('click', () => onSelect(report)).addTo(markerLayer);
          continue;
        }
        const count = group.reports.length;
        const marker = L.marker(group.center, {
          icon: L.divIcon({ className: 'urban-cluster', html: `<span>${count}</span>`, iconSize: [36, 36] }),
        });
        marker.on('add', () => marker.getElement()?.setAttribute('aria-label', `${count} reports. ${zoom < 19 ? 'Zoom in' : 'Show reports'}`));
        marker.on('click', () => {
          if (zoom >= 19) setNearby(group.reports);
          else map.setView(group.center, Math.min(zoom + 2, 19), { animate: motion() });
        }).addTo(markerLayer);
      }
    };
    const clearNearby = () => setNearby([]);
    const hideHeat = () => { if (heat.current) heat.current.style.visibility = 'hidden'; };
    const finish = () => {
      render();
      if (heat.current) heat.current.style.visibility = '';
    };
    render();
    map.on('movestart', hideHeat);
    map.on('moveend resize', finish);
    map.on('moveend', clearNearby);
    return () => {
      map.off('movestart', hideHeat);
      map.off('moveend resize', finish);
      map.off('moveend', clearNearby);
    };
  }, [reports, layer, onSelect]);

  const locate = () => {
    if (!navigator.geolocation) return setLocationError('Location is unavailable on this device.');
    const request = ++locationRequest.current;
    setLocationError('');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const map = mapRef.current;
      if (locationRequest.current !== request || !map) return;
      const point = [coords.latitude, coords.longitude];
      userLocation.current?.remove();
      userLocation.current = L.circleMarker(point, { radius: 7, color: '#fff', weight: 2, fillColor: '#0875b9', fillOpacity: 1 })
        .bindTooltip('Your current location').addTo(map);
      map.setView(point, 15, { animate: motion() });
    }, () => {
      if (locationRequest.current === request) setLocationError('Could not find your location. Check location permissions and try again.');
    }, { timeout: 10000 });
  };

  return (
    <div className="urban-map-canvas">
      <div ref={node} className="urban-map-tiles" aria-label="Interactive civic report map" />
      {layer !== 'reports' && <canvas ref={heat} className="urban-map-heat" aria-hidden="true" />}
      <div className="urban-map-zoom" aria-label="Map controls">
        <button type="button" aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn()}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut()}>−</button>
        {!preview && <button type="button" aria-label="Use my location" onClick={locate}><Icon name="locate-fixed" /></button>}
      </div>
      {(tileError || locationError) && (
        <div className="urban-map-notice" role="status">
          {locationError || 'Some map tiles are unavailable.'}
          {locationError
            ? <button type="button" onClick={() => setLocationError('')}>Dismiss</button>
            : <button type="button" onClick={() => { setTileError(false); tilesRef.current?.redraw(); }}>Retry</button>}
        </div>
      )}
      {nearby.length > 0 && (
        <div className="urban-map-overlap">
          <button type="button" onClick={() => setNearby([])}>Close</button>
          {nearby.map(report => <button key={report.id} type="button" onClick={() => { setNearby([]); onSelect(report); }}>{report.title || report.id}</button>)}
        </div>
      )}
    </div>
  );
}

export function LocationPicker({ target, onPick }) {
  const node = useRef(null);
  const mapRef = useRef(null);
  const initial = useRef(target);

  useEffect(() => {
    const view = initial.current;
    const map = L.map(node.current, { zoomControl: false }).setView(view?.center || [30.4, 69.3], view?.zoom || 5);
    if (view?.bounds?.length > 1) map.fitBounds(view.bounds, { padding: [20, 20] });
    mapRef.current = map;
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    addBasemap(map);
    map.on('click', ({ latlng }) => map.panTo(latlng, { animate: false }));
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(node.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !target) return;
    if (target.bounds?.length > 1) map.fitBounds(target.bounds, { padding: [20, 20], animate: false });
    else if (target.center && !map.getCenter().equals(target.center)) map.setView(target.center, target.zoom || 15, { animate: false });
  }, [target]);

  return (
    <div className="location-picker relative h-72 w-full overflow-hidden uf-panel">
      <div ref={node} className="h-full w-full" aria-label="Move the map to adjust the report pin" />
      <Icon name="map-pin" className="location-picker-pin w-9 h-9" />
      <button className="urban-pin-confirm uf-button" type="button" onClick={() => {
        const point = mapRef.current?.getCenter();
        if (point) onPick(point.lat, point.lng);
      }}>Use pin location</button>
    </div>
  );
}
