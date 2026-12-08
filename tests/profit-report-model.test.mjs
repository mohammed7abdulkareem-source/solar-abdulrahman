import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profitInvoiceRows,verifyProfitBalance,verifyProfitUsers} from '../app/profit-report-model.mjs';

const period={earned:140,available:100,settled:40,adjustments:0};
const scope={owner:'salesperson',from:'2026-12-01',to:'2026-12-31',type:'all',admin:false};
const balance={ownerId:'salesperson',currency:'IQD',from:scope.from,to:scope.to,type:'all',period,remaining:200,rows:[]};
const user={id:'salesperson',name:'أشرف',active:false,period,comparison:{personalEarned:140,companyEarned:190},
 remaining:200,invoiceCount:2,employeeShare:10,supplierShare:20,legacyRetained:0,approvedAmount:30,approvedCount:1};

test('a response must match the selected owner, period, sale type and viewer access',()=>{
 assert.equal(verifyProfitBalance(balance,scope),balance);
 for(const data of [{...balance,ownerId:'all'},{...balance,from:null},{...balance,type:'system'},
  {...balance,rows:[{ownerId:'another-account'}]},{...balance,comparison:user.comparison}]){
  assert.throws(()=>verifyProfitBalance(data,scope));
 }
 assert.throws(()=>verifyProfitBalance({...balance,ownerId:'all'},{...scope,owner:'all'}));
});

test('staff summary distinguishes checkpointed profit, approved user share, and historical inactive owners',()=>{
 const result={from:scope.from,to:scope.to,type:'all',users:[user]};
 assert.deepEqual(verifyProfitUsers(result,scope),[user]);
 assert.throws(()=>verifyProfitUsers({...result,users:[user,user]},scope));
 assert.throws(()=>verifyProfitUsers({...result,users:[{...user,employeeShare:null}]},scope));
});

test('dates and beneficiaries come from the confirmed ledger, preserving missing details without inventing amounts',()=>{
 const ledger=(id,kind,extra={})=>({kind,key:'tx:'+id,date:'2026-11-30T22:00:00Z',ownerId:'current-owner',
  receiptNo:40+id,label:'دفتر الأرباح',value:20,available:15,settled:5,...extra});
 const rows=profitInvoiceRows([
  {id:1,kind:'sale',createdBy:'previous-owner',date:'2026-11-29T09:00:00Z',subtotal:100,items:[{qty:2,cost:30}]},
  {id:4,kind:'system',total:180,cost:50,expenses:10,installationExpenses:20}
 ],{rows:[ledger(1,'sale',{personalMaterialCost:80}),ledger(2,'sale'),ledger(3,'sale',{deleted:true}),ledger(4,'system'),ledger(9,'fx_gain')]});
 assert.deepEqual(rows.map(r=>[r.id,r.sales,r.cost,r.incomplete]),[[1,100,80,false],[2,null,null,true],[4,180,80,false]]);
 assert.equal(rows[0].date,'2026-11-30T22:00:00Z');
 assert.equal(rows[0].profitOwnerId,'current-owner');
 assert.equal(rows[1].receiptNo,42);
 assert.equal(rows[1].earned,20);
});

test('filtered or redacted unit costs cannot become apparent zero-cost invoices',()=>{
 const rows=[{kind:'sale',key:'tx:8',ownerId:'u',value:10}];
 const invoice={id:8,kind:'sale',subtotal:100,items:[{qty:1,cost:null},{qty:1,cost:35}]};
 assert.equal(profitInvoiceRows([invoice],{rows})[0].cost,null);
 assert.equal(profitInvoiceRows([{...invoice,fxPricing:true,cost:0,personalCostHidden:true}],{rows})[0].cost,null);
 assert.equal(profitInvoiceRows([{...invoice,fxPricing:true,cost:0}],{rows})[0].cost,0);
});
