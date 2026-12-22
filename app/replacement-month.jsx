'use client';
import {useState} from 'react';
import dynamic from 'next/dynamic';
import AppIcon from './app-icons';
import {differenceLabel,iqDinar,monthKey,monthLabel,monthlyBreakdown,numberText,replacementDate,replacementKind,shiftMonth} from './replacement-utils.mjs';
import {replacementReport} from './replacement-document.mjs';
import {ChannelFilter,Product,ReadState,WarehouseSelect} from './replacement-parts';
import {useReplacementRead} from './replacement-service';

const ReportActions=dynamic(()=>import('./report-actions'));
function Breakdown({rows,title,materials=false}){
 return <details className="rxBreakdown">
  <summary>{title}<AppIcon name="chevron" size={18}/></summary>
  <div className="rxGridHead"><span>{materials?'المادة':'صاحب الطلب'}</span><span>تسليم</span><span>استلام</span></div>
  {rows.map(row=><div key={row.id||row.name}>
   {materials?<Product item={row}/>:<strong>{row.name}</strong>}
   <bdi>{numberText(row.dispatched)}</bdi><bdi>{numberText(row.received)}</bdi>
  </div>)}
 </details>;
}
function MonthlyFigures({data,a4,scope,onOpen}){
 const {staff,materials}=monthlyBreakdown(data.events);
 const [print,setPrint]=useState(false),[limit,setLimit]=useState(12);
 return <>
  <section className="rxTotals">
   <h2>حركة {monthLabel(data.month)}</h2>
   <div className="rxMainStats">
    <div><AppIcon name="package" size={20}/><strong>{numberText(data.dispatched)}</strong><b>بدائل مسلّمة</b></div>
    <div><AppIcon name="battery" size={20}/><strong>{numberText(data.received)}</strong><b>بطاريات مستلمة</b></div>
   </div>
   <div className="rxSalesSplit"><span>تسليم جملة <b>{numberText(data.sale)}</b></span><span>تسليم مفرد <b>{numberText(data.system)}</b></span></div>
  </section>
  <section className="rxPanel rxReportRows">
   <h3>متابعة الإرجاع</h3>
   <div><span>معلّق من الأشهر السابقة</span><b>{numberText(data.opening)}</b></div>
   <div><span>بانتظار الإرجاع حتى {data.month===monthKey()?'اليوم':'نهاية الشهر'}</span><strong>{numberText(data.waiting)}</strong></div>
   <p>المتبقي يساوي المعلّق السابق، مضافاً إليه المسلّم هذا الشهر، بعد طرح المستلم.</p>
   <h3>طلبات الاستبدال</h3>
   <div><span>الطلبات الجديدة</span><b>{numberText(data.requested)}</b></div>
   <div><span>الطلبات التي جُهّزت</span><b>{numberText(data.dispatchedRequests)}</b></div>
   <div><span>الطلبات التي أُلغيت</span><b>{numberText(data.cancelled)}</b></div>
   {data.charged!=null&&<>
    <h3>فروق الأسعار المثبّتة</h3>
    <div><span>على الزبائن</span><bdi>{iqDinar(data.charged)}</bdi></div>
    <div><span>لصالح الزبائن</span><bdi>{iqDinar(data.credited)}</bdi></div>
   </>}
  </section>
  <section className="rxPanel">
   <button type="button" className="rxSecondary" onClick={()=>setPrint(v=>!v)} aria-expanded={print}><AppIcon name="printer" size={19}/>
    {print?'إخفاء خيارات التقرير':'طباعة ومشاركة تقرير الشهر'}
   </button>
   {print&&<ReportActions enabled html={replacementReport(a4,data,scope)} filename={'تقرير-الاستبدال-'+data.month}/>}
   <p className="rxHint">تُحسب كل حركة بتاريخ تنفيذها الفعلي بتوقيت بغداد وضمن صلاحياتك.</p>
  </section>
  {data.events.length>0?<section className="rxPanel">
   <Breakdown rows={materials} materials title="الكميات حسب المادة"/>
   <Breakdown rows={staff} title="الكميات حسب صاحب الطلب"/>
   <h2>تفاصيل الحركات <small>{numberText(data.events.length)} حركة</small></h2>
   <div className="rxEvents">{data.events.slice(0,limit).map((item,i)=>{
    const out=item.event==='dispatch';
    return <button type="button" onClick={()=>onOpen(item.id)} key={i} data-out={out}>
     <span className="rxLine"><strong>{out?'تسليم بديل':'استلام راجع'} · <bdi>#{item.id}</bdi></strong><bdi>× {numberText(item.qty)}</bdi></span>
     <bdi>{(out?item.substitute:item.original).name}</bdi>
     <span>{item.customer} · {replacementKind(item.kind)} <bdi>#{item.receiptNo}</bdi></span>
     <span>{item.warehouse} · {item.actor}</span>
     {!!item.difference&&<span>{differenceLabel(item.difference)} · <bdi>{iqDinar(item.difference)}</bdi></span>}
     <time dir="ltr">{replacementDate(item.date)}</time>
    </button>;
   })}</div>
   {data.events.length>limit&&<button className="rxSecondary" type="button" onClick={()=>setLimit(n=>n+12)}>عرض المزيد</button>}
  </section>:<p className="rxEmpty">لم تُسجّل عمليات تسليم أو استلام في هذا الشهر.</p>}
 </>;
}

export default function ReplacementMonth({profile,a4,onOpen,filter,change}){
 const {month,warehouseId,kind}=filter;
 const read=useReplacementRead('report',filter,profile.id,{live:true});
 const data=read.data;
 const scope=data&&[(data.warehouses.find(w=>String(w.id)===warehouseId)?.name||'جميع المخازن المسموحة'),
  kind?replacementKind(kind):'جميع الفواتير'].join(' · ');
 return <div className="rxMonth">
  <section className="rxPanel">
   <div className="rxMonthControl">
    <button type="button" aria-label="الشهر السابق" disabled={month<='2000-01'} onClick={()=>change({...filter,month:shiftMonth(month,-1)})}><AppIcon name="arrow" size={20}/></button>
    <label><span>شهر التقرير</span><input aria-label="شهر التقرير" type="month" min="2000-01" max={monthKey()} value={month}
     onChange={e=>{const m=e.target.value;if(/^20\d\d-(0[1-9]|1[0-2])$/.test(m)&&m<=monthKey())change({...filter,month:m});}}/></label>
    <button type="button" aria-label="الشهر التالي" disabled={month>=monthKey()} onClick={()=>change({...filter,month:shiftMonth(month,1)})}><AppIcon name="arrow" size={20}/></button>
   </div>
   {data&&<>
    {data.warehouses.length>1&&<WarehouseSelect all rows={data.warehouses} value={warehouseId} change={id=>change({...filter,warehouseId:id})}/>}
    <ChannelFilter value={kind} channels={data.channels} change={kind=>change({...filter,kind})}/>
   </>}
   <ReadState {...read}/>
  </section>
  {data&&<MonthlyFigures key={[month,warehouseId,kind].join(':')} {...{data,scope,onOpen,a4}}/>}
 </div>;
}
