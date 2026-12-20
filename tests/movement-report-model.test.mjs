import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesMovementScope,movementPeriod,movementReportBody,movementSummary,selectMovementRows} from '../app/movement-report-model.mjs';
import {movementDocument,movementReference,warehouseMovementTime} from '../app/warehouse-utils.mjs';

const sale={id:'line:1',kind:'sale',date:'2026-12-31T21:00:00.123Z',productId:15,name:'مادة <أ>',code:'٠٠١١',warehouseId:2,warehouseName:'مخزن ٢',receiptNo:12,
 customerKey:'customer:1',party:'أحـمَد',inQty:0,outQty:'0.000045',balance:'9.999955',pricing:{unitPrice:1978654}};
const next={...sale,id:'line:2',kind:'system',date:'2027-01-01T20:59:59.999Z',receiptNo:121,outQty:'1.250000000000000001',balance:'8.749954999999999999'};
const purchase={...sale,id:'line:3',kind:'purchase',party:'مورد',productId:99,inQty:7,outQty:0,receiptNo:null,balance:25,inboundMode:'accepted',inboundResponsibleName:'ليلى'};
const restricted={...purchase,id:'restricted:hidden',party:'private supplier',receiptNo:973124,note:'private note',inboundResponsibleName:'private actor'};
const selection={warehouse:'2',product:'15',customer:'customer:1',from:'2027-01-01',to:'2027-01-01'};

test('warehouse and customer movement reports use Baghdad calendar days including both boundaries',()=>{
 const moment=new Date(sale.date);
 assert.equal(warehouseMovementTime(moment),'01/01/2027 · 00:00:00');
 assert.equal(warehouseMovementTime(null),'—');
 assert.deepEqual(movementPeriod('week',moment),{from:'2026-12-26',to:'2027-01-01'});
 assert.deepEqual(movementPeriod('month',moment),{from:'2027-01-01',to:'2027-01-01'});
 assert.equal(matchesMovementScope([sale,next],selection,true),true);
 assert.equal(matchesMovementScope([sale,next,purchase],selection,false),true);
 for(const mismatch of [{warehouseId:1},{date:'2026-12-31T20:59:59.999Z'},{date:'2027-01-01T21:00:00Z'},{date:'invalid'}]){
  assert.equal(matchesMovementScope([sale,{...sale,...mismatch}],selection,false),false);
 }
 for(const mismatch of [{customerKey:'customer:2'},{productId:99},{kind:'purchase'}]){
  assert.equal(matchesMovementScope([sale,{...sale,...mismatch}],selection,true),false);
 }
});

test('movement filters support exact receipt, Arabic/Persian numbers, code and warehouse actor, preserving order and balances',()=>{
 const rows=[sale,next,purchase];
 const original=structuredClone(rows);
 assert.deepEqual(selectMovementRows(rows,{query:'# ١٢ احمد'}),[sale]);
 assert.deepEqual(selectMovementRows(rows,{query:'۱۲',kind:'system'}),[next]);
 assert.deepEqual(selectMovementRows(rows,{query:'ليلي 0011',direction:'in'}),[purchase]);
 assert.deepEqual(selectMovementRows(rows,{query:'مخزن',direction:'out',newest:true}),[next,sale]);
 assert.deepEqual(rows,original);
 assert.deepEqual(movementSummary(rows,false),{in:1,out:2});
 const totals=movementSummary([sale,next],true);
 assert.equal(totals.out,'1.250045000000000001');
 assert.equal(totals.in,0);
});

test('restricted references, missing numbers and price fields stay out of every search and export',()=>{
 assert.equal(movementReference(purchase).receipt,'—');
 assert.equal(movementReference({...purchase,party:''}).party,'غير مسجّل');
 assert.equal(movementReference(restricted).party,'بيانات محجوبة');
 for(const query of ['private','#٩٧٣١٢٤','1978654'])assert.deepEqual(selectMovementRows([restricted],{query}),[]);
 const html=movementDocument([purchase,restricted],{countMovements:true});
 assert.match(html,/بيانات محجوبة/);
 assert.match(html,/أكّد الاستلام ليلى/);
 assert.doesNotMatch(html,/زبون نقدي|وصل #|private|1978654|973124/);
 assert.match(html,/عدد حركات الدخول والخروج[^]*?<bdi>2<\/bdi>/);
});

test('all matching pages are exported in view order with scoped filters and unrounded stock quantities',()=>{
 const rows=Array.from({length:65},(_,i)=>({...sale,id:'line:'+i}));
 const view={kind:'sale',query:'<script>',direction:'out',newest:true};
 const html=movementReportBody(rows,{...selection,customerLabel:'<عميل>'},view,movementSummary(rows,true),true);
 assert.equal((html.match(/data-movement-id=/g)||[]).length,65);
 assert.match(html,/line:0[^]*line:64/);
 assert.match(html,/الأحدث أولاً/);
 assert.match(html,/التوقيت/);
 assert.match(html,/توقيت بغداد/);
 assert.match(html,/0\.000045/);
 assert.match(html,/<tfoot>[^]*0\.002925/);
 assert.match(html,/&lt;عميل&gt;/);
 assert.doesNotMatch(html,/<script>|1978654/);
});
