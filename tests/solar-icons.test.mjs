import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const site='https://solar.example';
const load=url=>readFileSync(new URL('../public'+new URL(url,site).pathname,import.meta.url));
const manifest=JSON.parse(load('/manifest.webmanifest'));

test('the AZM artwork keeps the installed application identity and includes a separate Android adaptive icon',()=>{
 assert.equal(manifest.id,'/');
 assert.equal(manifest.name,'عبدالرحمن سولار');
 assert.equal(manifest.short_name,manifest.name);
 assert.equal(manifest.start_url,'/');
 assert.ok(manifest.icons.some(i=>i.purpose==='maskable'&&i.sizes==='512x512'));
 for(const size of [192,512])assert.ok(manifest.icons.some(i=>i.purpose==='any'&&i.sizes===size+'x'+size));
 for(const {src,sizes} of [...manifest.icons,{src:'/apple-touch-icon.png',sizes:'180x180'},{src:'/icon-32.png',sizes:'32x32'}]){
  const image=load(src);
  assert.equal(image.toString('ascii',1,4),'PNG');
  assert.equal(image.readUInt32BE(16)+'x'+image.readUInt32BE(20),sizes);
 }
});
test('the worker refreshes the installed icons and caches the same badge used for device sound previews',async()=>{
 const handlers={},cached=[];
 const self={location:{origin:site},addEventListener:(name,fn)=>{handlers[name]=fn;},skipWaiting(){}};
 const caches={open:async()=>({addAll:async entries=>{cached.push(...entries);}})};
 class LocalRequest extends Request{constructor(url,options){super(new URL(url,site),options);}}
 runInNewContext(load('/sw.js').toString(),{self,caches,Request:LocalRequest});
 let done;
 handlers.install({waitUntil(task){done=task;}});
 await done;
 const resources=cached.map(r=>r.url);
 for(const path of [...manifest.icons.map(icon=>icon.src),'/azm-badge.png','/azm-solar.svg']){
  assert.ok(resources.includes(new URL(path,site).href));
 }
 for(const entry of cached){
  assert.equal(entry.cache,'reload');
  assert.ok(load(entry.url).length>0);
 }
 assert.equal(load('/azm-badge.png')[25],6,'RGBA badge keeps a transparent background');
});
