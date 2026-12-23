import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
test('notification opens the cash request, installation task and rejects another account',async()=>{
 const handlers={},opened=[];
 const uid='11111111-1111-1111-1111-111111111111',transfer='22222222-2222-2222-2222-222222222222';
 const context=vm.createContext({URL,self:{location:{origin:'https://solar.example'},addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}}});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 vm.runInContext('pushIdentity=async()=>"'+uid+'"',context);
 const click=async data=>{let done;handlers.notificationclick({notification:{data,close(){}},waitUntil:p=>done=p});await done};
 await click({userId:uid,transferId:transfer});assert.equal(new URL(opened[0]).searchParams.get('section'),'cashTransfers');assert.equal(new URL(opened[0]).searchParams.get('transfer'),transfer);
 await click({userId:uid,jobId:42});assert.equal(new URL(opened[1]).searchParams.get('job'),'42');
 await click({userId:uid,jobId:44,event:'warehouse_new'});assert.equal(new URL(opened[2]).searchParams.get('section'),'warehouse');assert.equal(new URL(opened[2]).searchParams.get('job'),'44');
 await click({userId:uid,event:'inbound_receipt_pending',inboundReceiptId:transfer});assert.equal(new URL(opened[3]).searchParams.get('section'),'warehouse');assert.equal(new URL(opened[3]).searchParams.get('inbound'),transfer);
 await click({userId:'another-account',jobId:43});assert.equal(opened.length,4);
});
test('warehouse push requests audible notification and routes ready systems to the office',async()=>{
 const handlers={},shown=[],opened=[],uid='11111111-1111-1111-1111-111111111111';
 const context=vm.createContext({URL,self:{location:{origin:'https://solar.example'},addEventListener:(n,fn)=>handlers[n]=fn,registration:{showNotification:async(t,o)=>shown.push({t,o})},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}}});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);vm.runInContext('pushIdentity=async() => "'+uid+'"',context);
 let done;handlers.push({data:{json:()=>({id:'notice',userId:uid,event:'warehouse_new',jobId:1})},waitUntil:p=>done=p});await done;
 assert.equal(shown[0].o.requireInteraction,true);assert.equal(shown[0].o.silent,false);assert.equal(shown[0].o.renotify,true);assert.equal(shown[0].o.vibrate[0],200);
 handlers.notificationclick({notification:{data:{userId:uid,event:'warehouse_ready',invoiceKind:'system',jobId:2},close(){}},waitUntil:p=>done=p});await done;
 assert.equal(new URL(opened[0]).searchParams.get('section'),'installations');
});

test('stock transfer push opens source preparation without opening cash transfers',async()=>{
 const handlers={},shown=[],opened=[],uid='11111111-1111-1111-1111-111111111111',id='33333333-3333-3333-3333-333333333333';
 const context=vm.createContext({URL,self:{location:{origin:'https://solar.example'},addEventListener:(n,fn)=>handlers[n]=fn,registration:{showNotification:async(t,o)=>shown.push({t,o})},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}}});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);vm.runInContext('pushIdentity=async()=>"'+uid+'"',context);
 let done;handlers.push({data:{json:()=>({id:'notice',userId:uid,event:'stock_transfer_pending',stockTransferId:id})},waitUntil:p=>done=p});await done;
 assert.equal(shown[0].o.silent,false);assert.equal(shown[0].o.data.stockTransferId,id);assert.equal(shown[0].o.requireInteraction,true);assert.equal(shown[0].o.renotify,true);
 handlers.notificationclick({notification:{data:shown[0].o.data,close(){}},waitUntil:p=>done=p});await done;
 assert.equal(new URL(opened[0]).searchParams.get('section'),'warehouse');assert.equal(new URL(opened[0]).searchParams.get('stockTransfer'),id);assert.equal(new URL(opened[0]).searchParams.get('transfer'),null);
});

test('system profit request pushes open the exact recipient or sender request for the bound account',async()=>{
 const handlers={},shown=[],opened=[];
 const userId='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
 const context=vm.createContext({URL,self:{location:{origin:'https://solar.example'},addEventListener:(n,fn)=>handlers[n]=fn,registration:{showNotification:async(t,o)=>shown.push(o)},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(new URL(url))}}});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 vm.runInContext('pushIdentity=async()=>"'+userId+'"',context);
 const push=async data=>{let done;handlers.push({data:{json:()=>data},waitUntil:p=>done=p});await done;};
 const click=async data=>{let done;handlers.notificationclick({notification:{data,close(){}},waitUntil:p=>done=p});await done;};
 for(const event of ['profit_transfer_requested','profit_transfer_decided']){
  await push({id:'notice',event,userId,profitTransferRequestId:id});
  assert.equal(shown.at(-1).renotify,true);
  await click(shown.at(-1).data);
  assert.equal(opened.at(-1).search,'?section=profit&profitTab=transfers&profitRequest='+id);
 }
 await click({userId,event:'profit_transfer_decided',profitTransferRequestId:'---'});
 assert.equal(opened.at(-1).search,'?section=profit&profitTab=transfers');
 await click({userId,event:'profit_settlement_approved',profitTransferRequestId:id});
 assert.equal(opened.at(-1).search,'?section=profit&profitTab=settlements');
 await push({userId:id,event:'profit_transfer_requested',profitTransferRequestId:id});
 await click({userId:id,event:'profit_transfer_requested',profitTransferRequestId:id});
 assert.equal(opened.length,4);assert.equal(shown.length,2);
});

