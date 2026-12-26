import { View } from 'react-native';
import { api } from '../../lib/api';
import { shortDate } from '../../lib/time';
import { useLoad } from '../../lib/useLoad';
import { CORRECTION_NAME, REASON_NAME } from '../../lib/words';
import type { Props } from '../../navigation';
import { Confirm, useAct } from '../../ui/actions';
import { Body, Button, Link, Loaded, Page, Row, Rule, Section, Small, Strong } from '../../ui/kit';
import { space } from '../../ui/theme';

const daysOld = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);

export function AdminScreen({ navigation }: Props<'Admin'>) {
  const load = useLoad(() => api.adminHome(), []);
  const { act, note } = useAct();
  const then = (action: () => Promise<unknown>) => act(async () => { await action(); await load.reload(); });
  return (
    <Loaded load={load}>{({ drafts, reports, corrections, gyms }) => (
      <Page onRefresh={load.reload}>
        {note}
        <Section title={`Reports (${reports.length})`}>
          {!reports.length && <Body>Nothing to review.</Body>}
          {reports.map((r) => (
            <View key={r.id} style={{ gap: space.s }}>
              <Strong>{REASON_NAME[r.reason]}: {r.person ?? 'deleted account'}</Strong>
              <Small tone="soft">{[r.game, `sent ${shortDate(r.created_at)}`, r.earlier_reports ? `${r.earlier_reports} earlier` : 'first report'].filter(Boolean).join('. ')}</Small>
              {r.note && <Body>“{r.note}”</Body>}
              {r.game_note && <Small tone="soft">Game note: {r.game_note}</Small>}
              <Row style={{ alignItems: 'flex-start' }}>
                <Button label="No action" kind="plain" style={{ flex: 1 }} onPress={() => then(() => api.adminCloseReport(r.id, false))} />
                {r.person && !r.person_suspended && <View style={{ flex: 1 }}><Confirm label="Suspend" yes="Suspend" question={`${r.person} can’t join or host, and their games are called off.`} onYes={() => then(() => api.adminCloseReport(r.id, true))} /></View>}
              </Row>
              <Rule />
            </View>
          ))}
        </Section>
        <Section title={`Corrections (${corrections.length})`}>
          {!corrections.length && <Body>Nothing to review.</Body>}
          {corrections.map((c) => (
            <View key={c.id} style={{ gap: space.xs }}>
              <Strong>{CORRECTION_NAME[c.kind]}: {c.venue}</Strong>
              <Small tone="soft">{[c.session, c.on_date, `sent ${shortDate(c.created_at)}`].filter(Boolean).join('. ')}</Small>
              {c.note && <Body>“{c.note}”</Body>}
              <Row style={{ gap: space.l }}><Link label="Edit place" onPress={() => navigation.navigate('AdminVenue', { id: c.venue_id })} /><Link label="Fixed" onPress={() => then(() => api.adminCloseCorrection(c.id, true))} /><Link label="Not right" tone="soft" onPress={() => then(() => api.adminCloseCorrection(c.id, false))} /></Row>
              <Rule />
            </View>
          ))}
        </Section>
        {drafts.length > 0 && <Section title={`Drafts to publish (${drafts.length})`}>
          {drafts.map((d) => <Row key={d.id} style={{ justifyContent: 'space-between' }}><Body style={{ flex: 1 }}>{d.gym}, {d.sessions} sessions{d.confidence !== null ? `, score ${d.confidence}` : ''}</Body><Link label="Review" onPress={() => navigation.navigate('AdminVenue', { id: d.gym_id })} /></Row>)}
        </Section>}
        <Section title={`Gyms (${gyms.length})`}>
          {gyms.map((g) => {
            const age = g.oldest_check ? daysOld(g.oldest_check) : null;
            return (
              <Row key={g.id} style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}><Body>{g.name}, {g.town}</Body>
                  <Small tone={age === null || age > 21 ? 'alert' : 'soft'}>{g.sessions} sessions{age === null ? '' : `, checked ${age === 0 ? 'today' : `${age} days ago`}`}{age !== null && age > 45 ? '. Hidden until you check it' : ''}{g.status !== 'active' ? `. ${g.status}` : ''}</Small></View>
                <Link label="Open" onPress={() => navigation.navigate('AdminVenue', { id: g.id })} />
              </Row>
            );
          })}
          <Button label="Add a place" kind="plain" onPress={() => navigation.navigate('AdminVenue', undefined)} />
        </Section>
      </Page>
    )}</Loaded>
  );
}
