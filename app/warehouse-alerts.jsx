'use client';
import {useEffect,useId,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {enablePush,registeredOnThisDevice,pushSupported} from './push-client';
import {soundEnabled,setSoundEnabled,unlockNotificationSound,playNotificationSound,watchNotificationSound,notificationSoundSource} from './notification-sound.mjs';
import {previewDeviceSound} from './notification-device.mjs';

export default function WarehouseAlerts({userId,warehouses}){
 const [device,setDevice]=useState('checking'),[sound,setSound]=useState(false);
 const [source,setSource]=useState('device');
 const [expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const epoch=useRef(0),working=useRef(false),infoId=useId();
 useEffect(()=>{
  let revision=0;
  const check=async()=>{
   if(document.hidden||working.current)return;
   const id=++revision;
   if(!pushSupported())return setDevice('unsupported');
   if(Notification.permission==='denied')return setDevice('blocked');
   const enabled=await registeredOnThisDevice(userId).catch(()=>false);
   if(id===revision&&!working.current)setDevice(enabled?'on':'off');
  };
  const changed=e=>{
   if(e.detail?.userId!==userId)return;
   ++revision;setDevice(e.detail.enabled?'on':'off');setMessage('');
  };
  const updateSound=()=>{setSound(soundEnabled(userId));setSource(notificationSoundSource(userId));};
  updateSound();void check();
  const unsubscribe=watchNotificationSound(userId,updateSound);
  window.addEventListener('solar-push-setting',changed);
  document.addEventListener('visibilitychange',check);
  return ()=>{++epoch.current;++revision;unsubscribe();window.removeEventListener('solar-push-setting',changed);document.removeEventListener('visibilitychange',check);};
 },[userId]);
 const on=device==='on',native=on&&(source==='device'||!sound),canRequest=device==='off';
 async function activate(){
  if(working.current||device==='checking')return;
  working.current=true;setBusy(true);setMessage('');
  const current=epoch.current;
  try{
   if(native){
    await previewDeviceSound();
    if(current===epoch.current)setMessage('تم عرض إشعار تجريبي بنغمة الهاتف.');
    return;
   }
   // These must both be started in the user gesture in mobile browsers.
   const audio=unlockNotificationSound();
   let issue='';
   if(canRequest){
    try{
     await enablePush(userId);
     if(current!==epoch.current)return;
     window.dispatchEvent(new CustomEvent('solar-push-setting',{detail:{userId,enabled:true}}));
     if(source==='device'){
      if(!sound)setSoundEnabled(userId,true);
      setMessage('تم تفعيل تنبيهات التجهيز بنغمة الهاتف. اضغط على «تجربة الصوت» للتحقّق منها.');
      return;
     }
    }catch(e){
     issue=e.message||'تعذر تسجيل الجهاز. حاول مرة ثانية.';
     if(current===epoch.current&&Notification.permission==='denied')setDevice('blocked');
    }
   }
   await audio;
   if(current!==epoch.current)return;
   if(!sound)setSoundEnabled(userId,true);
   const played=await playNotificationSound(userId,{preview:true});
   if(current!==epoch.current)return;
   const hint=issue||(!played?'تعذّر تشغيل النغمة. ارفع صوت الجهاز وحاول مجدداً.':
    on?'تم تشغيل نغمة التجربة.':canRequest?'تم تفعيل تنبيهات التجهيز والصوت على هذا الجهاز.':'تم تشغيل الصوت داخل البرنامج.');
   setMessage(hint);
   if(issue||!played)setExpanded(true);
  }catch{if(current===epoch.current)setMessage('تعذر تفعيل التنبيهات. أعد المحاولة.');}
  finally{if(current===epoch.current){working.current=false;setBusy(false);}}
 }
 const summary=device==='checking'?'جاري فحص الجهاز…':native?'إشعارات الجهاز · نغمة الهاتف':on?'الجهاز والصوت مفعّلان':device==='blocked'?(sound?'الصوت داخل البرنامج فقط':'إذن الجهاز محظور'):sound?'داخل البرنامج فقط':'إشعارات البرنامج';
 const names=warehouses.filter(w=>w.active).map(w=>w.name);
 return <section className="warehouseDevice" aria-label="تنبيهات التجهيز على هذا الجهاز" data-active={on}>
  <div className="warehouseDeviceRow">
   <button type="button" className="warehouseDeviceInfo" aria-expanded={expanded} aria-controls={infoId} onClick={()=>setExpanded(v=>!v)}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
    <span><b>تنبيهات المخزن</b><small>{summary}</small></span><AppIcon name="chevron" size={16}/>
   </button>
   <button className="warehouseDeviceEnable" type="button" disabled={busy||device==='checking'} onClick={activate}
    aria-label={canRequest?'تفعيل الإشعارات والصوت':on||sound?'تجربة الصوت':'تشغيل الصوت'}>
    {busy?'لحظة…':canRequest?'تفعيل التنبيهات':on||sound?'تجربة الصوت':'تشغيل الصوت'}
   </button>
  </div>
  <div id={infoId} hidden={!expanded}>
   <p>يصلك تنبيه عند ورود وصل تجهيز أو طلب نقل صادر من مخزنك. اضغط على التنبيه لفتح الوصل.</p>
   {names.length>0&&<p><b>المخازن المسموحة</b> · {names.join('، ')}</p>}
   {device==='blocked'&&<p>اسمح بإشعارات الموقع من إعدادات المتصفح، ثم ارجع إلى البرنامج.</p>}
   {device==='unsupported'&&<p>لتلقّي إشعارات خارج البرنامج، افتحه بمتصفح يدعمها. على آيفون أضفه إلى الشاشة الرئيسية وافتحه من أيقونته.</p>}
   {on&&<p>لتغيير النغمة أو مستوى الصوت، افتح الجرس ثم «الإعدادات».</p>}
  </div>
  {message&&<p role="status">{message}</p>}
 </section>;
}
