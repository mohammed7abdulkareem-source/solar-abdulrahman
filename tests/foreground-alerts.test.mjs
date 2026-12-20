import test from 'node:test';
import assert from 'node:assert/strict';
import {createForegroundAlerts} from '../app/foreground-alerts.mjs';
import {soundKey,unlockNotificationSound} from '../app/notification-sound.mjs';

function browser(t){
 const notes=[],settings=new Map(),serviceWorker=new EventTarget();
 const page={visibilityState:'visible',hasFocus:()=>true};
 class AudioContext {
  state='suspended';
  currentTime=0;
  async resume(){this.state='running';}
  createOscillator(){
   return {frequency:{},connect(){},start(){notes.push(this.frequency.value);},stop(){}};
  }
  createGain(){
   return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}};
  }
 }
 const env={navigator:{serviceWorker},document:page,window:{AudioContext},localStorage:{getItem:key=>settings.get(key)}};
 for(const [key,value] of Object.entries(env)){
  const before=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(()=>{
   if(before)Object.defineProperty(globalThis,key,before);
   else delete globalThis[key];
  });
 }
 function push(id,userId,waitMs=650){
  const replies=[];
  const ports=waitMs===null?[]:[{postMessage:answer=>replies.push(answer.played)}];
  const data={type:'SOLAR_PUSH_ARRIVAL',id,userId,deadline:Date.now()+waitMs};
  const event=Object.assign(new Event('message'),{ports,data});
  serviceWorker.dispatchEvent(event);
  return replies;
 }
 return {notes,settings,page,push};
}

test('native sound yields only to a successful, authorized foreground chime, whichever arrives first',async t=>{
 const {notes,settings,page,push}=browser(t);
 const rows=[];
 const alerts=createForegroundAlerts('user',{onPush:id=>rows.push(id)});
 t.after(()=>alerts.dispose());
 settings.set(soundKey('user'),'on');
 assert.deepEqual(push('other','another'),[]);
 assert.deepEqual(rows,[]);
 assert.deepEqual(push('suspended','user'),[false]);
 await unlockNotificationSound();
 await alerts.notify('suspended');
 assert.deepEqual(notes,[]);
 const reply=push('a','user');
 assert.deepEqual(reply,[]);
 await alerts.notify('a');
 assert.deepEqual(reply,[true]);
 await alerts.notify('a');
 assert.equal(notes.length,3);
 await alerts.notify('b');
 assert.deepEqual(push('b','user'),[true]);
 assert.equal(notes.length,3,'rapid updates share one chime');
 settings.set(soundKey('user'),'off');
 assert.deepEqual(push('muted','user'),[false]);
 settings.set(soundKey('user'),'on');
 page.visibilityState='hidden';
 assert.deepEqual(push('hidden','user',null),[]);
 page.visibilityState='visible';
 await alerts.notify('hidden');
 assert.deepEqual(push('hidden','user'),[false],'already covered by native push');
 const tooLate=push('no-access','user',5);
 await new Promise(resolve=>setTimeout(resolve,15));
 assert.deepEqual(tooLate,[false]);
 await alerts.notify('no-access');
 assert.deepEqual(push('no-access','user'),[false]);
 const pending=push('pending','user');
 alerts.dispose();
 assert.deepEqual(pending,[false]);
 assert.deepEqual(push('after','user'),[]);
});

test('device sound wins when registered, in either delivery order, without a second local chime',async t=>{
 const {settings,push}=browser(t);
 let registered=true;
 const confirmed=[];
 const alerts=createForegroundAlerts('phone',{onPush:id=>confirmed.push(id),deviceEnabled:()=>registered});
 t.after(()=>alerts.dispose());
 settings.set(soundKey('phone'),'on');
 await unlockNotificationSound();
 assert.deepEqual(push('worker-first','phone'),[false]);
 await alerts.notify('worker-first');
 await alerts.notify('live-first');
 assert.deepEqual(push('live-first','phone'),[false]);
 assert.deepEqual(confirmed,['worker-first','live-first']);
 registered=false;
 await alerts.notify('no-push');
 assert.deepEqual(push('no-push','phone'),[true],'without push use the enabled local tone');
 registered=true;
 settings.set('solar-notification-source:phone','app');
 const pending=push('local','phone');
 assert.deepEqual(pending,[]);
 await alerts.notify('local');
 assert.deepEqual(pending,[true]);
 settings.set('solar-notification-source:phone','device');
 assert.deepEqual(push('native-again','phone'),[false]);
});
