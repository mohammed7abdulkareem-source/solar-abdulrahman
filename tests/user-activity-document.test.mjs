import test from 'node:test';
import assert from 'node:assert/strict';
import {userActivityDocument} from '../app/user-activity-document.mjs';
import {recentActivityWithAdjustments} from '../app/user-activity-pricing.mjs';
import {a4} from '../app/document-template.mjs';

const sample={
 user:{id:'staff-id',name:'زيد <اسم>',userType:'warehouse'},from:'2026-10-30',to:'2026-11-01',
 sales:{count:2,totalIQD:650,wholesaleIQD:320,systemIQD:330,wholesaleCount:1,systemCount:1},
 profit:{earnedIQD:-102.5,remainingIQD:592.2},debts:{dueIQD:800,creditIQD:30},
 cash:{IQD:911,USD:5.25},operations:{warehouse:{prepared:4,edited:0,reopened:1,transfersPrepared:2}},
 performance:{granularity:'day',eligibleSalesIQD:300,companyProfitIQD:-35.5,marginPercent:-11.83,
  approvedShareIQD:103,approvedShareCount:2,approvedShareBaseIQD:500,approvedSharePercent:20.6,
  series:[{start:'2026-10-30',end:'2026-10-30',salesIQD:320,companyProfitIQD:40,invoiceCount:1},
   {start:'2026-10-31',end:'2026-10-31',salesIQD:0,companyProfitIQD:0,invoiceCount:0},
   {start:'2026-11-01',end:'2026-11-01',salesIQD:330,companyProfitIQD:-75.5,invoiceCount:1}]}
};
test('the selected employee, applied period and signed company and personal bases survive in the printed report',()=>{
 const {title,subtitle,body,filename}=userActivityDocument(sample);
 assert.equal(title,'تقرير نشاط المستخدم');
 assert.match(subtitle,/زيد &lt;اسم&gt;.*المخزن.*2026-10-30.*2026-11-01/);
 assert.match(filename,/2026-10-30-2026-11-01$/);
 const html=a4(title,body,'',subtitle);
 assert.doesNotMatch(html,/<اسم>/);
 for(const value of ['-35.5','-11.83','-102.5','592.2','103','20.6','500','325','5.25'])assert.ok(body.includes('>'+value+'</bdi>'),value);
 assert.match(body,/نشاط المخزن خلال الفترة/);assert.doesNotMatch(body,/نشاط التنصيب/);
 assert.match(body,/حصة المستخدم المعتمدة بالتسويات/);assert.match(body,/قبل توزيع الأرباح/);
 assert.match(body,/تسويات حصة المستخدم خلال الفترة/);assert.match(body,/صافي نتيجة المستخدم خلال الفترة/);
});
test('plots use real chronological amounts and keep negative profits below zero, with tabular amounts and dates',()=>{
 const {body}=userActivityDocument(sample);
 const figure=key=>body.split('<figure data-activity-chart="'+key+'">')[1].split('</figure>')[0];
 const values=figure('companyProfitIQD').match(/<polyline points="([^"]+)"/)[1].split(' ').map(point=>point.split(',').map(Number));
 const baseline=Number(figure('companyProfitIQD').match(/ y1="([^"]+)"/)[1]);
 assert.equal(values.length,3);
 assert.ok(values[0][0]<values[1][0]&&values[1][0]<values[2][0]);
 assert.ok(values[0][1]<baseline);assert.equal(values[1][1],baseline);assert.ok(values[2][1]>baseline);
 assert.notEqual(figure('salesIQD').match(/<polyline points="([^"]+)"/)[1],figure('companyProfitIQD').match(/<polyline points="([^"]+)"/)[1]);
 assert.match(body,/<td><bdi>2026-11-01<\/bdi><\/td><td><bdi dir="ltr">1<\/bdi><\/td><td><bdi dir="ltr">330<\/bdi><\/td><td><bdi dir="ltr">-75.5<\/bdi>/);
});
test('empty, flat and unreported metrics stay distinct',()=>{
 assert.equal(userActivityDocument(null),null);
 assert.equal(userActivityDocument({...sample,performance:null}),null);
 const performance={...sample.performance,marginPercent:null,approvedSharePercent:null,series:[]};
 const {body,subtitle}=userActivityDocument({...sample,from:null,sales:{count:0,totalIQD:0},performance});
 assert.ok(subtitle.includes('البداية'));assert.doesNotMatch(body,/<figure /);
 assert.ok(body.includes('لا توجد بيانات زمنية للفترة المختارة'));assert.ok(body.includes('غير محتسب'));
 assert.ok(body.includes('غير متاح'));assert.doesNotMatch(body,/NaN|Infinity/);
 const series=[{start:'2026-11-01',end:'2026-11-01',salesIQD:0,companyProfitIQD:0,invoiceCount:0}];
 const flat=userActivityDocument({...sample,performance:{...performance,series}}).body;
 assert.equal(flat.match(/data-activity-chart=/g)?.length,2);assert.doesNotMatch(flat,/NaN|Infinity/);
});

