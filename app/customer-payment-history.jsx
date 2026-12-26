'use client';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {canOpenPage} from './access-utils.mjs';
import {refreshAfterSave} from './data-refresh.mjs';
import AppIcon from './app-icons';
import {money,receiptNumber} from './supplier-utils.mjs';
import {ledgerQuery} from './customer-ledger-utils.mjs';
import {canAdjustPayment,paymentDate} from './payment-adjustment.mjs';
import StatementPaymentEditor from './statement-payment-editor';
import PaymentAdjustmentNotice from './payment-adjustment-notice';

export default function CustomerPaymentHistory({profile,initialId,initialAction='update',backLabel='تسديد جديد',onBack,onChanged,a4}){
 const canRequest=canOpenPage(profile,'deletionRequests');
 const [rows,setRows]=useState([]),[query,setQuery]=useState(''),[offset,setOffset]=useState(0);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[result,setResult]=useState(null);
 const [selected,setSelected]=useState(null),[action,setAction]=useState(initialAction),[refresh,setRefresh]=useState(0);
 const origin=useRef(null),panel=useRef(null),initial=useRef(initialId);
 useEffect(()=>{
  let live=true;
  setLoading(true);setError('');
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
   try{
    const r=await supabase.rpc('solar_customer_payment_manage',{action:'list',payload:{query:ledgerQuery(query),offset}}).abortSignal(controller.signal);
    if(r.error)throw r.error;
    if(!live)return;
    const list=(r.data.rows||[]).map(row=>({...row,kind:'customer_payment'}));
    setRows(list);
    if(initial.current!=null){
     const row=list.find(row=>String(row.id)===String(initial.current));
     if(row)setSelected(row);
     else if(initialAction==='update')setSelected({id:initial.current,kind:'customer_payment'});
     initial.current=null;
    }
   }catch(e){if(live){setRows([]);setError(e.message||'تعذّر تحميل سجل التسديدات.');}}
   finally{if(live)setLoading(false);}
  },query?180:0);
  return()=>{live=false;clearTimeout(timer);controller.abort();};
 },[query,offset,refresh,initialAction]);
 function open(row,operation,node){
  setAction(operation);setSelected(row);setResult(null);origin.current=node;
 }
 function close(saved){
  setSelected(null);
  if(saved){
   setResult(saved);setRefresh(n=>n+1);
   refreshAfterSave(onChanged,()=>setError('تم الحفظ. حدّث بيانات البرنامج لإظهار التغيير في بقية الأقسام.'));
  }
  requestAnimationFrame(()=>{
   const target=!saved&&origin.current?.isConnected?origin.current:panel.current;
   target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
  });
 }
 return <section ref={panel} tabIndex={-1} className="accountWorkspace receiptHistoryWorkspace">
  {selected&&<StatementPaymentEditor profile={profile} movement={selected} action={action} backLabel="رجوع إلى السجل"
    amountLabel="مبلغ تعديل تسديد الجملة" onBack={()=>close()} onChanged={close}/>}
  <div hidden={!!selected} className="paHistory">
   <header className="workspaceHead"><div><h1>تسديدات الجملة</h1><p>ابحث باسم العميل أو برقم وصل التسديد الأصلي.</p></div>
    <button type="button" className="uiButton primary" onClick={onBack}><AppIcon name="add" size={17}/>{backLabel}</button></header>
   {error&&<p className="accountAlert error" role="alert">{error}</p>}
   <PaymentAdjustmentNotice result={result} a4={a4}/>
   <div className="receiptHistorySearch"><label>بحث بالاسم أو رقم الوصل<input aria-label="بحث سجل تسديدات الجملة" value={query}
    onChange={e=>{setQuery(e.target.value);setOffset(0);}} placeholder="اسم الزبون أو رقم الوصل…"/></label>
    <button type="button" className="uiButton secondary" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>تحديث السجل</button></div>
   {loading?<p role="status">جارٍ تحميل التسديدات…</p>:<div className="receiptHistoryList">
    {rows.slice(0,50).map(row=>{
     const editable=row.cash?canAdjustPayment(profile,row):row.canManage;
     return <article className="receiptHistoryCard" key={row.id}>
      <header><div><h2>{row.party}</h2><span>وصل <bdi>#{receiptNumber(row)}</bdi> · <bdi>{paymentDate(row.date)}</bdi></span></div>
       <b><bdi>{money(Math.abs(row.total))}</bdi> <small>د.ع</small></b></header>
      <p>{row.cash?'تسديد نقدي':'إضافة على الحساب'} · قاصة {row.cashOwnerName}</p>
      {row.hasAdjustments&&<div className="paArchiveNet"><div>صافي التسديد الحالي <b><bdi>{money(row.netTotal)}</bdi> د.ع</b></div></div>}
      {row.notes&&<p className="receiptHistoryNote">{row.notes}</p>}
      <div className="receiptHistoryActions">{editable?<><button type="button" className="uiButton primary" onClick={e=>open(row,'update',e.currentTarget)}>تعديل التسديد</button>
       {canRequest&&!row.hasAdjustments&&<button type="button" className="uiButton receiptDelete" onClick={e=>open(row,'delete',e.currentTarget)}>حذف التسديد</button>}</>:
       <small>التعديل غير متاح لهذا الوصل.</small>}</div>
     </article>;
    })}
    {!rows.length&&!error&&<p className="uiEmpty">لا توجد تسديدات مطابقة للبحث.</p>}
   </div>}
   {(offset>0||rows.length>50)&&<div className="uiPagination">
    <button disabled={!offset||loading} onClick={()=>setOffset(n=>Math.max(0,n-50))}>السابق</button>
    <span>{offset+1}–{offset+Math.min(rows.length,50)}</span>
    <button disabled={rows.length<=50||loading} onClick={()=>setOffset(n=>n+50)}>التالي</button></div>}
  </div>
 </section>;
}
