'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import WarehouseQueueRow from './warehouse-queue-row';
import {warehouseDate} from './warehouse-utils.mjs';
import {materialQuantity} from './material-quantity.mjs';

async function inbound(action,params={},signal){
 const request=supabase.rpc('solar_inbound_receipts',{action,...params});
 const {data,error}=await (signal?request.abortSignal(signal):request);
 if(error)throw error;
 return data;
}

export function useInboundQueue(enabled){
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const active=useRef(null);
 const refresh=useCallback(async({background=false}={})=>{
  if(!enabled||background&&active.current)return;
  active.current?.abort();
  const controller=new AbortController();active.current=controller;
  setLoading(true);
  try{
   const result=await inbound('list',{},controller.signal);
   if(controller.signal.aborted)return;
   if(typeof result?.canReview!=='boolean'||!Array.isArray(result.rows))throw new Error();
   setData(result);setError('');
  }catch{
   if(!controller.signal.aborted){setData(null);setError('تعذّر تحميل وصولات الاستلام. أعد المحاولة.');}
  }finally{if(active.current===controller){active.current=null;setLoading(false);}}
 },[enabled]);
 useEffect(()=>{
  if(!enabled)return;
  void refresh();
  const check=()=>{if(document.visibilityState==='visible')void refresh({background:true});};
  const timer=setInterval(check,15000);
  window.addEventListener('solar-notification',check);window.addEventListener('focus',check);
  return()=>{clearInterval(timer);window.removeEventListener('solar-notification',check);window.removeEventListener('focus',check);active.current?.abort();active.current=null;};
 },[enabled,refresh]);
 return {rows:data?.rows||[],canReview:data?.canReview,count:data?.pendingCount??data?.rows?.length??0,loading,error,refresh};
}

export default function InboundReceiving({queue,selected,onReceived}){
 const {rows,canReview,count,loading,error,refresh}=queue;
 const [busy,setBusy]=useState(''),[message,setMessage]=useState(''),[failure,setFailure]=useState(''),[selectedStatus,setSelectedStatus]=useState('');
 const locked=useRef(false),live=useRef(true);
 const selectedPending=rows.some(row=>row.id===selected);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{
  setSelectedStatus('');
  if(!selected||!canReview)return;
  if(selectedPending){
   const el=document.getElementById('inbound-receipt-'+selected);
   el?.scrollIntoView({block:'nearest'});return;
  }
  const controller=new AbortController();
  inbound('get',{receipt_id:selected},controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   const r=result?.receipt;
   if(r?.status==='accepted')setSelectedStatus('وصل #'+r.receiptNo+' مستلم'+(r.responsibleName?' من '+r.responsibleName:'')+'.');
   else setSelectedStatus('هذا الوصل خارج قائمة الاستلام الحالية.');
  }).catch(()=>{if(!controller.signal.aborted)setSelectedStatus('هذا الوصل خارج قائمة الاستلام الحالية.');});
  return()=>controller.abort();
 },[canReview,selected,selectedPending]);
 async function accept(row){
  if(locked.current||!row.canAccept)return;
  if(!window.confirm('هل استلمت جميع المواد والكميات المعروضة في الوصل #'+row.receiptNo+'؟'))return;
  locked.current=true;setBusy(row.id);setFailure('');setMessage('');
  try{
   const result=await inbound('accept',{receipt_id:row.id,expected_revision:row.revision});
   if(!live.current)return;
   if(result?.receipt?.id!==row.id||result?.receipt?.status!=='accepted')throw new Error('لم يصل تأكيد الاستلام.');
   setMessage('تم تأكيد استلام الوصل #'+row.receiptNo+' وإضافة مواده إلى رصيد المخزن الرئيسي.');
   window.dispatchEvent(new Event('solar-inbound-receipt-changed'));
   window.dispatchEvent(new Event('solar-warehouse-changed'));
   onReceived?.();
  }catch(e){
   if(live.current)setFailure(e.code==='PT409'?'تغيّر الوصل. راجع المواد والكميات المحدّثة قبل التأكيد.':e.code==='42501'?'انتهت صلاحية تأكيد هذا الوصل.':'تعذّر التحقق من الاستلام. راجع حالة الوصل ثم أعد المحاولة إذا بقي بانتظار الاستلام.');
  }finally{
   if(live.current){await refresh();if(live.current)setBusy('');}
   locked.current=false;
  }
 }
 return <section className="warehouseWorkspace warehouseDailyOrders" aria-label="استلام المخزن الرئيسي">
  <div className="warehouseListHead"><h2>استلام مواد المخزن الرئيسي</h2>{canReview&&<span>{count} بانتظار الاستلام</span>}</div>
  {message&&<p role="status" className="successMsg">{message}</p>}
  {failure&&<p role="alert" className="workflowError">{failure}</p>}
  {selectedStatus&&!message&&<p role="status">{selectedStatus}</p>}
  {error&&<p role="alert" className="workflowError">{error} <button type="button" onClick={()=>refresh()}>إعادة المحاولة</button></p>}
  {loading&&canReview==null&&!error&&<p className="empty" role="status">جاري تحميل وصولات الاستلام…</p>}
  {canReview===false&&<p className="empty">تأكيد الاستلام متاح لمسؤول المخزن الرئيسي.</p>}
  {canReview&&!rows.length&&<p className="empty">لا توجد وصولات بانتظار استلام المخزن الرئيسي.</p>}
  {canReview&&rows.map(row=><WarehouseQueueRow key={row.id} id={'inbound-receipt-'+row.id} selected={row.id===selected}
   className="warehouseOrder" detailsClass="warehousePickList" state="pending" status="بانتظار الاستلام"
   label={'مراجعة وصل #'+row.receiptNo} identity={<>{row.sourceType==='transfer'?'نقل مخزني':'شراء'} · وصل <bdi>#{row.receiptNo}</bdi></>}
   title={row.warehouseName} context={<><span>أرسله {row.issuerName}</span><span><AppIcon name="calendar" size={14}/>{warehouseDate(row.createdAt)}</span></>}
   items={row.items} quantityLabel="الكمية">
   {()=><><div className="warehouseRowItems"><header className="warehouseMaterialsHeading"><h3>المواد الواردة</h3><span>الكمية</span></header>
    {row.items.map((item,i)=><div className="warehouseOrderLine" key={item.id+'-'+i}><span><b dir="auto">{item.name}</b>{item.code&&<small>كود <bdi>{item.code}</bdi></small>}</span><strong dir="ltr">{materialQuantity(item.qty)}</strong></div>)}</div>
    {row.canAccept&&<div className="warehouseActions warehousePrepareActions"><button type="button" className="warehouseConfirmReady" disabled={!!busy} onClick={()=>accept(row)}>{busy===row.id?'جاري تأكيد الاستلام…':'تأكيد استلام المواد'}</button></div>}
   </>}
  </WarehouseQueueRow>)}
 </section>;
}
