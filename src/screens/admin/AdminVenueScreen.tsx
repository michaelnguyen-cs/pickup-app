import { useState } from 'react';
import { View } from 'react-native';
import { api, type AdminVenue, type DraftSession, type HowToJoin, type Sport, type Version, type Who } from '../../lib/api';
import { openLink } from '../../lib/device';
import { dayOf, isoDay, shortDate } from '../../lib/time';
import { useLoad } from '../../lib/useLoad';
import { JOIN_NAME, SPORT_NAME, SPORTS, WEEKDAYS, WHO_NAME } from '../../lib/words';
import type { Props } from '../../navigation';
import { Confirm, useAct } from '../../ui/actions';
import { Body, Button, Chip, Choices, Field, Link, Loaded, Notice, Page, Row, Rule, Section, Small, Strong, Toggle, wrapStyle } from '../../ui/kit';
import { space } from '../../ui/theme';

const KINDS = ['gym', 'rec_center', 'park', 'school', 'college', 'other'] as const;
const KIND_NAME: Record<string, string> = { gym: 'Gym', rec_center: 'Rec center', park: 'Park', school: 'School', college: 'College', other: 'Other' };
const isTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
const number = (text: string) => (text.trim() === '' || Number.isNaN(Number(text)) ? null : Number(text));

export function AdminVenueScreen({ route, navigation }: Props<'AdminVenue'>) {
  const id = route.params?.id;
  const load = useLoad(async () => (id ? api.adminVenue(id) : BLANK), [id]);
  return <Loaded load={load}>{(v) => (
    <Page>
      <PlaceForm key={v.id} venue={v} onSaved={async (saved) => { if (id) await load.reload(); else navigation.replace('AdminVenue', { id: saved }); }} />
      {v.id !== '' && v.gym && <Schedules venue={v} reload={load.reload} />}
    </Page>
  )}</Loaded>;
}

const BLANK: AdminVenue = { id: '', name: '', kind: 'gym', address: null, town: '', latitude: 0, longitude: 0, is_indoor: null, hosting_allowed: true, source: 'gym', last_verified_at: null, status: 'active', gym: null, rules: null, courts: [], versions: [] };

