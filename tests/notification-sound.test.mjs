import test from 'node:test';
import assert from 'node:assert/strict';
import {
 bindSoundUser,createNoticeTracker,isNotificationSoundReady,notificationSoundOptions,notificationTones,
 playNotificationSound,setNotificationSoundOptions,setSoundEnabled,soundEnabled,soundKey,
 unlockNotificationSound,watchNotificationSound
} from '../app/notification-sound.mjs';
test('new notifications alert once across realtime and poll, without replaying old history',()=>{
 const seen=createNoticeTracker();seen.baseline([{id:'old'}]);
 assert.deepEqual(seen.receive([{id:'new',event:'warehouse_new'}]).map(n=>n.id),['new']);
 assert.deepEqual(seen.receive([{id:'old'},{id:'new'}]),[]);
 assert.deepEqual(seen.receive([{id:'newer'},{id:'new'}]).map(n=>n.id),['newer']);
 const cold=createNoticeTracker();assert.deepEqual(cold.receive([{id:'old'}]),[]);
});

test('an early realtime event does not mark the unseen inbox as a new batch',()=>{
 const seen=createNoticeTracker();
 assert.deepEqual(seen.receive([{id:'new'},{id:'new'}],true),[{id:'new'}]);
 assert.deepEqual(seen.receive([{id:'new'},{id:'history'}]),[]);
 assert.deepEqual(seen.receive([{id:'newer'},{id:'new'}]),[{id:'newer'}]);
});

function withSettings(t){
 const previousWindow=globalThis.window;
 const previousStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const values=new Map();
 globalThis.window=new EventTarget();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>values.get(key)??null,
  setItem:(key,value)=>values.set(key,value)
 }});
 t.after(()=>{
  if(previousWindow)globalThis.window=previousWindow;
  else delete globalThis.window;
  if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);
  else delete globalThis.localStorage;
 });
 return values;
}

test('settings preserve the warehouse switch and isolate the owner, account and tab',t=>{
 const values=withSettings(t);
 values.set(soundKey('owner'),'on');
 assert.equal(soundEnabled('owner'),true);
 assert.deepEqual(notificationSoundOptions('owner'),{tone:'classic',volume:70,confirmations:true});
 let calls=0;
 const stop=watchNotificationSound('owner',()=>{calls++;});
 setNotificationSoundOptions('owner',{tone:'gentle',volume:35});
 setNotificationSoundOptions('owner',{confirmations:false});
 setSoundEnabled('owner',false);
 assert.equal(values.get(soundKey('owner')),'off');
 assert.deepEqual(notificationSoundOptions('owner'),{tone:'gentle',volume:35,confirmations:false});
 setSoundEnabled('other',true);
 assert.equal(calls,3);
 assert.equal(notificationSoundOptions('other').tone,'classic');
 const event=Object.assign(new Event('storage'),{key:soundKey('owner')});
 window.dispatchEvent(event);
 stop();
 window.dispatchEvent(event);
 assert.equal(calls,4);
 values.set('solar-notification-audio:other','broken');
 assert.equal(notificationSoundOptions('other').volume,70);
 setNotificationSoundOptions('other',{tone:'bad',volume:9999});
 assert.deepEqual(notificationSoundOptions('other'),{tone:'classic',volume:100,confirmations:true});
});

test('blocked audio never queues a missed alert and confirmation sound respects the active account',async t=>{
 withSettings(t);
 const notes=[],levels=[];
 let audio;
 window.AudioContext=class{
  constructor(){audio=this;this.state='suspended';this.currentTime=0;}
  async resume(){this.state='running';}
  createOscillator(){return {frequency:{},connect(){},start(){notes.push(this.frequency.value);},stop(){}};}
  createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(v){levels.push(v);},exponentialRampToValueAtTime(){}},connect(){}};}
 };
 const clear=bindSoundUser('test');
 setSoundEnabled('test',true);
 setNotificationSoundOptions('test',{tone:'gentle',volume:20,confirmations:false});
 assert.equal(await playNotificationSound('test'),false);
 assert.equal(await unlockNotificationSound(),true);
 assert.equal(isNotificationSoundReady(),true);
 assert.deepEqual(notes,[]);
 assert.equal(await playNotificationSound('test'),true);
 assert.equal(await playNotificationSound('test'),false);
 assert.equal(await playNotificationSound(),false);
 assert.deepEqual(notes,[523,659]);
 assert.deepEqual(levels,[.06,.06]);
 setNotificationSoundOptions('test',{confirmations:true});
 setSoundEnabled('test',false);
 assert.equal(await playNotificationSound(),true);
 assert.deepEqual(levels.slice(-2),[.03,.03],'save confirmation keeps the gentler level');
 const second=bindSoundUser('other');
 clear();
 assert.equal(await playNotificationSound(),true);
 assert.deepEqual(notes.slice(-3),[740,988,740]);
 audio.state='suspended';
 assert.equal(await playNotificationSound('other'),false);
 assert.equal(audio.state,'suspended');
 second();
 audio.state='closed';
});

test('a two-note phone chime respects volume, preview, mute, and headroom for a simultaneous save',async t=>{
 withSettings(t);
 let audio;
 const voices=[];
 window.AudioContext=class{
  constructor(){audio=this;this.state='suspended';this.currentTime=0;}
  async resume(){this.state='running';}
  createOscillator(){
   const voice={frequency:{},connect(){},start(at){this.at=at;},stop(end=0){this.end=end;}};
   voices.push(voice);
   return voice;
  }
  createGain(){
   const voice=voices.at(-1);
   voice.decay=[];
   return {gain:{
    setValueAtTime(){},
    linearRampToValueAtTime(v){voice.peak=v;},
    exponentialRampToValueAtTime(v,at){voice.decay.push({v,at});}
   },connect(){}};
  }
 };
 const release=bindSoundUser('phone');
 t.after(()=>{release();audio.state='closed';});
 setSoundEnabled('phone',true);
 setNotificationSoundOptions('phone',{tone:'chime',volume:100});
 assert.equal(notificationSoundOptions('phone').tone,'chime');
 assert.equal(await playNotificationSound('phone',{preview:true}),true);
 assert.deepEqual(voices.map(v=>v.frequency.value),[880,1319]);
 assert.equal(voices[0].end,voices[1].at);
 assert.ok(voices[1].end<.6);
 const peak=voices[0].peak;
 assert.ok(peak>.3);
 assert.ok(voices[0].decay[0].v>=peak*.5&&voices[0].decay[0].at>=.06);
 assert.ok(voices[0].decay.at(-1).v<=.001);
 setNotificationSoundOptions('phone',{volume:50});
 assert.ok(voices.every(v=>v.end===0),'changing volume stops the previous preview');
 assert.equal(await playNotificationSound('phone'),true);
 assert.equal(voices.at(-1).peak,peak/2);
 assert.equal(await playNotificationSound(),true);
 assert.ok(voices.at(-1).peak<peak/2);
 assert.equal(await playNotificationSound(),true);
 assert.deepEqual(voices.filter(v=>v.end>0).map(v=>v.frequency.value),[880,1319,880,1319]);
 const maxSave=Math.max(...notificationTones.map(tone=>tone.level));
 for(const tone of notificationTones){
  assert.ok(tone.alertLevel+maxSave<.8);
  assert.ok(tone.alertLevel>tone.level);
 }
 setSoundEnabled('phone',false);
 setNotificationSoundOptions('phone',{confirmations:false});
 assert.equal(await playNotificationSound('phone',{preview:true}),false);
 assert.ok(voices.every(v=>v.end===0));
});
