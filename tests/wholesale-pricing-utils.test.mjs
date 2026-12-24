import test from 'node:test';
import assert from 'node:assert/strict';
import {availableWholesalePriceProducts,refreshWholesalePricing,wholesaleEffectivePrice,systemEffectivePrice,priceChannelValidation,wholesalePriceSaveNotice,wholesalePriceDraft,wholesalePriceChanged,wholesalePriceValidation,wholesalePriceItems,readWholesalePriceAttempt,rememberWholesalePriceAttempt,clearWholesalePriceAttempt} from '../app/wholesale-pricing-utils.mjs';
import {canManageWholesalePricing,canOpenPage} from '../app/access-utils.mjs';
import {sectionGroups,sections} from '../app/section-directory.mjs';

test('pricing management includes only finite positive scoped stock without changing stored policies',()=>{
 const zero=Object.freeze({id:3,qty:0,companyQty:99,minPrice:55000,enabled:true,revision:4});
 const rows=Object.freeze([Object.freeze({id:1,qty:2,minPrice:100,revision:2}),Object.freeze({id:2,qty:'0.001',minPrice:null,revision:0}),zero,...['0',-1,null,undefined,'',NaN,Infinity,'NaN',true].map((qty,index)=>Object.freeze({id:index+4,qty,companyQty:50,minPrice:500}))]);
 const available=availableWholesalePriceProducts(rows);
 assert.deepEqual(available.map(row=>row.id),[1,2]);assert.equal(available[0],rows[0]);
 assert.equal(zero.minPrice,55000);assert.equal(zero.enabled,true);assert.equal(zero.revision,4);
 assert.deepEqual(wholesalePriceDraft(availableWholesalePriceProducts([{...zero,qty:1}])[0]),{minPrice:'55000',enabled:true});
 const drafts={1:{minPrice:'150',enabled:true},3:{minPrice:'',enabled:false}};
 assert.deepEqual(wholesalePriceItems(available,drafts),[{productId:1,minPrice:150,enabled:true,expectedRevision:2}]);
 assert.deepEqual(availableWholesalePriceProducts(null),[]);
});

test('pricing save acknowledgements mention notifications only for confirmed effective changes',()=>{
 assert.match(wholesalePriceSaveNotice('save',{}, {changedCount:2,notifiedCount:4}),/إرسال إشعار/);
 for(const response of [{changedCount:0,notifiedCount:4},{changedCount:2,notifiedCount:0},{},{changedCount:2}])assert.doesNotMatch(wholesalePriceSaveNotice('save',{},response),/إرسال إشعار/);
 assert.match(wholesalePriceSaveNotice('save',{}, {changedCount:0,notifiedCount:0}),/لا توجد تغييرات/);
 for(const action of ['scope','configure','toggle'])assert.equal(wholesalePriceSaveNotice(action,{enabled:true},{changedCount:2,notifiedCount:10}),'');
});

test('unset wholesale floor stays blank and cannot be enabled until a positive price is entered',()=>{
 const blank=wholesalePriceDraft({minPrice:null,enabled:false});
 assert.deepEqual(blank,{minPrice:'',enabled:false});assert.equal(wholesalePriceValidation(blank),'');
 assert.ok(wholesalePriceValidation({...blank,enabled:true}));
 for(const minPrice of ['0','-1','NaN','Infinity','1000000000001','1.234','.'])assert.ok(wholesalePriceValidation({minPrice,enabled:false}),minPrice);
 for(const minPrice of ['.5','250000','1500.25'])assert.equal(wholesalePriceValidation({minPrice,enabled:true}),'');
});

test('saving floor edits preserves unchanged rows and individual revisions including blank removal',()=>{
 const products=[{id:1,minPrice:1000,enabled:true,revision:7},{id:2,minPrice:2000,enabled:true,revision:9},{id:3,minPrice:null,enabled:false,revision:0}];
 const drafts={1:{minPrice:'1000.00',enabled:true},2:{minPrice:'',enabled:false},3:{minPrice:'500.25',enabled:true}};
 assert.equal(wholesalePriceChanged(products[0],drafts[1]),false);
 assert.deepEqual(wholesalePriceItems(products,drafts),[{productId:2,minPrice:null,enabled:false,expectedRevision:9},{productId:3,minPrice:500.25,enabled:true,expectedRevision:0}]);
 assert.equal(wholesalePriceChanged(products[1],{minPrice:'2000',enabled:false}),true);
});

