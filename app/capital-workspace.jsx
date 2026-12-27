'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import {personalStockPricingNote} from './inventory-balance-report.mjs';
import {watchStockPriceChanges} from './valuation-events.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {pushWorkspaceLocation,workspaceEntry} from './workspace-history.mjs';
import {formatMoney} from './money-format.mjs';
import {capitalGroups,capitalView,capitalRelation,capitalTime,capitalError,valuationNote,verifyCapitalSnapshot} from './capital-model.mjs';
import {Amount,CapitalTools,CapitalDetail,openCapitalPreview} from './capital-detail';
import './capital-workspace.css';

function useCapital(profile,revision,personal){
 const [result,setResult]=useState({loading:true});
 const [refresh,setRefresh]=useState(0);
 const reload=()=>setRefresh(n=>n+1);
 useEffect(()=>{
  if(!personal)return;
  let timer;
  const stop=watchStockPriceChanges(()=>{clearTimeout(timer);timer=setTimeout(reload,180);});
  return ()=>{stop();clearTimeout(timer);};
 },[personal]);
 useEffect(()=>{
  const controller=new AbortController();
  const {signal}=controller;
  setResult(last=>({snapshot:last.snapshot,loading:true}));
  async function read(){
   try{
    const {data,error}=await supabase.rpc('solar_capital_current_snapshot').abortSignal(signal);
    if(error)throw error;
    if(!signal.aborted)setResult({snapshot:verifyCapitalSnapshot(data,profile)});
   }catch(error){
    if(!signal.aborted)setResult({error:capitalError(error)});
   }
  }
  void read();
  return ()=>controller.abort();
  // The parent key replaces this component for every access or scope change.
 },[revision,refresh]);
 return {...result,reload};
}

function Overview({snapshot:s,groups,personal,precise,onPrecise,loading,choose}){
 const assets=useRef(null),liabilities=useRef(null);
 const sides=[
  {id:'assets',title:'الموجودات',subtitle:'ما للشركة',ref:assets},
  {id:'liabilities',title:'المطلوبات',subtitle:'ما على الشركة',ref:liabilities}
 ];
 const state=s.net<0?'negative':s.net>0?'positive':'balanced';
 const warning=valuationNote(s.stock.rows);
 return <>
  <section className={'capitalSnapshotHero capHero '+state} aria-label="ملخّص رأس المال">
   <div className="capNet">
    <div className="capName">{s.scope==='company'?'صافي رأس المال':'صافي الأرصدة ضمن صلاحيتك'}</div>
    <Amount value={s.net} precise={precise}/>
    <span className="capCompare"><span aria-hidden="true"/>{capitalRelation(s.net)}</span>
    <AppIcon name="balanceScale" size={78} className="capMark"/>
   </div>
   <div className="capTotals">{sides.map(side=>
    <button className="capJump" type="button" key={side.id} data-side={side.id}
     onClick={()=>{side.ref.current.focus({preventScroll:true});side.ref.current.scrollIntoView({block:'start'});}}>
     <span>{side.title}<AppIcon name="chevron" size={16}/></span>
     <Amount value={s[side.id]} precise={precise}/>
    </button>)}</div>
  </section>
  <CapitalTools snapshot={s} personal={personal} disabled={loading} precise={precise} onPrecise={onPrecise}/>
  {warning&&<p className="capValuationNote">{warning}</p>}
  {s.scope==='own'&&<p className="capitalScopeNote">يشمل الملخّص حركاتك وقاصتك والمخازن المسموحة لك. {personal?personalStockPricingNote:'رأس مال الشركة الكامل يظهر للإدارة.'}</p>}
  <div className="capGroups">
   {sides.map(({id,title,subtitle,ref})=><section key={id} data-side={id} className="capGroup" aria-label={title} ref={ref} tabIndex={-1}>
    <div className="capGroupTitle"><h2>{title}</h2><span>{s.scope==='own'?'ضمن صلاحياتك':subtitle}</span></div>
    {groups.filter(g=>g.side===id).map(g=><div key={g.key} className="capEntry">
     <button type="button" data-capital={g.key} className="capOpen" onClick={()=>choose(g.key)} disabled={loading}
      aria-label={'تفاصيل '+g.label}>
      <span className="capGlyph"><AppIcon name={g.icon} size={20}/></span>
      <span className="capEntryName">{g.label}
       {g.dollar&&<small><bdi dir="ltr">{formatMoney(g.original,'USD')} USD</bdi></small>}
       {!!g.pending?.length&&<small>{g.pending.length} بانتظار الاستلام</small>}
      </span>
      <Amount value={g.total} precise={precise}/>
      <AppIcon name="chevron" size={19} className="capForward"/>
     </button>
     <button className="capPreview" type="button" aria-label={'معاينة كشف '+g.label} title={'معاينة كشف '+g.label}
      onClick={()=>openCapitalPreview(s,personal,capitalView(g))} disabled={loading}>
      <AppIcon name="document" size={17}/><span>PDF</span>
     </button>
    </div>)}
   </section>)}
  </div>
  <p className="capFoot">الصافي = الموجودات − المطلوبات. يُحتسب قبل تقريب العرض. تظهر أرباح الفترة في «التقارير والأرباح».</p>
 </>;
}

