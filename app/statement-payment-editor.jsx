'use client';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {saveRequest} from './save-request.mjs';
import {canOpenPage} from './access-utils.mjs';
import {deletionResultMessage,requestReceiptDeletion} from './receipt-deletion.mjs';
import {readCashAttempt,rememberCashAttempt,clearCashAttempt} from './cash-record-attempt.mjs';
import {money,receiptNumber} from './supplier-utils.mjs';
import {adjustmentStatus,customerBalanceLabel,isPaymentDifference,paymentAdjustmentPreview,paymentDate,paymentDifferenceTitle} from './payment-adjustment.mjs';
import MoneyInput from './money-input';
import AppIcon from './app-icons';

function Dinar({value,testId}){
 return <b data-testid={testId} className="paMoney"><bdi dir="ltr">{money(value)}</bdi> <small>د.ع</small></b>;
}

function BalancePair({title,prior,after,customer=false,testId}){
 const long=Math.max(money(prior).length,money(after).length)>12;
 return <div className={'paBalances'+(long?' paLong':'')}>
  <h4>{title}</h4>
  {[[prior,'الآن'],[after,'بعد التعديل']].map(([value,label],i)=>
   <div key={label}><span>{label}</span><Dinar testId={i?testId:undefined} value={customer?Math.abs(value):value}/>
    {customer&&<small>{customerBalanceLabel(value)}</small>}</div>)}
 </div>;
}

