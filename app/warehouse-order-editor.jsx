'use client';

import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {useWarehouseInventory} from './warehouse-data';
import {normalizeSearch} from './party-search-utils.mjs';
import {moneyInput} from './supplier-utils.mjs';
import {quantity} from './warehouse-utils.mjs';
import {materialItemTotal} from './material-quantity.mjs';
import {warehouseLineLimits,warehouseEditError,warehouseEditPayload} from './warehouse-edit-utils.mjs';

const lineKey=item=>item.lineId==null?'new-'+item.productId:String(item.lineId);
const itemInfo=item=>[item.code,item.brand,item.category].filter(Boolean).join(' · ');

function EditQuantity({line,limit,original,onChange,onRemove}){
 const amount=Number(line.qty),excess=limit!=null&&amount>limit;
 function step(delta){
  onChange(String(Math.round(((amount||0)+delta)*1000)/1000));
 }
 const name=line.name;
 return <div className="warehouseMaterialQuantity">
  <div className="warehouseQuantityBar" dir="ltr">
   <button type="button" className="warehouseStep" aria-label={'إنقاص '+name} onClick={()=>step(-1)} disabled={!(amount>1)}>−</button>
   <input data-material-quantity={line.productId} aria-label={'عدد '+name} aria-invalid={excess} dir="ltr" inputMode="decimal" autoComplete="off" required onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}}
    value={line.qty} onChange={event=>{
     const qty=moneyInput(event.target.value).replace(/^\./,'0.');
     if(/^\d*(?:\.\d{0,3})?$/.test(qty))onChange(qty);
    }}/>
   <button type="button" className="warehouseStep" aria-label={'زيادة '+name} onClick={()=>step(1)} disabled={limit==null||(amount||0)+1>Math.min(1000000,limit)}>+</button>
  </div>
  <button className="warehouseRemoveItem" type="button" aria-label={'حذف '+name} onClick={onRemove}><AppIcon name="trash" size={16}/>حذف</button>
  <small data-over-limit={excess}>
   {original&&<>الكمية السابقة <bdi>{quantity(original.qty)}</bdi> · </>}{limit!=null&&<>المتاح للفقرة <bdi>{quantity(limit)}</bdi></>}
   {excess&&<strong> · الكمية تتجاوز المتاح</strong>}
  </small>
 </div>;
}

