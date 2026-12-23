'use client';

import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {saveRequest} from './save-request.mjs';
import {noticeGroups,recipientTypes,announcementTarget,matchRecipients} from './announcement-audience.mjs';
import AppIcon from './app-icons';
import './admin-announcement.css';

export default function AdminAnnouncement({onSent}){
 const [mode,setMode]=useState('group'),[group,setGroup]=useState('office');
 const [directory,setDirectory]=useState(null),[retry,setRetry]=useState(0);
 const [selection,setSelection]=useState([]),[query,setQuery]=useState('');
 const [title,setTitle]=useState(''),[body,setBody]=useState(''),[preview,setPreview]=useState(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const sending=useRef(false),attempt=useRef(null),review=useRef(null);
 const users=directory?.users||[],selected=users.filter(u=>selection.includes(u.id));
 const target=announcementTarget(mode,group,selection,users);
 const payload={target,heading:title.trim(),message:body.trim()},key=JSON.stringify(payload);
 const locked=!!attempt.current,disabled=busy||locked,confirmed=preview?.key===key;
 const groupLabel=noticeGroups.find(([id])=>id===group)?.[1];

 useEffect(()=>{
  if(mode!=='names')return;
  const controller=new AbortController();
  setDirectory(null);
  supabase.rpc('solar_admin_announcement',{action:'directory'}).abortSignal(controller.signal).then(({data,error})=>{
   if(!controller.signal.aborted)setDirectory(error||!Array.isArray(data?.users)?{failed:true}:data);
  },()=>{if(!controller.signal.aborted)setDirectory({failed:true});});
  return ()=>controller.abort();
 },[mode,retry]);
 useEffect(()=>{if(confirmed)review.current?.scrollIntoView({block:'center'});},[confirmed]);
 function edit(){setPreview(null);setSuccess('');setError('');}
 function toggle(id){
  edit();
  setSelection(previous=>previous.includes(id)?previous.filter(value=>value!==id):[...previous,id]);
 }
 async function run(send){
  if(sending.current||(!locked&&(!target||!payload.heading||!payload.message||send&&!confirmed)))return;
  sending.current=true;setBusy(true);setError('');setSuccess('');
  try{
   if(send&&!attempt.current)attempt.current={id:crypto.randomUUID(),payload,key};
   const actual=send?attempt.current:{payload};
   const {data,error}=await saveRequest(signal=>supabase.rpc('solar_admin_announcement',{
    action:send?'send':'preview',...actual.payload,request_id:send?actual.id:null
   }).abortSignal(signal));
   if(error)throw error;
   if(send){
    if(!data?.sent)throw new Error('لم يصل تأكيد الإرسال. أعد تأكيد الطلب نفسه.');
    attempt.current=null;setPreview(null);setTitle('');setBody('');setSelection([]);setQuery('');
    setSuccess('تم الإرسال باسم إدارة الشركة. عدد المستلمين '+data.recipients+'.');
    if(onSent)void Promise.resolve().then(onSent).catch(()=>{});
   }else{
    if(data?.sender!=='إدارة الشركة'||data.target!==target||mode==='names'&&data.recipients!==selected.length)
     throw new Error('تعذر تأكيد المستلمين واسم المرسل. حدّث البرنامج ثم أعد المحاولة.');
    setPreview({...data,key});
   }
  }catch(e){
   if(send&&/^[0-9A-Z]{5}$/.test(e.code||'')){attempt.current=null;setPreview(null);}
   setError(e.message||'تعذر تأكيد الإرسال. أعد المحاولة بنفس الرسالة.');
  }finally{sending.current=false;setBusy(false);}
 }
 const matches=matchRecipients(users,query);
 const missing=directory?.users&&selected.length!==selection.length;
 return <section className="adminAnnouncement">
  <form onSubmit={e=>{e.preventDefault();if(!confirmed&&!locked)void run(false);}}>
   <header className="senderLine"><AppIcon name="shield" size={20}/><span>يظهر الإشعار باسم <b>إدارة الشركة</b></span></header>
   <div className="audienceModes" role="group" aria-label="طريقة اختيار المستلمين">
    {['group','names'].map((id,i)=><button type="button" key={id} disabled={disabled} aria-pressed={mode===id}
     onClick={()=>{if(mode!==id){edit();setMode(id);setQuery('');setSelection([]);}}}>
      <AppIcon name={i?'user':'users'} size={17}/>{i?'تحديد أسماء':'حسب الفئة'}
     </button>)}
   </div>
   {mode==='group'?<label>إرسال إلى
    <select aria-label="فئة مستلمي الإشعار" disabled={disabled} value={group} onChange={e=>{edit();setGroup(e.target.value);}}>
     {noticeGroups.map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
   </label>:<section className="recipientPicker" aria-label="اختيار مستلمي الإشعار">
    <header><b>المستلمون ({selected.length})</b>
     <button type="button" aria-label="تحديث أسماء المستلمين" disabled={disabled||!directory}
      onClick={()=>{edit();setRetry(n=>n+1);setSelection([]);}}><AppIcon name="refresh" size={17}/>تحديث</button>
    </header>
    {!directory?<p role="status">جارٍ تحميل الأسماء…</p>:directory.failed?<p role="alert">تعذّر تحميل الأسماء. اضغط على تحديث لإعادة المحاولة.</p>:<>
     <input type="search" aria-label="البحث عن مستلم" placeholder="ابحث بالاسم أو الوظيفة" disabled={disabled} value={query} onChange={e=>setQuery(e.target.value)}/>
     {selected.length>0&&<div className="recipientChips">{selected.map(u=><button key={u.id} type="button" disabled={disabled}
      aria-label={'إزالة '+u.name} onClick={()=>toggle(u.id)}>{u.name} <span aria-hidden>×</span></button>)}</div>}
     <div className="recipientList">
      {matches.map(u=><label key={u.id} data-selected={selection.includes(u.id)}>
       <input type="checkbox" checked={selection.includes(u.id)} disabled={disabled} onChange={()=>toggle(u.id)}/>
       <span><bdi>{u.name}</bdi><small>{recipientTypes[u.type]||'موظف'}</small></span>
      </label>)}
      {!matches.length&&<p>لا توجد أسماء مطابقة.</p>}
     </div>
     {missing&&<p role="alert">تغيّرت قائمة المستلمين. حدّث الأسماء قبل المتابعة.</p>}
    </>}
   </section>}
   <label>عنوان الإشعار<input aria-label="عنوان إشعار الإدارة" required maxLength={120} disabled={disabled}
    placeholder="أدخل عنواناً مختصراً" value={title} onChange={e=>{edit();setTitle(e.target.value);}}/></label>
   <label>الرسالة<textarea aria-label="رسالة الإدارة" required maxLength={2000} rows={3} disabled={disabled}
    placeholder="اكتب نص الإشعار" value={body} onChange={e=>{edit();setBody(e.target.value);}}/></label>
   {confirmed&&<div className="adminAnnouncementPreview" ref={review}>
    <small>{mode==='names'?selected.map(u=>u.name).join('، '):groupLabel} · عدد المستلمين {preview.recipients}</small>
    <b>{preview.title}</b><p>{preview.message}</p><strong>إدارة الشركة</strong>
    {!preview.recipients&&<span role="alert">لا يوجد مستخدم نشط ضمن هذه الفئة.</span>}
   </div>}
   {error&&<p className="pushMessage error" role="alert">{error}</p>}
   {success&&<p className="pushMessage" role="status">{success}</p>}
   {locked?<button type="button" disabled={busy} onClick={()=>run(true)}>{busy?'جارٍ التأكيد…':'إعادة تأكيد إرسال نفس الإشعار'}</button>:
    confirmed?<div className="adminAnnouncementActions">
     <button type="button" disabled={busy||!preview.recipients} onClick={()=>run(true)}>إرسال الإشعار</button>
     <button type="button" disabled={busy} onClick={()=>setPreview(null)}>تعديل الرسالة</button></div>:
    <button type="submit" disabled={busy||!target||!payload.heading||!payload.message}>{busy?'جارٍ التحضير…':'معاينة الإشعار'}</button>}
  </form>
 </section>;
}