test('price management permission is independent from free selling and limited to active office roles',()=>{
 const staff={id:'staff',active:true,user_type:'admin_staff',permissions:{}};
 assert.equal(canManageWholesalePricing(staff),false);
 assert.equal(canManageWholesalePricing({...staff,permissions:{wholesaleFreePricing:true}}),false);
 assert.equal(canManageWholesalePricing({...staff,permissions:{wholesalePricingManage:true}}),true);
 assert.equal(canManageWholesalePricing({...staff,is_admin:true}),true);
 for(const user_type of ['warehouse','installer'])assert.equal(canManageWholesalePricing({...staff,user_type,is_admin:true,permissions:{wholesalePricingManage:true}}),false);
 assert.equal(canManageWholesalePricing({...staff,active:false,is_admin:true}),false);
 assert.equal(canOpenPage({...staff,permissions:{wholesalePricingManage:true}},'users'),false);
 assert.ok(sectionGroups.find(group=>group.id==='settings').ids.includes('wholesalePricing'));
 assert.ok(sections.flatMap(([,rows])=>rows).some(([id,label])=>id==='wholesalePricing'&&label==='أسعار المواد'));
});

test('an uncertain settings request survives same-tab reload and is scoped to user and exact request',()=>{
 const saved=new Map(),previous=globalThis.sessionStorage;
 globalThis.sessionStorage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)};
 try{
  const attempt={id:'00000000-0000-4000-8000-000000000001',action:'save',payload:{items:[{productId:42,enabled:true,expectedRevision:5,minPrice:111}]}};
  assert.equal(rememberWholesalePriceAttempt('one',attempt),true);
  assert.deepEqual(readWholesalePriceAttempt('one'),attempt);assert.equal(readWholesalePriceAttempt('two'),null);
  clearWholesalePriceAttempt('one','00000000-0000-4000-8000-000000000002');assert.deepEqual(readWholesalePriceAttempt('one'),attempt);
  clearWholesalePriceAttempt('one',attempt.id);assert.equal(readWholesalePriceAttempt('one'),null);
  rememberWholesalePriceAttempt('one',{...attempt,payload:{enabled:true,expectedRevision:-1}});assert.equal(readWholesalePriceAttempt('one'),null);
  rememberWholesalePriceAttempt('one',{...attempt,action:'save',payload:{items:[]}});assert.equal(readWholesalePriceAttempt('one'),null);
  for(const action of ['scope','toggle','configure']){
   const old={...attempt,action,payload:{mode:'all',enabled:true,userIds:[],expectedRevision:9}};
   assert.equal(rememberWholesalePriceAttempt('one',old),false);
   saved.set('solar-wholesale-pricing-attempt-v1:one',JSON.stringify(old));
   assert.equal(readWholesalePriceAttempt('one'),null);
   assert.equal(rememberWholesalePriceAttempt('one',attempt),true);
   assert.deepEqual(readWholesalePriceAttempt('one'),attempt);
  }
  globalThis.sessionStorage={getItem:()=>null,setItem:()=>{throw new Error('Storage unavailable');}};
  assert.equal(rememberWholesalePriceAttempt('one',attempt),false);
 }finally{if(previous===undefined)delete globalThis.sessionStorage;else globalThis.sessionStorage=previous;}
});

test('automatic floor uses the current quote even when a disabled manual price is saved',()=>{
 const automatic={id:1,minPrice:83000,enabled:false,cost:61200.25,effectiveMinPrice:61200.25,floorSource:'cost'};
 assert.deepEqual(wholesaleEffectivePrice(automatic),{source:'cost',amount:61200.25});
 assert.deepEqual(wholesaleEffectivePrice({...automatic,minPrice:null}),{source:'cost',amount:61200.25});
 assert.deepEqual(wholesaleEffectivePrice({...automatic,effectiveMinPrice:61200.25173}),{source:'cost',amount:61200.26});
 assert.deepEqual(wholesaleEffectivePrice(automatic,{enabled:true,minPrice:'83000'}),{source:'configured',amount:83000});
 const manual={...automatic,minPrice:70000,enabled:true,floorSource:'configured',effectiveMinPrice:70000};
 assert.deepEqual(wholesaleEffectivePrice(manual,{minPrice:'70000',enabled:false}),{source:'cost',amount:61200.25});
 assert.deepEqual(wholesalePriceItems([automatic],{1:{minPrice:'83000',enabled:true}})[0].minPrice,83000);
 assert.deepEqual(wholesalePriceItems([manual],{1:{minPrice:'70000',enabled:false}})[0].minPrice,70000);
});

