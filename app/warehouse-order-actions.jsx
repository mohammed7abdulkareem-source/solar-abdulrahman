'use client';

import {useEffect,useId,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {materialItemTotal} from './material-quantity.mjs';
import './warehouse-sale.css';

function VoidSale({row,busy,onBack,onVoid,onReload}){
 // Do not let a background refresh implicitly confirm another version of this receipt.
 const [original]=useState(row);
 const [reason,setReason]=useState(''),[verified,setVerified]=useState(false);
 const [error,setError]=useState(''),[blocked,setBlocked]=useState(false),[saving,setSaving]=useState(false);
 const heading=useRef(null),pending=useRef(null),lock=useRef(false);
 const titleId=useId(),impactId=useId();
 const stale=blocked||original.id!==row.id||original.token!==row.token;
 const ready=original.status==='ready',trimmed=reason.trim(),booked=original.bookedItems||original.items;
 const permitted=!busy&&!saving&&!stale&&verified&&trimmed.length>0&&trimmed.length<=500;
 useEffect(()=>{
  heading.current?.focus({preventScroll:true});
  heading.current?.scrollIntoView({block:'nearest'});
 },[]);
 async function submit(event){
  event.preventDefault();
  if(!permitted||lock.current)return;
  lock.current=true;setSaving(true);setError('');
  try{
   // A lost response can be retried safely with the exact same request.
   if(pending.current?.reason!==trimmed)pending.current={reason:trimmed,id:crypto.randomUUID()};
   const result=await onVoid(trimmed,pending.current.id);
   if(result?.ok){onBack();return;}
   setVerified(false);setBlocked(!!result?.stale);
   setError(result?.error||'تعذّر تأكيد الإلغاء. راجع حالة الوصل قبل إعادة المحاولة.');
  }catch{
   setVerified(false);setError('تعذّر تأكيد الإلغاء. راجع حالة الوصل قبل إعادة المحاولة.');
  }finally{
   lock.current=false;setSaving(false);
  }
 }
 return <form className="warehouseSaleVoid" aria-labelledby={titleId} aria-describedby={impactId} onSubmit={submit}
  onKeyDown={event=>{if(event.key==='Escape'&&!busy&&!saving){event.preventDefault();onBack();}}}>
  <header>
   <h3 tabIndex={-1} id={titleId} ref={heading}><AppIcon name="trash" size={18}/>عدم تجهيز الوصل <bdi>#{original.receiptNo}</bdi></h3>
   <span><bdi>{original.party||'زبون نقدي'}</bdi> · {original.warehouseName}</span>
  </header>
  <p id={impactId}>سيُلغى وصل التجهيز وفاتورة البيع المرتبطة به، وتعود الكميات المحجوزة إلى الرصيد المتاح ويُعكس أثر الفاتورة على الحسابات.</p>
  {original.pricingPending&&<p className="warehouseVoidReturn">يُلغى طلب التسعير المعلّق أيضاً. تُعاد الكميات المثبّتة في الفاتورة فقط.</p>}
  {ready&&<p className="warehouseVoidReturn">لتصحيح التجهيز فقط، اختر «إعادة للتجهيز» من إجراءات الوصل.</p>}
  {!stale&&<>
   <label className="warehouseVoidReason">سبب الإلغاء
    <textarea aria-label="سبب الإلغاء" required rows={2} maxLength={500} placeholder="اكتب سبب عدم التجهيز…" value={reason}
     disabled={busy||saving} onChange={e=>{setReason(e.target.value);setError('');}}/>
   </label>
   <label className="warehouseVoidVerify">
    <input type="checkbox" required checked={verified} disabled={busy||saving} onChange={e=>setVerified(e.target.checked)}/>
    <span>{ready?'أؤكد أن جميع المواد المجهّزة موجودة في المخزن أو أُعيدت بالكامل.':'أؤكد أن جميع المواد ما زالت في المخزن ولم تُسلّم للزبون.'}
     <small>{booked.length} فقرة · مجموع الكميات <bdi>{materialItemTotal(booked)}</bdi></small>
    </span>
   </label>
  </>}
  {(error||stale)&&<p role="alert" className="warehouseSaleError">{error||'تغيّرت بيانات الوصل أثناء المراجعة. افتح النسخة المحدّثة قبل الإلغاء.'}</p>}
  <div className="warehouseVoidButtons">
   {stale?<button type="button" className="warehouseSaleEdit" disabled={busy||saving} onClick={()=>{onBack();onReload?.();}}><AppIcon name="refresh" size={17}/>تحديث الوصل</button>:
    <button className="warehouseVoidSubmit" type="submit" disabled={!permitted}>{saving?'جاري الإلغاء…':'تأكيد إلغاء الفاتورة'}</button>}
   <button type="button" disabled={busy||saving} onClick={onBack}>تراجع</button>
  </div>
 </form>;
}

export default function WarehouseOrderActions({row,busy,canCancel,onEdit,onReady,onReopen,onVoid,onReload}){
 const [confirming,setConfirming]=useState(false);
 const trigger=useRef(null);
 const ready=row.status==='ready',allowVoid=canCancel&&(row.canCancel??row.canEdit)&&!!onVoid;
 const restrictions=new Set([
  !row.canEdit&&(row.editBlockedReason||'تعديل المواد مقفل لهذا الوصل.'),
  canCancel&&!allowVoid&&row.cancelBlockedReason
 ].filter(Boolean));
 function close(){
  setConfirming(false);
  requestAnimationFrame(()=>trigger.current?.focus({preventScroll:true}));
 }
 if(confirming&&allowVoid)return <VoidSale row={row} busy={busy} onVoid={onVoid} onBack={close} onReload={onReload}/>;
 return <>
 <div className="warehouseActions warehousePrepareActions" data-options={allowVoid?3:2}>
  {ready?<button type="button" className="warehouseSaleReopen" disabled={busy||!row.canEdit} onClick={onReopen}>
   <AppIcon name="refresh" size={17}/>إعادة للتجهيز
  </button>:<button type="button" className="warehouseConfirmReady" disabled={busy||row.pricingPending} aria-label="تم التجهيز ✓"
   onClick={()=>{if(confirm('تأكيد تجهيز جميع مواد الوصل #'+row.receiptNo+'؟'))void onReady();}}>
   <AppIcon name="check" size={19}/>تأكيد التجهيز
  </button>}
  <button type="button" className="warehouseSaleEdit" disabled={busy||!row.canEdit} onClick={onEdit}>
   <AppIcon name="edit" size={17}/>تعديل المواد
  </button>
  {allowVoid&&<button type="button" className="warehouseSaleCancel" disabled={busy} ref={trigger} onClick={()=>setConfirming(true)}>
   <AppIcon name="trash" size={17}/>إلغاء الوصل
  </button>}
 </div>
 {[...restrictions].map(text=><p key={text} className="warehouseSaleConstraint"><AppIcon name="info" size={16}/>{text}</p>)}
 </>;
}