function workerHarness({windows=[],userId='11111111-1111-4111-8111-111111111111'}={}){
 const handlers={},shown=[],opened=[];
 const identity={userId};
 const context=vm.createContext({
  URL,MessageChannel,setTimeout,clearTimeout,identity,
  self:{
   location:{origin:'https://solar.example'},
   addEventListener:(event,handler)=>{handlers[event]=handler;},
   clients:{matchAll:async()=>windows,openWindow:async url=>opened.push(new URL(url))},
   registration:{showNotification:async (title,options)=>shown.push({title,options})}
  }
 });
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 vm.runInContext('pushIdentity=async()=>identity.userId',context);
 const dispatch=async (type,info)=>{
  let done;
  handlers[type]({...info,waitUntil:p=>{done=p;}});
  await done;
 };
 const push=data=>dispatch('push',{data:{json:()=>data}});
 const click=data=>dispatch('notificationclick',{notification:{data,close(){}}});
 return {identity,shown,opened,push,click,userId};
}

test('generic device alerts open only the bound account’s exact notification, including when a tab closes',async()=>{
 const id='22222222-2222-4222-8222-222222222222';
 const tab={url:'https://solar.example/',navigate:async()=>null};
 const {userId,shown,opened,push,click,identity}=workerHarness({windows:[tab]});
 for(const event of ['purchase_received','wholesale_prices_updated','system_prices_updated','announcement','test']){
  await push({id,userId,event});
  await click(shown.at(-1).options.data);
  assert.equal(opened.at(-1).search,'?notice='+id);
 }
 await click({id:'invalid',userId});
 assert.equal(opened.at(-1).search,'');
 identity.userId=null;
 await click({id,userId});
 await click({id,userId:null});
 assert.equal(opened.length,6);
});

test('worker silences only a confirmed foreground chime, preserves native fallback and rechecks identity',async()=>{
 let reply=true,inbox,requested=0;
 const messages=[];
 const focused={visibilityState:'visible',focused:true,postMessage(message,ports){
  requested++;
  assert.deepEqual(Object.keys(message).sort(),['deadline','id','type','userId']);
  if(reply==='logout')inbox.identity.userId=null;
  if(reply!=='timeout')ports[0].postMessage({played:reply});
  ports[0].close();
 }};
 const hidden={visibilityState:'hidden',focused:false,postMessage:message=>messages.push(message)};
 inbox=workerHarness({windows:[hidden,focused]});
 const notice={id:'n1',event:'warehouse_new',userId:inbox.userId,title:'private title',body:'private details'};
 await inbox.push(notice);
 assert.equal(inbox.shown[0].options.silent,true);
 assert.equal('vibrate' in inbox.shown[0].options,false,'silent + vibration is invalid in browsers');
 assert.deepEqual(Object.keys(messages[0]).sort(),['id','type','userId']);
 reply=false;
 await inbox.push({...notice,id:'n2'});
 assert.equal(inbox.shown[1].options.silent,false);
 assert.ok(inbox.shown[1].options.vibrate.length);
 reply='timeout';
 await inbox.push({...notice,id:'n3'});
 assert.equal(inbox.shown[2].options.silent,false);
 focused.visibilityState='hidden';
 focused.postMessage=message=>messages.push(message);
 await inbox.push({...notice,id:'n4'});
 assert.equal(requested,3);
 assert.equal(inbox.shown[3].options.silent,false);
 focused.visibilityState='visible';
 focused.postMessage=(_message,ports)=>{
  inbox.identity.userId=null;
  ports[0].postMessage({played:true});
  ports[0].close();
 };
 await inbox.push({...notice,id:'n5'});
 assert.equal(inbox.shown.length,4);
});

test('duplicate push deliveries share a single phone alert and a failed delivery can retry',async()=>{
 const handlers={},shown=[];
 let fail=true;
 const self={location:{origin:'https://solar.example'},addEventListener:(name,handler)=>handlers[name]=handler,
  clients:{matchAll:async()=>[]},registration:{
   getNotifications:async({tag})=>tag==='solar-already-shown'?[{data:{userId:'recipient',event:'warehouse_new'}}]:[],
   async showNotification(title,{data}){
    if(data.id==='retry'&&fail){fail=false;throw Error('notification unavailable');}
    shown.push(data.id);
   }
  }};
 const context=vm.createContext({URL,self});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 vm.runInContext('pushIdentity=async()=>"recipient"',context);
 function deliver(id,userId='recipient'){
  let done;
  handlers.push({data:{json:()=>({id,userId,event:'warehouse_new'})},waitUntil:p=>done=p});
  return done;
 }
 await Promise.all([deliver('one'),deliver('one'),deliver('one')]);
 await deliver('one');
 await deliver('already-shown');
 await deliver('two','other');
 await deliver('two');
 await assert.rejects(deliver('retry'));
 await deliver('retry');
 assert.deepEqual(shown,['one','two','retry']);
});
