'use client';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {
 notificationSoundOptions,notificationTones,playNotificationSound,
 setNotificationSoundOptions,setSoundEnabled,soundEnabled,watchNotificationSound
} from './notification-sound.mjs';
import './notification-audio-settings.css';

function SoundIcon({muted=false}){
 return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
  <path d="M3 9h4l5-4v14l-5-4H3z"/>
  <path d={muted?'m16 10 5 5m0-5-5 5':'M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12'}/>
 </svg>;
}

function preferences(userId){
 return {...notificationSoundOptions(userId),enabled:soundEnabled(userId)};
}

export default function NotificationAudioSettings({userId}){
 const [{enabled,tone,volume,confirmations},setPreferences]=useState(()=>preferences(userId));
 const [error,setError]=useState(''),[temporary,setTemporary]=useState(false);
 const previewVersion=useRef(0);
 useEffect(()=>{
  function refresh(){
   previewVersion.current++;
   setError('');
   setPreferences(preferences(userId));
  }
  refresh();
  const unsubscribe=watchNotificationSound(userId,refresh);
  return ()=>{previewVersion.current++;unsubscribe();};
 },[userId]);

 async function preview(){
  const request=++previewVersion.current;
  setError('');
  const played=await playNotificationSound(userId,{preview:true});
  if(request===previewVersion.current&&!played)setError('تعذّر تشغيل النغمة. اسمح بالصوت في المتصفح ثم جرّب مجدداً.');
 }
 function toggle(){
  if(!setSoundEnabled(userId,!enabled))setTemporary(true);
  if(!enabled)void preview();
 }
 function change(options){
  if(!setNotificationSoundOptions(userId,options))setTemporary(true);
  if(options.tone)void preview();
 }
 return <section className="noticeAudio" aria-label="صوت التنبيهات" dir="rtl">
  <div className="noticeAudioHeading">
   <h3><SoundIcon muted={!enabled}/>صوت التنبيهات</h3>
   <button className="noticeAudioToggle" type="button" aria-label={enabled?'إيقاف صوت التنبيهات':'تشغيل صوت التنبيهات'} aria-pressed={enabled} onClick={toggle}>
    {enabled?'مفعّل':'متوقف'}<span aria-hidden="true"/>
   </button>
  </div>
  <label className="noticeAudioConfirmations">
   <input type="checkbox" checked={confirmations} onChange={event=>change({confirmations:event.target.checked})}/>
   صوت تأكيد حفظ العمليات
  </label>
  {(enabled||confirmations)&&<>
   <div className="noticeAudioTones" role="group" aria-label="اختيار النغمة">
    {notificationTones.map(option=><button type="button" key={option.id} aria-pressed={tone===option.id} onClick={()=>change({tone:option.id})}>
     {tone===option.id&&<AppIcon name="check" size={15}/>}{option.label}
    </button>)}
   </div>
   <label className="noticeAudioLevel">
    <span>مستوى الصوت</span><bdi dir="ltr">{volume}%</bdi>
    <input type="range" min="5" max="100" step="5" dir="ltr" aria-label="مستوى الصوت" aria-valuetext={volume+'%'} value={volume} onChange={event=>change({volume:Number(event.target.value)})}/>
   </label>
   <button type="button" className="noticeAudioPreview" onClick={preview}><SoundIcon/>تجربة الصوت</button>
  </>}
  {error&&<p role="alert">{error}</p>}
  {temporary&&<p role="status">تعذّر حفظ إعدادات الصوت على الجهاز. تسري اختياراتك حتى إعادة تحميل الصفحة.</p>}
  <p>تسمع النغمة داخل البرنامج على هذا الجهاز. صوت الإشعارات خارج البرنامج تحدّده إعدادات الجهاز.</p>
 </section>;
}
