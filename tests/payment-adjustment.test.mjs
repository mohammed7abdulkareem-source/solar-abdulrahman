import assert from 'node:assert/strict';
import test from 'node:test';
import {adjustmentStatus,canAdjustPayment,differenceReceipt,paymentAdjustmentPreview as preview,paymentDate} from '../app/payment-adjustment.mjs';
import {customerAccount,compactPeriod} from '../app/compact-party-utils.mjs';
import {ledgerTotals} from '../app/customer-ledger-utils.mjs';
import {customerMovementDocument} from '../app/customer-account-documents.mjs';
import {systemPaymentDocument} from '../app/system-payment-utils.mjs';

const ctx={kind:'system_payment',cash:true,datedDifference:true,originalTotal:2000000,total:2000000,balance:-500000,invoiceRemaining:-500000,cashBalance:2300000};
const admin={id:'a',active:true,user_type:'admin_staff',is_admin:true};
const cashRow={kind:'system_payment',canAdjustPayment:true};

test('a new net of 1.5m and a 500k refund give the same preview for an original 2m payment',()=>{
 const view=preview(ctx,'١٬٥٠٠٬٠٠٠');
 assert.deepEqual(view,preview(ctx,'۵۰۰,۰۰۰','','refund'));
 assert.deepEqual(view,{amount:1500000,delta:-500000,remaining:0,invoiceAfter:0,cashAfter:1800000,changed:true,error:'',valid:true});
 assert.equal(paymentDate('2026-12-25T21:01:00Z'),'26/12/2026');
 assert.equal(paymentDate('2026-12-25T20:59:59Z'),'25/12/2026');
});

test('only the difference from the latest net is posted, with no rounding drift',()=>{
 const adjusted={...ctx,total:1500000,cashBalance:1800000,balance:0,invoiceRemaining:0};
 const lower=preview(adjusted,'1,400,000');
 assert.equal(lower.delta,-100000);
 assert.equal(lower.remaining,100000);
 assert.equal(lower.cashAfter,1700000);
 const restore=preview({...adjusted,total:1400000,balance:100000,invoiceRemaining:100000},'1500000');
 assert.equal(restore.delta,100000);assert.equal(restore.valid,true);
 const partial=preview({...ctx,total:10.20,balance:-0.10,invoiceRemaining:-0.1,cashBalance:0.1},'10.10');
 assert.equal(partial.delta,-0.1);assert.equal(partial.remaining,0);assert.equal(partial.cashAfter,0);
});

test('zero explicitly refunds in full, but invalid, stale and excessive changes are refused',()=>{
 assert.equal(preview(ctx,'0').delta,-2000000);
 assert.equal(preview(ctx,'0').valid,true);
 for(const input of ['',null,'-10','0.001','nan','201X','1e2','1000000000001','2,000,000'])assert.equal(preview(ctx,input).valid,false,String(input));
 for(const input of ['0','2000001','-10'])assert.equal(preview(ctx,input,'','refund').valid,false,input);
 assert.equal(preview({...ctx,datedDifference:false},'1500000').valid,false);
 assert.match(preview({...ctx,cashBalance:499999},'1500000').error,/لا يكفي/);
 assert.match(preview(ctx,'2000001').error,/رصيد العميل/);
 assert.match(preview({...ctx,balance:900000,invoiceRemaining:100},'2000101').error,/المنظومة/);
});

test('limited cash access never reveals a made-up zero balance and charges remain noncash',()=>{
 for(const cashBalance of [null,undefined,'']){
  const refund=preview({...ctx,cashBalance},'1500000');
  assert.equal(refund.cashAfter,null);assert.equal(refund.valid,true);
 }
 const note=preview(ctx,'2000000','ملاحظة');
 assert.equal(note.delta,0);assert.equal(note.valid,true);
 const charge={cash:false,kind:'system_payment',total:-400,balance:500,cashBalance:100};
 const change=preview(charge,'300','نقل');
 assert.equal(change.remaining,400);assert.equal(change.cashAfter,null);
 assert.equal(change.valid,true);
 assert.equal(preview(charge,'0','سبب').valid,false);
 assert.equal(preview(charge,'300').valid,false);
});

