import {isNotificationSoundReady, notificationSoundSource, playNotificationSound, soundEnabled} from './notification-sound.mjs';

// Web Push, Realtime and a reconnect poll may all report the same notice.
// Only a confirmed, unread row supplied by the inbox may trigger an app chime.
export function createForegroundAlerts(userId, {onPush,deviceEnabled=()=>false}) {
 const worker=navigator.serviceWorker;
 const results=new Map(),waiting=new Map();
 let disposed=false,lastChime=0,chiming=null;
 const focused=()=>!disposed && document.visibilityState==='visible' && document.hasFocus();
 // In device mode answer the worker immediately, without waiting for the
 // protected inbox query. Realtime arriving first must not play a second tone.
 const ready=()=>focused() && !(deviceEnabled() && notificationSoundSource(userId)==='device')
  && soundEnabled(userId) && isNotificationSoundReady();

 function remember(id,played){
  results.set(id,played);
  if(results.size>512)results.delete(results.keys().next().value);
  const pending=waiting.get(id);
  if(pending){
   clearTimeout(pending.timer);
   waiting.delete(id);
   pending.reply(played);
  }
 }

 async function notify(id){
  if(!id || disposed || results.has(id))return;
  const pending=waiting.get(id);
  if(!ready() || (pending && Date.now()>=pending.deadline)){
   remember(id,false);
   return;
  }
  // Reserve the row synchronously, before a repeated realtime delivery.
  results.set(id,false);
  if(lastChime && Date.now()-lastChime<900){
   remember(id,true);
   return;
  }
  // Parallel arrivals from one operation share the same audible result.
  // When playback fails, all pending workers may fall back to native sound.
  if(!chiming)chiming=Promise.resolve().then(()=>playNotificationSound(userId)).catch(()=>false)
   .then(ok=>{if(ok)lastChime=Date.now();chiming=null;return ok;});
  const played=await chiming;
  if(!disposed)remember(id,played);
 }

 function receive(event){
  const data=event.data;
  if(disposed || data?.type!=='SOLAR_PUSH_ARRIVAL' || data.userId!==userId || !data.id)return;
  const {id,deadline}=data,port=event.ports?.[0];
  const reply=played=>port?.postMessage({played});
  // Other tabs receive only the ID so they won't replay a system alert later.
  if(!port || results.has(id) || !ready() || !Number.isFinite(deadline) || Date.now()>=deadline){
   if(!results.has(id))remember(id,false);
   reply(results.get(id));
  }else{
   const previous=waiting.get(id);
   if(previous){
    clearTimeout(previous.timer);
    previous.reply(false);
   }
   const timer=setTimeout(()=>remember(id,false),deadline-Date.now());
   waiting.set(id,{deadline,timer,reply});
  }
  if(focused())onPush(id);
 }

 worker?.addEventListener('message',receive);
 return {
  notify,
  dispose(){
   disposed=true;
   worker?.removeEventListener('message',receive);
   for(const id of waiting.keys())remember(id,false);
   results.clear();
  }
 };
}
