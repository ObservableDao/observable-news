// Display formatting in Europe/London. Pages are rendered relative to the
// snapshot time; the browser script refreshes "ago" text and freshness colours
// against the reader's clock (or the snapshot time in the synthetic preview).
const TZ = 'Europe/London';
const parts = (iso: string) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Object.fromEntries(f.formatToParts(new Date(iso)).filter(p => p.type !== 'literal').map(p => [p.type, p.value])) as Record<string, string>;
};
export const hm = (iso: string) => { const p = parts(iso); return `${p.hour}:${p.minute}`; };
export const zone = (iso: string) => {
  const d = new Date(iso);
  const local = new Date(d.toLocaleString('en-US', { timeZone: TZ }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  return local.getTime() === utc.getTime() ? 'GMT' : 'BST';
};
export const dateLong = (iso: string) => { const p = parts(iso); return `${p.weekday} ${p.day} ${p.month} ${p.year}`; };
export const dateShort = (iso: string) => { const p = parts(iso); return `${p.weekday.slice(0, 3)} ${p.day} ${p.month.slice(0, 3)} ${p.year}`; };
export const dayMonth = (iso: string) => { const p = parts(iso); return `${p.day} ${p.month.slice(0, 3)} ${p.year}`; };
export const weekday = (iso: string) => parts(iso).weekday;
export const dateOnly = (date: string) => `${date}T12:00:00Z`;
export const londonDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export function ago(iso: string, now: number): string {
  const mins = Math.floor((now - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24 && londonDay(iso) === londonDay(new Date(now).toISOString())) return `${hrs} hr ago`;
  const days = Math.round((Date.parse(londonDay(new Date(now).toISOString())) - Date.parse(londonDay(iso))) / 86_400_000);
  if (days === 1) return 'Yesterday';
  if (days < 7) return weekday(iso);
  return dayMonth(iso);
}
export const isFresh = (iso: string, now: number) => now - Date.parse(iso) < 15 * 60_000 && now >= Date.parse(iso);
export const readMinutes = (words: number) => Math.max(1, Math.round(words / 200));
