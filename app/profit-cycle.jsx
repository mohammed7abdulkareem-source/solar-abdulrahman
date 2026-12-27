'use client';
import {useRef,useState} from 'react';
import AppIcon from './app-icons';
import ProfitMovement from './profit-movement';
import {cycleCaption,priceBasisNote,profitCycleLines,invoiceMargins,externalResetCaption,periodSettlementLines,companySettlementNote,resetLedgerNote} from './profit-insights.mjs';
import {profitCycleDocument} from './profit-cycle-document.mjs';
import {wholeDinar} from './profit-dashboard.mjs';
import {previewPdf} from './pdf-preview.mjs';

export function PrintStatement({makeHtml,title}){
 function open(autoPrint){
  const html=makeHtml();
  if(html)void previewPdf(html,title,null,{autoPrint});
 }
 return <div className="insightActions">
  <button type="button" onClick={()=>open(true)}><AppIcon name="printer" size={18}/>طباعة الكشف</button>
  <button type="button" onClick={()=>open(false)}><AppIcon name="document" size={18}/>معاينة وحفظ PDF</button>
 </div>;
}

export function CycleMode({active,onChange,disabled}){
 return <div className="cycleMode" role="group" aria-label="طريقة حساب ربح المستخدم">
  <button type="button" disabled={disabled} aria-pressed={active} onClick={()=>onChange(true)}><AppIcon name="coins" size={18}/>من آخر تصفية</button>
  <button type="button" disabled={disabled} aria-pressed={!active} onClick={()=>onChange(false)}><AppIcon name="calendar" size={18}/>حسب الفترة</button>
 </div>;
}

export function InsightMoney({value,id}){
 return <strong className={'insightMoney'+(value<0?' insightLoss':'')} data-testid={id}><bdi dir="ltr">{wholeDinar(value)}</bdi> <small>د.ع</small></strong>;
}

export function PeriodSettlements({balance}){
 const {period,lastExternalReset:reset,userSettlements:users}=balance;
 const company=balance.ownerId==='all';
 if(company&&(!users||balance.type!=='all'))return null;
 const lines=company?[
  ['المسوّى خارجيًا خلال الفترة',users.externalSettled,'external'],
  ['مجموع أرصدة المستخدمين الحالية',users.remaining,'current']
 ]:periodSettlementLines(period);
 const heading=company?'تسويات المستخدمين وأرصدتهم':'تسوية حركات الفترة';
 return <section aria-label={heading} className="profitSettlementSummary">
  <h2>{heading}</h2>
  <dl>{lines.map(([label,value,key])=><div key={key} data-field={key}>
   <dt>{label}</dt><dd><InsightMoney value={value} id={(company?'users':'personal')+'-period-'+key}/></dd>
  </div>)}</dl>
  {!company&&reset&&<p className="profitLastReset"><b>{externalResetCaption(reset)} بتوقيت بغداد</b>
   <span>تصفير الرصيد من <InsightMoney value={reset.before}/> إلى صفر</span></p>}
  <p>{company?<>عدد التسويات الخارجية خلال الفترة <bdi>{users.externalCount}</bdi>. {companySettlementNote}</>:reset?resetLedgerNote:'يشمل الرصيد الحالي جميع الفترات وأنواع المبيعات.'}</p>
 </section>;
}

export function focusLedger(ref){
 const element=ref.current;
 if(!element)return;
 element.open=true;
 element.querySelector('summary')?.focus({preventScroll:true});
 element.scrollIntoView({block:'start'});
}

