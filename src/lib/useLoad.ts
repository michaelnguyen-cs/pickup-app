import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

export type Load<T> = { data: T | undefined; error: unknown; reload: () => Promise<void> };

/** Loads when the screen is open, again whenever it comes back into view, and on a timer if asked. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], everyMs?: number): Load<T> {
  const [state, setState] = useState<{ data: T | undefined; error: unknown }>({ data: undefined, error: null });
  const latest = useRef(0);
  const focused = useIsFocused();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    const mine = ++latest.current; // a slow old answer never replaces a newer one
    try {
      const data = await run();
      if (mine === latest.current) setState({ data, error: null });
    } catch (error) {
      if (mine === latest.current) setState((s) => ({ data: s.data, error }));
    }
  }, [run]);
  useEffect(() => {
    if (!focused) return;
    void reload();
    const timer = everyMs ? setInterval(() => { if (AppState.currentState !== 'background') void reload(); }, everyMs) : undefined;
    const back = AppState.addEventListener('change', (s) => { if (s === 'active') void reload(); });
    return () => { clearInterval(timer); back.remove(); };
  }, [focused, reload, everyMs]);
  return { ...state, reload };
}
