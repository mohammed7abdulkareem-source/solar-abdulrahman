'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import {supabase} from './supabase';
import {canOpenPage,isAdministrator} from './access-utils.mjs';
import {baghdadToday} from './party-balances-utils.mjs';
import {debtorDefaults,debtorStateKey,debtorView,paymentWindows,validReportDate} from './debtor-view.mjs';
import {DebtFilters,DebtOrdering,DebtSearch,DebtSummary,useOwnerCapacity} from './debtor-controls';
import {DebtorList,LegacyMovements} from './debtor-list';
import AppIcon from './app-icons';
import './party-balances.css';

const DebtorAccount=dynamic(()=>import('./debtor-account'),{loading:()=> <p role="status">جارٍ فتح الحساب…</p>});
const DebtorExport=dynamic(()=>import('./debtor-export'),{loading:()=> <p role="status">جارٍ تجهيز أدوات التصدير…</p>});
const pageSize=40;

function useDebts(asOf,scope){
 const [request,setRequest]=useState(0);
 const [report,setReport]=useState(null);
 const [today,setToday]=useState(baghdadToday);
 const refresh=useCallback(()=>{setToday(baghdadToday());setRequest(n=>n+1);},[]);
 const key=scope+'|'+asOf+'|'+request;
 const valid=validReportDate(asOf,today);
 useEffect(()=>{
  const resume=()=>{if(!document.hidden)setToday(baghdadToday());};
  document.addEventListener('visibilitychange',resume);
  return ()=>document.removeEventListener('visibilitychange',resume);
 },[]);
 useEffect(()=>{
  setReport(null);
  if(!valid)return;
  let active=true;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  async function read(){
   try{
    const {data,error}=await supabase.rpc('solar_party_balances',{report_kind:'customers',as_of:asOf}).abortSignal(controller.signal);
    if(error)throw error;
    if(data?.as_of!==asOf||!Array.isArray(data.rows))throw new Error();
    if(active)setReport({key,data});
   }catch(err){
    if(active)setReport({key,error:err.code==='42501'?'ليس لديك صلاحية عرض هذا التقرير.':'تعذّر تحميل الأرصدة. تحقّق من الاتصال وأعد المحاولة.'});
   }finally{clearTimeout(timer);}
  }
  void read();
  return ()=>{active=false;controller.abort();clearTimeout(timer);};
 },[key,asOf,valid]);
 const current=report?.key===key?report:null;
 return {today,refresh,data:valid?current?.data:null,busy:valid&&!current,error:valid?current?.error:'اختر تاريخاً صحيحاً لا يتجاوز تاريخ اليوم.'};
}

function Header({onBack,busy,refresh,exportOpen,canExport,toggleExport}){
 return <header className="dueHead">
  {onBack&&<button type="button" onClick={onBack} aria-label="الرجوع إلى الشاشة السابقة"><AppIcon name="arrow" size={19}/></button>}
  <h1>مدينون العملاء</h1>
  <button type="button" aria-label="تحديث الأرصدة" title="تحديث الأرصدة" disabled={busy} onClick={refresh}><AppIcon name="refresh" size={19}/></button>
  <button type="button" className="dueExportTrigger" aria-expanded={exportOpen} aria-controls={exportOpen?'dueExport':undefined}
   onClick={toggleExport} disabled={!canExport}><AppIcon name="download" size={17}/>تصدير</button>
 </header>;
}

