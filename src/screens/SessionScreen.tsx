import { View } from 'react-native';
import { api } from '../lib/api';
import { directions, openLink, share } from '../lib/device';
import { dayAndTime, dayLabel, shortDate, timeRange } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { SPORT_NAME } from '../lib/words';
import type { Props } from '../navigation';
import { useAct } from '../ui/actions';
import { canCheckIn, CheckIn } from '../ui/CheckIn';
import { Facts } from '../ui/Facts';
import { StateWord } from '../ui/ItemRow';
import { Body, Button, Heading, Link, Loaded, Notice, Page, Row, Section, Small, Title } from '../ui/kit';
import { CourtMark } from '../ui/marks';
import { space } from '../ui/theme';
import { ruleFacts } from './VenueScreen';

export function SessionScreen({ route, navigation }: Props<'Session'>) {
  const { venueId, id, date } = route.params;
  const load = useLoad(() => api.venue(venueId).then((v) => { const item = v?.week.find((i) => i.id === id && i.on_date === date); return v && item ? { venue: v, item } : null; }), [venueId, id, date], 60_000);
  const { note, say } = useAct();
  return (
    <Loaded load={load} missing="This session is over, or the gym took it off the schedule.">{({ venue: v, item: i }) => (
      <Page onRefresh={load.reload} footer={<>
        {note}
        <Row>
          <Button label="Share" kind="plain" style={{ flex: 1 }} onPress={async () => { if (await share(`${i.title} at ${v.name}, ${dayAndTime(i.starts_at, v.time_zone)}`, `place/${v.id}/session/${i.id}/${i.on_date}`) === 'copied') say('Link copied.'); }} />
          <Button label="Directions" style={{ flex: 1 }} onPress={() => directions(v)} />
        </Row>
      </>}>
        <View style={{ gap: space.xs }}>
          <Row style={{ justifyContent: 'space-between' }}><CourtMark sport={i.sport} size={40} /><StateWord item={i} /></Row>
          <Title>{i.title}</Title>
          <Heading>{dayLabel(i.starts_at, v.time_zone)}, {timeRange(i.starts_at, i.ends_at, v.time_zone)}</Heading>
          <Link label={v.name} onPress={() => navigation.push('Venue', { id: v.id })} />
        </View>
        {i.reported_closed && <Notice tone="alert">Two or more players say this is closed today. Call before you go.</Notice>}
        {i.call_ahead && <Notice>{`${i.call_ahead}: the usual schedule may not apply. Call ahead.`}</Notice>}
        {i.needs_recheck && <Notice>Not checked recently. Look at the gym’s own page before you go.</Notice>}
        <Section title="Getting in">
          <Facts rows={[['Sport', i.sport ? SPORT_NAME[i.sport] : 'Open gym. The gym doesn’t say which sport.'], ['Space', i.space], ...ruleFacts(i)]} />
          {i.join_url && <Link label="Sign up or reserve" onPress={() => openLink(i.join_url!)} />}
          {v.gym?.phone && <Link label={`Call ${v.gym.phone}`} onPress={() => openLink(`tel:${v.gym!.phone}`)} />}
        </Section>
        {canCheckIn(i.starts_at, i.ends_at) && i.sport && <CheckIn venueId={v.id} sport={i.sport} here={i.people_here} onDone={load.reload} />}
        <View>
          <Body>{i.last_verified_at ? `Checked against the gym’s page on ${shortDate(i.last_verified_at, v.time_zone)}.` : 'Not checked yet.'}</Body>
          {i.source_url && <Link label="See the gym’s page" onPress={() => openLink(i.source_url!)} />}
          <Link label="It’s closed, or something’s wrong" onPress={() => navigation.navigate('Correct', { venueId: v.id, venueName: v.name, sessionId: i.id, date: i.on_date })} />
          <Small tone="soft">Pick-Up doesn’t run this session. The gym sets the rules.</Small>
        </View>
      </Page>
    )}</Loaded>
  );
}
