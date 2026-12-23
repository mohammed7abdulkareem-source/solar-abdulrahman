import test from 'node:test';
import assert from 'node:assert/strict';
import {profitBalanceReport,profitUsersReport,companySaleExpenses,profitSalesBreakdown} from '../app/profit-balance-report.mjs';

test('sales margins use recognized invoice profits and weighted revenue per sale type',()=>{
 const rows=[
  {kind:'sale',sales:800,cost:700,earned:80},
  {kind:'sale',sales:200,cost:250,earned:-50},
  {kind:'system',sales:0,cost:30,earned:-30}
 ];
 const [wholesale,systems]=profitSalesBreakdown(rows);
 assert.deepEqual([wholesale.sales,wholesale.cost,wholesale.profit,wholesale.count,wholesale.marginPercent],[1000,950,30,2,3]);
 assert.equal(systems.marginPercent,null);
 assert.equal(systems.profit,-30);
 assert.equal(profitSalesBreakdown([])[0].marginPercent,null);
});

test('PDF distinguishes the zero current balance from historical profit settled in full',()=>{
 const html=profitBalanceReport({balance:{remaining:0,period:{earned:7535136.32,settled:7535136.32,available:0}},ownerName:'سفيان <script>',from:'2026-10-01',to:'2026-10-29',rows:[{date:'2026-10-20T09:00:00Z',kind:'sale',party:'الزبون & شركاؤه',sales:10000000,cost:2464863.68,earned:7535136.32,settled:7535136.32,available:0}],expenses:0,fx:0,externalProfit:0});
 assert.match(html,/الأرباح المتبقية بعد التسوية: <bdi dir="ltr" class="reportNumber">0<\/bdi> د.ع/);
 assert.match(html,/ربح الفترة قبل التسويات<\/span><strong><bdi dir="ltr" class="reportNumber">7,535,136\.32/);
 assert.match(html,/المسوّى من أرباح الفترة<\/span><strong><bdi dir="ltr" class="reportNumber">7,535,136\.32/);
 assert.match(html,/غير المسوّى من أرباح الفترة<\/span><strong><bdi dir="ltr" class="reportNumber">0/);
 assert.match(html,/المسوّى<\/th><th>غير المسوّى/);
 assert.ok(html.includes('&lt;script&gt;')&&html.includes('&amp;'));
 assert.ok(!html.includes('<script>'));
});
test('unconfirmed balances produce no report; negative actual profits remain visible',()=>{
 assert.equal(profitBalanceReport({balance:null}),'');
 const html=profitBalanceReport({balance:{remaining:-40000,period:{earned:100000,settled:140000,available:-40000}},ownerName:'المستخدم',rows:[],expenses:0,fx:0,externalProfit:0});
 assert.match(html,/بعد التسوية: <bdi dir="ltr" class="reportNumber negativeNumber">-40,000<\/bdi> د.ع/);
});

test('company invoice expenses are disclosed as already deducted without reducing earned or settlement balances twice',()=>{
 const balance={remaining:-100000,period:{earned:200000,settled:300000,available:-100000}};
 const rows=[{kind:'sale',expenses:100000,expensesOnCustomer:false,sales:1000000,cost:700000,earned:200000,settled:300000,available:-100000,date:'2026-11-17'},
  {kind:'sale',expenses:50000,expensesOnCustomer:true},{kind:'sale',expenses:7000},{kind:'system',expenses:9000,expensesOnCustomer:false}];
 assert.equal(companySaleExpenses(rows),100000);
 assert.equal(companySaleExpenses([{kind:'sale',expenses:100000,expenses_on_customer:false}]),100000);
 const snapshot=JSON.stringify(balance),html=profitBalanceReport({balance,rows:rows.slice(0,1),ownerName:'مالك',expenses:0,fx:0,externalProfit:0});
 assert.match(html,/مصاريف وصولات الجملة على الشركة: <bdi dir="ltr" class="reportNumber">100,000/);
 assert.match(html,/مخصومة ضمن ربح المبيعات المعروض، ولا تُطرح مرة أخرى/);
 assert.match(html,/ربح الفترة قبل التسويات<\/span><strong><bdi dir="ltr" class="reportNumber">200,000/);
 assert.match(html,/بعد التسوية: <bdi dir="ltr" class="reportNumber negativeNumber">-100,000/);
 assert.equal(JSON.stringify(balance),snapshot);
});

test('manager export compares both amounts for one person and employee export contains only the approved amount',()=>{
 const balance={ownerId:'seller',remaining:14e6,period:{earned:14e6,settled:0,available:14e6}};
 const data={balance,ownerName:'عبدالرحمن',rows:[],expenses:0,fx:0,externalProfit:0};
 const staff=profitBalanceReport(data);
 assert.doesNotMatch(staff,/الربح على كلفة الشركة|20,000,000/);
 assert.match(staff,/14,000,000/);
 const admin=profitBalanceReport({...data,balance:{...balance,comparison:{companyEarned:20e6,personalEarned:14e6}}});
 assert.match(admin,/الربح على كلفة الشركة<\/span><strong><bdi dir="ltr" class="reportNumber">20,000,000/);
 assert.match(admin,/ربح المستخدم المعتمد للتقسيم<\/span><strong><bdi dir="ltr" class="reportNumber">14,000,000/);
});

