'use client';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {
 notificationSoundOptions,notificationTones,playNotificationSound,notificationSoundSource,setNotificationSoundSource,
 setNotificationSoundOptions,setSoundEnabled,soundEnabled,watchNotificationSound
} from './notification-sound.mjs';
import {previewDeviceSound} from './notification-device.mjs';
import './notification-audio-settings.css';

function SoundIcon({muted=false}){
 return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
  <path d="M3 9h4l5-4v14l-5-4H3z"/>
  <path d={muted?'m16 10 5 5m0-5-5 5':'M16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12'}/>
 </svg>;
}

function preferences(userId){
 return {...notificationSoundOptions(userId),enabled:soundEnabled(userId),source:notificationSoundSource(userId)};
}

export default function NotificationAudioSettings({userId,deviceEnabled,checking}){
 const [{enabled,tone,volume,confirmations,source},setPreferences]=useState(()=>preferences(userId));
 const [error,setError]=useState(''),[temporary,setTemporary]=useState(false);
 const [tested,setTested]=useState(false);
 const native=deviceEnabled&&(source==='device'||!enabled);
 const previewVersion=useRef(0);
 useEffect(()=>{
  function refresh(){
   previewVersion.current++;
   setError('');
   setTested(false);
   setPreferences(preferences(userId));
  }
  refresh();
  const unsubscribe=watchNotificationSound(userId,refresh);
  return ()=>{previewVersion.current++;unsubscribe();};
 },[userId,deviceEnabled]);

 async function testDevice(){
  const request=++previewVersion.current;
  setTested(false);setError('');
  try{
   await previewDeviceSound();
   if(request===previewVersion.current)setTested(true);
  }catch{
   if(request===previewVersion.current)setError('تعذّر عرض إشعار التجربة. تحقّق من إذن الإشعارات في المتصفح ثم حاول مجدداً.');
  }
 }
 function chooseSource(next){
  if(!setNotificationSoundSource(userId,next))setTemporary(true);
  if(next==='app'){
   if(!enabled&&!setSoundEnabled(userId,true))setTemporary(true);
   void preview();
  }
 }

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
   <h3><SoundIcon muted={!native&&!enabled}/>صوت التنبيهات</h3>
   {!deviceEnabled&&!checking&&<button className="noticeAudioToggle" type="button" aria-label={enabled?'إيقاف صوت التنبيهات':'تشغيل صوت التنبيهات'} aria-pressed={enabled} onClick={toggle}>
    {enabled?'مفعّل':'متوقف'}<span aria-hidden="true"/>
   </button>}
  </div>
  {deviceEnabled&&<div className="noticeAudioSource" role="group" aria-label="مصدر الصوت عند فتح البرنامج">
   <button type="button" aria-pressed={native} onClick={()=>chooseSource('device')}>{native&&<AppIcon name="check" size={16}/>}نغمة الهاتف</button>
   <button type="button" aria-pressed={!native} onClick={()=>chooseSource('app')}>{!native&&<AppIcon name="check" size={16}/>}نغمة البرنامج</button>
  </div>}
  {native?<>
   <p>تسمع نغمة إشعارات الهاتف حتى والبرنامج مفتوح. تتحكم إعدادات الهاتف بالنغمة ومستوى صوتها.</p>
   <button type="button" className="noticeAudioPreview" onClick={testDevice}><SoundIcon/>تجربة نغمة الهاتف</button>
   {tested&&<p role="status" className="noticeAudioTested">ظهر إشعار تجريبي على هذا الجهاز. إذا لم تسمع الصوت، تحقّق من وضع الصامت و«عدم الإزعاج».</p>}
   <details className="noticeSoundHelp">
    <summary>كيف أرفع صوت الإشعارات؟</summary>
    <p><b>أندرويد</b> — اضغط مطوّلاً على إشعار التجربة وافتح إعداداته. اختر «تنبيه» بدلاً من «صامت»، ثم ارفع مستوى صوت الإشعارات من إعدادات الهاتف.</p>
    <p><b>آيفون</b> — فعّل «الأصوات» للبرنامج في إعدادات الإشعارات، واضبط مستوى «نغمة الرنين والتنبيهات» من إعدادات الأصوات والحس اللمسي.</p>
   </details>
  </>:!checking&&<p>{deviceEnabled?'تعمل هذه النغمة داخل البرنامج. عند إغلاقه، يستخدم الهاتف نغمة الإشعارات الخاصة به.':'النغمة الداخلية تعمل عند فتح البرنامج. لاستخدام نغمة الهاتف، فعّل إشعارات الجهاز أعلاه.'}</p>}
  {!native&&!checking&&(enabled||confirmations)&&<>
   <div className="noticeAudioTones" role="group" aria-label="اختيار النغمة">
    {notificationTones.map(option=><button type="button" key={option.id} aria-pressed={tone===option.id} onClick={()=>change({tone:option.id})}>
     {tone===option.id&&<AppIcon name="check" size={15}/>}{option.label}
    </button>)}
   </div>
   <label className="noticeAudioLevel">
    <span>{enabled?'مستوى صوت البرنامج':'مستوى صوت الحفظ'}</span><bdi dir="ltr">{volume}%</bdi>
    <input type="range" min="5" max="100" step="5" dir="ltr" aria-label="مستوى الصوت" aria-valuetext={volume+'%'} value={volume} onChange={event=>change({volume:Number(event.target.value)})}/>
   </label>
   <button type="button" className="noticeAudioPreview" onClick={preview}><SoundIcon/>تجربة الصوت</button>
  </>}
  <label className="noticeAudioConfirmations">
   <input type="checkbox" checked={confirmations} onChange={event=>change({confirmations:event.target.checked})}/>
   صوت تأكيد حفظ العمليات
  </label>
  {error&&<p role="alert">{error}</p>}
  {temporary&&<p role="status">تعذّر حفظ إعدادات الصوت على الجهاز. تسري اختياراتك حتى إعادة تحميل الصفحة.</p>}
 </section>;
}
