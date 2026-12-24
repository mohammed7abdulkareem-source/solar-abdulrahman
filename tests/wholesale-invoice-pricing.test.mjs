import test from 'node:test';
import assert from 'node:assert/strict';
import {wholesalePricingReady,wholesaleEconomicsChanged,wholesaleLinePricing,wholesaleSuggestedPrice,wholesaleFloorTokens,wholesalePricingIssues} from '../app/wholesale-invoice-pricing.mjs';
import {salesDocument} from '../app/sales-document.mjs';

const state=(overrides={})=>({enabled:true,canManage:false,canOverride:false,currency:'IQD',revision:4,products:[{id:10,name:'لوح',enabled:true,minPrice:150000.25,revision:2},{id:11,name:'انفيرتر',enabled:false,minPrice:170000},{id:12,name:'بطارية',enabled:false,minPrice:null}],...overrides});
const line=(overrides={})=>({id:10,name:'لوح',qty:2,price:'150000.25',cost:120000,...overrides});
const scoped=(overrides={})=>state({scopeMode:'selected',scopeConfigured:true,appliesToCurrentUser:true,appliesToSubject:true,effectiveEnforced:true,legacyCanOverride:false,...overrides});

test('an earlier enforcement choice or exemption cannot constrain a negotiated sale',()=>{
 for(const config of [state(),scoped(),scoped({canOverride:true}),state({enabled:false}),state({referenceOnly:true,wholesaleTier:'trade'})]){
  assert.equal(wholesalePricingReady(config),true);
  for(const price of [1,150000,150000.24,150000.25,500000,'','128000.25']){
   const item=Object.freeze(line({price}));
   assert.deepEqual(wholesalePricingIssues(config,[item]),[]);
   assert.equal(item.price,price);
   assert.equal(wholesaleLinePricing(config,10).price,150000.25);
   assert.ok(!Object.hasOwn(wholesaleLinePricing(config,10),'required'));
  }
  assert.equal(wholesaleLinePricing(config,11).price,null);
 }
});

test('a valid price snapshot is still required for monetary rows',()=>{
 for(const patch of [{revision:null},{revision:''},{revision:-1},{revision:true},{revision:0.5},{currency:'USD'},{products:null},{wholesaleTier:'system'}]){
  assert.equal(wholesalePricingReady(state(patch)),false);
  assert.ok(wholesalePricingIssues(state(patch),[line()])[0].message);
 }
 assert.equal(wholesalePricingReady(null),false);
 for(const price of [Infinity,-1,'false',NaN,'NaN','Infinity']){
  assert.equal(wholesalePricingIssues(state(),[line({price})])[0].id,10);
 }
});

test('historical prices survive metadata and display changes while any changed material, quantity or price refreshes the reference only',()=>{
 const original=[line({price:120000}),line({id:11,name:'انفيرتر',price:100000})];
 const displayOnly=original.map(row=>({...row,name:'اسم محدث',brand:'براند',cost:999999,notes:'ملاحظة'})).reverse();
 assert.equal(wholesaleEconomicsChanged(displayOnly,original),false);
 assert.deepEqual(wholesalePricingIssues(state(),displayOnly,original),[]);
 assert.equal(wholesaleLinePricing(state(),10,{historical:true}).historical,true);
 for(const edited of[
  original.map(row=>row.id===10?{...row,qty:3}:row),
  original.map(row=>row.id===10?{...row,price:120001}:row),
  [...original,line({id:12})],original.slice(0,1),
  original.map(row=>row.id===11?{...row,id:12}:row),
 ]){
  assert.equal(wholesaleEconomicsChanged(edited,original),true);
  assert.deepEqual(wholesalePricingIssues(state(),edited,original),[]);
 }
 assert.equal(wholesaleEconomicsChanged(original,undefined),true);
 assert.equal(wholesaleEconomicsChanged([line({qty:'2.0',price:'120000.00'}),original[1]],original),false);
 assert.deepEqual(wholesalePricingIssues(state(),original.map(row=>({...row,price:200000})),original),[]);
});

