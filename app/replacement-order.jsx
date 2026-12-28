'use client';
import {useEffect,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import AppIcon from './app-icons';
import {handlerLabel,numberText,replacementDate,replacementKind,replacementStages} from './replacement-utils.mjs';
import {useReplacementCommand} from './replacement-service';
import {invoiceLines,prepareReturn} from './replacement-invoice.mjs';
import {baghdadDayKey} from './baghdad-day.mjs';
import {Coverage,ExchangePair,Difference,Units} from './replacement-parts';
import {replacementSlip} from './replacement-document.mjs';

const ReportActions=dynamic(()=>import('./report-actions'));
const labels={dispatch:'تأكيد تسليم البديل',receive:'تأكيد استلام المواد الراجعة',cancel:'إلغاء الطلب'};

function ConfirmAction({row,action,close,onSaved}){
 const receiving=action==='receive',cancelling=action==='cancel';
 const lines=invoiceLines(row);
 const pending=lines.filter(line=>line.qty>line.returned);
 const allRemaining=()=>Object.fromEntries(pending.map(line=>[line.id,String(line.qty-line.returned)]));
 const [values,setValues]=useState(()=>receiving&&row.qty-row.returned===1?allRemaining():{});
 const [note,setNote]=useState('');
 const {submit,saving,error}=useReplacementCommand(onSaved);
 const panel=useRef(null);
 useEffect(()=>{panel.current?.scrollIntoView({block:'nearest'});},[]);
 const selected=receiving?prepareReturn(row,values):null;
 const valid=cancelling?!!note.trim():receiving?!!selected:(row.canDispatch??row.available>=row.qty);
 const update=(id,value)=>setValues(prev=>({...prev,[id]:value}));
 function confirm(){
  if(!valid)return;
  const entries=receiving?selected.lines:lines.map(({id})=>cancelling?{id}:{id,serial:(values[id]||'').trim()});
  submit(action,{id:row.id,revision:row.revision,note:note.trim(),lines:entries});
 }
 return <section ref={panel} className="rxConfirm" data-action={action}>
  <h3>{labels[action]}</h3>
  {cancelling?<p>تُلغى الفاتورة دون تغيير رصيد المخزن أو حساب الزبون.</p>:receiving?<>
   <p>حدّد ما وصل فعلياً إلى <b>{row.warehouse}</b>. يُضاف العدد المؤكد إلى الرصيد المتاح للبيع.</p>
   {row.qty-row.returned>1&&<button type="button" className="rxSecondary" onClick={()=>setValues(allRemaining())}>تحديد كل المتبقي</button>}
   {pending.map(line=><div className="rxReceive" key={line.id}>
    <bdi>{line.original.name} · {line.original.code}</bdi>
    {line.originalSerial&&<small>التسلسل <bdi>{line.originalSerial}</bdi></small>}
    <Units label="المستلم الآن" minimum={0} max={line.qty-line.returned} value={values[line.id]||''} onChange={v=>update(line.id,v)}/>
   </div>)}
   {selected?<strong aria-live="polite">المستلم الآن {numberText(selected.count)} · المتبقي {numberText(row.qty-row.returned-selected.count)}</strong>:
    <span className="rxWarn">أدخل عدداً صحيحاً ضمن المتبقي. اترك الحقل فارغاً إن لم تصل المادة.</span>}
  </>:<>
   <p>يُخصم عدد <bdi>{numberText(row.qty)}</bdi> من <b>{row.warehouse}</b> عند تأكيد التسليم. يبقى الطلب مفتوحاً حتى استلام جميع المواد الأصلية.</p>
   {lines.map(line=><label className="rxField" key={line.id}>
    <span><bdi>{line.substitute.name} × {numberText(line.qty)}</bdi></span>
    <span>تسلسل البديل <small>اختياري</small></span>
    <input value={values[line.id]||''} onChange={e=>update(line.id,e.target.value)} dir="auto" maxLength={240} placeholder="الرقم التسلسلي إن وُجد"/>
   </label>)}
  </>}
  {action!=='dispatch'&&<label className="rxField"><span>{cancelling?'سبب الإلغاء':'ملاحظة الاستلام'} {cancelling?<em>مطلوب</em>:<small>اختياري</small>}</span>
   <textarea rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/>
  </label>}
  {error&&<p role="alert" className="rxAlert">{error}</p>}
  <button type="button" className={cancelling?'rxDanger':'rxPrimary'} disabled={saving||!valid} onClick={confirm}>
   <AppIcon name={cancelling?'close':'check'} size={20}/>{saving?'جارٍ الحفظ…':cancelling?'تأكيد إلغاء الطلب':receiving?'أؤكد استلام الكميات المحددة':'سلّمت البديل وأؤكد الخصم'}
  </button>
  <button className="rxSecondary" type="button" onClick={close} disabled={saving}>تراجع</button>
 </section>;
}

function Timeline({row}){
 const items=[['أرسل الطلب',row.requester||row.requestedBy,row.requestedAt]];
 if(row.dispatchedAt)items.push(['سلّم البديل',row.dispatchedBy,row.dispatchedAt]);
 for(const b of row.returns)items.push(['استلم '+numberText(b.qty)+' · '+(b.product||'مواد راجعة'),b.by,b.at,b.note]);
 if(row.cancelledAt)items.push(['ألغى الطلب',row.cancelledBy,row.cancelledAt,row.cancellationReason]);
 return <div className="rxTimeline"><h3>سجلّ الطلب</h3>
  <ol>{items.map(([action,name,at,note],i)=><li key={i}>
   <strong>{action} · {name}</strong><time dir="ltr">{replacementDate(at)}</time>{note&&<p>{note}</p>}
  </li>)}</ol>
 </div>;
}

function OrderDetails({row,onSaved,a4}){
 const [action,setAction]=useState(''),[print,setPrint]=useState(false);
 const pending=row.status==='pending',short=pending&&!(row.canDispatch??row.available>=row.qty);
 return <div className="rxDetails">
  <div className="rxText"><b>سبب الاستبدال</b><p>{row.reason}</p></div>
  {invoiceLines(row).map((line,index)=><section className="rxReviewPair" key={line.id}>
   <h3>الفقرة {numberText(index+1)} · {numberText(line.qty)} قطعة</h3>
   <ExchangePair original={line.original} substitute={line.substitute} qty={line.qty}/>
   <Coverage value={line.coverage} asOf={baghdadDayKey(new Date(row.requestedAt))}/>
   {(line.originalSerial||line.substituteSerial)&&<div className="rxSerial">
    {line.originalSerial&&<p>تسلسل الأصلية · <bdi>{line.originalSerial}</bdi></p>}
    {line.substituteSerial&&<p>تسلسل البديل · <bdi>{line.substituteSerial}</bdi></p>}
   </div>}
   {row.dispatchedAt&&<b>المستلم <bdi>{numberText(line.returned)} / {numberText(line.qty)}</bdi></b>}
   {short&&line.required>line.available&&<p className="rxWarn">المتاح {numberText(line.available)} · مجموع المطلوب من هذا البديل {numberText(line.required)}</p>}
  </section>)}
  {row.status!=='cancelled'&&<Difference amount={row.difference} posted={!!row.dispatchedAt}/>}
  {row.movementNo&&<p className="rxHint">قيد فرق السعر <bdi>#{row.movementNo}</bdi> · سُجّل في كشف الحساب</p>}
  {short&&<div className="rxAlert">رصيد بعض المواد البديلة غير كافٍ. يلزم توفير الكمية أو إلغاء الطلب واختيار بديل آخر.</div>}
  {action?<ConfirmAction row={row} action={action} onSaved={onSaved} close={()=>setAction('')}/>:<>
   {row.canHandle&&<button type="button" className="rxPrimary" disabled={short} onClick={()=>setAction(pending?'dispatch':'receive')}>
    <AppIcon name={pending?'package':'warehouse'} size={20}/>{pending?labels.dispatch:labels.receive}
   </button>}
   {!row.canHandle&&['pending','awaiting'].includes(row.status)&&<p className="rxNotice">
    {pending?'بانتظار تسليم البديل من ':'بانتظار تأكيد استلام الراجع من '}{handlerLabel(row.handler)} · {row.warehouse}
   </p>}
   {row.canCancel&&<button type="button" className="rxCancel" onClick={()=>setAction('cancel')}>إلغاء طلب الاستبدال</button>}
  </>}
  <Timeline row={row}/>
  <button type="button" className="rxSecondary" aria-expanded={print} onClick={()=>setPrint(v=>!v)}>
   <AppIcon name="printer" size={18}/>{print?'إخفاء خيارات الطباعة':'طباعة ومشاركة PDF'}
  </button>
  {print&&<ReportActions enabled filename={'فاتورة-استبدال-'+row.id} html={replacementSlip(a4,row)}/>}
 </div>;
}

export default function ReplacementOrder({row,open,toggle,onSaved,a4}){
 const pending=row.status==='pending';
 return <article className="rxOrder" data-stage={row.status}>
  <button type="button" aria-expanded={open} className="rxOrderToggle" onClick={toggle}>
   <span className="rxLine"><b>استبدال <bdi>#{row.id}</bdi></b><span className="rxStatus">{replacementStages[row.status]}</span></span>
   <span className="rxCustomer">{row.customer}<AppIcon name="chevron" size={20}/></span>
   <span className="rxMeta"><AppIcon name="receipt" size={16}/>{replacementKind(row.kind)} <bdi>#{row.receiptNo}</bdi>
    <span>·</span><bdi>{replacementDate(row.requestedAt,false)}</bdi></span>
   <span className="rxMeta"><AppIcon name="warehouse" size={16}/>{row.warehouse} · {row.requestedBy}</span>
   <span className="rxOrderItem">
    <AppIcon name={pending?'package':'warehouse'} size={22}/>
    <span><small>{row.lines?.length>1?'فقرات الاستبدال':pending?'البديل المطلوب':'المادة الأصلية'}</small>
     <strong><bdi>{row.lines?.length>1?numberText(row.lines.length)+' فقرات':pending?row.substitute.name:row.original.name}</bdi></strong></span>
    <bdi>× {numberText(row.qty)}</bdi>
   </span>
   {row.dispatchedAt&&<span className="rxProgress">
    <span>المستلم <bdi>{numberText(row.returned)} / {numberText(row.qty)}</bdi></span>
    <b>{row.qty===row.returned?'اكتمل الإرجاع':'المتبقي '+numberText(row.qty-row.returned)}</b>
    <progress value={row.returned} max={row.qty} aria-label="الكمية المستلمة"/>
   </span>}
  </button>
  {open&&<OrderDetails key={row.revision} {...{row,onSaved,a4}}/>}
 </article>;
}
