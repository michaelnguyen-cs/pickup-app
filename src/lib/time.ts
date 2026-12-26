// Dates and times always follow the place's own clock, not the phone's.
export const HOME_ZONE = 'America/New_York';
export type When = 'now' | 'today' | 'tomorrow' | 'weekend' | 'week';
type Day = { year: number; month: number; day: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function format(date: Date, zone: string, options: Intl.DateTimeFormatOptions): string {
  const key = zone + JSON.stringify(options);
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }));
  // Newer engines put a narrow space before AM and PM.
  return formatters.get(key)!.format(date).replace(/\u202f/g, ' ');
}

function parts(date: Date, zone: string) {
  const [m, d, y, h, min, s] = format(date, zone, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .match(/\d+/g)!.map(Number);
  return { year: y, month: m, day: d, minutes: h * 60 + min, seconds: s };
}

/** The moment a local time happens. Hours past 24 roll into the next day. */
export function atLocal(day: Day, minutes: number, zone = HOME_ZONE): Date {
  const wanted = Date.UTC(day.year, day.month - 1, day.day, 0, minutes);
  let guess = wanted;
  for (let i = 0; i < 2; i++) { // the second pass settles dates next to a clock change
    const p = parts(new Date(guess), zone);
    guess += wanted - Date.UTC(p.year, p.month - 1, p.day, 0, p.minutes, p.seconds);
  }
  return new Date(guess);
}

export const dayOf = (date: Date, zone = HOME_ZONE): Day => { const { year, month, day } = parts(date, zone); return { year, month, day }; };
export const minutesOf = (date: Date, zone = HOME_ZONE) => parts(date, zone).minutes;
export const addDays = ({ year, month, day }: Day, count: number): Day => {
  const d = new Date(Date.UTC(year, month - 1, day + count));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};
export const weekdayOf = (d: Day) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
export const isoDay = (d: Day) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
const daysBetween = (a: Day, b: Day) => Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000);

/** The stretch of time a filter covers, starting no earlier than now. */
export function windowFor(when: When, now = new Date(), zone = HOME_ZONE): { from: Date; to: Date } {
  const today = dayOf(now, zone);
  const midnight = (days: number) => atLocal(addDays(today, days), 0, zone);
  const later = (date: Date) => (date > now ? date : now);
  if (when === 'now') return { from: now, to: new Date(now.getTime() + 2 * 3_600_000) };
  if (when === 'today') return { from: now, to: midnight(1) };
  if (when === 'tomorrow') return { from: midnight(1), to: midnight(2) };
  if (when === 'week') return { from: now, to: new Date(now.getTime() + 7 * 86_400_000) };
  const saturday = weekdayOf(today) === 0 ? -1 : 6 - weekdayOf(today);
  return { from: later(midnight(saturday)), to: midnight(saturday + 2) };
}

export const timeOf = (iso: string, zone = HOME_ZONE) => format(new Date(iso), zone, { hour: 'numeric', minute: '2-digit' });
/** 7:00 PM as ['7:00', 'PM'], so the numbers can be set large. */
export const clock = (iso: string, zone = HOME_ZONE) => timeOf(iso, zone).split(' ') as [string, string];
export const timeRange = (from: string, to: string, zone = HOME_ZONE) => {
  const [a, b] = [timeOf(from, zone), timeOf(to, zone)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
};
export function dayLabel(iso: string, zone = HOME_ZONE, now = new Date()): string {
  const away = daysBetween(dayOf(now, zone), dayOf(new Date(iso), zone));
  if (away === 0) return 'Today';
  if (away === 1) return 'Tomorrow';
  if (away === -1) return 'Yesterday';
  return format(new Date(iso), zone, away > 1 && away < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' });
}
export const shortDate = (iso: string, zone = HOME_ZONE) => format(new Date(iso), zone, { month: 'short', day: 'numeric' });
export const dayAndTime = (iso: string, zone = HOME_ZONE, now = new Date()) => `${dayLabel(iso, zone, now)} at ${timeOf(iso, zone)}`;
