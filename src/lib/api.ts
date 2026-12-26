// Every call the app makes. The database checks each one again.
import { supabase } from './supabase';

export type Sport = 'basketball' | 'volleyball' | 'pickleball';
export type State = 'live' | 'confirmed' | 'scheduled' | 'planned';
export type Who = 'anyone' | 'members' | 'members_or_day_pass' | 'residents' | 'students' | 'unknown';
export type HowToJoin = 'walk_in' | 'sign_up' | 'reservation' | 'unknown';
export type Level = 'any' | 'beginner' | 'intermediate' | 'advanced';
export type Bounds = { south: number; west: number; north: number; east: number };

/** One line on the Today list: a gym session, a player's game, or a court with people on it. */
export type Item = {
  kind: 'session' | 'game' | 'court';
  id: string; on_date: string; venue_id: string; venue_name: string; town: string; latitude: number; longitude: number;
  is_indoor: boolean | null; time_zone: string; sport: Sport | null; title: string; space: string | null; starts_at: string; ends_at: string;
  state: State; people_here: number; who: Who; price_cents: number | null; price_note: string | null; age_min: number | null; age_max: number | null;
  how_to_join: HowToJoin; join_url: string | null; source_url: string | null; last_verified_at: string | null; needs_recheck: boolean;
  call_ahead: string | null; reported_closed: boolean; run_id: string | null; level: Level | null; players_in: number | null; player_limit: number | null; total: number;
};
export type Rules = { who: Who; price_cents: number | null; price_note: string | null; age_min: number | null; age_max: number | null; how_to_join: HowToJoin; join_url: string | null };
export type Court = { sport: Sport; court_count: number | null; surface?: string | null; has_lights?: boolean | null };
export type Venue = {
  id: string; name: string; kind: string; address: string | null; town: string; latitude: number; longitude: number; is_indoor: boolean | null;
  hosting_allowed: boolean; source: 'osm' | 'manual' | 'gym'; last_verified_at: string | null; time_zone: string;
  gym: { phone: string | null; website: string | null; claimed_at: string | null } | null; rules: Rules | null; courts: Court[]; people_here: number; following: boolean; week: Item[];
};
export type Player = { id: string; first_name: string | null; status: 'in' | 'waiting'; confirmed: boolean; is_host: boolean; is_me: boolean };
export type UpdateKind = 'running_late' | 'on_my_way' | 'bringing_ball' | 'court_busy' | 'starting_now' | 'need_players';
export type Game = {
  id: string; sport: Sport; level: Level; note: string | null; cost_cents: number | null; starts_at: string; ends_at: string; time_zone: string;
  player_limit: number; minimum_players: number; players_in: number; players_waiting: number; status: 'planned' | 'confirmed' | 'cancelled'; cancel_reason: string | null; asked: boolean;
  venue_id: string; venue_name: string; town: string; address: string | null; latitude: number; longitude: number; is_indoor: boolean | null; people_here: number;
  run_id: string | null; following_run: boolean; next_dates: { id: string; starts_at: string; players_in: number }[];
  host_name: string | null; is_host: boolean; my_status: 'in' | 'waiting' | null; my_answer: boolean; my_place: number | null;
  players: Player[] | null; updates: { id: number; kind: UpdateKind; first_name: string | null; is_host: boolean; created_at: string }[] | null;
};
export type MyGame = {
  game_id: string; is_host: boolean; my_status: 'in' | 'waiting'; my_answer: boolean; asked: boolean; run_id: string | null; venue_id: string; venue_name: string; town: string;
  sport: Sport; level: Level; starts_at: string; ends_at: string; time_zone: string; player_limit: number; players_in: number; players_waiting: number; status: Game['status']; cancel_reason: string | null;
};
export type Follow = { venue_id: string | null; run_id: string | null; name: string; detail: string; next_game_id: string | null };
export type Alert = { id: number; game_id: string | null; kind: string; title: string; body: string; is_new: boolean; created_at: string };
export type Profile = { id: string; first_name: string | null; home_town: string | null; sports: Sport[]; is_adult: boolean; is_suspended: boolean; is_admin: boolean; alert_games: boolean; alert_follows: boolean };
export type Place = { id: string; name: string; town: string; kind: string; latitude: number; longitude: number; is_indoor: boolean | null; hosting_allowed: boolean; sports: Sport[]; meters: number | null };
export type Town = { town: string; state: string; latitude: number; longitude: number; places: number };
export type CourtPin = { venue_id: string; name: string; town: string; latitude: number; longitude: number; sports: Sport[] };
export type NewGame = { venueId: string; sport: Sport; startsAt: Date; endsAt: Date; limit: number; minimum: number; level: Level; note: string; costCents: number | null; weekly: boolean };
export type CorrectionKind = 'closed' | 'wrong_time' | 'wrong_price' | 'wrong_place' | 'court_problem' | 'my_gym' | 'other';
export type ReportReason = 'unsafe' | 'harassment' | 'fake_game' | 'no_show' | 'bad_text' | 'other';

