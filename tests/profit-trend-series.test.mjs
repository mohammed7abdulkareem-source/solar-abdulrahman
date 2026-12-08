import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profitTrendSeries} from '../app/profit-trend-series.mjs';
const row = (date, value, kind = 'sale') => ({date, value, kind});

test('chart matches signed profit by Baghdad day and omits balance-only movements', () => {
 const rows = [
  row('2026-11-30T20:59:59Z', 100), row('2026-11-30T21:00:00Z', 60, 'system'),
  row('2026-12-01T20:59:59Z', -10, 'expense'), row('2026-12-01T21:00:00Z', -4, 'fx_gain'),
  row('2026-12-01', 500, 'external_adjustment'), row('2026-12-01', 0, 'personal_distribution')
 ];
 assert.deepEqual(profitTrendSeries(rows, '2026-12-01', '2026-12-02').map(p => p.value), [50, -4]);
 assert.deepEqual(profitTrendSeries(rows, '2026-12-03', '2026-12-04'), []);
});

test('lifetime covers early transactions and the last day with bounded buckets', () => {
 const rows = [row('2011-01-31', 7), row('2025-12-09', -9), row('2026-12-08', 19)];
 const series = profitTrendSeries(rows, '', '2026-12-08');
 assert.equal(series[0].from, '2011-01-31');
 assert.equal(series.at(-1).to, '2026-12-08');
 assert.ok(series.length <= 9);
 assert.equal(series.reduce((a, p) => a + p.value, 0), 17);
});
