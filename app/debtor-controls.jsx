'use client';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {supabase} from './supabase';
import {debtStatus} from './debt-limit-utils.mjs';
import {formatMoney} from './money-format.mjs';
import {ownerKey} from './party-balances-utils.mjs';
import {debtorOrders,debtChannels,paymentWindows,reportDate} from './debtor-view.mjs';

export function Amount({value}){
 const amount=formatMoney(value);
 const size=amount.length>=15?'wide':amount.length>=12?'long':undefined;
 return <span className="dueMoney" data-size={size}><bdi dir="ltr">{amount}</bdi> <span>د.ع</span></span>;
}

// Only load the admin summary for a selected owner. Never substitute a
// historical, partial or stale balance for the overall credit exposure.
export function useOwnerCapacity({ownerId,data,active,total}){
 const [snapshot,setSnapshot]=useState(null);
 const current=snapshot?.report===data?snapshot:null;
 useEffect(()=>{
  if(!active||!data||current)return;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  async function read(){
   try{
    const {data:rows,error}=await supabase.rpc('solar_user_debt_limits').abortSignal(controller.signal);
    if(!error&&Array.isArray(rows)&&!controller.signal.aborted)setSnapshot({report:data,rows});
   }catch{
    // An optional summary must never prevent access to the balances.
   }finally{clearTimeout(timeout);}
  }
  void read();
  return ()=>{controller.abort();clearTimeout(timeout);};
 },[active,data,current]);
 const row=active&&current?.rows.find(r=>r.userId===ownerId);
 return row&&Number(row.usedIQD)===total?debtStatus(row.limitIQD,row.usedIQD):null;
}

export function DebtSummary({view,asOf,today,showDate,filtered,category,capacity}){
 const {rows,total,breakdown}=view;
 const share=total>0?Math.max(0,Math.min(100,breakdown[0].total*100/total)):0;
 return <section className="dueSummary" data-single={category!=='all'} aria-label="ملخص الديون">
  <div className="dueSummaryMain">
   <div>
    <span>{category!=='all'?category==='system'?'إجمالي ديون المنظومات':'إجمالي ديون الجملة':
     filtered?'إجمالي الديون المحدّدة':'إجمالي الديون المستحقة'}</span>
    <strong data-testid="debt-total"><Amount value={total}/></strong>
    <button type="button" className="dueDate" onClick={showDate} aria-label="تغيير تاريخ الأرصدة">
     <AppIcon name="calendar" size={15}/>{asOf===today?'لغاية اليوم':'لغاية'} <bdi dir="ltr">{reportDate(asOf)}</bdi><AppIcon name="chevron" size={14}/>
    </button>
   </div>
   <div className="dueRing">
    <svg viewBox="0 0 88 88" aria-hidden="true" fill="none" strokeWidth="7">
     <circle cx="44" cy="44" r="39" stroke={total?'var(--due-sun)':'#ffffff30'}/>
     <circle cx="44" cy="44" r="39" pathLength="100" transform="rotate(-90 44 44)" stroke="var(--due-mint)" strokeDasharray={share+' 100'}/>
    </svg>
    <b>{rows.length}</b><span>عميل</span>
   </div>
  </div>
  {category==='all'&&<div className="dueBreakdown">
   {breakdown.map(part=><div key={part.key} data-kind={part.key}>
    <span><i/>{part.key==='wholesale'?'ديون الجملة':'ديون المنظومات'}</span>
    <b><Amount value={part.total}/></b>
   </div>)}
  </div>}
  {capacity&&<div className="dueCapacity" data-at-limit={!capacity.available} aria-label="سقف المستخدم">
   <span>سقف الدين <strong><Amount value={capacity.limit}/></strong></span>
   <span>{capacity.excess?'التجاوز':'المتاح'} <strong><Amount value={capacity.excess||capacity.available}/></strong></span>
   <div aria-hidden="true"><i style={{width:capacity.ratio+'%'}}/></div>
  </div>}
 </section>;
}

