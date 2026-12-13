import {supabase} from './supabase';
import {releaseDevicePush} from './push-release.mjs';
import {pendingLogout,sessionKey} from './auth-lifecycle.mjs';

let pushRevision=0;

export function pushSupported(){return typeof window!=='undefined'&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;}
export async function setPushDeviceUser(userId,registration,expectedUserId){
 if(!('serviceWorker'in navigator))return;
 const reg=registration||await navigator.serviceWorker.getRegistration();
 if(!reg?.active){
  if(userId)throw new Error('تعذّر تشغيل خدمة الإشعارات. حدّث الصفحة ثم أعد المحاولة.');
  return;
 }
 await new Promise((resolve,reject)=>{
  const channel=new MessageChannel(),timeout=setTimeout(()=>{channel.port1.close();reject(new Error('تعذر تحديث إعدادات الجهاز'));},5000);
  channel.port1.onmessage=e=>{clearTimeout(timeout);channel.port1.close();e.data?.ok?resolve():reject(new Error('تعذر حفظ إعدادات الإشعارات'));};
  reg.active.postMessage({type:'SOLAR_PUSH_USER',userId:userId||null,expectedUserId},[channel.port2]);
 });
}
function publicKeyBytes(key){const raw=atob(key.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(key.length/4)*4,'='));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
async function activateWorker(){
 const registration=await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});
 if(registration.active)return registration;
 let timer;
 try{
  return await Promise.race([
   navigator.serviceWorker.ready,
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('تعذّر تشغيل خدمة الإشعارات. حدّث الصفحة ثم أعد المحاولة.')),10000);})
  ]);
 }finally{clearTimeout(timer);}
}

async function checkAccount(userId,revision){
 const {data,error}=await supabase.auth.getSession();
 if(error || revision!==pushRevision || !userId || data.session?.user.id!==userId || pendingLogout()===sessionKey(data.session)){
  throw new Error('تغيّر الحساب. فعّل الإشعارات من الحساب الحالي.');
 }
}

export async function enablePush(userId){
 if(!pushSupported())throw new Error('هذا المتصفح لا يدعم إشعارات التطبيق. افتح البرنامج من Chrome، أو ثبته على الشاشة الرئيسية في iPhone.');
 const revision=++pushRevision;
 // Must run directly from the user's click before any network request.
 const permission=await Notification.requestPermission();
 if(permission!=='granted')throw new Error('اسمح بالإشعارات من إعدادات الموقع في المتصفح ثم حاول مجدداً.');
 await checkAccount(userId,revision);
 const {data:key,error}=await supabase.rpc('solar_push_public_key');
 if(error||!key)throw new Error('تعذر تهيئة الإشعارات. حاول مجدداً.');
 const applicationServerKey=publicKeyBytes(key);
 const reg=await activateWorker();
 let sub=await reg.pushManager.getSubscription();
 const existingKey=sub?.options?.applicationServerKey;
 if(existingKey&&(existingKey.byteLength!==applicationServerKey.length||new Uint8Array(existingKey).some((byte,i)=>byte!==applicationServerKey[i]))){
  // A subscription encrypted for an old VAPID key cannot receive new pushes.
  await checkAccount(userId,revision);
  await sub.unsubscribe();
  sub=null;
 }
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey});
 await checkAccount(userId,revision);
 const saved=await supabase.rpc('solar_push_register',{subscription:sub.toJSON()});
 if(saved.error)throw new Error('لم يكتمل تسجيل الجهاز للإشعارات. حاول مجدداً.');
 await checkAccount(userId,revision);
 await setPushDeviceUser(userId,reg);
 try{
  await checkAccount(userId,revision);
  localStorage.setItem('solar_push_user',userId);
 }catch(error){
  await setPushDeviceUser(null,reg,userId).catch(()=>{});
  throw error;
 }
 return true;
}
export async function disablePush({userId=localStorage.getItem('solar_push_user'),isCurrent,timeoutMs}={}){
 pushRevision++;
 return releaseDevicePush({
  worker:navigator.serviceWorker,storage:localStorage,userId,isCurrent,timeoutMs,
  clearBinding:(reg,expected)=>setPushDeviceUser(null,reg,expected||undefined),
  async removeEndpoint(endpoint,owner,signal){
   if(!owner)return;
   const result=await supabase.from('solar_push_subscriptions').delete().eq('endpoint',endpoint).eq('user_id',owner).abortSignal(signal);
   if(result.error)throw new Error('تم إيقاف إشعارات هذا المتصفح. تعذرت مزامنة حذف الجهاز؛ أعد المحاولة عند الاتصال.');
  }
 });
}
export async function registeredOnThisDevice(userId){
 if(!pushSupported()||Notification.permission!=='granted')return false;
 const revision=pushRevision,bound=localStorage.getItem('solar_push_user');
 // ready never resolves when this origin has no active service worker.
 const reg=await navigator.serviceWorker.getRegistration();
 if(!reg?.active||revision!==pushRevision||localStorage.getItem('solar_push_user')!==bound)return false;
 if(bound!==userId){
  await setPushDeviceUser(null,reg,bound||undefined).catch(()=>{});
  return false;
 }
 const sub=await reg.pushManager.getSubscription();
 if(!sub)return false;
 const {data,error}=await supabase.from('solar_push_subscriptions').select('endpoint').eq('endpoint',sub.endpoint).eq('user_id',userId).maybeSingle();
 if(error||!data||revision!==pushRevision||localStorage.getItem('solar_push_user')!==userId)return false;
 await setPushDeviceUser(userId,reg);
 return revision===pushRevision&&localStorage.getItem('solar_push_user')===userId;
}
