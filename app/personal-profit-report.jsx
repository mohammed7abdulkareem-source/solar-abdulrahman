'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ReceiptLookup,ReceiptViews} from './profit-receipts';
import {profitInvoiceRows} from './profit-report-model.mjs';
import {ChannelMargins} from './profit-split';
import AppIcon from './app-icons';
import {useProfitReportBalance} from './profit-report-data';
import {ProfitPeriodFilters,profitDateRange} from './profit-report-controls';
import ProfitCycle,{CycleMode,PeriodSettlements,focusLedger} from './profit-cycle';
import ProfitTrend from './profit-trend';
import ProfitMovement from './profit-movement';
import ReportActions from './report-actions';
import {profitStatementDocument} from './profit-statement-report.mjs';
import {wholeDinar} from './profit-dashboard.mjs';
import {dateKey,money} from './supplier-utils.mjs';
import {userDisplayName} from './user-name-utils.mjs';
import './personal-profit-report.css';

function Amount({value,id}) {
 return <strong data-testid={id} className={value<0?'personalLoss':undefined}><bdi dir="ltr">{wholeDinar(value)}</bdi> <small>د.ع</small></strong>;
}

function PersonalReportDetails({balance,ownerName,type,a4,onTransferInvoice,ledgerRef}) {
 const [expanded,setExpanded]=useState(false);
 const [limit,setLimit]=useState(25);
 const [exportOpen,setExportOpen]=useState(false);
 const {rows,period,remaining,from,to,ownerId,lastExternalReset}=balance;
 const exportHtml=exportOpen?a4('كشف أرباح '+ownerName,profitStatementDocument({
  ownerName,rows,period,retainedProfit:remaining,available:period.available,saleType:type,lastExternalReset
 },from,to),money(remaining)+' د.ع · الرصيد الحالي'):'';
 return <>
  <details ref={ledgerRef} className="personalProfitLedger" open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}>
   <summary><span>حركات أرباح الفترة</span><small>{rows.length} حركة</small></summary>
   {expanded&&<div className="personalProfitEntries">
    {rows.length?rows.slice(-limit).reverse().map(row=><div key={row.key}>
     <ProfitMovement amountMode="earned" row={row} ownerId={ownerId} a4={a4} lastExternalReset={lastExternalReset}/>
     {row.kind==='system'&&!row.receiptRestricted&&!row.deleted&&Number(row.settled)===0&&onTransferInvoice&&<button type="button" className="personalHandoffLink" onClick={()=>onTransferInvoice(row.key.startsWith('tx:')?row.key.slice(3):row.key)}><AppIcon name="exchange" size={15}/>تحويل ربح هذه المنظومة</button>}
    </div>)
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

export default function PersonalProfitReport({profile,tx,a4,onTransferInvoice}) {
 const ledgerRef=useRef(null);
 const today=dateKey(new Date());
 const [period,setPeriod]=useState(()=>profitDateRange('month',today));
 const [preset,setPreset]=useState('month');
 const [cycle,setCycle]=useState(true);
 const [type,setType]=useState('all');
 const [view,setView]=useState('summary');
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const refreshTransfers=()=>setRefresh(n=>n+1);
  window.addEventListener('solar-profit-handoff-change',refreshTransfers);
  return ()=>window.removeEventListener('solar-profit-handoff-change',refreshTransfers);
 },[]);
 const {balance,loading,error}=useProfitReportBalance({profile,owner:profile.id,...(cycle?{from:'',to:'',type:'all'}:{...period,type}),tx,refresh,enabled:!profile.is_admin,includeReceipts:!cycle});
 const receipts=useMemo(()=>cycle||view==='summary'?[]:profitInvoiceRows(null,balance),[cycle,view,balance]);
 function choosePeriod(next,range) {setPreset(next);setPeriod(range);}
 const ownerName=userDisplayName(profile);
 return <section className="personalProfitReport" dir="rtl" aria-label="تقرير أرباحي">
  <header className="personalProfitHead"><div><h1>أرباحي</h1><span>{ownerName}</span></div>
   <button className="uiButton" type="button" onClick={()=>setRefresh(n=>n+1)} aria-label="تحديث كشف أرباحي"><AppIcon name="refresh" size={16}/> تحديث</button></header>
  <CycleMode active={cycle} onChange={setCycle}/>
  {!cycle&&<ProfitPeriodFilters today={today} period={period} preset={preset} type={type} onPeriod={choosePeriod} onType={setType}/>}
  {!cycle&&<ReceiptViews value={view} onChange={setView}/>}
  {error?<p className="accountAlert error" role="alert">{error} <button type="button" className="uiButton" onClick={()=>setRefresh(n=>n+1)}>إعادة المحاولة</button></p>
   :loading?<p className="personalProfitStatus" role="status">جارٍ تحميل أرباحك…</p>
   :balance&&cycle?<ProfitCycle balance={balance} ownerName={ownerName} a4={a4} onTransferInvoice={onTransferInvoice}/>
   :balance&&view!=='summary'?<ReceiptLookup key={[balance.from,balance.to,type,view].join('/')} balance={balance} rows={receipts}
     ownerName={ownerName} mode={view} a4={a4}/>:balance&&<>
    <div className="personalProfitSummary">
     <article><h2>رصيدي الحالي</h2><button type="button" className="profitValueLink" onClick={()=>setCycle(true)}><Amount value={balance.remaining} id="personal-current-balance"/><AppIcon name="chevron" size={18}/><span>كشف الرصيد</span></button><p>جميع الفترات بعد التوزيعات والتسويات</p></article>
     <article><h2>ربحي المعتمد للفترة</h2><button type="button" className="profitValueLink" onClick={()=>focusLedger(ledgerRef)}><Amount value={balance.period.earned} id="personal-period-earned"/><AppIcon name="chevron" size={18}/><span>عرض الحركات</span></button><p>ربح حركات الفترة قبل التسوية</p></article>
    </div>
    <PeriodSettlements balance={balance}/>
    <ChannelMargins balance={balance}/>
    <ProfitTrend rows={balance.rows} from={balance.from} to={balance.to}/>
    <PersonalReportDetails ledgerRef={ledgerRef} key={[profile.id,balance.from,balance.to,type].join('/')} balance={balance} ownerName={ownerName} type={type} a4={a4} onTransferInvoice={onTransferInvoice}/>
   </>}
 </section>;
}
