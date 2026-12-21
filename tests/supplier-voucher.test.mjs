import test from 'node:test';
import assert from 'node:assert/strict';
import {a4} from '../app/document-template.mjs';
import {supplierDocument} from '../app/supplier-utils.mjs';
import {archivedSupplierPayment} from '../app/compact-party-utils.mjs';
import {voucherValues,withPostedBalances} from '../app/supplier-voucher-values.mjs';
import {previewMarkup} from '../app/premium-pdf.mjs';

const receipt={kind:'supplier_payment',id:9011244,receiptNo:24,party:'مجهز <تجريبي>',date:'2026-12-21T21:05:00Z',
 supplierId:52,accountRevision:1,cash:true,total:5700000,cashAmount:5700000,cashCurrency:'IQD',accountAmount:3366.80,
 accountCurrency:'USD',marketRate:1693,creatorName:'محاسب تجريبي',notes:'.'};
const posting={id:28,revision:1,currency:'USD',transaction:{id:receipt.id,kind:receipt.kind,receipt_no:24,
 account_amount:3366.8,total:5700000,cash:true},created_at:receipt.date,delta:-3366.8};
const ledger={supplierId:52,revision:2,currency:'IQD',balance:93881,rows:[
 {id:25,revision:1,currency:'USD',created_at:'2026-12-18T08:00:00Z',delta:1481531.69,receiptRestricted:true},
 posting,
 {id:29,revision:1,currency:'USD',created_at:'2026-12-22T08:00:00Z',delta:-50},
 {id:30,revision:2,currency:'IQD',created_at:'2026-12-23T08:00:00Z',delta:93881}
]};

test('the archived receipt uses the original posting, currency and exchange rate, not a later statement total',()=>{
 const row=archivedSupplierPayment(receipt,ledger);
 assert.equal(row.beforeBalance,1481531.69);
 assert.equal(row.afterBalance,1478164.89);
 assert.equal(receipt.beforeBalance,undefined);
 const d=supplierDocument(row);
 assert.equal(d.total,'5,700,000 د.ع');
 assert.match(d.body,/3,366\.80/);
 assert.match(d.body,/1,478,164\.89/);
 assert.match(d.body,/1,693/);
 assert.match(d.body,/22\/12\/2026/);
 assert.match(d.body,/رقم الوصل/);
 assert.match(d.body,/مستحق للمورد/);
 assert.match(d.body,/توقيع المستلم/);
 assert.match(d.body,/&lt;تجريبي&gt;/);
 assert.doesNotMatch(d.body,/9011244|93,881|class="svNotes"/);
 const html=a4(d.title,d.body,d.total,d.subtitle);
 assert.match(html,/supplierVoucherSheet/);
 assert.equal((html.match(/5,700,000/g)||[]).length,1);
 assert.match(previewMarkup('', 'account'),/value="3">300%/);
});

test('never borrow a balance from another supplier, revision, currency, reversal or restricted entry',()=>{
 for(const statement of [null,{...ledger,supplierId:8},...[
  {receiptRestricted:true},{currency:'IQD'},{revision:3},{correction_for:46},{transaction:null},
  {transaction:{...posting.transaction,id:72}}
 ].map(diff=>({...ledger,rows:[{...posting,...diff}]}))]){
  assert.equal(archivedSupplierPayment(receipt,statement),receipt);
 }
 const issued={...receipt,beforeBalance:0,afterBalance:-3366.8};
 assert.deepEqual(archivedSupplierPayment(issued,ledger),issued);
 assert.equal(withPostedBalances(receipt,{balance:200,effect:25,category:'adjustment',original:receipt}),receipt);
});

test('draft, voided, prepayment and noncash vouchers have distinct status, direction and signature treatment',()=>{
 const draft=supplierDocument({...receipt,draft:true});
 assert.match(draft.body,/مسودة/);
 assert.doesNotMatch(draft.body,/توقيع المستلم/);
 const voided=supplierDocument({...receipt,voided:true});
 assert.match(voided.subtitle,/ملغى/);
 assert.doesNotMatch(voided.body,/وصل محفوظ|توقيع المستلم/);
 const zero=supplierDocument({...receipt,beforeBalance:3366.8,afterBalance:0});
 assert.match(zero.body,/الحساب متعادل/);
 assert.match(supplierDocument({...receipt,afterBalance:-24}).body,/رصيد لنا عند المورد/);
 const noncash=supplierDocument({...receipt,mode:'charge_old_balance',sourceCurrency:'USD',sourceSubtotal:-25,total:-42325,accountAmount:-25});
 assert.match(noncash.body,/توقيع الحسابات/);
 assert.equal(noncash.total,'25 $');
 assert.doesNotMatch(noncash.body,/المدفوع من القاصة|توقيع المستلم/);
});

test('missing amounts, dates, notes and legacy foreign currency never generate an invented conversion',()=>{
 const row={...receipt,date:'invalid',accountAmount:null,cashAmount:' ',marketRate:1,exchangeRate:1,notes:'ملاحظة <b>مهمة</b>'};
 const d=supplierDocument(row);
 const values=voucherValues(row,false);
 assert.equal(values.rate,null);
 assert.equal(values.accountValue,null);
 assert.match(d.body,/غير مسجّل/);
 assert.match(d.body,/&lt;b&gt;مهمة&lt;\/b&gt;/);
 assert.doesNotMatch(d.body,/سعر الصرف المثبّت|Invalid Date|NaN|<b>مهمة/);
});
