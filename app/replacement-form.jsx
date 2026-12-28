'use client';
import {invoiceMaterials,prepareExchange} from './replacement-invoice.mjs';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {materialFilter,replacementProducts,wholeDigits,replacementKind,replacementDate,numberText,handlerLabel,wholeAmount} from './replacement-utils.mjs';
import {useDelayedValue,useReplacementCommand,useReplacementRead} from './replacement-service';
import {ChannelFilter,Coverage,ExchangePair,Product,Difference,Finder,ReadState,Pager,WarehouseSelect,Units,ReturnHome} from './replacement-parts';

function ChooseInvoice({viewer,invoiceId,onPick}){
 const [search,setSearch]=useState(''),[kind,setKind]=useState(''),[offset,setOffset]=useState(0);
 const [target,setTarget]=useState(invoiceId);
 const query=useDelayedValue(search.trim());
 const read=useReplacementRead('sales',{format:'materials',search:wholeDigits(query),kind,offset,invoiceId:target||null},viewer);
 const data=read.data;
 const [channels,setChannels]=useState(null);
 useEffect(()=>{if(data)setChannels(data.channels);},[data]);
 return <section className="rxPanel">
  <h2>اختر فاتورة الزبون</h2>
  {target?<button type="button" className="rxLink" onClick={()=>setTarget(null)}>البحث في جميع الفواتير</button>:<>
   <ChannelFilter channels={channels} value={kind} change={k=>{setKind(k);setOffset(0);}}/>
   <Finder label="الزبون أو الوصل أو المادة" value={search} onChange={text=>{setOffset(0);setSearch(text);}}/>
   <small className="rxSearchHelp">يمكن البحث أيضًا بالهاتف أو نوع المادة أو كودها.</small>
  </>}
  <ReadState {...read}/>
  {query===search.trim()&&data&&<>
   <p className="rxHint">فواتير مجهّزة بمواد قابلة للاستبدال · {numberText(data.count)}</p>
   <div className="rxChoices">
    {data.rows.map(row=>{
     const materials=invoiceMaterials(row);
     const shown=materials.slice(0,3);
     return <button type="button" className="rxInvoice" key={row.invoiceId}
      onClick={()=>onPick(row,data.warehouses.filter(w=>w.active))}>
      <div><span className="rxTag" data-kind={row.kind}>{replacementKind(row.kind)} <bdi>#{row.receiptNo}</bdi></span>
       <time dir="ltr">{replacementDate(row.date,false)}</time></div>
      <div className="rxLine"><strong>{row.customer}</strong><AppIcon name="chevron" size={16}/></div>
      {shown.map(({original,remaining})=><div className="rxChooseProduct" key={original.id}>
       <AppIcon name="package" size={19}/><Product item={original}/><bdi>× {numberText(remaining)}</bdi>
      </div>)}
      {shown.length<materials.length&&<span className="rxMoreMaterials">
       عرض جميع مواد الفاتورة ({numberText(materials.length)})
      </span>}
     </button>;
    })}
   </div>
   {!data.rows.length&&<div className="rxEmpty"><AppIcon name="replacements" size={32}/>
    <strong>{target?'لا توجد مواد قابلة للاستبدال في هذه الفاتورة.':'لا توجد مواد مطابقة قابلة للاستبدال.'}</strong>
    <span>تأكّد من تجهيز الفاتورة ومن الكمية التي سبق استبدالها.</span></div>}
   <Pager count={data.count} offset={offset} setOffset={setOffset} size={15}/>
  </>}
 </section>;
}