test('the all-time PDF requires a company-wide ledger through today and uses its Baghdad cutoff',()=>{
 const balance={ownerId:'all',from:null,to:'2026-11-01',asOf:'2026-10-31T21:05:00Z',type:'all',remaining:180,period:{earned:200,available:200,settled:0}};
 const report=ledger=>profitBalanceReport({balance:ledger,scope:'company-all-time',from:'2026-01-02',to:'2026-02-02',ownerName:'الشركة',rows:[]});
 const html=report(balance);
 assert.match(html,/أرباح الشركة العامة · جميع الفترات/);
 assert.match(html,/البداية — 2026-11-01/);
 assert.doesNotMatch(html,/2026-01-02|2026-02-02/);
 for(const mismatch of [{from:'2026-11-01'},{to:'2026-10-31'},{type:'sale'},{ownerId:'another'}])
  assert.equal(report({...balance,...mismatch}),'');
});

test('period statements cover non-invoice movements, preserve unknown sales details and omit restricted receipt data',()=>{
 const sale={id:45,key:'opaque-sale',kind:'sale',date:'2026-11-10',party:'البيان المخفي <a>',receiptNo:'SECRET',sales:null,cost:null,earned:-15,settled:0,available:-15,incomplete:true,receiptRestricted:true};
 const ledger=[
  {...sale,value:-15},{key:'cash:2',date:'2026-11-09',kind:'expense',label:'مصروف <&>',value:-7,settled:0,available:-7},
  {key:'cash:3',date:'2026-11-09',kind:'fx_gain',receiptRestricted:true,receiptNo:771,label:'مورد غير مرخص',value:2,settled:2,available:0}
 ];
 const balance={ownerId:'me',remaining:10,period:{earned:-20,settled:2,available:-22},rows:ledger};
 const html=profitBalanceReport({balance,rows:[sale],ownerName:'أنا',expenses:7,fx:2,externalProfit:0,scope:'user-period'});
 assert.match(html,/تفاصيل الحركات والتسويات/);
 assert.match(html,/مصروف &lt;&amp;&gt;/);
 assert.doesNotMatch(html,/SECRET|771|مورد غير مرخص|البيان المخفي|الربح على كلفة الشركة/);
 assert.equal((html.match(/أثر حسابي/g)||[]).length,2);
 assert.match(html,/المبيعات — د.ع/);
 assert.equal(profitSalesBreakdown([sale,{...sale,sales:5,cost:3}])[0].cost,null);
 assert.equal(profitSalesBreakdown([sale,{...sale,sales:5,cost:3}])[0].marginPercent,null);
});

test('user comparison and approved splits keep distinct periods, bases and totals in the exported document',()=>{
 const users=[{id:'u',name:'أشرف & علي',invoiceCount:2,period:{earned:14000,settled:3000,available:11000,adjustments:0},comparison:{companyEarned:20000},
  approvedCount:1,approvedAmount:937,employeeShare:333,supplierShare:604,legacyRetained:0,remaining:999999},
  {id:'v',name:'سفيان',invoiceCount:0,period:{earned:-1200,settled:0,available:-700,adjustments:500},comparison:{companyEarned:-1000},
   approvedCount:1,approvedAmount:450,employeeShare:100,supplierShare:0,legacyRetained:350,remaining:888888}];
 const html=profitUsersReport({users,from:'2026-11-01',to:'2026-11-15',type:'system'});
 assert.match(html,/2026-11-01 — 2026-11-15/);
 assert.match(html,/المبيعات: المنظومات المغلقة/);
 assert.match(html,/أشرف &amp; علي/);
 assert.match(html,/الربح المعتمد للتقسيم<\/span><strong><bdi[^>]*>12,800/);
 assert.match(html,/توزيع الأرباح حسب تاريخ اعتماد التسوية/);
 assert.match(html,/20,000/);
 for(const expected of ['604','350','433','1,387','10,300','-1,200'])
  assert.ok(html.includes('>'+expected+'</bdi>'));
 assert.doesNotMatch(html,/999,999|888,888/);

 const own={balance:{ownerId:'v',period:users[1].period,remaining:100},scope:'user-period',ownerName:'سفيان'};
 assert.match(profitBalanceReport({...own,selectedUser:users[1]}),/حسب تاريخ اعتماد التسوية/);
 assert.doesNotMatch(profitBalanceReport({...own,selectedUser:users[0]}),/حسب تاريخ اعتماد التسوية|333/);
 const allocations={approvedAmount:1387,approvedCount:2,employeeShare:433,supplierShare:604,legacyRetained:350};
 const company=profitBalanceReport({balance:{ownerId:'all',period:{earned:19000,available:10000,settled:9000}},allocationSummary:allocations,rows:[],scope:'company-period'});
 for(const expected of ['1,387','433','604','350','19,000'])
  assert.ok(company.includes('>'+expected+'</bdi>'));
 assert.doesNotMatch(profitBalanceReport({...own,allocationSummary:allocations}),/حسب تاريخ اعتماد التسوية|1,387/);
 assert.equal(profitUsersReport({users:null}),'');
 assert.doesNotMatch(profitUsersReport({users:[{name:'مستخدم',period:{earned:5,settled:0,available:5}}]}),/الربح على كلفة الشركة/);
 assert.match(profitUsersReport({users:[],type:'sale'}),/لا يوجد مستخدمون ضمن التقرير/);
});