export default function PartyBalances({a4,profile,onBack,onPayment,onSale,onChanged,onFollowInstallation,renderSaleEditor,onDeleteInvoice,initialAccountId,returnState}){
 const scope=debtorStateKey(profile),admin=isAdministrator(profile);
 const prior=returnState?.scope===scope?returnState:null;
 const [values,setValues]=useState(()=>prior?.values||{...debtorDefaults,asOf:baghdadToday()});
 const [limit,setLimit]=useState(prior?.limit||pageSize);
 const [panel,setPanel]=useState('');
 const [selected,setSelected]=useState(()=>initialAccountId&&!prior?.fromList?{id:initialAccountId,scroll:prior?.scroll||0}:null);
 const restore=useRef(prior?.fromList?prior:null),dateRef=useRef(null);
 const {asOf,category,query,payments,ownerId}=values;
 const {data,busy,error,today,refresh}=useDebts(asOf,scope);
 const owners=data?.owners||[];
 const options=useMemo(()=>({...values,showOwner:admin&&values.ownerId==='all',groupByOwner:admin&&values.groupByOwner&&values.ownerId==='all'}),[admin,values]);
 const view=useMemo(()=>debtorView(data,options),[data,options]);
 const canOpen=['customers','customerCreate','customerStatement'].some(p=>canOpenPage(profile,p));
 const filterCount=Number(payments!=='all')+Number(asOf!==today)+Number(!values.showPhone)+Number(!values.showType)+Number(options.groupByOwner);
 const filtered=!!query.trim()||ownerId!=='all'||category!=='all'||payments!=='all';
 const showClear=filtered&&view.rows.length>0;
 const selectedOwner=!!data&&ownerId!=='all';
 const canExport=!!data&&(view.rows.length>0||view.legacy.length>0);
 const historic=asOf!==today;
 const capacity=useOwnerCapacity({ownerId,data,total:view.total,
  active:admin&&!historic&&ownerId!=='all'&&ownerId!=='unassigned'&&category==='all'&&payments==='all'&&!query.trim()});
 const change=patch=>{setValues(current=>({...current,...patch}));setLimit(pageSize);};
 const reset=()=>{change({...debtorDefaults,asOf:today});setPanel('');};
 const toggle=next=>setPanel(old=>old===next?'':next);
 function showDate(){
  setPanel('filters');
  requestAnimationFrame(()=>{
   dateRef.current?.focus({preventScroll:true});
   dateRef.current?.scrollIntoView({block:'center',behavior:'instant'});
  });
 }
 function open(row){
  setSelected({id:row.id,scroll:window.scrollY});
  window.scrollTo({top:0,behavior:'instant'});
 }
 function close(){
  restore.current=selected;setSelected(null);
 }
 function remember(row,fromList){
  return {scope,values,limit,id:row.id,scroll:fromList?window.scrollY:selected?.scroll||0,fromList};
 }
 useEffect(()=>{
  if(selected||busy||!restore.current)return;
  const frame=requestAnimationFrame(()=>{
   const {scroll,id,fromList}=restore.current;
   restore.current=null;
   const el=document.querySelector('[data-due-id="'+Number(id)+'"]');
   const button=el?.querySelector(fromList?'.duePay':'.accountOpenCustomer');
   button?.focus({preventScroll:true});
   window.scrollTo({top:scroll,behavior:'instant'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[selected,busy]);
 if(selected&&canOpen)return <DebtorAccount key={scope+':'+selected.id} id={selected.id} profile={profile} a4={a4}
  onBack={close} onAccessLost={refresh} onPayment={onPayment?row=>onPayment(row,remember(row,false)):undefined}
  onSale={onSale?row=>onSale(row,remember(row,false)):undefined} onFollowInstallation={onFollowInstallation} renderSaleEditor={renderSaleEditor}
  onDeleteInvoice={onDeleteInvoice} onChanged={()=>{refresh();return onChanged?.();}}/>;
 return <section className="dueWorkspace" dir="rtl" aria-label="مدينون العملاء">
  <Header {...{onBack,busy,refresh,canExport}} exportOpen={panel==='export'&&canExport} toggleExport={()=>toggle('export')}/>
  {data&&<DebtSummary {...{view,today,asOf,showDate,filtered,category,capacity}}/>}
  {busy&&<div className="duePanel dueLoading" role="status"><AppIcon name="refresh"/>جارٍ تحميل أرصدة العملاء…</div>}
  {error&&<div className="duePanel dueError" role="alert"><AppIcon name="info" size={19}/><p>{error}</p>
   <button type="button" onClick={validReportDate(asOf,today)?refresh:()=>change({asOf:today})}>
    {validReportDate(asOf,today)?'إعادة المحاولة':'رصيد اليوم'}
   </button>
  </div>}
  {panel==='export'&&canExport&&<DebtorExport {...{view,options,a4}} close={()=>setPanel('')}/>}
  <div className="dueControls">
   <DebtSearch {...{category,query,filterCount}} counts={data?view.counts:null} update={change} toggle={()=>toggle('filters')} expanded={panel==='filters'}/>
   {panel==='filters'&&<DebtFilters {...{today,values,dateRef,reset}} canGroup={admin&&ownerId==='all'} update={change} done={()=>setPanel('')}/>}
   <DebtOrdering {...{admin,owners,values}} update={change}/>
   {(showClear||historic||options.groupByOwner||selectedOwner||payments!=='all')&&<div className="dueActiveFilters">
    {selectedOwner&&<button type="button" onClick={()=>change({ownerId:'all'})} aria-label="إلغاء تحديد مسؤول الحساب"><bdi>{view.ownerName}</bdi><AppIcon name="close" size={14}/></button>}
    {payments!=='all'&&<button type="button" onClick={()=>change({payments:'all'})}>{paymentWindows.find(([id])=>payments===id)?.[1]}<AppIcon name="close" size={14}/></button>}
    {options.groupByOwner&&<button type="button" onClick={()=>change({groupByOwner:false})}>حسب المستخدم <AppIcon name="close" size={14}/></button>}
    {historic&&<button type="button" onClick={()=>change({asOf:today})}>عرض رصيد اليوم <AppIcon name="calendar" size={15}/></button>}
    {showClear&&<button type="button" className="dueReset" onClick={reset}>مسح التصفية</button>}
   </div>}
  </div>
  {data&&<>
   <span className="dueResultCount" role="status">عدد العملاء في القائمة {view.rows.length}</span>
   {historic&&<p className="dueHistorical">الأرصدة حتى التاريخ المحدّد. {canOpen?'فتح الحساب يعرض الرصيد الحالي. ':''}للتسديد اختر رصيد اليوم.</p>}
   <DebtorList {...{view,options,profile,admin,filtered,reset}} visibleCount={limit} open={canOpen?open:null}
    pay={onPayment&&!historic?row=>onPayment(row,remember(row,true)):null} more={()=>setLimit(n=>n+pageSize)}/>
   <LegacyMovements rows={view.legacy}/>
   <p className="dueNote">يُحتسب الدين على مسؤول حساب العميل حتى لو قبض مستخدم آخر الدفعة. لا تشمل آخر دفعة الأرصدة الافتتاحية أو المطابقات.</p>
   {view.rows.length>4&&<button type="button" className="dueToTop" onClick={()=>window.scrollTo({top:0,behavior:'instant'})}>
    <AppIcon name="chevron" size={18}/>العودة للأعلى</button>}
  </>}
 </section>;
}
