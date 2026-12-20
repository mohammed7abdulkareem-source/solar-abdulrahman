'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import AppIcon from './app-icons';
import MovementExport from './movement-export';
import {inventoryCall} from './warehouse-data';
import {materialQuantity as quantity,materialReportPeriod} from './material-movement-utils.mjs';
import {movementReference,movementLabel,warehouseMovementTime} from './warehouse-utils.mjs';
import {directions,matchesMovementScope,movementReportBody,movementSummary,selectMovementRows} from './movement-report-model.mjs';

const pageSize=30;
function MovementLine({row,onOpen}){
 const {party,receipt,receiving,note}=movementReference(row);
 const flow=Number(row.inQty)>0?'in':Number(row.outQty)>0?'out':'adjust';
 const partyLabel={purchase:'المورّد',sale:'العميل',system:'العميل',transfer_reserved:'الوجهة',transfer_cancelled:'الوجهة',
  transfer_in:'من',transfer_out:'إلى',transfer_return_in:'من',transfer_return_out:'إلى'}[row.kind]||'الطرف';
 const subtitle=[row.code&&'كود '+row.code,row.brand,row.category].filter(Boolean).join(' · ');
 return <article className={'movementEntry mvLine '+flow} data-movement-id={row.id} data-product-id={row.productId}>
  <div className="mvIdentity">
   {onOpen?<button type="button" className="mvLedgerLink" onClick={onOpen} aria-label={'كشف حركة '+row.name+' في '+row.warehouseName}>
    <bdi dir="auto">{row.name}</bdi><AppIcon name="chevron" size={15}/>
   </button>:<strong dir="auto">{row.name}</strong>}
   {subtitle&&<small dir="auto">{subtitle}</small>}
   <span className="mvLocation"><AppIcon name="warehouse" size={15}/>{row.warehouseName||'مخزن غير مسجّل'}</span>
  </div>
  <div className="mvReference">
   <div className="mvKind"><strong>{movementLabel[row.kind]||row.kind}</strong><bdi dir="ltr">{receipt}</bdi></div>
   {party&&<span>{partyLabel} <bdi>{party}</bdi></span>}
   <time dateTime={row.date} dir="ltr">{warehouseMovementTime(row.date)}</time>
  </div>
  <div className="movementAmount mvIn"><small>دخول</small><b dir="ltr">{quantity(row.inQty)}</b></div>
  <div className="movementAmount mvOut"><small>خروج</small><b dir="ltr">{quantity(row.outQty)}</b></div>
  <div className="movementAmount movementBalance"><small>الرصيد بعد الحركة</small><b dir="ltr">{quantity(row.balance)}</b></div>
  {(receiving||note)&&<div className="mvDetails">{receiving&&<strong>{receiving}</strong>}{note&&<span>{note}</span>}</div>}
 </article>;
}

