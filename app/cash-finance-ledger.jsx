'use client';
import {useEffect,useMemo,useState}from'react';
import {supabase}from'./supabase';
import AppIcon from'./app-icons';
import CashLedgerRows,{CashFigure} from './cash-ledger-rows';
import ReportActions from './report-actions';
import {ledgerQuery} from './customer-ledger-utils.mjs';
import {cashDate} from './cash-movement-utils.mjs';
import {cashLedgerBody} from './cash-utils.mjs';
import {cashPage,cashTypeOptions,monthStart,baghdadDay,readCashLedgerReport}from'./cash-finance-utils.mjs';

async function readMovements(payload,signal){
 const {data,error}=await supabase.rpc('solar_cash_workspace',{payload}).abortSignal(signal);
 if(error)throw error;
 return data;
}

function LedgerReport({filters,type,a4}){
 const [result,setResult]=useState(null),[error,setError]=useState('');
 useEffect(()=>{
  const controller=new AbortController();
  readCashLedgerReport(filters,type,payload=>readMovements(payload,controller.signal)).then(data=>{
   if(controller.signal.aborted)return;
   const asOf=cashDate(new Date());
   const html=a4('كشف حركات الصندوق',cashLedgerBody(data,{...filters,type}),'',asOf);
   setResult({html,name:data.ownerName,count:data.count,asOf});
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message||'تعذر تجهيز كشف الحركات.');});
  return ()=>controller.abort();
 },[filters,type,a4]);
 if(error)return <p className="workflowError" role="alert">{error}</p>;
 if(!result)return <p className="cfLoading" role="status">جاري تجهيز كشف الحركات المحددة…</p>;
 return <section className="cfPanel" aria-label="تصدير الحركات المحددة"><h2>كشف حركات الصندوق</h2><p>{result.name} · {result.count} حركة · <bdi>{result.asOf}</bdi></p><ReportActions enabled html={result.html} filename={'كشف حركات الصندوق - '+result.name}/></section>;
}

