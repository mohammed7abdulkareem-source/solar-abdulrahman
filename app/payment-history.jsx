'use client';
import {useEffect,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import PaymentAdjustmentNotice from './payment-adjustment-notice';
import {canAdjustPayment,isPaymentDifference,paymentDifferenceTitle} from './payment-adjustment.mjs';
import {refreshAfterSave} from './data-refresh.mjs';
import {supabase} from './supabase';
import {RecordNavigator,RecordViewSwitch,useRecordView} from './record-browser';
import {baghdadDay,canReadPaymentKind,paymentKinds,recordPage} from './record-browser-utils.mjs';
import {money,receiptQuery,supplierDocument} from './supplier-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {systemPaymentDocument} from './system-payment-utils.mjs';
import {currencyLabel} from './fx-utils.mjs';
import ReportActions from './report-actions';
import PhoneActions from './phone-actions';
import SupplierVoucherSummary from './supplier-voucher-summary';
import {archivedSupplierPayment} from './compact-party-utils.mjs';
import AppIcon from './app-icons';
import {canAccessSupplier,canOpenPage,canRequestReceiptDeletion} from './access-utils.mjs';
import {requestReceiptDeletion} from './receipt-deletion.mjs';

const StatementPaymentEditor=dynamic(()=>import('./statement-payment-editor'));
function PaymentReceipt({row,a4,profile}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{let live=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);setData(null);setError('');
  async function load(){
   const {data,error}=await supabase.rpc('solar_payment_history',{action:'get',payload:{id:row.id}}).abortSignal(controller.signal);
   if(error)throw error;
   if(!data?.receipt||(data.type==='supplier'&&!canAccessSupplier(profile,data.receipt)))throw new Error('الوصل غير متاح');
   const receipt=data.receipt;
   if(live&&data.type==='supplier'&&receipt.supplierId&&canOpenPage(profile,'supplierStatement')&&
      (receipt.beforeBalance==null||receipt.afterBalance==null)){
    // An archived voucher is still usable if its ledger is no longer visible.
    try{
     const {data:statement,error}=await supabase.rpc('solar_fx',{action:'statement',payload:{supplierId:receipt.supplierId}}).abortSignal(controller.signal);
     if(live&&!error)return setData({...data,receipt:archivedSupplierPayment(receipt,statement)});
    }catch{/* Use the original receipt without an inferred balance. */}
   }
   if(live)setData(data);
  }
  load().catch(e=>{if(live)setError(e.code?e.message:'تعذر تحميل الوصل. أعد المحاولة.');}).finally(()=>clearTimeout(timer));
  return()=>{live=false;clearTimeout(timer);controller.abort();};
 },[row.id,retry,profile]);
 if(error)return <p className="workflowError" role="alert">{error}<button type="button" onClick={()=>setRetry(n=>n+1)}>إعادة المحاولة</button></p>;
 if(!data)return <p role="status">جاري تحميل الوصل الأصلي…</p>;
 const receipt=data.receipt,doc=data.type==='supplier'?supplierDocument(receipt):systemPaymentDocument(receipt);
 return <div className="paymentArchiveDetail" aria-label="تفاصيل وصل التسديد">{data.type==='supplier'&&<SupplierVoucherSummary row={receipt}/>}{data.type==='customer'&&<dl className="paymentArchiveBalances"><div><dt>الحساب السابق</dt><dd><bdi>{money(receipt.oldBalance)} د.ع</bdi></dd></div><div><dt>الحساب بعد الحركة</dt><dd><bdi>{money(receipt.remaining)} د.ع</bdi></dd></div>{receipt.invoice&&<div><dt>المنظومة المرتبطة</dt><dd>#{receipt.invoice.receiptNo}</dd></div>}</dl>}<ReportActions enabled html={a4(doc.title,doc.body,doc.total,doc.subtitle)} filename={data.type==='supplier'?doc.title+'-'+row.receiptNo:doc.title+'-'+row.receiptNo}/></div>;
}
export default function PaymentHistory({profile,a4,onChanged,filterKind='',initialId=null}){
 const [mode,setMode]=useRecordView(profile.id,'payments'),[query,setQuery]=useState(''),[search,setSearch]=useState(''),[kind,setKind]=useState(filterKind),[from,setFrom]=useState(''),[to,setTo]=useState(''),[offset,setOffset]=useState(0),[position,setPosition]=useState(0),[refresh,setRefresh]=useState(0),[expanded,setExpanded]=useState(null);
 const [result,setResult]=useState({rows:[],count:0}),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [requesting,setRequesting]=useState(null),[requestMessage,setRequestMessage]=useState('');
 const [editing,setEditing]=useState(initialId==null?null:{id:initialId,kind:filterKind});
 const origin=useRef(null),panel=useRef(null);
 function close(result){
  setEditing(null);
  if(result){
   setRequestMessage(result);setRefresh(n=>n+1);
   refreshAfterSave(onChanged,()=>setError('تم الحفظ. أعد تحميل البيانات لتحديث بقية الأقسام.'));
  }
  requestAnimationFrame(()=>{
   const target=!result&&origin.current?.isConnected?origin.current:panel.current;
   target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
  });
 }
 const canRequest=row=>!isPaymentDifference(row)&&!row.hasAdjustments&&canRequestReceiptDeletion(profile,row.kind,row);
 const moved=useRef(false),deletionLock=useRef(false);
 async function requestDelete(row){if(!canRequest(row)||deletionLock.current)return;deletionLock.current=true;setRequesting(row.id);setError('');try{if(await requestReceiptDeletion(row.id,undefined,profile))setRequestMessage('تم إرسال طلب الحذف للإدارة؛ الوصل والقاصة لم يتغيرا.');}catch(e){setError(e.message||'تعذر إرسال طلب الحذف.');}finally{deletionLock.current=false;setRequesting(null);}}
 const invalid=!!from&&!!to&&from>to;
 useEffect(()=>{let live=true;const controller=new AbortController();setLoading(true);setError('');setExpanded(null);
  if(invalid){setResult({rows:[],count:0});setLoading(false);return()=>{live=false;};}
  supabase.rpc('solar_payment_history',{action:'list',payload:{query:search,kind,from:from||null,to:to||null,offset}}).abortSignal(controller.signal).then(({data,error})=>{if(!live)return;if(error)throw error;const visible=data.rows.filter(row=>row.kind!=='supplier_payment'||canAccessSupplier(profile,row));setResult({...data,rows:visible,count:data.count-(data.rows.length-visible.length)});if(offset>0&&offset>=data.count){setOffset(Math.floor(Math.max(0,data.count-1)/30)*30);setPosition(0);}}).catch(e=>{if(live){setError(e.message||'تعذر تحميل التسديدات.');setResult({rows:[],count:0});}}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;controller.abort();};
 },[search,kind,from,to,offset,refresh,invalid,profile]);
 const current=Math.min(position,Math.max(0,result.rows.length-1)),rows=mode==='single'?result.rows.slice(current,current+1):result.rows;
 const change=(setter,value)=>{setter(value);setOffset(0);setPosition(0);setExpanded(null);};
 const move=delta=>{moved.current=true;const next=recordPage(offset+current+delta,result.count);if(next.offset!==offset)setLoading(true);setOffset(next.offset);setPosition(next.index);setExpanded(null);};
 useEffect(()=>{if(!loading&&moved.current){document.querySelector('.paymentHistoryArchive .paymentArchiveCard')?.scrollIntoView({block:'start'});moved.current=false;}},[position,offset,loading]);
 return <section className="paymentHistoryArchive" ref={panel} tabIndex={-1}>
  {editing&&<StatementPaymentEditor profile={profile} movement={editing} onBack={()=>close()} onChanged={close} backLabel="الرجوع إلى التسديدات"/>}
  <div className="paHistory" hidden={!!editing}>
  <PaymentAdjustmentNotice result={requestMessage} a4={a4}/>
  <p className="archiveCount">{profile.is_admin?'الإدارة — تسديدات جميع المستخدمين':'تسديداتك فقط — ضمن صلاحياتك'}</p><form className="card form" onSubmit={e=>{e.preventDefault();const q=normalizeSearch(query);change(setSearch,/^[#\d,٬\s]+$/.test(q)?receiptQuery(q):query.trim());setRefresh(n=>n+1);}}><label>بحث برقم الوصل أو الاسم<input aria-label="بحث التسديدات السابقة" value={query} onChange={e=>setQuery(e.target.value)} placeholder="رقم الوصل / الزبون أو المورد"/></label>{!filterKind&&<label>نوع التسديد<select aria-label="نوع التسديد السابق" value={kind} onChange={e=>change(setKind,e.target.value)}><option value="">جميع الأنواع المسموحة</option>{paymentKinds.filter(([id])=>canReadPaymentKind(profile,id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}<div className="dateRange"><label>من<input aria-label="بداية فترة التسديدات" type="date" value={from} max={to||undefined} onChange={e=>change(setFrom,e.target.value)}/></label><label>إلى<input aria-label="نهاية فترة التسديدات" type="date" value={to} min={from||undefined} onChange={e=>change(setTo,e.target.value)}/></label></div><div className="recordDateShortcuts"><button type="button" aria-pressed={from===baghdadDay()&&to===baghdadDay()} onClick={()=>{change(setFrom,baghdadDay());setTo(baghdadDay());}}>اليوم</button><button type="button" aria-pressed={!from&&!to} onClick={()=>{change(setFrom,'');setTo('');}}>كل الفترات</button></div>{invalid&&<p className="workflowError" role="alert">تاريخ البداية يجب أن يسبق تاريخ النهاية.</p>}<button disabled={loading||invalid}>بحث / تحديث</button></form>
  <RecordViewSwitch label="طريقة عرض التسديدات السابقة" mode={mode} onChange={setMode} disabled={loading}/>{mode==='single'&&<RecordNavigator label="التنقل بين التسديدات" index={offset+current} total={result.count} busy={loading} onPrevious={()=>move(-1)} onNext={()=>move(1)}/>}
  {error&&<p className="workflowError" role="alert">{error}</p>}{loading?<p role="status" className="empty">جاري تحميل التسديدات…</p>:<><p className="paymentHistoryTotal">{result.count} وصل تسديد ضمن الاختيارات</p>{rows.map(row=>{const isSupplier=row.kind==='supplier_payment',adjusted=isPaymentDifference(row),refund=adjusted&&row.amount<0,open=mode==='single'||expanded===row.id;return <article className={'paymentArchiveCard'+(isSupplier?' supplier':'')} key={row.id}><header><span className="paymentArchiveKind"><AppIcon name="receipt" size={16}/>{adjusted?paymentDifferenceTitle(row.amount):paymentKinds.find(([id])=>id===row.kind)?.[1]}</span><bdi>#{row.receiptNo}</bdi></header><h3>{row.party}</h3><div className="paymentArchiveMeta"><span>{new Date(row.date).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'})}</span><span>{row.creatorName}</span></div><div className={'paymentArchiveTotal'+(refund?' paOut':'')}><span>{isSupplier?'المدفوع للمورد':refund?'المعاد للعميل':row.hasAdjustments?'أصل التسديد':'المستلم من الزبون'}</span><strong><bdi>{money(refund?Math.abs(row.amount):row.amount,row.currency)}</bdi> <small>{currencyLabel(row.currency)}</small></strong></div>{(adjusted||row.hasAdjustments)&&<div className={'paArchiveNet'+(refund?' paOut':'')}>
     {adjusted&&<div>وصل التسديد الأصلي <bdi>#{row.parentReceiptNo}</bdi></div>}
     <div>{adjusted?'الصافي بعد الحركة':'صافي التسديد الحالي'} <b><bdi>{money(row.netTotal)}</bdi> د.ع</b></div>
    </div>}
    {row.notes&&<p className="paymentArchiveNotes">{row.notes}</p>}{row.creatorPhone&&<div className="paymentArchiveContact"><span>مسؤول الوصل</span><PhoneActions phone={row.creatorPhone} label={row.creatorName}/></div>}{mode==='list'&&<button type="button" className="paymentArchiveOpen" aria-expanded={open} onClick={()=>setExpanded(open?null:row.id)}><AppIcon name="chevron" size={15}/>{open?'إغلاق الوصل':'تفاصيل الوصل والمعاينة'}</button>}{open&&!editing&&<PaymentReceipt profile={profile} row={row} a4={a4}/>}
    {canAdjustPayment(profile,row)&&<button type="button" disabled={requesting!==null} className="paEditButton" onClick={e=>{
     origin.current=e.currentTarget;setRequestMessage('');setEditing(row);
    }}><AppIcon name="edit" size={16}/>تعديل التسديد</button>}{canRequest(row)&&<button type="button" className="uiButton receiptDelete" disabled={requesting!==null} onClick={()=>requestDelete(row)}>{requesting===row.id?'جاري إرسال الطلب…':'طلب حذف الوصل'}</button>}</article>})}{!rows.length&&!error&&<p className="empty">لا توجد تسديدات ضمن هذا الاختيار.</p>}{mode==='list'&&(offset>0||result.count>30)&&<div className="archivePagination"><button type="button" disabled={!offset} onClick={()=>{setPosition(0);setOffset(n=>Math.max(0,n-30));}}>السابق</button><span>{Math.floor(offset/30)+1} / {Math.max(1,Math.ceil(result.count/30))}</span><button type="button" disabled={offset+30>=result.count} onClick={()=>{setPosition(0);setOffset(n=>n+30);}}>التالي</button></div>}</>}
  </div>
 </section>;
}
