import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, type Profile, type Sport } from '../lib/api';
import { openLink } from '../lib/device';
import { useLoad } from '../lib/useLoad';
import { SPORT_NAME, SPORTS } from '../lib/words';
import { nav, useSession } from '../state/session';
import { Confirm, useAct } from '../ui/actions';
import { Body, Button, Chip, Field, Link, Page, Row, Section, Small, Title, Toggle, wrapStyle } from '../ui/kit';
import { tape } from '../ui/theme';

const CONTACT = process.env.EXPO_PUBLIC_CONTACT_EMAIL;

export function YouScreen() {
  const { ready, signedIn, profile, gate } = useSession();
  return (
    <Page top>
      <Title>{profile?.first_name ?? 'You'}</Title>
      {signedIn && profile ? <Account profile={profile} /> : ready && <>
        <Body>You can look around without an account. Sign in to join, host or follow.</Body>
        <Button label="Sign in" onPress={() => gate('', () => undefined)} />
      </>}
      <Section title="About">
        {CONTACT && <Link label={`Contact us at ${CONTACT}`} onPress={() => openLink(`mailto:${CONTACT}`)} />}
        <Link label="Court locations © OpenStreetMap contributors" onPress={() => openLink('https://www.openstreetmap.org/copyright')} />
      </Section>
    </Page>
  );
}

function Account({ profile }: { profile: Profile }) {
  const { refresh, signOut } = useSession();
  const { act, note } = useAct();
  const [name, setName] = useState(profile.first_name ?? '');
  const [sports, setSports] = useState<Sport[]>(profile.sports);
  useEffect(() => { setName(profile.first_name ?? ''); setSports(profile.sports); }, [profile]);
  const blocks = useLoad(() => api.myBlocks(), [profile.id]);
  const save = (change: Parameters<typeof api.saveProfile>[0], done?: string) => act(async () => { await api.saveProfile(change); await refresh(); }, done);
  const current = profile.first_name ?? name;

  return (
    <>
      {profile.is_admin && <Button label="Open the admin page" kind="plain" onPress={() => nav.navigate('Admin')} />}
      <Section title="Your details">
        <Field label="First name" hint="Only people in the same game see it." value={name} onChangeText={setName} maxLength={40} />
        <View style={wrapStyle}>{SPORTS.map((s) => <Chip key={s} role="checkbox" label={SPORT_NAME[s]} on={sports.includes(s)} paint={tape[s]} onPress={() => setSports(sports.includes(s) ? sports.filter((x) => x !== s) : [...sports, s])} />)}</View>
        <Button label="Save" disabled={!name.trim() || (name === profile.first_name && sports.join() === profile.sports.join())} onPress={() => save({ firstName: name, sports }, 'Saved.')} />
        {note}
      </Section>
      <Section title="Alerts">
        <Toggle label="Game day" detail="In or Out, open spots and games called off" on={profile.alert_games} onPress={(on) => save({ firstName: current, alertGames: on })} />
        <Toggle label="Places and runs you follow" detail="At most two a day, never overnight" on={profile.alert_follows} onPress={(on) => save({ firstName: current, alertFollows: on })} />
      </Section>
      {!!blocks.data?.length && <Section title="Blocked people">
        <Small tone="soft">You don’t see each other’s games.</Small>
        {blocks.data.map((b) => <Row key={b.person_id} style={{ justifyContent: 'space-between' }}><Body>{b.first_name ?? 'Player'}</Body><Link label="Unblock" onPress={() => act(async () => { await api.unblock(b.person_id); await blocks.reload(); })} /></Row>)}
      </Section>}
      <Section title="Account">
        <Button label="Sign out" kind="plain" onPress={signOut} />
        <Confirm label="Delete account" yes="Delete it" question="This can’t be undone. Your details are erased, games you host are called off, and your spots go to other players."
          onYes={() => act(async () => { await api.deleteAccount(); await signOut(); })} />
      </Section>
    </>
  );
}
