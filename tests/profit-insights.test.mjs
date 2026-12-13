import {test} from 'node:test';
import assert from 'node:assert/strict';
import {companyProfitSplit,profitCycleLines,validProfitCycle,cycleCaption} from '../app/profit-insights.mjs';
import {verifyProfitBalance} from '../app/profit-report-model.mjs';

test('two margins reconcile by beneficiary with zero floors, transferred losses, standalone expenses and deleted checkpoints',()=>{
 const sale={kind:'sale',ownerId:'a',ownerName:'سفيان',value:100.01,beneficiaryProfit:60.01};
 const system={kind:'system',ownerId:'b',ownerName:'أشرف',value:50.02,beneficiaryProfit:-15.98};
 const rows=[sale,system,{...sale,beneficiaryProfit:100.01},{...sale,value:0,deleted:true},
  {...system,kind:'cash_expense',value:-23.04},{...sale,kind:'fx_gain',value:0.01}];
 const balance={ownerId:'all',period:{earned:227.01},rows};
 const {users,...totals}=companyProfitSplit(balance);
 assert.deepEqual(totals,{internal:106,customer:144.04,invoices:250.04,other:-23.03,net:227.01,count:3});
 assert.equal(users.length,2);
 assert.equal(users[0].net,200.03);
 assert.equal(users[1].customer,-15.98);
 assert.equal(companyProfitSplit({...balance,period:{earned:227}}),null);
 assert.equal(companyProfitSplit({...balance,ownerId:'a'}),null);
});

test('a cycle matches all three signed amounts and uses the Baghdad time of approval or reset',()=>{
 const cycle={kind:'reset',at:'2026-12-03T21:01:02.123Z',through:null,earned:9.99,carried:-2,adjustments:-10,available:-2.01};
 const rows=[{cycleBucket:'carried',available:-2},{cycleBucket:'earned',kind:'sale',available:10},
  {cycleBucket:'earned',kind:'cash_expense',available:-0.01},{cycleBucket:'adjustments',available:-10}];
 assert.ok(validProfitCycle(cycle,{available:-2.01},rows));
 assert.ok(!validProfitCycle(cycle,{available:-2.01},rows.slice(1)));
 assert.ok(!validProfitCycle(cycle,{available:9.99},rows));
 assert.match(cycleCaption(cycle),/تصفير.*04\/12\/2026 00:01/);
 assert.deepEqual(profitCycleLines(rows).map(([,n])=>n),[10,0,-0.01]);
});

test('missing cycle or unexpected company data in the personal statement fails closed',()=>{
 const scope={owner:'abc',from:'',to:'',type:'all',admin:false};
 const period={earned:100,adjustments:0,available:100,settled:0};
 const balance={ownerId:'abc',currency:'IQD',type:'all',period,remaining:100,rows:[{ownerId:'abc',cycleBucket:'earned',available:100}]};
 assert.throws(()=>verifyProfitBalance(balance,scope));
 balance.cycle={kind:'beginning',at:null,through:null,...period,carried:0};
 assert.equal(verifyProfitBalance(balance,scope),balance);
 balance.rows[0].companyReceiptProfit=325;
 assert.throws(()=>verifyProfitBalance(balance,scope));
});
