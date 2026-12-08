'use client';
import {useMemo, useState} from 'react';
import {formatMoney} from './money-format.mjs';
import {profitTrendSeries} from './profit-trend-series.mjs';
import './profit-trend.css';

const arabicDay = new Intl.DateTimeFormat('ar-IQ', {timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric'});
const showDay = key => arabicDay.format(new Date(key));
const range = bucket => bucket.from === bucket.to ? showDay(bucket.from) : showDay(bucket.from) + ' – ' + showDay(bucket.to);

export default function ProfitTrend({rows, from, to}) {
 const series = useMemo(() => profitTrendSeries(rows, from, to), [rows, from, to]);
 const [selection, setSelection] = useState(null);
 const chosen = selection?.series === series ? selection.index : series.length - 1;
 const positive = Math.max(0, ...series.map(p => p.value));
 const negative = Math.max(0, ...series.map(p => -p.value));
 const span = positive + negative || 1;
 const zero = negative / span * 100;
 return <section className="profitTrendPanel" aria-label="تطور الربح">
  <h2>تطور الربح خلال الفترة</h2>
  {series.length === 0 ? <p className="profitTrendEmpty">لا توجد حركات ربح ضمن الفترة.</p> : <>
   <div className="profitTrendPlot" role="group" aria-label="الربح حسب التاريخ" style={{'--profit-zero': zero + '%'}}>
    {series.map((point, index) => <button key={point.from} type="button" aria-pressed={chosen === index}
     aria-label={range(point) + '، ' + formatMoney(point.value) + ' د.ع'} title={range(point) + ' · ' + formatMoney(point.value) + ' د.ع'}
     onClick={() => setSelection({series, index})}>
     <span className={point.value < 0 ? 'loss' : 'gain'} style={{
      height: Math.abs(point.value) * 100 / span + '%',
      bottom: (point.value < 0 ? zero + point.value * 100 / span : zero) + '%'
     }}/>
    </button>)}
   </div>
   <div className="profitTrendDates"><span>{showDay(series[0].from)}</span>{series[0].from !== series.at(-1).to && <span>{showDay(series.at(-1).to)}</span>}</div>
   <div className="profitTrendReadout" aria-live="polite">
    <span>{range(series[chosen])}</span>
    <strong className={series[chosen].value < 0 ? 'loss' : ''}><bdi dir="ltr">{formatMoney(series[chosen].value)}</bdi> د.ع</strong>
   </div>
  </>}
 </section>;
}
