'use client';
import {useCallback,useEffect,useId,useMemo,useRef,useState} from 'react';
import AppIcon from './app-icons';
import TransferActions from './transfer-changes';
import ReportActions from './report-actions';
import MovementExport from './movement-export';
import {StockReconciliation} from './reconciliation-workspace';
import {inventoryCall,useInventoryRequest,useWarehouseInventory,WarehouseField} from './warehouse-data';
import {filteredStock,quantity,escapeHtml as e,warehouseDate} from './warehouse-utils.mjs';
import {formatWholeDinar} from './money-format.mjs';
import {salesRole,isPriceViewer,fixedSalesRoleLabels} from './sales-roles.mjs';
import {assignedWholesaleList,wholesaleListLabel} from './price-lists.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {visibleBalancePrices} from './inventory-balance-prices.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {a4 as documentA4} from './document-template.mjs';
import {inventoryBalanceDocument,inventoryBalanceView,stockValue,stockMoney,stockUnitPrice,balancePriceSource,stockPriceColumns,stockWarehouseScope} from './inventory-balance-report.mjs';
import {materialQuantity,materialItemTotal} from './material-quantity.mjs';
import './inventory-balance.css';

export const transferStatus=(status,preparedAt)=>status==='cancelled'&&preparedAt?'ملغى قبل الاستلام':({pending:'بانتظار التجهيز',awaiting_receipt:'بانتظار استلام الرئيسي',posted:'تم التجهيز ✓',cancelled:'ملغى قبل التجهيز',reversed:'ملغى ومعكوس'}[status]||status);
const routeAllowed=(inventory,source,destination)=>{if(String(source)===String(destination))return false;const from=inventory.warehouses.find(w=>String(w.id)===String(source)),to=inventory.warehouses.find(w=>String(w.id)===String(destination));return !!from?.active&&!!to?.active&&!!inventory.transferDirections?.[from.primary?'fromPrimary':to.primary?'toPrimary':'other'];};
export function transferDocument(t,priced=false){
 const receiptLine=t.inbound?.responsible?'<div><b>مسؤول الدخول</b> '+e(t.inbound.responsible)+'</div>':'';
 const method=t.inbound||t.directInbound||t.expectsMainReceipt?'<div><b>طريقة الدخول</b> '+(t.directInbound?'دخول مباشر':'بتأكيد مسؤول المخزن')+'</div>':'';
 const meta='<div class="meta"><div><b>وصل نقل</b> #'+e(t.receiptNo)+'</div><div>التاريخ: '+e(warehouseDate(t.date))+'</div><div>المخزن المصدر: '+e(t.fromName)+'</div><div>المخزن المستلم: '+e(t.toName)+'</div><div>المسؤول: '+e(t.actor)+'</div><div>الحالة: '+e(transferStatus(t.status,t.preparedAt))+'</div>'+method+receiptLine+'</div>';
 const table='<table data-pdf-paginate><thead><tr><th>ت</th><th>المادة / البراند</th><th>الكمية</th>'+(priced?'<th>كلفة الوحدة د.ع</th><th>الكلفة د.ع</th>':'')+'</tr></thead><tbody>'+t.items.map((i,n)=>'<tr><td>'+(n+1)+'</td><td>'+e(i.name)+'<br><small>'+e([i.code,i.brand,i.category].filter(Boolean).join(' • '))+'</small></td><td>'+quantity(i.qty)+'</td>'+(priced?'<td>'+formatWholeDinar(i.unitCost)+'</td><td>'+formatWholeDinar(i.unitCost*i.qty)+'</td>':'')+'</tr>').join('')+'</tbody></table>';
 return '<section class="inventoryTransferReport">'+meta+'<div class="documentCounts"><span>عدد المواد: '+quantity(t.items.length)+'</span><span>الكمية الإجمالية: '+materialItemTotal(t.items)+'</span><span>'+ (priced?'الكلف المثبتة · دينار عراقي IQD':'كشف كميات بدون أسعار')+'</span></div>'+(t.preparedBy?'<div class="meta"><div>جهّزها: '+e(t.preparedBy)+'</div><div>تاريخ التجهيز: '+e(warehouseDate(t.preparedAt))+'</div></div>':'')+table+'<p>نقل داخلي بالكلفة المثبّتة عند النقل. لا يغيّر الأرباح أو القاصات.</p>'+(t.note?'<div class="notes"><b>ملاحظات النقل</b><br>'+e(t.note)+'</div>':'')+'</section>';
}
function StockRows({rows,columns,unitOnly=false,onOpenMovement,warehouseId}){
 return <div className="inventoryRows">{rows.length?rows.map(p=><article key={p.id} data-stock-product={p.id}>
  <div className="inventoryMaterial"><b dir="auto">{p.name}</b>
   <small><bdi>{p.code}</bdi>{[p.brand,p.category].filter(Boolean).map((mark,i)=><span key={i}> · {mark}</span>)}</small>
   {onOpenMovement&&<button className="stockOpenMovement" type="button" aria-label={'حركة المادة '+p.name+' '+p.code} onClick={()=>onOpenMovement(p.id,warehouseId)}><AppIcon name="exchange" size={15}/>حركة المادة<AppIcon name="chevron" size={13}/></button>}
  </div>
  <div className="inventoryQty"><small>متاح</small><strong><bdi dir="ltr">{materialQuantity(p.qty)}</bdi></strong>
   {!unitOnly&&Number(p.reservedQty)!==0&&p.reservedQty!=null&&<small className="inventoryReserved">محجوز للنقل <bdi>{materialQuantity(p.reservedQty)}</bdi></small>}</div>
  {columns.length>0&&<div className="inventoryRowPrices">{columns.map(col=>{
   const source=!unitOnly&&balancePriceSource(p,col);
   return <div key={col.key} className={'stockPricePair '+col.key}>
    <div data-stock-unit={col.key}><span>{col.unit}{source&&<small> · {source}</small>}</span>
     <strong><bdi dir="ltr">{stockUnitPrice(p[col.field])}</bdi> د.ع</strong></div>
    {!unitOnly&&<div data-stock-value={col.key}><span>القيمة</span><bdi>{stockMoney(stockValue(p,col.field))}</bdi></div>}
   </div>;
  })}</div>}
 </article>):<p className="inventoryEmpty">لا توجد مواد ضمن البحث في المخزن المحدد.</p>}</div>;
}
function StockMetrics({totals,columns}){
 const fields=[['products','عدد المواد المختلفة','package'],['available','مجموع الكميات المتاحة','warehouse'],['reserved','محجوز لطلبات النقل','exchange']];
 for(const col of columns)fields.push([col.total,col.value+' مع المحجوز','banknote',true]);
 return <dl className="inventoryBalanceMetrics" aria-label="ملخص نتائج المخزون">{fields.map(([key,label,icon,monetary])=><div key={key} data-metric-type={key}>
  <dt><AppIcon name={icon} size={16}/>{label}</dt><dd data-stock-metric={key}><bdi dir="ltr">{monetary?formatWholeDinar(totals[key]):materialQuantity(totals[key])}</bdi>{monetary&&<small> د.ع</small>}</dd>
  {key==='products'&&<small className="stockCountHint">تُحسب المادة مرة واحدة ضمن المخازن المعروضة</small>}
 </div>)}</dl>;
}
function StockScope({scope}){
 if(scope.names.length<2)return <p className="stockScope">{scope.label}</p>;
 const count=scope.label+' ('+materialQuantity(scope.names.length)+')';
 if(scope.names.length<=3)return <p className="stockScope">{count} · {scope.names.join('، ')}</p>;
 return <details className="stockScope"><summary>{count}</summary><ul>{scope.names.map((name,i)=><li key={i}>{name}</li>)}</ul></details>;
}
export default function InventoryWorkspace({profile,a4=documentA4,onChanged,onOpenMovement,initialTransferId=''}){
 const [selectedTab,setTab]=useState(initialTransferId?'transfers':'balances'),[mode,setMode]=useState('total');
 const [query,setQuery]=useState(''),[hideZero,setHideZero]=useState(true);
 const role=salesRole(profile),engineer=profile.user_type==='installer',viewer=engineer||isPriceViewer(profile),balancesOnly=!!role||engineer;
 const [selection,setSelection]=useState(()=>viewer||profile.permissions?.stockViewConfigured===true?stockPricePermissions(profile):{});
 const tab=balancesOnly?'balances':selectedTab;
 const radioName=useId(),split=mode==='warehouses',balances=tab==='balances';
 const permissions=useMemo(()=>stockPricePermissions(profile),[profile]);
 const versionKey=JSON.stringify([profile.id,profile.access_revision,profile.user_type,role,permissions]);
 const viewerChannel=engineer?'installer':viewer?(role==='wholesaleViewer'?assignedWholesaleList(profile.permissions):'retail'):null;
 const inventory=useWarehouseInventory({aggregate:true,byWarehouse:balances&&split,balancePrices:balances,viewerChannel,versionKey});
 const scope=useMemo(()=>stockWarehouseScope(inventory.warehouses,inventory.warehouseId),[inventory.warehouses,inventory.warehouseId]),warehouseName=scope.label;
 const options=stockPriceColumns({prices:permissions}).filter(col=>inventory.pricePermissions?.[col.key]===true);
 const prices=useMemo(()=>visibleBalancePrices(permissions,inventory.pricePermissions,selection),[permissions,inventory.pricePermissions,selection]);
 const columns=stockPriceColumns({prices});
 const view=useMemo(()=>{
  if(!inventory.ready||!balances)return null;
  // Only available quantities are visible to price viewers. A fully
  // reserved product is zero in that view, even in the warehouse detail.
  const visible=rows=>viewer&&hideZero?rows.filter(row=>Number(row.qty)>0):rows;
  return inventoryBalanceView({
   products:visible(inventory.products),warehouses:inventory.warehouses,warehouseBalances:visible(inventory.warehouseBalances),
   warehouseId:inventory.warehouseId,byWarehouse:split,query,hideZero
  });
 },[inventory.ready,inventory.products,inventory.warehouses,inventory.warehouseBalances,inventory.warehouseId,split,balances,viewer,query,hideZero]);
 const renderBalances=useCallback(()=>{
  const doc=inventoryBalanceDocument(view,{warehouseName,warehouseNames:scope.names,byWarehouse:split,prices,hideZero,query});
  return a4(doc.title,doc.body,doc.total,doc.subtitle);
 },[a4,view,warehouseName,scope,split,prices,hideZero,query]);
 function changed(){inventory.refresh();onChanged?.();}
 return <section className="inventoryWorkspace inventoryDashboard" dir="rtl" data-price-viewer={viewer||undefined}>
  <header className="inventoryHeading"><span className="inventoryHeadingIcon"><AppIcon name="warehouse" size={25}/></span>
   <div><h2>{engineer?'المواد المتاحة في مخازني':viewer?(role==='wholesaleViewer'?'المواد وأسعار '+wholesaleListLabel(viewerChannel):'المواد وأسعار المفرد'):'المخزون والمخازن'}</h2><StockScope scope={scope}/></div><button type="button" className="inventoryRefresh" aria-label="تحديث أرصدة المخازن" onClick={inventory.refresh}><AppIcon name="refresh" size={17}/>تحديث</button></header>
  {!balancesOnly&&<nav className="inventoryTabs" aria-label="إدارة المخزون">{[['balances','الأرصدة','stock'],...(inventory.canTransfer?[['new','نقل مواد','exchange']]:[]),['transfers','وصولات النقل','receipt'],...(inventory.canManage?[['manage','إدارة المخازن','warehouse']]:[])].map(([key,label,icon])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}><AppIcon name={icon} size={17}/>{label}</button>)}</nav>}
  {tab==='balances'&&<section className="inventoryBalancePanel" aria-label="أرصدة المواد">
   <div className="inventoryCard inventoryBalanceTools">
    <div className="inventoryFilterPair"><WarehouseField inventory={inventory} allowAll allLabel={inventory.warehouses.length?'جميع المخازن المسموحة ('+materialQuantity(inventory.warehouses.length)+')':'جميع المخازن المسموحة'} label="عرض رصيد المخزن" />
     <label className="inventoryFilterSearch">بحث المواد<span className="inventorySearch"><AppIcon name="search" size={18}/><input type="search" aria-label="بحث أرصدة المخازن" placeholder="اسم المادة أو الكود أو البراند" value={query} onChange={ev=>setQuery(ev.target.value)}/></span></label>
    </div>
    <div className="inventoryPresentationControls">
     <fieldset className="stockModes"><legend>طريقة عرض الأرصدة</legend><div>{[['total','المجموع','grid'],['warehouses','حسب المخزن','warehouse']].map(([key,label,icon])=>
      <label key={key}><input type="radio" name={radioName} value={key} checked={mode===key} onChange={()=>setMode(key)}/><span><AppIcon name={icon} size={16}/>{label}</span></label>)}</div></fieldset>
     <label className="stockHideZero"><input type="checkbox" checked={hideZero} onChange={ev=>setHideZero(ev.target.checked)}/>إخفاء الأرصدة الصفرية</label>
     {options.length>0&&<fieldset className="stockToggles">
      <legend>{engineer?'أسعار المواد المسموحة':viewer?'سعر الوحدة المعروض':'الأسعار المعروضة في الأرصدة والكشف'}</legend>
      <div>{options.map(({key,unit})=><label key={key} className={'stockPriceToggle '+key} data-checked={prices[key]}>
       <input type="checkbox" checked={prices[key]} onChange={ev=>{
        const checked=ev.target.checked;
        setSelection(previous=>({...previous,[key]:checked}));
       }}/><span>{unit}</span>
      </label>)}</div>
     </fieldset>}
    </div>
   </div>
   {view&&<>{!viewer&&<StockMetrics totals={view.totals} columns={columns}/>}
    <section className="inventoryStockList" aria-label={split?'تفصيل الأرصدة حسب المخزن':'مجموع أرصدة المواد'}>
     <div className="inventoryBalanceListHead"><h3>{split?'الأرصدة حسب المخزن':'أرصدة المواد'}</h3><span>{warehouseName}</span></div>
     {split?view.groups.length?view.groups.map(w=><section key={w.id} data-stock-warehouse={w.id} aria-label={w.name} className="inventoryStockGroup">
      <header>
       <div><AppIcon name="warehouse" size={18}/><h4>{w.name}</h4>{w.active===false&&<small>موقوف</small>}</div>
       <small>{materialQuantity(w.rows.length)} مادة
        {!viewer&&<> · <bdi>{materialQuantity(w.available)}</bdi> متاح{columns.map(col=><span key={col.key} className="stockGroupValue">{col.value} <bdi>{stockMoney(w[col.total])}</bdi></span>)}</>}
       </small>
      </header>
      <StockRows onOpenMovement={onOpenMovement} warehouseId={w.id} rows={w.rows} columns={columns} unitOnly={viewer}/>
     </section>):<p className="inventoryEmpty">لا توجد مخازن مسموحة لعرض أرصدتها.</p>:<StockRows onOpenMovement={onOpenMovement} warehouseId={inventory.warehouseId} rows={view.rows} columns={columns} unitOnly={viewer}/>}
    </section></>}
   {inventory.loading&&<p role="status" className="inventoryEmpty">جاري تحميل أرصدة المواد…</p>}
   {!viewer&&<section className="inventoryBalanceExport" aria-label="تصدير أرصدة المخزون"><h3>كشف أرصدة المخزون</h3><MovementExport key={JSON.stringify([versionKey,inventory.warehouseId,split,prices,hideZero,query])} enabled={!!view} render={renderBalances} filename={(split?'أرصدة-حسب-المخزن-':'مجموع-الأرصدة-')+warehouseName}/></section>}
   {!balancesOnly&&inventory.canAdjust&&inventory.warehouseId&&inventory.ready&&<StockReconciliation key={inventory.warehouseId} warehouseId={inventory.warehouseId} products={inventory.products} onChanged={changed}/>}
   {!balancesOnly&&inventory.canAdjust&&!inventory.warehouseId&&<p className="inventoryHint">اختر مخزناً محدداً لإجراء تسوية الجرد عليه.</p>}
  </section>}
  {tab==='new'&&inventory.canTransfer&&<TransferForm onSaved={()=>{changed();setTab('transfers');}}/>}
  {tab==='transfers'&&<TransferHistory initialTransferId={initialTransferId} showCost={inventory.ready&&inventory.showCost&&permissions.cost&&!usesPersonalSalePrices(profile)} a4={a4} onChanged={changed}/>}
  {tab==='manage'&&inventory.canManage&&<WarehouseManagement onChanged={changed}/>}
 </section>;
}
function TransferForm({onSaved}){
 const inventory=useWarehouseInventory(),send=useInventoryRequest(),[dest,setDest]=useState(''),[items,setItems]=useState([]),[query,setQuery]=useState(''),[note,setNote]=useState(''),[directInbound,setDirectInbound]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const source=useRef(''),sending=useRef(false);
 const [retryPayload,setRetryPayload]=useState(null);
 const locked=busy||!!retryPayload;
 useEffect(()=>{if(source.current===inventory.warehouseId)return;source.current=inventory.warehouseId;setItems([]);setQuery('');setDest('');setDirectInbound(false);setError('');},[inventory.warehouseId]);
 const toPrimary=inventory.warehouses.some(w=>String(w.id)===dest && w.primary);
 const sourceOptions=inventory.warehouses.filter(w=>inventory.warehouses.some(d=>routeAllowed(inventory,w.id,d.id)));
 useEffect(()=>{if(inventory.ready&&sourceOptions.length&&!sourceOptions.some(w=>String(w.id)===inventory.warehouseId))inventory.setWarehouse(String(sourceOptions[0].id));},[inventory.ready,inventory.warehouseId,sourceOptions.map(w=>w.id).join(','),inventory.setWarehouse]);
 const options=filteredStock(inventory.products,query,'','',true).filter(p=>!items.some(i=>i.id===p.id));
 const stockById=useMemo(()=>new Map(inventory.products.map(product=>[product.id,product])),[inventory.products]);
 const lines=items.map(item=>({...item,stock:stockById.get(item.id)}));
 async function submit(ev){
  ev.preventDefault();
  if(sending.current)return;
  let payload=retryPayload;
  if(!payload){
   if(!inventory.ready||!dest||!routeAllowed(inventory,inventory.warehouseId,dest)||!lines.length){setError('اختر المخزنين وأضف مواد النقل');return;}
   if(lines.some(({qty,stock})=>!stock||!Number.isFinite(Number(qty))||Number(qty)<=0||Number(qty)>Number(stock.qty))){setError('راجع كميات الطلب حسب المتوفر الآن في مخزن المصدر.');return;}
   payload={fromId:Number(inventory.warehouseId),toId:Number(dest),note,...(toPrimary&&directInbound?{directInbound:true}:{}),items:lines.map(({id,qty,stock})=>({productId:id,qty:Number(qty),revision:Number(stock.stockRevision)}))};
  }
  sending.current=true;setBusy(true);setError('');
  try{await send('transfer',payload);}
  catch(e){
   if(e.code){setRetryPayload(null);setError(e.message||'تعذر إرسال طلب النقل.');}
   else{setRetryPayload(payload);setError('لم يصل تأكيد إرسال الطلب. أعد تأكيد نفس الطلب للتحقق من وصوله.');}
   return;
  }finally{sending.current=false;setBusy(false);}
  setRetryPayload(null);onSaved();
 }
 return <form className="inventoryCard inventoryTransfer" onSubmit={submit}><div className="inventorySectionTitle"><AppIcon name="exchange" size={22}/><h3>نقل بين المخازن</h3></div><div className="inventoryPair"><WarehouseField inventory={{...inventory,warehouses:sourceOptions}} disabled={locked} label="من مخزن"/><label>إلى مخزن<select aria-label="إلى مخزن" required value={dest} disabled={locked} onChange={ev=>{setDest(ev.target.value);setDirectInbound(false);}}><option value="">اختر مخزن الاستلام</option>{inventory.warehouses.filter(w=>routeAllowed(inventory,inventory.warehouseId,w.id)).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label></div>
  {toPrimary&&<label className="transferInboundChoice"><input type="checkbox" checked={directInbound} disabled={locked} onChange={ev=>setDirectInbound(ev.target.checked)}/><span><b>دخول مباشر إلى المخزن الرئيسي</b><small>اختيارك يحمّلك مسؤولية الاستلام بعد تجهيز المصدر.</small></span></label>}
  <p className="inventoryHint">{toPrimary&&!directInbound?'بعد تجهيز مخزن المصدر، يؤكّد مسؤول المخزن الرئيسي الاستلام حتى تدخل الكميات في رصيده.':'تُحجز الكميات في المصدر، وتُضاف إلى مخزن الوجهة عند تأكيد التجهيز.'}</p>
  <label>إضافة مواد<input aria-label="بحث مواد النقل" placeholder="ابحث عن مادة متوفرة…" value={query} disabled={locked||!inventory.ready} onChange={ev=>setQuery(ev.target.value)}/></label>
  <div className="inventoryPickList">{options.slice(0,query?25:8).map(p=><button key={p.id} type="button" disabled={locked||!inventory.ready} onClick={()=>{setItems(v=>v.some(i=>i.id===p.id)?v:[...v,{id:p.id,name:p.name,qty:''}]);setQuery('');}}><span><b>{p.name}</b><small>{p.code} · {p.brand}</small></span><span>{materialQuantity(p.qty)} متاح <AppIcon name="add" size={17}/></span></button>)}{!options.length&&!inventory.loading&&<p>لا توجد مواد أخرى متوفرة في المصدر.</p>}</div>
  {lines.map(i=><div className="inventoryTransferLine" key={i.id}><div><b>{i.name}</b><small>المتوفر: {inventory.ready?materialQuantity(i.stock?.qty??0):'…'}</small>{inventory.ready&&Number(i.qty)>Number(i.stock?.qty??0)&&<small className="workflowError">الكمية المطلوبة تتجاوز المتوفر.</small>}</div><label>الكمية<input aria-label={'كمية نقل '+i.name} required type="number" inputMode="decimal" min="0.001" max={inventory.ready?i.stock?.qty??0:undefined} step="0.001" disabled={locked} value={i.qty} onChange={ev=>setItems(v=>v.map(row=>row.id===i.id?{...row,qty:ev.target.value}:row))}/></label><button type="button" aria-label={'إزالة '+i.name} disabled={locked} onClick={()=>setItems(v=>v.filter(row=>row.id!==i.id))}><AppIcon name="close" size={18}/></button></div>)}
  <label>ملاحظة النقل · اختياري<textarea aria-label="ملاحظة النقل" value={note} maxLength={2000} disabled={locked} onChange={ev=>setNote(ev.target.value)}/></label>{error&&<p role="alert" className="workflowError">{error}</p>}
  <div className="inventoryFormActions"><button type="button" disabled={locked||inventory.loading} onClick={()=>{setError('');inventory.refresh();}}>تحديث الكميات</button><button type="submit" className="inventoryPrimary" disabled={busy||(!retryPayload&&(!inventory.ready||!items.length||!dest))}>{busy?'جاري إرسال الطلب…':retryPayload?'إعادة تأكيد نفس الطلب':'إرسال طلب النقل للتجهيز'}</button></div>
 </form>;
}
function TransferHistory({showCost,a4,onChanged,initialTransferId=''}){
 const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [selected,setSelected]=useState(initialTransferId||null),[busy,setBusy]=useState(false);
 const send=useInventoryRequest();
 const load=useCallback(async()=>{
  setLoading(true);
  try{setRows(await inventoryCall('transfers',initialTransferId?{id:initialTransferId}:{}));setError('');}
  catch(e){setRows([]);setError(e.message||'تعذر تحميل وصولات النقل');}
  finally{setLoading(false);}
 },[initialTransferId]);
 useEffect(()=>{load();},[load]);
 const updated=async text=>{setMessage(text);await load();onChanged?.();};
 return <div className="inventoryCard">
  <div className="inventorySectionTitle"><h3>وصولات النقل</h3>
   <button type="button" className="inventoryRefresh" aria-label="تحديث وصولات النقل" onClick={load} disabled={loading||busy}><AppIcon name="refresh" size={18}/></button>
  </div>
  {error&&<p role="alert" className="workflowError">{error}</p>}
  {message&&<p role="status" className="workflowSuccess">{message}</p>}
  {loading?<p className="inventoryEmpty">جاري التحميل…</p>:rows.map(t=><article className="inventoryTransferReceipt" key={t.id}>
   <button className="inventoryReceiptHead" onClick={()=>setSelected(selected===t.id?null:t.id)} aria-expanded={selected===t.id}>
    <span><b>نقل #{t.receiptNo}</b><small>{t.fromName} ← {t.toName}</small><small>{warehouseDate(t.date)} · {t.actor}</small></span>
    <span className={'inventoryStatus '+t.status}>{transferStatus(t.status,t.preparedAt)}</span>
   </button>
   {selected===t.id&&<div className="inventoryReceiptDetails">
    {(t.directInbound||t.inbound||t.expectsMainReceipt)&&<p>{t.directInbound?'دخول مباشر':'استلام المخزن الرئيسي'}{t.inbound?.responsible&&<> · مسؤول الدخول {t.inbound.responsible}</>}{t.inbound?.at&&<> · {warehouseDate(t.inbound.at)}</>}</p>}
    {t.items.map((i,n)=><div key={n}><b>{i.name}</b><span>{quantity(i.qty)}</span>{showCost&&<small>كلفة مثبتة: {formatWholeDinar(i.unitCost)} د.ع للوحدة</small>}</div>)}
    {t.note&&<p>{t.note}</p>}{t.preparedBy&&<p className="sourceTransferPrepared">✓ جهّزها {t.preparedBy} · {warehouseDate(t.preparedAt)}</p>}
    <TransferActions row={t} working={busy} onUpdated={updated}>
     {t.canPrepare&&<button className="inventoryPrimary sourceTransferConfirm" disabled={busy} onClick={async()=>{
      if(busy||!confirm('تأكيد تجهيز جميع مواد النقل #'+t.receiptNo+'؟'))return;
      setBusy(true);setError('');setMessage('');
      try{
       const data=await send('prepare_transfer',{id:t.id,expectedRevision:t.revision});
       await updated(data.status==='awaiting_receipt'?'تم التجهيز بانتظار استلام المخزن الرئيسي.':'تم تجهيز النقل وتحديث رصيد المخزنين.');
      }catch(e){setError(e.message);}finally{setBusy(false);}
     }}><AppIcon name="check" size={17}/>تأكيد تجهيز النقل</button>}
    </TransferActions>
    <ReportActions showPrint enabled html={a4(t.status==='pending'?'طلب تجهيز نقل مخزني':'وصل نقل بين المخازن',transferDocument(t,showCost),'','وصل نقل #'+t.receiptNo)} filename={'وصل-نقل-'+t.receiptNo}/>
   </div>}
  </article>)}
  {!loading&&!rows.length&&<p className="inventoryEmpty">لا توجد وصولات نقل بعد.</p>}
  <small className="inventoryHint">آخر 200 وصل نقل. كل وصل يحتفظ بكلفته وقت النقل.</small>
 </div>;
}
function WarehouseManagement({onChanged}){
 const [data,setData]=useState(null),[name,setName]=useState(''),[edit,setEdit]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');const send=useInventoryRequest();
 const load=useCallback(async()=>{setData(await inventoryCall('manage'));},[]);
 useEffect(()=>{let live=true;inventoryCall('manage').then(r=>live&&setData(r)).catch(e=>live&&setError(e.message));return()=>{live=false;};},[]);
 async function save(ev){ev.preventDefault();if(busy)return;setBusy(true);setError('');try{await send('warehouse_save',{name,...(edit?{id:edit.id,revision:edit.revision,active:edit.active}:{})});setName('');setEdit(null);await load();onChanged?.();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <><div className="inventoryCard"><h3>المخازن</h3><form className="inventoryNewWarehouse" onSubmit={save}><label>{edit?'تعديل اسم المخزن':'إضافة مخزن جديد'}<input aria-label="اسم المخزن" required maxLength={100} value={name} disabled={busy} onChange={ev=>setName(ev.target.value)}/></label><button className="inventoryPrimary" disabled={busy}>{busy?'جاري الحفظ…':edit?'حفظ الاسم':'إضافة المخزن'}</button>{edit&&<button type="button" onClick={()=>{setEdit(null);setName('');}}>إلغاء</button>}</form>{error&&<p role="alert" className="workflowError">{error}</p>}{data?.warehouses.map(w=><div className="inventoryWarehouseRow" key={w.id}><span><b>{w.name}</b><small>{w.is_primary?'المخزن الأساسي':w.active?'فعال':'موقوف'}</small></span><button type="button" onClick={()=>{setEdit(w);setName(w.name);}}>تعديل</button>{!w.is_primary&&<button type="button" disabled={busy} onClick={async()=>{if(!confirm((w.active?'إيقاف':'تفعيل')+' '+w.name+'؟'))return;setBusy(true);setError('');try{await send('warehouse_save',{id:w.id,revision:w.revision,name:w.name,active:!w.active});await load();onChanged?.();}catch(e){setError(e.message);}finally{setBusy(false);}}}>{w.active?'إيقاف':'تفعيل'}</button>}</div>)}</div><WarehouseAccessManager onChanged={onChanged}/></>;
}
function warehouseUserRole(user){
 if(!user.representative)return user.role==='warehouse'?'مسؤول تجهيز':'مستخدم';
 const role=['wholesale','retail'].includes(user.representative)?user.representative+'Rep':user.representative;
 return fixedSalesRoleLabels[role]||'عرض الأرصدة';
}

export function WarehouseAccessManager({onChanged}){
 const [data,setData]=useState(null),[selected,setSelected]=useState(''),[draft,setDraft]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');const send=useInventoryRequest();
 useEffect(()=>{let live=true;inventoryCall('manage').then(r=>live&&setData(r)).catch(e=>live&&setError(e.message));return()=>{live=false;};},[]);
 function choose(id){setSelected(id);const user=data?.users.find(u=>u.id===id);setDraft(user?{...user,ids:[...user.ids]}:null);setMessage('');setError('');}
 async function reloadAccess(id){
  const fresh=await inventoryCall('manage');
  const account=fresh.users.find(u=>u.id===id);
  setData(fresh);setDraft(account||null);setSelected(account?id:'');
 }
 async function save(ev){
  ev.preventDefault();if(busy||!draft)return;
  setBusy(true);setError('');setMessage('');
  try{
   await send('access_save',{
    userId:draft.id,all:draft.all,ids:draft.ids,revision:draft.revision,accessRevision:draft.accessRevision,
    transferDirections:draft.representative?{fromPrimary:false,toPrimary:false,other:false}:draft.transferDirections
   });
   setMessage(draft.representative?'تم حفظ المخازن المسموحة.':'تم حفظ مخازن المستخدم وصلاحية النقل.');
   onChanged?.();
   try{await reloadAccess(draft.id);}
   catch{setDraft(null);setData(null);setError('تم الحفظ، وتعذّر تحديث القائمة. أعد فتح صلاحيات المخازن.');}
  }catch(e){
   if(e.code==='PT409'){
    try{await reloadAccess(draft.id);setError('تغيّرت صلاحيات الحساب. عُرضت آخر إعدادات محفوظة. راجع التعديل قبل إعادة الحفظ.');}
    catch{setDraft(null);setData(null);setError('تغيّرت الصلاحيات. أعد فتح صلاحيات المخازن.');}
   }else setError(e.message||'تعذر حفظ الصلاحيات');
  }finally{setBusy(false);}
 }
 return <section className="inventoryCard inventoryAccess"><div className="inventorySectionTitle"><AppIcon name="shield" size={21}/><h3>صلاحيات المخازن</h3></div><p className="inventoryHint">الإدارة ترى كل المخازن. حدّد للمستخدم مخزناً أو أكثر، أو كل المخازن الحالية والجديدة.</p><form onSubmit={save}><label>المستخدم<select aria-label="مستخدم صلاحيات المخازن" value={selected} disabled={busy||!data} onChange={ev=>choose(ev.target.value)}><option value="">اختر المستخدم</option>{data?.users.map(u=><option key={u.id} value={u.id}>{u.name} · {warehouseUserRole(u)}</option>)}</select></label>{draft&&<><div className="inventoryAccessScope"><label><input type="radio" name="warehouse-access" checked={draft.all} disabled={busy} onChange={()=>setDraft(d=>({...d,all:true}))}/>جميع المخازن الحالية والمستقبلية</label><label><input type="radio" name="warehouse-access" checked={!draft.all} disabled={busy} onChange={()=>setDraft(d=>({...d,all:false}))}/>مخازن محددة</label></div>{!draft.all&&<div className="inventoryWarehouseChecks">{data.warehouses.filter(w=>w.active).map(w=><label key={w.id}><input type="checkbox" checked={draft.ids.includes(w.id)} disabled={busy} onChange={ev=>setDraft(d=>({...d,ids:ev.target.checked?[...d.ids,w.id]:d.ids.filter(id=>id!==w.id)}))}/>{w.name}</label>)}</div>}{draft.representative?<p className="inventoryHint">تقتصر صلاحية هذا الحساب في المخزون على عرض المواد والأسعار المسموح بها في المخازن المحددة.</p>:<><fieldset className="transferDirectionPermissions"><legend>اتجاهات النقل المسموحة</legend>{[["fromPrimary","من المخزن الرئيسي إلى المخازن الأخرى"],["toPrimary","من المخازن الأخرى إلى المخزن الرئيسي"],["other","بين المخازن الأخرى"]].map(([key,label])=><label className="inventoryTransferPermission" key={key}><input type="checkbox" checked={!!draft.transferDirections?.[key]} disabled={busy} onChange={ev=>setDraft(d=>({...d,transferDirections:{...d.transferDirections,[key]:ev.target.checked}}))}/>{label}</label>)}</fieldset><p className="inventoryHint">اختر مخزن المصدر والوجهة ضمن مخازن المستخدم. صلاحية النقل تفعّل قسم المخزون مع بقاء صلاحيات عرض الأسعار كما هي. مسؤول التجهيز يشاهد الطلبات الخارجة من مخزنه فقط، دون أسعار. المستخدم الإداري يبقى يشاهد وصولاته فقط.</p></>}<button className="inventoryPrimary" disabled={busy}>{busy?'جاري الحفظ…':'حفظ صلاحيات المخازن'}</button></>}{error&&<p role="alert" className="workflowError">{error}</p>}{message&&<p role="status" className="workflowSuccess">{message}</p>}</form></section>;
}