function PaymentReview({data,preview,reason,confirming}){
 const {amount,delta,remaining,invoiceAfter,cashAfter}=preview;
 const moves=data.cash&&delta!==0;
 if(amount==null)return null;
 return <div className="paReview">
  {moves&&<div className={'paEffect '+(delta<0?'paDebit':'paCredit')} aria-live="polite">
   <div><strong>{delta<0?'المبلغ المعاد للعميل':'المبلغ الإضافي المقبوض'}</strong><Dinar value={Math.abs(delta)}/></div>
   <span>{delta<0?'يُخصم من':'يُضاف إلى'} قاصة {data.cashOwnerName} اليوم · <bdi dir="ltr">{paymentDate(Date.now())}</bdi></span>
   <div><span>صافي التسديد بعد التعديل</span><Dinar value={amount}/></div>
  </div>}
  {confirming&&reason.trim()&&<p>السبب · {reason.trim()}</p>}
  {!moves&&<p className="paInfo">{data.cash?'تُحدّث ملاحظات الوصل فقط.':'إضافة غير نقدية على حساب العميل. لا تتأثر القاصة.'}</p>}
  {delta!==0&&<div className="paAccounts">
   <BalancePair title="حساب العميل" prior={data.balance} after={remaining} customer testId="receipt-new-balance"/>
   {invoiceAfter!=null&&<BalancePair title={<>رصيد المنظومة <bdi>#{data.invoiceNo}</bdi></>} prior={data.invoiceRemaining} after={invoiceAfter} customer/>}
   {cashAfter!=null&&<BalancePair title={'قاصة '+data.cashOwnerName} prior={data.cashBalance} after={cashAfter} testId="receipt-new-cash"/>}
  </div>}
 </div>;
}

function PreviousDifferences({rows}){
 if(!rows?.length)return null;
 return <details className="paChanges"><summary>حركات الوصل السابقة ({rows.length})</summary>
  {rows.map(row=><article key={row.id}>
   <div><b>{paymentDifferenceTitle(row.delta)} <bdi>#{row.receiptNo}</bdi></b><Dinar value={Math.abs(row.delta)}/></div>
   <span><bdi>{paymentDate(row.date)}</bdi> · {row.actorName}</span>
   <div><span>الصافي بعد الحركة</span><Dinar value={row.netTotal}/></div>
   {row.reason&&<p>{row.reason}</p>}
  </article>)}
 </details>;
}

export default function StatementPaymentEditor({profile,movement,action='update',onBack,onChanged,backLabel='رجوع إلى الكشف',amountLabel='مبلغ تعديل التسديد'}){
 const system=movement.kind==='system_payment',deleting=action==='delete';
 const rpc=system?'solar_statement_system_payment':'solar_customer_payment_manage';
 const id=movement.paymentId??movement.id,actor=profile?.id,attemptKey='statement-payment-'+id;
 const allowed=!movement.receiptRestricted&&!isPaymentDifference(movement)&&['customer_payment','system_payment'].includes(movement.kind)
  &&canOpenPage(profile,system?'systemPayment':'customerPayment')&&(!deleting||(!movement.hasAdjustments&&canOpenPage(profile,'deletionRequests')));
 const [context,setContext]=useState(null),[amount,setAmount]=useState(''),[notes,setNotes]=useState(''),[reason,setReason]=useState('');
 const [error,setError]=useState(''),[loading,setLoading]=useState(!deleting),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [pending,setPending]=useState(null),[review,setReview]=useState(false),[mode,setMode]=useState('net');
 const locked=useRef(false),panel=useRef(null),inputGroup=useRef(null);
 useEffect(()=>{
  const target=panel.current;
  target?.focus({preventScroll:true});target?.scrollIntoView({block:'start'});
 },[review,id]);
 useEffect(()=>{
  let live=true;
  if(!allowed||deleting)return;
  setError('');setLoading(true);setContext(null);setReview(false);setMode('net');
  const stored=readCashAttempt(actor,attemptKey);
  const saved=stored&&String(stored.payload.id)===String(id)?stored:null;
  setPending(saved);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  (async()=>{
   try{
    const {data,error}=await supabase.rpc(rpc,{action:'get',payload:{id}}).abortSignal(controller.signal);
    if(error)throw error;
    if(!data?.token||String(data.id)!==String(id))throw new Error('تعذّر مطابقة بيانات الوصل.');
    if(live){
     setContext({...data,kind:movement.kind});
     setAmount(String(saved?.payload.amount??Math.abs(data.total)));
     setNotes(saved?.payload.notes??data.notes??'');
     setReason(saved?.payload.reason??'');
    }
   }catch(e){if(live)setError(controller.signal.aborted?'تعذّر الاتصال. أعد تحميل التسديد.':e.message||'تعذّر فتح التسديد.');}
   finally{clearTimeout(timeout);if(live)setLoading(false);}
  })();
  return()=>{live=false;clearTimeout(timeout);controller.abort();};
 },[rpc,id,movement.kind,actor,attemptKey,allowed,deleting,reload]);
 const view=paymentAdjustmentPreview(context,amount,notes,mode);
 const cash=context?.cash,refunding=mode==='refund',delta=view.delta;
 const credit=cash&&context.balance<0?Math.min(Number(context.total),-Number(context.balance)):0;
 const button=deleting?'إرسال طلب حذف التسديد':pending?'إعادة تأكيد نفس الطلب':!review?'مراجعة التعديل':
  cash&&delta!==0?(delta<0?'تأكيد ردّ ':'تأكيد قبض ')+money(Math.abs(delta))+' د.ع':'حفظ تعديل التسديد';
 function switchMode(next){
  if(mode===next)return;
  setAmount(next==='net'?String(view.amount??context.total):delta<0?String(-delta):'');
  setMode(next);setError('');
 }
 function setRefund(value){
  setAmount(String(value));setMode('refund');setError('');
  inputGroup.current?.scrollIntoView({block:'nearest'});
 }
 async function submit(e){
  e.preventDefault();
  if(locked.current||!allowed||loading||(!deleting&&!pending&&!view.valid))return;
  if(!deleting&&!pending&&!review){setReview(true);setError('');return;}
  locked.current=true;setBusy(true);setError('');
  let saved=pending,result;
  try{
   if(deleting){
    const deletion=await requestReceiptDeletion(id,undefined,profile);
    if(deletion)result={...deletion,message:deletionResultMessage(deletion)};
   }else{
    if(!saved){
     const payload={id,expectedToken:context.token,amount:view.amount,notes};
     if(cash&&delta!==0)payload.reason=reason.trim();
     saved={id:crypto.randomUUID(),payload};
     rememberCashAttempt(actor,attemptKey,saved);setPending(saved);
    }
    const {data,error}=await saveRequest(signal=>supabase.rpc(rpc,{action:'update',request_id:saved.id,payload:saved.payload}).abortSignal(signal));
    if(error)throw error;
    if(!data?.id)throw new Error('لم يصل تأكيد الحفظ.');
    clearCashAttempt(actor,attemptKey,saved.id);setPending(null);
    result={...data,message:adjustmentStatus(data)};
   }
  }catch(e){
   const definitive=/^[0-9A-Z]{5}$/.test(e.code||'');
   if(!deleting&&definitive){
    clearCashAttempt(actor,attemptKey,saved?.id);setPending(null);setReview(false);
    if(e.code==='PT409'||e.code==='42501')setContext(null);
   }
   if(e.code==='42501')result={message:e.message||'لم يعد هذا التسديد متاحاً ضمن صلاحياتك.'};
   else setError(definitive||deleting?e.message:'لم يصل تأكيد العملية. أعد تأكيد نفس الطلب لتفادي تكرار الحركة.');
  }
  try{if(result)await onChanged?.(result);}
  catch{setContext(null);setError('تم حفظ العملية. حدّث الكشف لعرض الحركة.');}
  finally{locked.current=false;setBusy(false);}
 }
 return <section className="paEdit" ref={panel} tabIndex={-1} aria-label={deleting?'حذف التسديد':'تعديل التسديد'}>
  <form className="paPanel" onSubmit={submit}>
   <header><div><small>{system?'تسديد منظومة':'تسديد جملة'} · <bdi>#{receiptNumber(context??movement)}</bdi></small>
    <h2>{deleting?'حذف التسديد':pending?'تأكيد العملية':review?'مراجعة التعديل':'تعديل التسديد'}</h2></div>
    <button type="button" className="paBack" disabled={busy} onClick={onBack}><AppIcon name="arrow" size={17}/>{backLabel}</button></header>
   {!allowed?<p role="alert" className="paWarning">هذا الإجراء غير متاح ضمن صلاحياتك.</p>:deleting?
    <p className="paWarning">قيمة الوصل <Dinar value={Math.abs(Number(movement.total))}/>. يُراجع المسؤول الطلب قبل تصحيح الرصيد.</p>:
    loading?<p role="status">جارٍ تحميل التسديد…</p>:pending?
     <p className="paInfo">بانتظار تأكيد حفظ الوصل بالصافي المطلوب <Dinar value={pending.payload.amount}/>. أعد تأكيد الطلب نفسه لاستلام النتيجة.</p>:
    context&&<>
     <section className="paSource" aria-label="بيانات التسديد">
      <div><h3>{context.party}</h3><span><bdi>{paymentDate(context.date)}</bdi></span></div>
      <div><span>{cash?'صافي التسديد الحالي':'الإضافة الحالية'}</span><Dinar value={Math.abs(context.total)}/></div>
      {context.hasAdjustments&&<div><span>أصل الوصل</span><Dinar value={context.originalTotal}/></div>}
      {cash&&<span>قاصة {context.cashOwnerName}{context.invoiceNo!=null&&<> · منظومة <bdi>#{context.invoiceNo}</bdi></>}</span>}
     </section>
     {!review&&<><PreviousDifferences rows={context.adjustments}/>
      <fieldset disabled={busy} ref={inputGroup}>
       {cash&&<div className="paSwitch" role="group" aria-label="طريقة التعديل">
        <button type="button" aria-pressed={!refunding} onClick={()=>switchMode('net')}>الصافي الجديد</button>
        <button type="button" aria-pressed={refunding} onClick={()=>switchMode('refund')}>مبلغ الردّ</button>
       </div>}
       <label>{cash?refunding?'المبلغ الذي سترجعه للعميل':'صافي التسديد الجديد':'المبلغ المضاف على الحساب'} · د.ع
        <MoneyInput aria-label={refunding?'المبلغ المعاد للعميل':amountLabel} value={amount} onChange={value=>{setAmount(value);setError('');}} onFocus={e=>e.target.select()} required placeholder="0"/></label>
       {cash&&context.total>0&&<div className="paShortcuts">
        {credit>0&&credit<context.total&&<button type="button" onClick={()=>setRefund(credit)}>ردّ الرصيد الزائد · {money(credit)} د.ع</button>}
        <button type="button" onClick={()=>setRefund(context.total)}>ردّ كامل الصافي</button>
       </div>}
      </fieldset></>}
     {(view.changed||!cash)&&<PaymentReview data={context} preview={view} reason={reason} confirming={review}/>}
     {view.error&&<p role="alert" className="paWarning">{view.error}</p>}
     {!review?<fieldset disabled={busy}>
      {cash&&!!delta&&<label>سبب {delta<0?'ردّ الفرق':'تكملة التسديد'} · اختياري
       <input value={reason} onChange={e=>setReason(e.target.value)} maxLength={400} placeholder="مثال، تعديل مواد الفاتورة"/></label>}
      <details className="paNotes" open={!cash||undefined}><summary>ملاحظات الوصل الأصلي</summary>
       <label>ملاحظات الوصل<textarea aria-label="ملاحظات تعديل التسديد" value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2000} required={system&&!cash}/></label>
      </details>
     </fieldset>:<>
      {notes!==(context.notes??'')&&<p className="paInfo">ملاحظات الوصل بعد التعديل · {notes||'حذف الملاحظات'}</p>}
      {cash&&!!delta&&<p className="paInfo">أكّد بعد {delta<0?'تسليم المبلغ للعميل':'استلام المبلغ من العميل'}. يُسجّل الفرق اليوم ويبقى أصل الوصل بتاريخه.</p>}
     </>}
    </>}
   {error&&allowed&&<div className="paWarning" role="alert">{error}{!deleting&&!pending&&<button type="button" className="paBack" disabled={busy||loading} onClick={()=>setReload(n=>n+1)}>تحديث بيانات التسديد</button>}</div>}
   {allowed&&!loading&&(deleting||context||pending)&&<div className="paActions">
    <button type="submit" className={'paSave'+(deleting||(!pending&&review&&cash&&delta<0)?' paReturn':'')}
      disabled={busy||(!deleting&&!pending&&!view.valid)}>{busy?'جارٍ التأكيد…':button}</button>
    {review&&!pending&&context&&<button type="button" disabled={busy} className="paBack" onClick={()=>setReview(false)}>تغيير المبلغ</button>}
   </div>}
  </form>
 </section>;
}
