export const soundKey=userId=>'solar-notification-sound:'+userId;
const optionsKey=userId=>'solar-notification-audio:'+userId;
const sourceKey=userId=>'solar-notification-source:'+userId;
const temporarySettings=new Map();

export const notificationTones=[
 {id:'classic',label:'كلاسيكية',notes:[740,988,740],interval:.17,level:.2,alertLevel:.4},
 {id:'gentle',label:'هادئة',notes:[523,659],interval:.25,level:.15,alertLevel:.3},
 {id:'clear',label:'واضحة',notes:[784,988,1175],interval:.15,level:.24,alertLevel:.48},
 {id:'chime',label:'رنين',notes:[880,1319],interval:.18,tail:.13,level:.22,alertLevel:.44}
];

function setting(key){
 if(temporarySettings.has(key))return temporarySettings.get(key);
 try{return localStorage.getItem(key);}catch{return null;}
}

function storeSetting(userId,key,value){
 stopNotes(alertNotes);
 stopNotes(saveNotes);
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

// The native channel is preferred only on devices receiving Web Push.
// Keep the existing tone, volume and local mute independent of that choice.
export function notificationSoundSource(userId){
 return setting(sourceKey(userId))==='app'?'app':'device';
}

export function setNotificationSoundSource(userId,source){
 return storeSetting(userId,sourceKey(userId),source==='app'?'app':'device');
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
 const keys=[soundKey(userId),optionsKey(userId),sourceKey(userId)];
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
// One alert and one quieter confirmation can play together. Repeated taps
// replace a sequence rather than stacking gain on small phone speakers.
const alertNotes=new Set(),saveNotes=new Set();

function stopNotes(notes){
 for(const oscillator of notes)oscillator.stop();
 notes.clear();
}

export function bindSoundUser(userId){
 const binding={userId};
 account=binding;
 return ()=>{
  if(account===binding){
   stopNotes(alertNotes);
   stopNotes(saveNotes);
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
 const alert=Boolean(userId&&(!preview||soundEnabled(userId)));
 if(preview&&!alert&&!options.confirmations)return false;
 const tone=notificationTones.find(choice=>choice.id===options.tone);
 const notes=alert?alertNotes:saveNotes;
 const peak=(alert?tone.alertLevel:tone.level)*options.volume/100;
 try{
  stopNotes(notes);
  const start=context.currentTime;
  tone.notes.forEach((frequency,index)=>{
   const oscillator=context.createOscillator();
   const gain=context.createGain();
   const at=start+index*tone.interval;
   const end=at+tone.interval+(index===tone.notes.length-1?tone.tail||0:0);
   oscillator.type='sine';
   oscillator.frequency.value=frequency;
   gain.gain.setValueAtTime(0,at);
   gain.gain.linearRampToValueAtTime(peak,at+(alert ? .01 : .02));
   // Sustain the audible part of an alert before the soft decay. The save
   // cue retains its short, low-level envelope even at full alert volume.
   if(alert)gain.gain.exponentialRampToValueAtTime(peak*.6,at+tone.interval*.42);
   gain.gain.exponentialRampToValueAtTime(alert ? .0001 : .001,end-.02);
   oscillator.connect(gain);
   gain.connect(context.destination);
   oscillator.start(at);
   oscillator.stop(end);
   notes.add(oscillator);
   oscillator.onended=()=>notes.delete(oscillator);
  });
  if(userId&&!preview)lastAlert={userId,at:performance.now()};
  return true;
 }catch{stopNotes(notes);return false;}
}

export function createNoticeTracker(){
 const ids=new Set();
 let initialized=false;
 return {
  has(id){return ids.has(id);},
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
