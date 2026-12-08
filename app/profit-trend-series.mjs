// Bucket profit events by their accounting date in Baghdad. All boundaries are inclusive.
const dayMs = 86400000;
const baghdadDate = new Intl.DateTimeFormat('en-CA', {
 timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit'
});
const toKey = ms => new Date(ms).toISOString().slice(0, 10);

export function profitTrendSeries(rows, from, to) {
 const daily = new Map();
 for (const row of rows) {
  if (row.kind === 'external_adjustment' || row.kind === 'personal_distribution') continue;
  const date = baghdadDate.format(new Date(row.date));
  if ((from && date < from) || (to && date > to)) continue;
  daily.set(date, (daily.get(date) ?? 0) + Number(row.value));
 }
 if (!daily.size) return [];
 const start = from || [...daily.keys()].sort()[0];
 const end = to || baghdadDate.format(new Date());
 const first = Date.parse(start), last = Date.parse(end);
 const days = Math.round((last - first) / dayMs) + 1;
 const months = (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12
  + Number(end.slice(5, 7)) - Number(start.slice(5, 7)) + 1;
 const intervals = [];
 for (let cursor = first; cursor <= last;) {
  const d = new Date(cursor);
  let next;
  if (days <= 8) next = cursor + dayMs;
  else if (days <= 49) next = cursor + 7 * dayMs;
  else if (months <= 8) next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  else if (months <= 24) next = Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3 + 3, 1);
  else next = Date.UTC(d.getUTCFullYear() + Math.ceil(months / 96), 0, 1);
  intervals.push({from: toKey(cursor), to: toKey(Math.min(last, next - dayMs)), value: 0});
  cursor = next;
 }
 for (const [date, value] of daily) {
  const interval = intervals.find(group => date >= group.from && date <= group.to);
  if (interval) interval.value += value;
 }
 return intervals;
}
