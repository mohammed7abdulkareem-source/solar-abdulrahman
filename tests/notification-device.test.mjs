import test from 'node:test';
import assert from 'node:assert/strict';
import {previewDeviceSound} from '../app/notification-device.mjs';
import {notificationRefresh} from '../app/notification-refresh.mjs';
import {notificationSoundSource,setNotificationSoundSource,watchNotificationSound,notificationSoundOptions} from '../app/notification-sound.mjs';

function globals(t,values){
 for(const [name,value] of Object.entries(values)){
  const previous=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  t.after(()=>{
   if(previous)Object.defineProperty(globalThis,name,previous);
   else delete globalThis[name];
  });
 }
}

test('preview invokes only the native notification API with sound, without requesting permissions or writing an inbox row',async t=>{
 const shown=[],permission={permission:'denied'};
 const reg={active:{},showNotification:(...args)=>shown.push(args)};
 globals(t,{Notification:permission,navigator:{serviceWorker:{getRegistration:async()=>reg}}});
 await assert.rejects(previewDeviceSound());
 permission.permission='granted';
 await previewDeviceSound();
 assert.equal(shown.length,1);
 const [,options]=shown[0];
 assert.equal(options.silent,false);
 assert.equal(options.renotify,true);
 assert.ok(options.tag);
 assert.ok(!options.data);
 reg.active=null;
 await assert.rejects(previewDeviceSound());
 assert.equal(shown.length,1);
});

test('source is per user, defaults to phone, and does not overwrite local audio preferences',t=>{
 const values=new Map([['solar-notification-audio:a','{"tone":"gentle","volume":25}']]);
 globals(t,{window:new EventTarget(),localStorage:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)}});
 let changes=0;
 const stop=watchNotificationSound('a',()=>changes++);
 assert.equal(notificationSoundSource('a'),'device');
 assert.equal(setNotificationSoundSource('a','app'),true);
 assert.equal(notificationSoundSource('a'),'app');
 assert.equal(notificationSoundSource('b'),'device');
 setNotificationSoundSource('b','app');
 assert.equal(changes,1);
 values.set('solar-notification-source:a','unexpected');
 window.dispatchEvent(Object.assign(new Event('storage'),{key:'solar-notification-source:a'}));
 assert.equal(changes,2);
 assert.equal(notificationSoundSource('a'),'device');
 assert.deepEqual(notificationSoundOptions('a'),{tone:'gentle',volume:25,confirmations:true});
 stop();
});

test('fast disconnected fallback, slow healthy polling, immediate rejoin, batched resume and no background polling',()=>{
 let poll,pending,visible=true;
 const calls=[];
 const clock={
  setInterval(fn,ms){poll={fn,ms};return poll;},
  clearInterval(handle){if(poll===handle)poll=null;},
  setTimeout(fn,ms){assert.ok(!pending);pending={fn,ms};return pending;},
  clearTimeout(handle){if(pending===handle)pending=null;}
 };
 function flush(){const entry=pending;pending=null;entry.fn();}
 const sync=notificationRefresh({clock,visible:()=>visible,refresh:()=>calls.push('data'),checkDevice:()=>calls.push('device')});
 assert.equal(poll.ms,10000);
 sync.status('SUBSCRIBED');
 assert.equal(poll.ms,60000);
 assert.ok(!pending);
 sync.schedule();sync.schedule(true);sync.schedule(true);poll.fn();
 assert.ok(pending.ms<500);
 flush();
 assert.deepEqual(calls,['data','device']);
 sync.status('CHANNEL_ERROR');
 assert.equal(poll.ms,10000);
 poll.fn();flush();
 sync.status('SUBSCRIBED');
 flush();
 assert.deepEqual(calls,['data','device','data','data']);
 sync.schedule(true);
 visible=false;
 flush();poll.fn();
 assert.ok(!pending);
 assert.equal(calls.length,4);
 visible=true;
 sync.schedule(true);
 sync.stop();sync.status('CLOSED');
 assert.ok(!pending&&!poll);
});
