// iPhone and Android.
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { Camera, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { TOWN_ZOOM } from './pins';
import { pinLabel, PinView } from './PinView';
import { MAP_STYLE, START_ZOOM, type CourtMapProps } from './types';

export function CourtMap({ center, pins, selected, onPin, onMove }: CourtMapProps) {
  const camera = useRef<CameraRef>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    camera.current?.easeTo({ center: [center.longitude, center.latitude], zoom: START_ZOOM, duration: 400 });
  }, [center.latitude, center.longitude]);
  return (
    <Map style={{ flex: 1 }} mapStyle={MAP_STYLE} touchPitch={false} touchRotate={false}
      onRegionDidChange={(e) => { const { bounds: [west, south, east, north], zoom } = e.nativeEvent; onMove({ west, south, east, north }, zoom); }}>
      <Camera ref={camera} initialViewState={{ center: [center.longitude, center.latitude], zoom: START_ZOOM }} />
      {pins.map((pin) => (
        <Marker key={pin.key} id={pin.key} lngLat={[pin.longitude, pin.latitude]} onPress={() => {
          if (pin.type === 'town') camera.current?.easeTo({ center: [pin.longitude, pin.latitude], zoom: TOWN_ZOOM + 2, duration: 400 });
          onPin(pin);
        }}>
          <View accessible accessibilityRole="button" accessibilityLabel={pinLabel(pin)} style={{ padding: 5 }}><PinView pin={pin} selected={pin.key === selected} /></View>
        </Marker>
      ))}
    </Map>
  );
}
