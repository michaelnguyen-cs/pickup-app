import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import { api, type Level, type Place, type Sport } from '../lib/api';
import { turnOnPush } from '../lib/push';
import { addDays, atLocal, dayLabel, dayOf, isoDay, minutesOf, timeOf } from '../lib/time';
import { LEVEL_NAME, miles, SPORT_NAME, SPORTS, words } from '../lib/words';
import { useArea } from '../state/area';
import { nav, useSession } from '../state/session';
import { useAct } from '../ui/actions';
import { Body, Button, Chip, Choices, Field, Link, Notice, Page, Row, Rule, Section, Small, Stepper, Title, Toggle } from '../ui/kit';
import { CourtMark } from '../ui/marks';
import { space, tape } from '../ui/theme';

const USUAL: Record<Sport, { limit: number; minimum: number }> = { basketball: { limit: 10, minimum: 6 }, volleyball: { limit: 12, minimum: 8 }, pickleball: { limit: 8, minimum: 4 } };
const TIMES = Array.from({ length: 35 }, (_, i) => 6 * 60 + i * 30); // 6:00 AM to 11:00 PM

export function HostScreen({ route }: { route: RouteProp<{ Host: { venueId?: string; venueName?: string } | undefined }, 'Host'> }) {
  const { sports } = useArea();
  const { gate } = useSession();
  const { act, note } = useAct();
  const [place, setPlace] = useState<{ id: string; name: string } | null>(null);
  const [sport, setSport] = useState<Sport>(sports[0] ?? 'basketball');
  const [day, setDay] = useState(0);
  const [start, setStart] = useState(19 * 60);
  const [lasts, setLasts] = useState(120);
  const [size, setSize] = useState(USUAL[sport]);
  const [level, setLevel] = useState<Level>('any');
  const [cost, setCost] = useState('');
  const [text, setText] = useState('');
  const [weekly, setWeekly] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const times = useRef<ComponentRef<typeof ScrollView>>(null);

  const { venueId, venueName } = route.params ?? {};
  useEffect(() => { if (venueId && venueName) setPlace({ id: venueId, name: venueName }); }, [venueId, venueName]);

  const now = new Date();
  const today = dayOf(now);
  const startsAt = atLocal(addDays(today, day), start);
  const past = startsAt <= now;
  const cents = cost.trim() === '' ? null : Math.round(Number(cost.replace('$', '')) * 100);
  const badCost = cents !== null && (!Number.isFinite(cents) || cents < 0 || cents > 10000);
  const pickSport = (s: Sport) => { setSport(s); setSize(USUAL[s]); };

  const post = () => gate('to post your game', () => act(async () => {
    const id = await api.host({ venueId: place!.id, sport, startsAt, endsAt: new Date(startsAt.getTime() + lasts * 60_000), limit: size.limit, minimum: size.minimum, level, note: text, costCents: cents, weekly });
    void turnOnPush(true);
    setPlace(null); setText(''); setCost(''); setWeekly(false); setAllowed(false); setDay(0);
    nav.navigate('Game', { id });
  }));
  const missing = !place ? 'Pick a place first.' : past ? 'That time has passed. Pick a later one.' : badCost ? 'Enter a cost from $0 to $100, or leave it blank.' : !allowed ? 'Confirm that you’re allowed to use the court.' : null;

  return (
    <Page top footer={<>{note}{missing && <Small tone="soft">{missing}</Small>}<Button label={weekly ? 'Post weekly run' : 'Post game'} disabled={!!missing} onPress={post} /></>}>
      <Title>Host a game</Title>
      <Section title="Sport">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>{SPORTS.map((s) => <Chip key={s} label={SPORT_NAME[s]} on={s === sport} paint={tape[s]} onPress={() => pickSport(s)} mark={<CourtMark sport={s} size={20} stroke={s === sport ? '#fff' : undefined} />} />)}</View>
      </Section>
      <Section title="Place">
        {place ? <Row style={{ justifyContent: 'space-between' }}><Body style={{ flex: 1 }}>{place.name}</Body><Link label="Change" onPress={() => setPlace(null)} /></Row> : <PlaceSearch sport={sport} onPick={setPlace} />}
      </Section>
      <Section title="Day">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>
          {Array.from({ length: 28 }, (_, i) => <Chip key={i} label={dayLabel(atLocal(addDays(today, i), 12 * 60).toISOString())} on={day === i} onPress={() => setDay(i)} />)}
        </ScrollView>
      </Section>
      <Section title="Start time">
        <ScrollView ref={times} horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}>
          {TIMES.map((m) => (
            <View key={m} onLayout={m === 18 * 60 ? (e) => times.current?.scrollTo({ x: e.nativeEvent.layout.x - space.l, animated: false }) : undefined}>
              <Chip label={timeOf(atLocal(addDays(today, day), m).toISOString())} on={start === m} onPress={() => setStart(m)} />
            </View>
          ))}
        </ScrollView>
        {day === 0 && minutesOf(now) > start && <Small tone="alert">That time has passed today.</Small>}
        <Choices label="How long" options={[60, 90, 120, 150, 180]} value={lasts} onChange={setLasts} names={(m) => (m === 60 ? '1 hour' : `${m / 60} hours`)} />
      </Section>
      <Section title="Players">
        <Stepper label="Most players" value={size.limit} min={2} max={40} onChange={(limit) => setSize({ limit, minimum: Math.min(size.minimum, limit) })} />
        <Stepper label="Fewest to go ahead" value={size.minimum} min={2} max={size.limit} onChange={(minimum) => setSize({ ...size, minimum })} />
        <Small tone="soft">With fewer than this two hours before, the game is called off and everyone is told.</Small>
        <Choices label="Level" options={['any', 'beginner', 'intermediate', 'advanced'] as const} value={level} onChange={setLevel} names={(l) => LEVEL_NAME[l]} />
      </Section>
      <Section title="Details">
        <Field label="Cost per player" hint="Enter 0 if it’s free. Leave blank if you’re not sure." value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="$" />
        <Field label="Note" hint="No phone numbers or links." value={text} onChangeText={setText} maxLength={200} multiline placeholder="Full court if we get ten" />
        <Toggle label="Repeat every week" detail={`Every ${new Date(`${isoDay(addDays(today, day))}T12:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })} at the same time. People join one week at a time.`} on={weekly} onPress={setWeekly} />
        <Toggle label="I’m allowed to use this court" detail="Some school and gym courts need permission." on={allowed} onPress={setAllowed} />
      </Section>
    </Page>
  );
}

function PlaceSearch({ sport, onPick }: { sport: Sport; onPick: (p: { id: string; name: string }) => void }) {
  const { area } = useArea();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => api.findPlaces(query, query.trim() ? null : sport, area, true).then((p) => { if (current) { setFound(p.slice(0, 8)); setProblem(null); } }).catch((e) => { if (current) setProblem(words(e)); }), 250);
    return () => { current = false; clearTimeout(timer); };
  }, [query, sport, area]);
  return (
    <View style={{ gap: space.s }}>
      <Field label="Search by name or town" value={query} onChangeText={setQuery} autoCorrect={false} hint="Games have to be at a listed place, never at someone’s home." />
      {problem && <Notice tone="alert">{problem}</Notice>}
      {found?.length === 0 && <Body>No places match. Try the town name.</Body>}
      {found?.map((p) => (
        <View key={p.id}>
          <Row style={{ justifyContent: 'space-between', minHeight: 56 }}>
            <View style={{ flex: 1 }}><Body>{p.name}</Body><Small tone="soft">{[p.town, p.meters !== null && area?.exact ? miles(p.meters) : null, !p.sports.length ? 'sports not confirmed' : p.sports.includes(sport) ? null : `no ${SPORT_NAME[sport].toLowerCase()} court listed`].filter(Boolean).join(', ')}</Small></View>
            <Button label="Pick" kind="plain" onPress={() => onPick(p)} />
          </Row>
          <Rule />
        </View>
      ))}
    </View>
  );
}
