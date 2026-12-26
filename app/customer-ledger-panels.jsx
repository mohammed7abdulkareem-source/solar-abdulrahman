'use client';
import {useRef} from 'react';
import AppIcon from './app-icons';
import PhoneActions from './phone-actions';
import {formatMoney} from './money-format.mjs';
import {baghdadToday,partyType} from './party-balances-utils.mjs';
import {customerDirection,ledgerTabs,periodCaption,dateRange,ranges} from './customer-ledger-utils.mjs';

export function IQD({amount,absolute=false,testId}){
 const text=formatMoney(absolute?Math.abs(amount):amount);
 return <span className="ledgerMoney" data-long={text.length>=13}>
  <bdi dir="ltr" data-testid={testId}>{text}</bdi> <small>د.ع</small>
 </span>;
}

export function LedgerHero({account,period,options,totals,ready,invalid}){
 const amount=account.balance;
 const current=ready&&amount!=null&&String(amount).trim()!==''&&Number.isFinite(Number(amount));
 const state=!current?'unavailable':amount>0?'debt':amount<0?'credit':'settled';
 const dated=!!(options.from||options.to);
 return <section className="ledgerHero" aria-label="رصيد العميل الحالي" data-balance-state={state}>
  <div className="ledgerProfile">
   <div><h2><bdi>{account.name}</bdi></h2>
    <span><em>{partyType(account.customerType)}</em>{account.ownerName&&<><AppIcon name="user" size={15}/><bdi>{account.ownerName}</bdi></>}</span>
   </div>
   {account.phone&&<PhoneActions phone={account.phone} label={account.name}/>}
  </div>
  <div className="ledgerCurrent" aria-live="polite">
   <span>الرصيد الحالي</span>
   {current?<><strong data-testid="customer-current-balance" data-balance={Number(amount)}>
    <IQD amount={amount} absolute testId={!dated?'statement-balance':undefined}/>
   </strong><b>{customerDirection(amount)}</b></>:<span role="status">تعذّر عرض الرصيد الحالي</span>}
  </div>
  {!invalid&&<div className="ledgerMetrics">
   <div><span><i/>{totals.restricted?'المبيعات الظاهرة':dated?'مبيعات الفترة':'إجمالي المبيعات'}</span><b><IQD amount={totals.sales}/></b></div>
   <div><span><i/>{totals.restricted?'صافي التسديدات الظاهرة':dated?'صافي تسديدات الفترة':'صافي التسديدات'}</span><b><IQD amount={totals.payments}/></b></div>
  </div>}
  {!invalid&&dated&&<div className="ledgerDated">
   <span>رصيد نهاية الفترة <bdi>{periodCaption(options)}</bdi></span>
   <b><IQD amount={period.balance} absolute testId="statement-balance"/></b>
   <small>{customerDirection(period.balance)}</small>
  </div>}
 </section>;
}

export function LedgerExplanation({period,totals,options}){
 const entries=[['رصيد أول المدة',period.opening],['الزيادات على الحساب',totals.increases],['التخفيضات والتسديدات',totals.decreases],['رصيد نهاية الفترة',period.balance]];
 return <details className="ledgerMath ledgerPanel">
  <summary><AppIcon name="calculator" size={17}/>كيف حُسب الرصيد؟ <AppIcon name="chevron" size={15}/></summary>
  <p>{periodCaption(options)} · {period.all.length} حركة</p>
  <dl>{entries.map(([label,amount],i)=><div key={label}><dt>{label}</dt><dd>
   {i===1&&<span>+</span>}{i===2&&<span>−</span>} <IQD amount={amount}/>
  </dd></div>)}</dl>
  <p>{customerDirection(period.balance)}. الرصيد السالب حقّ للعميل.</p>
  {totals.cashSales>0&&<p>تتضمن المبيعات فواتير نقدية بقيمة <IQD amount={totals.cashSales}/> لم تزد الدين.</p>}
  {period.originalOpening!==0&&<p>الرصيد الافتتاحي المسجّل ضمن الحركات <IQD amount={period.originalOpening}/>.</p>}
 </details>;
}

