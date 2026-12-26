import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { api, type Bounds, type CourtPin, type Item, type Level, type Sport } from '../lib/api';
import { dayLabel, timeOf, windowFor, type When } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { LEVEL_NAME, SPORT_NAME, SPORTS, STATE_MEANS, STATE_NAME, words } from '../lib/words';
import { CourtMap } from '../map/CourtMap';
import { boundsAround, COURT_ZOOM, metersBetween, pinsFor, RANK, type Pin } from '../map/pins';
import { START_ZOOM } from '../map/types';
import { nav } from '../state/session';
import { useArea, type Area } from '../state/area';
import { ItemRow } from '../ui/ItemRow';
import { Body, Button, Chip, Choices, Heading, Link, Notice, Rule, Small, Toggle, wrapStyle } from '../ui/kit';
import { CourtMark, Tape } from '../ui/marks';
import { color, font, space, tape, TOUCH } from '../ui/theme';
import { Welcome } from '../ui/Welcome';

const WHENS: { id: When; label: string }[] = [{ id: 'now', label: 'Now' }, { id: 'today', label: 'Today' }, { id: 'tomorrow', label: 'Tomorrow' }, { id: 'weekend', label: 'Weekend' }, { id: 'week', label: 'Next 7 days' }];
type More = { free: boolean; notMembers: boolean; where: 'any' | 'indoor' | 'outdoor'; level: Level };
const NO_FILTERS: More = { free: false, notMembers: false, where: 'any', level: 'any' };
type List = { items: Item[]; next: Item[]; savedAt: string | null };
const SAVED = 'pickup.list.1';

export function TodayScreen() {
  const { ready, area } = useArea();
  if (!ready) return <View style={{ flex: 1, backgroundColor: color.paper }} />;
  return area ? <Today key={`${area.latitude},${area.longitude}`} area={area} /> : <Welcome />;
}

export function openItem(item: Item) {
  if (item.kind === 'game') nav.navigate('Game', { id: item.id });
  else if (item.kind === 'court') nav.navigate('Venue', { id: item.venue_id });
  else nav.navigate('Session', { venueId: item.venue_id, id: item.id, date: item.on_date });
}

const passes = (i: Item, f: More) => (!f.free || i.price_cents === 0) && (!f.notMembers || !['members', 'residents', 'students'].includes(i.who))
  && (f.where === 'any' || i.is_indoor === (f.where === 'indoor')) && (f.level === 'any' || i.level === null || i.level === 'any' || i.level === f.level);

