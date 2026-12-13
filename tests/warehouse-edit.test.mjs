import test from 'node:test';
import assert from 'node:assert/strict';
import {warehouseLineLimits,warehouseCapacity,warehouseEditError,warehouseEditPayload} from '../app/warehouse-edit-utils.mjs';
test('warehouse edits use free stock in the selected location plus the booked invoice quantity',()=>{
 const products=[{id:1,qty:2},{id:2,qty:0}],booked=[{lineId:10,productId:'1',qty:3,name:'A'}];
 assert.equal(warehouseCapacity(products,booked,1),5);
 assert.equal(warehouseEditError([{productId:1,qty:5,name:'A'}],products,booked),'');
 assert.match(warehouseEditError([{productId:1,qty:3,name:'A'},{productId:'1',qty:3,name:'A'}],products,booked),/أكبر/);
 assert.match(warehouseEditError([{productId:2,qty:1,name:'B'}],products,booked),/أكبر/);
 for(const qty of ['',0,-1,Infinity,'NaN',.0001,1000001])assert.ok(warehouseEditError([{productId:1,qty,name:'A'}],products,booked));
 assert.equal(warehouseEditError([{productId:1,qty:1.125,name:'A'}],products,booked),'');
 assert.deepEqual(warehouseEditPayload([{lineId:10,productId:1,qty:'2',price:999},{productId:2,qty:'1'}]),[{lineId:10,productId:1,qty:2},{lineId:null,productId:2,qty:1}]);
});


test('shared line capacity uses exact thousandths and the original booking only once',()=>{
 const sameProduct=[{productId:4,qty:'0.1',name:'لوح'},{productId:'4',qty:'0.2',name:'لوح'}];
 const products=[{id:4,qty:.3}];
 assert.deepEqual(warehouseLineLimits(sameProduct,products,[]),[.1,.2]);
 assert.equal(warehouseEditError(sameProduct,products,[]),'');
 const booked=[{productId:4,qty:1}];
 assert.deepEqual(warehouseLineLimits(sameProduct,products,booked),[1.1,1.2]);
 const tooMany=[sameProduct[0],{productId:4,qty:1.201,name:'لوح'}];
 assert.match(warehouseEditError(tooMany,products,booked),/أكبر/);
 assert.deepEqual(warehouseLineLimits(tooMany,products,booked),[.099,1.2]);
 assert.deepEqual(warehouseLineLimits([{productId:88,qty:3}],products,booked),[0]);
});
