'use client';
import {useEffect,useState} from 'react';
import AppIcon from './app-icons';
import {replacementProducts,replacementPayload,replacementKind,replacementDate,numberText,handlerLabel,wholeAmount,signedDifference} from './replacement-utils.mjs';
import {useDelayedValue,useReplacementCommand,useReplacementRead} from './replacement-service';
import {ChannelFilter,ExchangePair,Product,Difference,Finder,ReadState,Pager,WarehouseSelect,Units,ReturnHome} from './replacement-parts';

function ChooseInvoice({viewer,invoiceId,onPick}){
 const [search,setSearch]=useState(''),[kind,setKind]=useState(''),[offset,setOffset]=useState(0);
 const [target,setTarget]=useState(invoiceId);
 const query=useDelayedValue(search.trim());
 const read=useReplacementRead('invoices',{search:query,kind,offset,invoiceId:target||null},viewer);
 const data=read.data;
 const [channels,setChannels]=useState(null);
 useEffect(()=>{if(data)setChannels(data.channels);},[data]);
 return <section className="rxPanel">
  <h2>اختر البطارية من الفاتورة</h2>
  <p>تظهر بطاريات الفواتير المجهّزة ضمن صلاحياتك، بالكمية المتبقية للاستبدال.</p>
  {target?<button type="button" className="rxLink" onClick={()=>setTarget(null)}>البحث في جميع الفواتير</button>:<>
   <ChannelFilter channels={channels} value={kind} change={k=>{setKind(k);setOffset(0);}}/>
   <Finder label="رقم الوصل أو الزبون أو البطارية" value={search} onChange={text=>{setOffset(0);setSearch(text);}}/>
  </>}
  <ReadState {...read}/>
  {query===search.trim()&&data&&<>
   <div className="rxChoices">
    {data.rows.map(row=><button type="button" className="rxInvoice" key={row.invoiceId+'-'+row.original.id}
     onClick={()=>onPick(row,data.warehouses.filter(w=>w.active))}>
     <div><span className="rxTag" data-kind={row.kind}>{replacementKind(row.kind)} <bdi>#{row.receiptNo}</bdi></span>
      <time dir="ltr">{replacementDate(row.date,false)}</time></div>
     <strong>{row.customer}</strong>
     <div className="rxChooseProduct"><AppIcon name="battery" size={21}/><Product item={row.original}/><AppIcon name="chevron" size={18}/></div>
     <div className="rxLineQty"><span>المباع <bdi>{numberText(row.sold)}</bdi></span><b>قابل للاستبدال <bdi>{numberText(row.remaining)}</bdi></b></div>
    </button>)}
   </div>
   {!data.rows.length&&<div className="rxEmpty"><AppIcon name="battery" size={32}/>
    <strong>{target?'لا توجد بطارية قابلة للاستبدال في هذه الفاتورة.':'لا توجد بطاريات مطابقة قابلة للاستبدال.'}</strong>
    <span>تأكّد من تجهيز الفاتورة ومن الكمية التي سبق استبدالها.</span></div>}
   <Pager count={data.count} offset={offset} setOffset={setOffset} size={15}/>
  </>}
 </section>;
}

