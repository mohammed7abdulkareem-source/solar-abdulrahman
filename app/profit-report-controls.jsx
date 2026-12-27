'use client';
import {useState} from 'react';
import {settlementFilterNote} from './profit-insights.mjs';
import AppIcon from './app-icons';

export const profitScopes=[
 ['company-period','ربح الشركة','building'],
 ['company-all-time','منذ البداية','calendar'],
 ['user-period','أرباح المستخدمين','users']
];
export const profitSaleLabels={all:'الجملة والمنظومات المغلقة',sale:'بيع الجملة',system:'المنظومات المغلقة'};

export function profitDateRange(preset,today){
 const first=today.slice(0,7)+'-01';
 if(preset==='today')return {from:today,to:today};
 if(preset==='week')return {from:new Date(Date.parse(today+'T12:00:00Z')-6*86400000).toISOString().slice(0,10),to:today};
 if(preset==='month')return {from:first,to:today};
 if(preset==='previous'){
  const end=new Date(Date.parse(first+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  return {from:end.slice(0,7)+'-01',to:end};
 }
 if(preset==='year')return {from:today.slice(0,4)+'-01-01',to:today};
 return {from:'',to:''};
}

export function ProfitScopeTabs({scope,onChange,disabled}){
 return <nav className="profitScopeTabs" aria-label="نطاق تقرير الأرباح">{profitScopes.map(([key,name,icon])=>
  <button type="button" data-profit-scope={key} aria-pressed={scope===key} disabled={disabled} onClick={()=>onChange(key)} key={key}>
   <AppIcon name={icon} size={19}/><span>{name}</span>
  </button>)}</nav>;
}

export function ProfitPeriodFilters({today,period,preset,type,onPeriod,onType,disabled,lockType=false}){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(period);
 function apply(key,range){onPeriod(key,range);setEditing(false);}
 const options=[['today','اليوم'],['week','آخر ٧ أيام'],['month','هذا الشهر'],['previous','الشهر الماضي'],['year','هذه السنة'],['all','كل الفترات']];
 return <section className="insightFilters" aria-label="اختيارات فترة الأرباح">
  <div className="insightFilterFields">
   <label>الفترة<select aria-label="فترة التقرير" value={preset} disabled={disabled} onChange={e=>apply(e.target.value,profitDateRange(e.target.value,today))}>
    {options.map(([key,label])=><option key={key} value={key}>{label}</option>)}
    {preset==='custom'&&<option value="custom">فترة مخصصة</option>}
   </select></label>
   <label>المبيعات<select aria-label="نوع مبيعات تقرير الأرباح" value={type} disabled={disabled||lockType} onChange={e=>onType(e.target.value)}>
    {Object.entries(profitSaleLabels).map(([key,label])=><option key={key} value={key}>{key==='all'?'كل المبيعات':label}</option>)}
   </select></label>
  </div>
  <button type="button" className="insightDates" aria-label="فترة مخصصة" aria-expanded={editing} disabled={disabled} onClick={()=>{setDraft(period);setEditing(!editing);}}>
   <AppIcon name="calendar" size={16}/><span><bdi>{period.from||'البداية'}</bdi> حتى <bdi>{period.to||today}</bdi></span><b>{editing?'إغلاق':'تخصيص'}</b>
  </button>
  {editing&&<form className="profitCustomPeriod" onSubmit={event=>{event.preventDefault();apply('custom',draft);}}>
   <label>من تاريخ<input type="date" aria-label="بداية فترة الأرباح" max={draft.to||today} value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
   <label>إلى تاريخ<input type="date" aria-label="نهاية فترة الأرباح" min={draft.from||undefined} max={today} value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
   <button className="uiButton primary" disabled={disabled||(!draft.from&&!draft.to)}>تطبيق الفترة</button>
  </form>}
  {type!=='all'&&<small className="profitFilterNote">نوع البيع يصفّي الفواتير. تبقى مصاريف الفترة وأرباحها الخارجية وفروق الصرف كاملة في الصافي. {settlementFilterNote}</small>}
 </section>;
}
