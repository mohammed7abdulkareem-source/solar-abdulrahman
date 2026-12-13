'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {materialItemTotal,materialQuantity} from './material-quantity.mjs';
import {inventoryCall,useInventoryRequest} from './warehouse-data';
import {filteredStock,warehouseDate} from './warehouse-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import './transfer-changes.css';

const setDigits=text=>normalizeSearch(text).replace('٫','.');
const itemLabel=item=>[item.code,item.brand,item.category].filter(Boolean).join(' · ');
const toUnits=n=>Math.round(Number(n)*1000);

function useTransferStock(warehouseId,edit){
 const [stock,setStock]=useState({products:[],loading:true}),[revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!edit)return;
  const controller=new AbortController();
  setStock({products:[],loading:true});
  inventoryCall('stock',{warehouseId},null,controller.signal).then(data=>{
   if(!controller.signal.aborted)setStock({ready:true,products:data.products});
  }).catch(e=>{if(!controller.signal.aborted)setStock({products:[],error:e.message||'تعذّر تحميل رصيد المخزن.'});});
  return ()=>controller.abort();
 },[edit,warehouseId,revision]);
 return {...stock,refresh:()=>setRevision(v=>v+1)};
}

function TransferChangeForm({original,latest,edit,onClose,onUpdated}){
 const [entries,setEntries]=useState(()=>original.items.map(i=>({productId:i.productId,qty:String(i.qty)})));
 const [note,setNote]=useState(''),[query,setQuery]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[retry,setRetry]=useState(null);
 const send=useInventoryRequest(),lock=useRef(false);
 const before=new Map(original.items.map(item=>[item.productId,item]));
 const stock=useTransferStock(original.fromId,edit);
 const products=useMemo(()=>new Map(stock.products.map(p=>[p.id,p])),[stock.products]);
 const lines=entries.map(entry=>{
  const prior=before.get(entry.productId),product=products.get(entry.productId);
  const max=(toUnits(prior?.qty||0)+toUnits(product?.qty||0))/1000;
  const valid=/^\d+(?:\.\d{1,3})?$/.test(entry.qty)&&Number(entry.qty)>0&&Number(entry.qty)<=Math.min(max,1000000000);
  return {...entry,old:prior?.qty||0,product:product||prior,max,valid};
 });
 const stale=latest.revision!==original.revision,locked=busy||!!retry||stale;
 const choices=query.trim()?filteredStock(stock.products,query).filter(p=>!entries.some(i=>i.productId===p.id)).map(p=>({...p,qty:(toUnits(p.qty)+toUnits(before.get(p.id)?.qty||0))/1000})).filter(p=>p.qty>0):[];
 const pending=original.status==='pending',posted=original.status==='posted';
 const changed=entries.length!==before.size||entries.some(i=>Number(i.qty)!==Number(before.get(i.productId)?.qty));
 const action=edit?'edit_transfer':posted?'reverse_transfer':'cancel_transfer';
 const title=edit?'تعديل النقل':pending?'عدم تجهيز':'إلغاء الوصل';
 const reasonLabel=edit?'سبب التعديل':'سبب الإلغاء';
 const impact=edit?(pending?'يتغيّر حجز المواد في مخزن المصدر فقط. يبقى الطلب بانتظار التجهيز.':'تتغيّر الكميات المحجوزة ووصل الاستلام المعلّق. راجع المواد الفعلية قبل الحفظ.')
  :pending?'يلغى الطلب وتعود الكميات المحجوزة إلى المتاح في '+original.fromName+'.'
  :posted?'يرجع كامل الوصل من '+original.toName+' إلى '+original.fromName+'. يلزم توفّر الكميات في مخزن الاستلام.'
  :'يلغى طلب الاستلام ويعود الحجز إلى المتاح في '+original.fromName+' بعد رجوع المواد فعلياً.';
 async function submit(event){
  event.preventDefault();
  if(lock.current||stale&&!retry)return;
  let payload=retry;
  if(!payload){
   if(edit&&(!stock.ready||!lines.length||lines.some(i=>!i.valid)))return setError('راجع المواد والكميات المتوفرة قبل الحفظ.');
   if(edit&&!changed)return setError('عدّل كمية أو أضف أو احذف مادة أولاً.');
   if(!note.trim())return setError('اكتب '+reasonLabel+' للمتابعة.');
   payload={id:original.id,expectedRevision:original.revision,note:note.trim(),
    ...(edit?{items:lines.map(i=>({productId:i.productId,qty:Number(i.qty),revision:Number(i.product?.stockRevision||0)}))}:{})};
   const question=edit?'حفظ تعديل نقل #'+original.receiptNo+'؟':pending?'تأكيد عدم تجهيز النقل #'+original.receiptNo+'؟':'هل عادت مواد النقل #'+original.receiptNo+' إلى المصدر فعلياً؟';
   if(!confirm(question+'\n'+impact))return;
  }
  lock.current=true;setBusy(true);setError('');
  try{
   await send(action,payload);
  }catch(e){
   setRetry(e.code?null:payload);
   setError(e.code?(e.message||'تعذّر حفظ العملية.'):'لم يصل تأكيد الحفظ. أعد المحاولة بنفس البيانات للتحقق من العملية.');
   lock.current=false;setBusy(false);return;
  }
  const success=(edit?'تم تعديل النقل وتحديث الكميات المحجوزة':posted?'تم إلغاء الوصل وإرجاع المواد إلى المصدر':'تم إلغاء النقل وتحرير الكميات المحجوزة')+' · #'+original.receiptNo;
  await onUpdated(success);
  onClose();
 }
 return <form className={'transferAmend'+(edit?'':' isCancel')} onSubmit={submit}>
  <div className="transferAmendTitle"><AppIcon name={edit?'edit':'close'} size={18}/><strong>{title} <bdi>#{original.receiptNo}</bdi></strong></div>
  <p className="transferImpact">{impact}</p>
  {edit&&<>
   <div className="transferStockHead"><b>مواد النقل</b><button type="button" disabled={locked||stock.loading} onClick={stock.refresh}><AppIcon name="refresh" size={15}/>تحديث الرصيد</button></div>
   {stock.error?<p role="alert">{stock.error}</p>:!stock.ready?<p role="status">جاري تحميل رصيد المصدر…</p>:<>
    {lines.map(({productId,product,qty,old,max,valid})=><div className="transferAmendLine" key={productId}>
     <div><b dir="auto">{product?.name}</b><small>{itemLabel(product||{})}</small></div>
     <button type="button" data-transfer-remove={productId} aria-label={'حذف '+product?.name} disabled={locked}
      onClick={()=>setEntries(rows=>rows.filter(r=>r.productId!==productId))}><AppIcon name="trash" size={17}/></button>
     <div className="transferLimits"><span>السابق <bdi>{materialQuantity(old)}</bdi></span><span>المتاح مع الحجز <bdi>{materialQuantity(max)}</bdi></span></div>
     <input data-transfer-qty={productId} aria-label={'كمية '+product?.name} inputMode="decimal" dir="ltr" value={qty} maxLength={18} aria-invalid={!valid} disabled={locked}
      onChange={e=>setEntries(rows=>rows.map(r=>r.productId===productId?{...r,qty:setDigits(e.target.value)}:r))}/>
     {!valid&&<small className="transferQuantityError">أدخل كمية موجبة ضمن المتاح، حتى ثلاث مراتب عشرية.</small>}
    </div>)}
    {!lines.length&&<p role="status">أضف مادة أو اختر عدم تجهيز لإلغاء الطلب بالكامل.</p>}
    <label>إضافة مادة<input data-transfer-search type="search" placeholder="بحث بالاسم أو الكود أو البراند" value={query} maxLength={120} disabled={locked||entries.length>=300} onChange={e=>setQuery(e.target.value)}/></label>
    {query.trim()&&<div className="transferChoices">{choices.slice(0,18).map(product=>
     <button key={product.id} data-transfer-add={product.id} type="button" disabled={locked} onClick={()=>{
      setEntries(rows=>[...rows,{productId:product.id,qty:String(before.get(product.id)?.qty||Math.min(1,Number(product.qty)))}]);setQuery('');
     }}><AppIcon name="add" size={18}/><span><b dir="auto">{product.name}</b><small>{itemLabel(product)}</small></span><bdi>{materialQuantity(product.qty)}</bdi></button>)}
     {!choices.length&&<p role="status">لا توجد مواد أخرى متاحة بهذا الاسم.</p>}</div>}
    <div className="transferAmendTotal"><span>مجموع الكميات</span><bdi>{lines.every(i=>i.valid)?materialItemTotal(lines):'—'}</bdi></div>
   </>}
  </>}
  <label>{reasonLabel}<textarea required aria-label={reasonLabel} maxLength={2000} rows={2} disabled={locked} value={note} onChange={e=>setNote(e.target.value)}/></label>
  {stale&&!retry&&<p role="alert">تغيّر الوصل أثناء المراجعة. ارجع إلى الوصل وافتحه من جديد.</p>}
  {error&&<p role="alert">{error}</p>}
  <div className="transferAmendFoot">
   <button type="submit" disabled={busy||(!retry&&(stale||edit&&!stock.ready))}>{busy?'جاري الحفظ…':retry?'إعادة المحاولة':edit?'حفظ التعديل':'تأكيد الإلغاء'}</button>
   <button type="button" disabled={busy} onClick={onClose}>رجوع</button>
  </div>
 </form>;
}

