import { useState } from 'react';
import { View } from 'react-native';
import { api, type Game, type UpdateKind } from '../lib/api';
import { directions, share } from '../lib/device';
import { turnOnPush } from '../lib/push';
import { dayAndTime, dayLabel, timeOf, timeRange } from '../lib/time';
import { useLoad } from '../lib/useLoad';
import { costOf, LEVEL_NAME, SPORT_NAME, spots, STATE_NAME, UPDATE_NAME } from '../lib/words';
import type { Props } from '../navigation';
import { useSession } from '../state/session';
import { Confirm, useAct } from '../ui/actions';
import { canCheckIn, CheckIn } from '../ui/CheckIn';
import { Facts } from '../ui/Facts';
import { StateWord } from '../ui/ItemRow';
import { Body, Button, Chip, Field, Heading, Link, Loaded, Notice, Page, Row, Rule, Section, Small, Title, Toggle, wrapStyle } from '../ui/kit';
import { CourtMark } from '../ui/marks';
import { color, space, tape } from '../ui/theme';

const HOST_UPDATES: UpdateKind[] = ['starting_now', 'court_busy', 'need_players', 'running_late', 'bringing_ball'];
const PLAYER_UPDATES: UpdateKind[] = ['on_my_way', 'running_late', 'bringing_ball'];

/** One box per spot, filled in as people join, like the sign-up sheet on the gym wall. */
function Spots({ game }: { game: Game }) {
  return (
    <View accessible accessibilityLabel={`${game.players_in} of ${game.player_limit} spots taken`} style={{ gap: space.s }}>
      <Heading>{game.players_in} of {game.player_limit} in</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
        {Array.from({ length: game.player_limit }, (_, i) => <View key={i} style={{ width: 24, height: 24, borderWidth: 2, borderColor: tape[game.sport], borderStyle: i < game.players_in ? 'solid' : 'dashed', backgroundColor: i < game.players_in ? tape[game.sport] : color.paper }} />)}
      </View>
      <Small tone="soft">{spots(game.players_in, game.player_limit)}{game.players_waiting ? `, ${game.players_waiting} on the waitlist` : ''}. Goes ahead with {game.minimum_players} or more.</Small>
    </View>
  );
}

