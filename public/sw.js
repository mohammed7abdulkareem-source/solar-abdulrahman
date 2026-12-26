const CACHE='abdulrahman-solar-v4-5-1';
const CORE=['/manifest.webmanifest','/icon-32.png?v=azm1','/icon-192.png?v=azm1','/icon-512.png?v=azm1','/icon-maskable.png?v=azm1','/apple-touch-icon.png?v=azm1','/azm-badge.png','/azm-solar.svg','/fonts/noto-naskh-arabic-regular.woff2','/fonts/noto-naskh-arabic-bold.woff2'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(CORE.map(src=>new Request(src,{cache:'reload'})))));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('abdulrahman-solar-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()))});
// Never cache authenticated data or HTML; an offline screen must not show stale accounts.
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||!CORE.includes(url.pathname+url.search))return;
 event.respondWith(caches.open(CACHE).then(cache=>cache.match(event.request)).then(file=>file||fetch(event.request)).catch(()=>fetch(event.request)));
});

// Persist only the account binding; never store session tokens in the worker.
function pushIdentity(userId,write=false,expectedUserId){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('solar-push-device',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('settings');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result,tx=db.transaction('settings',write?'readwrite':'readonly'),store=tx.objectStore('settings');
   let value=null;const op=store.get('user');
   op.onsuccess=()=>{value=op.result;if(write&&(expectedUserId===undefined||value===expectedUserId)){store.put(userId,'user');value=userId;}};
   tx.oncomplete=()=>{db.close();resolve(value)};tx.onerror=()=>{db.close();reject(tx.error)};
  };
 });
}
self.addEventListener('message',event=>{
 if(event.data?.type!=='SOLAR_PUSH_USER')return;
 const userId=event.data.userId;
 if(userId!==null&&(typeof userId!=='string'||!/^[0-9a-f-]{36}$/i.test(userId)))return;
 event.waitUntil(pushIdentity(userId,true,event.data.expectedUserId).then(()=>event.ports[0]?.postMessage({ok:true})).catch(()=>event.ports[0]?.postMessage({ok:false})));
});
// A successful in-app chime replaces the native sound, never the visible
// notification. Ask only the focused window and give the OS priority when
// its inbox cannot confirm this row quickly (offline, muted, old app, etc.).
async function foregroundSound({id,userId}){
 if(!id)return false;
 const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const focused=windows.find(w=>w.focused && w.visibilityState==='visible');
 const message={type:'SOLAR_PUSH_ARRIVAL',userId,id};
 for(const client of windows){
  if(client!==focused){
   try{client.postMessage(message);}catch{/* Tab may have just closed. */}
  }
 }
 if(!focused || typeof MessageChannel==='undefined')return false;
 return new Promise(resolve=>{
  const channel=new MessageChannel();
  function finish(played){
   clearTimeout(timer);
   channel.port1.close();
   resolve(played);
  }
  const timer=setTimeout(()=>finish(false),750);
  channel.port1.onmessage=event=>finish(event.data?.played===true);
  try{focused.postMessage({...message,deadline:Date.now()+650},[channel.port2]);}
  catch{finish(false);}
 });
}
// Re-delivery of the same push should not ring a second time. Separate
// movements, channels and accounts always have independent identities.
const activePushes=new Map();
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let data;try{data=event.data?.json()}catch{return}
  if(!data?.userId||await pushIdentity()!==data.userId)return;
  const tag='solar-'+data.id,key=JSON.stringify([data.userId,data.event,data.id]);
  if(data.id&&activePushes.has(key))return activePushes.get(key);
  const delivery=(async()=>{
   if(data.id&&self.registration.getNotifications){
    const current=await self.registration.getNotifications({tag}).catch(()=>[]);
    if(current.some(n=>n.data?.userId===data.userId&&n.data?.event===data.event))return;
   }
   const played=await foregroundSound(data).catch(()=>false);
   if(await pushIdentity()!==data.userId)return;
   await self.registration.showNotification(data.title||'عبدالرحمن سولار',{
    body:data.body||'لديك تحديث جديد في البرنامج',icon:'/icon-192.png?v=azm1',badge:'/azm-badge.png',
    tag,lang:'ar',dir:'rtl',data:{id:data.id,replacementId:data.replacementId,inboundReceiptId:data.inboundReceiptId,deleteRequestId:data.deleteRequestId,profitTransferRequestId:data.profitTransferRequestId,jobId:data.jobId,userId:data.userId,transferId:data.transferId,stockTransferId:data.stockTransferId,event:data.event,invoiceKind:data.invoiceKind},
    ...(played?{silent:true}:{silent:false,vibrate:[200,90,200]}),
    requireInteraction:['warehouse_new','warehouse_reopened','stock_transfer_pending','inbound_receipt_pending','replacement_pending','replacement_waiting'].includes(data.event),
    renotify:!!(data.event?.startsWith('replacement_')||data.event==='inbound_receipt_pending'||data.event?.startsWith('warehouse_')||data.event?.startsWith('stock_transfer_')||data.event?.startsWith('profit_'))
   });
  })();
  if(data.id){
   activePushes.set(key,delivery);
   if(activePushes.size>300)activePushes.delete(activePushes.keys().next().value);
  }
  try{await delivery;}catch(error){activePushes.delete(key);throw error;}
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const {id,jobId,userId,transferId,stockTransferId,replacementId,inboundReceiptId,deleteRequestId,profitTransferRequestId,event:noticeEvent,invoiceKind}=event.notification.data||{};
  if(!userId||await pushIdentity()!==userId)return;
  const url=new URL('/',self.location.origin);
  if(noticeEvent?.startsWith('replacement_')&&/^[1-9][0-9]{0,15}$/.test(replacementId)){
   url.searchParams.set('section','replacements');url.searchParams.set('replacement',String(replacementId));
  }
  else if(noticeEvent==='inbound_receipt_pending'&&/^[0-9a-f-]{36}$/i.test(inboundReceiptId)){url.searchParams.set('section','warehouse');url.searchParams.set('inbound',inboundReceiptId);}
  else if(deleteRequestId&&/^[0-9a-f-]{36}$/i.test(deleteRequestId)){url.searchParams.set('section','deletionRequests');url.searchParams.set('deleteRequest',deleteRequestId);}
  else if(stockTransferId&&/^[0-9a-f-]{36}$/i.test(stockTransferId)){url.searchParams.set('section','warehouse');url.searchParams.set('stockTransfer',stockTransferId);}
  else if(transferId&&/^[0-9a-f-]{36}$/i.test(transferId)){url.searchParams.set('section','cashTransfers');url.searchParams.set('transfer',transferId);}
  else if(noticeEvent==='profit_transfer_requested'||noticeEvent==='profit_transfer_decided'){
   url.searchParams.set('section','profit');url.searchParams.set('profitTab','transfers');
   if(typeof profitTransferRequestId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profitTransferRequestId))url.searchParams.set('profitRequest',profitTransferRequestId);
  }
  else if(noticeEvent?.startsWith('profit_')){url.searchParams.set('section','profit');url.searchParams.set('profitTab','settlements');}
  else if(jobId&&/^-?\d+$/.test(String(jobId))){url.searchParams.set('section',noticeEvent==='warehouse_ready'?(invoiceKind==='system'?'installations':'salesHistory'):noticeEvent?.startsWith('warehouse_')?'warehouse':'installations');url.searchParams.set('job',String(jobId));}
  else if(typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))url.searchParams.set('notice',id);
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  const existing=windows.find(w=>new URL(w.url).origin===self.location.origin);
  if(await pushIdentity()!==userId)return;
  if(existing){
   try{
    const destination=await existing.navigate(url.href);
    if(destination)return destination.focus();
   }catch{/* A closed tab can no longer be navigated. */}
  }
  if(await pushIdentity()===userId)return self.clients.openWindow(url.href);
 })());
});
