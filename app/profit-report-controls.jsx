'use client';
import {useState} from 'react';
import AppIcon from './app-icons';

export const profitScopes=[
 ['company-period','الشركة خلال فترة','calendar'],
 ['company-all-time','الشركة منذ البداية','building'],
 ['user-period','أرباح المستخدمين','users']
];
export const profitSaleLabels={all:'الجملة والمنظومات المغلقة',sale:'بيع الجملة',system:'المنظومات المغلقة'};

export function profitDateRange(preset,today){
 const first=today.slice(0,7)+'-01';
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

export function ProfitPeriodFilters({today,period,preset,type,onPeriod,onType,disabled}){
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(period);
 function apply(key,range){onPeriod(key,range);setEditing(false);}
 return <section className="profitPeriodControls" aria-label="اختيارات فترة الأرباح">
  <div className="profitPeriodLine"><div className="profitPeriodTitle"><AppIcon name="calendar" size={17}/><strong>فترة التقرير</strong><span className="profitSelectionDates"><bdi>{period.from||'البداية'}</bdi> حتى <bdi>{period.to||today}</bdi></span></div>
   <div className="profitPeriodChoices">{[['month','هذا الشهر'],['previous','الشهر الماضي'],['year','هذه السنة'],['all','كل الفترات']].map(([key,label])=>
    <button type="button" key={key} disabled={disabled} aria-pressed={!editing&&preset===key} onClick={()=>apply(key,profitDateRange(key,today))}>{label}</button>)}
    <button type="button" aria-expanded={editing} aria-pressed={editing||preset==='custom'} disabled={disabled} onClick={()=>{setDraft(period);setEditing(!editing);}}>فترة مخصصة</button>
   </div>
  </div>
  {editing&&<form className="profitCustomPeriod" onSubmit={event=>{event.preventDefault();apply('custom',draft);}}>
   <label>من تاريخ<input type="date" aria-label="بداية فترة الأرباح" max={draft.to||today} value={draft.from} onChange={e=>setDraft({...draft,from:e.target.value})}/></label>
   <label>إلى تاريخ<input type="date" aria-label="نهاية فترة الأرباح" min={draft.from||undefined} max={today} value={draft.to} onChange={e=>setDraft({...draft,to:e.target.value})}/></label>
   <button className="uiButton primary" disabled={disabled||(!draft.from&&!draft.to)}>تطبيق الفترة</button>
  </form>}
  <div className="profitPeriodMeta">
   <label>نوع المبيعات<select aria-label="نوع مبيعات تقرير الأرباح" value={type} disabled={disabled} onChange={e=>onType(e.target.value)}>{Object.entries(profitSaleLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
  </div>
  {type!=='all'&&<small className="profitFilterNote">اختيار نوع البيع يصفّي الفواتير. تدخل مصاريف الفترة وأرباحها الخارجية وفروق الصرف كاملة في صافي الربح.</small>}
 </section>;
}
