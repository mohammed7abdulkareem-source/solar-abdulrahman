'use client';
import {useState} from 'react';
import {money} from './supplier-utils.mjs';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {profitUsersReport} from './profit-balance-report.mjs';

export default function ProfitUsersList({users,period,type,onSelect,a4}){
 const [query,setQuery]=useState(''),[exportOpen,setExportOpen]=useState(false);
 const shown=users.filter(user=>user.name.toLocaleLowerCase('ar').includes(query.trim().toLocaleLowerCase('ar')));
 const document=exportOpen?profitUsersReport({users,from:period.from,to:period.to,type}):'';
 return <section className="profitOwnersPanel" aria-label="أرباح المستخدمين للفترة">
  <div className="companySectionHeading"><div><h2>أرباح المستخدمين للفترة</h2><p>اختر اسم المستخدم لعرض فواتيره ومصاريفه وتسوياته.</p></div>
   <button type="button" className="companyProfitRefresh" aria-expanded={exportOpen} onClick={()=>setExportOpen(!exportOpen)}><AppIcon name="printer" size={17}/>تصدير القائمة</button></div>
  {query&&exportOpen&&<p>التصدير يشمل جميع مستخدمي الفترة.</p>}
  {exportOpen&&<ReportActions enabled html={a4('تقرير أرباح المستخدمين للفترة',document,'')} filename="أرباح-المستخدمين-للفترة"/>}
  {users.length>0&&<label className="profitUserSearch"><AppIcon name="search" size={16}/><input aria-label="بحث عن مستخدم في الأرباح" placeholder="بحث باسم المستخدم" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  {shown.length>0?<div className="profitUserTable">
   <div className="profitUserTableHead" aria-hidden="true"><span>المستخدم</span><span>الربح المعتمد للتقسيم</span><span>الحصة المصروفة للمستخدم</span><span/></div>
   {shown.map(user=><button key={user.id} type="button" className="profitUserRow" data-profit-user={user.id} onClick={()=>onSelect(user)} aria-label={'عرض أرباح '+user.name}>
    <span className="profitUserName"><i aria-hidden="true">{user.name.trim().slice(0,1)}</i><span><strong>{user.name}</strong><small>{user.invoiceCount} فاتورة{user.active===false?' · حساب موقوف':''}</small></span></span>
    <span className="profitUserNumber"><small>الربح المعتمد للتقسيم</small><b className={Number(user.period.earned)<0?'profitNegative':''}><bdi>{money(user.period.earned)}</bdi> <em>د.ع</em></b></span>
    <span className="profitUserNumber"><small>الحصة المصروفة للمستخدم</small><b><bdi>{money(user.employeeShare)}</bdi> <em>د.ع</em></b></span>
    <span className="profitUserOpen"><AppIcon name="arrow" size={16}/></span></button>)}
  </div>:<p className="companyProfitEmpty">{query?'لا يوجد مستخدم يطابق البحث.':'لا يوجد مستخدمون ضمن هذا التقرير.'}</p>}
 </section>;
}