test('personal pricing management cannot reveal a numeric automatic floor on load or when previewing an unchecked override',()=>{
 const row={minPrice:92000,enabled:false,cost:67911,effectiveMinPrice:67911,floorSource:'cost'};
 assert.deepEqual(wholesaleEffectivePrice(row,undefined,true),{source:'cost',amount:null});
 assert.deepEqual(wholesaleEffectivePrice({...row,personalPriceBasis:true}),{source:'cost',amount:null});
 assert.deepEqual(wholesaleEffectivePrice({...row,enabled:true},{enabled:false,minPrice:'92000'},true),{source:'cost',amount:null});
 assert.deepEqual(wholesaleEffectivePrice({...row,enabled:true},undefined,true),{source:'configured',amount:92000});
});

test('live valuation refresh keeps the draft editing baseline including the original price and scope revisions',()=>{
 const old={revision:8,scopeMode:'selected',products:[{id:1,minPrice:123000,enabled:false,revision:5,cost:64000,floorSource:'cost',effectiveMinPrice:64000}]};
 const fresh={revision:10,scopeMode:'all',products:[{id:1,minPrice:150000,enabled:true,revision:9,cost:66350,floorSource:'configured',effectiveMinPrice:150000}]};
 const retained=refreshWholesalePricing(old,fresh,true);
 assert.equal(retained.scopeMode,'selected');assert.equal(retained.revision,8);
 const row=retained.products[0];assert.equal(row.revision,5);
 assert.deepEqual(wholesaleEffectivePrice(row),{source:'cost',amount:66350});
 const expected=wholesalePriceItems([row],{1:{enabled:true,minPrice:'149000'}});
 assert.deepEqual(expected,[{productId:1,minPrice:149000,enabled:true,expectedRevision:5}]);
 assert.equal(old.products[0].cost,64000);
 assert.equal(refreshWholesalePricing(old,fresh,false),fresh);
});


const dualRow=Object.freeze({
 id:7,cost:88123.451,enabled:true,minPrice:91000,revision:8,floorSource:'configured',effectiveMinPrice:91000,
 systemPrice:Object.freeze({enabled:false,minPrice:100000,revision:3,floorSource:'cost',effectiveMinPrice:88123.451})
});

test('independent manual prices serialize only edited channels and each uses its own revision',()=>{
 const draft=wholesalePriceDraft(dualRow);
 assert.deepEqual(draft,{minPrice:'91000',enabled:true,systemPrice:{enabled:false,minPrice:'100000'}});
 const items=next=>wholesalePriceItems([dualRow],{7:next});
 assert.deepEqual(items(draft),[]);
 assert.deepEqual(items({...draft,minPrice:'91000.00',systemPrice:{enabled:false,minPrice:'100000.0'}}),[]);
 const wholesale={minPrice:'94000.25',enabled:true};
 const systemPrice={minPrice:'104000.75',enabled:true};
 const systemPayload={minPrice:104000.75,enabled:true,expectedRevision:3};
 const wholesalePayload={minPrice:94000.25,enabled:true,expectedRevision:8};
 assert.deepEqual(items({...draft,...wholesale}),[{productId:7,...wholesalePayload}]);
 assert.deepEqual(items({...draft,systemPrice}),[{productId:7,systemPrice:systemPayload}]);
 assert.deepEqual(items({...wholesale,systemPrice}),[{productId:7,...wholesalePayload,systemPrice:systemPayload}]);
 assert.deepEqual(items({systemPrice}),[{productId:7,systemPrice:systemPayload}]);
 assert.deepEqual(items(wholesale),[{productId:7,...wholesalePayload}]);
 assert.deepEqual(items({...draft,systemPrice:{minPrice:'',enabled:false}}),[{productId:7,systemPrice:{minPrice:null,enabled:false,expectedRevision:3}}]);
});

