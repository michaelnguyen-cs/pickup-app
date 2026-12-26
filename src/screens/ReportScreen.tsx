import { useState } from 'react';
import { api, type ReportReason } from '../lib/api';
import { REASON_NAME } from '../lib/words';
import type { Props } from '../navigation';
import { useSession } from '../state/session';
import { useAct } from '../ui/actions';
import { Body, Button, Choices, Field, Heading, Page, Small, Toggle } from '../ui/kit';

const REASONS: ReportReason[] = ['unsafe', 'harassment', 'fake_game', 'no_show', 'bad_text', 'other'];

export function ReportScreen({ route, navigation }: Props<'Report'>) {
  const { gameId, playerId, name } = route.params;
  const { gate } = useSession();
  const { act, note } = useAct();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [text, setText] = useState('');
  const [block, setBlock] = useState(false);
  const [sent, setSent] = useState(false);
  if (sent) {
    return <Page><Heading>Report sent</Heading><Body>{`We review every report. ${block ? 'You and this person won’t see each other’s games any more.' : 'We don’t tell anyone who sent it.'}`}</Body><Button label="Done" onPress={() => (block && !playerId ? navigation.popToTop() : navigation.goBack())} /></Page>;
  }
  return (
    <Page>
      <Heading>{playerId ? `Report ${name}` : 'Report this game'}</Heading>
      <Body>If anyone is in danger, call 911 first.</Body>
      <Choices label="What happened?" options={playerId ? REASONS.filter((r) => r !== 'fake_game') : REASONS} value={reason} onChange={setReason} names={(r) => (playerId && r === 'no_show' ? 'Never showed up' : REASON_NAME[r])} />
      <Field label="Anything else we should know?" value={text} onChangeText={setText} multiline maxLength={500} />
      <Toggle label={playerId ? `Block ${name}` : 'Block the host'} detail="You won’t see each other’s games, and you leave any you share." on={block} onPress={setBlock} />
      {note}
      <Button label="Send report" disabled={!reason} onPress={() => gate('to send a report', async () => { if (await act(() => api.sendReport(gameId, reason!, text, playerId ?? null, block))) setSent(true); })} />
      <Small tone="soft">The person isn’t told who reported them.</Small>
    </Page>
  );
}
