import test from 'node:test';
import assert from 'node:assert/strict';
import {profitBalanceReport,profitSplitDocument,profitUsersReport} from '../app/profit-balance-report.mjs';
import {profitCycleDocument,profitCyclesDocument} from '../app/profit-cycle-document.mjs';
import {profitMaterialDocument} from '../app/profit-material-document.mjs';
import {verifyProfitBalance,verifyProfitUsers} from '../app/profit-report-model.mjs';
import {validProfitCycle,periodSettlementLines} from '../app/profit-insights.mjs';

const scope={owner:'u1',from:'2026-12-01',to:'2026-12-17',type:'all',admin:false};
const reset={at:'2026-12-16T22:00:00Z',before:26201,after:0};
const invoice={ownerId:'u1',date:'2026-12-15',label:'بيع',key:'tx:1',kind:'sale',value:26301,settled:100,available:26201,cycleBucket:'carried'};
const external={ownerId:'u1',date:reset.at,kind:'external_adjustment',adjustment:{...reset,delta:-26201},
 value:-26201,settled:0,available:-26201,cycleBucket:'carried'};
const period={earned:26301,settled:26301,internalSettled:100,externalSettled:26201,externalCount:1,adjustments:0,available:0};
const balance={ownerId:'u1',currency:'IQD',from:scope.from,to:scope.to,type:'all',rows:[invoice,external],period,remaining:0,lastExternalReset:reset};
const user={id:'u1',name:'مستخدم & شخص',active:true,invoiceCount:1,period,lastExternalReset:reset,remaining:0,
 employeeShare:30,supplierShare:70,legacyRetained:0,approvedAmount:100,approvedCount:1,comparison:{personalEarned:26301,companyEarned:27000}};
const print=account=>profitBalanceReport({balance:account,ownerName:user.name,scope:'user-period'});

test('current balance and signed period settlements appear independently of the historical profit and approved payouts',()=>{
 const original=structuredClone(balance);
 assert.equal(verifyProfitBalance(balance,scope),balance);
 const html=print(balance);
 assert.match(html,/بعد التسوية: <bdi[^>]*>0</);
 assert.match(html,/آخر تسوية خارجية · 17\/12\/2026 01:00/);
 assert.match(html,/ربح الفترة قبل التسويات<\/span><strong><bdi[^>]*>26,301/);
 assert.match(html,/المسوّى خارجيًا<\/span><strong><bdi[^>]*>26,201/);
 assert.match(html,/المسوّى داخل البرنامج<\/span><strong><bdi[^>]*>100/);
 assert.match(html,/إجمالي المسوّى<\/span><strong><bdi[^>]*>26,301/);
 assert.match(html,/تسوية خارجية · تصفير الرصيد/);
 assert.doesNotMatch(html,/غير المسوّى|تعديلات الرصيد الأخرى/);
 assert.deepEqual(balance,original);
 const response={from:scope.from,to:scope.to,type:scope.type,users:[user]};
 assert.equal(verifyProfitUsers(response,scope)[0],user);
 const directory=profitUsersReport(response);
 assert.match(directory,/مستخدم &amp; شخص/);
 assert.match(directory,/الرصيد الحالي/);
 assert.match(directory,/26,201/);
 assert.match(directory,/حصة المستخدم المصروفة/);
 assert.doesNotMatch(directory,/غير المسوّى/);
});

test('a period predating the reset preserves the historical movement and clearly shows today’s balance',()=>{
 const earlier={...balance,to:'2026-12-15',rows:[invoice],remaining:17,
  period:{...period,settled:100,externalCount:0,externalSettled:0,available:26201}};
 const html=print(earlier);
 assert.match(html,/بعد التسوية: <bdi[^>]*>17</);
 assert.match(html,/صافي أثر حركات الفترة<\/span><strong><bdi[^>]*>26,201/);
 assert.match(html,/آخر تسوية خارجية/);
 assert.doesNotMatch(html,/غير المسوّى|المسوّى خارجيًا/);
 const detail=profitMaterialDocument({kind:'sale',date:invoice.date,netProfit:invoice.value,grossProfit:invoice.value,items:[]},invoice,{lastExternalReset:reset});
 assert.match(detail.body,/صافي أثر الحركة/);
 assert.doesNotMatch(detail.body,/غير المسوّى/);
 assert.match(detail.total,/26,301/);
});

