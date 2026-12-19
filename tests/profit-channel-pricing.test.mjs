import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profitChannels,companyProfitSplit} from '../app/profit-insights.mjs';
import {profitInvoiceRows} from '../app/profit-report-model.mjs';
import {profitSalesBreakdown,profitCharges,profitSplitDocument,profitBalanceReport} from '../app/profit-balance-report.mjs';
import {profitMaterialDocument} from '../app/profit-material-document.mjs';
import {profitStatementDocument} from '../app/profit-statement-report.mjs';

const row=(id,kind,value,beneficiaryProfit)=>({ownerId:'u',ownerName:'مسؤول المبيعات',kind,key:'tx:'+id,
 date:'2026-12-16',value,beneficiaryProfit,settled:0,available:value});
const company={ownerId:'all',type:'all',period:{earned:579900,settled:0,available:579900},remaining:579900,
 rows:[row(1,'sale',300000,210000),row(2,'system',280000,140000),row(3,'cash_expense',-100),
  {...row(4,'sale',0,112233),deleted:true}]};
const user={...company,ownerId:'u',period:{earned:349900,settled:0,available:349900},remaining:349900,
 comparison:{personalEarned:349900,companyEarned:579900},
 rows:[{...row(1,'sale',210000),companyReceiptProfit:300000,personalMaterialCost:290000},
  {...row(2,'system',140000),companyReceiptProfit:280000,personalMaterialCost:340000},row(3,'cash_expense',-100)]};
const receipts=[
 {id:1,kind:'sale',fxPricing:true,cost:200000,subtotal:500000,total:500300,expenses:300,expensesOnCustomer:true},
 {id:2,kind:'system',cost:200000,total:500000,expenses:5000,installationExpenses:15000}
];

test('dual-price period totals by sale type follow posted beneficiary amounts and reconcile to the company split',()=>{
 const channels=profitChannels(company);
 assert.deepEqual(channels,profitChannels(user));
 assert.deepEqual(channels.map(s=>[s.kind,s.count,s.internal,s.customer,s.company]),[
  ['sale',1,90000,210000,300000],['system',1,140000,140000,280000]
 ]);
 const split=companyProfitSplit(company);
 assert.equal(split.invoices,channels.reduce((n,s)=>n+s.company,0));
 assert.equal(split.net,split.invoices-100);
 const html=profitSplitDocument(company);
 for(const expected of ['سعر المفرد','سعر الجملة','90,000','210,000','140,000','280,000'])assert.ok(html.includes(expected),expected);
 assert.doesNotMatch(html,/112,233/);
});

test('company and personal receipt costs include company-paid charges and approved installation once',()=>{
 const personal=profitInvoiceRows(receipts,user),actual=profitInvoiceRows(receipts,company);
 assert.deepEqual(personal.map(s=>[s.sales,s.cost,s.earned]),[[500000,290000,210000],[500000,360000,140000]]);
 assert.deepEqual(actual.map(s=>[s.sales,s.cost,s.earned]),[[500000,200000,300000],[500000,220000,280000]]);
 assert.deepEqual(profitCharges(personal),{materials:630000,invoiceExpenses:5000,installation:15000,customerExpenses:300});
 const adjusted=profitInvoiceRows([{...receipts[0],expensesOnCustomer:false}],user);
 assert.equal(adjusted[0].cost,290300);
 assert.equal(profitSalesBreakdown(adjusted)[1].charges,null);
 const report=profitBalanceReport({balance:user,rows:personal,scope:'user-period',ownerName:'مشرف',expenses:100,fx:0,externalProfit:0});
 for(const text of ['مصاريف التنصيب المعتمدة','15,000','مصاريف على الزبون خارج الربح','360,000','سعر المفرد'])assert.ok(report.includes(text));
});

test('own statement retains losses and signed fractional earnings without company comparisons or restricted identities',()=>{
 const restricted={...row(1,'system',-1.01),receiptRestricted:true,label:'عميل خاص',receiptNo:101};
 const rows=[restricted,row(2,'system',0.03),row(3,'sale',21.98)];
 const balance={ownerId:'u',type:'system',rows};
 assert.deepEqual(profitChannels(balance),[{kind:'system',label:'المنظومات المغلقة',count:2,customer:-.98,company:null,internal:null}]);
 const doc=profitStatementDocument({rows,saleType:'system',retainedProfit:0,available:0,ownerName:'البائع'});
 assert.match(doc,/-0.98/);
 assert.doesNotMatch(doc,/عميل خاص|ربح الشركة|فرق سعر المواد/);
 const [mapped]=profitInvoiceRows([{id:1,kind:'system',party:'عميل خاص',cost:1234,total:6000}],balance);
 assert.equal(mapped.cost,null);
 assert.equal(mapped.receiptNo,null);
 assert.equal(mapped.party,'أثر حسابي');
});

test('invoice export rounds IQD costs for display and the approved comparison only when it matches the invoice and access',()=>{
 const breakdown={kind:'sale',date:'2026-12-16',sales:500,materialsCost:200.01,grossProfit:299.99,netProfit:299.99,
  items:[{name:'لوح',qty:2,unitCost:100.0025,lineCost:200.005,lineProfit:299.995,unitPrice:250,lineSales:500}]};
 const movement={value:299.99,settled:0,available:299.99};
 const comparison={companyBasis:true,margins:{internal:99.99,customer:200,company:299.99}};
 const body=(b=breakdown,r=movement,opts=comparison)=>profitMaterialDocument(b,r,opts).body;
 assert.match(body(),/>100<\/bdi>/);
 assert.doesNotMatch(body(),/100\.0025|200\.005/);
 assert.equal(breakdown.items[0].unitCost,100.0025);
 assert.match(body(),/299\.99/);
 assert.match(body(),/ربح الشركة من الفاتورة/);
 assert.doesNotMatch(body(breakdown,movement,{}),/فرق سعر المواد/);
 assert.doesNotMatch(body(breakdown,{...movement,value:400}),/فرق سعر المواد/);
 assert.doesNotMatch(body({...breakdown,costHidden:true}),/فرق سعر المواد/);
});
