// How the app says things. Unknown is always said plainly, never guessed.
import type { CorrectionKind, HowToJoin, Item, Level, ReportReason, Rules, Sport, State, UpdateKind, Who } from './api';

export const SPORTS: Sport[] = ['basketball', 'volleyball', 'pickleball'];
export const SPORT_NAME: Record<Sport, string> = { basketball: 'Basketball', volleyball: 'Volleyball', pickleball: 'Pickleball' };
export const STATE_NAME: Record<State, string> = { live: 'Live', confirmed: 'Confirmed', scheduled: 'Scheduled', planned: 'Planned' };
export const STATE_MEANS: Record<State, string> = {
  live: 'At least two people checked in here in the last 90 minutes.', confirmed: 'The host said today that the game is on.',
  scheduled: 'On the gym’s posted schedule.', planned: 'Posted by a player. The host confirms on game day.',
};
export const LEVEL_NAME: Record<Level, string> = { any: 'All levels', beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
export const WHO_NAME: Record<Who, string> = {
  anyone: 'Open to anyone', members: 'Members only', members_or_day_pass: 'Members or day pass', residents: 'Residents only', students: 'Students only', unknown: 'Who can enter: not confirmed',
};
export const JOIN_NAME: Record<HowToJoin, string> = { walk_in: 'Walk in', sign_up: 'Sign up first', reservation: 'Reserve a court', unknown: 'How to join: not confirmed' };
export const UPDATE_NAME: Record<UpdateKind, string> = {
  running_late: 'Running late', on_my_way: 'On my way', bringing_ball: 'Bringing a ball', court_busy: 'Court is busy', starting_now: 'Starting now', need_players: 'We need players',
};
export const CORRECTION_NAME: Record<CorrectionKind, string> = {
  closed: 'It’s closed', wrong_time: 'Wrong day or time', wrong_price: 'Wrong price or entry rule', wrong_place: 'Wrong spot on the map', court_problem: 'Court problem (no rims, net or lights)', my_gym: 'This is my gym', other: 'Something else',
};
export const REASON_NAME: Record<ReportReason, string> = {
  unsafe: 'Unsafe behavior', harassment: 'Harassment', fake_game: 'The game isn’t real', no_show: 'The host never came', bad_text: 'Offensive words', other: 'Something else',
};
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const money = (cents: number) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;
export const priceOf = (cents: number | null) => (cents === null ? 'Price not confirmed' : cents === 0 ? 'Free' : money(cents));
export const costOf = (cents: number | null) => (cents === null ? 'Host didn’t say if there’s a cost' : cents === 0 ? 'Free' : `${money(cents)} each`);
export function ages(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  if (max === null) return `${min}+`;
  return min === null ? `Up to ${max}` : `Ages ${min} to ${max}`;
}
export const entryLine = (r: Pick<Rules, 'who' | 'price_cents'>) => `${WHO_NAME[r.who]}, ${r.price_cents === null ? 'price not confirmed' : r.price_cents === 0 ? 'free' : money(r.price_cents)}`;
export const itemName = (i: Pick<Item, 'sport' | 'title' | 'kind'>) => (i.kind === 'session' ? i.title : SPORT_NAME[i.sport!]);
export function spots(playersIn: number, limit: number): string {
  const left = limit - playersIn;
  return left <= 0 ? 'Full' : left === 1 ? '1 spot left' : `${left} spots left`;
}
export const miles = (meters: number) => { const m = meters / 1609.34; return m < 0.1 ? 'right here' : `${m < 10 ? m.toFixed(1) : Math.round(m)} mi`; };

const ERRORS: Record<string, string> = {
  not_signed_in: 'Sign in first.', adult_confirmation_needed: 'Confirm that you’re 18 or over first.', account_suspended: 'This account is suspended. Email us if you think that’s a mistake.',
  venue_not_available: 'This place isn’t available any more.', hosting_not_allowed: 'This place doesn’t allow hosted games.', start_in_past: 'Pick a start time that hasn’t passed.',
  too_far_ahead: 'You can plan up to 28 days ahead.', bad_times: 'A game can last from 30 minutes to 6 hours.', too_many_games: 'You have five games coming up already. Finish or cancel one first.',
  game_not_found: 'This game isn’t available.', game_not_open: 'This game is over or called off.', host_cannot_leave: 'You’re the host, so call the game off instead.',
  too_early: 'You can confirm in the 24 hours before the game.', not_in_game: 'Join the game first.', not_your_game: 'Only the host can do that.', too_many_updates: 'You’ve sent five messages in this game already.',
  too_far: 'You need to be within about 500 feet to check in.', session_not_found: 'That session isn’t on the schedule any more.', too_many_reports: 'You’ve sent a lot today. Try again tomorrow.',
  player_not_found: 'That player isn’t in this game any more.', no_contact_details: 'Leave out links, emails and phone numbers.', blocked_words: 'Please choose different words.', name_needed: 'Enter your first name.',
  admin_only: 'Only admins can do that.', link_needed: 'Enter the full web address, starting with https://.', start_date_needed: 'Enter the first date the schedule covers.', not_a_draft: 'This draft was already published or rejected.',
  no_sessions: 'This schedule has no sessions.', gym_said_no: 'This gym asked not to be listed.', cannot_replace: 'The schedule you’re replacing has changed. Reload and try again.', location_off: 'Pick-Up needs your location for a moment to check that you’re there.',
};
/** The sentence to show for any failure. */
export function words(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const key = Object.keys(ERRORS).find((k) => new RegExp(`\\b${k}\\b`).test(message));
  if (key) return ERRORS[key];
  if (/network|fetch|timed? ?out|offline/i.test(message)) return 'No connection. Check your signal and try again.';
  return 'That didn’t work. Try again in a moment.';
}