const at='2026-10-30T22:18:11Z';
const office={
 ...sample,user:{...sample.user,userType:'office'},operations:null,
 accounting:{
  ownerId:sample.user.id,from:sample.from,to:sample.to,remaining:2117,
  period:{earned:1220,adjustments:-8,settled:1000,available:212},
  comparison:{companyEarned:1437,personalEarned:1220},
  rows:[
   {date:at,label:'ربح محوّل & مستلم',kind:'system',receiptNo:46,value:1310,settled:1000,available:310,companyReceiptProfit:1527,personalMaterialCost:4230},
   {date:at,label:'تسوية خارجية',value:-8,settled:0,available:-8},
   {date:at,label:'مصروف',value:-90,settled:0,available:-90}
  ]
 },
 invoices:[
  {date:at,party:'زبون <أ>',kind:'sale',receiptNo:23,totalIQD:320,expensesIQD:15,expensesOnCustomer:false,recognized:true,companyProfitIQD:40},
  {date:at,party:'زبون ب',kind:'system',receiptNo:24,totalIQD:330,installationExpensesIQD:0,recognized:false,companyProfitIQD:null}
 ],
 expenses:{personalProfitIQD:90,companySaleIQD:15,customerSaleIQD:0,systemInstallationIQD:0},
 settlements:[{date:at,from:'2026-09-01',to:'2026-09-30',profit:500,share:103,supplierShare:397,legacyRetained:0}],
 cashLedgers:[
  {currency:'IQD',opening:751,incoming:240,outgoing:80,closing:911,rows:[
   {kind:'expense',date:at,amount:-80,balance:911},{kind:'transfer_in',party:'نبيل',date:at,amount:240,balance:991}
  ]},
  {currency:'USD',opening:8.75,incoming:0,outgoing:3.5,closing:5.25,rows:[
   {kind:'cash_expense',date:at,amount:-3.5,balance:5.25}
  ]}
 ],
 handovers:{pendingIncoming:{count:1,IQD:312,USD:0}},
 pendingTransfers:[{direction:'incoming',date:at,party:'رؤى',currency:'IQD',amount:312}],
 review:{ownerId:sample.user.id,checkedTransfers:4,differenceCount:1,differences:[
  {kind:'transfer_out',at,currency:'IQD',expected:-102,posted:-119,expectedCount:1,postedCount:2}
 ]}
};

test('summary distinguishes authored sales, beneficiary profit and cash periods without disclosing itemized rows',()=>{
 const {body}=userActivityDocument(office);
 for(const value of ['-35.5','1,437','1,220','-8','1,000','212','2,117','751','911','312','8.75','5.25']){
  assert.ok(body.includes('>'+value+'</bdi>'),value);
 }
 assert.match(body,/رصيد البداية.*رصيد النهاية.*الرصيد الآن/);
 assert.doesNotMatch(body,/ربح محوّل|رؤى|نبيل|زبون ب|592\.2|-102\.5/);
});

