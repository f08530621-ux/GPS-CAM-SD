import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';

interface MapPickerProps {
  initialLatitude: number;
  initialLongitude: number;
  onUse: (latitude: number, longitude: number) => void;
  onClose: () => void;
}

export default function MapPicker({ initialLatitude, initialLongitude, onUse, onClose }: MapPickerProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const [point, setPoint] = useState({ latitude: initialLatitude, longitude: initialLongitude });
  const [mapError, setMapError] = useState('');
  const pointRef = useRef(point);
  pointRef.current = point;

  useEffect(() => {
    let disposed = false;
    let clickHandler: ((event: { latlng: { lat: number; lng: number } }) => void) | undefined;
    let resizeTimer: number | undefined;

    void import('leaflet').then((L) => {
      if (disposed || !elementRef.current) return;
      const map = L.map(elementRef.current, { zoomControl: true, scrollWheelZoom: true }).setView([initialLatitude, initialLongitude], 13);
      const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);
      tiles.on('tileerror', () => {
        if (!disposed) setMapError('Some map tiles could not be loaded. You can still enter coordinates manually.');
      });
      tiles.on('load', () => {
        if (!disposed) setMapError('');
      });
      const marker = L.circleMarker([initialLatitude, initialLongitude], {
        radius: 9, color: '#0f715e', weight: 3, fillColor: '#67d7b3', fillOpacity: 0.95
      }).addTo(map);
      clickHandler = (event) => {
        const next = { latitude: event.latlng.lat, longitude: event.latlng.lng };
        setPoint(next);
        marker.setLatLng([next.latitude, next.longitude]);
      };
      map.on('click', clickHandler);
      mapRef.current = map;
      resizeTimer = window.setTimeout(() => map.invalidateSize(), 100);
    }).catch(() => {
      if (!disposed) setMapError('The interactive map could not be loaded. Enter coordinates manually instead.');
    });

    return () => {
      disposed = true;
      if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
      if (mapRef.current && clickHandler) mapRef.current.off('click', clickHandler);
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [initialLatitude, initialLongitude]);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="map-modal" role="dialog" aria-modal="true" aria-labelledby="map-title">
        <div className="modal-heading">
          <div><span className="eyebrow">LOCATION PICKER</span><h2 id="map-title">Choose on map</h2></div>
          <button className="icon-button" onClick={onClose} aria-label="Close map">×</button>
        </div>
        <div className="map-frame" ref={elementRef}>
          {mapError && <div className="map-load-error" role="status">{mapError}</div>}
        </div>
        <div className="map-footer">
          <div><b>{point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}</b><span>Tap anywhere on the map to move the pin.</span></div>
          <button className="button button-primary" onClick={() => onUse(pointRef.current.latitude, pointRef.current.longitude)}>Use this location</button>
        </div>
      </section>
    </div>
  );
}
