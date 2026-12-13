import test from 'node:test';
import assert from 'node:assert/strict';
import {purchaseHistoryIndex,matchingPurchases,purchaseSummary} from '../app/purchase-history.mjs';

const profile={active:true,user_type:'admin_staff',permissions:{purchase:true}};
const rows=[
 {id:1,receiptNo:58,party:'شركة الأعمار',warehouseName:'المخزن الرئيسي',date:'2026-12-10T21:00:00Z',items:[{name:'15KW',brand:'شَمس',category:'بطارية'}],total:2500,cash:true},
 {id:3,receiptNo:61,party:'المورد الثاني',warehouseName:'الفرع',date:'2026-12-11T03:00:00Z',sourceCurrency:'USD',sourceSubtotal:23.45,expenses:1600,exchangeRate:1600},
 {id:2,receiptNo:59,party:'المورد الثالث',warehouseName:'الفرع',date:'2026-12-10T20:59:59Z',sourceCurrency:'USD',sourceSubtotal:0.1,exchangeRate:1450},
 {id:4,receiptNo:67,party:'مورد خاص',date:'2026-12-11T03:00:00Z',total:999,admin_only:true}
];
const index=purchaseHistoryIndex(rows,profile);
const ids=filters=>matchingPurchases(index,filters).map(entry=>entry.row.id);

test('purchase history respects supplier visibility, normalizes Arabic and matches material, supplier and receipt together',()=>{
 assert.deepEqual(ids({}),[3,1,2]);
 assert.deepEqual(ids({query:'شمس ١٥kw الاعمار'}),[1]);
 assert.deepEqual(ids({query:'#۵۸'}),[1]);
 assert.deepEqual(ids({query:'الثاني #٦١'}),[3]);
 assert.deepEqual(ids({query:'مورد خاص'}),[]);
 assert.deepEqual(purchaseHistoryIndex(rows,{...profile,permissions:{}}),[]);
 assert.deepEqual(purchaseHistoryIndex(rows,{...profile,is_admin:true}).map(r=>r.row.id),[4,3,1,2]);
});

test('purchase history uses both inclusive Baghdad date boundaries and a currency/warehouse intersection',()=>{
 assert.deepEqual(ids({from:'2026-12-11',to:'2026-12-11'}),[3,1]);
 assert.deepEqual(ids({to:'2026-12-10'}),[2]);
 assert.deepEqual(ids({from:'2026-12-11',warehouse:'الفرع',currency:'USD'}),[3]);
 assert.deepEqual(ids({currency:'IQD',warehouse:'الفرع'}),[]);
});

test('purchase summary sums all matching receipts at the original exchange rates in separate currencies',()=>{
 assert.deepEqual(purchaseSummary(index),[{currency:'IQD',value:2500},{currency:'USD',value:24.55}]);
 assert.deepEqual(purchaseSummary(matchingPurchases(index,{query:'الثاني'})),[{currency:'USD',value:24.45}]);
 assert.deepEqual(purchaseSummary([]),[]);
});

test('hidden receipts and hidden items never contribute monetary values or permit reconstruction by filters',()=>{
 for(const hidden of [{personalCostHidden:true},{items:[{personalCostHidden:true}]}]){
  const data=purchaseHistoryIndex([{...rows[0],...hidden},rows[1]],profile);
  assert.equal(data[1].money,null);
  assert.equal(data[1].row.personalCostHidden,true);
  assert.deepEqual(purchaseSummary(data),[]);
  assert.deepEqual(matchingPurchases(data,{currency:'IQD'}),[]);
 }
});