function SubstitutePicker({line,stock,substitute,onChange}){
 const [query,setQuery]=useState(''),[limit,setLimit]=useState(10);
 if(!stock)return null;
 if(substitute)return <div className="rxPicked">
  <strong>{substitute.id===line.original.id?'نفس المادة':'المادة البديلة'}</strong>
  <Product item={substitute}/>
  <div><span>المتاح <bdi>{numberText(substitute.qty)}</bdi></span>
   <button type="button" className="rxLink" onClick={()=>{setQuery('');onChange(null);}}>تغيير المادة</button></div>
 </div>;
 const items=replacementProducts(stock.rows,query,line.original.id);
 if(!stock.rows.some(p=>p.qty>=1))return <div className="rxEmpty">لا توجد مواد متوفرة في هذا المخزن. اختر مخزناً آخر.</div>;
 return <div className="rxPicker">
  <h3>اختر المادة البديلة</h3>
  {!stock.rows.some(p=>p.id===line.original.id&&p.qty>=1)&&<p>المادة الأصلية غير متوفرة. يمكنك اختيار مادة أخرى.</p>}
  <Finder label="اسم المادة أو الكود أو البراند" value={query} onChange={v=>{setQuery(v);setLimit(10);}}/>
  <div className="rxItems">{items.slice(0,limit).map(item=><button type="button" key={item.id} onClick={()=>onChange(item)}>
   <Product item={item}/><span>متاح <bdi>{numberText(item.qty)}</bdi></span>
  </button>)}</div>
  {!items.length&&<p>لا توجد مادة متوفرة بهذا الاسم.</p>}
  {items.length>limit&&<button type="button" className="rxLink" onClick={()=>setLimit(n=>n+10)}>عرض المزيد</button>}
 </div>;
}

function PriceDifference({canAdjust,direction,setDirection,amount,setAmount}){
 const parsed=wholeAmount(amount);
 return <section className="rxPanel">
  <h2>فرق السعر <small>اختياري</small></h2>
  {canAdjust?<>
   <div className="rxSegments" role="group" aria-label="طريقة احتساب الفرق">
    {[['none','بدون فرق'],['charge','على الزبون'],['credit','لصالح الزبون']].map(([id,label])=>
     <button key={id} type="button" aria-pressed={direction===id} onClick={()=>setDirection(id)}>{label}</button>)}
   </div>
   {direction!=='none'&&<>
    <label className="rxField"><span>إجمالي الفرق لكل القطع · د.ع</span>
     <input dir="ltr" inputMode="numeric" maxLength={19} value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0"/>
    </label>
    {!parsed&&amount?<p className="rxWarn">أدخل مبلغاً صحيحاً بالدينار دون كسور.</p>:
     <p>{parsed&&<bdi>{numberText(parsed)} د.ع · </bdi>} {direction==='charge'?'يزيد المبلغ المستحق على الزبون':'يُسجّل رصيداً لصالح الزبون'} عند تسليم البديل، دون حركة في القاصة.</p>}
   </>}
  </>:<p>الاستبدال بدون فرق سعر. تسجيل الفرق يتطلّب حساب زبون فعّالاً ضمن صلاحياتك.</p>}
 </section>;
}

const generalReasons=['توقّف التشغيل','خلل في الأداء','عطل في التوصيل','عيب مصنعي'];
const batteryReasons=['لا تقبل الشحن','ضعف السعة','توقّف التشغيل','خلل في نظام الحماية'];
const isBattery=materialFilter('بطارية');

function OriginalPicker({invoice,remaining,onSelect}){
 const [search,setSearch]=useState('');
 const options=invoiceMaterials(invoice);
 const matches=materialFilter(search);
 const visible=options.filter(({original})=>matches(original));
 return <>
  {options.length>4&&<Finder label="ابحث في مواد الفاتورة" value={search} onChange={setSearch}/>}
  <div className="rxOriginals">
   {visible.map(({original})=>{
    const left=remaining.get(original.id);
    return <button key={original.id} type="button" data-original={original.id} disabled={left===0}
     onClick={()=>onSelect(original.id)}>
     <Product item={original}/>
     <span>{left?'متبقٍ '+numberText(left):'اختيرت الكمية كاملة'}</span>
    </button>;
   })}
   {!visible.length&&<p className="rxHint">لا توجد مادة مطابقة في هذه الفاتورة.</p>}
  </div>
 </>;
}

