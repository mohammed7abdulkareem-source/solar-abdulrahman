import test from 'node:test';
import assert from 'node:assert/strict';
import {sumMaterialQuantities,materialDifference,materialQuantity} from '../app/material-quantity.mjs';
import {
 filterMaterialRows,materialMovementDocument,materialReportMatchesSelection,
 materialVisibleTotals,materialPrice,materialMovementPresentation,movementTime,
} from '../app/material-movement-utils.mjs';

const base={productId:17,warehouseId:3,warehouseName:'الرئيسي',date:'2026-12-11T21:07:05Z',inQty:0,outQty:0};
const rows=[
 {...base,id:'first',receiptNo:12,kind:'purchase',inQty:'0.0004',balance:'13.0004'},
 {...base,id:'next',receiptNo:123,kind:'transfer_reserved',outQty:1,balance:'12.0004'},
 {...base,id:'release',receiptNo:123,kind:'transfer_cancelled',inQty:1,balance:'13.0004'},
 {...base,id:'last',receiptNo:31,kind:'system',outQty:8,balance:'5.0004',preparedByName:'احمد'},
];
const data={product:{id:17,name:'لوح',code:'0017'},warehouses:[{id:3,name:'الرئيسي',currentQty:99}],rows,withPrices:false};

test('decimal sums and pre-movement balances do not lose stored precision',()=>{
 assert.equal(sumMaterialQuantities(['9007199254740993.0002','0.0001']),'9007199254740993.0003');
 assert.equal(sumMaterialQuantities(['0.1',0.2]),0.3);
 assert.equal(materialDifference(5.0004,materialDifference(0,8)),13.0004);
 assert.equal(materialDifference(0.0004,0.001),-0.0006);
 assert.equal(materialQuantity(materialDifference(null,8)),'—');
 assert.equal(materialQuantity('4e-4'),'0.0004');
 assert.equal(sumMaterialQuantities(['bad',8]),null);
});
test('exact receipt numbers use # and support Arabic and Persian digits',()=>{
 assert.deepEqual(filterMaterialRows(rows,'all','# ١٢').map(r=>r.id),['first']);
 assert.deepEqual(filterMaterialRows(rows,'all','۱۲').map(r=>r.id),['first','next','release']);
 assert.deepEqual(filterMaterialRows(rows,'out','أحمد #٣١','system'),[rows[3]]);
 assert.deepEqual(filterMaterialRows(rows,'in','#123','reservation'),[rows[2]]);
});
test('reservations and releases are separated from physical transfers and retain original balances',()=>{
 const selected=filterMaterialRows(rows,'all','','reservation');
 assert.deepEqual(materialVisibleTotals(selected),{in:1,out:1,count:2,reservedOut:1,reservationReleased:1});
 assert.deepEqual(selected.map(row=>row.balance),['12.0004','13.0004']);
 assert.equal(filterMaterialRows(rows,'all','','transfer').length,0);
 assert.equal(materialVisibleTotals(rows).in,1.0004);
});
test('a reversed printout retains the last chronological balance and Baghdad time',()=>{
 const html=materialMovementDocument(data,rows,{newest:true});
 assert.match(html,/الأحدث أولاً/);
 assert.deepEqual([...html.matchAll(/data-movement-id="([^"]+)"/g)].map(m=>m[1]),['last','release','next','first']);
 assert.match(html,/data-last-warehouse="3">الرئيسي <bdi>5\.0004<\/bdi>/);
 assert.equal(rows[0].id,'first');
 assert.equal(movementTime(base.date),'12/12/2026, 00:07:05');
 assert.equal(movementTime('bad timestamp'),'—');
});
test('the aggregate report rejects unexpected warehouses, duplicates and incompatible price mode',()=>{
 const request={productId:17,warehouseId:'',withPrices:false};
 assert.ok(materialReportMatchesSelection(data,request));
 assert.ok(!materialReportMatchesSelection({...data,warehouses:[...data.warehouses,...data.warehouses]},request));
 assert.ok(!materialReportMatchesSelection({...data,rows:[...rows,{...base,warehouseId:4}]},request));
 assert.ok(!materialReportMatchesSelection({...data,withPrices:true},request));
 assert.ok(!materialReportMatchesSelection({...data,withPrices:true,canShowPrices:false},{...request,withPrices:true}));
});
test('a private supplier movement has no document details in search, expanded info or print',()=>{
 const row={...rows[0],id:'restricted:3',receiptNo:567899,party:'معرّف خاص',note:'بيان سري',createdByName:'المحرر الخاص',pricing:{kind:'purchase',unitPrice:555555}};
 const [safe]=filterMaterialRows([row]);
 assert.equal(safe.balance,'13.0004');
 for(const key of ['party','pricing','receiptNo','note','createdByName'])assert.ok(!(key in safe));
 assert.equal(materialMovementPresentation(row).party,'بيانات محجوبة');
 assert.equal(materialPrice(row).unit,'—');
 for(const term of ['#567899','سري','المحرر','معرف'])assert.equal(filterMaterialRows([row],'all',term).length,0);
 const html=materialMovementDocument({...data,withPrices:true},[row]);
 assert.doesNotMatch(html,/المحرر|معرّف|سري|567899|555,555/);
 assert.match(html,/بيانات محجوبة/);
 assert.match(html,/13\.0004/);
});