export function GameScreen({ route, navigation }: Props<'Game'>) {
  const { id } = route.params;
  const load = useLoad(() => api.game(id), [id], 60_000);
  const { gate, signedIn } = useSession();
  const { act, note, say } = useAct();
  const [reason, setReason] = useState('');
  const run = (action: () => Promise<unknown>, done?: string) => act(async () => { try { await action(); } finally { await load.reload(); } }, done);

  return (
    <Loaded load={load} missing="This game isn’t available. It may have been removed.">{(g) => {
      const over = Date.parse(g.ends_at) <= Date.now();
      const off = g.status === 'cancelled';
      const playing = g.my_status === 'in';
      const open = !over && !off;
      const live = g.people_here >= 2 && canCheckIn(g.starts_at, g.ends_at);
      const canConfirm = Date.parse(g.starts_at) - Date.now() < 24 * 3_600_000;
      const sendLink = async () => {
        const text = `${SPORT_NAME[g.sport]} at ${g.venue_name}, ${dayAndTime(g.starts_at, g.time_zone)}. ${g.players_in} in, ${spots(g.players_in, g.player_limit).toLowerCase()}.`;
        if (await share(text, `game/${g.id}`) === 'copied') say('Link copied. Paste it in your group chat.');
      };
      const join = () => gate('to join this game', () => run(async () => { await api.join(g.id); void turnOnPush(true); }));

      return (
        <Page onRefresh={load.reload} footer={open ? <>
          {note}
          {g.my_status === null && <Row>
            <Button label="Share" kind="plain" onPress={sendLink} />
            <Button label={g.players_in >= g.player_limit ? 'Join the waitlist' : 'I’m in'} style={{ flex: 1 }} onPress={join} />
          </Row>}
          {g.my_status !== null && g.asked && !g.my_answer && playing && !g.is_host && <>
            <Strongish>Still in? Answer now to keep your spot.</Strongish>
            <Row><Button label="Out" kind="plain" style={{ flex: 1 }} onPress={() => run(() => api.leave(g.id))} /><Button label="In" style={{ flex: 1 }} onPress={() => run(() => api.confirm(g.id))} /></Row>
          </>}
          {g.my_status !== null && (g.is_host || !g.asked || g.my_answer || !playing) && <Row>
            {g.is_host && g.status === 'planned' && canConfirm && <Button label="Confirm it’s on" style={{ flex: 1 }} onPress={() => run(() => api.confirm(g.id), 'Confirmed. Everyone can see the game is on.')} />}
            <Button label="Share" kind={g.is_host && g.status === 'planned' && canConfirm ? 'plain' : 'main'} style={{ flex: 1 }} onPress={sendLink} />
          </Row>}
        </> : undefined}>
          <View style={{ gap: space.xs }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <CourtMark sport={g.sport} size={40} />
              {open && <StateWord item={{ state: live ? 'live' : g.status === 'confirmed' ? 'confirmed' : 'planned', people_here: g.people_here }} />}
            </Row>
            <Title>{SPORT_NAME[g.sport]}</Title>
            <Heading>{dayLabel(g.starts_at, g.time_zone)}, {timeRange(g.starts_at, g.ends_at, g.time_zone)}</Heading>
            <Row style={{ gap: space.l }}><Link label={g.venue_name} onPress={() => navigation.push('Venue', { id: g.venue_id })} /><Link label="Directions" tone="soft" onPress={() => directions(g)} /></Row>
          </View>

          {off && <Notice tone="alert">{`This game is off. ${g.cancel_reason ?? ''}`}</Notice>}
          {over && !off && <Notice>This game is over.</Notice>}
          {open && g.my_status === 'waiting' && <Notice>{`You’re number ${g.my_place} on the waitlist. We’ll tell you if a spot opens.`}</Notice>}
          {open && playing && !g.is_host && g.my_answer && <Notice>You’re in. See you there.</Notice>}

          <Spots game={g} />
          <Facts rows={[
            ['Level', LEVEL_NAME[g.level]], ['Cost', costOf(g.cost_cents)], ['Host', g.host_name ?? (signedIn ? null : 'Sign in to see')],
            ['Repeats', g.run_id && `Every week. You join one date at a time.`], ['Court', g.is_indoor === null ? null : g.is_indoor ? 'Indoor' : 'Outdoor'], ['Note', g.note],
          ]} />

          {open && canCheckIn(g.starts_at, g.ends_at) && <CheckIn venueId={g.venue_id} sport={g.sport} here={g.people_here} onDone={load.reload} />}

          {open && playing && g.updates && <Section title="Tell the group">
            <View style={wrapStyle}>{(g.is_host ? HOST_UPDATES : PLAYER_UPDATES).map((k) => <Chip key={k} role="checkbox" on={false} label={UPDATE_NAME[k]} onPress={() => void run(() => api.postUpdate(g.id, k))} />)}</View>
            {g.updates.map((u) => <Body key={u.id}>{u.first_name ?? 'Player'}{u.is_host ? ' (host)' : ''}: {UPDATE_NAME[u.kind]}, {timeOf(u.created_at, g.time_zone)}</Body>)}
          </Section>}

          {g.players && <Section title="Players">
            {g.players.map((p) => (
              <View key={p.id}>
                <Row style={{ minHeight: 44, justifyContent: 'space-between' }}>
                  <Body style={{ flex: 1 }}>{p.first_name ?? 'Player'}{p.is_me ? ' (you)' : ''}{p.is_host ? ', host' : ''}</Body>
                  <Small tone="soft">{p.status === 'waiting' ? 'Waitlist' : p.confirmed ? 'Confirmed' : 'In'}</Small>
                  {!p.is_me && <Link label="Report" tone="soft" onPress={() => navigation.navigate('Report', { gameId: g.id, playerId: p.id, name: p.first_name ?? 'this player' })} />}
                </Row>
                <Rule />
              </View>
            ))}
          </Section>}
          {!g.players && open && <Small tone="soft">Only people in the game can see who’s playing.</Small>}

          {g.run_id && <Section title="Other weeks">
            {g.next_dates.map((d) => <Link key={d.id} label={`${dayAndTime(d.starts_at, g.time_zone)}, ${d.players_in} in`} onPress={() => navigation.push('Game', { id: d.id })} />)}
            {!g.is_host && <Toggle label="Remind me about this run" detail="One alert the day before, with the spots left" on={g.following_run}
              onPress={(on) => gate('to follow this run', () => run(async () => { await api.followRun(g.run_id!, on); if (on) void turnOnPush(true); }))} />}
          </Section>}

          {open && g.my_status !== null && !g.is_host && <Confirm label={playing ? 'I can’t make it' : 'Leave the waitlist'} kind="plain" question={playing ? 'Your spot goes to the next person.' : 'You’ll lose your place in line.'} yes="Leave" onYes={() => run(() => api.leave(g.id))} />}
          {open && g.is_host && <Section title="Your game">
            <Field label="Reason, if you call it off" hint="Everyone who joined sees this." value={reason} onChangeText={setReason} maxLength={200} placeholder="Court is flooded" />
            <Confirm label="Call off this game" question={`${g.players_in + g.players_waiting > 1 ? 'Everyone who joined gets an alert.' : 'Nobody else has joined yet.'}${g.run_id ? ' Other weeks stay on.' : ''}`} yes="Call it off" onYes={() => run(() => api.cancelGame(g.id, reason))} />
            {g.run_id && <Confirm label="End the weekly run" question="Every date still to come is called off, and everyone who joined gets an alert." yes="End the run" onYes={() => run(() => api.stopRun(g.run_id!))} />}
          </Section>}
          {!g.is_host && <Link label="Report this game" tone="soft" onPress={() => navigation.navigate('Report', { gameId: g.id })} />}
          {!open && note}
        </Page>
      );
    }}</Loaded>
  );
}
const Strongish = ({ children }: { children: string }) => <Heading style={{ fontSize: 19 }}>{children}</Heading>;
