import type { Bounds } from '../lib/api';
import type { Pin } from './pins';

export type CourtMapProps = {
  center: { latitude: number; longitude: number };
  pins: Pin[];
  selected: string | null;
  onPin: (pin: Pin) => void;
  onMove: (bounds: Bounds, zoom: number) => void;
};
// OpenFreeMap is free, needs no key and allows commercial use. Set another style to switch.
export const MAP_STYLE = process.env.EXPO_PUBLIC_MAP_STYLE ?? 'https://tiles.openfreemap.org/styles/positron';
export const START_ZOOM = 10.3; // about a 10 mile drive in each direction