test('editability needs the server grant, the payment grant and an unrestricted original',()=>{
 assert.equal(canAdjustPayment(admin,cashRow),true);
 const user={...admin,is_admin:false,permissions:{customerPayment:true}};
 assert.equal(canAdjustPayment(user,cashRow),false);
 assert.equal(canAdjustPayment(user,{...cashRow,kind:'customer_payment'}),true);
 for(const change of [{canAdjustPayment:undefined},{receiptRestricted:true},{isAdjustment:true},{mode:'payment_supplement'},{kind:'supplier_payment'},{kind:'customer_refund'}]){
  assert.equal(canAdjustPayment(admin,{...cashRow,...change}),false);
 }
 assert.equal(canAdjustPayment({...admin,active:false},cashRow),false);
});

test('customer totals use signed refunds and retain prior periods, credits and sales separately',()=>{
 const date='2026-12-15T14:00:00Z';
 const {rows}=customerAccount({rows:[
  {id:1,kind:'sale',date,cash:false,total:1500000},
  {id:2,kind:'customer_payment',date,cash:true,total:2000000,mode:'payment',netTotal:1500000},
  {id:3,kind:'customer_payment',date:'2026-12-22T12:00:00Z',cash:true,total:-500000,mode:'payment_refund'},
  {id:4,kind:'customer_payment',date:'2026-12-23T12:00:00Z',cash:true,total:100000,mode:'payment_supplement'},
  {id:5,kind:'customer_payment',date:'2026-12-24T12:00:00Z',cash:false,total:-100000,mode:'charge_other'}
 ]});
 assert.equal(rows[2].category,'payments');assert.equal(rows[2].label,'ردّ فرق التسديد');
 assert.equal(rows[3].label,'تكملة التسديد');assert.equal(rows[4].category,'charges');
 const past=compactPeriod(rows,'','2026-12-21');
 assert.equal(past.balance,-500000);assert.equal(past.payments,2000000);
 const day=compactPeriod(rows,'2026-12-22','2026-12-22','payments');
 assert.equal(day.opening,-500000);assert.equal(day.balance,0);assert.equal(day.payments,-500000);
 assert.equal(ledgerTotals(day.rows).payments,-500000);
 const now=compactPeriod(rows);
 assert.equal(now.balance,0);assert.equal(now.payments,1600000);assert.equal(ledgerTotals(rows).payments,1600000);
});

test('customer proof prints the linked receipt, date and net, never the private box balance',()=>{
 const result={id:12,receiptNo:18,kind:'system_payment',movementId:19,movementReceiptNo:20,delta:-500000,
  originalTotal:2000000,netBefore:2000000,total:1500000,party:'أحمد <test>',postedAt:'2026-12-25T21:04:00Z',
  mode:'payment_refund',oldBalance:-500000,remaining:0,reason:'<script>bad()</script>',cashBefore:5730000,cashAfter:5230000,
  actorName:'المسجل',cashOwnerName:'القاصة',invoiceNo:40,invoiceAfter:0};
 assert.match(adjustmentStatus(result),/500,000.*#20.*1,500,000/);
 const receipt=differenceReceipt(result);
 assert.equal(receipt.cashBefore,undefined);assert.equal(receipt.cashAfter,undefined);
 const doc=customerMovementDocument({type:'payment',receipt},{});
 assert.equal(doc.title,'وصل ردّ فرق التسديد');
 for(const word of ['500,000','1,500,000','2,000,000','#18','#40','26/12/2026','الحساب مسدّد','&lt;script&gt;'])assert.ok(doc.body.includes(word),word);
 assert.doesNotMatch(doc.body,/<test>|<script>|5,730,000|5,230,000|غير نقدية/);
 const top=systemPaymentDocument({...result,mode:'payment',hasAdjustments:true,total:2000000,netTotal:1500000,adjustments:[{delta:-500000,netTotal:1500000,date:result.postedAt,receiptNo:20}]});
 assert.equal(top.title,'وصل قبض');assert.match(top.body,/صافي التسديد الحالي/);assert.match(top.body,/#20/);
 assert.equal(systemPaymentDocument({...receipt,total:500000,mode:'payment_supplement'}).title,'وصل تكملة التسديد');
 assert.equal(differenceReceipt({...result,delta:0}),null);
});
