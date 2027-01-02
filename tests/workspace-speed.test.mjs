import test from 'node:test';
import assert from 'node:assert/strict';
import {readInvoiceStock,startInvoiceReads} from '../app/invoice-opening.mjs';
import {readNotificationPage} from '../app/notification-badge.mjs';

const fixture=()=>{
 const requests=[];
 const client={rpc(name,body){return {abortSignal(signal){
  return new Promise(resolve=>{requests.push({name,body,signal,resolve});});
 }}}};
 return {client,requests};
};

test('only the starting invoice takes the in-flight read and no stock is retained on refresh',async()=>{
 const {client,requests}=fixture();
 const {stock:pending}=startInvoiceReads(client,'sale','owner:1');
 assert.equal(requests.length,1);
 const signal=new AbortController().signal;
 const first=pending.take('sale','owner:1',signal);
 assert.equal(pending.take('sale','owner:1',signal),null);
 const data={selectedWarehouseId:12,products:[{id:1,qty:9}]};
 requests[0].resolve({data});
 assert.equal(await first,data);
 assert.equal(pending.take('sale','owner:1',signal),null);
 const next=readInvoiceStock(client,'sale',signal);
 assert.equal(requests.length,2);
 requests[1].resolve({data:{products:[{id:1,qty:8}]}});
 assert.equal((await next).products[0].qty,8);
});

test('changes of sale type, account, access revision or active workspace invalidate the opening read',async()=>{
 for(const [kind,key,cancel] of [['system','user:2'],['purchase','other:2'],['purchase','user:3'],['purchase','user:2',true]]){
  const {client,requests}=fixture();
  const {stock:pending}=startInvoiceReads(client,'purchase','user:2');
  if(cancel)pending.cancel();
  assert.equal(pending.take(kind,key,new AbortController().signal),null);
  assert.equal(requests[0].signal.aborted,true);
  assert.equal(pending.take('purchase','user:2',new AbortController().signal),null);
  requests[0].resolve({data:{}});
 }
});

test('a slow directory cannot revive an old price or quantity',t=>{
 let now=100;
 t.mock.method(Date,'now',()=>now);
 const {client,requests}=fixture();
 const {stock:pending}=startInvoiceReads(client,'system','viewer');
 requests[0].resolve({data:{products:[{}]}});
 now+=5100;
 assert.equal(pending.take('system','viewer',new AbortController().signal),null);
 assert.equal(requests[0].signal.aborted,true);
});

test('warehouse changes can abort the handed-off read and permission failures never fall back',async()=>{
 const {client,requests}=fixture();
 const {stock:pending}=startInvoiceReads(client,'system','viewer');
 const controller=new AbortController();
 const first=pending.take('system','viewer',controller.signal);
 controller.abort();
 assert.equal(requests[0].signal.aborted,true);
 requests[0].resolve({error:{code:'42501'}});
 await assert.rejects(first,{code:'42501'});
 assert.equal(requests.length,1);
});

test('during schema refresh only a missing invoice function uses the protected context fallback',async()=>{
 const calls=[];
 const client={rpc(name,args){calls.push([name,args]);return {abortSignal:async()=>name==='solar_invoice_stock'?{error:{code:'PGRST202'}}:{data:{warehouses:[]}}}}};
 assert.deepEqual(await readInvoiceStock(client,'purchase',new AbortController().signal),{warehouses:[]});
 assert.deepEqual(calls,[['solar_invoice_stock',{invoice_kind:'purchase'}],['solar_inventory',{action:'context',request_id:null,payload:{invoiceKind:'purchase'}}]]);
});

test('closed bell asks once for owner-scoped IDs and the exact unread total beyond page 1',async()=>{
 const calls=[],rows=[{id:'1',read_at:null}];
 const client={rpc:async(...args)=>{calls.push(args);return {data:{viewer:'user',rows,unread:45}}}};
 assert.deepEqual(await readNotificationPage(client,'user',false),{rows,unread:45});
 assert.deepEqual(calls,[['solar_notification_badge']]);
 for(const data of [{viewer:'other',rows,unread:0},{viewer:'user',rows,unread:-1},{viewer:'user',rows,unread:null},{viewer:'user',unread:2}]){
  await assert.rejects(readNotificationPage({rpc:async()=>({data})},'user',false));
 }
 await assert.rejects(readNotificationPage({rpc:async()=>({error:{code:'42501'}})},'user',false),{code:'42501'});
});

test('opening the inbox keeps full protected rows, ordering, read state and exact count',async()=>{
 for(const full of [true,false]){
  const calls=[];
  const client={rpc:async()=>{assert.equal(full,false);return {error:{code:'PGRST202'}}},from(table){
   assert.equal(table,'solar_notifications');
   return {select(fields,opts){calls.push([fields,opts]);return this;},eq(k,v){assert.deepEqual([k,v],['user_id','me']);return this;},
    order(k,o){calls.push([k,o.ascending]);return this;},limit(n){assert.equal(n,30);return {data:[{id:'1'}]};},is(k,v){assert.deepEqual([k,v],['read_at',null]);return {count:55};}};
  }};
  const result=await readNotificationPage(client,'me',full,'id,title,body,read_at');
  assert.equal(result.unread,55);
  assert.deepEqual(result.rows,[{id:'1'}]);
  assert.deepEqual(calls,[[full?'id,title,body,read_at':'id,read_at',undefined],['created_at',false],['id',false],['id',{count:'exact',head:true}]]);
 }
});

test('a new wholesale form requests only its assigned list in parallel with the warehouse',async()=>{
 const {client,requests}=fixture();
 const opening=startInvoiceReads(client,'sale','rep:2','trade');
 assert.deepEqual(requests.map(r=>r.name),['solar_invoice_stock','solar_wholesale_pricing']);
 assert.deepEqual(requests[1].body,{action:'state',request_id:null,payload:{wholesaleTier:'trade',saleMaterialPrices:true}});
 const signal=new AbortController().signal;
 requests[1].resolve({data:{wholesaleTier:'trade'}});
 const prices=await opening.prices.take('trade','rep:2',signal);
 assert.equal(prices.wholesaleTier,'trade');
 assert.equal(opening.prices.take('trade','rep:2',signal),null);
 opening.cancel();
 assert.equal(requests[0].signal.aborted,true);
 assert.equal(requests[1].signal.aborted,false);
});

test('system forms never preload wholesale prices, and a tier change discards a pending list',()=>{
 const {client,requests}=fixture();
 const system=startInvoiceReads(client,'system','owner','wholesale');
 assert.equal(system.prices,null);
 system.cancel();
 assert.equal(requests.length,1);
 const sale=startInvoiceReads(client,'sale','owner','wholesale');
 assert.equal(sale.prices.take('trade','owner',new AbortController().signal),null);
 assert.equal(requests[2].signal.aborted,true);
 sale.cancel();
});