const fresh=(key,productId)=>({key,productId,choice:'auto',qty:'1',serial:''});
function ExchangeLine({entry,index,more,invoice,remaining,stock,patch,remove}){
 const {source,other,sourceLeft,productId,error}=entry;
 return <article className="rxPanel rxEditLine">
  <div className="rxLine"><h3><bdi>{index+1}</bdi> الأصل والبديل</h3>
   {more&&<button type="button" className="rxCancel" aria-label={'حذف الفقرة '+(index+1)} onClick={remove}>
    <AppIcon name="trash" size={16}/>حذف</button>}</div>
  <div className="rxSource">
   <div className="rxLine"><b>المادة الأصلية</b>
    {source&&invoiceMaterials(invoice).length>1&&<button className="rxLink" type="button" onClick={()=>patch(fresh(entry.key,null))}>تغيير المادة الأصلية</button>}
   </div>
   {!source?<OriginalPicker invoice={invoice} remaining={remaining}
    onSelect={id=>patch({productId:id,choice:'auto'})}/>:<>
    <Product item={source.original}/>
    <Coverage value={source.coverage}/>
    <Units label="الكمية المطلوبة" value={entry.qty} max={sourceLeft} onChange={qty=>patch({qty})}/>
    <details className="rxSerialInput">
     <summary>تسلسل المادة الأصلية · اختياري</summary>
     <input maxLength={240} dir="auto" aria-label="تسلسل المادة الأصلية" value={entry.serial}
      onChange={e=>patch({serial:e.target.value})} placeholder="الرقم التسلسلي إن وُجد"/>
    </details>
   </>}
  </div>
  {source&&<SubstitutePicker key={productId} line={source} stock={stock} substitute={other}
   onChange={p=>patch({choice:p?.id??null})}/>}
  {source&&stock&&error&&(other||!entry.count)&&<p className="rxWarn">{error}</p>}
 </article>;
}