test('empty and disabled system prices follow current cost only, respecting private automatic prices',()=>{
 const draft=wholesalePriceDraft(dualRow);
 assert.deepEqual(wholesaleEffectivePrice(dualRow,draft),{source:'configured',amount:91000});
 assert.deepEqual(systemEffectivePrice(dualRow,draft),{source:'cost',amount:88123.451});
 assert.deepEqual(systemEffectivePrice({...dualRow,systemPrice:{enabled:false,minPrice:null,revision:0}}),{source:'cost',amount:88123.451});
 assert.deepEqual(systemEffectivePrice({...dualRow,cost:null,systemPrice:null}),{source:'cost',amount:null});
 assert.deepEqual(systemEffectivePrice(dualRow,draft,true),{source:'cost',amount:null});
 assert.deepEqual(systemEffectivePrice({...dualRow,personalPriceBasis:true}),{source:'cost',amount:null});
 const manual={...draft,systemPrice:{...draft.systemPrice,enabled:true}};
 assert.deepEqual(systemEffectivePrice(dualRow,manual,true),{source:'configured',amount:100000});
 assert.deepEqual(wholesaleEffectivePrice(dualRow,manual),{source:'configured',amount:91000});
 assert.deepEqual(wholesaleEffectivePrice(dualRow,{...manual,enabled:false}),{source:'cost',amount:88123.46});
});

test('a validation issue on either channel blocks saving without flagging the other input',()=>{
 const draft=wholesalePriceDraft(dualRow);
 for(const minPrice of ['','0','-2','1.234','1000000000001']){
  const systemPrice={minPrice,enabled:true};
  assert.ok(wholesalePriceValidation({...draft,systemPrice}));
  assert.ok(priceChannelValidation(systemPrice));
  assert.equal(priceChannelValidation(draft),'');
 }
 assert.ok(wholesalePriceValidation({...draft,minPrice:'0'}));
 assert.equal(wholesalePriceValidation({...draft,systemPrice:{minPrice:'',enabled:false}}),'');
 const legacy={...dualRow,minPrice:0,enabled:false};
 assert.equal(wholesalePriceValidation({...wholesalePriceDraft(legacy),systemPrice:{minPrice:'120000',enabled:true}},legacy),'');
});

test('live refresh updates both automatic previews without rebasing pending writes',()=>{
 const latest={...dualRow,cost:89000.12,enabled:false,minPrice:120000,revision:15,floorSource:'cost',effectiveMinPrice:89000.12,
  systemPrice:{enabled:true,minPrice:123456,revision:19,floorSource:'configured',effectiveMinPrice:123456}};
 const prior={products:[dualRow]};
 const draft={...wholesalePriceDraft(dualRow),enabled:false,systemPrice:{enabled:false,minPrice:'111111'}};
 const {products:[refreshed]}=refreshWholesalePricing(prior,{products:[latest]},true);
 assert.equal(refreshed.systemPrice.minPrice,100000);
 assert.deepEqual(wholesaleEffectivePrice(refreshed,draft),{source:'cost',amount:89000.12});
 assert.deepEqual(systemEffectivePrice(refreshed,draft),{source:'cost',amount:89000.12});
 assert.deepEqual(wholesalePriceItems([refreshed],{7:draft}),[{
  productId:7,enabled:false,minPrice:91000,expectedRevision:8,
  systemPrice:{enabled:false,minPrice:111111,expectedRevision:3}
 }]);
 const hidden=refreshWholesalePricing(prior,{products:[{...latest,personalPriceBasis:true,cost:null}]},true);
 assert.deepEqual(systemEffectivePrice(hidden.products[0],draft),{source:'cost',amount:null});
});

test('the confirmation distinguishes the lists and only claims notices on confirmed changes',()=>{
 const wholesale={enabled:true,minPrice:500},retail={systemPrice:{enabled:true,minPrice:600}};
 const message=item=>wholesalePriceSaveNotice('save',{items:[item]},{changedCount:1,notifiedCount:3});
 assert.match(message(wholesale),/أسعار جملة الجملة\./);
 assert.match(message({tradePrice:wholesale}),/أسعار الجملة\./);
 assert.match(message(retail),/المفرد للمنظومات/);
 assert.match(message({...wholesale,...retail}),/أسعار جملة الجملة والمفرد/);
 assert.doesNotMatch(wholesalePriceSaveNotice('save',{items:[retail]},{changedCount:0,notifiedCount:0}),/إرسال إشعار/);
});
