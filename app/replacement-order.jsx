'use client';
import {useEffect,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import AppIcon from './app-icons';
import {handlerLabel,numberText,replacementDate,replacementKind,replacementStages,wholeAmount} from './replacement-utils.mjs';
import {useReplacementCommand} from './replacement-service';
import {ExchangePair,Difference,Units} from './replacement-parts';
import {replacementSlip} from './replacement-document.mjs';

const ReportActions=dynamic(()=>import('./report-actions'));
const labels={dispatch:'تأكيد تسليم البديل',receive:'تأكيد استلام البطارية',cancel:'إلغاء الطلب'};

function ConfirmAction({row,action,close,onSaved}){
 const receiving=action==='receive',cancelling=action==='cancel';
 const remaining=row.qty-row.returned;
 const [qty,setQty]=useState(remaining===1?'1':''),[note,setNote]=useState(''),[serial,setSerial]=useState('');
 const {submit,saving,error}=useReplacementCommand(onSaved);
 const panel=useRef(null);
 useEffect(()=>{panel.current?.scrollIntoView({block:'nearest'});},[]);
 const count=wholeAmount(qty,remaining);
 const valid=cancelling?!!note.trim():receiving?!!count:row.available>=row.qty;
 function confirm(){
  if(!valid)return;
  const details=cancelling?{note:note.trim()}:receiving?{qty:count,note:note.trim()}:{serial:serial.trim()};
  submit(action,{id:row.id,revision:row.revision,...details});
 }
 return <section ref={panel} className="rxConfirm" data-action={action}>
  <h3>{labels[action]}</h3>
  {cancelling?<p>يُلغى الطلب دون تغيير رصيد المخزن أو حساب الزبون.</p>:receiving?<>
   <p>أكّد فقط ما وصل فعلياً من <bdi>{row.original.name}</bdi> إلى <b>{row.warehouse}</b>. تُضاف الكمية المؤكدة فوراً إلى الرصيد المتاح للبيع.</p>
   <Units label="العدد المستلم الآن" max={remaining} value={qty} onChange={setQty}/>
   {count?<strong>المتبقي بعد التأكيد · {numberText(remaining-count)}</strong>:qty&&<span className="rxWarn">أدخل عدداً صحيحاً لا يتجاوز المتبقي.</span>}
  </>:<>
   <p>سيُخصم <bdi>{numberText(row.qty)} × {row.substitute.name}</bdi> من <b>{row.warehouse}</b>. يبقى الطلب مفتوحاً لحين استلام البطارية الأصلية.</p>
   <label className="rxField"><span>تسلسل البديل <small>اختياري</small></span>
    <input value={serial} onChange={e=>setSerial(e.target.value)} dir="auto" maxLength={240} placeholder="الرقم التسلسلي إن وُجد"/>
   </label>
  </>}
  {action!=='dispatch'&&<label className="rxField"><span>{cancelling?'سبب الإلغاء':'ملاحظة الاستلام'} {cancelling?<em>مطلوب</em>:<small>اختياري</small>}</span>
   <textarea rows={2} maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/>
  </label>}
  {error&&<p role="alert" className="rxAlert">{error}</p>}
  <button type="button" className={cancelling?'rxDanger':'rxPrimary'} disabled={saving||!valid} onClick={confirm}>
   <AppIcon name={cancelling?'close':'check'} size={20}/>{saving?'جارٍ الحفظ…':cancelling?'تأكيد إلغاء الطلب':receiving?'استلمت البطارية وأؤكد الإضافة':'سلّمت البديل وأؤكد الخصم'}
  </button>
  <button className="rxSecondary" type="button" onClick={close} disabled={saving}>تراجع</button>
 </section>;
}

function Timeline({row}){
 const items=[['أرسل الطلب',row.requester||row.requestedBy,row.requestedAt]];
 if(row.dispatchedAt)items.push(['سلّم البديل',row.dispatchedBy,row.dispatchedAt]);
 for(const b of row.returns)items.push(['استلم '+numberText(b.qty)+' من البطاريات',b.by,b.at,b.note]);
 if(row.cancelledAt)items.push(['ألغى الطلب',row.cancelledBy,row.cancelledAt,row.cancellationReason]);
 return <div className="rxTimeline"><h3>سجلّ الطلب</h3>
  <ol>{items.map(([action,name,at,note],i)=><li key={i}>
   <strong>{action} · {name}</strong><time dir="ltr">{replacementDate(at)}</time>{note&&<p>{note}</p>}
  </li>)}</ol>
 </div>;
}

function OrderDetails({row,onSaved,a4}){
 const [action,setAction]=useState(''),[print,setPrint]=useState(false);
 const pending=row.status==='pending',short=pending&&row.available<row.qty;
 return <div className="rxDetails">
  <div className="rxText"><b>سبب الاستبدال</b><p>{row.reason}</p></div>
  <ExchangePair original={row.original} substitute={row.substitute} qty={row.qty}/>
  {(row.originalSerial||row.substituteSerial)&&<div className="rxSerial">
   {row.originalSerial&&<p>تسلسل الأصلية · <bdi>{row.originalSerial}</bdi></p>}
   {row.substituteSerial&&<p>تسلسل البديل · <bdi>{row.substituteSerial}</bdi></p>}
  </div>}
  {row.status!=='cancelled'&&<Difference amount={row.difference} posted={!!row.dispatchedAt}/>}
  {row.movementNo&&<p className="rxHint">قيد فرق السعر <bdi>#{row.movementNo}</bdi> · سُجّل في كشف الحساب</p>}
  {short&&<div className="rxAlert">البديل المتاح {numberText(row.available)} فقط. يلزم توفير الكمية أو إلغاء الطلب واختيار بديل آخر.</div>}
  {action?<ConfirmAction row={row} action={action} onSaved={onSaved} close={()=>setAction('')}/>:<>
   {row.canHandle&&<button type="button" className="rxPrimary" disabled={short} onClick={()=>setAction(pending?'dispatch':'receive')}>
    <AppIcon name={pending?'package':'battery'} size={20}/>{pending?labels.dispatch:labels.receive}
   </button>}
   {!row.canHandle&&['pending','awaiting'].includes(row.status)&&<p className="rxNotice">
    {pending?'بانتظار تسليم البديل من ':'بانتظار تأكيد استلام البطارية من '}{handlerLabel(row.handler)} · {row.warehouse}
   </p>}
   {row.canCancel&&<button type="button" className="rxCancel" onClick={()=>setAction('cancel')}>إلغاء طلب الاستبدال</button>}
  </>}
  <Timeline row={row}/>
  <button type="button" className="rxSecondary" aria-expanded={print} onClick={()=>setPrint(v=>!v)}>
   <AppIcon name="printer" size={18}/>{print?'إخفاء خيارات الوصل':'معاينة وطباعة وصل الاستبدال'}
  </button>
  {print&&<ReportActions enabled filename={'وصل-استبدال-'+row.id} html={replacementSlip(a4,row)}/>}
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
    <AppIcon name={pending?'package':'battery'} size={22}/>
    <span><small>{pending?'البديل المطلوب':'البطارية الأصلية'}</small>
     <strong><bdi>{pending?row.substitute.name:row.original.name}</bdi></strong></span>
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