export default function WarehouseOrderEditor({row,onSave,onCancel,onReload,busy}){
 const inventory=useWarehouseInventory({initialWarehouseId:row.warehouseId}),products=inventory.products,booked=row.bookedItems||row.items;
 const [lines,setLines]=useState(row.items),[removed,setRemoved]=useState([]),[search,setSearch]=useState(''),[limit,setLimit]=useState(8);
 const [note,setNote]=useState(row.note||''),[error,setError]=useState(''),[stale,setStale]=useState(false);
 const root=useRef(null),focus=useRef(null),lock=useRef(false),heading=useRef(null);
 const reloadRequest=useRef(null),[reloading,setReloading]=useState(false);
 useEffect(()=>()=>reloadRequest.current?.abort(),[]);
 async function reloadLatest(){
  if(busy||reloadRequest.current)return;
  const controller=new AbortController();
  reloadRequest.current=controller;
  setReloading(true);
  const timer=setTimeout(()=>controller.abort(),15000);
  try{await onReload(controller.signal);}
  catch{setError('تعذّر تحميل أحدث نسخة. أعد المحاولة.');}
  finally{clearTimeout(timer);reloadRequest.current=null;setReloading(false);}
 }
 const originals=new Map(row.items.map(item=>[lineKey(item),item])),limits=warehouseLineLimits(lines,products,booked);
 const needsPricing=row.kind==='sale'&&lines.some(item=>item.lineId==null);
 useEffect(()=>{heading.current?.focus({preventScroll:true});root.current?.scrollIntoView({block:'start'});},[]);
 useEffect(()=>{
  if(focus.current==null)return;
  const input=[...root.current.querySelectorAll('[data-material-quantity]')].find(e=>e.dataset.materialQuantity===String(focus.current));
  input?.focus();input?.select();focus.current=null;
 },[lines]);
 const words=normalizeSearch(search).split(/\s+/).filter(Boolean);
 const matches=products.filter(p=>Number(p.qty)>0&&words.every(w=>normalizeSearch([p.name,p.brand,p.category,p.code].join(' ')).includes(w)));
 function update(next){
  setLines(next);setError('');
 }
 function restore(line){
  setRemoved(removed.filter(i=>i!==line));focus.current=line.productId;update([line,...lines]);
 }
 function add(product){
  const same=i=>String(i.productId)===String(product.id);
  focus.current=product.id;
  if(lines.some(same)){update([...lines]);return;}
  const previous=removed.find(same);
  if(previous)restore(previous);
  else update([{lineId:null,productId:product.id,name:product.name,brand:product.brand,code:product.code,category:product.category,qty:''},...lines]);
  setSearch('');setLimit(8);
 }
 async function save(event){
  event.preventDefault();
  if(lock.current||busy||stale||!inventory.ready)return;
  const invalid=warehouseEditError(lines,products,booked);
  if(invalid){setError(invalid);return;}
  const deleted=removed.filter(item=>originals.has(lineKey(item)));
  if(deleted.length&&!confirm('سيُحذف من الوصل '+deleted.map(i=>i.name).join('، ')+'\nسيُحفظ الوصل بـ '+lines.length+' فقرة. تأكيد؟'))return;
  lock.current=true;setError('');
  try{
   const result=await onSave(warehouseEditPayload(lines),note);
   if(result?.ok===false){setError(result.error);setStale(!!result.stale);}
  }catch{
   setError('تعذّر تأكيد حفظ الوصل. راجع الفاتورة قبل المحاولة مرة أخرى.');
  }finally{lock.current=false;}
 }
 return <form ref={root} className="warehouseEditor warehouseMaterialEditor" onSubmit={save}>
  <header>
   <h4 tabIndex={-1} ref={heading}><AppIcon name="edit" size={18}/>تعديل مواد الوصل <bdi>#{row.receiptNo}</bdi></h4>
   <small><bdi>{row.party||'زبون نقدي'}</bdi> · {row.warehouseName}</small>
  </header>
  <fieldset disabled={busy||reloading} aria-busy={reloading}>
   <div className="warehouseFinalHeading"><b>مواد الفاتورة</b><span>{lines.length} فقرة</span></div>
   <div className="warehouseFinalLines">
    {lines.map((line,n)=><article key={lineKey(line)}>
     <div className="warehouseMaterialIdentity">
      <span className="warehouseLineIndex">{n+1}</span>
      <div>
       <b dir="auto">{line.name}</b><small>{itemInfo(line)}</small>
       {line.lineId==null&&<em>{row.kind==='sale'?'فقرة جديدة تحتاج إلى تسعير الإدارة':'فقرة مضافة'}</em>}
      </div>
     </div>
     <EditQuantity line={line} original={originals.get(lineKey(line))} limit={inventory.ready?limits[n]:null}
      onChange={qty=>update(lines.map((item,index)=>index===n?{...item,qty}:item))}
      onRemove={()=>{setRemoved([...removed,line]);update(lines.filter((_,index)=>index!==n));}}/>
    </article>)}
    {!lines.length&&<p className="warehouseHint">أضف مادة واحدة على الأقل للحفظ. لإلغاء الوصل بالكامل، ارجع إلى إجراءات الوصل.</p>}
   </div>
   {!!removed.length&&<div className="warehouseRemovedLines">
    <b>الفقرات المحذوفة من التعديل</b>
    {removed.map(line=><div key={lineKey(line)}><span><bdi>{line.name}</bdi> · {quantity(line.qty)}</span>
     <button className="warehouseRestore" type="button" onClick={()=>restore(line)}>تراجع عن الحذف</button></div>)}
   </div>}
   <section className="warehouseMaterialPicker">
    <label>إضافة مادة من المخزن
     <span className="warehouseMaterialSearch"><AppIcon name="search" size={17}/>
      <input type="search" aria-label="بحث لإضافة مادة للوصل" value={search} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();}}
       onChange={event=>{setSearch(event.target.value);setLimit(8);}} placeholder="اسم المادة أو الكود أو البراند…"/>
     </span>
    </label>
    {inventory.loading?<p role="status">جاري تحميل المواد المتوفرة…</p>:inventory.error?<p role="alert">{inventory.error}<button type="button" onClick={inventory.refresh}>إعادة التحميل</button></p>:<>
     <div className="warehouseMaterialMatches">
      {matches.slice(0,limit).map(product=><button className="warehouseMatch" type="button" key={product.id} onClick={()=>add(product)} aria-label={'إضافة '+product.name}>
       <span><b dir="auto">{product.name}</b><small>{itemInfo(product)} · المتوفر {quantity(product.qty)}</small></span>
       <AppIcon name={lines.some(line=>String(line.productId)===String(product.id))?'edit':'add'} size={17}/>
      </button>)}
      {!matches.length&&<p>لا توجد مواد متوفرة مطابقة في هذا المخزن.</p>}
     </div>
     {matches.length>limit&&<button className="warehouseShowMore" type="button" onClick={()=>setLimit(n=>n+8)}>عرض مواد أكثر</button>}
    </>}
   </section>
   <label>ملاحظة التجهيز (اختياري)<textarea rows={2} value={note} onChange={event=>setNote(event.target.value)} maxLength={2000}/></label>
   <div className="warehouseEditSummary">
    <span>قبل التعديل <bdi>{row.items.length}</bdi> فقرة · مجموع الكميات <bdi>{materialItemTotal(row.items)}</bdi></span>
    <b>بعد التعديل <bdi>{lines.length}</bdi> فقرة · مجموع الكميات <bdi>{materialItemTotal(lines)}</bdi></b>
   </div>
   <p className="warehouseHint">{needsPricing?'تراجع الإدارة أسعار المواد المضافة أولاً، ثم تعتمد تعديل الفاتورة ورصيد المخزن.':
    row.kind==='sale'?'يتغيّر رصيد المخزن وحساب الفاتورة بحسب الكميات الجديدة.':'يتحدّث رصيد المخزن وتبقى قيمة بيع المنظومة ثابتة.'}
    {row.status==='ready'&&' بعد الحفظ يعود الوصل إلى قائمة التجهيز.'}</p>
   {error&&<p className="warehouseSaleError" role="alert">{error}</p>}
   {stale&&onReload&&<button className="warehouseRestore" type="button" onClick={reloadLatest}>
    {reloading?'جارٍ تحميل أحدث نسخة…':'إلغاء تعديلاتي وتحميل أحدث نسخة'}
   </button>}
   <div className="warehouseActions warehouseEditActions">
    <button type="submit" className="warehouseSaveLines" disabled={busy||stale||!inventory.ready||!lines.length}>{busy?'جاري حفظ الفقرات…':'حفظ '+lines.length+' فقرة'}</button>
    <button className="warehouseCancelEdit" type="button" onClick={onCancel} disabled={busy}>إلغاء</button>
   </div>
  </fieldset>
 </form>;
}
