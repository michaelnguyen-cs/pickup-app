// The website version of the same map.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable } from 'react-native';
import * as maplibre from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TOWN_ZOOM } from './pins';
import { pinLabel, PinView } from './PinView';
import { MAP_STYLE, START_ZOOM, type CourtMapProps } from './types';

maplibre.setWorkerUrl('/maplibre-gl-worker.mjs'); // copied into public/ when packages install

export function CourtMap({ center, pins, selected, onPin, onMove }: CourtMapProps) {
  const holder = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibre.Map | null>(null);
  const move = useRef(onMove);
  move.current = onMove;

  useEffect(() => {
    const m = new maplibre.Map({ container: holder.current!, style: MAP_STYLE, center: [center.longitude, center.latitude], zoom: START_ZOOM, dragRotate: false, pitchWithRotate: false });
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
    m.on('moveend', () => { const b = m.getBounds(); move.current({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, m.getZoom()); });
    setMap(m);
    return () => m.remove();
    // The map is created once. Later moves go through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { map?.easeTo({ center: [center.longitude, center.latitude], zoom: START_ZOOM, duration: 400 }); }, [map, center.latitude, center.longitude]);

  return (
    <div ref={holder} role="region" aria-label="Map" style={{ position: 'absolute', inset: 0 }}>
      {map && pins.map((pin) => (
        <WebPin key={pin.key} map={map} longitude={pin.longitude} latitude={pin.latitude} front={pin.type !== 'court'}>
          <Pressable accessibilityRole="button" accessibilityLabel={pinLabel(pin)} style={{ padding: 5 }} onPress={() => {
            if (pin.type === 'town') map.easeTo({ center: [pin.longitude, pin.latitude], zoom: TOWN_ZOOM + 2 });
            onPin(pin);
          }}><PinView pin={pin} selected={pin.key === selected} /></Pressable>
        </WebPin>
      ))}
    </div>
  );
}

function WebPin({ map, longitude, latitude, front, children }: { map: maplibre.Map; longitude: number; latitude: number; front: boolean; children: React.ReactNode }) {
  const [element] = useState(() => document.createElement('div'));
  useEffect(() => {
    element.style.zIndex = front ? '2' : '1';
    const marker = new maplibre.Marker({ element }).setLngLat([longitude, latitude]).addTo(map);
    return () => { marker.remove(); };
  }, [map, element, longitude, latitude, front]);
  return createPortal(children, element);
}
