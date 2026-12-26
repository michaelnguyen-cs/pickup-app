// Who is signed in. Browsing never needs an account, so screens call gate()
// only when someone joins, hosts, follows or checks in.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createNavigationContainerRef } from '@react-navigation/native';
import { api, type Profile } from '../lib/api';
import { turnOffPush, turnOnPush } from '../lib/push';
import { supabase } from '../lib/supabase';
import type { Screens } from '../navigation';

export const nav = createNavigationContainerRef<Screens>();

type Session = {
  ready: boolean; signedIn: boolean; profile: Profile | null;
  refresh: () => Promise<Profile | null>;
  signOut: () => Promise<void>;
  /** Runs the action now, or right after sign-in is finished. */
  gate: (reason: string, action: () => unknown) => Promise<void>;
  /** The sign-in screen calls this when everything it needs is done. */
  finish: () => void;
};
const Context = createContext<Session | null>(null);
export const useSession = () => useContext(Context)!;
export const isReadyToPlay = (p: Profile | null) => !!p?.is_adult && !!p.first_name;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [checked, setChecked] = useState(false);
  const waiting = useRef<(() => unknown) | null>(null);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    const mine = await api.myProfile().catch(() => undefined);
    if (mine !== undefined) setProfile(mine);
    return mine ?? null;
  }, []);

  useEffect(() => {
    if (userId === undefined) return;
    if (userId === null) { setProfile(null); setChecked(true); return; }
    void refresh().then(() => setChecked(true));
    void turnOnPush(false);
  }, [userId, refresh]);

  const value = useMemo<Session>(() => ({
    ready: checked, signedIn: !!userId, profile, refresh,
    signOut: async () => { await turnOffPush(); await supabase.auth.signOut({ scope: 'local' }); },
    gate: async (reason, action) => {
      const mine = userId ? profile ?? (await refresh()) : null;
      if (isReadyToPlay(mine)) { await action(); return; }
      waiting.current = action;
      nav.navigate('SignIn', { reason });
    },
    finish: () => {
      const next = waiting.current;
      waiting.current = null;
      if (nav.canGoBack()) nav.goBack(); else nav.reset({ index: 0, routes: [{ name: 'Tabs' }] });
      // Give the screen underneath a moment to come back before it acts.
      if (next) setTimeout(() => void next(), 50);
    },
  }), [checked, userId, profile, refresh]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
