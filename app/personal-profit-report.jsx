'use client';
import {useState} from 'react';
import AppIcon from './app-icons';
import {useProfitReportBalance} from './profit-report-data';
import {ProfitPeriodFilters,profitDateRange} from './profit-report-controls';
import ProfitTrend from './profit-trend';
import ProfitMovement from './profit-movement';
import ReportActions from './report-actions';
import {profitStatementDocument} from './profit-statement-report.mjs';
import {dateKey,money} from './supplier-utils.mjs';
import {userDisplayName} from './user-name-utils.mjs';
import './personal-profit-report.css';

function Amount({value,id}) {
 return <strong data-testid={id} className={value<0?'personalLoss':undefined}><bdi dir="ltr">{money(value)}</bdi> <small>د.ع</small></strong>;
}

function PersonalReportDetails({balance,ownerName,type,a4}) {
 const [expanded,setExpanded]=useState(false);
 const [limit,setLimit]=useState(25);
 const [exportOpen,setExportOpen]=useState(false);
 const {rows,period,remaining,from,to,ownerId}=balance;
 const exportHtml=exportOpen?a4('كشف أرباح '+ownerName,profitStatementDocument({
  ownerName,rows,period,retainedProfit:remaining,available:period.available,saleType:type
 },from,to),money(period.earned)+' د.ع · ربح الفترة'):'';
 return <>
  <details className="personalProfitLedger" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}>
   <summary><span>حركات أرباح الفترة</span><small>{rows.length} حركة</small></summary>
   {expanded&&<div className="personalProfitEntries">
    {rows.length?rows.slice(-limit).reverse().map(row=><ProfitMovement key={row.key} row={row} ownerId={ownerId} a4={a4}
     meta={'أثر الحركة '+money(row.value)+' د.ع · غير المسوّى '+money(row.available)+' د.ع'}/>)
     :<p>لا توجد حركات أرباح ضمن الفترة.</p>}
    {rows.length>limit&&<button type="button" className="uiButton" onClick={()=>setLimit(limit+25)}>إظهار حركات أكثر</button>}
   </div>}
  </details>
  <div className="personalProfitExport">
   <button type="button" className="uiButton" aria-expanded={exportOpen} onClick={()=>setExportOpen(!exportOpen)}>
    <AppIcon name="document" size={18}/>تصدير كشف أرباحي
   </button>
   {exportOpen&&<ReportActions enabled html={exportHtml} filename={'كشف-أرباحي-'+to}/>}
  </div>
 </>;
}

export default function PersonalProfitReport({profile,tx,a4}) {
 const today=dateKey(new Date());
 const [period,setPeriod]=useState(()=>profitDateRange('month',today));
 const [preset,setPreset]=useState('month');
 const [type,setType]=useState('all');
 const [refresh,setRefresh]=useState(0);
 const {balance,loading,error}=useProfitReportBalance({profile,owner:profile.id,...period,type,tx,refresh,enabled:!profile.is_admin});
 function choosePeriod(next,range) {setPreset(next);setPeriod(range);}
 const ownerName=userDisplayName(profile);
 return <section className="personalProfitReport" dir="rtl" aria-label="تقرير أرباحي">
  <header className="personalProfitHead"><div><h1>أرباحي</h1><span>{ownerName}</span></div>
   <button className="uiButton" type="button" onClick={()=>setRefresh(n=>n+1)} aria-label="تحديث كشف أرباحي"><AppIcon name="refresh" size={16}/> تحديث</button></header>
  <ProfitPeriodFilters today={today} period={period} preset={preset} type={type} onPeriod={choosePeriod} onType={setType}/>
  {error?<p className="accountAlert error" role="alert">{error} <button type="button" className="uiButton" onClick={()=>setRefresh(n=>n+1)}>إعادة المحاولة</button></p>
   :loading?<p className="personalProfitStatus" role="status">جاري تحميل أرباحك…</p>
   :balance&&<>
    <div className="personalProfitSummary">
     <article><h2>ربحي المعتمد للفترة</h2><Amount value={balance.period.earned} id="personal-period-earned"/><p>ربح حركات الفترة قبل التسوية</p></article>
     <article><h2>رصيدي الحالي</h2><Amount value={balance.remaining} id="personal-current-balance"/><p>جميع الفترات بعد التوزيعات والتسويات</p></article>
    </div>
    <section className="personalProfitSettlement" aria-label="تسوية حركات الفترة"><h2>تسوية حركات الفترة</h2>
     <dl><div><dt>المسوّى من الحركات</dt><dd><Amount value={balance.period.settled} id="personal-period-settled"/></dd></div>
      <div><dt>المتبقي للتسوية</dt><dd><Amount value={balance.period.available} id="personal-period-available"/></dd></div>
      {balance.period.adjustments!==0&&<div><dt>أثر التسويات الخارجية على الرصيد</dt><dd><Amount value={balance.period.adjustments}/></dd></div>}
     </dl>
    </section>
    <ProfitTrend rows={balance.rows} from={balance.from} to={balance.to}/>
    <PersonalReportDetails key={[profile.id,balance.from,balance.to,type].join('/')} balance={balance} ownerName={ownerName} type={type} a4={a4}/>
   </>}
 </section>;
}