function Today({ area }: { area: Area }) {
  const { sports, save } = useArea();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width >= 900;
  const [when, setWhen] = useState<When>('today');
  const [view, setView] = useState<{ bounds: Bounds; zoom: number }>({ bounds: boundsAround(area.latitude, area.longitude), zoom: START_ZOOM });
  const [more, setMore] = useState<More>(NO_FILTERS);
  const [showCourts, setShowCourts] = useState(false);
  const [open, setOpen] = useState(false);
  const [mapOn, setMapOn] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [courts, setCourts] = useState<CourtPin[]>([]);
  const [pulling, setPulling] = useState(false);
  const list = useRef<FlatList<Item>>(null);

  const load = useLoad<List>(async () => {
    const wanted = sports.length ? sports : null;
    const ask = (w: When) => { const { from, to } = windowFor(w); return api.whatsOn(from, to, wanted, view.bounds); };
    try {
      const items = await ask(when);
      const fresh: List = { items, next: items.length || when === 'week' ? [] : (await ask('week')).slice(0, 3), savedAt: null };
      AsyncStorage.setItem(SAVED, JSON.stringify({ ...fresh, savedAt: new Date().toISOString() })).catch(() => undefined);
      return fresh;
    } catch (error) {
      // No signal: show the last list, and say when it was saved.
      const saved = await AsyncStorage.getItem(SAVED).catch(() => null);
      const old: List | null = saved ? JSON.parse(saved) : null;
      const items = old?.items.filter((i) => new Date(i.ends_at) > new Date()) ?? [];
      if (!old || !items.length) throw error;
      return { items, next: [], savedAt: old.savedAt };
    }
  }, [when, sports.join(), view.bounds], 60_000);

  const wantCourts = showCourts || view.zoom >= COURT_ZOOM;
  useEffect(() => {
    if (wantCourts) api.courtsInView(view.bounds, sports.length ? sports : null).then(setCourts).catch(() => undefined);
  }, [wantCourts, view.bounds, sports]);

  const items = useMemo(() => (load.data?.items ?? []).filter((i) => passes(i, more)), [load.data, more]);
  const pins = useMemo(() => pinsFor(items, wantCourts ? courts : [], view.zoom, showCourts), [items, courts, view.zoom, showCourts, wantCourts]);
  const filters = Number(more.free) + Number(more.notMembers) + Number(more.where !== 'any') + Number(more.level !== 'any') + Number(showCourts);
  const flip = (s: Sport) => save({ sports: sports.includes(s) ? sports.filter((x) => x !== s) : [...sports, s] });
  const total = load.data?.items[0]?.total ?? 0;

  const onPin = (pin: Pin) => {
    if (pin.type === 'court') return nav.navigate('Venue', { id: pin.key });
    if (pin.type === 'town') return;
    setSelected(pin.key);
    const index = items.findIndex((i) => i.venue_id === pin.key);
    if (index >= 0) list.current?.scrollToIndex({ index, viewPosition: 0, animated: true });
  };

  const header = (
    <View style={{ paddingTop: insets.top + space.s, gap: space.s, paddingBottom: space.m, backgroundColor: color.paper }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.l, gap: space.m }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Looking in ${area.label}. Change`} onPress={() => nav.navigate('Area')} style={{ flex: 1, minHeight: TOUCH, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontFamily: font.tallest, fontSize: 30, color: color.ink }}>{area.label}</Text>
            <Feather name="chevron-down" size={20} color={color.ink} />
          </View>
        </Pressable>
        <Link label={open ? 'Hide filters' : filters ? `Filters (${filters})` : 'Filters'} onPress={() => setOpen(!open)} />
        {!wide && <Link label={mapOn ? 'Hide map' : 'Show map'} onPress={() => setMapOn(!mapOn)} />}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>
        {SPORTS.map((s) => <Chip key={s} role="checkbox" label={SPORT_NAME[s]} on={sports.includes(s)} paint={tape[s]} onPress={() => flip(s)} mark={<CourtMark sport={s} size={20} stroke={sports.includes(s) ? color.paper : undefined} />} />)}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="radiogroup" contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>
        {WHENS.map((w) => <Chip key={w.id} label={w.label} on={when === w.id} onPress={() => { setWhen(w.id); setSelected(null); }} />)}
      </ScrollView>
      {open && (
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <Rule />
          <View style={wrapStyle}>
            <Chip role="checkbox" label="Free" on={more.free} onPress={() => setMore({ ...more, free: !more.free })} />
            <Chip role="checkbox" label="No membership needed" on={more.notMembers} onPress={() => setMore({ ...more, notMembers: !more.notMembers })} />
          </View>
          <Choices label="Indoor or outdoor" options={['any', 'indoor', 'outdoor'] as const} value={more.where} onChange={(where) => setMore({ ...more, where })} names={(v) => ({ any: 'Either', indoor: 'Indoor', outdoor: 'Outdoor' })[v]} />
          <Choices label="Level" options={['any', 'beginner', 'intermediate', 'advanced'] as const} value={more.level} onChange={(level) => setMore({ ...more, level })} names={(v) => LEVEL_NAME[v]} />
          <Toggle label="Show courts with nothing posted" on={showCourts} onPress={setShowCourts} />
          {filters > 0 && <Link label="Clear filters" onPress={() => { setMore(NO_FILTERS); setShowCourts(false); }} />}
        </View>
      )}
    </View>
  );

  const map = <View style={wide ? { flex: 1 } : { height: Math.round(height * 0.34) }}><CourtMap center={area} pins={pins} selected={selected} onPin={onPin} onMove={(bounds, zoom) => setView({ bounds, zoom })} /></View>;

  const empty = !load.data ? (load.error ? <View style={{ padding: space.l, gap: space.m }}><Notice tone="alert">{words(load.error)}</Notice><Button label="Try again" kind="plain" onPress={load.reload} /></View> : <ActivityIndicator style={{ margin: space.xxl }} color={color.ink} accessibilityLabel="Loading" />) : (
    <View style={{ paddingVertical: space.xl, gap: space.m }}>
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        <Heading>{load.data.items.length ? 'Nothing matches your filters' : when === 'now' ? 'Nothing in the next two hours' : when === 'today' ? 'Nothing else today' : 'Nothing posted yet'}</Heading>
        {load.data.items.length > 0 && <Link label="Clear filters" onPress={() => setMore(NO_FILTERS)} />}
        {!load.data.items.length && <Body>{load.data.next.length ? 'Next up here:' : 'Move the map to look farther out, show the courts, or host the first game.'}</Body>}
      </View>
      {!load.data.items.length && load.data.next.map((i) => (
        <View key={i.id + i.on_date}><Small tone="soft" style={{ paddingHorizontal: space.l }}>{dayLabel(i.starts_at, i.time_zone)}</Small><ItemRow item={i} onPress={() => openItem(i)} /></View>
      ))}
      {!load.data.items.length && <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        {!showCourts && <Button label="Show courts on the map" kind="plain" onPress={() => setShowCourts(true)} />}
        <Button label="Host a game" onPress={() => nav.navigate('Tabs', { screen: 'Host' })} />
      </View>}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: color.paper, flexDirection: wide ? 'row' : 'column' }}>
      <View style={wide ? { width: 460, borderRightWidth: 1, borderRightColor: color.line } : { flex: 1 }}>
        {header}
        {!wide && mapOn && map}
        {load.data?.savedAt && <Notice>{`No connection. This list was saved ${dayLabel(load.data.savedAt).toLowerCase()} at ${timeOf(load.data.savedAt)}.`}</Notice>}
        <FlatList ref={list} data={items} style={{ flex: 1 }} keyExtractor={(i) => i.kind + i.id + i.on_date} ItemSeparatorComponent={Rule}
          onScrollToIndexFailed={({ index, averageItemLength }) => list.current?.scrollToOffset({ offset: index * averageItemLength, animated: true })}
          refreshControl={Platform.OS === 'web' ? undefined : <RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await load.reload(); setPulling(false); }} />}
          renderItem={({ item, index }) => (
            <>
              {(index === 0 || items[index - 1].on_date !== item.on_date) && <Heading style={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.xs }}>{dayLabel(item.starts_at, item.time_zone)}</Heading>}
              <ItemRow item={item} selected={selected === item.venue_id} meters={area.exact ? metersBetween(area, item) : null} onPress={() => openItem(item)} />
            </>
          )}
          ListEmptyComponent={empty}
          ListFooterComponent={items.length ? <View style={{ padding: space.l, gap: space.l }}>
            {total > 200 && <Body>{`Showing the first 200 of ${total}. Zoom in to see the rest.`}</Body>}
            <Legend />
          </View> : undefined}
        />
      </View>
      {wide && map}
    </View>
  );
}

/** What each kind of tape means. */
function Legend() {
  return (
    <View style={{ gap: space.m }}>
      <Heading>How sure is it?</Heading>
      {RANK.map((state) => (
        <View key={state} style={{ flexDirection: 'row', gap: space.m }}>
          <Tape sport={null} state={state} />
          <View style={{ flex: 1 }}><Body>{STATE_NAME[state]}</Body><Small tone="soft">{STATE_MEANS[state]}</Small></View>
        </View>
      ))}
    </View>
  );
}