export default function CapitalWorkspace(props){
 return <ScopedCapitalWorkspace key={salesAuthorizationKey(props.profile)} {...props}/>;
}
const currentView=()=>typeof window==='undefined'?'':new URL(location.href).searchParams.get('capitalView')||'';
function ScopedCapitalWorkspace({profile,revision,onBack}){
 const personal=usesPersonalSalePrices(profile);
 const {snapshot:s,error,loading,reload}=useCapital(profile,revision,personal);
 const [detail,setDetail]=useState(currentView),[precise,setPrecise]=useState(false);
 const page=useRef(null),previous=useRef(null);
 const groups=useMemo(()=>s?capitalGroups(s,personal):[],[s,personal]);
 const group=groups.find(g=>g.key===detail);
 function choose(key){
  previous.current={key,top:window.scrollY};
  const url=new URL(location.href);
  url.searchParams.set('section','capital');
  url.searchParams.set('capitalView',key);
  pushWorkspaceLocation(url,profile.id);
  setDetail(key);
 }
 function showSummary(){
  const url=new URL(location.href);
  url.searchParams.delete('capitalView');
  history.replaceState(history.state,'',url);
  setDetail('');
 }
 function back(){
  if(!detail)return onBack?.();
  if(workspaceEntry(history.state,profile.id)?.index>0)return history.back();
  showSummary();
 }
 useEffect(()=>{
  function pop(){
   if(new URL(location.href).searchParams.get('section')==='capital')setDetail(currentView());
  }
  window.addEventListener('popstate',pop);
  return ()=>window.removeEventListener('popstate',pop);
 },[]);
 useEffect(()=>{
  if(detail&&s&&!group)showSummary();
 },[s,group,detail]);
 useEffect(()=>{
  if(!previous.current)return;
  if(detail){
   window.scrollTo({top:0,behavior:'instant'});
   page.current.querySelector('h1')?.focus({preventScroll:true});
  }else{
   const {key,top}=previous.current;
   page.current.querySelector('[data-capital="'+key+'"]')?.focus({preventScroll:true});
   window.scrollTo({top,behavior:'instant'});
  }
 },[detail]);
 const title=group?.label||(profile.is_admin?'رأس المال':'ملخص أرصدتي');
 const label=loading?'جارٍ التحديث…':'تحديث الحساب';
 return <section className="capitalWorkspace capPage" ref={page} aria-busy={!!loading}>
  <header className="capHeader">
   {(detail||onBack)&&<button type="button" className="capBack" onClick={back} aria-label={detail?'رجوع إلى ملخّص رأس المال':'الرجوع إلى الشاشة السابقة'}>
    <AppIcon name="arrow" size={19}/><span>رجوع</span></button>}
   <div><h1 tabIndex={-1}>{title}</h1>
    {s&&<small><time dir="ltr" dateTime={s.asOf}>{capitalTime(s.asOf)}</time> · بغداد</small>}
   </div>
   <button className="capReload" type="button" onClick={reload} disabled={loading} aria-label={label} title={label}>
    <AppIcon name="refresh" size={19}/>{!group&&<span>{loading?'تحديث…':'تحديث'}</span>}
   </button>
  </header>
  {error&&<section className="capFailure" role="alert"><AppIcon name="info" size={26}/><strong>{error}</strong>
   <button type="button" onClick={reload}>إعادة المحاولة</button></section>}
  {!s&&loading&&<div className="capLoading" role="status">جارٍ احتساب الأرصدة…</div>}
  {s&&(group?<CapitalDetail key={group.key} snapshot={s} group={group} personal={personal} loading={!!loading}
    precise={precise} onPrecise={setPrecise}/>:
   <Overview snapshot={s} groups={groups} personal={personal} choose={choose}
    precise={precise} onPrecise={setPrecise} loading={!!loading}/>)}
 </section>;
}
