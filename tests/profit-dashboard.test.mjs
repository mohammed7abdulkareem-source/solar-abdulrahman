import test from 'node:test';
import assert from 'node:assert/strict';
import {profitDashboard,paymentSummary,balanceBreakdown,wholeDinar,percentText,receiptMetric} from '../app/profit-dashboard.mjs';
import {invoiceItems,productGroups,productSummary,productsDocument,apportion} from '../app/profit-products.mjs';
import {profitInvoiceRows,verifyProfitBalance} from '../app/profit-report-model.mjs';

const row=(id,kind,value,extra={})=>({key:'tx:'+id,ownerId:'u',ownerName:'User',deleted:false,
 kind,value,settled:0,available:value,date:'2026-12-24T08:00Z',...extra});
const sale={party:'A',partyId:'4',sales:1000,materials:700,expenses:50,installation:0,expensesOnCustomer:true,
 items:[{id:'1',name:'<Cell>',brand:'Solar',qty:2,sales:600,actual:400,basis:450},{id:'2',name:'Panel',brand:'Solar',qty:1,sales:400,actual:300,basis:350}]};
const system={party:'A',sales:2000,materials:1100,expenses:40,installation:100,expensesOnCustomer:false,
 items:[{id:'1',name:'<Cell>',brand:'Solar',qty:1,actual:500,basis:600,sales:null},{id:'3',name:'Cable',brand:'Supply',qty:2,actual:600,basis:710,sales:null}]};
const events=[
 {ownerId:'u',kind:'settlement',approved:500,employee:200,supplier:50,withdrawn:0,date:'2026-12-24T11:00Z'},
 {ownerId:'u',kind:'withdrawal',approved:0,employee:0,supplier:0,withdrawn:80,date:'2026-12-25T11:00Z'}
];
const balance={ownerId:'all',currency:'IQD',type:'all',from:'2026-12-01',to:'2026-12-27',remaining:670,receiptIndex:1,
 period:{earned:1000,settled:500,available:500,adjustments:0},rows:[
  row(1,'sale',300,{receipt:sale,beneficiaryProfit:200}),row(2,'system',760,{receipt:system,beneficiaryProfit:550}),
  row(3,'profit_expense',-90),row(4,'fx_gain',-3),row(5,'external_profit',33)
 ],dashboard:{lifetime:{earned:1000,adjustments:0,employee:200,supplier:50,withdrawn:80},events}};
const scope={from:balance.from,to:balance.to,type:'all',owner:'all',admin:true};
const rows=profitInvoiceRows(null,balance);