test('cycle and directory prints show the external closing balance with no carried invoices due again',()=>{
 const cycle={kind:'reset',at:reset.at,earned:0,adjustments:0,carried:0,available:0};
 const ledger={...balance,cycle,from:null};
 const html=profitCycleDocument({balance:ledger,ownerName:'الاسم'});
 assert.match(html,/الرصيد الحالي بعد التسويات[^<]*<bdi[^>]*>0</);
 assert.match(html,/آخر تسوية خارجية/);
 assert.match(html,/26,201/);
 assert.doesNotMatch(html,/26,301/);
 const roster=profitCyclesDocument({users:[{...user,cycle}],to:balance.to});
 assert.match(roster,/مجموع الأرصدة الحالية<\/span><strong><bdi[^>]*>0</);
 assert.match(roster,/26,201/);
 assert.doesNotMatch(roster,/27,000/);
});

test('the company print shows a separate user balance block without deducting a reset or disclosing it to employees',()=>{
 const summary={externalCount:1,externalSettled:26201,remaining:17};
 const company={...balance,ownerId:'all',remaining:26900,lastExternalReset:null,userSettlements:summary,
  rows:[{...invoice,value:27000,beneficiaryProfit:26301}],period:{earned:27000,settled:100,adjustments:0,available:26900}};
 assert.equal(verifyProfitBalance(company,{...scope,admin:true,owner:'all'}),company);
 for(const html of [profitSplitDocument(company),profitBalanceReport({balance:company,scope:'company-period'})]){
  assert.match(html,/صافي ربح الشركة[^<]*<bdi[^>]*>27,000/);
  assert.match(html,/المسوّى خارجيًا خلال الفترة<\/span><strong><bdi[^>]*>26,201/);
  assert.match(html,/مجموع أرصدة المستخدمين الحالية<\/span><strong><bdi[^>]*>17/);
 }
 const invoiceDoc=profitMaterialDocument({kind:'sale',date:invoice.date,netProfit:invoice.value,grossProfit:invoice.value,items:[]},invoice,{companyBasis:true});
 assert.doesNotMatch(invoiceDoc.body,/غير المسوّى/);
 assert.doesNotMatch(profitBalanceReport({balance:{...company,type:'sale',userSettlements:null}}),/غير المسوّى/);
 assert.doesNotMatch(profitSplitDocument({...company,type:'sale'}),/مجموع أرصدة المستخدمين/);
 assert.throws(()=>verifyProfitBalance({...balance,userSettlements:summary},scope));
 assert.throws(()=>verifyProfitBalance({...company,type:'sale'},{...scope,type:'sale',admin:true,owner:'all'}));
 assert.throws(()=>verifyProfitBalance({...balance,lastExternalReset:{...reset,after:42}},scope));
 assert.throws(()=>verifyProfitBalance({...balance,period:{...period,settled:100}},scope));
});

test('fractional checkpoints are combined before rounding, including a signed deficit settlement',()=>{
 const partial={...period,internalSettled:1.004,externalSettled:0.004,settled:1.008};
 const data={...balance,period:partial};
 assert.equal(verifyProfitBalance(data,scope),data);
 const cycle={kind:'reset',at:reset.at,earned:1.004,carried:0.004,adjustments:0,available:1.008};
 assert.equal(validProfitCycle(cycle,{available:1.008}),true);
 assert.equal(validProfitCycle({...cycle,available:1},{available:1}),false);
 const deficit={...period,internalSettled:0,externalSettled:-55,settled:-55,earned:-55,adjustments:-25,available:-25};
 assert.deepEqual(periodSettlementLines(deficit).map(([,amount])=>amount),[0,-55,-55,-25,-25]);
});
