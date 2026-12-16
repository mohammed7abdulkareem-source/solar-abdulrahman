'use client';
import {useState} from 'react';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {profitUsersReport} from './profit-balance-report.mjs';
import {profitCyclesDocument} from './profit-cycle-document.mjs';
import {cycleCaption,externalResetCaption} from './profit-insights.mjs';
import {InsightMoney} from './profit-cycle';
import {normalizeSearch} from './party-search-utils.mjs';

export default function ProfitUsersList({users,period,type,onSelect,a4,cycle=false}){
 const [query,setQuery]=useState(''),[exportOpen,setExportOpen]=useState(false);
 const search=normalizeSearch(query);
 const shown=users.filter(user=>normalizeSearch(user.name).includes(search));
 const title=cycle?'أرباح المستخدمين من آخر تصفية':'تقرير أرباح المستخدمين للفترة';
 const document=exportOpen?(cycle?profitCyclesDocument({users,to:period.to}):profitUsersReport({users,from:period.from,to:period.to,type})):'';
 const earnedLabel=cycle?'الربح الجديد':'ربح الفترة قبل التسويات';
 const secondLabel='الرصيد الحالي بعد التسويات';
 return <section className="profitOwnersPanel" aria-label={title}>
  <div className="companySectionHeading"><h2>{cycle?'آخر تصفية لكل مستخدم':'أرباح المستخدمين للفترة'}</h2>
   <button type="button" className="companyProfitRefresh" aria-label="تصدير القائمة" aria-expanded={exportOpen} onClick={()=>setExportOpen(!exportOpen)}><AppIcon name="printer" size={17}/>طباعة القائمة</button></div>
  <p>{cycle?'يبدأ حساب كل مستخدم من آخر تصفية أو تسوية خارجية بتصفير رصيده.':'يشمل الرصيد الحالي جميع الفترات وأنواع المبيعات.'} اختر اسم المستخدم لعرض كشفه وطباعته.</p>
  {query&&exportOpen&&<p>التصدير يشمل جميع المستخدمين.</p>}
  {exportOpen&&<ReportActions enabled={!!document} html={document?a4(title,document,''):''} filename={title}/>}
  {users.length>0&&<label className="profitUserSearch"><AppIcon name="search" size={18}/><input aria-label="بحث عن مستخدم في الأرباح" placeholder="بحث باسم المستخدم" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  {shown.length>0?<div className="profitUserTable">
   <div className="profitUserTableHead" aria-hidden="true"><span>المستخدم</span><span>{earnedLabel}</span><span>{secondLabel}</span><span/></div>
   {shown.map(user=><button key={user.id} type="button" className="profitUserRow" data-profit-user={user.id} onClick={()=>onSelect(user)} aria-label={'عرض أرباح '+user.name}>
    <span className="profitUserName"><i aria-hidden="true">{user.name.trim().slice(0,1)}</i><span><strong>{user.name}</strong>
     <small>{cycle?cycleCaption(user.cycle):user.invoiceCount+' فاتورة'}{user.active===false?' · حساب موقوف':''}</small>
     {user.lastExternalReset&&(!cycle||user.cycle.kind!=='reset')&&<small>{externalResetCaption(user.lastExternalReset)}</small>}
     {cycle&&user.lastExternalReset&&<small>مبلغ آخر تسوية خارجية <InsightMoney value={user.lastExternalReset.before}/></small>}
     {!cycle&&user.period.externalCount>0&&<small>المسوّى خارجيًا خلال الفترة <InsightMoney value={user.period.externalSettled}/></small>}
     {!cycle&&user.approvedCount>0&&<small>الحصة المصروفة <InsightMoney value={user.employeeShare}/></small>}
    </span></span>
    <span className="profitUserNumber"><small>{earnedLabel}</small><InsightMoney value={cycle?user.cycle.earned:user.period.earned}/></span>
    <span className="profitUserNumber"><small>{secondLabel}</small><InsightMoney value={user.remaining}/></span>
    <span className="profitUserOpen"><AppIcon name="arrow" size={16}/></span></button>)}
  </div>:<p className="companyProfitEmpty">{query?'لا يوجد مستخدم يطابق البحث.':'لا يوجد مستخدمون ضمن هذا التقرير.'}</p>}
 </section>;
}