function SubstitutePicker({line,stock,substitute,onChange}){
 const [query,setQuery]=useState(''),[limit,setLimit]=useState(10);
 if(!stock)return null;
 const items=replacementProducts(stock.rows,query,line.original.id);
 if(substitute)return <div className="rxPicked">
  <strong>{substitute.id===line.original.id?'نفس البطارية':'المادة البديلة'}</strong>
  <Product item={substitute}/>
  <div><span>المتاح <bdi>{numberText(substitute.qty)}</bdi></span>
   <button type="button" className="rxLink" onClick={()=>{setQuery('');onChange(null);}}>تغيير المادة</button></div>
 </div>;
 if(!stock.rows.length)return <div className="rxEmpty">لا توجد مواد متوفرة في هذا المخزن. اختر مخزناً آخر.</div>;
 return <div className="rxPicker">
  <h3>اختر المادة البديلة</h3>
  {!stock.rows.some(p=>p.id===line.original.id)&&<p>البطارية الأصلية غير متوفرة. يمكنك اختيار مادة أخرى.</p>}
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

const reasons=['لا تقبل الشحن','ضعف السعة','توقّف التشغيل','خلل في نظام الحماية'];
export default function ReplacementForm({profile,invoiceId,onClose,onSaved}){
 const [step,setStep]=useState(0),[line,setLine]=useState(null),[stores,setStores]=useState([]);
 const [warehouseId,setWarehouse]=useState(''),[choice,setChoice]=useState('auto'),[qty,setQty]=useState('1');
 const [serial,setSerial]=useState(''),[reason,setReason]=useState(''),[direction,setDirection]=useState('none'),[amount,setAmount]=useState('');
 const {submit,saving,error}=useReplacementCommand(onSaved);
 const stock=useReplacementRead(warehouseId?'stock':null,{warehouseId:Number(warehouseId)},profile.id);
 const selected=stores.find(w=>String(w.id)===warehouseId);
 const substitute=stock.data?.rows.find(p=>p.id===(choice==='auto'?line?.original.id:choice));
 const units=wholeAmount(qty,line?.remaining);
 const payload=replacementPayload({line,warehouseId,substitute,qty,reason,serial,direction,amount});
 useEffect(()=>{window.scrollTo({top:0,behavior:'instant'});},[step]);
 function pick(item,warehouses){
  setLine(item);setStores(warehouses);setQty('1');setSerial('');setReason('');setDirection('none');setAmount('');
  setWarehouse(String((warehouses.find(w=>w.id===item.warehouseId)||warehouses[0])?.id||''));
  setChoice('auto');setStep(1);
 }
 function back(){
  if(saving)return;
  if(!step)return onClose();
  if(step===1&&(reason||serial||amount)&&!window.confirm('العودة لاختيار الفاتورة تمسح تفاصيل الطلب غير المحفوظ. هل تريد المتابعة؟'))return;
  setStep(step-1);
 }
 return <div className="rxForm">
  <ReturnHome title="طلب استبدال جديد" back={back}/>
  <ol className="rxSteps">{['الفاتورة','البديل','المراجعة'].map((title,i)=>
   <li key={title} aria-current={step===i?'step':undefined} data-done={i<step}><b>{i<step?<AppIcon name="check" size={16}/>:i+1}</b>{title}</li>)}</ol>
  {step===0?<ChooseInvoice viewer={profile.id} invoiceId={invoiceId} onPick={pick}/>:<>
   <section className="rxSummary">
    <div><span>{replacementKind(line.kind)} <bdi>#{line.receiptNo}</bdi></span><strong>{line.customer}</strong></div>
    {step===1&&<div><span>البطارية الأصلية</span><Product item={line.original}/></div>}
    {step===2&&<div><span>التسليم والإرجاع</span><strong>{selected?.name}</strong></div>}
   </section>
   {step===1?<form className="rxFormBody" onSubmit={e=>{e.preventDefault();if(payload)setStep(2);}}>
    <section className="rxPanel">
     <WarehouseSelect rows={stores} value={warehouseId} change={v=>{setWarehouse(v);setChoice('auto');}}/>
     {!stores.length&&<p className="rxWarn">لم يُحدَّد مخزن فعّال لحسابك. راجع الإدارة.</p>}
     {selected&&<p className="rxMeta"><AppIcon name="user" size={16}/>مسؤول التجهيز والاستلام · {handlerLabel(selected.handler)}</p>}
     <ReadState {...stock}/>
     <SubstitutePicker key={warehouseId} stock={stock.data} line={line} substitute={substitute} onChange={item=>setChoice(item?.id||null)}/>
     <Units label="عدد البطاريات" value={qty} max={line.remaining} onChange={setQty}/>
     {!units?<p className="rxWarn">أدخل عدداً صحيحاً ضمن الكمية القابلة للاستبدال.</p>:substitute&&units>substitute.qty?
      <p className="rxWarn">رصيد البديل لا يكفي. غيّر المادة أو العدد أو المخزن.</p>:
      <p className="rxHint">تُسلّم قطعة بديلة عن كل بطارية راجعة.</p>}
    </section>
    <section className="rxPanel">
     <label className="rxField"><span>سبب الاستبدال <em>مطلوب</em></span>
      <textarea required rows={3} maxLength={500} placeholder="اكتب وصف العطل أو اختر سبباً أدناه" value={reason} onChange={e=>setReason(e.target.value)}/>
     </label>
     <div className="rxReasons">{reasons.map(text=><button type="button" key={text} onClick={()=>setReason(text)}>{text}</button>)}</div>
     <label className="rxField"><span>تسلسل البطارية الأصلية <small>اختياري</small></span>
      <input maxLength={240} dir="auto" value={serial} onChange={e=>setSerial(e.target.value)} placeholder="الرقم التسلسلي إن وُجد"/>
     </label>
    </section>
    <PriceDifference {...{canAdjust:line.canAdjust,direction,setDirection,amount,setAmount}}/>
    <button type="submit" className="rxPrimary" disabled={!payload}>مراجعة الطلب<AppIcon name="arrow" size={19}/></button>
    {!payload&&<p className="rxHint" role="status">{!substitute?'اختر المادة البديلة المتوفرة.':!units||units>substitute.qty?'راجع العدد المتاح للاستبدال.':!reason.trim()?'أضف سبب الاستبدال للمتابعة.':'راجع مبلغ فرق السعر.'}</p>}
   </form>:<section className="rxPanel">
    <h2>مراجعة طلب الاستبدال</h2>
    <ExchangePair original={line.original} substitute={substitute} qty={units}/>
    <div className="rxText"><strong>سبب الاستبدال</strong><p>{reason}</p></div>
    {serial&&<p>الرقم التسلسلي · <bdi>{serial}</bdi></p>}
    <Difference amount={signedDifference(direction,amount)}/>
    <p className="rxNotice">يصل الطلب إلى {handlerLabel(selected.handler)}. يُخصم البديل ويُثبّت فرق السعر عند التسليم. تعود البطارية الأصلية إلى الرصيد المتاح للبيع بعد تأكيد استلامها.</p>
    {error&&<div className="rxAlert" role="alert">{error}</div>}
    <button type="button" className="rxPrimary" disabled={!payload||saving} onClick={()=>submit('create',payload)}><AppIcon name="warehouse" size={20}/>{saving?'جارٍ الإرسال…':'إرسال الطلب إلى المخزن'}</button>
    <button type="button" className="rxSecondary" disabled={saving} onClick={back}>تعديل الطلب</button>
   </section>}
  </>}
 </div>;
}
