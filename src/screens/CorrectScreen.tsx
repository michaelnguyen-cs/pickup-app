import { useState } from 'react';
import { api, type CorrectionKind } from '../lib/api';
import { CORRECTION_NAME } from '../lib/words';
import type { Props } from '../navigation';
import { useSession } from '../state/session';
import { useAct } from '../ui/actions';
import { Body, Button, Choices, Field, Heading, Page } from '../ui/kit';

const KINDS: CorrectionKind[] = ['closed', 'wrong_time', 'wrong_price', 'wrong_place', 'court_problem', 'my_gym', 'other'];

export function CorrectScreen({ route, navigation }: Props<'Correct'>) {
  const { venueId, venueName, sessionId, date } = route.params;
  const { gate } = useSession();
  const { act, note } = useAct();
  const [kind, setKind] = useState<CorrectionKind | null>(null);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  if (sent) return <Page><Heading>Thanks</Heading><Body>{kind === 'closed' && sessionId ? 'If one more person says so, everyone sees a warning for that day.' : 'We’ll check it and fix the page.'}</Body><Button label="Done" onPress={() => navigation.goBack()} /></Page>;
  return (
    <Page>
      <Heading>{`What’s wrong at ${venueName}?`}</Heading>
      <Choices options={sessionId ? KINDS.filter((k) => k !== 'my_gym' && k !== 'wrong_place') : KINDS} value={kind} onChange={setKind} names={(k) => (k === 'closed' && sessionId ? 'It’s closed that day' : CORRECTION_NAME[k])} />
      <Field label={kind === 'my_gym' ? 'Your work email or phone' : 'What should it say?'} hint={kind === 'my_gym' ? 'We’ll check with the gym, then you can send us your schedule.' : 'Optional'} value={text} onChangeText={setText} multiline maxLength={300} />
      {note}
      <Button label="Send" disabled={!kind || (kind === 'my_gym' && !text.trim())} onPress={() => gate('to send this', async () => { if (await act(() => api.sendCorrection(venueId, kind!, text, sessionId ?? null, date ?? null))) setSent(true); })} />
    </Page>
  );
}
