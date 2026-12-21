'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import AppIcon from './app-icons';
import {baghdadToday} from './party-balances-utils.mjs';
import {validReportDate} from './debtor-view.mjs';
import {compactPeriod} from './compact-party-utils.mjs';
import {ledgerTotals,ledgerFilter,initialLedger} from './customer-ledger-utils.mjs';
import {useCustomerInvoiceLines} from './party-invoice-lines';
import {LedgerHero,LedgerExplanation,LedgerControls} from './customer-ledger-panels';
import {LedgerRows,MovementSummary} from './customer-ledger-rows';
import './customer-account-detail.css';
import './customer-ledger.css';

const loading=()=> <p role="status" className="ledgerNotice">جارٍ التحميل…</p>;
const CustomerMovementDocument=dynamic(()=>import('./customer-movement-document'),{loading});
const CustomerReceiptManager=dynamic(()=>import('./customer-receipt-manager'),{loading});
const LedgerExport=dynamic(()=>import('./customer-ledger-export'),{loading});
const pageSize=30;

export default function CustomerLedger({account,a4,documentRevision,onBack,onRefresh,backLabel,balanceStatus='ready',
 onEdit,onPayment,onSale,renderMatch,identityActions,receiptManagement,renderReceiptActions,initialStatement}){
 const [options,setOptions]=useState(initialStatement?.options||initialLedger);
 const [limit,setLimit]=useState(initialStatement?.limit||pageSize);
 const [panel,setPanel]=useState(''),[page,setPage]=useState(''),[detailId,setDetailId]=useState('');
 const origin=useRef(null);
 const {from,to,query,category,order}=options;
 const today=baghdadToday(),invalid=!!((from&&!validReportDate(from,today))||(to&&!validReportDate(to,today))||(from&&to&&from>to));
 const period=useMemo(()=>compactPeriod(account.rows,from,to),[account.rows,from,to]);
 const totals=useMemo(()=>ledgerTotals(period.all),[period]);
 const result=useMemo(()=>ledgerFilter(period,category,query),[period,category,query]);
 const rows=useMemo(()=>order==='desc'?[...result.rows].reverse():result.rows,[order,result]);
 const ready=balanceStatus==='ready';
 const invoiceView=category==='invoices'&&!page&&ready&&!invalid;
 // The screen only needs visible lines. A detailed printout covers all matches.
 const invoiceRows=panel==='export'?result.rows:rows.slice(0,limit);
 const invoiceData=useCustomerInvoiceLines(account,invoiceRows,invoiceView,documentRevision);
 const detail=page==='detail'?period.all.find(r=>r.id===detailId&&!r.receiptRestricted):null;
 const canManage=!!(identityActions||receiptManagement||renderMatch||onEdit);
 const update=patch=>{setOptions(old=>({...old,...patch}));setLimit(pageSize);if(panel==='export')setPanel('');};
 const reset=()=>{update(initialLedger);setPanel('');};
 function toggle(key){setPanel(old=>old===key?'':key);}
 function show(next,id){
  origin.current={y:window.scrollY,trigger:document.activeElement};
  setPage(next);setDetailId(id);window.scrollTo({top:0,behavior:'instant'});
 }
 function close(){
  setPage('');setDetailId('');
 }
 useEffect(()=>{
  if(page==='detail'&&!detail||page==='manage'&&!receiptManagement)close();
  if(page||!origin.current)return;
  const frame=requestAnimationFrame(()=>{
   const {y,trigger}=origin.current;
   origin.current=null;
   if(trigger?.isConnected)trigger.focus({preventScroll:true});
   window.scrollTo({top:y,behavior:'instant'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[page,detail,receiptManagement]);
 const title=page==='manage'?'إدارة الوصولات':page==='detail'?'تفاصيل الحركة':page==='match'?'مطابقة الحساب':'كشف حساب عميل';
 const active=!!page;
 const checkpoint={options,limit};
 const exportOpen=panel==='export'&&!invalid&&ready;
 return <section className="ledgerShell ledgerAccount" data-party-type="customer" dir="rtl">
  <header className="ledgerHead">
   <button type="button" className="ledgerIcon" onClick={active?close:onBack} aria-label={active?'رجوع للحساب':backLabel||'رجوع للقائمة'}><AppIcon name="arrow" size={18}/></button>
   <h1>{title}</h1>
   <button type="button" className="ledgerIcon" aria-label="تحديث الحساب" disabled={balanceStatus==='loading'} onClick={onRefresh}><AppIcon name="refresh" size={18}/></button>
   {!active&&<button type="button" className="ledgerSolid" aria-expanded={exportOpen} disabled={invalid||!ready} onClick={()=>toggle('export')}>
    <AppIcon name="download" size={17}/>تصدير</button>}
  </header>
  {!ready?<div className="ledgerNotice" role="status">{balanceStatus==='loading'?'جارٍ تحديث كشف الحساب…':'تعذّر عرض الكشف. أعد تحديث الحساب.'}</div>:
  active?<div className="ledgerSubpage">
   <h2><bdi>{account.name}</bdi></h2>
   {page==='manage'&&<CustomerReceiptManager rows={receiptManagement?.rows||[]} currency={account.currency} renderActions={renderReceiptActions}/>}
   {page==='match'&&renderMatch?.()}
   {detail&&<>
    <div className="ledgerPanel"><MovementSummary row={detail} detail/>{renderReceiptActions?.(detail)}</div>
    <CustomerMovementDocument key={account.id+':'+detail.id+':'+documentRevision+':'+account.token} account={account} movementId={detail.id} a4={a4}/>
   </>}
  </div>:<>
   <LedgerHero {...{account,period,options,totals,ready,invalid}}/>
   {(onPayment||onSale||canManage)&&<nav className="ledgerActions" aria-label="إجراءات حساب العميل">
    {onPayment&&<button type="button" className="ledgerPay" onClick={()=>onPayment(checkpoint)}><AppIcon name="wallet" size={17}/>تسديد جديد</button>}
    {onSale&&<button type="button" onClick={()=>onSale(checkpoint)}><AppIcon name="add" size={17}/>بيع جديد</button>}
    {canManage&&<button type="button" aria-expanded={panel==='manage'} onClick={()=>toggle('manage')}><AppIcon name="settings" size={17}/>إدارة الحساب</button>}
   </nav>}
   {panel==='manage'&&canManage&&<section className="ledgerPanel ledgerManagement" aria-label="إجراءات الحساب">
    <div className="customerIdentityActions">
     {identityActions}
     {onEdit&&<button type="button" onClick={onEdit}><AppIcon name="edit" size={17}/>تعديل البيانات</button>}
     {renderMatch&&<button type="button" onClick={()=>show('match')}><AppIcon name="calculator" size={17}/>مطابقة حساب</button>}
     {receiptManagement&&<button type="button" className="statementReceiptTrigger" onClick={()=>show('manage')}><AppIcon name="receipt" size={17}/>{receiptManagement.label}</button>}
    </div>
   </section>}
   {exportOpen&&<LedgerExport {...{account,options,a4,invoiceData,documentRevision}} period={result} close={()=>setPanel('')}/>}
   {!invalid&&<LedgerExplanation {...{period,totals,options}}/>}
   {totals.restricted&&<p className="ledgerPrivate">الرصيد يشمل جميع الحركات. تظهر تفاصيل الوصولات ومجاميع المبيعات والتسديدات ضمن صلاحياتك فقط.</p>}
   <LedgerControls {...{options,update,reset,invalid}} period={result} expanded={panel==='dates'} toggle={()=>toggle('dates')}/>
   {invoiceView&&invoiceData.error&&<p className="ledgerWarning" role="alert">{invoiceData.error} <button type="button" onClick={invoiceData.retry}>إعادة المحاولة</button></p>}
   {!invalid&&<LedgerRows {...{account,rows,invoiceView,invoiceData,limit}} open={r=>show('detail',r.id)} more={()=>setLimit(n=>n+pageSize)}/>}
  </>}
 </section>;
}