export default function TransferActions({row,onUpdated,working,children}){
 const [draft,setDraft]=useState(null);
 const cancelled=row.status==='cancelled'||row.status==='reversed';
 return <section className="transferAdjustments" aria-label={'إجراءات النقل #'+row.receiptNo}>
  {row.lastEdit&&<p className="transferActionNote">آخر تعديل · {row.lastEdit.actor} · {warehouseDate(row.lastEdit.at)}<span>{row.lastEdit.reason}</span></p>}
  {cancelled&&<p className="transferActionNote isCancelled">إلغاء الوصل · {row.cancelledBy||'تم الإلغاء'} {(row.cancelledAt||row.reversedAt)&&<>· {warehouseDate(row.cancelledAt||row.reversedAt)}</>}<span>{row.cancellationNote}</span></p>}
  {draft?<TransferChangeForm original={draft.row} latest={row} edit={draft.edit} onClose={()=>setDraft(null)} onUpdated={onUpdated}/>:<>
   {children}
   {(row.canEdit||row.canCancel||row.canReverse)&&<div className="transferActionButtons">
    {row.canEdit&&<button type="button" className="transferAmendBtn" disabled={working} onClick={()=>setDraft({row,edit:true})}><AppIcon name="edit" size={17}/>تعديل النقل</button>}
    {(row.canCancel||row.canReverse)&&<button type="button" className="transferCancelBtn" disabled={working} onClick={()=>setDraft({row,edit:false})}><AppIcon name="close" size={17}/>{row.status==='pending'?'عدم تجهيز':'إلغاء الوصل'}</button>}
   </div>}
   {row.status==='posted'&&!row.canReverse&&<p className="transferImpact">تم تسجيل المواد في مخزن الاستلام. إلغاء هذا الوصل وإرجاع مواده من صلاحية الأدمن.</p>}
  </>}
 </section>;
}
