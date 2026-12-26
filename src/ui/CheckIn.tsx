import { api, type Sport } from '../lib/api';
import { whereAmI } from '../lib/device';
import { useSession } from '../state/session';
import { useAct } from './actions';
import { Body, Button, Link, Section, Small } from './kit';

export const canCheckIn = (startsAt: string, endsAt: string, now = Date.now()) => now > Date.parse(startsAt) - 30 * 60_000 && now < Date.parse(endsAt);

/** Two check-ins make a place Live. Only the yes is stored, never where the phone was. */
export function CheckIn({ venueId, sport, here, onDone }: { venueId: string; sport: Sport; here: number; onDone: () => Promise<unknown> }) {
  const { gate } = useSession();
  const { act, note } = useAct();
  const send = (isHere: boolean) => gate('to check in', () => act(async () => {
    const spot = await whereAmI(true);
    if (!spot) throw new Error('location_off');
    await api.checkIn(venueId, sport, spot, isHere);
    await onDone();
  }, isHere ? 'You’re checked in for 90 minutes. Tap again to stay longer.' : 'Thanks. That helps the next person.'));
  return (
    <Section title="Are you there?">
      <Body>{here === 0 ? 'Nobody has checked in yet.' : here === 1 ? '1 person has checked in. One more makes it Live.' : `${here} people have checked in.`}</Body>
      <Button label="I’m here" onPress={() => send(true)} />
      <Link label="I’m here, but no one else is" onPress={() => send(false)} />
      {note}
      <Small tone="soft">Your phone checks that you’re close. Pick-Up never saves your location.</Small>
    </Section>
  );
}
