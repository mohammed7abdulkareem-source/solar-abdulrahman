import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePayload} from '../app/currency-utils.mjs';
import {invoiceAttemptSignature} from '../app/inventory-valuation.mjs';
import {supplierDocument} from '../app/supplier-utils.mjs';
import {isPrimaryReceiptWarehouse,purchaseInboundText,savedInvoiceMessage} from '../app/purchase-inbound.mjs';

test('direct entry is an explicit new purchase instruction tied to the attempt signature',()=>{
 const meta={warehouseId:91,party:'مجهّز',currency:'IQD',mode:'credit'},items=[{id:1,qty:3,price:42}];
 const payload=invoicePayload('purchase',meta,items);
 assert.ok(!Object.hasOwn(payload,'directInbound'));
 const direct=invoicePayload('purchase',{...meta,directInbound:true},items);
 assert.equal(direct.directInbound,true);
 assert.notEqual(invoiceAttemptSignature(direct),invoiceAttemptSignature(payload));
 for(const kind of ['sale','system'])assert.ok(!Object.hasOwn(invoicePayload(kind,{...meta,directInbound:true},items),'directInbound'));
 assert.ok(!Object.hasOwn(invoicePayload('purchase',{...meta,directInbound:true},items,{id:13}),'directInbound'));
 const warehouses=[{id:1,primary:false},{id:91,primary:true}];
 assert.equal(isPrimaryReceiptWarehouse({warehouseId:'91',warehouses}),true);
 assert.equal(isPrimaryReceiptWarehouse({warehouseId:'1',warehouses}),false);
 assert.equal(isPrimaryReceiptWarehouse({warehouseId:'',warehouses:[]}),false);
});

test('warehouse responsibility follows the inbound receipt through priced and quantity-only purchase exports',()=>{
 const purchase={id:4,receiptNo:3,date:'2026-11-29',kind:'purchase',items:[{name:'لوح',qty:1,price:22}],total:22};
 for(const personalCostHidden of [true,false]){
  for(const [status,label] of [['pending','بانتظار تأكيد الاستلام'],['accepted','تم استلام المواد'],['direct','دخول مباشر']]){
   const inboundReceipt={status,issuerName:'صاحب الوصل',responsibleName:'أحمد <رزكار>'};
   const body=supplierDocument({...purchase,personalCostHidden,inboundReceipt}).body;
   assert.ok(body.includes(label));
   assert.ok(body.includes('أحمد &lt;رزكار&gt;'));
   assert.ok(!body.includes('<رزكار>'));
  }
 }
 assert.equal(purchaseInboundText(null),'');
 assert.equal(purchaseInboundText({status:'pending',managerName:'أحمد رزكار',issuerName:'سفيان'}),'بانتظار تأكيد الاستلام من أحمد رزكار');
 assert.equal(savedInvoiceMessage({receiptNo:3}),'تم حفظ الفاتورة #3');
 assert.match(savedInvoiceMessage({receiptNo:3,inboundReceipt:{status:'direct',issuerName:'سفيان'}}),/دخول مباشر · مسؤولية سفيان/);
 assert.equal(supplierDocument(purchase).body.includes('بانتظار تأكيد الاستلام'),false);
});
