'use client';
import WarehouseBadge,{useWarehouseStatuses} from './warehouse-badge';
import {purchaseInboundText} from './purchase-inbound.mjs';
import SalePreparation from './sale-preparation';
import WarrantyManage from './warranty-manage';
import {useEffect,useState} from 'react';
import {loadCloud} from './supabase';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {canDeletePurchase,canDeleteSale} from './access-utils.mjs';
import PartySearch from './party-search';
import MenuSymbol from './app-icons';
import {a4} from './document-template.mjs';
import {formatMoney,purchaseDisplayTotal,currencyUnit} from './money-format.mjs';
import {salesDocument} from './sales-document.mjs';
import {receiptNumber,matchesReceipt,supplierDocument} from './supplier-utils.mjs';
import PurchasesHub from './purchases-hub';
import CurrencyInvoice from './currency-invoice';
import {fmt,rawMoney,moneyValue,openA4,saveA4,shareA4} from './invoice-helpers';
import {PurchaseExport,SavedInvoiceExport} from './saved-invoice-export';

export function InvoiceBuilder(props){
 const {contact,kind,revision,onChanged,hideHistory}=props;
 const [items,setItems]=useState([]),[search,setSearch]=useState('');
 const [historyOpen,setHistoryOpen]=useState(false),[result,setResult]=useState(null),[retry,setRetry]=useState(0);
 const auth=salesAuthorizationKey(contact);
 useEffect(()=>{
  if(!historyOpen||hideHistory)return;
  let current=true;
  loadCloud({scope:kind==='purchase'?'purchases':'wholesale',fresh:true}).then(snapshot=>{
   if(!current||snapshot.authorizationKey!==auth)return;
   const rows=snapshot.tx.filter(row=>row.kind===kind&&(contact.is_admin||row.createdBy===contact.id));
   setResult({rows,products:snapshot.products});
  }).catch(()=>{if(current)setResult({failed:true});});
  return()=>{current=false;};
 },[historyOpen,hideHistory,auth,kind,revision,retry,contact.id,contact.is_admin]);
 const rows=result?.rows||[];
 const statuses=useWarehouseStatuses(historyOpen&&kind==='sale'?rows:[],onChanged);
 function renderHistory(begin){
  return <details className="deskHistory" onToggle={event=>{
   const open=event.currentTarget.open;
   setHistoryOpen(open);if(!open)setResult(null);
  }}>
   <summary>الفواتير السابقة {result?.rows&&<span>{rows.length}</span>}</summary>
   {historyOpen&&(result?.failed?<p role="alert">تعذّر فتح الفواتير السابقة. <button type="button" className="uiButton" onClick={()=>{setResult(null);setRetry(n=>n+1);}}>إعادة المحاولة</button></p>
    :!result?<p role="status">جارٍ تحميل الفواتير السابقة…</p>
    :kind==='purchase'?<PurchasesHub embedded profile={contact} history={rows} onEdit={begin} onDelete={props.onDeleteInvoice}
      onRefresh={onChanged} refreshing={props.refreshing} renderExport={row=><PurchaseExport row={row}/>}/>
    :<InvoiceHistory profile={contact} onWarrantyChanged={onChanged} onBeginEdit={begin} canDelete={props.canDeleteSales}
      kind={kind} history={rows.map(t=>({...t,warehouseStatus:statuses[t.id]||t.warehouseStatus}))}
      products={result.products} parties={props.parties} onDelete={props.onDeleteInvoice} onUpdate={props.onUpdateInvoice}/>)}
  </details>;
 }
 return <CurrencyInvoice {...props} items={items} setItems={setItems} search={search} setSearch={setSearch}
  a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} renderHistory={hideHistory?undefined:renderHistory}/>;
}
export function InvoiceHistory({profile,onWarrantyChanged,onBeginEdit,initialEdit=false,canDelete=false,kind,history,products,parties,onDelete,onUpdate}){
 const [editing,setEditing]=useState(initialEdit?history[0]?.id:null),[draft,setDraft]=useState(initialEdit?{...history[0],items:(history[0]?.items||[]).map(x=>({...x}))}:null),[query,setQuery]=useState(''),[saving,setSaving]=useState(false);
 const filtered=history.filter(t=>matchesReceipt(t,query));
 const begin=t=>{if(onBeginEdit){onBeginEdit(t);return;}setEditing(t.id);setDraft({...t,items:(t.items||[]).map(x=>({...x})),expenses:t.expenses||'',notes:t.notes||''})};
 const changeItem=(id,k,v)=>setDraft({...draft,items:draft.items.map(x=>x.id===id?{...x,[k]:v===''?'':+v}:x)});
 const saveEdit=async()=>{if(saving)return;setSaving(true);try{const subtotal=draft.items.reduce((a,x)=>a+(+x.qty||0)*(+x.price||0),0);if(await onUpdate(history.find(x=>x.id===editing),{...draft,subtotal,total:subtotal+(+draft.expenses||0)})){setEditing(null);setDraft(null)}}finally{setSaving(false)}};
 const savedDoc=(t,priced=true)=>{const d=kind==='purchase'?supplierDocument(t):salesDocument({...t,party_name:t.party,created_at:t.date,items:(t.items||[]).map(i=>({...i,product_name:i.name,brand_name:i.brand}))},priced);return a4(d.title,d.body,d.total,d.subtitle)};

 return <div className="history"><h3>الفواتير السابقة</h3><input className="receiptSearch" value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث برقم الوصل أو الاسم…" aria-label="بحث الفواتير السابقة"/>{filtered.length===0?<div className="empty">لا توجد فواتير محفوظة</div>:filtered.slice().reverse().map((t,i)=><div className="historyItem" key={t.id}>{editing===t.id?<div className="editInvoice"><b>تعديل فاتورة {kind==='sale'?'بيع':'شراء'} #{receiptNumber(t)}</b><PartySearch rows={parties} value={draft.party||''} onChange={party=>setDraft({...draft,party})}/>{draft.items.map(x=><div className="editInvoiceLine" key={x.id}><b>{x.name}</b><label>العدد<input inputMode="decimal" value={x.qty} onChange={e=>changeItem(x.id,"qty",e.target.value.replace(/,/g,""))}/></label><label>السعر<input inputMode="numeric" value={x.price===""?"":fmt(x.price)} onChange={e=>changeItem(x.id,"price",e.target.value.replace(/,/g,""))}/></label><button className="dangerMini" onClick={()=>setDraft({...draft,items:draft.items.filter(y=>y.id!==x.id)})}>حذف المادة</button></div>)}<select value="" onChange={e=>{const p=products.find(x=>String(x.id)===e.target.value);if(p&&!draft.items.some(x=>x.id===p.id))setDraft({...draft,items:[...draft.items,{...p,qty:1,price:kind==='purchase'?p.cost:p.saleIqd}]})}}><option value="">+ إضافة مادة</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><input inputMode="numeric" placeholder="المصاريف الإضافية" value={moneyValue(draft.expenses)} onChange={e=>setDraft({...draft,expenses:rawMoney(e.target.value)})}/><textarea placeholder="ملاحظات" value={draft.notes||''} onChange={e=>setDraft({...draft,notes:e.target.value})}/><div className="editActions"><button disabled={saving} onClick={saveEdit}>{saving?'جاري الحفظ…':'حفظ التعديل'}</button><button className="secondary" disabled={saving} onClick={()=>{setEditing(null);setDraft(null)}}>إلغاء</button></div></div>:<><details><summary className="deskSavedSummary"><span className="deskSavedIdentity">{kind==='sale'&&<WarehouseBadge status={t.warehouseStatus} compact/>}{kind==='purchase'&&purchaseInboundText(t.inboundReceipt)&&<small>{purchaseInboundText(t.inboundReceipt)}</small>}{t.warehouseName&&<span className="deskSavedWarehouseName"><MenuSymbol name="warehouse" size={15}/>{kind==='purchase'?'مخزن الاستلام: ':'مخزن التجهيز: '}{t.warehouseName}</span>}<b>{kind==='purchase'?'فاتورة شراء رقم':'فاتورة بيع رقم'} <bdi>{receiptNumber(t)}</bdi></b><span>{kind==='purchase'?'المجهّز: ':'العميل: '}{t.party||(kind==='purchase'?'غير محدد':'نقدي')}</span></span><time>{new Date(t.date).toLocaleDateString('ar-IQ')}</time><strong>{kind==='purchase'&&t.personalCostHidden?'الكلفة محجوبة':<>{formatMoney(purchaseDisplayTotal(t).value,purchaseDisplayTotal(t).currency)} {currencyUnit(purchaseDisplayTotal(t).currency)}{t.sourceCurrency==='USD'&&<small className="historyMeta">كلفة المخزون: {fmt(t.total)} د.ع</small>}</>}</strong></summary><div className="historyBody"><div>{t.party||'نقدي'}</div>{(t.items||[]).map((x,k)=><div className="historyLine" key={k}><span>{x.name}<small className="historyMeta">{x.brand||""}{x.brand&&x.category?" • ":""}{x.category||""}</small></span>{kind==='purchase'&&t.personalCostHidden?<span>{fmt(x.qty)}</span>:<><span>{fmt(x.qty)} × {formatMoney(kind==='purchase'?x.sourcePrice??x.price:x.price,t.sourceCurrency)}</span><b>{formatMoney((+x.qty||0)*Number(kind==='purchase'?x.sourcePrice??x.price:x.price),t.sourceCurrency)} {currencyUnit(t.sourceCurrency)}</b></>}</div>)}</div></details>{kind==='sale'&&<SalePreparation invoice={t} profile={profile} onPrepared={()=>{if(onWarrantyChanged)void Promise.resolve().then(onWarrantyChanged).catch(()=>{});}}/>}<div className="savedInvoiceActions">{kind==='sale'&&<WarrantyManage invoiceId={t.id} onChanged={onWarrantyChanged}/>}<SavedInvoiceExport loading={t.inboundReceipt?.status==='loading'} html={savedDoc(t,true)} name={'وصل-'+receiptNumber(t)}/>{kind==="sale"&&<button onClick={()=>openA4(savedDoc(t,false))}>نسخة مخزنية</button>}{!(kind==='purchase'&&t.personalCostHidden)&&<button onClick={()=>begin(t)}>تعديل</button>}{(kind==='purchase'?canDelete&&canDeletePurchase(profile,t):canDeleteSale(profile,t.createdBy,kind,t))&&<button className="dangerMini" onClick={()=>onDelete(t)}>حذف</button>}</div></>}</div>)}</div>
}
export function PurchaseCurrencyEditor({contact,row,products,suppliers,onUpdate,onCancel,canEditRate}){
 const [items,setItems]=useState([]),[search,setSearch]=useState('');
 return <CurrencyInvoice contact={contact} kind="purchase" initialInvoice={row} products={products} parties={suppliers} items={items} setItems={setItems} search={search} setSearch={setSearch} history={[row]} onUpdateInvoice={onUpdate} onCancel={onCancel} canEditRate={canEditRate} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>;
}
