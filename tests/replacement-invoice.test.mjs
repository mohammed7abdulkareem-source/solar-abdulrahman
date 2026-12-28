import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareExchange,prepareReturn,warrantyCaption,invoiceLines,invoiceMaterials} from '../app/replacement-invoice.mjs';
import {materialFilter,replacementProducts} from '../app/replacement-utils.mjs';
import {replacementSlip} from '../app/replacement-document.mjs';

const a={id:13,name:'A',brand:'M'},b={id:14,name:'B',brand:'N'},c={id:21,name:'Other',brand:'Z'};
const coverage={duration:1,unit:'years',through:'2026-12-26'};
const invoice={invoiceId:'tx1',canAdjust:true,batteries:[
 {original:a,remaining:2,coverage},{original:b,remaining:1,coverage:null}
]};
const lines=[{productId:13,choice:21,qty:'٢',serial:'old-A'},{productId:14,choice:21,qty:'1',serial:''}];
const draft={invoice,warehouseId:'9',lines,stock:[{...c,qty:3}],reason:' عطل ',direction:'credit',amount:'٧٥٬٠٠٠'};
const order={id:101,customer:'Client',receiptNo:8,requestedAt:'2026-12-25T21:40Z',kind:'sale',status:'awaiting',
 reason:'خلل',warehouse:'Store',requestedBy:'Agent',qty:3,returned:1,returns:[],dispatchedAt:'2026-12-26T15:30Z',
 lines:[{id:101,original:a,substitute:c,coverage,originalSerial:'<Old1>',qty:2,returned:1},
  {id:102,original:b,substitute:c,coverage:null,substituteSerial:'<New2>',qty:1,returned:0}]};
const inv={...a,category:'إنفيرتر',name:'12KW Hybrid',code:'INV-21',qty:2};
const panel={...b,name:'645W',category:'ألواح',qty:1};
test('prepared sales and systems accept mixed materials and invoices from earlier versions',()=>{
 const materials=[{original:inv,remaining:2,coverage},{original:panel,remaining:1,coverage:null}];
 assert.deepEqual(invoiceMaterials(invoice),invoice.batteries);
 assert.deepEqual(invoiceMaterials(null),[]);
 assert.deepEqual(invoiceMaterials({...invoice,materials:[]}),[]);
 for(const kind of ['sale','system']){
  const doc={invoiceId:7,kind,canAdjust:true,materials};
  const mixed=prepareExchange({...draft,invoice:doc,stock:[inv,{...c,qty:1}],
   lines:[{...lines[0],choice:'auto'},lines[1]]});
  assert.deepEqual([...mixed.remaining],[[inv.id,0],[panel.id,0]]);
  assert.equal(mixed.payload.lines[0].substituteId,inv.id);
  assert.equal(mixed.payload.lines[0].coverage,coverage);
  assert.equal(mixed.payload.lines[1].substituteId,c.id);
  const partial=prepareExchange({...draft,invoice:doc,lines:[{...lines[0],qty:'1'}]});
  assert.deepEqual([...partial.remaining],[[inv.id,1],[panel.id,1]]);
  const invalid=prepareExchange({...draft,invoice:doc,lines:[{...lines[0],productId:c.id}]});
  assert.equal(invalid.qty,0);assert.equal(invalid.payload,null);
 }
});
test('material search supports categories, Arabic model numbers and both inverter spellings',()=>{
 const rows=[panel,{...c,qty:0.5},inv];
 for(const term of ['انفرتر','إنفيرتر ١٢kw','INVERTER','inv-۲۱','انڤيرتر']){
  assert.equal(materialFilter(term)(inv),true,term);
  assert.deepEqual(replacementProducts(rows,term,panel.id),[inv]);
 }
 assert.deepEqual(replacementProducts(rows,'لوح',inv.id),[panel]);
 assert.deepEqual(replacementProducts(rows,'انفرتر ١٢ KW',panel.id),[inv]);
 assert.deepEqual(replacementProducts(rows,'2kw',panel.id),[]);
 assert.equal(materialFilter('2kw')({name:'6.2KW/HYBRID'}),false);
 assert.deepEqual(replacementProducts(rows,'',inv.id),[inv,panel]);
 assert.equal(materialFilter('بطاريات')({category:'بطارية'}),true);
});
test('one warehouse invoice snapshots all lines and signs the total difference only once',()=>{
 const {qty,payload}=prepareExchange(draft);
 assert.equal(qty,3);assert.equal(payload.difference,-75000);
 assert.equal(payload.warehouseId,9);assert.equal(payload.reason,'عطل');
 assert.deepEqual(payload.lines.map(x=>[x.productId,x.substituteId,x.qty,x.expectedRemaining,x.coverage]),[
  [13,21,2,2,coverage],[14,21,1,1,null]
 ]);
 assert.ok(payload.lines.every(x=>!('difference' in x)));
 assert.equal(prepareExchange({...draft,direction:'charge'}).payload.difference,75000);
 const walkIn={...draft,invoice:{...invoice,canAdjust:false}};
 assert.equal(prepareExchange(walkIn).payload,null);
 assert.equal(prepareExchange({...walkIn,direction:'none'}).payload.difference,0);
});
test('cumulative stock and invoice limits also apply to repeated product IDs',()=>{
 assert.equal(prepareExchange({...draft,stock:[{...c,qty:2}]}).payload,null);
 assert.equal(prepareExchange({...draft,lines:[lines[0],{...lines[1],productId:13}]}).payload,null);
 const split=prepareExchange({...draft,lines:[{...lines[0],qty:'1'},{...lines[0],qty:'1'}]});
 assert.deepEqual(split.payload.lines.map(x=>x.expectedRemaining),[2,2]);
 const same=prepareExchange({...draft,stock:[{...a,qty:2}],lines:[{...lines[0],choice:'auto'}]});
 assert.equal(same.payload.lines[0].substituteId,a.id);
 for(const patch of [{reason:' '},{warehouseId:''},{amount:'1.9'},{stock:[]},{lines:[]},
  {lines:[{...lines[0],qty:'1.1'}]},{lines:[{...lines[0],qty:'-1'}]}]){
  assert.equal(prepareExchange({...draft,...patch}).payload,null);
 }
});
test('partial physical return includes zero for untouched lines and never exceeds each remaining quantity',()=>{
 assert.deepEqual(prepareReturn(order,{102:'١'}),{count:1,lines:[{id:101,qty:0},{id:102,qty:1}]});
 for(const input of [{},{101:2},{101:'-1',102:1},{101:0,102:0},{102:'1.0'}])assert.equal(prepareReturn(order,input),null);
 assert.equal(prepareReturn(order,{101:1,102:1}).count,2);
 assert.equal(invoiceLines({id:7,qty:2})[0].id,7);
});
test('warranty is inclusive on the recorded Baghdad day, multi-row PDF never infers private prices',()=>{
 assert.equal(warrantyCaption(coverage,'2026-12-26').state,'active');
 assert.equal(warrantyCaption(coverage,'2026-12-27').state,'expired');
 assert.equal(warrantyCaption(null,'2026-12-27').state,'none');
 const doc=replacementSlip((title,html)=>title+html,order);
 assert.match(doc,/فاتورة استبدال #101/);assert.match(doc,/ساري حتى/);
 assert.match(doc,/&lt;Old1&gt;/);assert.match(doc,/&lt;New2&gt;/);
 assert.doesNotMatch(doc,/فرق السعر|<Old1>|<New2>|NaN/);
 const charged=replacementSlip((title,html)=>html,{...order,difference:75000});
 assert.equal(charged.split('75,000').length,2);
});
