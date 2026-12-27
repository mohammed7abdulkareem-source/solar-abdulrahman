'use client';
import {useEffect,useState} from 'react';
import {loadCloud} from './supabase';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {a4} from './document-template.mjs';
import PurchasesHub from './purchases-hub';
import CurrencyInvoice from './currency-invoice';
import {openA4,saveA4,shareA4} from './invoice-helpers';
import {PurchaseExport} from './saved-invoice-export';

export function InvoiceBuilder(props){
 const {contact,kind,revision,onChanged}=props;
 const showPurchases=kind==='purchase'&&!props.hideHistory;
 const [items,setItems]=useState([]),[search,setSearch]=useState('');
 const [historyOpen,setHistoryOpen]=useState(false),[result,setResult]=useState(null),[retry,setRetry]=useState(0);
 const auth=salesAuthorizationKey(contact);
 useEffect(()=>{
  if(!historyOpen||!showPurchases)return;
  let current=true;
  loadCloud({scope:'purchases',fresh:true}).then(snapshot=>{
   if(!current||snapshot.authorizationKey!==auth)return;
   const rows=snapshot.tx.filter(row=>row.kind===kind&&(contact.is_admin||row.createdBy===contact.id));
   setResult({rows});
  }).catch(()=>{if(current)setResult({failed:true});});
  return()=>{current=false;};
 },[historyOpen,showPurchases,auth,kind,revision,retry,contact.id,contact.is_admin]);
 const rows=result?.rows||[];
 function renderHistory(begin){
  return <details className="deskHistory" onToggle={event=>{
   const open=event.currentTarget.open;
   setHistoryOpen(open);if(!open)setResult(null);
  }}>
   <summary>الفواتير السابقة {result?.rows&&<span>{rows.length}</span>}</summary>
   {historyOpen&&(result?.failed?<p role="alert">تعذّر فتح الفواتير السابقة. <button type="button" className="uiButton" onClick={()=>{setResult(null);setRetry(n=>n+1);}}>إعادة المحاولة</button></p>
    :!result?<p role="status">جارٍ تحميل الفواتير السابقة…</p>
    :<PurchasesHub embedded profile={contact} history={rows} onEdit={begin} onDelete={props.onDeleteInvoice}
      onRefresh={onChanged} refreshing={props.refreshing} renderExport={row=><PurchaseExport row={row}/>}/>)}
  </details>;
 }
 return <CurrencyInvoice {...props} items={items} setItems={setItems} search={search} setSearch={setSearch}
  a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4} renderHistory={showPurchases?renderHistory:undefined}/>;
}
export function PurchaseCurrencyEditor({contact,row,products,suppliers,onUpdate,onCancel,canEditRate}){
 const [items,setItems]=useState([]),[search,setSearch]=useState('');
 return <CurrencyInvoice contact={contact} kind="purchase" initialInvoice={row} products={products} parties={suppliers} items={items} setItems={setItems} search={search} setSearch={setSearch} history={[row]} onUpdateInvoice={onUpdate} onCancel={onCancel} canEditRate={canEditRate} a4={a4} openA4={openA4} saveA4={saveA4} shareA4={shareA4}/>;
}