test('customer preview/PDF/share uses actual selling prices without internal cost or prescribed minimum',()=>{
 const row={kind:'sale',receiptNo:91,party_name:'عميل جملة',created_at:'2026-11-10T09:00:00Z',total:234568.78,wholesalePricingRevision:19,items:[{product_id:10,product_name:'لوح',qty:2,price:117284.39,cost:87654.32,minPrice:98765.43,wholesaleMinPrice:98765.43,costBasis:{unitCost:87654.32}}]};
 for(const draft of[false,true]){
  const doc=salesDocument({...row,draft});
  assert.match(doc.body,/117,284\.39/);
  assert.match(doc.body,/234,568\.78/);
  assert.equal(doc.total,'234,568.78 د.ع');
  for(const hidden of['87,654.32','87654.32','98,765.43','98765.43','كلفة الوحدة','سعر البيع المقرر','wholesalePricingRevision'])assert.ok(!JSON.stringify(doc).includes(hidden),hidden);
  const warehouse=salesDocument({...row,draft},false);
  assert.equal(warehouse.total,'');
  for(const hidden of['117,284.39','234,568.78','87,654.32','98,765.43','سعر البيع المقرر'])assert.ok(!warehouse.body.includes(hidden),hidden);
 }
});

test('quote changes do not rewrite prices. Only submitted lines carry tokens',()=>{
 const policy=state({products:[{id:1,enabled:false,minPrice:690000,floorSource:'cost',effectiveMinPrice:125050.000001,floorToken:'old'},
  {id:2,enabled:true,minPrice:130000,floorSource:'configured',effectiveMinPrice:130000,floorToken:'manual'}]});
 const typed=Object.freeze({id:1,name:'مادة',qty:1,price:'120000'});
 assert.equal(wholesaleLinePricing(policy,1).suggested,125050.01);
 assert.deepEqual(wholesalePricingIssues(policy,[typed]),[]);
 const next={...policy,products:[{...policy.products[0],effectiveMinPrice:129050.25,floorToken:'new'},policy.products[1]]};
 assert.equal(wholesaleLinePricing(next,1).suggested,129050.25);
 assert.equal(typed.price,'120000');
 assert.deepEqual(wholesaleFloorTokens(next,[typed]),{'1':'new'});
 assert.equal(wholesaleFloorTokens(next,[typed],[typed]),undefined);
 assert.deepEqual(wholesaleFloorTokens({...next,enabled:false},[typed]),{'1':'new'});
 assert.deepEqual(wholesaleFloorTokens(policy,[typed,{productId:2}]),{'1':'old','2':'manual'});
 for(const [raw,rounded] of [[0,0],[0.29,0.29],[0.290001,.3],[1.995001,2],['',null],[null,null]])assert.equal(wholesaleSuggestedPrice(raw),rounded);
});

test('hidden cost never discloses the inactive price, even for an exempt legacy account',()=>{
 const restricted=state({products:[{id:10,enabled:false,minPrice:175555,floorSource:'cost',effectiveMinPrice:null,floorToken:'opaque'}]});
 for(const config of [restricted,{...restricted,canOverride:true}]){
  const rule=wholesaleLinePricing(config,10);
  assert.equal(rule.price,null);assert.equal(rule.suggested,null);
  assert.deepEqual(wholesalePricingIssues(config,[line({price:1})]),[]);
  assert.deepEqual(wholesaleFloorTokens(config,[line()]),{10:'opaque'});
 }
});

test('approved unit references follow the quote for free and bound sellers without repricing the customer field',()=>{
 const products=[
  {id:1,enabled:true,minPrice:140000,floorSource:'configured',effectiveMinPrice:140000,cost:null},
  {id:2,enabled:false,minPrice:990000,floorSource:'cost',effectiveMinPrice:125050.000001,cost:null},
  {id:3,enabled:false,minPrice:null,floorSource:'cost',effectiveMinPrice:0,cost:null}
 ];
 for(const enforced of[false,true]){
  const policy=scoped({products,appliesToCurrentUser:enforced,appliesToSubject:enforced,effectiveEnforced:enforced});
  const values=products.map(row=>wholesaleLinePricing(policy,row.id));
  assert.deepEqual(values.map(v=>v.price),[140000,125050.000001,0]);
  assert.deepEqual(values.map(v=>v.suggested),[140000,125050.01,0]);
  const typed={id:2,qty:'1',price:'12345.67',useWholesaleFloor:false};
  assert.deepEqual(wholesalePricingIssues(policy,[typed]),[]);assert.equal(typed.price,'12345.67');
 }
});
