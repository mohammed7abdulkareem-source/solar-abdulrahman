'use client';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {supabase} from './supabase';
import {saveRequest} from './save-request.mjs';
import {dateKey,money} from './supplier-utils.mjs';
import './profit-handoff.css';

const pageSize=8;
const states={pending:'بانتظار الموافقة',accepted:'تم التحويل',declined:'مرفوض',cancelled:'أُلغي الطلب',expired:'انتهت صلاحية الطلب'};
const notices={pending:'أُرسل الطلب إلى المستلم وبانتظار موافقته.',accepted:'تم تحويل ربح المنظومة إلى المستلم.',declined:'تم رفض الطلب. بقي الربح عند صاحبه.',cancelled:'تم إلغاء الطلب.',expired:'انتهت صلاحية الطلب بعد تغيّر حالة الوصل. راجع كشف الأرباح.'};
const eventName='solar-profit-handoff-change';
const attemptKey=uid=>'solar-profit-handoff-attempt:'+uid;

function useRead(action,payload,revision,enabled=true){
 const key=JSON.stringify(payload),[result,setResult]=useState(null);
 useEffect(()=>{
  if(!enabled)return;
  const controller=new AbortController();
  async function load(){
   try{
    const {data,error}=await supabase.rpc('solar_profit_handoff',{action,payload:JSON.parse(key)}).abortSignal(controller.signal);
    if(error)throw error;
    if(!Array.isArray(data?.rows))throw new Error('تعذّر قراءة بيانات التحويل.');
    if(!controller.signal.aborted)setResult({key,revision,data});
   }catch(err){if(!controller.signal.aborted)setResult({key,revision,error:err.message||'تعذّر الاتصال. أعد المحاولة.'});}
  }
  void load();
  return ()=>controller.abort();
 },[action,key,revision,enabled]);
 if(!enabled || result?.key!==key)return {loading:enabled};
 return result;
}
function Amount({value}){return <span className={Number(value)<0?'handoffMoney handoffLoss':'handoffMoney'}><bdi dir="ltr">{money(value)}</bdi> <small>د.ع</small></span>;}
function ReadNotice({read,onRetry}){
 if(read?.error)return <p className="handoffReadError" role="alert">{read.error} <button type="button" onClick={onRetry}>إعادة المحاولة</button></p>;
 if(read?.loading)return <p className="handoffStatus" role="status">جاري التحميل…</p>;
 return null;
}
function Pagination({result,offset,setOffset,disabled}){
 if(!result||(!offset&&!result.hasMore))return null;
 return <div className="handoffPagination">
  <button type="button" disabled={disabled||offset===0} onClick={()=>setOffset(Math.max(0,offset-pageSize))}>السابق</button>
  <small>{offset+1} – {offset+result.rows.length} من {result.total}</small>
  <button type="button" disabled={disabled||!result.hasMore} onClick={()=>setOffset(offset+pageSize)}>التالي</button>
 </div>;
}
function invoiceName(row){return row.receiptNo!=null?'وصل منظومة #'+row.receiptNo:'ربح منظومة';}