export function LedgerControls({options,period,update,expanded,toggle,reset,invalid}){
 const {from,to,days,category,query,order}=options;
 const input=useRef(null);
 const filtered=!!(from||to||query.trim()||category!=='all');
 const today=baghdadToday();
 return <div className="ledgerControls">
  <div className="ledgerTabs" role="group" aria-label="أقسام حساب العميل">
   {ledgerTabs.map(([key,label])=><button type="button" key={key} aria-label={label} aria-pressed={key===category} onClick={()=>update({category:key})}>
    {label}{!invalid&&<small>{period.counts[key]}</small>}
   </button>)}
  </div>
  <div className="ledgerBar">
   <div className="ledgerSearch"><AppIcon name="search" size={19}/><input type="search" ref={input}
    value={query} aria-label="بحث حركات الحساب" maxLength={170} placeholder="رقم الوصل أو البيان" autoComplete="off" onChange={e=>update({query:e.target.value})}/>
    {query&&<button type="button" aria-label="مسح بحث الحركات" onClick={()=>{update({query:''});input.current?.focus();}}><AppIcon name="close" size={17}/></button>}
   </div>
   <button type="button" aria-label="تصفية حركات الحساب" className="ledgerDatesTrigger" aria-expanded={expanded} onClick={toggle}>
    <AppIcon name="calendar" size={17}/>{from||to?'تعديل الفترة':'الفترة'}
   </button>
  </div>
  {expanded&&<div className="ledgerPanel ledgerDates">
   <div className="ledgerRanges" role="group" aria-label="فترة الحساب">
    {ranges.map(([key,label])=><button type="button" key={key} aria-pressed={days===key} onClick={()=>update(dateRange(key,today))}>{label}</button>)}
   </div>
   <div className="ledgerDateFields">
    <label>من تاريخ<input aria-label="من تاريخ" type="date" value={from} max={today} onChange={e=>update({from:e.target.value,days:''})}/></label>
    <label>إلى تاريخ<input aria-label="إلى تاريخ" type="date" value={to} max={today} onChange={e=>update({to:e.target.value,days:''})}/></label>
   </div>
   <div className="ledgerBar">
    <button type="button" className="ledgerSolid" disabled={invalid} onClick={toggle}>عرض النتائج</button>
    <button type="button" onClick={()=>update(dateRange('all'))}>إلغاء الفترة</button>
   </div>
  </div>}
  {invalid?<p className="ledgerWarning" role="alert">اختر تاريخ بداية يسبق تاريخ النهاية أو يساويه، على ألا يتجاوز تاريخ اليوم.</p>:
   <div className="ledgerCaption">
    <b><bdi>{periodCaption(options)}</bdi> · {period.rows.length} حركة</b>
    <button type="button" className="ledgerOrder" onClick={()=>update({order:order==='asc'?'desc':'asc'})}>
     <AppIcon name="exchange" size={15}/>{order==='asc'?'الأقدم أولاً':'الأحدث أولاً'}
    </button>
   </div>}
  {filtered&&<div className="ledgerClear">
   {!invalid&&<span>{category==='all'&&!query.trim()?'التاريخ المحدد بتوقيت بغداد':'التصفية لا تغيّر رصيد الحساب'}</span>}
   <button type="button" onClick={reset}>مسح التصفية</button>
  </div>}
  {!invalid&&(category!=='all'||query.trim())&&period.rows.length>0&&<div className="ledgerMatch">
   <span>{category==='payments'?'صافي التسديدات':category==='invoices'?'مجموع المبيعات':'مجموع أثر الحركات'} المعروضة</span>
   <b><IQD amount={category==='payments'?period.visibleTotals.payments:category==='invoices'?period.visibleTotals.sales:period.visibleTotals.net}/></b>
  </div>}
 </div>;
}
