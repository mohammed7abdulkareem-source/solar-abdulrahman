import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftInput,draftKey,hasDraftInput,readDraft,writeDraft,rebuildDraft,clearPostedDraft} from '../app/invoice-draft-store.mjs';
import {saveInvoiceAttempt,resolveInvoiceAttempt} from '../app/invoice-attempt.mjs';

const p={id:'writer',active:true,is_admin:true,user_type:'admin_staff',permissions:{}};
function storage(){
 const entries=new Map();
 return {getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k)};
}
const manual={id:31,qty:2,price:'230',cost:100,availableQty:4};
const fields={partyId:5,warehouseId:1,notes:'ملاحظة',warranty:{enabled:true,items:[{id:31,duration:'2',unit:'years'}]}};

test('only invoice entries are saved and each actor, role and invoice type is isolated',()=>{
 const store=storage();
 const data=draftInput('sale',{...fields,party:'لا تحفظ',valuationRevision:1},[manual,{...manual,id:32,useWholesaleFloor:true}]);
 const id=writeDraft(p,'sale',data,null,store);
 const k=draftKey(p.id,'sale'),raw=store.getItem(k);
 assert.doesNotMatch(raw,/valuationRevision|cost|availableQty|لا تحفظ/);
 const saved=readDraft(p,'sale',store);
 assert.equal(saved.id,id);
 assert.equal(saved.data.items[0].price,'230');
 assert.equal(saved.data.items[1].price,'');
 assert.equal(readDraft({...p,id:'other'},'sale',store),null);
 assert.equal(readDraft({...p,permissions:{sale:false}},'sale',store),null);
 assert.equal(readDraft({...p,active:false},'sale',store),null);
 assert.equal(readDraft(p,'system',store),null);
 assert.equal(hasDraftInput(draftInput('purchase',{warehouseId:1,exchangeRate:1525},[])),false);
 store.setItem(k,JSON.stringify({...JSON.parse(raw),at:Number.MAX_SAFE_INTEGER}));
 assert.throws(()=>readDraft(p,'sale',store),/draft/);
});
test('draft lines, customer and installer are matched by stable identifiers against fresh allowed choices',()=>{
 const data=draftInput('system',{...fields,salePrice:400,installerId:'b',address:'محلة',scheduleEnabled:true,installTime:'10:00'},[manual,{id:33,qty:3}]);
 assert.equal(data.items[0].price,undefined);
 assert.equal(data.salePrice,'400');
 const rebuilt=rebuildDraft(data,{
  products:[{id:31,qty:77,name:'جديد',cost:99}],parties:[{id:3,name:'أحمد'},{id:5,name:'أحمد'}],
  installers:[{id:'a',name:'مهندس'}]
 });
 assert.deepEqual(rebuilt.missing,['المهندس','1 مادة']);
 assert.equal(rebuilt.party.id,5);
 assert.equal(rebuilt.installer,undefined);
 assert.deepEqual(rebuilt.items,[{id:31,name:'جديد',qty:'2',cost:99,availableQty:77}]);
 assert.equal(rebuilt.warranty.items[0].unit,'years');
});
test('offline edits survive a lost acknowledgement, competing tab and late confirmation of an older invoice',async()=>{
 const store=storage(),data=draftInput('purchase',{...fields,directInbound:true,currency:'USD',cashCurrency:'IQD',exchangeRate:'1490'},[manual]);
 const id=writeDraft(p,'purchase',data,null,store);
 const candidate={kind:'purchase',items:[manual],total:460};
 const attempt={current:null};
 await assert.rejects(saveInvoiceAttempt(attempt,p.id,candidate,{storage:store,draftId:id,
  send:async()=>({error:new Error('lost connection')})}));
 assert.equal(readDraft(p,'purchase',store).id,id);
 const next=writeDraft(p,'purchase',{...data,notes:'أحدث'},id,store);
 assert.throws(()=>writeDraft(p,'purchase',data,id,store),/conflict/);
 const resolved=await resolveInvoiceAttempt({current:null},p.id,{storage:store,resolve:async()=>({data:{state:'saved'}})});
 assert.equal(resolved.state,'saved');
 assert.equal(readDraft(p,'purchase',store).id,next);
 clearPostedDraft(p.id,'purchase',id,store);
 assert.equal(readDraft(p,'purchase',store).data.notes,'أحدث');
 clearPostedDraft(p.id,'purchase',next,store);
 assert.equal(readDraft(p,'purchase',store),null);
});
test('confirmed posting clears only the linked draft, while a database rejection preserves input',async()=>{
 const store=storage(),data=draftInput('sale',fields,[manual]);
 const draftId=writeDraft(p,'sale',data,null,store);
 const opts={storage:store,draftId};
 const invoice={kind:'sale',items:[manual],total:460};
 await assert.rejects(saveInvoiceAttempt({current:null},p.id,invoice,{...opts,send:async()=>({error:{code:'PT409'}})}));
 assert.equal(readDraft(p,'sale',store).id,draftId);
 await saveInvoiceAttempt({current:null},p.id,invoice,{...opts,send:async()=>({data:{receiptNo:1}})});
 assert.equal(readDraft(p,'sale',store),null);
});