export function DebtSearch({query,category,counts,update,toggle,expanded,filterCount}){
 const input=useRef(null);
 return <div className="dueSearchArea">
  <div className="dueSearchLine">
   <div className="dueSearch">
    <AppIcon name="search" size={20}/>
    <input ref={input} type="search" value={query} onChange={e=>update({query:e.target.value})} aria-label="بحث الأرصدة"
     autoComplete="off" placeholder="اسم العميل أو رقم الهاتف" maxLength={180}/>
    {query&&<button type="button" aria-label="مسح بحث الأرصدة" onClick={()=>{update({query:''});input.current?.focus();}}><AppIcon name="close" size={19}/></button>}
   </div>
   <button type="button" className="dueFilter" onClick={toggle} aria-controls={expanded?'dueFilters':undefined} aria-expanded={expanded}
    data-active={expanded||filterCount>0}><AppIcon name="filter" size={18}/>تصفية{filterCount>0&&<b aria-hidden="true">{filterCount}</b>}</button>
  </div>
  <div className="accountSegments dueSegments" role="group" aria-label="نوع بيع المدينين">
   {debtChannels.map(([key,label])=><button type="button" key={key} aria-label={label}
    aria-pressed={category===key} onClick={()=>update({category:key})}>{label}{counts&&<small>{counts[key]}</small>}</button>)}
  </div>
 </div>;
}

export function DebtFilters({values,update,today,reset,done,dateRef,canGroup}){
 const {asOf,showPhone,showType,groupByOwner,payments}=values;
 return <section id="dueFilters" className="duePanel dueFields" aria-label="تصفية تقرير الأرصدة">
  <header><h2>تصفية وعرض الأرصدة</h2><button type="button" onClick={done} aria-label="إغلاق التصفية"><AppIcon name="close" size={20}/></button></header>
  <div className="dueFieldsGrid">
   <label>الرصيد لغاية
    <input aria-label="الرصيد لغاية" ref={dateRef} type="date" max={today} value={asOf} onChange={e=>update({asOf:e.target.value})}/>
   </label>
   <label>آخر تسديد
    <select aria-label="تصفية حسب آخر تسديد" value={payments} onChange={e=>update({payments:e.target.value})}>
     {paymentWindows.map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
   </label>
  </div>
  {payments!=='all'&&<p>تُحسب المدة حتى تاريخ التقرير وفق توقيت بغداد. آخر تسديد لا يحدّد موعد استحقاق الدين.</p>}
  <div className="dueChecks">
   {[[true,'showPhone','الهاتف',showPhone],[true,'showType','النوع',showType],[canGroup,'groupByOwner','تجميع حسب المستخدم',groupByOwner]].map(([visible,key,label,checked])=>
    visible&&<label key={key}><input type="checkbox" checked={checked} onChange={e=>update({[key]:e.target.checked})}/>{label}</label>)}
  </div>
  <div className="dueFieldActions"><button type="button" onClick={done}>عرض النتائج</button><button type="button" onClick={reset}>إعادة الضبط</button></div>
 </section>;
}

export function DebtOrdering({admin,owners,values,update}){
 return <div className="dueOrdering">
  {admin&&<label><AppIcon name="users" size={17}/>
   <select aria-label="مستخدم تقرير المدينين" value={values.ownerId} onChange={e=>update({ownerId:e.target.value})}>
    <option value="all">جميع المستخدمين</option>
    {owners.map(o=><option key={ownerKey(o.id)} value={ownerKey(o.id)}>{o.name}</option>)}
   </select>
  </label>}
  <label><AppIcon name="exchange" size={16}/>
   <select aria-label="ترتيب المدينين" value={values.order} onChange={e=>update({order:e.target.value})}>
    {debtorOrders.map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select>
  </label>
 </div>;
}