export type DraftSession = { id?: string; sport: Sport | ''; title: string; space: string; weekday: number; starts_local: string; ends_local: string };
export type Version = { id: string; status: 'draft' | 'published'; page_url: string; starts_on: string | null; ends_on: string | null; checked_at: string | null; sessions: (Omit<DraftSession, 'sport' | 'space'> & { sport: Sport | null; space: string | null })[] };
export type AdminHome = {
  drafts: { id: string; gym_id: string; gym: string; page_url: string; starts_on: string | null; ends_on: string | null; confidence: number | null; sessions: number }[];
  reports: { id: number; reason: ReportReason; note: string | null; created_at: string; game_id: string | null; game: string | null; game_note: string | null; person: string | null; person_suspended: boolean; earlier_reports: number }[];
  corrections: { id: number; kind: CorrectionKind; note: string | null; created_at: string; venue_id: string; venue: string; session_id: string | null; session: string | null; on_date: string | null }[];
  gyms: { id: string; name: string; town: string; status: string; sessions: number; oldest_check: string | null }[];
};
export type AdminVenue = Omit<Venue, 'week' | 'people_here' | 'following' | 'time_zone'> & { status: string; versions: Version[] };

/** The database answers with a short key, such as game_full. words() turns it into a sentence. */
export class ApiError extends Error {}

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new ApiError(error.message);
  return data as T;
}
const box = (b: Bounds | null) => (b ? { p_south: b.south, p_west: b.west, p_north: b.north, p_east: b.east } : {});