function RequestForm({initialInvoice,revision,onSubmit,locked,onRetry}){
 const [selected,setSelected]=useState(initialInvoice||null),[search,setSearch]=useState(''),[term,setTerm]=useState(''),[offset,setOffset]=useState(0);
 const [recipient,setRecipient]=useState(''),[note,setNote]=useState('');
 useEffect(()=>{const timer=setTimeout(()=>{setTerm(search.trim());setOffset(0);},200);return ()=>clearTimeout(timer);},[search]);
 const systems=useRead('systems',selected?{invoiceId:selected}:{search:term,offset,limit:pageSize},revision);
 const recipients=useRead('recipients',{},revision,selected!=null);
 const row=selected!=null?systems.data?.rows[0]:null;
 const target=recipients.data?.rows.find(user=>user.id===recipient);
 const quote=useRead('systems',{invoiceId:selected,recipientId:recipient},revision,!!row&&!!target);
 const quoteRow=quote.revision===revision&&quote.data?.recipientId===recipient
  ?quote.data.rows.find(item=>String(item.invoiceId)===String(selected)):null;
 const recipientAmount=typeof quoteRow?.amount==='number'&&Number.isFinite(quoteRow.amount)?quoteRow.amount:null;
 const quoteLoading=quote.loading||quote.revision!==revision;
 function choose(id){setSelected(id);setRecipient('');setNote('');}
 function submit(e){
  e.preventDefault();if(!row||!target||recipientAmount==null||locked)return;
  onSubmit('request',{invoiceId:row.invoiceId,recipientId:target.id,amount:recipientAmount,note:note.trim()});
 }
 return <form className="handoffComposer" onSubmit={submit}>
  <div className="handoffSectionTitle"><h2>اختيار المنظومة</h2>{selected!=null&&<button type="button" className="handoffLink" disabled={locked} onClick={()=>choose(null)}>تغيير المنظومة</button>}</div>
  {selected==null&&<>
   <label className="handoffSearch"><AppIcon name="search" size={17}/><input type="search" aria-label="بحث عن منظومة" placeholder="ابحث برقم الوصل أو اسم الزبون" value={search} maxLength={200} onChange={e=>setSearch(e.target.value)} disabled={locked}/></label>
  </>}
  <ReadNotice read={systems} onRetry={onRetry}/>
  {systems.data && (selected!=null?row?<article className="handoffSelected"><div><b>{invoiceName(row)}</b><small>{row.label}</small></div><div><small>صافي الوصل في حسابك</small><Amount value={row.amount}/></div></article>
   :<p className="handoffEmpty">هذا الوصل غير متاح للتحويل حالياً. اختر منظومة أخرى.</p>
   :systems.data.rows.length?<><div className="handoffSystems" role="group" aria-label="منظوماتي المتاحة للتحويل">{systems.data.rows.map(item=>
    <button key={item.invoiceId} type="button" className="handoffSystem" disabled={locked} aria-label={item.receiptNo!=null?'اختيار الوصل رقم '+item.receiptNo:'اختيار '+item.label+' '+money(item.amount)+' د.ع'} onClick={()=>choose(item.invoiceId)}>
     <span><b>{invoiceName(item)}</b><small>{item.label}{item.date?' · '+dateKey(item.date):''}</small></span>
     <Amount value={item.amount}/><AppIcon name="chevron" size={17}/>
    </button>)}</div><Pagination result={systems.data} offset={offset} setOffset={setOffset} disabled={locked}/></>
   :<div className="handoffEmpty handoffPickerEmpty" role="status">
    <AppIcon name={term?'search':'receipt'} size={22}/>
    <div><strong>{term?'لا توجد منظومة مطابقة للبحث.':'لا توجد منظومات متاحة للتحويل في حسابك.'}</strong>
     <p>{term?'جرّب رقم الوصل أو جزءاً من اسم الزبون.':'تظهر المنظومات هنا بعد إغلاقها وتثبيت ربحها في حسابك.'}</p></div>
   </div>)}
  {row&&<div className="handoffDest">
   <label>المستخدم المستلم<select value={recipient} onChange={e=>setRecipient(e.target.value)} disabled={locked||!recipients.data}><option value="">اختر المستخدم</option>{(recipients.data?.rows||[]).map(user=><option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
   <ReadNotice read={recipients} onRetry={onRetry}/>
   {recipients.data&&!recipients.data.rows.length&&<p className="handoffEmpty">لا يوجد مستخدم متاح لاستلام الربح.</p>}
   <label>ملاحظة للمستلم <small>اختياري</small><input value={note} onChange={e=>setNote(e.target.value)} maxLength={1000} disabled={locked}/></label>
   {target&&(quoteLoading?<p className="handoffStatus" role="status">جاري احتساب ربح المستلم…</p>:quote.error?<ReadNotice read={quote} onRetry={onRetry}/>
    :recipientAmount==null?<ReadNotice read={{error:'تعذّر تأكيد مبلغ التحويل لهذا المستلم.'}} onRetry={onRetry}/>
    :<><p className="handoffReview">{recipientAmount<0?'الخسارة التي ستُنقل إلى':'صافي الربح الذي سيُضاف إلى'} <strong>{target.name}</strong> بعد موافقته <Amount value={recipientAmount}/>.</p>
     <small className="handoffHint">يُحتسب صافي المنظومة من سعر بيعها بعد طرح أسعار موادها المقرّرة في الوصل ومصاريفها المعتمدة.</small></>)}
   <button type="submit" className="handoffPrimary" disabled={locked||!target||recipientAmount==null}><AppIcon name="exchange" size={17}/>إرسال طلب التحويل</button>
  </div>}
 </form>;
}
function RequestCard({row,uid,locked,onDecision}){
 const incoming=row.recipientId===uid;
 return <article className="handoffRequest" data-profit-request={row.id} data-status={row.status}>
  <header><h3>{invoiceName(row)}</h3><span className={'handoffBadge '+row.status}>{states[row.status]||row.status}</span></header>
  <dl><div><dt>{incoming?'من المستخدم':'إلى المستخدم'}</dt><dd>{incoming?row.senderName:row.recipientName}</dd></div>
   <div><dt>{Number(row.amount)<0?'الخسارة المطلوب تحويلها':'الربح المطلوب تحويله'}</dt><dd><Amount value={row.amount}/></dd></div></dl>
  <small className="handoffDates">تاريخ الطلب <bdi>{dateKey(row.createdAt)}</bdi>{row.decidedAt&&<> · تاريخ القرار <bdi>{dateKey(row.decidedAt)}</bdi></>}</small>
  {row.note&&<p className="handoffNote"><strong>ملاحظة المرسل</strong> {row.note}</p>}
  {row.status==='pending'&&<div className="handoffActions">{incoming?
   <><button className="handoffPrimary" type="button" disabled={locked} onClick={()=>onDecision('accept',{id:row.id})}>قبول التحويل</button>
    <button type="button" className="handoffDecline" disabled={locked} onClick={()=>onDecision('decline',{id:row.id})}>رفض الطلب</button></>:
   <button type="button" disabled={locked} onClick={()=>onDecision('cancel',{id:row.id})}>إلغاء الطلب</button>}</div>}
 </article>;
}

export default function ProfitHandoff({profile,initialRequestId,initialInvoice,onChanged,active=true}){
 const uid=profile.id;
 const [mode,setMode]=useState(initialRequestId?'detail':'new'),[focusId,setFocusId]=useState(initialRequestId||null),[offset,setOffset]=useState(0);
 const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[retry,setRetry]=useState(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const inFlight=useRef(false),mounted=useRef(true);
 const [draftInvoice,setDraftInvoice]=useState(initialInvoice||null),[ack,setAck]=useState(null);
 const locked=busy||!!retry;
 const refresh=()=>setRevision(n=>n+1);
 useEffect(()=>{
  mounted.current=true;
  try{
   const pending=JSON.parse(sessionStorage.getItem(attemptKey(uid))||'null');
   if(pending&&pending.id&&['request','accept','decline','cancel'].includes(pending.action)&&pending.payload)setRetry(pending);
  }catch{}
  return ()=>{mounted.current=false;};
 },[uid]);
 useEffect(()=>{
  if(!active)return;
  function update(){if(document.visibilityState==='visible')refresh();}
  function storage(e){if(e.key===eventName)update();}
  window.addEventListener(eventName,update);window.addEventListener('focus',update);
  document.addEventListener('visibilitychange',update);window.addEventListener('storage',storage);
  const timer=setInterval(update,30000);
  return ()=>{clearInterval(timer);window.removeEventListener(eventName,update);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);window.removeEventListener('storage',storage);};
 },[active]);
 const list=useRead('requests',focusId?{id:focusId}:{direction:mode==='outgoing'?'outgoing':'incoming',limit:pageSize,offset},revision,active&&mode!=='new');
 const incoming=useRead('requests',{direction:'incoming',offset:0,limit:1},revision,active&&mode==='new');
 const pendingIncoming=(mode==='new'?incoming:list).data?.pendingIncoming||0;
 const direction=mode==='detail'?(list.data?.rows[0]?.senderId===uid?'outgoing':'incoming'):mode;
 function navigate(next){if(locked)return;setMode(next);setFocusId(null);setDraftInvoice(null);setAck(null);setOffset(0);setError('');setNotice('');}
 async function write(action,payload,attempt=undefined){
  if(inFlight.current||(retry&&!attempt))return;
  const op=attempt||{id:crypto.randomUUID(),action,payload};
  inFlight.current=true;setBusy(true);setError('');setNotice('');
  try{sessionStorage.setItem(attemptKey(uid),JSON.stringify(op));}catch{}
  try{
   const {data,error}=await saveRequest(signal=>supabase.rpc('solar_profit_handoff',{action:op.action,request_id:op.id,payload:op.payload}).abortSignal(signal));
   if(error)throw error;
   if(!data?.id||!states[data.status])throw new Error('تعذّر التحقق من نتيجة الطلب.');
   try{sessionStorage.removeItem(attemptKey(uid));}catch{}
   if(!mounted.current)return;
   setRetry(null);setAck(data);setDraftInvoice(null);setNotice(notices[data.status]);setFocusId(data.id);setMode('detail');setOffset(0);
   window.dispatchEvent(new Event(eventName));window.dispatchEvent(new Event('solar-notification'));
   try{localStorage.setItem(eventName,String(Date.now()));}catch{}
   if(data.status==='accepted')Promise.resolve().then(()=>onChanged?.()).catch(()=>{});
  }catch(e){
   const definite=/^[0-9A-Z]{5}$/.test(e.code||'');
   if(definite)try{sessionStorage.removeItem(attemptKey(uid));}catch{}
   if(!mounted.current)return;
   setRetry(definite?null:op);setError(definite?e.message:'لم يصل تأكيد العملية. أعد المحاولة بنفس الطلب.');refresh();
  }finally{inFlight.current=false;if(mounted.current)setBusy(false);}
 }
 return <section className="profitHandoff" dir="rtl" aria-label="تحويل ربح المنظومات">
  <div className="handoffOverview">
   <header className="handoffHeading"><span><AppIcon name="exchange" size={24}/></span><div><h1>تحويل ربح منظومة</h1><p>ينتقل الربح بعد موافقة المستلم. يبقى الوصل وحساب الزبون عند صاحبهما.</p></div></header>
   <nav className="handoffModes" aria-label="طلبات تحويل الربح">{[['new','طلب جديد'],['incoming','الواردة'],['outgoing','المرسلة']].map(([key,label])=>
    <button key={key} type="button" disabled={locked} aria-pressed={direction===key} onClick={()=>navigate(key)}>{label}{key==='incoming'&&pendingIncoming>0&&<span aria-hidden="true" className="handoffPendingCount">{pendingIncoming}</span>}</button>)}</nav>
  </div>
  {notice&&<p role="status" className="handoffSuccess">{notice}</p>}
  {error&&<p role="alert" className="handoffReadError">{error}</p>}
  {retry&&<div className="handoffRetry"><p>توجد عملية بانتظار تأكيد النتيجة.</p><button type="button" className="handoffPrimary" disabled={busy} onClick={()=>write(retry.action,retry.payload,retry)}>إعادة تأكيد العملية</button></div>}
  {mode==='new'?<RequestForm initialInvoice={draftInvoice} revision={revision} onSubmit={write} onRetry={refresh} locked={locked}/>:
   <div className="handoffRequestList" data-profit-handoff-id={focusId||undefined}>
    <div className="handoffSectionTitle"><h2>{focusId?'تفاصيل الطلب':direction==='incoming'?'طلبات واردة':'طلبات مرسلة'}</h2>
     <button className="handoffLink" type="button" disabled={locked} onClick={focusId?()=>navigate(direction):refresh}>{focusId?'عرض كل الطلبات':'تحديث'}</button></div>
    <ReadNotice read={list} onRetry={refresh}/>
    {list.data?.rows.map(row=><RequestCard key={row.id} row={ack?.id===row.id&&ack.status!=='pending'?{...row,status:ack.status}:row} uid={uid} onDecision={write} locked={locked}/>)}
    {list.data&&!list.data.rows.length&&<p className="handoffEmpty">{focusId?'تعذّر العثور على هذا الطلب في حسابك.':direction==='incoming'?'لا توجد طلبات واردة.':'لا توجد طلبات مرسلة.'}</p>}
    {!focusId&&<Pagination result={list.data} offset={offset} setOffset={setOffset} disabled={locked}/>}
   </div>}
 </section>;
}
