import { useLayoutEffect } from 'react';
import { View } from 'react-native';
import { api, type Item, type Venue } from '../lib/api';
import { directions, openLink } from '../lib/device';
import { turnOnPush } from '../lib/push';
import { dayLabel, shortDate } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { ages, JOIN_NAME, priceOf, SPORT_NAME, WHO_NAME } from '../lib/words';
import type { Props } from '../navigation';
import { useSession } from '../state/session';
import { useAct } from '../ui/actions';
import { Facts } from '../ui/Facts';
import { ItemRow } from '../ui/ItemRow';
import { Body, Button, Heading, Link, Loaded, Page, Row, Rule, Section, Small, Title } from '../ui/kit';
import { space } from '../ui/theme';
import { openItem } from './TodayScreen';

export const ruleFacts = (r: Pick<Item, 'who' | 'price_cents' | 'price_note' | 'age_min' | 'age_max' | 'how_to_join'>): [string, string | null][] => [
  ['Who', WHO_NAME[r.who]], ['Price', [priceOf(r.price_cents), r.price_note].filter(Boolean).join('. ')], ['Ages', ages(r.age_min, r.age_max)], ['Join', JOIN_NAME[r.how_to_join]],
];
const UNKNOWN = { who: 'unknown', price_cents: null, price_note: null, age_min: null, age_max: null, how_to_join: 'unknown' } as const;

function courtWords(c: Venue['courts'][number]) {
  const count = c.court_count === null ? SPORT_NAME[c.sport] : `${c.court_count} ${SPORT_NAME[c.sport].toLowerCase()} ${c.court_count === 1 ? 'court' : 'courts'}`;
  return [count, c.surface, c.has_lights === true ? 'lights' : c.has_lights === false ? 'no lights' : null].filter(Boolean).join(', ');
}

export function VenueScreen({ route, navigation }: Props<'Venue'>) {
  const { id } = route.params;
  const load = useLoad(() => api.venue(id), [id], 60_000);
  const { gate } = useSession();
  const { act, note } = useAct();
  const name = load.data?.name;
  useLayoutEffect(() => { if (name) navigation.setOptions({ title: name }); }, [name, navigation]);

  return (
    <Loaded load={load} missing="This place isn’t listed any more.">{(v) => {
      const next = v.week[0];
      const hostHere = () => navigation.navigate('Tabs', { screen: 'Host', params: { venueId: v.id, venueName: v.name } });
      return (
        <Page onRefresh={load.reload} footer={<>
          {note}
          <Row>
            <Button label={v.following ? 'Following' : 'Follow'} kind="plain" style={{ flex: 1 }} hint="Get an alert when a game is posted here"
              onPress={() => gate('to follow this place', () => act(async () => { await api.followVenue(v.id, !v.following); if (!v.following) void turnOnPush(true); await load.reload(); }))} />
            {v.hosting_allowed && <Button label="Host here" style={{ flex: 1 }} onPress={hostHere} />}
          </Row>
        </>}>
          <View style={{ gap: space.xs }}>
            <Title>{v.name}</Title>
            <Body>{[v.address, v.town].filter((x, i) => x && !(i === 1 && v.address?.includes(v.town))).join(', ')}{v.is_indoor === null ? '' : v.is_indoor ? '. Indoor' : '. Outdoor'}</Body>
            <Small tone="soft">{v.people_here ? `${v.people_here} checked in now` : next ? `Next: ${dayLabel(next.starts_at, v.time_zone)}` : 'Nothing posted in the next 7 days'}</Small>
            <Row style={{ gap: space.l, flexWrap: 'wrap' }}>
              <Link label="Directions" onPress={() => directions(v)} />
              {v.gym?.website && <Link label="Website" onPress={() => openLink(v.gym!.website!)} />}
              {v.gym?.phone && <Link label={`Call ${v.gym.phone}`} onPress={() => openLink(`tel:${v.gym!.phone}`)} />}
            </Row>
          </View>
          {v.gym && <Section title="Getting in"><Facts rows={ruleFacts(v.rules ?? UNKNOWN)} />{v.rules?.join_url && <Link label="Sign up or reserve" onPress={() => openLink(v.rules!.join_url!)} />}</Section>}
          <Section title="Next 7 days">
            {!v.week.length && <Body>{v.gym ? 'No checked schedule right now. Call before you go.' : 'No games posted. Be the first to host one here.'}</Body>}
            <View style={{ marginHorizontal: -space.l }}>
              {v.week.map((i, n) => (
                <View key={i.kind + i.id + i.on_date}>
                  {(n === 0 || v.week[n - 1].on_date !== i.on_date) && <Heading style={{ fontSize: 18, paddingHorizontal: space.l, paddingTop: space.s }}>{dayLabel(i.starts_at, v.time_zone)}</Heading>}
                  <ItemRow item={i} showPlace={false} onPress={() => (i.kind === 'court' ? undefined : openItem(i))} /><Rule />
                </View>
              ))}
            </View>
          </Section>
          <Section title="Courts">{v.courts.length ? v.courts.map((c) => <Body key={c.sport}>{courtWords(c)}</Body>) : <Body>Court details aren’t confirmed yet.</Body>}</Section>
          <View style={{ gap: space.xs }}>
            <Small tone="soft">{v.last_verified_at ? `Checked ${shortDate(v.last_verified_at, v.time_zone)}. ` : ''}{v.source === 'osm' ? 'Court location © OpenStreetMap contributors.' : ''}</Small>
            <Link label="Something wrong here?" onPress={() => navigation.navigate('Correct', { venueId: v.id, venueName: v.name })} />
          </View>
        </Page>
      );
    }}</Loaded>
  );
}