function PlaceForm({ venue, onSaved }: { venue: AdminVenue; onSaved: (id: string) => Promise<unknown> }) {
  const { act, note } = useAct();
  const [v, setV] = useState({
    name: venue.name, town: venue.town, address: venue.address ?? '', kind: venue.kind, status: venue.status, spot: venue.id ? `${venue.latitude}, ${venue.longitude}` : '', indoor: venue.is_indoor, hosting: venue.hosting_allowed,
    phone: venue.gym?.phone ?? '', website: venue.gym?.website ?? '', who: venue.rules?.who ?? ('unknown' as Who), price: venue.rules?.price_cents == null ? '' : String(venue.rules.price_cents / 100),
    priceNote: venue.rules?.price_note ?? '', min: venue.rules?.age_min?.toString() ?? '', max: venue.rules?.age_max?.toString() ?? '', join: venue.rules?.how_to_join ?? ('unknown' as HowToJoin), joinUrl: venue.rules?.join_url ?? '',
    courts: Object.fromEntries(venue.courts.map((c) => [c.sport, c.court_count?.toString() ?? ''])) as Partial<Record<Sport, string>>,
  });
  const set = (change: Partial<typeof v>) => setV({ ...v, ...change });
  const [lat, lng] = v.spot.split(',').map((s) => Number(s.trim()));
  const spotOk = /,/.test(v.spot) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && lat !== 0;
  const gym = v.kind === 'gym' || v.kind === 'rec_center' || !!venue.gym;
  const price = number(v.price);
  const save = () => act(async () => {
    const id = await api.adminSaveVenue({
      ...(venue.id ? { id: venue.id } : {}), name: v.name, kind: v.kind, address: v.address, town: v.town, latitude: lat, longitude: lng, is_indoor: v.indoor, hosting_allowed: v.hosting, status: v.status,
      gym: gym ? { phone: v.phone, website: v.website } : null,
      rules: gym ? { who: v.who, price_cents: price === null ? null : Math.round(price * 100), price_note: v.priceNote, age_min: number(v.min), age_max: number(v.max), how_to_join: v.join, join_url: v.joinUrl } : null,
      courts: SPORTS.filter((s) => v.courts[s] !== undefined).map((s) => ({ sport: s, court_count: number(v.courts[s]!) })),
    });
    await onSaved(id);
  }, 'Saved.');
  return (
    <>
      <Section title={venue.id ? venue.name : 'New place'}>
        <Field label="Name" value={v.name} onChangeText={(name) => set({ name })} />
        <Choices label="Kind" options={KINDS} value={v.kind as (typeof KINDS)[number]} onChange={(kind) => set({ kind })} names={(k) => KIND_NAME[k]} />
        <Field label="Street address" value={v.address} onChangeText={(address) => set({ address })} />
        <Field label="Town" value={v.town} onChangeText={(town) => set({ town })} />
        <Field label="Map position" hint="Latitude, longitude. On openstreetmap.org, right-click the building and choose Show address." value={v.spot} onChangeText={(spot) => set({ spot })} placeholder="42.6583, -71.1370" error={v.spot && !spotOk ? 'Enter two numbers with a comma between them.' : null} />
        <Choices label="Indoor or outdoor" options={['unknown', 'indoor', 'outdoor'] as const} value={v.indoor === null ? 'unknown' : v.indoor ? 'indoor' : 'outdoor'} onChange={(x) => set({ indoor: x === 'unknown' ? null : x === 'indoor' })} names={(x) => ({ unknown: 'Not confirmed', indoor: 'Indoor', outdoor: 'Outdoor' })[x]} />
        <Strong>Courts</Strong>
        {SPORTS.map((s) => (
          <Row key={s}>
            <Chip role="checkbox" label={SPORT_NAME[s]} on={v.courts[s] !== undefined} onPress={() => { const { [s]: had, ...rest } = v.courts; set({ courts: had === undefined ? { ...rest, [s]: '' } : rest }); }} />
            {v.courts[s] !== undefined && <View style={{ flex: 1 }}><Field label="How many" hint="Blank if not confirmed" value={v.courts[s]} onChangeText={(n) => set({ courts: { ...v.courts, [s]: n } })} keyboardType="number-pad" /></View>}
          </Row>
        ))}
        <Toggle label="Players can host games here" on={v.hosting} onPress={(hosting) => set({ hosting })} />
        {venue.id !== '' && <Choices label="Listing" options={['active', 'hidden', 'closed'] as const} value={v.status as 'active'} onChange={(status) => set({ status })} names={(s) => ({ active: 'Shown', hidden: 'Hidden', closed: 'Closed for good' })[s]} />}
      </Section>
      {gym && <Section title="Getting in">
        <Choices label="Who" options={['unknown', 'anyone', 'members', 'members_or_day_pass', 'residents', 'students'] as Who[]} value={v.who} onChange={(who) => set({ who })} names={(w) => (w === 'unknown' ? 'Not confirmed' : WHO_NAME[w])} />
        <Field label="Price in dollars" hint="Blank if not confirmed, 0 if free." value={v.price} onChangeText={(p) => set({ price: p })} keyboardType="decimal-pad" />
        <Field label="Price note" value={v.priceNote} onChangeText={(priceNote) => set({ priceNote })} maxLength={200} />
        <Row><View style={{ flex: 1 }}><Field label="Youngest age" value={v.min} onChangeText={(min) => set({ min })} keyboardType="number-pad" /></View><View style={{ flex: 1 }}><Field label="Oldest age" value={v.max} onChangeText={(max) => set({ max })} keyboardType="number-pad" /></View></Row>
        <Choices label="How to join" options={['unknown', 'walk_in', 'sign_up', 'reservation'] as HowToJoin[]} value={v.join} onChange={(join) => set({ join })} names={(j) => (j === 'unknown' ? 'Not confirmed' : JOIN_NAME[j])} />
        <Field label="Sign-up link" value={v.joinUrl} onChangeText={(joinUrl) => set({ joinUrl })} autoCapitalize="none" />
        <Field label="Phone" value={v.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" />
        <Field label="Website" value={v.website} onChangeText={(website) => set({ website })} autoCapitalize="none" />
      </Section>}
      {note}
      <Button label="Save place" disabled={!v.name.trim() || !v.town.trim() || !spotOk} onPress={save} />
    </>
  );
}

const overlaps = (a: Version, from: string, to: string | null) => (!to || !a.starts_on || a.starts_on <= to) && (!a.ends_on || a.ends_on >= from);
const isShort = (from: string, to: string | null) => !!to && (Date.parse(to) - Date.parse(from)) / 86_400_000 <= 14;

function Schedules({ venue, reload }: { venue: AdminVenue; reload: () => Promise<unknown> }) {
  const { act, note } = useAct();
  const [editing, setEditing] = useState<Version | 'new' | null>(null);
  const live = venue.versions.filter((x) => x.status === 'published');
  const drafts = venue.versions.filter((x) => x.status === 'draft');
  const then = (action: () => Promise<unknown>, done?: string) => act(async () => { await action(); await reload(); }, done);
  if (editing) return <DraftForm venue={venue} draft={editing === 'new' ? null : editing} from={editing === 'new' ? live[0] : undefined} onDone={async () => { await reload(); setEditing(null); }} />;
  return (
    <Section title="Schedule">
      {note}
      {drafts.map((d) => {
        const replaced = isShort(d.starts_on!, d.ends_on) ? [] : live.filter((x) => overlaps(x, d.starts_on!, d.ends_on));
        return (
          <View key={d.id} style={{ gap: space.s }}>
            <Strong>Draft, {span(d)}</Strong>
            <Rows version={d} />
            <Link label="Open the gym’s page to compare" onPress={() => openLink(d.page_url)} />
            <Small tone="soft">{isShort(d.starts_on!, d.ends_on) ? 'Covers two weeks or less, so it takes over for those dates and then the normal schedule comes back.' : replaced.length ? 'Publishing this replaces the schedule below.' : 'Nothing is replaced.'}</Small>
            <Row><Button label="Edit" kind="plain" style={{ flex: 1 }} onPress={() => setEditing(d)} /><Button label="Publish" style={{ flex: 1 }} disabled={!d.sessions.length} onPress={() => then(() => api.adminPublish(d.id, replaced.map((r) => r.id), false), 'Published.')} /></Row>
            {!d.sessions.length && <Confirm label="Publish as closed" question="Nothing will show for these dates." yes="Publish" onYes={() => then(() => api.adminPublish(d.id, replaced.map((r) => r.id), true), 'Published.')} />}
            <Link label="Throw away this draft" tone="alert" onPress={() => then(() => api.adminReject(d.id, 'Thrown away'))} />
            <Rule />
          </View>
        );
      })}
      {live.map((l) => (
        <View key={l.id} style={{ gap: space.s }}>
          <Strong>Published, {span(l)}</Strong>
          <Small tone="soft">{l.checked_at ? `Checked ${shortDate(l.checked_at)}` : 'No sessions'}</Small>
          <Rows version={l} onChanged={() => then(async () => undefined)} />
          <Row style={{ gap: space.l }}><Link label="Still right today" onPress={() => then(() => api.adminStillRight(l.id), 'Checked date set to today.')} /><Link label="See the gym’s page" onPress={() => openLink(l.page_url)} /></Row>
          <Rule />
        </View>
      ))}
      {!live.length && !drafts.length && <Body>No schedule yet.</Body>}
      <Button label={live.length ? 'Enter a new schedule' : 'Enter the schedule'} kind="plain" onPress={() => setEditing('new')} />
    </Section>
  );
}

const span = (x: Version) => `${x.starts_on} to ${x.ends_on ?? 'no end date'}`;

function Rows({ version, onChanged }: { version: Version; onChanged?: () => unknown }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={{ gap: space.xs }}>
      {version.sessions.map((s) => (
        <View key={s.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body style={{ flex: 1 }}>{WEEKDAYS[s.weekday]} {s.starts_local} to {s.ends_local}, {s.title}{s.sport ? ` (${SPORT_NAME[s.sport]})` : ''}{s.space ? `, ${s.space}` : ''}</Body>
            {onChanged && <Link label="One date" tone="soft" onPress={() => setOpen(open === s.id ? null : s.id!)} />}
          </Row>
          {open === s.id && onChanged && <OneDate sessionId={s.id!} onDone={() => { setOpen(null); onChanged(); }} />}
        </View>
      ))}
    </View>
  );
}

function OneDate({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const { act, note } = useAct();
  const [date, setDate] = useState(isoDay(dayOf(new Date())));
  const [kind, setKind] = useState<'cancelled' | 'changed' | 'normal'>('cancelled');
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const ok = isDate(date) && (kind !== 'changed' || (isTime(starts) && isTime(ends)));
  return (
    <View style={{ gap: space.m, paddingVertical: space.m }}>
      <Field label="Date" value={date} onChangeText={setDate} hint="Like 2027-01-18" />
      <Choices options={['cancelled', 'changed', 'normal'] as const} value={kind} onChange={setKind} names={(k) => ({ cancelled: 'Cancelled', changed: 'Different time', normal: 'Back to normal' })[k]} />
      {kind === 'changed' && <Row><View style={{ flex: 1 }}><Field label="Starts" value={starts} onChangeText={setStarts} placeholder="19:00" /></View><View style={{ flex: 1 }}><Field label="Ends" value={ends} onChangeText={setEnds} placeholder="21:00" /></View></Row>}
      {note}
      <Button label="Save this date" disabled={!ok} onPress={async () => { if (await act(() => api.adminChangeDate(sessionId, date, kind, kind === 'changed' ? starts : null, kind === 'changed' ? ends : null, ''))) onDone(); }} />
    </View>
  );
}

const EMPTY: DraftSession = { sport: 'basketball', title: 'Open basketball', space: '', weekday: 1, starts_local: '19:00', ends_local: '21:00' };
const plain = (x: Version['sessions'][number]): DraftSession => ({ sport: x.sport ?? '', title: x.title, space: x.space ?? '', weekday: x.weekday, starts_local: x.starts_local, ends_local: x.ends_local });

function DraftForm({ venue, draft, from, onDone }: { venue: AdminVenue; draft: Version | null; from?: Version; onDone: () => Promise<unknown> }) {
  const { act, note } = useAct();
  const [url, setUrl] = useState(draft?.page_url ?? from?.page_url ?? venue.gym?.website ?? '');
  const [starts, setStarts] = useState(draft?.starts_on ?? isoDay(dayOf(new Date())));
  const [ends, setEnds] = useState(draft?.ends_on ?? '');
  const [rows, setRows] = useState<DraftSession[]>(draft?.sessions.map(plain) ?? [EMPTY]);
  const change = (i: number, part: Partial<DraftSession>) => setRows(rows.map((r, n) => (n === i ? { ...r, ...part } : r)));
  const bad = !/^https?:\/\//.test(url) ? 'Enter the web address of the gym’s schedule page.' : !isDate(starts) || (ends !== '' && !isDate(ends)) ? 'Dates look like 2027-01-04.' : ends && ends < starts ? 'The last day is before the first.'
    : rows.some((r) => !r.title.trim() || !isTime(r.starts_local) || !isTime(r.ends_local) || r.starts_local === r.ends_local) ? 'Every session needs a name, and times like 19:00.' : null;
  return (
    <Section title={draft ? 'Edit draft' : 'New schedule'}>
      <Field label="Schedule page" hint="The page people can check, not the file itself." value={url} onChangeText={setUrl} autoCapitalize="none" />
      <Row><View style={{ flex: 1 }}><Field label="First day" value={starts} onChangeText={setStarts} /></View><View style={{ flex: 1 }}><Field label="Last day" hint="Blank if none is posted" value={ends} onChangeText={setEnds} /></View></Row>
      {from && !draft && <Link label="Start from the published schedule" onPress={() => setRows(from.sessions.map(plain))} />}
      {rows.map((r, i) => (
        <View key={i} style={{ gap: space.m }}>
          <Rule />
          <Row style={{ justifyContent: 'space-between' }}><Strong>Session {i + 1}</Strong><Row style={{ gap: space.l }}><Link label="Copy" onPress={() => setRows([...rows.slice(0, i + 1), { ...r }, ...rows.slice(i + 1)])} /><Link label="Remove" tone="alert" onPress={() => setRows(rows.filter((_, n) => n !== i))} /></Row></Row>
          <View style={wrapStyle}>{([...SPORTS, ''] as (Sport | '')[]).map((s) => <Chip key={s} label={s ? SPORT_NAME[s] : 'No sport named'} on={r.sport === s} onPress={() => change(i, { sport: s, ...(/^Open (basketball|volleyball|pickleball|gym)$/.test(r.title) ? { title: `Open ${s || 'gym'}` } : {}) })} />)}</View>
          <Choices options={[0, 1, 2, 3, 4, 5, 6]} value={r.weekday} onChange={(weekday) => change(i, { weekday })} names={(d) => WEEKDAYS[d].slice(0, 3)} />
          <Row><View style={{ flex: 1 }}><Field label="Starts" value={r.starts_local} onChangeText={(x) => change(i, { starts_local: x })} hint="24-hour, like 19:00" /></View><View style={{ flex: 1 }}><Field label="Ends" value={r.ends_local} onChangeText={(x) => change(i, { ends_local: x })} /></View></Row>
          <Row><View style={{ flex: 1 }}><Field label="Name" value={r.title} onChangeText={(x) => change(i, { title: x })} maxLength={80} /></View><View style={{ flex: 1 }}><Field label="Space" value={r.space} onChangeText={(x) => change(i, { space: x })} placeholder="Main gym" /></View></Row>
        </View>
      ))}
      <Button label="Add a session" kind="plain" onPress={() => setRows([...rows, rows.length ? { ...rows[rows.length - 1] } : EMPTY])} />
      {bad && <Notice>{bad}</Notice>}
      {note}
      <Row><Button label="Cancel" kind="plain" style={{ flex: 1 }} onPress={onDone} />
        <Button label="Save draft" disabled={!!bad} style={{ flex: 1 }} onPress={async () => { if (await act(() => api.adminSaveDraft(venue.id, { pageUrl: url, startsOn: starts, endsOn: ends || null, sessions: rows, versionId: draft?.id ?? null }))) await onDone(); }} /></Row>
    </Section>
  );
}
