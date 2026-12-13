'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import {canDeletePurchase} from './access-utils.mjs';
import {receiptNumber} from './supplier-utils.mjs';
import {purchaseCorrectionNumber as preciseNumber} from './purchase-correction.mjs';
import {currencyUnit,formatMoney,purchaseUnitPrice} from './money-format.mjs';
import {purchaseInboundText} from './purchase-inbound.mjs';
import usePurchaseInbound from './use-purchase-inbound';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {matchingPurchases,purchaseHistoryIndex,purchaseSummary} from './purchase-history.mjs';
import './purchases-hub.css';

const pageSize=20;
const dateFormat=new Intl.DateTimeFormat('ar-IQ',{year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Baghdad'});
const inboundLabels={pending:'بانتظار الاستلام',accepted:'تم الاستلام',direct:'دخول مباشر',cancelled:'طلب ملغى'};
const emptyFilters={query:'',payment:'',from:'',to:'',warehouse:'',currency:'',inbound:''};

function Money({value,currency='IQD',precise=false}){
 return <span className="purchaseMoney"><bdi dir="ltr">{precise?preciseNumber(value):formatMoney(value,currency)}</bdi> <small>{currencyUnit(currency)}</small></span>;
}

function PurchaseItems({row,money}){
 const items=row.items||[],quantity=items.reduce((sum,item)=>sum+Number(item.qty),0);
 if(!items.length)return null;
 return <section className="purchaseHubItems" aria-label="مواد الفاتورة">
  <header><h3>مواد الفاتورة <bdi>({items.length})</bdi></h3><span>مجموع الكميات <bdi>{preciseNumber(quantity)}</bdi></span></header>
  <ol>{items.map((item,index)=>{
   const price=money?purchaseUnitPrice(item,money.currency,row.exchangeRate):null;
   const description=[item.brand,item.category].filter(Boolean).join(' · ');
   return <li key={item.id+':'+index}>
    <div className="purchaseHubProduct">
     <span className="purchaseHubIndex">{index+1}</span>
     <span><strong dir="auto">{item.name}</strong>{description&&<small dir="auto">{description}</small>}</span>
    </div>
    <div className="purchaseHubQty"><span>العدد</span><bdi>{preciseNumber(item.qty)}</bdi></div>
    {money&&<>
     <div><span>سعر الوحدة</span><Money value={price} currency={money.currency} precise/></div>
     <div><span>المجموع</span><Money value={item.qty*price} currency={money.currency}/></div>
    </>}
   </li>;
  })}</ol>
 </section>;
}

function PurchaseReceipt({entry,inboundReceipt,onEdit,onDelete,renderExport}){
 const [open,setOpen]=useState(false);
 const {row,money,day,time}=entry;
 const number=receiptNumber(row),intake=purchaseInboundText(inboundReceipt),status=inboundReceipt?.status;
 const current={...row,inboundReceipt};
 return <article className="purchaseHubReceipt" data-purchase-id={row.id}>
  <button className="purchaseHubSummary" type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} aria-controls={'purchase-details-'+row.id}>
   <span className="purchaseHubMark"><AppIcon name="receipt" size={20}/></span>
   <span className="purchaseHubIdentity"><strong>فاتورة شراء رقم <bdi>{number}</bdi></strong><span dir="auto">{row.party||'مورد غير محدد'}</span></span>
   <span className="purchaseHubAmount"><strong>{money?<Money {...money}/>:'الكلفة محجوبة'}</strong><time dateTime={row.date}>{day?dateFormat.format(time):'—'}</time></span>
   <AppIcon className="purchaseHubChevron" name="chevron" size={16}/>
   <span className="purchaseHubMeta">
    <span className={row.cash?'isCash':'isCredit'}>{row.cash?'شراء نقدي':'شراء آجل'}</span>
    {inboundLabels[status]&&<span className={'purchaseStatus '+status}>{inboundLabels[status]}</span>}
    {row.warehouseName&&<span className="purchaseHubWarehouse"><AppIcon name="warehouse" size={15}/>{row.warehouseName}</span>}
   </span>
  </button>
  {open&&<div className="purchaseHubDetails" id={'purchase-details-'+row.id}>
   {intake&&<p className={'purchaseInboundStatus '+status}><AppIcon name="warehouse" size={18}/>{intake}</p>}
   <PurchaseItems row={row} money={money}/>
   <dl className="purchaseHubBreakdown">
    {row.creatorName&&<div><dt>صاحب الوصل</dt><dd dir="auto">{row.creatorName}</dd></div>}
    {money?.currency==='USD'&&row.exchangeRate>1&&<div><dt>سعر الصرف المثبّت للدولار</dt><dd><Money value={row.exchangeRate}/></dd></div>}
    {money&&row.expenses>0&&<div><dt>المصاريف المشمولة</dt><dd><Money value={row.expenses}/></dd></div>}
    {money&&<div className="purchaseHubTotal"><dt>إجمالي الفاتورة</dt><dd><Money {...money}/></dd></div>}
   </dl>
   {row.notes&&money&&<p className="purchaseHubNotes"><b>ملاحظات الفاتورة</b><span dir="auto">{row.notes}</span></p>}
   <div className="purchaseHubReceiptActions">
    {money&&<button type="button" aria-label={'تعديل الوصل رقم '+number} onClick={()=>onEdit(current)}><AppIcon name="edit" size={17}/>تعديل الوصل</button>}
    {onDelete&&<button type="button" className="purchaseHubDelete" aria-label={'حذف الوصل رقم '+number} onClick={()=>onDelete(current)}><AppIcon name="trash" size={17}/>حذف الوصل</button>}
    {renderExport(current)}
   </div>
  </div>}
 </article>;
}

function HistoryFilters({filters,change,warehouses,advanced}){
 const [open,setOpen]=useState(false);
 const field=key=>({value:filters[key],onChange:event=>change(key,event.target.value)});
 return <>
  <div className="purchaseHubTools">
   <label className="purchaseHubSearch">
    <AppIcon name="search" size={19}/>
    <input type="search" aria-label="بحث المشتريات السابقة" placeholder="رقم الوصل، المورد أو المادة" maxLength={140} {...field('query')}/>
   </label>
   <button type="button" className="purchaseHubFilter" aria-label="تصفية المشتريات" aria-controls="purchase-options"
    aria-expanded={open} data-active={advanced} onClick={()=>setOpen(v=>!v)}><AppIcon name="filter" size={19}/><span>تصفية</span></button>
  </div>
  <div id="purchase-options" className="purchaseHubOptions" hidden={!open}>
   <label>من تاريخ<input type="date" {...field('from')} max={filters.to||undefined}/></label>
   <label>إلى تاريخ<input type="date" {...field('to')} min={filters.from||undefined}/></label>
   <label>المخزن<select {...field('warehouse')}><option value="">كل المخازن</option>
    {warehouses.map(name=><option key={name} value={name}>{name}</option>)}
   </select></label>
   <label>حالة الاستلام<select {...field('inbound')}><option value="">كل الحالات</option>
    {Object.entries(inboundLabels).map(([code,label])=><option key={code} value={code}>{label}</option>)}
   </select></label>
   <label>عملة الشراء<select {...field('currency')}><option value="">كل العملات</option><option value="IQD">دينار عراقي</option><option value="USD">دولار أمريكي</option></select></label>
  </div>
 </>;
}

export default function PurchasesHub({embedded=false,profile,history,onNew,onMaterial,onEdit,onDelete,onRefresh,refreshing,renderExport}){
 const [filters,setFilters]=useState(emptyFilters),[limit,setLimit]=useState(pageSize);
 const {query,from,to,warehouse,currency,inbound,payment}=filters;
 const index=useMemo(()=>purchaseHistoryIndex(history,profile),[history,profile]);
 const warehouses=useMemo(()=>[...new Set(index.map(entry=>entry.row.warehouseName).filter(Boolean))],[index]);
 const matching=useMemo(()=>matchingPurchases(index,{query,from,to,warehouse,currency}),[index,query,from,to,warehouse,currency]);
 const filterPayment=list=>payment?list.filter(({row})=>row.cash===(payment==='cash')):list;
 // Reuse a single status lookup for small archives. In larger archives only
 // fetch the displayed page unless filtering on receipt status needs more.
 const requested=index.length<=100?index:inbound?matching:filterPayment(matching).slice(0,limit);
 const status=usePurchaseInbound(requested.map(entry=>entry.row.id),salesAuthorizationKey(profile));
 const state=inbound&&matching.length?status.get(matching[0].row.id)?.status:null;
 const waiting=state==='loading',unavailable=state==='unavailable',invalid=!!(from&&to&&from>to);
 const candidates=inbound?matching.filter(entry=>status.get(entry.row.id)?.status===inbound):matching;
 const filtered=filterPayment(candidates),cash=candidates.filter(({row})=>row.cash).length;
 const totals=purchaseSummary(filtered);
 const advanced=!!(from||to||warehouse||currency||inbound),active=advanced||query||payment;
 const change=(key,value)=>{setFilters(previous=>({...previous,[key]:value}));setLimit(pageSize);};
 const refresh=()=>{status.refresh();onRefresh();};
 const feedback=invalid?'تاريخ البداية يجب أن يسبق تاريخ النهاية أو يساويه.':waiting?'جاري التحقق من حالة الاستلام…':
  unavailable?'تعذّر تحميل حالات الاستلام.':refreshing&&!index.length?'جاري تحميل المشتريات…':
  !filtered.length?active?'لا توجد فواتير تطابق التصفية.':'لا توجد فواتير شراء محفوظة.':'';
 return <section className="purchasesHub" data-purchases-hub="" aria-label="المشتريات">
  {!embedded&&<nav className="purchaseHubActions" aria-label="إجراءات المشتريات">
   <button type="button" onClick={onNew}><AppIcon name="add" size={20}/>فاتورة شراء جديدة</button>
   {onMaterial&&<button className="purchaseHubMaterial" type="button" onClick={onMaterial}><AppIcon name="package" size={20}/>تعريف مادة جديدة</button>}
  </nav>}
  <section className="purchaseHubArchive" aria-labelledby="purchase-archive-title">
   <div className="purchaseHubOverview">
    <header>
     <h2 id="purchase-archive-title">المشتريات السابقة</h2>
     {!waiting&&!unavailable&&!invalid&&<span className="purchaseHubCount" role="status">{filtered.length} فاتورة</span>}
     <button type="button" className="purchaseHubRefresh" onClick={refresh} disabled={refreshing} aria-label="تحديث المشتريات"><AppIcon name="refresh" size={19}/></button>
    </header>
    {!!totals.length&&<div className="purchaseHubTotals" aria-label="مجاميع الفواتير المعروضة">
     {totals.map(total=><div key={total.currency}>
      <span>إجمالي {total.currency==='USD'?'الدولار':'الدينار'}</span>
      <strong><Money {...total}/></strong>
     </div>)}
    </div>}
   </div>
   <HistoryFilters filters={filters} change={change} warehouses={warehouses} advanced={advanced}/>
   <div className="purchaseHubChoices" role="group" aria-label="طريقة الشراء">
    {[['','الكل',candidates.length],['cash','نقدي',cash],['credit','آجل',candidates.length-cash]].map(([key,label,n])=>
     <button type="button" key={key} aria-pressed={key===payment} onClick={()=>change('payment',key)}>
      {label}{!waiting&&!unavailable&&!invalid&&<bdi aria-hidden="true">{n}</bdi>}
     </button>)}
   </div>
   {active&&<div className="purchaseHubApplied">
    <span className="purchaseHubCriteria">
     {from&&<span>{from===to?'يوم':'من'} <bdi dir="ltr">{from}</bdi></span>}
     {to&&to!==from&&<span>إلى <bdi dir="ltr">{to}</bdi></span>}
     {[warehouse,inboundLabels[inbound],currency].filter(Boolean).join(' · ')}
    </span>
    <button type="button" onClick={()=>{setFilters(emptyFilters);setLimit(pageSize);}}><AppIcon name="close" size={15}/>مسح التصفية</button>
   </div>}
   {feedback?<p className="purchaseHubEmpty" role={invalid||unavailable?'alert':'status'}>{feedback}{unavailable&&<button type="button" onClick={refresh}>إعادة المحاولة</button>}</p>:
    filtered.slice(0,limit).map(entry=><PurchaseReceipt key={entry.row.id} entry={entry} inboundReceipt={status.get(entry.row.id)}
     onEdit={onEdit} onDelete={canDeletePurchase(profile,entry.row)?onDelete:null} renderExport={renderExport}/>)}
   {filtered.length>limit&&<button type="button" className="purchaseHubMore" onClick={()=>setLimit(n=>n+pageSize)}>عرض المزيد <AppIcon name="chevron" size={16}/></button>}
  </section>
 </section>;
}
