import { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, type MyGame } from '../lib/api';
import { clock, dayAndTime, dayLabel } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { SPORT_NAME, words } from '../lib/words';
import { nav, useSession } from '../state/session';
import { Body, Button, Heading, Link, Notice, Page, Row, Rule, Section, Small, Strong, Title } from '../ui/kit';
import { Tape } from '../ui/marks';
import { color, font, space } from '../ui/theme';

function status(g: MyGame): string {
  if (g.status === 'cancelled') return `Off. ${g.cancel_reason ?? ''}`.trim();
  if (g.my_status === 'waiting') return 'You’re on the waitlist';
  if (g.is_host) return g.status === 'confirmed' ? 'You’re hosting. Confirmed' : 'You’re hosting';
  return g.asked && g.my_answer ? 'You’re confirmed' : 'You’re in';
}
const needsAnswer = (g: MyGame) => g.status !== 'cancelled' && g.asked && !g.my_answer && g.my_status === 'in' && Date.parse(g.starts_at) > Date.now();

function GameRow({ g }: { g: MyGame }) {
  const [time, half] = clock(g.starts_at, g.time_zone);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${SPORT_NAME[g.sport]}, ${dayAndTime(g.starts_at, g.time_zone)}, ${g.venue_name}. ${status(g)}`} onPress={() => nav.navigate('Game', { id: g.game_id })}
      style={({ pressed }) => ({ flexDirection: 'row', gap: space.m, paddingVertical: space.m, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ width: 62, alignItems: 'flex-end' }}><Text maxFontSizeMultiplier={1.3} style={{ fontFamily: font.tallest, fontSize: 30, lineHeight: 30, color: color.ink }}>{time}</Text><Small tone="soft">{half}</Small></View>
      <Tape sport={g.sport} state={g.status === 'confirmed' ? 'confirmed' : 'planned'} />
      <View style={{ flex: 1 }}>
        <Strong style={{ fontSize: 17 }}>{SPORT_NAME[g.sport]}, {dayLabel(g.starts_at, g.time_zone).toLowerCase() === 'today' ? 'today' : dayLabel(g.starts_at, g.time_zone)}</Strong>
        <Body lines={1}>{g.venue_name}</Body>
        <Small tone={g.status === 'cancelled' || needsAnswer(g) ? 'alert' : 'soft'}>{needsAnswer(g) ? 'Answer In or Out now' : status(g)}. {g.players_in} of {g.player_limit} in</Small>
      </View>
    </Pressable>
  );
}

export function MyGamesScreen() {
  const { ready, signedIn, gate } = useSession();
  const load = useLoad(useCallback(async () => {
    if (!signedIn) return { games: [], follows: [], alerts: [] };
    const [games, follows, alerts] = await Promise.all([api.myGames(), api.myFollows(), api.myAlerts()]);
    if (alerts.some((a) => a.is_new)) void api.markAlertsRead().catch(() => undefined);
    return { games, follows, alerts };
  }, [signedIn]), [signedIn], 60_000);

  if (!ready) return <View style={{ flex: 1, backgroundColor: color.paper }} />;
  if (!signedIn) {
    return <Page top><Title>My games</Title><Body>Games you join, host or follow show up here.</Body><Button label="Sign in" onPress={() => gate('to see your games', () => undefined)} /></Page>;
  }
  const { games = [], follows = [], alerts = [] } = load.data ?? {};
  const first = games.filter(needsAnswer);
  const rest = games.filter((g) => !needsAnswer(g));
  return (
    <Page top onRefresh={load.reload}>
      <Title>My games</Title>
      {!!load.error && <Notice tone="alert">{words(load.error)}</Notice>}
      {first.length > 0 && <Section title="Needs your answer">{first.map((g) => <GameRow key={g.game_id} g={g} />)}</Section>}
      <Section title="Coming up">
        {load.data && !rest.length && !first.length && <><Body>Nothing coming up.</Body><Row><Button label="Find a game" onPress={() => nav.navigate('Tabs', { screen: 'Today' })} /><Button label="Host one" kind="plain" onPress={() => nav.navigate('Tabs', { screen: 'Host' })} /></Row></>}
        <View>{rest.map((g) => <View key={g.game_id}><GameRow g={g} /><Rule /></View>)}</View>
      </Section>
      {follows.length > 0 && <Section title="Following">
        {follows.map((f) => (
          <Pressable key={(f.venue_id ?? f.run_id)!} accessibilityRole="button" onPress={() => (f.venue_id ? nav.navigate('Venue', { id: f.venue_id }) : f.next_game_id && nav.navigate('Game', { id: f.next_game_id }))}>
            <Strong>{f.name}</Strong><Small tone="soft">{f.detail}</Small>
          </Pressable>
        ))}
      </Section>}
      {alerts.length > 0 && <Section title="Alerts">
        {alerts.map((a) => (
          <View key={a.id} style={{ gap: 2 }}>
            <Row><Strong style={{ flex: 1 }}>{a.title}</Strong>{a.is_new && <Text style={{ fontFamily: font.strong, fontSize: 13, backgroundColor: color.vis, color: color.ink, paddingHorizontal: 6 }}>New</Text>}</Row>
            <Body>{a.body}</Body>
            <Row style={{ justifyContent: 'space-between' }}><Small tone="soft">{dayAndTime(a.created_at)}</Small>{a.game_id && a.kind !== 'called_off' && <Link label="Open game" onPress={() => nav.navigate('Game', { id: a.game_id! })} />}</Row>
            <Rule />
          </View>
        ))}
      </Section>}
      {!load.data && !load.error && <Heading>Loading</Heading>}
    </Page>
  );
}