export default function MovementReportResults({mode,filters,products,a4,onEdit,onOpenMaterial}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[page,setPage]=useState(0);
 const [view,setView]=useState(()=>({query:filters.query,direction:filters.direction,kind:'',newest:false}));
 const customer=mode==='customer',heading=useRef(null),list=useRef(null);
 useEffect(()=>{heading.current?.focus();},[]);
 useEffect(()=>{
  const controller=new AbortController();
  inventoryCall('movements',filters.payload,null,controller.signal).then(rows=>{
   if(controller.signal.aborted)return;
   if(!matchesMovementScope(rows,filters,customer))throw new Error('تعذر التحقق من تطابق النتائج مع معايير الكشف.');
   setData(rows);
  }).catch(err=>{if(!controller.signal.aborted)setError(err.message||'تعذر تحميل الحركات.');});
  return()=>controller.abort();
 },[filters,customer,retry]);

 // Join by identity only. The stock catalog can contain current prices and
 // quantities, neither of which belongs on a historical quantity report.
 const catalog=useMemo(()=>new Map(products.map(p=>[String(p.id),p.code])),[products]);
 const rows=useMemo(()=>data?.map(row=>({...row,code:row.code||catalog.get(String(row.productId))}))||[],[data,catalog]);
 const kinds=useMemo(()=>[...new Set(rows.map(row=>row.kind))],[rows]);
 const shown=useMemo(()=>selectMovementRows(rows,view),[rows,view]);
 const period=materialReportPeriod(filters.from,filters.to);
 const title=customer?'كشف حركة مادة وعميل':'سجل جميع حركات المواد';
 const totals=useMemo(()=>movementSummary(shown,customer),[shown,customer]);
 const renderReport=useCallback(()=>a4(title,movementReportBody(shown,filters,view,totals,customer),'','كشف كميات'),[a4,shown,title,filters,view,customer,totals]);
 const pages=Math.max(1,Math.ceil(shown.length/pageSize)),current=Math.min(page,pages-1);
 const visible=shown.slice(current*pageSize,(current+1)*pageSize);
 const filtered=!!(view.kind||view.query||view.direction!=='all');
 function refine(changes){setView(previous=>({...previous,...changes}));setPage(0);}
 function refresh(){setData(null);setError('');setPage(0);setRetry(n=>n+1);}
 function go(next){setPage(next);list.current?.focus({preventScroll:true});list.current?.scrollIntoView({block:'start'});}
 return <section className="movementReportResults mvJournal" aria-label="حركات المواد" aria-busy={!data&&!error}>
  <header className="mvSummary">
   <div><h2 ref={heading} tabIndex={-1}>{customer?filters.productLabel:filters.warehouseLabel}</h2>
    {customer&&<p>{filters.customerLabel}</p>}
    <small>{customer&&filters.warehouseLabel+' · '}{period} · توقيت بغداد</small>
   </div>
   <div className="mvHeaderActions">
    <button type="button" className="movementReportEdit" onClick={()=>onEdit(view)}><AppIcon name="edit" size={16}/>تعديل معايير الكشف</button>
    <button type="button" className="mvRefresh" aria-label="تحديث الكشف" title="تحديث الكشف" disabled={!data&&!error} onClick={refresh}><AppIcon name="refresh" size={18}/></button>
   </div>
  </header>
  {error?<div className="movementError" role="alert">{error} <button type="button" onClick={refresh}>إعادة المحاولة</button></div>:
   !data?<div className="movementEmpty" role="status">جاري تحميل كشف الحركة…</div>:<>
    <div className="movementTotals" aria-label="ملخص النتائج">
     <div>عدد الحركات<b dir="ltr">{quantity(shown.length)}</b></div>
     <div className="mvOut">{customer?'كمية الخروج':'حركات الخروج'}<b dir="ltr">{quantity(totals.out)}</b></div>
     <div className="mvIn">{customer?'كمية الدخول':'حركات الدخول'}<b dir="ltr">{quantity(totals.in)}</b></div>
    </div>
    <div className="mvRefine">
     <div className="mvSearch"><AppIcon name="search" size={18}/><input type="search" aria-label="بحث داخل النتائج" placeholder="بحث في الكشف أو # لرقم وصل مطابق" value={view.query} onChange={e=>refine({query:e.target.value})}/></div>
     <select aria-label="نوع المستند" value={view.kind} onChange={e=>refine({kind:e.target.value})}>
      <option value="">كل المستندات</option>
      {[...new Set([...kinds,...(view.kind?[view.kind]:[])])].map(kind=><option key={kind} value={kind}>{movementLabel[kind]||kind}</option>)}
     </select>
     {!customer&&<select aria-label="تصفية اتجاه الحركة" value={view.direction} onChange={e=>refine({direction:e.target.value})}>
      {Object.entries(directions).map(([key,text])=><option key={key} value={key}>{text}</option>)}
     </select>}
     <button type="button" className="mvSort" aria-label="ترتيب الحركات" aria-pressed={view.newest} onClick={()=>refine({newest:!view.newest})}>
      <AppIcon name="exchange" size={16}/>{view.newest?'الأحدث أولاً':'الأقدم أولاً'}
     </button>
     {filtered&&<button type="button" className="mvClear" onClick={()=>refine({kind:'',direction:'all',query:''})}><AppIcon name="close" size={15}/>مسح التصفية</button>}
    </div>
    <div className="mvReportTools">
     <p aria-live="polite">{shown.length?<>عرض <bdi>{quantity(current*pageSize+1)} – {quantity(current*pageSize+visible.length)}</bdi> من {quantity(shown.length)} حركة</>:'لا توجد نتائج'}</p>
     <div className="movementReportActions">
      <MovementExport key={JSON.stringify(view)} enabled={!!data} render={renderReport} filename={customer?title+'-'+filters.productLabel+'-'+filters.customerLabel:title}/>
     </div>
    </div>
    {!shown.length?<div className="movementEmpty" role="status"><AppIcon name="search"/><b>لا توجد حركات مطابقة لمعايير الكشف</b></div>:
     <div className="mvTable" ref={list} tabIndex={-1} role="region" aria-label="نتائج حركات المواد">
      <div className="mvTableHead"><span>المادة والمخزن</span><span>المستند والطرف</span><span>دخول</span><span>خروج</span><span>الرصيد بعد الحركة</span></div>
      {visible.map(row=><MovementLine key={row.id} row={row}
       onOpen={onOpenMaterial&&catalog.has(String(row.productId))?()=>onOpenMaterial(String(row.productId),{warehouseId:String(row.warehouseId),from:filters.from,to:filters.to}):null}/>)}
     </div>}
    {pages>1&&<nav className="movementPagination" aria-label="صفحات الحركات">
     <button type="button" disabled={!current} onClick={()=>go(current-1)}>السابق</button>
     <span>{current+1} / {pages}</span><button type="button" disabled={current+1>=pages} onClick={()=>go(current+1)}>التالي</button>
    </nav>}
    <p className="mvHint">الرصيد بعد الحركة يخص المادة في مخزنها ويشمل الحركات السابقة. يشمل التصدير جميع صفحات النتائج المطابقة.</p>
   </>}
 </section>;
}