function MovementGroup({title,rows,balance,a4,onTransferInvoice,expanded=false,ledgerRef}){
 const [open,setOpen]=useState(expanded),[limit,setLimit]=useState(20);
 return <details ref={ledgerRef} className="cycleMovements" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
  <summary>{title}<small>{rows.length} حركة</small><AppIcon name="chevron" size={18}/></summary>
  {open&&<div className="cycleRows">{rows.length?rows.slice(-limit).reverse().map(row=>
   <div key={row.key}>
    <ProfitMovement amountMode="open" row={row} ownerId={balance.ownerId} lastExternalReset={balance.lastExternalReset} margins={balance.comparison?invoiceMargins(balance,row):null} a4={a4} meta={row.kind==='system'?'منظومة مغلقة':row.kind==='sale'?'جملة':undefined}/>
    {onTransferInvoice&&row.kind==='system'&&!row.receiptRestricted&&!row.deleted&&row.settled===0&&
     <button type="button" className="personalHandoffLink" onClick={()=>onTransferInvoice(row.key.replace(/^tx:/,''))}><AppIcon name="exchange" size={15}/>تحويل ربح هذه المنظومة</button>}
   </div>):<p>لا توجد حركات ربح جديدة.</p>}
   {rows.length>limit&&<button className="uiButton" type="button" onClick={()=>setLimit(limit+20)}>عرض المزيد</button>}
  </div>}
 </details>;
}

export default function ProfitCycle({balance,ownerName,a4,onTransferInvoice}){
 const ledgerRef=useRef(null);
 const {cycle,rows,lastExternalReset:reset}=balance;
 const previous=rows.filter(row=>row.cycleBucket==='carried'&&row.available!==0);
 const current=rows.filter(row=>row.cycleBucket!=='carried');
 const lines=profitCycleLines(current);
 const title=cycle.kind==='beginning'?'صافي الربح منذ البداية':cycle.kind==='reset'?'صافي الربح منذ آخر تصفير':'صافي الربح منذ آخر تصفية';
 const heading='كشف أرباح '+ownerName;
 const changed=cycle.carried!==0||cycle.adjustments!==0;
 return <section className="profitCycle" aria-label="الربح من آخر تصفية">
  <div className="cycleStatement">
   <div className="insightHero">
    <h2>{title}</h2><button type="button" className="profitValueLink" onClick={()=>focusLedger(ledgerRef)}>
     <InsightMoney id="cycle-earned" value={cycle.earned}/><AppIcon name="chevron" size={18}/><span>عرض الحركات</span>
    </button>
    <p>{cycleCaption(cycle)}{cycle.at?' بتوقيت بغداد':''}</p>
    {cycle.through&&<p>نهاية الفترة المصفّاة <bdi>{cycle.through}</bdi></p>}
   </div>
   <div className="cycleReconcile">
    {changed&&<dl>{[['المرحّل من الحركات السابقة',cycle.carried],['التعديلات والتوزيعات',cycle.adjustments]].filter(([,value])=>value!==0).map(([label,value])=>
     <div key={label}><dt>{label}</dt><dd><InsightMoney value={value}/></dd></div>)}</dl>}
    <div className="cycleFinal"><span>الرصيد الحالي بعد التسويات</span><InsightMoney id="cycle-available" value={balance.remaining}/></div>
    {reset&&<p className="profitLastReset"><b>{externalResetCaption(reset)}</b><span>الرصيد المسوّى <InsightMoney value={reset.before}/> · الرصيد بعد التسوية صفر</span></p>}
    <p>{changed?'يشمل أي فروقات على وصولات سابقة وتعديلات الرصيد.':'لا توجد فروقات مرحّلة أو تعديلات على الربح.'}</p>
   </div>
   <PrintStatement title={heading} makeHtml={()=>a4(heading,profitCycleDocument({balance,ownerName}), '')}/>
  </div>
  <section className="cycleBreakdown"><h2>تفاصيل الربح الجديد</h2>
   <p className="cyclePriceNote">{priceBasisNote}</p>
   <dl>{lines.map(([label,value])=><div key={label}><dt>{label}</dt><dd><InsightMoney value={value}/></dd></div>)}</dl>
  </section>
  <MovementGroup ledgerRef={ledgerRef} title="حركات الكشف" rows={current} balance={balance} a4={a4} onTransferInvoice={onTransferInvoice} expanded/>
  {previous.length>0&&(!reset||cycle.carried!==0)&&<MovementGroup title="تفاصيل المرحّل" rows={previous} balance={balance} a4={a4} onTransferInvoice={onTransferInvoice}/>}
 </section>;
}
