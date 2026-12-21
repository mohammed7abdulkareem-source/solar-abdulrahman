import test from 'node:test';
import assert from 'node:assert/strict';
import {structuredNotification,notificationPreview} from '../app/notification-details.mjs';
import {searchNotifications} from '../app/notification-history-data.mjs';
const entry={event:'purchase_received',body:'مورد محجوب',details:{
 type:'purchase_received',warehouseName:'المخزن الرئيسي',buyerName:'  أحمد علي  ',items:[{name:'بطارية',qty:1,cost:875500}],
 updatedByName:'مسؤول المخزن',supplier:'مورد محجوب',phone:'009640000000'
}};
test('the entry preview and search index show the saved buyer, not the recipient, approver or supplier',()=>{
 const data=structuredNotification(entry);
 assert.equal(data.buyerName,'أحمد علي');
 assert.match(notificationPreview(entry).body,/المخزن الرئيسي · سجّل الشراء أحمد علي/);
 assert.deepEqual(searchNotifications([entry],'احمد بطارية'),[entry]);
 for(const term of ['مسؤول','مورد','875500','009640000000']){
  assert.equal(searchNotifications([entry],term).length,0);
  assert.ok(!JSON.stringify(data).includes(term));
 }
});
test('older or malformed arrivals never guess the buyer from untrusted fields',()=>{
 for(const buyerName of [null,undefined,' ',{name:'other'}]){
  const old={...entry,buyerName:'someone',details:{...entry.details,buyerName}};
  assert.equal(structuredNotification(old).buyerName,'');
  assert.ok(!notificationPreview(old).body.includes('سجّل الشراء'));
 }
});
