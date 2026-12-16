import test from 'node:test';
import assert from 'node:assert/strict';
import {profitStatementDocument,profitStatementRows,profitStatementSummary} from '../app/profit-statement-report.mjs';

const at='2026-12-16T22:00:00Z';
const sale={kind:'sale',date:'2026-12-15',label:'فاتورة ١',value:110,settled:10,available:100};
const reset={kind:'external_adjustment',date:at,value:-100,settled:0,available:-100,adjustment:{before:100,after:0,delta:-100}};
const lastExternalReset={at,before:100,after:0};
const ledger={ownerName:'مستخدم',rows:[sale,reset],retainedProfit:0,available:0,lastExternalReset,
 period:{earned:110,internalSettled:10,externalSettled:100,externalCount:1,settled:110,adjustments:0,available:0}};

test('zeroing is a signed settlement in print, with the historical receipts preserved',()=>{
 const original=structuredClone(ledger);
 const html=profitStatementDocument(ledger,'','2026-12-17');
 assert.match(html,/الرصيد المتبقي بعد التسوية: 0 د.ع/);
 assert.match(html,/آخر تسوية خارجية · 17\/12\/2026 01:00/);
 assert.match(html,/المسوّى داخل البرنامج<\/span><strong>10 د.ع/);
 assert.match(html,/المسوّى خارجيًا<\/span><strong>100 د.ع/);
 assert.match(html,/إجمالي المسوّى<\/span><strong>110 د.ع/);
 assert.match(html,/صافي أثر حركات الفترة<\/span><strong>0 د.ع/);
 assert.match(html,/تسوية خارجية · تصفير الرصيد<\/td><td>-100/);
 assert.doesNotMatch(html,/غير المسوّى|تعديلات الرصيد الأخرى/);
 const snapshot=profitStatementRows(ledger.rows,500,{snapshot:true});
 assert.match(snapshot,/وقت الطلب: <b>500 د.ع/);
 assert.match(snapshot,/لقطة محفوظة/);
 assert.deepEqual(ledger,original);
});

test('a report ending before the reset keeps period figures distinct from the current all-time balance',()=>{
 const data={...ledger,rows:[sale],retainedProfit:25,available:100,
  period:{earned:110,internalSettled:10,externalSettled:0,externalCount:0,settled:10,adjustments:0,available:100}};
 const html=profitStatementDocument(data,'','2026-12-15');
 assert.match(html,/الرصيد المتبقي بعد التسوية: 25 د.ع/);
 assert.match(html,/آخر تسوية خارجية/);
 assert.match(html,/صافي أثر حركات الفترة<\/span><strong>100 د.ع/);
 assert.doesNotMatch(html,/المسوّى خارجيًا|غير المسوّى/);
});

test('legacy rows classify only zero targets, including a deficit offset, without counting adjustments as profit',()=>{
 const change={kind:'external_adjustment',date:'2026-12-17',value:-15,settled:0,available:-15,adjustment:{before:0,after:-15,delta:-15}};
 const deficit={kind:'external_adjustment',date:'2026-12-18',value:15,settled:0,available:15,adjustment:{before:-15,after:0,delta:15}};
 const rows=[sale,reset,change,deficit];
 for(const period of [undefined,{earned:110,settled:10,adjustments:-100,available:0}]){
  const result=profitStatementSummary({period,rows,retainedProfit:0,available:0});
  assert.deepEqual(result,{earned:110,internalSettled:10,externalSettled:85,externalCount:2,settled:95,
   adjustments:-15,available:0,lastExternalReset:{at:'2026-12-18',before:-15,after:0},hasReset:true});
 }
 const debt=profitStatementSummary({rows:[deficit],available:15});
 assert.equal(debt.externalSettled,-15);
 assert.equal(debt.earned,0);
 assert.equal(debt.adjustments,0);
});

test('server totals take precedence over a subset of movements and preserve checkpoint precision',()=>{
 const period={...ledger.period,internalSettled:10.003478,externalSettled:99.996522};
 const summary=profitStatementSummary({...ledger,period,rows:[sale]});
 assert.deepEqual(summary,{...period,lastExternalReset,hasReset:true});
});

test('a nonzero adjustment remains separate from settled amounts and does not create a reset',()=>{
 const data={ownerName:'مستخدم',retainedProfit:80,available:80,rows:[sale,
  {kind:'external_adjustment',date:at,value:-20,settled:0,available:-20,adjustment:{before:100,after:80,delta:-20}}],
  period:{earned:110,internalSettled:10,externalSettled:0,externalCount:0,settled:10,adjustments:-20,available:80}};
 const html=profitStatementDocument(data,'','2026-12-17');
 assert.match(html,/تعديلات الرصيد الأخرى<\/span><strong>-20 د.ع/);
 assert.match(html,/إجمالي المسوّى<\/span><strong>10 د.ع/);
 assert.match(html,/تعديل رصيد خارجي/);
 assert.doesNotMatch(html,/المسوّى خارجيًا|آخر تسوية خارجية|تصفير الرصيد/);
});