export default function ReplacementForm({profile,invoiceId,onClose,onSaved}){
 const [step,setStep]=useState(0),[invoice,setInvoice]=useState(null),[stores,setStores]=useState([]);
 const [warehouseId,setWarehouse]=useState(''),[lines,setLines]=useState([]);
 const [reason,setReason]=useState(''),[direction,setDirection]=useState('none'),[amount,setAmount]=useState('');
 const nextKey=useRef(1);
 const {submit,saving,error}=useReplacementCommand(onSaved);
 const stock=useReplacementRead(warehouseId?'stock':null,{warehouseId:Number(warehouseId)},profile.id);
 const selected=stores.find(w=>String(w.id)===warehouseId);
 const view=prepareExchange({invoice,warehouseId,lines,stock:stock.data?.rows,reason,direction,amount});
 const reasons=view.items.length&&view.items.every(i=>i.source&&isBattery(i.source.original))?batteryReasons:generalReasons;
 const payload=selected&&!stock.loading&&!stock.error?view.payload:null;
 const canAdd=lines.length<300&&lines.every(line=>line.productId!=null)&&
  Array.from(view.remaining.values()).some(n=>n>0);
 const initial=doc=>{
  const materials=invoiceMaterials(doc);
  return materials.length===1?materials[0].original.id:null;
 };
 const go=number=>{setStep(number);window.scrollTo({top:0,behavior:'instant'});};
 function pick(doc,warehouses){
  setInvoice(doc);setStores(warehouses);setReason('');setDirection('none');setAmount('');
  setWarehouse(String((warehouses.find(w=>w.id===doc.warehouseId)||warehouses[0])?.id||''));
  const matches=invoiceMaterials(doc).filter(line=>line.matched);
  setLines([fresh(0,matches.length===1?matches[0].original.id:initial(doc))]);go(1);
 }
 function back(){
  if(saving)return;
  if(!step)return onClose();
  if(step===1){
   if((reason||amount||lines.length>1||lines.some(l=>l.serial||l.qty!=='1'||l.choice!=='auto'))&&
     !window.confirm('سيؤدي اختيار فاتورة أخرى إلى مسح تفاصيل الاستبدال غير المرسلة. هل تريد المتابعة؟'))return;
   setWarehouse('');setInvoice(null);setLines([]);
  }
  go(step-1);
 }
 const revise=(key,fields)=>setLines(list=>list.map(l=>l.key===key?{...l,...fields}:l));
 return <div className="rxForm">
  <ReturnHome title="فاتورة استبدال جديدة" back={back}/>
  <ol className="rxSteps">{['فاتورة البيع','الفقرات','المراجعة'].map((title,i)=>
   <li key={title} aria-current={step===i?'step':undefined} data-done={i<step}><b>{i<step?<AppIcon name="check" size={16}/>:i+1}</b>{title}</li>)}</ol>
  {step===0?<ChooseInvoice viewer={profile.id} invoiceId={invoiceId} onPick={pick}/>:<>
   <section className="rxSummary">
    <div><span>{replacementKind(invoice.kind)} <bdi>#{invoice.receiptNo}</bdi></span><strong>{invoice.customer}</strong></div>
    <div><span>{replacementDate(invoice.date,false)} · {selected?.name}</span><strong>{lines.length} فقرة · {numberText(view.qty)} قطعة</strong></div>
   </section>
   {step===1?<form className="rxFormBody" onSubmit={e=>{e.preventDefault();if(payload)go(2);}}>
    <section className="rxPanel">
     <WarehouseSelect rows={stores} value={warehouseId} change={v=>{setWarehouse(v);setLines(list=>list.map(l=>({...l,choice:'auto'})));}}/>
     {!stores.length&&<p className="rxWarn">لم يُحدَّد مخزن فعّال لحسابك. راجع الإدارة.</p>}
     {selected&&<p className="rxMeta"><AppIcon name="user" size={16}/>{handlerLabel(selected.handler)} يؤكد التسليم واستلام الراجع</p>}
     <ReadState {...stock}/>
    </section>
    {view.items.map((entry,index)=><ExchangeLine key={warehouseId+'-'+entry.key} entry={entry} index={index} more={lines.length>1}
     invoice={invoice} remaining={view.remaining} stock={stock.data} patch={fields=>revise(entry.key,fields)}
     remove={()=>setLines(prev=>prev.filter(l=>l.key!==entry.key))}/>)}
    {canAdd&&<button className="rxAdd" type="button" onClick={()=>setLines([...lines,fresh(nextKey.current++,initial(invoice))])}>
     <AppIcon name="add" size={20}/>إضافة مادة أخرى</button>}
    <section className="rxPanel">
     <label className="rxField"><span>سبب الاستبدال <em>مطلوب</em></span>
      <textarea required rows={3} maxLength={500} placeholder="اكتب وصف العطل أو اختر سبباً أدناه" value={reason} onChange={e=>setReason(e.target.value)}/>
     </label>
     <div className="rxReasons">{reasons.map(text=><button type="button" key={text} aria-pressed={reason===text} onClick={()=>setReason(text)}>{text}</button>)}</div>
    </section>
    <PriceDifference {...{canAdjust:invoice.canAdjust,direction,setDirection,amount,setAmount}}/>
    <button type="submit" className="rxPrimary" disabled={!payload}>مراجعة الفاتورة<AppIcon name="arrow" size={19}/></button>
    {view.message&&<p className="rxHint" role="status">{view.message}</p>}
   </form>:<section className="rxPanel">
    <h2>مراجعة الاستبدال</h2>
    {view.items.map((entry,index)=><div className="rxReviewPair" key={entry.key}>
     <small>الفقرة {index+1}</small>
     {entry.other&&<ExchangePair original={entry.source.original} substitute={entry.other} qty={entry.count}/>}
     <Coverage value={entry.source.coverage}/>
     {entry.serial&&<p>تسلسل الأصلية · <bdi>{entry.serial}</bdi></p>}
    </div>)}
    <div className="rxText"><strong>سبب الاستبدال</strong><p>{reason}</p></div>
    <Difference amount={view.difference}/>
    <p className="rxNotice">يُخصم البديل ويُسجّل فرق الفاتورة مرة واحدة عند التسليم. تعود كل مادة أصلية إلى الرصيد المتاح للبيع في المخزن نفسه بعد تأكيد استلامها.</p>
    {error&&<div className="rxAlert" role="alert">{error}</div>}
    <button type="button" className="rxPrimary" disabled={!payload||saving} onClick={()=>submit('create',payload)}><AppIcon name="warehouse" size={20}/>{saving?'جارٍ الإرسال…':'إرسال الفاتورة إلى المخزن'}</button>
    <button type="button" className="rxSecondary" disabled={saving} onClick={back}>تعديل الفاتورة</button>
   </section>}
  </>}
 </div>;
}