export default function CashFinanceLedger({profile,owners=[],ownerId='',initialType='all',revision,onMovement,a4}){
 const [owner,setOwner]=useState(ownerId||(!profile.is_admin?profile.id:'')),[from,setFrom]=useState(monthStart),[to,setTo]=useState(baghdadDay),[type,setType]=useState(initialType),[currency,setCurrency]=useState('all'),[direction,setDirection]=useState('all'),[query,setQuery]=useState(''),[offset,setOffset]=useState(0),[retry,setRetry]=useState(0),[loaded,setLoaded]=useState(null),[error,setError]=useState('');
 const filters=useMemo(()=>({ownerId:owner||null,from,to,currency,direction,query:ledgerQuery(query)}),[owner,from,to,currency,direction,query]);
 const [reportAttempt,setReportAttempt]=useState(0);
 const scope=JSON.stringify([filters,type]);
 const key=JSON.stringify([scope,offset,retry]);
 const invalid=!!(from&&to&&from>to);
 useEffect(()=>{
  if(invalid){setError('تأكد من أن تاريخ البداية يسبق تاريخ النهاية.');return;}
  let live=true;
  const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),18000);
  setError('');
  const timer=setTimeout(async()=>{
   try{
    const raw=await readMovements({...filters,offset:type==='all'?offset:0,limit:type==='all'?50:5000},ctl.signal);
    const data=cashPage(raw,type,offset);
    if(live){
     if(offset&&data.count<=offset)setOffset(Math.floor(Math.max(0,data.count-1)/50)*50);
     else setLoaded({key,data,revision});
    }
   }catch(e){if(live)setError(ctl.signal.aborted?'انتهت مهلة الاتصال. أعد المحاولة.':e.message||'تعذّر تحميل الحركات. أعد المحاولة.');}
   finally{clearTimeout(timeout);}
  },query?250:0);
  return()=>{live=false;clearTimeout(timer);clearTimeout(timeout);ctl.abort();};
 },[key,filters,type,query,offset,revision,invalid]);
 const data=loaded?.key===key&&loaded.revision===revision&&!error?loaded.data:null,s=data?.matchingTotals??data?.summary;
 const change=(set,value)=>{set(value);setOffset(0);setReportAttempt(0);};
 const today=baghdadDay();
 const ranges=[['اليوم',today,today],['هذا الشهر',monthStart(),today],['كل الفترات','','']];
 const narrowed=!!(type!=='all'||query.trim()||currency!=='all'||direction!=='all');
 function reset(){
  setType('all');setQuery('');setCurrency('all');setDirection('all');setOffset(0);setReportAttempt(0);
 }
 return <section className="cfLedger" aria-label="الحركات المالية"><div className="cfPanel cfLedgerFilters">
  <header><h2>البحث في الحركات</h2>
   <button type="button" onClick={()=>{setRetry(n=>n+1);setReportAttempt(0);}}><AppIcon name="refresh" size={16}/>تحديث</button>
  </header>
  <div className="cfSearch"><AppIcon name="search" size={18}/><input type="search" aria-label="بحث حركات الصندوق" placeholder="اسم الطرف، رقم الوصل، أو البيان…" value={query} maxLength={200} onChange={e=>change(setQuery,e.target.value)}/></div>
  <div className="cfLedgerRanges" role="group" aria-label="فترة الحركات">
   {ranges.map(([name,start,end])=><button type="button" key={name} aria-pressed={from===start&&to===end}
     onClick={()=>{change(setFrom,start);setTo(end);}}>{name}</button>)}
  </div>
  <div className="cfFilterGrid">
 {!ownerId&&profile.is_admin&&<label className="cfWideFilter">القاصة<select aria-label="قاصة الحركات" value={owner} onChange={e=>change(setOwner,e.target.value)}><option value="">جميع القاصات</option>{owners.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
 <label>من<input type="date" aria-label="بداية فترة الصندوق" value={from} max={to||undefined} onChange={e=>change(setFrom,e.target.value)}/></label><label>إلى<input type="date" aria-label="نهاية فترة الصندوق" value={to} min={from||undefined} onChange={e=>change(setTo,e.target.value)}/></label>
 <label className="cfWideFilter">نوع الحركة<select aria-label="نوع الحركة" value={type} onChange={e=>change(setType,e.target.value)}><option value="all">جميع الحركات</option><option value="expenses">المصروفات والإيداعات</option><option value="transfers">الحركات بين القاصات</option><option value="capital">رأس المال والأرباح</option>{cashTypeOptions.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>العملة<select aria-label="عملة كشف الصندوق" value={currency} onChange={e=>change(setCurrency,e.target.value)}><option value="all">العملتان</option><option value="IQD">دينار · IQD</option><option value="USD">دولار · USD</option></select></label><label>الاتجاه<select aria-label="اتجاه الحركة" value={direction} onChange={e=>change(setDirection,e.target.value)}><option value="all">داخل وخارج</option><option value="in">داخل</option><option value="out">خارج</option></select></label></div>
 <div className="cfFilterActions">
   {narrowed&&<button type="button" onClick={reset}>مسح التصفية</button>}
   {a4&&<button type="button" aria-expanded={reportAttempt>0} disabled={!data?.count} onClick={()=>setReportAttempt(n=>n?0:1)}>
    <AppIcon name="document" size={17}/>{reportAttempt?'إغلاق خيارات الطباعة':'كشف PDF'}</button>}
 </div></div>
 {reportAttempt>0&&<LedgerReport key={JSON.stringify([revision,reportAttempt])} filters={filters} type={type} a4={a4}/>}
 {error?<p role="alert" className="workflowError">{error}</p>:!data?<p className="cfLoading" role="status">جاري تأكيد الحركات والأرصدة…</p>:<><div className="cfLedgerSummary">
  <h2>الحركات المالية <span>{data.count} حركة</span></h2>
  <div className="cfSummaryCurrencies">{['IQD','USD'].filter(c=>currency==='all'||c===currency).map(c=><div key={c} className="cfCurrencySummary">
   <strong>{c==='IQD'?'الدينار العراقي':'الدولار الأمريكي'} <bdi>{c}</bdi></strong>
   <span><span>داخل</span><b className="cfSummaryIn"><CashFigure value={s['period'+c+'In']} currency={c}/></b></span>
   <span><span>خارج</span><b className="cfSummaryOut"><CashFigure value={s['period'+c+'Out']} currency={c}/></b></span>
   <span className="cfSummaryNet"><span>صافي الحركات</span><b><CashFigure value={Number(s['period'+c+'In'])-Number(s['period'+c+'Out'])} currency={c}/></b></span>
  </div>)}</div>
 </div>{narrowed&&<p className="cfHint">الداخل والخارج مجموع الحركات المطابقة. رصيد القاصة بعد كل حركة يشمل الحركات السابقة.</p>}
 <CashLedgerRows rows={data.rows} owner={owner} onMovement={onMovement}/>
 {!data.rows.length&&<p className="cfEmpty">لا توجد حركات ضمن هذه الاختيارات.</p>}{data.count>50&&<nav className="cfPagination" aria-label="صفحات الحركات"><button disabled={!offset} onClick={()=>setOffset(n=>Math.max(0,n-50))}>السابق</button><span>{offset+1}–{Math.min(offset+50,data.count)} / {data.count}</span><button disabled={offset+50>=data.count} onClick={()=>setOffset(n=>n+50)}>التالي</button></nav>}</>}
 </section>;
}
