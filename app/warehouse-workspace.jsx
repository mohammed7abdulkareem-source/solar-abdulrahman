'use client';
import PhoneActions from './phone-actions';
import AppIcon from './app-icons';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import WarehouseQueueRow,{QueueStates,QueueToolbar,WarehouseMaterials} from './warehouse-queue-row';
import {beginWarehouseQueueRead} from './warehouse-queue-read.mjs';
import WarehouseReceiptActions from './warehouse-receipt-actions';
import './warehouse-queue.css';
import {useCallback,useEffect,useRef,useState} from 'react';
import {inventoryCall,useWarehouseInventory} from './warehouse-data';
import TransferPreparation from './transfer-preparation';
import InboundReceiving,{useInboundQueue} from './inbound-receiving';
import WarehouseOrderActions from './warehouse-order-actions';
import WarehouseOrderEditor from './warehouse-order-editor';
import WarehousePricing from './warehouse-pricing';
import WarehouseAlerts from './warehouse-alerts';
import './warehouse-desk.css';
import {supabase} from './supabase';
import {downloadPdf} from './pdf-share.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {recordPage} from './record-browser-utils.mjs';
import {quantity,filteredStock,warehouseDate,quantityDocument} from './warehouse-utils.mjs';

function useStock(){const [rows,setRows]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);const refresh=useCallback(async()=>{setLoading(true);const {data,error}=await supabase.rpc('solar_stock_quantities');setError(error?'تعذر تحميل أرصدة المواد. أعد المحاولة.':'');if(!error)setRows(data||[]);setLoading(false)},[]);useEffect(()=>{refresh()},[refresh]);return {rows,error,loading,refresh};}
function DocumentActions({title,html,openA4,shareA4,disabled=false}){const [busy,setBusy]=useState(false),[error,setError]=useState('');async function run(fn){if(busy)return;setBusy(true);setError('');try{await fn()}catch{setError('تعذر تجهيز الملف. حاول مرة أخرى.')}finally{setBusy(false)}}return <><div className="warehouseActions"><button disabled={busy||disabled} onClick={()=>openA4(html())}>معاينة</button><button disabled={busy||disabled} onClick={()=>run(()=>downloadPdf(title,html()))}>{busy?'تجهيز الملف…':'حفظ PDF'}</button><button disabled={busy||disabled} onClick={()=>run(()=>shareA4(title,'',html()))}>مشاركة PDF</button></div>{error&&<p role="alert" className="workflowError">{error}</p>}</>;}

export function InventoryQuantities({a4,openA4,shareA4}){
 const {rows,error,loading,refresh}=useStock(),[query,setQuery]=useState(''),[brand,setBrand]=useState(''),[category,setCategory]=useState(''),[available,setAvailable]=useState(true);
 const shown=filteredStock(rows,query,brand,category,available),total=shown.reduce((sum,p)=>sum+Number(p.qty||0),0);
 const html=()=>a4('أرصدة المواد — بدون أسعار',quantityDocument(shown),'إجمالي الكميات: '+quantity(total),'عدد المواد: '+quantity(shown.length)+' • '+new Date().toLocaleDateString('ar-IQ'));
 return <section className="warehouseWorkspace"><DocumentActions title="أرصدة-المواد" html={html} openA4={openA4} shareA4={shareA4} disabled={loading||!!error}/><div className="card warehouseFilters"><h3>أرصدة المواد الكلية</h3><input aria-label="بحث المادة" value={query} onChange={e=>setQuery(e.target.value)} placeholder="بحث باسم المادة أو الكود…"/><div className="warehousePair"><label>البراند<select value={brand} onChange={e=>setBrand(e.target.value)}><option value="">كل البراندات</option>{[...new Set(rows.map(p=>p.brand).filter(Boolean))].map(b=><option key={b}>{b}</option>)}</select></label><label>الصنف<select value={category} onChange={e=>setCategory(e.target.value)}><option value="">كل الأصناف</option>{[...new Set(rows.map(p=>p.category).filter(Boolean))].map(c=><option key={c}>{c}</option>)}</select></label></div><label className="warehouseCheck"><input type="checkbox" checked={available} onChange={e=>setAvailable(e.target.checked)}/>المتوفر فقط</label><button onClick={refresh} disabled={loading}>تحديث الأرصدة</button></div>{error&&<p role="alert" className="workflowError">{error}</p>}<div className="warehouseSummary"><span>{quantity(shown.length)} مادة</span><b>{quantity(total)} إجمالي الكميات</b></div>{loading?<p className="empty">جاري تحميل الأرصدة…</p>:<div className="warehouseStockList">{shown.map(p=><article className="card warehouseStock" key={p.id}><div><b>{p.name}</b><small>{p.code} • {[p.brand,p.category].filter(Boolean).join(' • ')}</small></div><div><small>الرصيد</small><strong>{quantity(p.qty)}</strong></div></article>)}{!shown.length&&<p className="empty">لا توجد مواد ضمن البحث</p>}</div>}</section>;
}


