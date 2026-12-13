export const soundKey=userId=>'solar-notification-sound:'+userId;
const optionsKey=userId=>'solar-notification-audio:'+userId;
const temporarySettings=new Map();

export const notificationTones=[
 {id:'classic',label:'كلاسيكية',notes:[740,988,740],interval:.17,level:.2},
 {id:'gentle',label:'هادئة',notes:[523,659],interval:.25,level:.15},
 {id:'clear',label:'واضحة',notes:[784,988,1175],interval:.15,level:.24}
];

function setting(key){
 if(temporarySettings.has(key))return temporarySettings.get(key);
 try{return localStorage.getItem(key);}catch{return null;}
}

function storeSetting(userId,key,value){
 stopPreview();
 let saved=true;
 try{
  localStorage.setItem(key,value);
  temporarySettings.delete(key);
 }catch{
  temporarySettings.set(key,value);
  saved=false;
 }
 window.dispatchEvent(new CustomEvent('solar-sound-setting',{detail:{userId,enabled:soundEnabled(userId)}}));
 return saved;
}

export function soundEnabled(userId){
 return setting(soundKey(userId))==='on';
}

export function setSoundEnabled(userId,enabled){
 return storeSetting(userId,soundKey(userId),enabled?'on':'off');
}

function validOptions(options){
 const tone=notificationTones.find(choice=>choice.id===options?.tone) || notificationTones[0];
 const volume=Number.isFinite(options?.volume)?Math.max(5,Math.min(100,Math.round(options.volume))):70;
 return {tone:tone.id,volume,confirmations:options?.confirmations!==false};
}

export function notificationSoundOptions(userId){
 let options;
 try{options=JSON.parse(setting(optionsKey(userId)));}catch{/* Use the original tone for damaged preferences. */}
 return validOptions(options);
}

export function setNotificationSoundOptions(userId,changes){
 const options=validOptions({...notificationSoundOptions(userId),...changes});
 return storeSetting(userId,optionsKey(userId),JSON.stringify(options));
}

export function watchNotificationSound(userId,listener){
 const keys=[soundKey(userId),optionsKey(userId)];
 const changed=event=>{
  if(event.detail?.userId===userId)listener();
 };
 const sync=event=>{
  if(event.key!==null&&!keys.includes(event.key))return;
  for(const key of keys)if(!event.key||event.key===key)temporarySettings.delete(key);
  listener();
 };
 window.addEventListener('storage',sync);
 window.addEventListener('solar-sound-setting',changed);
 return ()=>{
  window.removeEventListener('storage',sync);
  window.removeEventListener('solar-sound-setting',changed);
 };
}

let context=null;
let lastAlert=null;
let account=null;
const previewNotes=new Set();

function stopPreview(){
 for(const oscillator of previewNotes)oscillator.stop();
 previewNotes.clear();
}

export function bindSoundUser(userId){
 const binding={userId};
 account=binding;
 return ()=>{
  if(account===binding){
   stopPreview();
   account=null;
  }
 };
}

export function isNotificationSoundReady(){
 return context?.state==='running';
}

export async function unlockNotificationSound(){
 if(isNotificationSoundReady())return true;
 let timer;
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)return false;
  if(!context||context.state==='closed')context=new Audio();
  // Browsers can leave resume() pending until the next gesture. Never queue
  // a chime behind a future tap or hold the push-permission controls open.
  return await Promise.race([
   context.resume().then(isNotificationSoundReady),
   new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1200);})
  ]);
 }catch{return false;}
 finally{clearTimeout(timer);}
}

export async function playNotificationSound(userId,{preview=false}={}){
 const binding=account;
 const owner=userId||binding?.userId;
 const options=owner?notificationSoundOptions(owner):validOptions(null);
 if(!userId&&!options.confirmations)return false;
 // Only direct previews and confirmation gestures may unlock audio. Never
 // replay a background notification when someone next touches the screen.
 if(userId&&!preview){
  if(!isNotificationSoundReady()||!soundEnabled(userId))return false;
  if(lastAlert?.userId===userId&&performance.now()-lastAlert.at<900)return false;
 }else if(!await unlockNotificationSound())return false;
 if(binding!==account)return false;
 if(preview&&!soundEnabled(userId)&&!options.confirmations)return false;
 const tone=notificationTones.find(choice=>choice.id===options.tone);
 try{
  stopPreview();
  const start=context.currentTime;
  tone.notes.forEach((frequency,index)=>{
   const oscillator=context.createOscillator();
   const gain=context.createGain();
   const at=start+index*tone.interval;
   oscillator.type='sine';
   oscillator.frequency.value=frequency;
   gain.gain.setValueAtTime(0,at);
   gain.gain.linearRampToValueAtTime(tone.level*options.volume/100,at+.02);
   gain.gain.exponentialRampToValueAtTime(.001,at+tone.interval-.02);
   oscillator.connect(gain);
   gain.connect(context.destination);
   oscillator.start(at);
   oscillator.stop(at+tone.interval);
   if(preview){
    previewNotes.add(oscillator);
    oscillator.onended=()=>previewNotes.delete(oscillator);
   }
  });
  if(userId&&!preview)lastAlert={userId,at:performance.now()};
  return true;
 }catch{return false;}
}

export function createNoticeTracker(){
 const ids=new Set();
 let initialized=false;
 return {
  baseline(rows){
   rows.forEach(r=>ids.add(r.id));
   initialized=true;
  },
  receive(rows,realtime=false){
   const fresh=[];
   for(const row of rows){
    if(!ids.has(row.id))fresh.push(row);
    ids.add(row.id);
   }
   if(ids.size>1000){
    const recent=[...ids].slice(-500);
    ids.clear();
    recent.forEach(id=>ids.add(id));
   }
   // A realtime insert can arrive before the initial inbox query completes.
   // That insert is new, but must not turn the first poll into a sound replay.
   if(!initialized&&!realtime){
    initialized=true;
    return [];
   }
   return fresh;
  }
 };
}
