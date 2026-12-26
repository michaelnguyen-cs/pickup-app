// Where to look and which sports. Kept on this phone only.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Sport } from '../lib/api';

export type Area = { label: string; latitude: number; longitude: number; exact: boolean };
type Saved = { area: Area | null; sports: Sport[] };
type Value = Saved & { ready: boolean; save: (next: Partial<Saved>) => void };
const KEY = 'pickup.area.1';
const Context = createContext<Value | null>(null);
export const useArea = () => useContext(Context)!;

export function AreaProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>({ area: null, sports: [] });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(KEY).then((text) => { if (text) setSaved(JSON.parse(text)); }).catch(() => undefined).finally(() => setReady(true));
  }, []);
  const value = useMemo<Value>(() => ({
    ...saved, ready,
    save: (next) => setSaved((old) => {
      const all = { ...old, ...next };
      AsyncStorage.setItem(KEY, JSON.stringify(all)).catch(() => undefined);
      return all;
    }),
  }), [saved, ready]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
