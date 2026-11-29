import test from 'node:test';
import assert from 'node:assert/strict';
import {cashLedgerRows,cashMovementBody} from '../app/cash-movement-utils.mjs';
import {cashLedgerBody} from '../app/cash-utils.mjs';

test('a dual-currency reset has one boundary per owner and separate resets remain visible',()=>{
 const reset=(id,owner,currency)=>({id:id+owner+currency,owner_id:owner,ownerName:owner,currency,reconciliation:{id,mode:'zero',receiptNo:3,currency:'both'}});
 const source=[reset('second','A','IQD'),reset('first','A','USD'),reset('first','A','IQD'),reset('first','B','IQD'),{id:'adjustment',reconciliation:{id:'set',mode:'set'}}];
 const rows=cashLedgerRows(source);
 assert.deepEqual(rows.map(r=>r.showReset),[true,true,false,true,false]);
 assert.equal(source.some(r=>Object.hasOwn(r,'showReset')),false);
 // A second page containing the second currency still identifies the reset.
 assert.equal(cashLedgerRows([source[2]])[0].showReset,true);
});
test('cash exports preserve historical reset boundaries and escape notes and names',()=>{
 const html=cashLedgerBody({ownerId:'A',ownerName:'<قاصة>',summary:{},rows:[{id:'fx:1',owner_id:'A',ownerName:'<قاصة>',created_at:'2026-10-21T09:00:00Z',currency:'IQD',delta:-100,balance:999,kind:'cash_reconcile',note:'<script>x</script>',reconciliation:{id:'r',mode:'zero',receiptNo:1,currency:'IQD',afterIQD:0}}]},{});
 assert.match(html,/تصفير قاصة &lt;قاصة&gt;/);assert.match(html,/colspan="6"/);assert.doesNotMatch(html,/<script>/);assert.doesNotMatch(html,/>999<\/td>/);
});
test('movement documents show before/after, direction, transfer parties, and only supplied item fields',()=>{
 const html=cashMovementBody({currency:'IQD',ownerName:'مكتب',date:'2026-10-21T09:00:00Z',delta:-3000,amount:3000,before:10000,after:7000,note:'<رفض>',items:[],transfer:{sender:'صاحب القاصة',recipient:'الإدارة',amount:3000,expense:0,status:'accepted'}},'تحويل صادر');
 assert.match(html,/10,000/);assert.match(html,/7,000/);assert.match(html,/−3,000/);assert.match(html,/من صاحب القاصة إلى الإدارة/);assert.match(html,/تم الاستلام/);assert.match(html,/&lt;رفض&gt;/);
});

test('filtered cash PDF names transfer parties and uses individual cashbox balances in all-box view',()=>{
 const stamp={created_at:'2026-11-20T09:00:00Z',currency:'IQD'};
 const html=cashLedgerBody({ownerName:'جميع القاصات',ownerId:null,rows:[
  {...stamp,kind:'transfer_in',ownerName:'قاصة أ',delta:100,ownerBalance:1700,balance:65000,transfer:{sender:'موظف <أ>',recipient:'قاصة أ',decidedBy:'قرار ب',status:'accepted'}},
  {...stamp,kind:'sale',receiptRestricted:true,ownerName:'صاحب خاص',party:'زبون محجوب',note:'ملاحظة خاصة',receipt_no:14532,delta:5,balance:70000}
 ]},{type:'transfers',direction:'in',currency:'IQD',query:'<طرف>',from:'',to:''});
 assert.match(html,/موظف &lt;أ&gt;/);assert.match(html,/اعتمد الاستلام قرار ب/);
 assert.match(html,/1,700/);assert.match(html,/غير متوفر/);assert.match(html,/الداخل 105 د.ع/);
 assert.match(html,/&lt;طرف&gt;/);assert.match(html,/بداية الحركات/);assert.match(html,/الحركات بين القاصات/);
 assert.doesNotMatch(html,/65,000|70,000|صاحب خاص|زبون محجوب|14532|ملاحظة خاصة/);
});

test('long ledger notes continue across printable table rows',()=>{
 const note='م'.repeat(1900)+'نهاية البيان';
 const body=cashLedgerBody({ownerName:'قاصة',rows:[{created_at:'2026-11-01T12:00Z',currency:'IQD',delta:1,note} ]},{});
 assert.equal((body.match(/تكملة البيان/g)||[]).length,7);
 assert.match(body,/نهاية البيان/);
 assert.ok(!body.includes('م'.repeat(261)));
});
