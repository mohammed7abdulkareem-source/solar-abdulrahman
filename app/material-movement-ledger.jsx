'use client';
import {Fragment,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {inventoryCall} from './warehouse-data';
import AppIcon from './app-icons';
import MovementExport from './movement-export';
import {materialDifference} from './material-quantity.mjs';
import {movementPeriod as range} from './movement-report-model.mjs';
import MaterialMovementPicker from './material-movement-picker';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {ledgerTypes,filterMaterialRows,materialMovementDocument,materialPrice,movementTime,materialReportPeriod,materialReportMatchesSelection,materialMovementPresentation,materialVisibleTotals,materialSignedQuantity,materialLastVisibleBalances,materialQuantity as quantity} from './material-movement-utils.mjs';
import {escapeHtml} from './document-format.mjs';

const empty={productId:'',warehouseId:'',from:'',to:'',withPrices:false};
const periods=[['today','اليوم'],['week','٧ أيام'],['month','هذا الشهر'],['all','كل الفترات']];
function totalsText(n){return (Number(n)>0?'+':'')+quantity(n);}
function LedgerFigures({totals,filtered}){
 const net=materialDifference(totals.in,totals.out);
 return <div className="mlFigures" aria-label={filtered?'مجاميع النتائج الظاهرة':'مجاميع الفترة'}>
  <div className="mlIn"><span>الداخل</span><bdi>{quantity(totals.in)}</bdi></div>
  <div className="mlOut"><span>الخارج</span><bdi>{quantity(totals.out)}</bdi></div>
  <div><span>صافي الحركة</span><bdi>{totalsText(net)}</bdi></div>
 </div>;
}
export default function MaterialMovementLedger({inventory,profile,a4,initial}){
 const starting=initial?.productId?{...empty,productId:initial.productId,warehouseId:initial.warehouseId||'',from:initial.from||'',to:initial.to||''}:empty;
 const [type,setType]=useState('all'),[preset,setPreset]=useState(starting.from||starting.to?'':'all');
 const tableRef=useRef(null);

 const [draft,setDraft]=useState(starting),[applied,setApplied]=useState(starting),[search,setSearch]=useState(''),[loaded,setLoaded]=useState(null),[error,setError]=useState(null),[refresh,setRefresh]=useState(0),[direction,setDirection]=useState('all'),[query,setQuery]=useState(''),[page,setPage]=useState(0),[expandedRow,setExpandedRow]=useState(null);
 const formRef=useRef(null),summaryRef=useRef(null),focusTransition=useRef(false);
 const authorizationKey=salesAuthorizationKey(profile),key=JSON.stringify([authorizationKey,applied]),data=applied.productId&&draft.productId&&loaded?.key===key&&loaded.refresh===refresh?loaded.data:null,failed=error?.key===key&&error.refresh===refresh?error.message:'',loading=!!applied.productId&&!data&&!failed;
 const canPrice=profile&&!['warehouse','installer'].includes(profile.user_type)&&(profile.is_admin||['sale','system','purchase','salesHistory'].some(k=>profile.permissions?.[k]===true));
 useEffect(()=>{
  setError(null);
  if(!applied.productId)return;
  const controller=new AbortController();
  const filters={...applied,withPrices:!!canPrice&&applied.withPrices};
  inventoryCall('material_report',{...filters,productId:Number(filters.productId),warehouseId:filters.warehouseId?Number(filters.warehouseId):null},null,controller.signal)
   .then(result=>{
    if(controller.signal.aborted)return;
    if(!materialReportMatchesSelection(result,filters))throw new Error('تغيّر نطاق الكشف. أعد اختيار المادة وتحديث حركتها.');
    setLoaded({key,refresh,data:result});
   }).catch(err=>{if(!controller.signal.aborted)setError({key,refresh,message:err.message||'تعذر تحميل حركة المادة. أعد المحاولة.'});});
  return ()=>controller.abort();
 },[key,applied,refresh,canPrice]);
 const rows=useMemo(()=>filterMaterialRows(data?.rows||[],direction,query,type),[data,direction,query,type]);
 const [newest,setNewest]=useState(false);
 const ordered=useMemo(()=>newest?[...rows].reverse():rows,[newest,rows]);
 const pages=Math.max(1,Math.ceil(rows.length/30)),currentPage=Math.min(page,pages-1),visible=ordered.slice(currentPage*30,currentPage*30+30);
 const totals=useMemo(()=>materialVisibleTotals(rows),[rows]);
 const lastBalances=useMemo(()=>materialLastVisibleBalances(rows),[rows]);
 const renderReport=useCallback(()=>a4('كشف حركة مادة',materialMovementDocument(data,rows,{direction,query,type,newest}),'الرصيد المتاح حاليًا '+quantity(data.currentQty),escapeHtml(data.product.name)),[a4,data,rows,direction,query,type,newest]);
 const filtered=direction!=='all'||type!=='all'||!!query.trim();
 function resetFilters(){setPage(0);setQuery('');setDirection('all');setType('all');setExpandedRow(null);}
 function goToPage(index){
  setPage(index);setExpandedRow(null);
  tableRef.current?.scrollIntoView({block:'start'});
  tableRef.current?.focus({preventScroll:true});
 }
 const invalid=!!(draft.from&&draft.to&&draft.from>draft.to);
 const showingReport=!!applied.productId;
 const product=data?.product||inventory.products.find(item=>String(item.id)===applied.productId);
 const warehouseName=applied.warehouseId?data?.warehouses?.[0]?.name||inventory.warehouses.find(item=>String(item.id)===applied.warehouseId)?.name:'جميع المخازن المسموحة';
 useEffect(()=>{
  if(!focusTransition.current)return;
  focusTransition.current=false;
  (showingReport?summaryRef:formRef).current?.focus();
 },[showingReport]);
 function clearSelection(value=''){setSearch(value);setDraft(filters=>({...filters,productId:''}));setApplied(filters=>({...filters,productId:''}));setLoaded(null);setError(null);setQuery('');setPage(0);setExpandedRow(null);}
 function apply(filters){
  if(invalid||!filters.productId||!inventory.ready)return;
  focusTransition.current=true;
  setApplied({...filters,withPrices:!!canPrice&&filters.withPrices});setRefresh(n=>n+1);
  resetFilters();
 }
 function choose(product){
  if(!inventory.ready)return;
  const filters={...draft,productId:String(product.id)};
  setDraft(filters);setSearch('');apply(filters);
 }
 function editCriteria(){focusTransition.current=true;setApplied(empty);setLoaded(null);setError(null);}
 function change(k,v){if(k==='from'||k==='to')setPreset('');setDraft(x=>({...x,[k]:v}));}
 return <section className="mlWorkspace mlCompactWorkspace" aria-label="كشف حركة مادة مفصل">
  {!showingReport?<form className="mlFilters movementReportCriteria" aria-label="معايير كشف المادة" ref={formRef} tabIndex={-1} onSubmit={e=>{e.preventDefault();apply(draft);}}>
   <MaterialMovementPicker warehouseId={draft.warehouseId} products={inventory.products} selectedId={draft.productId} query={search} onQuery={clearSelection} onSelect={choose} onClear={()=>clearSelection()} loading={inventory.loading}/>
   <div className="mlPeriods" role="group" aria-label="فترة حركة المادة">{periods.map(([key,label])=>
    <button key={key} type="button" aria-pressed={preset===key} onClick={()=>{setPreset(key);setDraft(old=>({...old,...range(key)}));}}>{label}</button>)}</div>
   <div className="mlFilterGrid"><label>المخزن<select aria-label="مخزن كشف المادة" value={draft.warehouseId} onChange={e=>change('warehouseId',e.target.value)}><option value="">جميع المخازن المسموحة</option>{inventory.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>من تاريخ<input aria-label="بداية حركة المادة" type="date" value={draft.from} max={draft.to||undefined} onChange={e=>change('from',e.target.value)}/></label><label>إلى تاريخ<input aria-label="نهاية حركة المادة" type="date" value={draft.to} min={draft.from||undefined} onChange={e=>change('to',e.target.value)}/></label></div>
   <div className="mlFilterFooter">{canPrice?<label className="mlPriceSwitch"><input type="checkbox" checked={draft.withPrices} onChange={e=>change('withPrices',e.target.checked)}/>عرض الأسعار المثبتة بالمستند</label>:<span className="mlHint">كشف كميات بدون أسعار · حسب صلاحياتك</span>}<button type="submit" className="mlPrimary" disabled={!draft.productId||invalid||!inventory.ready}><AppIcon name="search" size={17}/>عرض حركة المادة</button></div>
   {invalid&&<p role="alert" className="mlError">اختر فترة صحيحة.</p>}{inventory.error&&<p role="alert" className="mlError">{inventory.error} <button type="button" onClick={inventory.refresh}>إعادة المحاولة</button></p>}
  </form>:<div className="movementReportResults mlReportResults">
   <header className="mlCompactProduct movementReportSummary" ref={summaryRef} tabIndex={-1}>
    <div className="mlSelectedSummary"><h2 dir="auto">{product?.name||'المادة المحددة'}</h2><p dir="auto">{[product?.brand,product?.category,product?.code&&'كود '+product.code].filter(Boolean).join(' · ')}</p>
     <small>{[warehouseName,materialReportPeriod(applied.from,applied.to),applied.withPrices&&canPrice?'بالأسعار · IQD':'بدون أسعار'].filter(Boolean).join(' · ')}</small></div>
    {data&&<div className="mlCurrentMetric"><small>المتاح حاليًا</small><strong data-testid="material-current-qty"><bdi>{quantity(data.currentQty)}</bdi></strong></div>}
    <div className="mlSummaryActions"><button type="button" className="mlRefresh" disabled={loading} onClick={()=>{setExpandedRow(null);setRefresh(v=>v+1);}}><AppIcon name="refresh" size={16}/>تحديث</button>
    <button type="button" className="movementReportEdit" onClick={editCriteria}><AppIcon name="edit" size={16}/>تعديل معايير الكشف</button></div>
   </header>
   {failed?<div className="mlError" role="alert">{failed}<button type="button" onClick={()=>setRefresh(n=>n+1)}>إعادة المحاولة</button></div>:loading?<div role="status" className="mlEmpty">جاري تحميل حركة المادة…</div>:data&&<>
   <section className="mlTableSection" aria-label="حركات المادة" ref={tableRef} tabIndex={-1}>
    <div className="mlSummaryIntro"><strong>{filtered?'مجاميع النتائج المصفّاة':'مجاميع الفترة'}</strong><small>{quantity(rows.length)} حركة {filtered?'من '+quantity(data.rows.length):''}</small></div>
    <LedgerFigures totals={totals} filtered={filtered}/>
    {data.scope==='own'&&<p className="mlHint">الحركات تخصّ وصولاتك فقط. رصيد المخزن يشمل حركات باقي المستخدمين.</p>}
    {(totals.reservedOut>0||totals.reservationReleased>0)&&<p className="mlReservationSummary">ضمن النتائج <b>حجز للنقل <bdi>{quantity(totals.reservedOut)}</bdi></b> · <b>إلغاء حجز <bdi>{quantity(totals.reservationReleased)}</bdi></b></p>}
    <div className="mlResultTools"><div className="mlDirection" role="group" aria-label="اتجاه حركة المادة">{[['all','الكل'],['in','دخول'],['out','خروج']].map(([k,v])=><button type="button" key={k} aria-pressed={direction===k} onClick={()=>{setDirection(k);setPage(0);setExpandedRow(null);}}>{v}</button>)}</div>
     <select className="mlQuickFilter" aria-label="نوع حركة المادة" value={type} onChange={e=>{setType(e.target.value);setPage(0);setExpandedRow(null);}}>
      {ledgerTypes.map(([key,label])=><option key={key} value={key}>{label}</option>)}
     </select><input aria-label="بحث تفاصيل حركة المادة" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setExpandedRow(null);}} placeholder="وصل، عميل، مورد أو بيان…"/></div>
    <div className="mlTableCaption"><button className="mlOrder" type="button" aria-label="ترتيب الحركات" aria-pressed={newest} onClick={()=>{setNewest(v=>!v);setPage(0);setExpandedRow(null);}}><AppIcon name="exchange" size={16}/>{newest?'الأحدث أولاً':'الأقدم أولاً'}</button><span>توقيت بغداد</span>
     {filtered&&<button type="button" onClick={resetFilters} className="mlResetFilters">مسح التصفية</button>}
    </div>
    <div className="mlCompactTableScroll" role="region" aria-label="جدول حركة المادة" tabIndex={0}>
     <table className={'mlCompactTable'+(data.withPrices?' withPrices':'')} data-testid="material-movement-table">
      <caption>حركة {data.product.name} · الرصيد بعد كل حركة يخص المخزن المذكور في صفها</caption>
      <colgroup><col className="mlColDate"/><col className="mlColType"/><col className="mlColQuantity"/>{data.withPrices&&<col className="mlColPrice"/>}<col className="mlColParty"/><col className="mlColReceipt"/><col className="mlColBalance"/></colgroup>
      <thead><tr><th scope="col">التاريخ</th><th scope="col">نوع الحركة</th><th scope="col">الكمية</th>{data.withPrices&&<th scope="col">سعر الوحدة</th>}<th scope="col">المورّد / العميل</th><th scope="col">رقم الوصل</th><th scope="col" className="mlBalanceColumn">الرصيد بعد الحركة</th></tr></thead>
      <tbody>{visible.map(r=>{const presentation=materialMovementPresentation(r),signed=materialSignedQuantity(r),price=data.withPrices?materialPrice(r):null,expanded=expandedRow===r.id,time=movementTime(r.date),detailsId='material-movement-detail-'+encodeURIComponent(String(r.id));return <Fragment key={r.id}>
       <tr className={'mlCompactRow '+signed.direction+(presentation.isReservation?' reservation':'')} data-movement-id={r.id}>
        <td className="mlCellDate"><time>{time.split(',')[0]}</time><small>{time.split(',').slice(1).join(',').trim()}</small></td>
        <td className="mlCellType"><button type="button" className="mlRowDetailButton" aria-label={'تفاصيل الحركة '+(r.receiptNo??r.id)} aria-expanded={expanded} aria-controls={detailsId} onClick={()=>setExpandedRow(expanded?null:r.id)}><span>{presentation.label}</span><AppIcon name="chevron" size={13}/></button></td>
        <td className={'mlSignedQuantity '+signed.direction} data-testid="material-row-quantity"><bdi>{signed.text}</bdi></td>
        {price&&<td className="mlCellPrice" data-testid="material-row-price"><span className="mlMobileLabel">سعر الوحدة</span><bdi>{price.unit}</bdi></td>}
        <td className="mlCellParty"><span dir="auto">{presentation.party}</span><small><AppIcon name="warehouse" size={11}/>{r.warehouseName}</small></td>
        <td className="mlCellReceipt"><span className="mlMobileLabel">وصل </span><bdi>{r.receiptNo??'—'}</bdi></td>
        <td className="mlBalanceColumn mlCellBalance"><span className="mlMobileLabel">الرصيد بعد الحركة</span><bdi data-testid="material-row-balance" data-balance={r.balance}>{quantity(r.balance)}</bdi></td>
       </tr>
       {expanded&&<tr className="mlExpandedRow" data-movement-detail={r.id} id={detailsId}><td colSpan={data.withPrices?7:6}><div className="mlExpandedContent">
        <div><span>{presentation.partyLabel}</span><b dir="auto">{presentation.party}</b></div><div><span>المخزن</span><b>{r.warehouseName}</b></div>
        <div><span>الرصيد قبل الحركة</span><bdi>{quantity(materialDifference(r.balance,materialDifference(r.inQty??0,r.outQty??0)))}</bdi></div><div><span>المستخدم</span><b>{r.createdByName||'غير مسجل'}</b></div>
        {presentation.preparationApplicable&&<><div><span>{presentation.preparerLabel}</span><b>{r.preparedByName||'لم يُسجّل تجهيز'}</b></div><div><span>حالة التجهيز</span><b>{presentation.preparationLabel}</b></div>{r.preparedAt&&<div><span>وقت التجهيز</span><b>{movementTime(r.preparedAt)}</b></div>}</>}
        {presentation.receiving?<div><span>استلام المواد</span><b>{presentation.receiving}</b></div>:r.executedByName&&r.executedByName!==r.createdByName&&<div><span>منفّذ الحركة</span><b>{r.executedByName}</b></div>}{price&&<div><span>{price.label}</span><b>مبلغ الفقرة: {price.total}</b></div>}
        {presentation.stockNote&&<p className="mlExpandedStockNote">{presentation.stockNote}</p>}{r.note&&<p><b>البيان: </b>{r.note}</p>}
       </div></td></tr>}
      </Fragment>;})}{!visible.length&&<tr><td className="mlTableEmpty" colSpan={data.withPrices?7:6}>لا توجد حركة مطابقة ضمن الفترة والبحث.</td></tr>}</tbody>
      <tfoot><tr><th scope="row" colSpan={2}>إجمالي كل نتائج الكشف</th><td className="mlTableTotals"><span className="in"><bdi>{totals.in?'+':''}{quantity(totals.in)}</bdi></span><span className="out"><bdi>{totals.out?'−':''}{quantity(totals.out)}</bdi></span></td><td colSpan={data.withPrices?3:2}>الدخول والخروج · جميع الصفحات</td><td className="mlBalanceColumn mlBalanceFootnote">لكل مخزن رصيده</td></tr></tfoot>
     </table>
    </div>
    {lastBalances.length>0&&<div className="mlLastBalances" data-testid="material-last-balances"><span>الرصيد بعد آخر حركة في نتائج الكشف <small>· جميع الصفحات</small></span><div>{lastBalances.map(w=><span key={w.warehouseId??w.warehouseName} data-last-warehouse={w.warehouseId??w.warehouseName} data-testid="material-last-balance" data-warehouse-id={w.warehouseId??undefined} data-balance={w.balance}><small>{w.warehouseName}</small><bdi>{quantity(w.balance)}</bdi></span>)}</div></div>}
    <p className="mlTableNote">اضغط على نوع الحركة لمعرفة الرصيد السابق ومسؤول التجهيز. كل رصيد يخصّ المخزن المذكور في حركته.</p>
    {pages>1&&<nav className="mlPagination" aria-label="صفحات كشف المادة"><button disabled={!currentPage} onClick={()=>goToPage(currentPage-1)}>السابق</button><span>{currentPage+1} / {pages}</span><button disabled={currentPage+1>=pages} onClick={()=>goToPage(currentPage+1)}>التالي</button></nav>}
   </section>
   <MovementExport key={JSON.stringify([key,refresh,direction,type,query,newest])} enabled={!!data} filename={'حركة-مادة-'+data.product.code+(data.withPrices?'-بالأسعار':'-بدون-أسعار')}
    render={renderReport}/>
   <details className="mlSupplement"><summary><AppIcon name="warehouse" size={17}/><span>ملخص المخازن وتوضيح الأرصدة</span><small>{quantity(data.warehouses.length)} مخزن</small></summary><div className="mlSupplementBody">
    <p className="mlHint">لكل مخزن رصيد مستقل. يعرض الملخص الفترة المحددة قبل تصفية النتائج. المتاح الحالي يشمل الحركات اللاحقة للفترة.</p>
    <div className="mlWarehouseGrid">{data.warehouses.map(w=><article key={w.id}><h3><AppIcon name="package" size={17}/>{w.name}</h3><div><span>الرصيد قبل أول حركة<b>{w.beforeFirst==null?'—':quantity(w.beforeFirst)}</b></span><span className="mlPeriodIn">الدخول خلال الفترة<b>{quantity(w.inQty)}</b></span><span className="mlPeriodOut">الخروج خلال الفترة<b>{quantity(w.outQty)}</b></span><span>الرصيد بعد آخر حركة<b>{w.afterLast==null?'—':quantity(w.afterLast)}</b></span><span className="mlCurrentStock">المتاح حاليًا<b>{quantity(w.currentQty)}</b></span></div></article>)}</div>
    <p className="mlHint">{data.withPrices?'الأسعار بالدينار كما ثُبّتت في المستند. سعر مادة المنظومة لا يُخمّن من السعر الإجمالي.':'الكشف الحالي بدون أسعار.'} ملف PDF يشمل جميع نتائج البحث. حجز النقل يقلّل المتاح من المصدر. يظهر دخول المخزن الرئيسي عند تأكيد الاستلام أو تسجيل دخول مباشر.</p>
   </div></details>
  </>}</div>}
 </section>;
}
