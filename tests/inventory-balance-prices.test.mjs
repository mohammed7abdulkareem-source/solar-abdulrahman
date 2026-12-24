import test from 'node:test';
import assert from 'node:assert/strict';
import {balancePriceOptions,verifyBalancePrices,visibleBalancePrices} from '../app/inventory-balance-prices.mjs';
import {inventoryBalanceDocument,inventoryBalanceView,stockPriceColumns} from '../app/inventory-balance-report.mjs';

const all={cost:true,wholesale:true,trade:true,retail:true};
const none={cost:false,wholesale:false,trade:false,retail:false};
const product={id:1,code:'X',name:'16KW',qty:4,bookQty:5,reservedQty:1,cost:111111,wholesalePrice:222222,wholesalePriceSource:'configured',tradePrice:277777,tradePriceSource:'configured',retailPrice:333333,retailPriceSource:'configured'};
const warehouses=[{id:1,name:'الرئيسي'},{id:2,name:'مخزن 2'}];
const warehouseBalances=[
 {productId:1,warehouseId:1,qty:1.25,reservedQty:1,bookQty:2.25},
 {productId:1,warehouseId:2,qty:2.75,reservedQty:0,bookQty:2.75}
];
const snapshot={products:[product],warehouses,warehouseBalances,hideZero:true,query:''};
const report={warehouseName:'جميع المخازن',hideZero:true,query:''};
const selection=mask=>({cost:!!(mask&1),wholesale:!!(mask&2),trade:!!(mask&4),retail:!!(mask&8)});

test('a checkbox is effective only while both the profile and server permit the corresponding price',()=>{
 for(let profile=0;profile<16;profile++)for(let server=0;server<16;server++)for(let picked=0;picked<16;picked++){
  const prices=visibleBalancePrices(selection(profile),selection(server),selection(picked));
  assert.deepEqual(prices,selection(profile&server&picked));
  assert.deepEqual(stockPriceColumns({prices}).map(c=>c.key),Object.keys(prices).filter(k=>prices[k]));
 }
 assert.deepEqual(visibleBalancePrices(all,null,all),none);
 assert.deepEqual(visibleBalancePrices({cost:'true'},all,all),none);
 assert.deepEqual(visibleBalancePrices(all,all,{}),none);
});

test('stock price projections require explicit scope, valid sources and a number including zero for each authorized channel',()=>{
 const result={pricePermissions:all,products:[product]};
 assert.doesNotThrow(()=>verifyBalancePrices(result));
 assert.doesNotThrow(()=>verifyBalancePrices({pricePermissions:none,products:[{id:1}]}));
 for(const pricePermissions of [null,{}, {cost:true},{...all,retail:'false'}]){
  assert.throws(()=>verifyBalancePrices({...result,pricePermissions}));
 }
 for(const {key,field,source} of balancePriceOptions){
  const pricePermissions={...none,[key]:true};
  const input={[field]:0,...(source?{[source]:'cost'}:{})};
  assert.doesNotThrow(()=>verifyBalancePrices({pricePermissions,products:[input]}));
  if(source)assert.throws(()=>verifyBalancePrices({pricePermissions,products:[{...input,[source]:'unknown'}]}));
  for(const invalid of [null,undefined,'0',NaN,Infinity]){
   assert.throws(()=>verifyBalancePrices({pricePermissions,products:[{...input,[field]:invalid}]}));
  }
 }
});

test('combined and per-warehouse statements keep only the checked prices with distinct totals, including reservations once',()=>{
 const units=['111,111','222,222','277,777','333,333'],totals=['555,555','1,111,110','1,388,885','1,666,665'];
 const combined=inventoryBalanceView({...snapshot,byWarehouse:false});
 const split=inventoryBalanceView({...snapshot,byWarehouse:true});
 assert.deepEqual(combined.totals,split.totals);
 for(const col of balancePriceOptions){
  assert.equal(split.totals[col.total],product[col.field]*5);
  assert.deepEqual(split.groups.map(group=>group[col.total]),[2.25*product[col.field],2.75*product[col.field]]);
 }
 for(let mask=0;mask<16;mask++)for(const byWarehouse of [true,false]){
  const prices=selection(mask);
  const doc=inventoryBalanceDocument(byWarehouse?split:combined,{...report,byWarehouse,prices});
  const text=doc.body+' '+doc.total;
  balancePriceOptions.forEach(({key,unit,value},i)=>{
   for(const label of [unit,value,units[i],totals[i]])assert.equal(text.includes(label),prices[key],key+' '+label+' '+mask);
  });
  assert.equal(!!doc.total,[1,2,4,8].includes(mask));
  if(!mask)assert.doesNotMatch(text,/د\.ع|تلقائي|يدوي/);
  if(mask===7&&byWarehouse)assert.match(text,/colspan="7"/);
  if(mask===15&&byWarehouse)assert.match(text,/colspan="8"/);
 }
});