export default function WarehouseWorkspace(props){
 return <DailyWarehouseWorkspace key={salesAuthorizationKey(props.profile)} {...props}/>;
}
function DailyWarehouseWorkspace({ReplacementWorkspace,profile,a4,openA4,shareA4,onChanged,onBack,selectedInvoice='',onClearSelection,selectedTransfer='',onClearTransfer,selectedInbound=''}){
 // Lists use permitted locations and queue counts. The order editor reads
 // stock for its own warehouse when opened.
 const stock=useWarehouseInventory({aggregate:true,replacementQueue:true,contextOnly:true}),[query,setQuery]=useState(''),[search,setSearch]=useState(selectedInvoice?'@id:'+selectedInvoice:''),[state,setState]=useState(selectedInvoice?'':'pending'),[offset,setOffset]=useState(0),[result,setResult]=useState({rows:[],count:0}),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[editing,setEditing]=useState(null);
 useEffect(()=>{if(selectedInvoice){stock.setWarehouse('');setState('');setQuery('');setSearch('@id:'+selectedInvoice);setOffset(0)}},[selectedInvoice]);
 const canPrepare=profile?.user_type==='warehouse'||profile?.is_admin;
 const inboundQueue=useInboundQueue(canPrepare);
 const [pane,setPane]=useState(selectedInbound?'inbound':selectedTransfer?'transfers':'invoices');
 const [replacementRefresh,setReplacementRefresh]=useState(0);
 const [transferRefresh,setTransferRefresh]=useState(0);
 const queueSeeded=useRef(!!selectedInbound||!!selectedTransfer||!!selectedInvoice),actionLock=useRef(false);
 const [loadedScope,setLoadedScope]=useState(null);
 const scope=JSON.stringify([stock.warehouseId,search,state,offset]);
 useEffect(()=>{if(selectedInbound){queueSeeded.current=true;setPane('inbound');}},[selectedInbound]);
 useEffect(()=>{if(selectedTransfer){queueSeeded.current=true;setPane('transfers');}},[selectedTransfer]);
 useEffect(()=>{if(selectedInvoice){queueSeeded.current=true;setPane('invoices');}},[selectedInvoice]);
 useEffect(()=>{
  if(queueSeeded.current||!stock.ready||loadedScope!==scope||error)return;
  queueSeeded.current=true;
  if(canPrepare&&stock.pendingTransferCount>0&&result.statusCounts?.pending===0)setPane('transfers');
 },[stock.ready,stock.pendingTransferCount,loadedScope,scope,error,canPrepare,result.statusCounts]);
 function choosePane(value){queueSeeded.current=true;setPane(value);}
 useEffect(()=>{
  const update=()=>stock.refresh();
  window.addEventListener('solar-warehouse-queue-changed',update);
  return ()=>window.removeEventListener('solar-warehouse-queue-changed',update);
 },[stock.refresh]);
 const loadId=useRef(0),readSlot=useRef(null);
 const load=useCallback(async({background=false}={})=>{
  const request=beginWarehouseQueueRead(readSlot,{background});
  if(!request)return;
  const id=++loadId.current;setLoading(true);
  try{
   const data=await inventoryCall('orders',{warehouseId:stock.warehouseId?Number(stock.warehouseId):null,search,state,offset},null,request.signal);
   if(id!==loadId.current)return;
   if(!Array.isArray(data?.rows))throw new Error('تعذّر قراءة قائمة التجهيز.');
   const page=recordPage(offset,data.count);
   if(page.offset<offset){setOffset(page.offset);return;}
   setError('');setResult(data);setLoadedScope(scope);
  }catch{if(id===loadId.current){setError('تعذر تحميل فواتير التجهيز. أعد المحاولة.');setLoadedScope(null);}}
  finally{request.finish();if(id===loadId.current)setLoading(false);}
 },[search,state,offset,stock.warehouseId,scope]);
 useEffect(()=>{setOffset(0)},[stock.warehouseId]);
 useEffect(()=>{
  if(pane!=='invoices')return;
  load();
  const refresh=()=>{if(document.visibilityState==='visible'&&!actionLock.current)load({background:true});};
  window.addEventListener('solar-notification',refresh);window.addEventListener('focus',refresh);
  const timer=setInterval(refresh,10000);
  return()=>{++loadId.current;readSlot.current?.abort();window.removeEventListener('solar-notification',refresh);window.removeEventListener('focus',refresh);clearInterval(timer);};
 },[load,pane]);
 async function action(row,action,lines=null,note=row.note||'',requestId=null){
  if(actionLock.current)return;
  actionLock.current=true;setBusy(true);setMessage('');setError('');
  try{
   const {error}=action==='cancel'
    ? await supabase.rpc('solar_warehouse_cancel_sale',{invoice_id:row.id,expected_token:row.token,reason:note,request_id:requestId})
    : await supabase.rpc('solar_warehouse_action',{invoice_id:row.id,expected_token:row.token,action,lines,note});
   if(error)throw error;
   if(action==='cancel'){
    // Discard the old receipt even if the follow-up refresh loses connectivity.
    setLoadedScope(null);
    setResult({rows:[],count:0});
    window.dispatchEvent(new Event('solar-warehouse-changed'));
   }
   setMessage(action==='cancel'?'أُلغي الوصل رقم '+row.receiptNo+' وعادت الكميات إلى المخزن.':action==='ready'?'تم التجهيز وإشعار صاحب الفاتورة.':action==='save'?(row.kind==='sale'&&lines?.some(i=>i.lineId==null)?'تم إرسال جميع فقرات التعديل للإدارة لتسعير المواد الجديدة.':'تم حفظ المواد وتصحيح الرصيد وإشعار صاحب الفاتورة.'):'أعيدت الفاتورة لقائمة التجهيز.');
   setEditing(null);
   await Promise.allSettled([load(),stock.refresh(),Promise.resolve().then(onChanged)]);
   return {ok:true};
  }catch(e){const message=e.message||'تعذر تنفيذ العملية';if(action!=='cancel')setError(message);return {ok:false,error:message,stale:e.code==='PT409'};}
  finally{actionLock.current=false;setBusy(false);}
 }
 const showRows=loadedScope===scope, rows=showRows?result.rows:[];
 function chooseState(value){
  setState(value);setOffset(0);setEditing(null);
  if(selectedInvoice){setSearch('');setQuery('');onClearSelection?.();}
 }
 function reviewFirst(row){
  const card=document.getElementById('warehouse-order-'+row.id);
  const list=card?.querySelector('.warehousePickList');if(list)list.open=true;
  card?.focus({preventScroll:true});card?.scrollIntoView({block:'start',behavior:'smooth'});
 }
 const first=rows.find(row=>row.status==='pending'&&!row.pricingPending);
 const refresh=()=>{
  if(pane==='inbound')void inboundQueue.refresh();
  else if(pane==='replacements')setReplacementRefresh(value=>value+1);
  else if(pane==='transfers'&&canPrepare)setTransferRefresh(value=>value+1);
  else void load();
  stock.refresh();
 };
 return <section className="dailyWarehouse" aria-label="تجهيز المخزن" data-testid="warehouse-daily-queue">
  <header className="warehouseDayHead">
   <button className="warehouseQueueBack" type="button" onClick={onBack} aria-label="الرجوع إلى الشاشة السابقة" title="رجوع"><AppIcon name="arrow" size={20}/></button>
   <div className="warehouseDeskTitle"><h1 aria-label="قائمة تجهيز المخزن">تجهيز المخزن</h1>
    <small>{new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',weekday:'long',day:'numeric',month:'long'}).format(new Date())}</small>
   </div>
   <button type="button" className="warehouseDayRefresh" disabled={busy||(pane==='invoices'&&loading)} aria-label="تحديث قائمة التجهيز" onClick={refresh}><AppIcon name="refresh" size={18}/><span>تحديث</span></button>
   {profile?.user_type==='warehouse'&&<WarehouseAlerts userId={profile.id} warehouses={stock.warehouses}/>}
  </header>
  {canPrepare&&<nav className={inboundQueue.canReview?"warehouseWorkTabs withInbound":"warehouseWorkTabs"} aria-label="نوع تجهيز المخزن">
   {[
    ['invoices','receipt','فواتير البيع',!search&&showRows?result.statusCounts?.pending:null],
    ['transfers','truck','طلبات النقل',stock.pendingTransferCount],
    ...(ReplacementWorkspace?[['replacements','replacements','فواتير الاستبدال',Number(stock.replacementQueue?.pending||0)+Number(stock.replacementQueue?.awaiting||0)]]:[]),
    ...(inboundQueue.canReview?[['inbound','warehouse','استلام المواد',inboundQueue.count]]:[])
   ].map(([id,icon,text,count])=><button key={id} type="button" aria-pressed={pane===id}
    aria-label={id==='transfers'?'طلبات نقل المخازن':text} onClick={()=>choosePane(id)}>
     <span className="warehouseTabIcon"><AppIcon name={icon} size={19}/>
      {Number(count)>0&&<b title="بانتظار المراجعة">{quantity(count)}</b>}
     </span>
     <span>{text}</span>
   </button>)}
  </nav>}
  {canPrepare&&pane!=='inbound'&&inboundQueue.error&&<p className="workflowError" role="alert">{inboundQueue.error} <button type="button" onClick={()=>inboundQueue.refresh()}>إعادة المحاولة</button></p>}
  {pane==='replacements'&&canPrepare&&ReplacementWorkspace?
   <ReplacementWorkspace profile={profile} embedded onChanged={onChanged} refreshKey={replacementRefresh}/>:
   pane==='inbound'?<InboundReceiving queue={inboundQueue} selected={selectedInbound} onReceived={()=>{stock.refresh();setTransferRefresh(r=>r+1);onChanged?.();}}/>:pane==='transfers' &&canPrepare?<TransferPreparation inventory={stock} a4={a4} refreshVersion={transferRefresh} selectedTransfer={selectedTransfer} onClearSelection={onClearTransfer} onChanged={()=>{stock.refresh();inboundQueue.refresh();onChanged?.();}}/>:
  <section className="warehouseWorkspace warehouseDailyOrders">
   <QueueToolbar inventory={stock} query={query} onQuery={setQuery} filtered={!!search||!!selectedInvoice} loading={loading}
    onReset={()=>{setQuery('');setSearch('');setState('pending');setOffset(0);onClearSelection?.();}}
    onSubmit={event=>{
     event.preventDefault();const term=normalizeSearch(query).replace(/^#/,'');
     if(offset===0&&term===search)load();else{setOffset(0);setSearch(term);}
     if(selectedInvoice)onClearSelection?.();
    }}>
    <QueueStates label="قوائم التجهيز" choices={[['pending','بانتظار التجهيز','الانتظار'],['ready','تم التجهيز','المجهّزة'],['','كل الفواتير','الكل']]}
     counts={showRows?result.statusCounts:null} value={state} onChange={chooseState}/>
   </QueueToolbar>
   {message&&<p role="status" className="workflowSuccess">{message}</p>}
   {error&&<p role="alert" className="workflowError">{error}</p>}
   {showRows&&rows.length>0&&<div className="warehouseListHead">
    <h2>{search?'نتائج البحث':'وصولات البيع'}</h2>
    {first&&state==='pending'&&<button type="button" onClick={()=>reviewFirst(first)}>مراجعة وصل <bdi>#{first.receiptNo}</bdi><AppIcon name="eye" size={16}/></button>}
   </div>}
   {loading&&!showRows&&<p role="status" className="empty">جاري تحميل الفواتير…</p>}
   {rows.map(row=>{
    const ready=row.status==='ready', pricing=!!row.pricingPending;
    const selected=String(row.id)===String(selectedInvoice);
    return <WarehouseQueueRow key={row.id} id={'warehouse-order-'+row.id} className="warehouseOrder" detailsClass="warehousePickList" selected={selected}
     state={ready?'ready':pricing?'pricing':'pending'} status={ready?'تم التجهيز':pricing?'بانتظار التسعير':'بانتظار التجهيز'}
     label={'تفاصيل وصل #'+row.receiptNo} identity={<>وصل <bdi>#{row.receiptNo}</bdi><span className="warehouseKind">{row.kind==='system'?'منظومة':'جملة'}</span></>}
     title={<>
      <bdi>{row.party||'زبون نقدي'}</bdi>
      {canPrepare&&row.creatorName&&<small className="warehouseOrderCreator">
       <AppIcon name="user" size={14}/><span>أنشأه <bdi>{row.creatorName}</bdi></span>
      </small>}
     </>}
     context={<><span title="مخزن التجهيز"><AppIcon name="warehouse" size={14}/>{row.warehouseName||'مخزن غير محدد'}</span><span><AppIcon name="calendar" size={14}/>{warehouseDate(row.date)}</span></>}
     items={row.items} quantityLabel={ready?'المجهّز':'المطلوب'} quantityTestId={ready?'warehouse-prepared-quantity':'warehouse-required-quantity'}>
     {()=><>{editing?.id!==row.id&&<>
      <WarehouseMaterials items={row.items}/>
      {(row.phone||row.address)&&<div className="warehouseContact"><PhoneActions phone={row.phone} label={row.party||'الزبون'}/>
       {row.address&&<span>{row.address}</span>}</div>}
      {pricing&&<p className="warehousePricingBadge">تعديلات المواد بانتظار تسعير الإدارة</p>}
      {row.preparedBy&&<p className="warehousePreparedBy"><AppIcon name="check" size={16}/>جهّز الوصل {row.preparedBy} · {warehouseDate(row.preparedAt)}</p>}
      {row.note&&<p className="warehouseNote"><b>ملاحظة</b> {row.note}</p>}
     </>}
     {editing?.id===row.id?<WarehouseOrderEditor key={editing.token} row={editing} onReload={async signal=>{
      const fresh=await inventoryCall('orders',{warehouseId:editing.warehouseId,search:'@id:'+editing.id,state:''},null,signal);
      if(signal.aborted)return;
      const latest=fresh.rows?.find(item=>String(item.id)===String(editing.id));
      // A late response must never replace a different editor or reopen a cancelled one.
      setEditing(current=>current===editing?(latest?.canEdit?latest:null):current);
      if(!latest?.canEdit){
       await load();setMessage('لم يعد الوصل متاحاً للتعديل. تم تحديث القائمة.');return;
      }
      setResult(current=>({...current,rows:current.rows.map(item=>String(item.id)===String(latest.id)?latest:item)}));
     }} onSave={(lines,note)=>action(editing,'save',lines,note)} onCancel={()=>setEditing(null)} busy={busy}/>:
     <WarehouseOrderActions row={row} busy={busy} canCancel={canPrepare} onEdit={()=>setEditing(row)}
      onReady={()=>action(row,'ready')} onReopen={()=>action(row,'reopen')}
      onVoid={(reason,requestId)=>action(row,'cancel',null,reason,requestId)} onReload={load}/>}
     {editing?.id!==row.id&&<WarehouseReceiptActions row={row} a4={a4}/>}
     </>}
    </WarehouseQueueRow>;
   })}
   {showRows&&!loading&&!rows.length&&<section className="warehouseEmpty"><AppIcon name={search?"search":"package"} size={26}/><p>{search?'لا توجد فواتير مطابقة للبحث.':state==='pending'?'لا توجد فواتير بانتظار التجهيز.':state==='ready'?'لا توجد فواتير مجهّزة.':'لا توجد فواتير تجهيز.'}</p>
    {state==='pending'&&Number(result.statusCounts?.ready)>0&&<button type="button" onClick={()=>chooseState('ready')}>عرض {quantity(result.statusCounts.ready)} فاتورة مجهّزة</button>}</section>}
   {showRows&&(result.count>30||offset>0)&&<div className="archivePagination"><button disabled={offset===0||loading} onClick={()=>setOffset(Math.max(0,offset-30))}>السابق</button><span>{Math.floor(offset/30)+1} / {Math.max(1,Math.ceil(result.count/30))}</span><button disabled={offset+30>=result.count||loading} onClick={()=>setOffset(offset+30)}>التالي</button></div>}
  </section>}
  {profile?.id&&profile.user_type!=='warehouse'&&<WarehouseAlerts userId={profile.id} warehouses={stock.warehouses}/>}
  {pane==='invoices'&&<WarehousePricing profile={profile} onChanged={()=>{load();stock.refresh();onChanged?.();}}/>}
 </section>;
}
