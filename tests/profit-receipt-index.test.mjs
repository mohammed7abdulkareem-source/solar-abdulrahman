import test from 'node:test';
import assert from 'node:assert/strict';
import {profitInvoiceRows,verifyProfitBalance} from '../app/profit-report-model.mjs';
import {receiptIndex,findReceipts,receiptReport} from '../app/profit-receipt-index.mjs';

const scope={owner:'all',from:'2026-12-01',to:'2026-12-23',type:'all',admin:true};
const item=(id,partyId,party,value,beneficiaryProfit,overrides={})=>({
 key:'tx:'+id,receiptNo:id,kind:'sale',date:'2026-12-04T13:02:00Z',ownerId:'uid',
 receipt:{partyId,party,sales:300,materials:190,expenses:10,installation:0,expensesOnCustomer:false},
 value,beneficiaryProfit,settled:value,available:0,...overrides
});
const balance={
 currency:'IQD',from:scope.from,to:scope.to,type:'all',remaining:0,ownerId:'all',receiptIndex:1,
 period:{earned:182.98,settled:182.98,available:0,adjustments:0},
 rows:[
  item(12,'1','أحمد',100.01,75.33),
  item(13,'2','أحمد',50.99,-4.67,{kind:'system',receiptNo:12}),
  item(14,'1','أحمد كريم',40.98,8),
  item(15,'2','أحمد',500,300,{deleted:true,receipt:null}),
  {key:'expense:1',kind:'cash_expense',value:-9,ownerId:'uid'}
 ]
};
const build=b=>receiptIndex(profitInvoiceRows(null,b),b,true);

test('receipt profit is historical, signed, excludes other movements and reconciles to recorded earnings',()=>{
 const b=verifyProfitBalance(balance,scope);
 const index=build(b);
 assert.deepEqual(index.total,{count:3,internal:113.32,customer:78.66,net:191.98});
 const second=index.rows.find(r=>r.key==='tx:13');
 assert.equal(second.margins.internal,55.66);
 assert.equal(second.cost,200);
 assert.equal(second.available,0);
 assert.equal(build({...b,period:{...b.period,earned:182.99}}),null);
 assert.equal(build({...b,rows:[b.rows[0],...b.rows]}),null);
 assert.equal(build({...b,receiptIndex:0}),null);
 assert.equal(build({...b,rows:b.rows.map(r=>({...r,beneficiaryProfit:null}))}),null);
});

test('namesakes stay separate, renamed clients retain all receipts and an Arabic number can select one of two types',()=>{
 const index=build(balance);
 assert.equal(findReceipts(index,'احـمد').customers.length,2);
 const account=findReceipts(index,'كريم');
 assert.equal(account.rows.length,2);
 assert.deepEqual(account.total,{count:2,internal:57.66,customer:83.33,net:140.99});
 const matches=findReceipts(index,'#٠١٢');
 assert.equal(matches.sharedNumber,true);
 assert.equal(matches.total.net,151);
 assert.equal(findReceipts(index,'#۱۲',null,'tx:13').total.net,50.99);
 assert.equal(findReceipts(index,'#1').total.count,0);
 assert.equal(findReceipts(index,'13').total.count,0);
 const cash=build({...balance,rows:balance.rows.map(r=>r.receipt?{...r,receipt:{...r.receipt,party:'زبون نقدي',partyId:null}}:r)});
 assert.equal(findReceipts(cash).customers.length,3);
});

test('personal earnings never include costs, hidden receipt numbers, internal margin or adjustments to a balance',()=>{
 const staff={...scope,owner:'uid',admin:false};
 const restricted={kind:'sale',key:'restricted:1',label:'تفاصيل محجوبة',ownerId:'uid',
  value:15,receiptRestricted:true,receiptNo:null,date:'2026-12-04'};
 const one={...restricted,key:'tx:15',receiptRestricted:false,receiptNo:8,receipt:{party:'متجر <بدر>',partyId:'4'}};
 const b={...balance,ownerId:'uid',period:{...balance.period,earned:30},rows:[
  one,restricted,{kind:'external_adjustment',value:-30,key:'adj:1',ownerId:'uid'}]};
 verifyProfitBalance(b,staff);
 const rows=profitInvoiceRows(null,b),index=receiptIndex(rows,b,false);
 assert.equal(receiptIndex(rows,b,true),null);
 assert.deepEqual(index.total,{count:2,internal:null,customer:30,net:30});
 assert.equal(findReceipts(index,'محجوب').rows.length,0);
 assert.equal(findReceipts(index,'٨').rows.length,1);
 assert.throws(()=>verifyProfitBalance({...b,rows:[{...one,receipt:{...one.receipt,materials:80}}]},staff));
 assert.throws(()=>verifyProfitBalance({...b,rows:[{...restricted,receipt:one.receipt}]},staff));
 const html=receiptReport({balance:b,ownerName:'<الموظف>',selection:findReceipts(index,'٨'),mode:'receipts',query:'<بحث>',compare:false});
 assert.doesNotMatch(html,/ضمن الشركة|<بدر>|<بحث>|<الموظف>|محجوب|الكلفة/);
 assert.match(html,/&lt;بدر&gt;/);
 assert.match(html,/جملة · وصل 8/);
 assert.match(html,/<strong>المجموع<\/strong><\/td><td><strong>—<\/strong>/);
 const grouped=receiptReport({balance:b,ownerName:'الموظف',selection:findReceipts(index,'٨'),mode:'customers',query:'<بحث>',compare:false});
 assert.match(grouped,/&lt;بحث&gt;/);
 assert.equal(receiptReport({balance:b,selection:findReceipts(index),compare:true}),'');
});

test('administrator can match both profit bases on a beneficiary without adding installation expenses twice',()=>{
 const row={...item(7,'1','متجر',36.45,0),kind:'system',personalMaterialCost:150,companyReceiptProfit:70.12,
  receipt:{sales:210,materials:116.33,installation:13.55,expenses:10,expensesOnCustomer:false,party:'متجر',partyId:'1'}};
 const b={...balance,ownerId:'uid',comparison:{companyEarned:70.12},period:{earned:36.45},rows:[row]};
 const index=build(b);
 assert.deepEqual(index.total,{count:1,internal:33.67,customer:36.45,net:70.12});
 assert.equal(index.rows[0].cost,173.55);
 assert.equal(build({...b,comparison:{companyEarned:70.14}}),null);
});
