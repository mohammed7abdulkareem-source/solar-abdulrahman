// Run against the same disposable fixture as the payment browser checks.
// Two distinct receipts let this test run after the UI scenario.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {api,db,ids,sql,scalar,cash,rpc,tokenFor} from './version4-browser-support.mjs';

assert.match(db,/^solar_v451_[a-z0-9_]+_browser$/);
assert.equal(sql("select pg_get_functiondef('solar_private.wake_push()'::regprocedure) not like '%net.%'"),'t');
const before=cash(ids.owner),admin=cash(ids.admin);
const changes=id=>scalar("select count(*) from solar_private.receipt_change_audit where action='payment_difference' and transaction_id="+id);
for(const [id,name] of [[-451013,'solar_customer_payment_manage'],[-451014,'solar_statement_system_payment']]){
 assert.equal(changes(id),0,'Use a fresh local fixture');
 const amount=1500000;
 async function prepare(who,request=randomUUID()){
  const context=await rpc(who,name,{action:'get',payload:{id}});
  assert.equal(context.total,2000000);
  return {action:'update',request_id:request,payload:{id,amount,expectedToken:context.token}};
 }
 const prior=cash(ids.owner);
 if(id===-451013){
  const request=await prepare('owner');
  const replies=await Promise.all(Array.from({length:4},()=>rpc('owner',name,request)));
  for(const reply of replies)assert.deepEqual(reply,replies[0]);
  assert.equal(replies[0].delta,-500000);
 }else{
  const users=['admin','owner'];
  const requests=await Promise.all(users.map(who=>prepare(who)));
  const results=await Promise.all(requests.map(async(body,i)=>{
   const response=await fetch(api+'/rpc/'+name,{method:'POST',body:JSON.stringify(body),
    headers:{authorization:'Bearer '+tokenFor(ids[users[i]]),'content-type':'application/json'}});
   return {status:response.status,reply:await response.json()};
  }));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(results.find(r=>r.status===200).reply.delta,-500000);
  assert.equal(results.find(r=>r.status===409).reply.code,'PT409');
 }
 assert.equal(changes(id),1);
 assert.equal(cash(ids.owner),prior-500000);
 assert.equal(cash(ids.admin),admin);
 assert.equal((await rpc('owner',name,{action:'get',payload:{id}})).total,amount);
 assert.equal(scalar('select total from public.transactions where id='+id),2000000);
}
assert.equal(cash(ids.owner),before-1000000);
console.log('Concurrent replay and separate operator checks passed');
