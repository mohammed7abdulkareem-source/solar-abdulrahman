'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import CustomerPeriodDocuments from './customer-period-documents';
import {groupedInvoicesBody} from './party-invoice-reports.mjs';
import {customerLedgerDocument} from './customer-ledger-document.mjs';
import {periodCaption,ledgerCsv,ledgerQuery} from './customer-ledger-utils.mjs';
import {escapeHtml,invoiceDate} from './document-format.mjs';

export default function LedgerExport({account,period,options,a4,invoiceData,documentRevision,close}){
 const {from,to,query,category}=options;
 const [detailed,setDetailed]=useState(false);
 const invoices=category==='invoices'&&detailed;
 const title=invoices?'مبيعات العميل':category==='payments'?'كشف التسديدات':'كشف حساب عميل';
 const html=useMemo(()=>{
  if(invoices&&!invoiceData.ready)return '';
  const body=invoices?groupedInvoicesBody(account,period,from,to,invoiceData.documents,options):customerLedgerDocument(account,period,options);
  const subtitle=invoices?escapeHtml(account.name):'<span class="lgRepeatName">'+escapeHtml(account.name)+'</span>تاريخ الإصدار '+invoiceDate(new Date());
  return a4(title,body,'',subtitle);
 },[account,a4,period,options,from,to,invoices,invoiceData.documents,invoiceData.ready,title]);
 function saveCsv(){
  const link=document.createElement('a');
  const url=URL.createObjectURL(new Blob([ledgerCsv(account,period,options)],{type:'text/csv;charset=utf-8'}));
  link.href=url;link.download='كشف-'+account.name+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
 }
 return <section className="ledgerPanel ledgerExport" aria-label="تصدير كشف الحساب">
  <header><h2>{title}</h2><button className="ledgerIcon" type="button" onClick={close} aria-label="إغلاق التصدير"><AppIcon name="close" size={19}/></button></header>
  <p>{periodCaption(options)} · {period.rows.length} حركة مطابقة، مرتّبة من الأقدم إلى الأحدث.</p>
  {category==='invoices'&&<label><input type="checkbox" checked={detailed} onChange={e=>setDetailed(e.target.checked)}/>تضمين تفاصيل مواد الفواتير في ملف PDF</label>}
  <ReportActions enabled={!!html} html={html} disabledNotice={invoiceData.error||'جارٍ تحميل تفاصيل الفواتير…'} filename={title+'-'+account.name}/>
  <button type="button" className="ledgerCsv" onClick={saveCsv}><AppIcon name="download" size={17}/>تحميل الحركات بصيغة CSV لبرنامج Excel</button>
  {period.rows.some(r=>!r.receiptRestricted)&&<details className="partyOriginalDocuments">
   <summary>تصدير الوصولات الأصلية الكاملة</summary>
   <CustomerPeriodDocuments key={documentRevision} account={account} from={from} to={to} category={category} query={ledgerQuery(query)} a4={a4}/>
  </details>}
 </section>;
}
