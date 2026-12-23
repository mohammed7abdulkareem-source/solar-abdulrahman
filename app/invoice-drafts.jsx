'use client';

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {draftEvent,draftInput,draftKey,readDraft,writeDraft,rebuildDraft,hasDraftInput,clearPostedDraft} from './invoice-draft-store.mjs';
import AppIcon from './app-icons';
import './invoice-drafts.css';

const titles={purchase:'فاتورة شراء',sale:'فاتورة جملة',system:'فاتورة منظومة'};
const stamp=new Intl.DateTimeFormat('ar-IQ',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Baghdad'});
const storageError='تعذّر حفظ المسودة على هذا الجهاز. لا تغادر الصفحة قبل حفظ الفاتورة.';
const conflict='تغيّرت المسودة في نافذة أخرى. راجعها قبل متابعة العمل.';
function initial(profile,kind,enabled){
 if(!enabled||typeof window==='undefined')return {};
 try{return {pending:readDraft(profile,kind)};}catch{return {error:storageError};}
}

// Only unposted invoices are drafts. The server-side request id remains the
// authority for an invoice whose save response was interrupted.
export function useInvoiceDraft({profile,kind,enabled=true,fields,items,inventory,parties,installers,onRestore,onReset}){
 const [{pending,error,restored},setState]=useState(()=>initial(profile,kind,enabled));
 const [loading,setLoading]=useState(false),[stored,setStored]=useState(false);
 const [offline,setOffline]=useState(()=>typeof navigator!=='undefined'&&navigator.onLine===false);
 const job=useRef({id:pending?.id,queued:null,last:'',timer:0});
 const key=draftKey(profile.id,kind);
 const data=draftInput(kind,fields,items);
 const encoded=JSON.stringify(data);
 const handlers=useRef({});
 const active=enabled&&!pending;
 const flush=()=>{
  const work=job.current;
  clearTimeout(work.timer);
  if(!work.queued)return work.id;
  const change=work.queued;
  try{
   work.id=writeDraft(profile,kind,change.data,work.id);
   work.last=change.encoded;work.queued=null;
   setStored(!!work.id);
   setState(old=>old.error?{...old,error:''}:old);
   return work.id;
  }catch(e){
   setState(old=>({...old,error:e.message==='conflict'?conflict:storageError}));
   return null;
  }
 };
 useLayoutEffect(()=>{
  handlers.current={flush,onReset,onRestore};
  if(!active)return;
  const work=job.current;
  if(work.last===encoded){work.queued=null;clearTimeout(work.timer);return;}
  if(!work.id&&!hasDraftInput(data)){work.queued=null;clearTimeout(work.timer);return;}
  if(work.queued?.encoded===encoded)return;
  work.queued={data,encoded};clearTimeout(work.timer);work.timer=setTimeout(flush,240);
 });
 useLayoutEffect(()=>{
  const commit=()=>handlers.current.flush();
  const disconnect=()=>{commit();setOffline(true);};
  const reconnect=()=>{setOffline(false);inventory.refresh();};
  const acknowledged=event=>{
   const work=job.current;
   if(event.detail?.key!==key||!work.id||work.id!==event.detail.id)return;
   work.id=null;work.last='';setStored(false);
   // Retain any newer unsent input if a prior confirmation arrives late.
   if(work.queued){commit();return;}
   setState({});setLoading(false);
   handlers.current.onReset?.();
  };
  window.addEventListener('pagehide',commit);
  document.addEventListener('visibilitychange',commit);
  window.addEventListener('offline',disconnect);
  window.addEventListener('online',reconnect);
  window.addEventListener(draftEvent,acknowledged);
  return ()=>{
   commit();
   window.removeEventListener('pagehide',commit);
   document.removeEventListener('visibilitychange',commit);
   window.removeEventListener('offline',disconnect);
   window.removeEventListener('online',reconnect);
   window.removeEventListener(draftEvent,acknowledged);
  };
 },[key,inventory.refresh]);
 const savedWarehouse=pending&&inventory.warehouses.find(w=>w.active&&String(w.id)===pending.data.warehouseId);
 const unavailable=pending?.data.warehouseId&&inventory.ready&&!savedWarehouse;
 const restore=()=>{
  if(savedWarehouse)inventory.setWarehouse(String(savedWarehouse.id));
  setLoading(true);
 };
 useEffect(()=>{
  if(!pending||!loading)return;
  if(inventory.error){setLoading(false);return;}
  if(!inventory.ready||savedWarehouse&&inventory.warehouseId!==String(savedWarehouse.id))return;
  // Another window may have submitted, discarded or edited this revision
  // while this tab was waiting for the warehouse to load.
  const current=initial(profile,kind,enabled);
  if(current.pending?.id!==pending.id){
   job.current.id=current.pending?.id;
   setState({...current,error:current.error||conflict});
   setLoading(false);return;
  }
  const rebuilt=rebuildDraft(pending.data,{products:inventory.products,parties,installers});
  if(unavailable)rebuilt.missing.push('المخزن السابق');
  if(rebuilt.missing.length&&!confirm('لم تعد بعض البيانات متاحة ('+rebuilt.missing.join('، ')+'). هل تريد استعادة المتاح فقط ومراجعته قبل الحفظ؟')){
   setLoading(false);return;
  }
  const source=unavailable?{...pending.data,directInbound:false,directPreparation:false}:pending.data;
  handlers.current.onRestore(source,rebuilt);
  job.current.last=JSON.stringify(pending.data);
  setLoading(false);setStored(true);setState({restored:true});
 },[pending,loading,inventory.ready,inventory.error,inventory.warehouseId,inventory.products,savedWarehouse,unavailable,parties,installers,profile,kind,enabled]);
 const discard=()=>{
  if(!confirm('حذف المسودة المحفوظة على هذا الجهاز وبدء فاتورة جديدة؟'))return;
  try{
   writeDraft(profile,kind,draftInput(kind,{},[]),pending.id);
   job.current.id=null;setState({});
  }catch{setState(old=>({...old,error:conflict}));}
 };
 const prepare=()=>{
  const id=flush();
  // A successful submission will clear exactly this local revision.
  return id||undefined;
 };
 const complete=id=>clearPostedDraft(profile.id,kind,id);
 const account=parties.find(row=>String(row.id)===pending?.data.partyId);
 const panel=enabled&&(pending?<section className="draftRecovery" aria-label="استعادة المسودة">
   <span><AppIcon name="receipt" size={22}/>مسودة {titles[kind]}</span>
   <h2>{account?.name||'فاتورة غير مكتملة'}</h2>
   <p><b>عدد المواد {pending.data.items.length}</b> · آخر حفظ على الجهاز {stamp.format(new Date(pending.at))}</p>
   <p>راجع الكميات والأسعار بعد الاستعادة. لن تُرسل الفاتورة تلقائياً.</p>
   {unavailable&&<p role="alert">المخزن السابق غير متاح. راجع المخزن الجديد قبل اعتماد الفاتورة.</p>}
   {error&&<p role="alert">{error}</p>}
   {inventory.error&&<p role="alert">تعذّر تحديث رصيد المخزن. <button type="button" onClick={inventory.refresh}>إعادة المحاولة</button></p>}
   <div>
    <button type="button" className="primary" disabled={!inventory.ready||loading||offline} onClick={restore}>{loading?'جارٍ التحقق…':'استعادة المسودة'}</button>
    <button type="button" disabled={loading} onClick={discard}>بدء فاتورة جديدة</button>
   </div>
  </section>:error||offline||stored?<div className="draftIndicator" data-state={error?'error':offline?'offline':'saved'} role="status">
   <AppIcon name={error||offline?'info':'check'} size={16}/>
   <span>{error||(offline?'انقطع الاتصال. '+(stored?'المسودة محفوظة على هذا الجهاز. ':'')+'انتظر عودة الاتصال لاعتماد الفاتورة.':
    restored?'استُعيدت المسودة. راجع المخزن والأسعار قبل الحفظ.':'مسودة محفوظة على هذا الجهاز')}</span>
  </div>:null);
 return {pending:enabled&&!!pending,panel,offline,prepare,complete};
}
