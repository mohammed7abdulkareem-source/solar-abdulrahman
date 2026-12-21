'use client';
import {useMemo} from 'react';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {balancesDocument} from './party-balances-utils.mjs';
import {debtorOrders,paymentWindows,reportDate} from './debtor-view.mjs';

export default function DebtorExport({view,options,a4,close}){
 const {asOf,order,payments}=options;
 const {rows,legacy,wholesale,systems,ownerName}=view;
 const html=useMemo(()=>{
  const report=balancesDocument(rows,{...options,wholesale,systems,ownerName,unresolved:legacy,
   sortLabel:debtorOrders.find(([id])=>id===order)?.[1],
   paymentLabel:payments==='all'?'':paymentWindows.find(([id])=>id===payments)?.[1]});
  return a4('مدينون العملاء',report,'',options.groupByOwner?'تجميع حسب مسؤول الحساب':'أرصدة العملاء');
 },[a4,rows,options,wholesale,systems,ownerName,legacy,order,payments]);
 return <section id="dueExport" className="duePanel dueExport" aria-label="تصدير تقرير المدينين">
  <header><h2>تقرير المدينين</h2>
   <button type="button" aria-label="إغلاق التصدير" onClick={close}><AppIcon name="close" size={19}/></button>
  </header>
  <p><bdi>{ownerName}</bdi> · <bdi dir="ltr">{reportDate(asOf)}</bdi></p>
  <p>يشمل التقرير جميع النتائج المطابقة ({rows.length}) مع خيارات العرض الحالية{legacy.length?' وملحق الحركات القديمة':''}.</p>
  <ReportActions enabled html={html} filename={'مدينون العملاء-'+(ownerName||'')+'-'+asOf}/>
 </section>;
}