test('dashboard reconciles company profit to both legs, excludes customer costs and separates cash paid from approved profit',()=>{
 assert.equal(verifyProfitBalance(balance,scope),balance);
 const v=profitDashboard(balance,rows);
 assert.equal(v.sales,3000);assert.equal(v.materials,1800);assert.equal(v.expenses,230);assert.equal(v.operating,90);
 assert.equal(v.invoiceExpenses,40);assert.equal(v.installation,100);assert.equal(v.customerExpenses,50);
 assert.equal(v.internal,310);assert.equal(v.customer,750);assert.equal(v.combined,1060);
 assert.equal(v.net,1000);assert.equal(v.other,-60);assert.equal(v.reconciliation,0);
 assert.equal(v.distributed,330);assert.equal(v.remaining,670);assert.equal(percentText(v.margin),'33.33%');
 assert.equal(balanceBreakdown(balance).correction,0);
 assert.equal(paymentSummary([]).total,0);assert.equal(paymentSummary(null),null);
 assert.equal(receiptMetric(rows[1],'expenses'),140);
 const limited={...balance,dashboard:{...balance.dashboard,events:[]},period:{...balance.period,earned:0},rows:[]};
 const empty=profitDashboard(limited,[]);
 assert.equal(empty.margin,null);assert.equal(empty.distributed,0);assert.equal(empty.remaining,670);
 assert.equal(wholeDinar(1480598.191176),'1,480,598');assert.equal(wholeDinar(-.12),'0');assert.equal(wholeDinar(null),'—');
});
test('the original material basis and beneficiary stay separate despite a later external adjustment',()=>{
 const scoped={...balance,ownerId:'u',remaining:0,comparison:{personalEarned:200,companyEarned:300},
  period:{earned:200,settled:0,available:0,adjustments:-200},rows:[
   row(1,'sale',200,{receipt:sale,personalMaterialCost:800,companyReceiptProfit:300}),
   row(2,'external_adjustment',-200)],
  dashboard:{lifetime:{earned:200,adjustments:-200,employee:0,supplier:0,withdrawn:0},events:[]}};
 const list=profitInvoiceRows(null,scoped),v=profitDashboard(scoped,list);
 assert.equal(v.materials,800);assert.equal(v.customer,200);assert.equal(v.combined,300);assert.equal(v.net,200);
 assert.equal(v.remaining,0);assert.equal(balanceBreakdown(scoped).correction,0);
 const grouped=productSummary(productGroups(list));
 assert.equal(grouped.actual,700);assert.equal(grouped.basis,800);assert.equal(grouped.company,300);assert.equal(grouped.customer,200);
});
test('analysis excludes private fields and rejects malformed admin payloads',()=>{
 const minimal={...balance,ownerId:'u',rows:[row(1,'sale',200)]},owner={...scope,owner:'u',admin:false};
 assert.throws(()=>verifyProfitBalance(minimal,owner));
 assert.throws(()=>verifyProfitBalance({...minimal,dashboard:undefined,rows:[row(1,'sale',200,{receipt:{party:'A',items:sale.items}})]},owner));
 assert.throws(()=>verifyProfitBalance({...minimal,dashboard:{...balance.dashboard,events:[{...events[0],ownerId:'other'}]}},{...owner,admin:true}));
 assert.throws(()=>verifyProfitBalance({...balance,rows:[row(1,'sale',300,{receipt:{...sale,items:[{qty:1,sales:'bad'}]}})]},scope));
 assert.equal(productGroups([{...rows[0],analysisItems:undefined}]),null);
 assert.equal(profitDashboard(balance,[{...rows[0],incomplete:true}]).sales,null);
});
test('both brand and product drill-down conserve revenue, expenses, material cost and signed posted profits',()=>{
 for(const byBrand of [true,false]){
  const groups=productGroups(rows,byBrand),total=productSummary(groups);
  assert.equal(total.qty,6);assert.equal(total.sales,3000);assert.equal(total.actual,1800);assert.equal(total.expenses,140);
  assert.equal(total.internal,310);assert.equal(total.customer,750);assert.equal(total.company,1060);assert.equal(total.basis,2110);
  assert.equal(groups.length,byBrand?2:3);assert.equal(groups[0].receipts.length,2);
 }
 const brands=productGroups(rows,true);
 assert.equal(brands[0].receipts.find(e=>e.row.kind==='sale').company,300);
 const pdf=productsDocument(productGroups(rows),{title:'Profit',ownerName:'<Admin>',query:'<script>'});
 assert.match(pdf,/&lt;Cell&gt;/);assert.doesNotMatch(pdf,/<Admin>|<script>|<Cell>|NaN/);
});
test('a system without costs is weighted by quantities and an unitemized receipt is retained',()=>{
 assert.deepEqual(apportion(-101,[1,1,1]),[-34,-34,-33]);
 const zero={...rows[1],sales:100.01,actualMaterials:0,margins:{company:-39.99,customer:-39.99},
  analysisItems:[{qty:1,actual:0,basis:0},{qty:2,actual:0,basis:0}]};
 const parts=invoiceItems(zero);
 assert.deepEqual(parts.map(o=>o.sales),[3334,6667]);assert.equal(parts[0].company+parts[1].company,-3999);
 const legacy=productSummary(productGroups([{...rows[1],analysisItems:[]}]));
 assert.equal(legacy.company,760);assert.equal(legacy.customer,550);
});