test('customer balances are dated, escaped and split into receivable and credit only in the detailed report',()=>{
 const data={...office,customerBalances:[
  {party:'مدين <١>',balanceIQD:800},{party:'دائن ٢',balanceIQD:-30},{party:'مسدّد',balanceIQD:0}
 ]};
 assert.doesNotMatch(userActivityDocument(data).body,/مدين &lt;١&gt;|دائن ٢|مسدّد/);
 const {body}=userActivityDocument(data,{detailed:true});
 assert.match(body,/أرصدة الزبائن المسندين.*2026-11-01.*مدين &lt;١&gt;.*>800<.*<td>—<\/td><td>مدين/);
 assert.match(body,/دائن ٢.*<td>—<\/td>.*>30<.*<td>دائن/);
 assert.match(body,/مسدّد.*<td>متوازن/);
});

test('detailed report itemizes each source once, respects Baghdad midnight, keeps USD outflows separate and escapes text',()=>{
 const {body,filename,subtitle}=userActivityDocument(office,{detailed:true});
 assert.ok(filename.includes('تفصيلي')&&subtitle.includes('تفصيلي'));
 assert.match(body,/31\/10\/2026 01:18:11/);
 assert.match(body,/#23.*زبون &lt;أ&gt;.*على الشركة/);
 assert.match(body,/#24.*بانتظار الإغلاق/);
 assert.match(body,/ربح محوّل &amp; مستلم.*#46.*1,527.*4,230.*1,310/);
 assert.match(body,/تحويل وارد.*نبيل.*>240<.*>991</);
 assert.match(body,/قيود القاصة · الدولار الأمريكي.*صرف نقدي.*<td>—<\/td><td>.*>3.50<.*>5.25</);
 assert.match(body,/طلبات التسليم.*رؤى.*>312</);
 assert.match(body,/قيود التحويل.*>-102<.*>-119<.*>-17</);
 assert.match(body,/تاريخ الاعتماد.*2026-09-01.*2026-09-30.*>397</);
 assert.doesNotMatch(body,/<أ>|NaN|undefined|Infinity/);
});

test('mismatched owners or periods are never exported, restricted entries retain only their accounting effect',()=>{
 assert.equal(userActivityDocument({...office,accounting:{...office.accounting,ownerId:'other'}}),null);
 assert.equal(userActivityDocument({...office,review:{...office.review,ownerId:'other'}}),null);
 assert.equal(userActivityDocument({...office,to:'2026-11-03'}),null);
 const hidden={date:at,receiptRestricted:true,receiptNo:9834,party:'طرف مقيّد',label:'<script>',value:-608,amount:-608,companyReceiptProfit:6522,personalMaterialCost:1433};
 const {body}=userActivityDocument({...office,accounting:{...office.accounting,rows:[hidden]},
  cashLedgers:[{currency:'IQD',rows:[hidden]}]}, {detailed:true});
 assert.doesNotMatch(body,/9834|طرف مقيّد|script|6,522|1,433/);
 assert.match(body,/أثر حسابي.*>-608</);
});

test('warehouse report separates cancelled sales, changed transfers and refused deliveries',()=>{
 const warehouse={...sample.operations.warehouse,cancelled:3,transfersEdited:5,transfersCancelled:1,inboundDeclined:2};
 const {body}=userActivityDocument({...sample,operations:{warehouse}});
 for(const [label,count] of [['إلغاء التجهيز والفاتورة',3],['تعديلات مواد النقل',5],['إلغاء النقل من المصدر',1],['رفض استلام المواد الواردة',2]]){
  assert.ok(body.includes('<td>'+label+'</td><td><bdi dir="ltr">'+count+'</bdi></td>'),label);
 }
});

test('price audit entries show only active prices, preserve the old and new modes and escape names',()=>{
 const changes=[
  {id:1,date:at,channel:'wholesale',name:'لوح <أ>',code:'A&4',oldEnabled:false,oldMinPrice:91912,enabled:true,minPrice:185000.5},
  {id:2,date:at,channel:'system',name:'بطارية ب',code:'16-K',oldEnabled:true,oldMinPrice:197123.45,enabled:false,minPrice:399882,companyCost:75221},
  {id:3,date:at,channel:'system',name:'صنف محجوب',receiptRestricted:true,enabled:true,minPrice:449922},
  {id:4,date:at,channel:'internal',name:'خاص',enabled:true,minPrice:455523},
  {id:5,date:at,channel:'trade',name:'مادة الجملة الجديدة',oldEnabled:false,enabled:true,minPrice:162773}
 ];
 const data={...office,priceChanges:changes};
 const summary=userActivityDocument(data).body;
 assert.match(summary,/تعديلات أسعار المواد خلال الفترة.*سعر جملة الجملة.*>1<.*سعر الجملة.*>1<.*سعر المفرد للمنظومات.*>1</);
 assert.doesNotMatch(summary,/لوح|A&amp;4|185,000|197,123/);
 const {body}=userActivityDocument(data,{detailed:true});
 assert.match(body,/سجلّ تعديلات الأسعار.*لوح &lt;أ&gt;.*A&amp;4.*تلقائي حسب الكلفة.*185,000\.5/);
 assert.match(body,/بطارية ب.*16-K.*سعر المفرد للمنظومات.*197,123\.45.*تلقائي حسب الكلفة/);
 assert.match(body,/مادة الجملة الجديدة.*سعر الجملة.*162,773/);
 assert.doesNotMatch(body,/91,912|399,882|75,221|449,922|455,523|صنف محجوب/);
});

test('issued receipts retain the actual beneficiary while margin groups follow received profits',()=>{
 const data={...office,invoices:[
  {...office.invoices[0],beneficiaryName:'مستفيد <آخر>',beneficiaryProfitIQD:-12.75,personalBasis:true},
  {...office.invoices[1],beneficiaryName:'اسم معلّق',beneficiaryProfitIQD:932487}
 ]};
 const {body}=userActivityDocument(data,{detailed:true});
 assert.match(body,/أرباح الفواتير المنسوبة إلى المستخدم.*المنظومات المغلقة.*>217<.*>1,310<.*>1,527</);
 assert.match(body,/فرق سعر المواد.*>52.75<.*مستفيد &lt;آخر&gt;.*>-12.75<.*أسعار المواد المعتمدة عند البيع/);
 assert.doesNotMatch(body,/اسم معلّق|932,487/);
 assert.doesNotMatch(userActivityDocument(data).body,/مستفيد &lt;آخر&gt;/);
});

test('only a reconciled full ledger shows the latest settlement cycle in the activity export',()=>{
 const account={...office.accounting,rows:office.accounting.rows.map((row,index)=>({...row,cycleBucket:['earned','adjustments','carried'][index]})),
  cycle:{kind:'approved',at,earned:310,adjustments:-8,carried:-90,available:212}};
 const data={...office,accounting:account};
 assert.match(userActivityDocument(data).body,/آخر تصفية معتمدة.*>310<.*>-90<.*>-8<.*>212</);
 assert.doesNotMatch(userActivityDocument({...data,accounting:{...account,cycle:{...account.cycle,earned:311}}}).body,/آخر تصفية معتمدة/);
});

const resetAt='2026-10-31T22:20:17Z';
const resetRow={key:'adjustment:2',kind:'external_adjustment',date:resetAt,value:-212,available:-212,settled:0,
 adjustment:{before:212,after:0,delta:-212,actorName:'مدير <الحساب>'}};
const adjusted={key:'adjustment:1',kind:'external_adjustment',date:at,value:-8,available:-8,settled:0,
 adjustment:{before:220,after:212,delta:-8}};
const resetAccount={
 ...office.accounting,remaining:0,lastExternalReset:{at:resetAt,before:212,after:0},
 period:{earned:1220,internalSettled:1000,externalSettled:212,externalCount:1,settled:1212,adjustments:-8,available:0},
 rows:[office.accounting.rows[0],office.accounting.rows[2],adjusted,resetRow]
};

test('activity reports keep earnings and approved shares while showing a zero balance after a reset',()=>{
 for(const detailed of [false,true]){
  const {body}=userActivityDocument({...office,accounting:resetAccount},{detailed});
  assert.match(body,/ربح الفترة قبل التسويات.*>1,220<.*إجمالي المسوّى خلال الفترة.*>1,212<.*رصيد الأرباح الحالي · جميع الفترات.*>0</);
  assert.match(body,/حصة المستخدم المعتمدة بالتسويات.*>103</);
  assert.match(body,/المسوّى داخل البرنامج.*>1,000<.*المسوّى خارجيًا.*>212<.*إجمالي المسوّى.*>1,212<.*تعديلات الرصيد الأخرى.*>-8</);
  assert.match(body,/آخر تسوية خارجية · 01\/11\/2026 01:20.*قبل التصفير.*>212<.*بعد التصفير.*>0</);
  assert.doesNotMatch(body,/غير المسوّى|592\.2|>310<|<الحساب>/);
  if(detailed){
   assert.match(body,/تعديل رصيد الأرباح.*>220<.*>212<.*>-8</);
   assert.match(body,/تسوية خارجية بتصفير الرصيد.*>212<.*>0<.*مدير &lt;الحساب&gt;.*>-212<.*>212</);
  }else assert.doesNotMatch(body,/مدير &lt;الحساب&gt;/);
 }
});

test('a period before the latest reset retains its historic net, independently of the current balance',()=>{
 const account={...office.accounting,remaining:17.2,lastExternalReset:{at:'2026-12-04T09:10:00Z',before:2117,after:0},
  period:{...office.accounting.period,internalSettled:1000,externalSettled:0,externalCount:0}};
 const {body}=userActivityDocument({...office,accounting:account},{detailed:true});
 assert.match(body,/صافي أثر حركات الفترة.*>212<.*رصيد أرباح المستخدم الآن.*>17\.2<.*آخر تسوية خارجية · 04\/12\/2026 12:10/);
 assert.doesNotMatch(body,/غير المسوّى|>310<|تسوية خارجية بتصفير الرصيد/);
});

test('negative balances retain their sign when settled externally',()=>{
 const account={...resetAccount,period:{...resetAccount.period,earned:-15,internalSettled:0,externalSettled:-15,settled:-15,adjustments:0},
  lastExternalReset:{...resetAccount.lastExternalReset,before:-15},
  rows:[{...resetRow,value:15,adjustment:{before:-15,after:0,delta:15}}]};
 const {body}=userActivityDocument({...office,accounting:account},{detailed:true});
 assert.match(body,/المسوّى خارجيًا.*>-15<.*إجمالي المسوّى.*>-15<.*رصيد أرباح المستخدم الآن.*>0</);
 assert.match(body,/تسوية خارجية بتصفير الرصيد.*>15<.*>-15</);
});

test('recent activity merges only visible period adjustments and keeps the newest fifty entries',()=>{
 const history=Array.from({length:50},(_,id)=>({id,date:'2026-10-30T09:00:00Z',kind:'sale'}));
 const rows=[...resetAccount.rows,{...resetRow,key:'hidden',receiptRestricted:true}];
 const result=recentActivityWithAdjustments(history,rows);
 assert.equal(result.length,50);
 assert.deepEqual(result.slice(0,3).map(row=>row.id),['adjustment:2','adjustment:1',0]);
 assert.deepEqual(result.slice(0,2).map(row=>[row.amount,row.balanceAfter]),[[212,0],[-8,212]]);
 assert.equal(history[0].id,0);
 assert.equal(recentActivityWithAdjustments(history,[]),history);
});
