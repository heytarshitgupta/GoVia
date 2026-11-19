import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { DEFAULT_CENTER } from '../utils/locations.js';

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; OpenStreetMap contributors';

function createIcon(kind) {
  const extra = kind === 'driver' ? '<span class="driver-pin-pulse"></span>' : '';
  return L.divIcon({
    className: '',
    html: `<span class="driver-pin-wrap">${extra}<span class="gv-pin gv-pin-${kind}"></span></span>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

export default function MapView({
  markers = [],
  route = null,
  center = DEFAULT_CENTER,
  zoom = 11,
  height = '',
  onMapClick,
  fitMarkers = true,
  legend = false,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const lineRef = useRef(null);
  const clickRef = useRef(onMapClick);
  const markersKeyRef = useRef('');
  const [tilesFailed, setTilesFailed] = useState(false);

  clickRef.current = onMapClick;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: true,
      attributionControl: true,
    });

    const tiles = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: ATTRIBUTION,
    });
    let tileErrors = 0;
    tiles.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 4) setTilesFailed(true);
    });
    tiles.addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    lineRef.current = L.layerGroup().addTo(map);
    map.on('click', (event) => {
      if (clickRef.current) clickRef.current({ latitude: event.latlng.lat, longitude: event.latlng.lng });
    });
    mapRef.current = map;

    const resize = () => map.invalidateSize();
    const timer = window.setTimeout(resize, 60);
    window.addEventListener('resize', resize);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', resize);
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds = [];
    markers.forEach((marker) => {
      if (!Number.isFinite(marker.latitude) || !Number.isFinite(marker.longitude)) return;
      const point = [marker.latitude, marker.longitude];
      bounds.push(point);
      const leafletMarker = L.marker(point, {
        icon: createIcon(marker.kind || 'pickup'),
        title: marker.label || '',
        interactive: true,
      });
      if (marker.label) {
        leafletMarker.bindTooltip(marker.label, { direction: 'top', offset: [0, -10], opacity: 0.95 });
      }
      leafletMarker.addTo(layer);
    });

    const key = markers.map((marker) => marker.id).join(',');
    const keyChanged = key !== markersKeyRef.current;
    markersKeyRef.current = key;

    if (fitMarkers && bounds.length > 1 && keyChanged) {
      map.fitBounds(bounds, { padding: [46, 46], maxZoom: 14 });
    } else if (bounds.length === 1 && keyChanged) {
      map.setView(bounds[0], Math.max(map.getZoom(), 12));
    }
  }, [markers, fitMarkers]);

  useEffect(() => {
    const map = mapRef.current;
    const line = lineRef.current;
    if (!map || !line) return;
    line.clearLayers();
    if (route && route.length > 1) {
      L.polyline(route.map((point) => [point.latitude, point.longitude]), {
        color: '#17181a',
        weight: 3,
        opacity: 0.75,
        dashArray: '7 7',
      }).addTo(line);
    }
  }, [route]);

  return (
    <div className="map-panel">
      <div ref={containerRef} className={`map-canvas ${height}`} />
      {legend && (
        <div className="map-legend">
          <span><span className="legend-swatch" style={{ background: 'var(--ink)' }} /> Pickup</span>
          <span><span className="legend-swatch" style={{ background: 'var(--red)' }} /> Destination</span>
          <span><span className="legend-swatch" style={{ background: 'var(--green)' }} /> Driver</span>
        </div>
      )}
      <div className="map-overlay-note">
        {tilesFailed
          ? 'Map tiles unavailable — location presets and coordinates still work.'
          : 'Illustrative straight-line approximation. Map data © OpenStreetMap.'}
      </div>
    </div>
  );
}