export const api = {
  whatsOn: (from: Date, to: Date, sports: Sport[] | null, bounds: Bounds | null) =>
    call<Item[]>('whats_on', { p_from: from.toISOString(), p_to: to.toISOString(), p_sports: sports, ...box(bounds) }),
  courtsInView: (bounds: Bounds, sports: Sport[] | null) => call<CourtPin[]>('courts_in_view', { ...box(bounds), p_sports: sports }),
  venue: (id: string) => call<Venue | null>('venue_page', { p_venue_id: id }),
  game: (id: string) => call<Game | null>('game_page', { p_game_id: id }),
  findPlaces: (query: string, sport: Sport | null, near: { latitude: number; longitude: number } | null, canHost: boolean) =>
    call<Place[]>('find_places', { p_query: query, p_sport: sport, p_latitude: near?.latitude ?? null, p_longitude: near?.longitude ?? null, p_can_host: canHost }),
  findTowns: (query: string) => call<Town[]>('find_towns', { p_query: query }),

  host: (g: NewGame) => call<string>('host_game', { p_venue_id: g.venueId, p_sport: g.sport, p_starts_at: g.startsAt.toISOString(), p_ends_at: g.endsAt.toISOString(),
    p_player_limit: g.limit, p_minimum_players: g.minimum, p_level: g.level, p_note: g.note || null, p_cost_cents: g.costCents, p_weekly: g.weekly }),
  join: (id: string) => call<'in' | 'waiting'>('join_game', { p_game_id: id }),
  leave: (id: string) => call<void>('leave_game', { p_game_id: id }),
  confirm: (id: string) => call<void>('confirm_game', { p_game_id: id }),
  cancelGame: (id: string, reason: string) => call<void>('cancel_game', { p_game_id: id, p_reason: reason || null }),
  stopRun: (id: string) => call<void>('stop_run', { p_run_id: id }),
  postUpdate: (id: string, kind: UpdateKind) => call<void>('post_update', { p_game_id: id, p_kind: kind }),

  checkIn: (venueId: string, sport: Sport, at: { latitude: number; longitude: number }, isHere: boolean) =>
    call<number>('check_in', { p_venue_id: venueId, p_sport: sport, p_latitude: at.latitude, p_longitude: at.longitude, p_is_here: isHere }),
  followVenue: (id: string, on: boolean) => call<void>('follow', { p_venue_id: id, p_on: on }),
  followRun: (id: string, on: boolean) => call<void>('follow', { p_run_id: id, p_on: on }),
  sendCorrection: (venueId: string, kind: CorrectionKind, note: string, sessionId: string | null, onDate: string | null) =>
    call<void>('send_correction', { p_venue_id: venueId, p_kind: kind, p_note: note || null, p_session_id: sessionId, p_on_date: onDate }),
  sendReport: (gameId: string, reason: ReportReason, note: string, playerId: string | null, block: boolean) =>
    call<void>('send_report', { p_game_id: gameId, p_reason: reason, p_note: note || null, p_player_id: playerId, p_block: block }),
  blockPerson: (gameId: string, playerId: string | null) => call<void>('block_person', { p_game_id: gameId, p_player_id: playerId }),

  myGames: () => call<MyGame[]>('my_games'),
  myFollows: () => call<Follow[]>('my_follows'),
  myAlerts: () => call<Alert[]>('my_alerts'),
  markAlertsRead: () => call<void>('mark_alerts_read'),
  myProfile: () => call<Profile | null>('my_profile'),
  confirmAdult: () => call<void>('confirm_adult'),
  saveProfile: (p: { firstName: string; sports?: Sport[]; alertGames?: boolean; alertFollows?: boolean }) =>
    call<void>('save_profile', { p_first_name: p.firstName, p_sports: p.sports ?? null, p_alert_games: p.alertGames ?? null, p_alert_follows: p.alertFollows ?? null }),
  myBlocks: () => call<{ person_id: string; first_name: string | null }[]>('my_blocks'),
  unblock: (id: string) => call<void>('unblock_person', { p_person_id: id }),
  savePushToken: (token: string) => call<void>('save_push_token', { p_token: token }),
  removePushToken: (token: string) => call<void>('remove_push_token', { p_token: token }),
  deleteAccount: () => call<void>('delete_account'),

  adminHome: () => call<AdminHome>('admin_home'),
  adminVenue: (id: string) => call<AdminVenue | null>('admin_venue', { p_venue_id: id }),
  adminSaveVenue: (venue: Record<string, unknown>) => call<string>('admin_save_venue', { p_venue: venue }),
  adminSaveDraft: (gymId: string, d: { pageUrl: string; startsOn: string; endsOn: string | null; sessions: DraftSession[]; versionId: string | null }) =>
    call<string>('admin_save_draft', { p_gym_id: gymId, p_page_url: d.pageUrl, p_starts_on: d.startsOn, p_ends_on: d.endsOn, p_sessions: d.sessions, p_version_id: d.versionId }),
  adminPublish: (versionId: string, replaces: string[], confirmEmpty: boolean) => call<void>('publish_schedule_version', { p_version_id: versionId, p_replaces: replaces, p_confirm_empty: confirmEmpty }),
  adminReject: (versionId: string, reason: string) => call<void>('reject_schedule_version', { p_version_id: versionId, p_reason: reason }),
  adminStillRight: (versionId: string) => call<void>('admin_still_right', { p_version_id: versionId }),
  adminChangeDate: (sessionId: string, onDate: string, kind: 'cancelled' | 'changed' | 'normal', starts: string | null, ends: string | null, reason: string) =>
    call<void>('admin_change_date', { p_session_id: sessionId, p_on_date: onDate, p_kind: kind, p_starts: starts, p_ends: ends, p_reason: reason || null }),
  adminCloseCorrection: (id: number, fixed: boolean) => call<void>('admin_close_correction', { p_id: id, p_fixed: fixed }),
  adminCloseReport: (id: number, suspend: boolean) => call<void>('admin_close_report', { p_id: id, p_suspend: suspend }),
};
