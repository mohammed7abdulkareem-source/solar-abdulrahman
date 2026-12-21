import test from 'node:test';
import assert from 'node:assert/strict';
import {customerAccount,compactPeriod} from '../app/compact-party-utils.mjs';
import {customerLedgerDocument} from '../app/customer-ledger-document.mjs';
import {dateRange,ledgerQuery,ledgerTotals,ledgerCsv,ledgerFilter,previousBalance,customerDirection,initialLedger} from '../app/customer-ledger-utils.mjs';

const account=customerAccount({name:'<عميل> ١',customerType:'wholesale',balance:2849.75,rows:[
 {id:2,date:'2026-12-01T21:00:00Z',kind:'sale',receiptNo:15,total:2400,cash:false,notes:'مبيع بالأجل'},
 {id:1,date:'2026-12-01T20:59:59Z',mode:'opening_balance',total:-1000,effect:1000,kind:'customer_payment'},
 {id:3,date:'2026-12-02T13:00:00Z',kind:'customer_payment',receiptNo:16,total:500.25,notes:'=x, "m"'},
 {id:4,date:'2026-12-02T13:00:00Z',kind:'sale',cash:true,receiptNo:17,total:400},
 {id:5,date:'2026-12-03T20:00:00Z',receiptRestricted:true,kind:'customer_payment',total:50,effect:-50,notes:'forbidden',creatorName:'forbidden',receiptNo:333}
]});
const all=compactPeriod(account.rows);

test('cash sales show their own amount but only posted credit movements change the customer balance',()=>{
 assert.deepEqual(all.all.map(previousBalance),[0,1000,3400,2899.75,2899.75]);
 assert.deepEqual(all.all.map(r=>r.balance),[1000,3400,2899.75,2899.75,2849.75]);
 assert.deepEqual(ledgerTotals(all.all),{sales:2800,cashSales:400,payments:500.25,salesCount:2,paidCount:1,
  increases:3400,decreases:550.25,net:2849.75,restricted:true});
 assert.equal(customerDirection(0),'الحساب متعادل');
 assert.equal(customerDirection(-2),'رصيد للعميل عندنا');
 assert.equal(customerDirection(100),'مستحق لنا على العميل');
});

test('Baghdad date boundaries and receipt filters retain the opening and closing balances',()=>{
 const period=compactPeriod(account.rows,'2026-12-02','2026-12-02');
 const selection=ledgerFilter(period,'payments','');
 assert.equal(selection.opening,1000);
 assert.equal(selection.balance,2899.75);
 assert.equal(selection.rows.length,1);
 assert.equal(previousBalance(selection.rows[0]),3400);
 assert.equal(selection.visibleTotals.net,-500.25);
 assert.deepEqual(selection.counts,{all:3,payments:1,invoices:2,other:0});
 const later=ledgerFilter(compactPeriod(account.rows,'2026-12-12'),'all','');
 assert.equal(later.opening,2849.75);
 assert.equal(later.balance,2849.75);
 assert.equal(later.rows.length,0);
 assert.equal(ledgerFilter(period,'invoices','#١٧').rows[0].amount,400);
 assert.equal(ledgerQuery('# ۱۶'),'16');
 assert.equal(ledgerQuery('# ١٢٬٠٢٥'),'12025');
 assert.equal(ledgerFilter(period,'invoices','بالأجل').rows.length,1);
 assert.deepEqual(dateRange('7','2024-03-02'),{days:'7',from:'2024-02-25',to:'2024-03-02'});
 assert.deepEqual(dateRange('month','2026-12-03'),{days:'month',from:'2026-12-01',to:'2026-12-03'});
});

test('restricted receipts leave only their financial effect in screen, PDF and spreadsheet',()=>{
 const filtered=ledgerFilter(all,'all','');
 const html=customerLedgerDocument(account,filtered,initialLedger);
 const csv=ledgerCsv(account,filtered,initialLedger);
 for(const content of [JSON.stringify(filtered),html,csv])assert.doesNotMatch(content,/forbidden|333/);
 assert.ok(html.includes('2,849.75')&&html.includes('دون تغيير'));
 assert.match(html,/&lt;عميل&gt;/);
 assert.match(csv,/2849\.75/);
 assert.ok(csv.includes(`"'=x, ""m"""`));
 assert.equal(ledgerFilter(all,'all','forbidden').rows.length,0);
 assert.ok(filtered.rows.at(-1).receiptRestricted);
});

test('the statement includes only selected rows and can paginate a very long note without a second amount',()=>{
 const options={...initialLedger,category:'payments',query:'<a>'};
 const selected=ledgerFilter(all,'payments','');
 const html=customerLedgerDocument(account,selected,options);
 assert.match(html,/&lt;a&gt;/);
 assert.ok(html.includes('2,899.75')&&html.includes('2,849.75'));
 assert.doesNotMatch(html,/مبيع بالأجل/);
 const period=ledgerFilter(compactPeriod([{...account.rows[0],notes:'ملاحظة '.repeat(320)+'<script>آخر السطر</script>'}]),'all','');
 const long=customerLedgerDocument(account,period,initialLedger);
 assert.match(long,/<tr class="lgContinuation">/);
 assert.match(long,/&lt;script&gt;آخر السطر/);
 assert.equal((long.match(/<td data-kind="debit"/g)||[]).length,1);
});
