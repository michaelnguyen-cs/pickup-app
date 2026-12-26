import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { api, type Town } from '../lib/api';
import { whereAmI } from '../lib/device';
import { words } from '../lib/words';
import type { Area } from '../state/area';
import { Body, Button, Field, Notice, Rule, Small } from './kit';
import { space } from './theme';

/** A town works as well as sharing a location, and nobody is asked twice. */
export function AreaPicker({ onPick }: { onPick: (area: Area) => void }) {
  const [query, setQuery] = useState('');
  const [towns, setTowns] = useState<Town[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => api.findTowns(query).then((t) => { if (current) { setTowns(t); setNote(query && !t.length ? 'No places listed in that town yet. Try one nearby.' : null); } })
      .catch((e) => { if (current) setNote(words(e)); }), 250);
    return () => { current = false; clearTimeout(timer); };
  }, [query]);
  return (
    <View style={{ gap: space.m }}>
      <Button label="Use my location" onPress={async () => {
        const spot = await whereAmI();
        if (spot) onPick({ label: 'Near you', ...spot, exact: true }); else setNote('Location is off. Type a town instead.');
      }} />
      <Field label="Or type a town" value={query} onChangeText={setQuery} autoCorrect={false} autoCapitalize="words" placeholder="Town" returnKeyType="search" />
      {note && <Notice>{note}</Notice>}
      <View>
        {towns.map((t) => (
          <View key={t.town + t.state}>
            <Pressable accessibilityRole="button" onPress={() => onPick({ label: t.town, latitude: t.latitude, longitude: t.longitude, exact: false })}
              style={({ pressed }) => ({ minHeight: 52, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Body>{t.town}, {t.state}</Body><Small tone="soft">{t.places === 1 ? '1 place' : `${t.places} places`}</Small>
            </Pressable>
            <Rule />
          </View>
        ))}
      </View>
    </View>
  );
}