test('automatic retail never uses an enabled wholesale price and both selections retain exact exchange values',()=>{
 const products=[
  {...product,qty:2,bookQty:2,reservedQty:0,cost:123.456789,retailPrice:123.456789,retailPriceSource:'cost'},
  {...product,id:2,qty:1,bookQty:1,reservedQty:0,cost:0,wholesalePrice:0,wholesalePriceSource:'cost'}
 ];
 const view=inventoryBalanceView({...snapshot,products});
 const retail=inventoryBalanceDocument(view,{...report,prices:{retail:true}});
 assert.equal(view.totals.retailValue,2*123.456789+333333);
 assert.ok(retail.body.includes('<bdi>123</bdi>'));
 assert.ok(retail.body.includes('<bdi>247</bdi>'));
 assert.doesNotMatch(retail.body,/123\.456789/);
 assert.match(retail.body,/تلقائي/);
 assert.doesNotMatch(retail.body,/222,222|الكلفة|الجملة/);
 const wholesale=inventoryBalanceDocument(view,{...report,prices:{wholesale:true}});
 assert.doesNotMatch(wholesale.body,/<bdi>123<|123\.456789|333,333|الكلفة|المفرد/);
 assert.match(wholesale.body,/<bdi>0<\/bdi><br><small>تلقائي/);
});

test('stock price observers listen to the shared sales-price save and exchange events, ignoring hidden or unmounted views',async t=>{
 const {watchStockPriceChanges,VALUATION_EVENT}=await import('../app/valuation-events.mjs');
 globalThis.window=new EventTarget();
 globalThis.document=Object.assign(new EventTarget(),{visibilityState:'visible'});
 let checks=0;
 const stop=watchStockPriceChanges(()=>checks++);
 t.after(()=>{stop();delete globalThis.window;delete globalThis.document;});
 // The pricing editor emits the same event when any price list is saved.
 for(const channel of ['wholesale','trade','retail'])window.dispatchEvent(new CustomEvent('solar-wholesale-pricing',{detail:channel}));
 window.dispatchEvent(new Event(VALUATION_EVENT));
 assert.equal(checks,4);
 document.visibilityState='hidden';
 window.dispatchEvent(new Event(VALUATION_EVENT));
 assert.equal(checks,4);
 document.visibilityState='visible';
 document.dispatchEvent(new Event('visibilitychange'));
 stop();
 window.dispatchEvent(new Event('solar-wholesale-pricing'));
 assert.equal(checks,5);
});

test('a price viewer requires the matching single unit price without cost-source metadata',()=>{
 for(const {key,field,source} of balancePriceOptions.filter(col=>col.source)){
  const pricePermissions={...none,[key]:true};
  const result={pricePermissions,products:[{id:1,[field]:0},{id:2,[field]:141000.25}]};
  assert.doesNotThrow(()=>verifyBalancePrices(result,key));
  assert.throws(()=>verifyBalancePrices(result));
  assert.throws(()=>verifyBalancePrices(result,key==='retail'?'wholesale':'retail'));
  assert.throws(()=>verifyBalancePrices({...result,pricePermissions:all},key));
  assert.throws(()=>verifyBalancePrices({...result,pricePermissions:none},key));
  assert.throws(()=>verifyBalancePrices({...result,products:[{[field]:123,[source]:'cost'}]},key));
  for(const invalid of [null,undefined,'0',NaN,Infinity]){
   assert.throws(()=>verifyBalancePrices({...result,products:[{[field]:invalid}]},key));
  }
 }
});
