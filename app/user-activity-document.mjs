import {operationFields} from './user-activity-operations.mjs';
import {wholesaleListLabel} from './price-lists.mjs';
import {activityInvoiceMargin,activityPriceChanges,activityProfitDetails,assignmentNote,pricingBasisNote,pricingTypes} from './user-activity-pricing.mjs';
import {escapeHtml} from './document-format.mjs';
import {formatMoney,currencyName,currencyUnit} from './money-format.mjs';
import {cashKind} from './cash-utils.mjs';
import {externalResetCaption,isExternalReset,periodSettlementLines,resetLedgerNote} from './profit-insights.mjs';

const roleNames={warehouse:'المخزن',installer:'التنصيب'};
const periodTypes={day:'اليومية',month:'الشهرية',year:'السنوية'};
const dateTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'medium'});
function timestamp(value){
 const date=new Date(value);
 if(!value||!Number.isFinite(date.getTime()))return '—';
 return '<bdi dir="ltr">'+dateTime.format(date).replace(', ',' ')+'</bdi>';
}
function label(row,text,extra){
 if(row.receiptRestricted)return 'أثر حسابي';
 return '<strong>'+escapeHtml(text)+'</strong>'+
  (row.receiptNo!=null?' <bdi dir="ltr">#'+escapeHtml(row.receiptNo)+'</bdi>':'')+
  (extra?'<br><bdi>'+escapeHtml(extra)+'</bdi>':'');
}

function numeric(value){
 if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return null;
 return Number.isFinite(Number(value))?Number(value):null;
}
function number(value,currency){
 if(numeric(value)===null)return 'غير متاح';
 return '<bdi dir="ltr">'+formatMoney(value,currency)+'</bdi>'+(currency?' '+currencyUnit(currency):'');
}
function percent(value){
 return numeric(value)===null?'غير محتسب':number(value)+'٪';
}
function metric(label,value){
 return '<div class="reportMetric"><span>'+label+'</span><strong>'+value+'</strong></div>';
}
function table(title,columns,rows){
 const headers=columns.map(label=>'<th scope="col">'+label+'</th>').join('');
 const body=rows.map(cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('');
 return '<table data-pdf-paginate><caption>'+title+'</caption><thead><tr>'+headers+'</tr></thead><tbody>'+body+'</tbody></table>';
}
function dates(start,end){
 const first=escapeHtml(start||'البداية'),last=escapeHtml(end||'—');
 return '<bdi>'+first+'</bdi>'+(start===end?'':' إلى <bdi>'+last+'</bdi>');
}
function chart(series,key,label,color){
 const values=series.map(point=>numeric(point[key]));
 if(!values.length||values.includes(null))return '';
 // The two plots each have their own range; zero stays visible for losses and flat series.
 const low=values.reduce((min,value)=>Math.min(min,value),0);
 const high=values.reduce((max,value)=>Math.max(max,value),0);
 const width=580,height=76;
 const x=i=>values.length===1?width/2:4+(width-8)*i/(values.length-1);
 const y=value=>high===low?height/2:5+(height-10)*(high-value)/(high-low);
 const coords=values.map((value,i)=>x(i).toFixed(2)+','+y(value).toFixed(2)).join(' ');
 const end=values.length-1,baseline=y(0).toFixed(2);
 return '<figure data-activity-chart="'+key+'"><figcaption><b>'+label+'</b><span>دينار عراقي</span></figcaption>'+
  '<div class="uaPlot"><div class="uaScale"'+(high===low?' style="justify-content:center"':'')+'>'+
  '<bdi>'+formatMoney(high)+'</bdi>'+(high===low?'':'<bdi>'+formatMoney(low)+'</bdi>')+'</div>'+
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" preserveAspectRatio="none" role="img" aria-label="'+label+'">'+
  '<line x1="0" x2="'+width+'" y1="'+baseline+'" y2="'+baseline+'" stroke="#81939e" stroke-dasharray="4 3"/>'+
  '<polyline points="'+coords+'" fill="none" stroke="'+color+'" stroke-width="2.7" stroke-linejoin="round"/>'+
  '<circle cx="'+x(0)+'" cy="'+y(values[0])+'" r="3.5" fill="'+color+'"/>'+
  (end?'<circle cx="'+x(end)+'" cy="'+y(values[end])+'" r="3.5" fill="'+color+'"/>':'')+'</svg></div>'+
  '<div class="uaDateAxis"><bdi>'+escapeHtml(series[0].start)+'</bdi><bdi>'+escapeHtml(series[end].end)+'</bdi></div></figure>';
}

function profitSummary({accounting,profit={}}){
 const {period,comparison,lastExternalReset}=accounting||{};
 const {channels,cycle}=activityProfitDetails(accounting);
 const rows=[
  ['صافي نتيجة المستخدم خلال الفترة',number(period?period.earned:profit.earnedIQD)],
  ...(comparison?[['نتيجة الحركات نفسها على كلفة الشركة',number(comparison.companyEarned)]]:[]),
  ...(period?periodSettlementLines(period).map(([label,value])=>[label,number(value)]):[]),
  ['رصيد أرباح المستخدم الآن · كل الفترات',number(period?accounting.remaining:profit.remainingIQD)]
 ];
 const resetCaption=externalResetCaption(lastExternalReset);
 const reset=resetCaption?'<p class="uaProfitBasis"><strong>'+escapeHtml(resetCaption)+'</strong> · قبل التصفير '+
  number(lastExternalReset.before,'IQD')+' · بعد التصفير '+number(lastExternalReset.after,'IQD')+'<br>'+resetLedgerNote+'</p>':'';
 const split=channels.length?table('أرباح الفواتير المنسوبة إلى المستخدم · د.ع',
  ['نوع البيع','عدد الفواتير','فرق سعر المواد','ربح المستخدم','ربح الشركة'],
  channels.map(row=>[row.label,number(row.count),number(row.internal),number(row.customer),number(row.company)]))+
  '<p class="uaProfitBasis">'+assignmentNote+' '+pricingBasisNote+'</p>':'';
 const open=cycle&&cycle.kind!=='beginning'?table(escapeHtml(cycle.caption)+' · د.ع',
  ['ربح الحركات اللاحقة','الرصيد المرحّل','أثر التعديلات والتوزيعات','صافي أثر الحركات'],
  [[number(cycle.earned),number(cycle.carried),number(cycle.adjustments),number(cycle.available)]]):'';
 return table('حساب أرباح المستخدم',['البند','المبلغ (د.ع)'],rows)+reset+split+open;
}

function priceHistory(changes,detailed){
 if(!changes.length)return '';
 const summary=table('تعديلات أسعار المواد خلال الفترة',['نوع السعر','عدد التعديلات'],
  Object.entries(pricingTypes).map(([key,name])=>[name,number(changes.filter(row=>row.channel===key).length)]));
 if(!detailed)return summary;
 const format=value=>typeof value==='number'?number(value):escapeHtml(value);
 return summary+detailTable('سجلّ تعديلات الأسعار · د.ع',
  ['التاريخ والوقت','المادة','نوع السعر','قبل التعديل','بعد التعديل'],changes,row=>[
   timestamp(row.date),'<strong><bdi>'+escapeHtml(row.name)+'</bdi></strong><br><bdi>'+
   escapeHtml([row.code,row.category,row.brand].filter(Boolean).join(' · '))+'</bdi>',row.label,format(row.before),format(row.after)+(row.dormant?'<br>تعديل سعر يدوي غير مفعّل':'')
  ]);
}

function cashSummary({cash={},cashLedgers=[],collections={},handovers={},expenses={},review}){
 const ledgers=cashLedgers.filter(row=>['IQD','USD'].includes(row.currency));
 const balances=ledgers.length?table('حركة القاصة خلال الفترة',['العملة','رصيد البداية','الداخل','الخارج','رصيد النهاية','الرصيد الآن'],
  ledgers.map(row=>[currencyName(row.currency),...[row.opening,row.incoming,row.outgoing,row.closing,cash[row.currency]].map(value=>number(value,row.currency))])):'';
 const flows=[
  ['صافي تحصيلات الزبائن بعد الردّ',collections],['مصاريف نقدية',expenses.cash],
  ['تسليمات للمستخدمين',handovers.outgoing],['استلامات من المستخدمين',handovers.incoming],
  ['صادر بانتظار الاستلام',handovers.pendingOutgoing],['وارد بانتظار الاستلام',handovers.pendingIncoming]
 ].filter(([,values])=>values).map(([text,values])=>[text,number(values.count),number(values.IQD,'IQD'),number(values.USD,'USD')]);
 if(!ledgers.length)flows.unshift(['رصيد القاصة الآن','—',number(cash.IQD,'IQD'),number(cash.USD,'USD')]);
 const totals=flows.length?table('التحصيل والصرف والتسليم خلال الفترة',['البند','عدد الحركات','دينار عراقي','دولار أمريكي'],flows):'';
 const audit=review?'<p class="uaProfitBasis">التحويلات المفحوصة '+number(review.checkedTransfers)+' · قيود تحتاج إلى مراجعة '+number(review.differenceCount)+'</p>':'';
 return balances+totals+audit;
}

function detailTable(title,columns,rows,cells){
 return rows?.length?table(title+' · '+number(rows.length),columns,rows.map(cells)):'';
}
function detailTables({invoices,accounting,settlements,cashLedgers=[],pendingTransfers,review,operations,customerBalances,to}){
 const balances=detailTable('أرصدة الزبائن المسندين حالياً إلى المستخدم حتى '+escapeHtml(to||'تاريخ التقرير')+' · د.ع',
  ['اسم الزبون','عليه','له','حالة الحساب'],customerBalances,row=>{
   const balance=numeric(row.balanceIQD);
   return ['<bdi>'+escapeHtml(row.party||'—')+'</bdi>',
    balance>0?number(balance):'—',balance<0?number(-balance):'—',
    balance===null?'غير متاح':balance>0?'مدين':balance<0?'دائن':'متوازن'];
  });
 const sales=detailTable('فواتير أصدرها المستخدم · د.ع',
  ['التاريخ','الفاتورة والزبون','قيمة الفاتورة','المصاريف','ربح الشركة'],invoices,row=>{
   const system=row.kind==='system',share=activityInvoiceMargin(row);
   const split=share?'<br>فرق سعر المواد '+number(share.difference)+
    '<br>للمستفيد <bdi>'+escapeHtml(share.beneficiary)+'</bdi> '+number(share.profit)+(share.basis?'<br>'+share.basis:''):'';
   const expenseType=system?'الفاتورة':row.expensesOnCustomer===false?'على الشركة':'على الزبون';
   const expense=number(row.expensesIQD)+(numeric(row.expensesIQD)?' '+expenseType:'')+
    (system?'<br>'+number(row.installationExpensesIQD)+' تنصيب':'');
   return [timestamp(row.date),label(row,system?'منظومة':row.wholesaleTier?wholesaleListLabel(row.wholesaleTier):'جملة',row.party),number(row.totalIQD),
    expense,row.recognized?number(row.companyProfitIQD)+split:system?'بانتظار الإغلاق':'غير محتسب'];
  });
 const hasReset=!!accounting?.lastExternalReset;
 const profits=detailTable('قيود حساب أرباح المستخدم · د.ع',
  ['التاريخ','الحركة والوصل','أثر الحركة','المسوّى داخل البرنامج',hasReset?'المسوّى خارجيًا':'غير المسوّى'],accounting?.rows,row=>{
   const basis=!row.receiptRestricted&&numeric(row.companyReceiptProfit)!==null?
    '<br>ربح الشركة '+number(row.companyReceiptProfit)+
     (row.personalMaterialCost!=null?'<br>قيمة المواد المعتمدة '+number(row.personalMaterialCost):''):'';
   const channel=row.kind==='sale'?'بيع جملة':row.kind==='system'?'بيع منظومة':'';
   const adjustment=!row.receiptRestricted&&row.kind==='external_adjustment'&&row.adjustment;
   const reset=adjustment&&isExternalReset(row);
   const title=reset?'تسوية خارجية بتصفير الرصيد':adjustment?'تعديل رصيد الأرباح':row.label||'حركة أرباح';
   const audit=adjustment?'<br>الرصيد قبل الحركة '+number(adjustment.before)+' · بعدها '+number(adjustment.after)+
    (adjustment.actorName?'<br>سجّلها <bdi>'+escapeHtml(adjustment.actorName)+'</bdi>':''):'';
   return [timestamp(row.date),label(row,title,[channel,row.deleted?'ملغاة':''].filter(Boolean).join(' · '))+basis+audit,
    number(row.value),number(row.settled),hasReset?(reset?number(adjustment.before):'—'):number(row.available)];
  });
 const approvals=detailTable('التسويات المعتمدة خلال الفترة · د.ع',
  ['تاريخ الاعتماد','فترة التسوية','الأرباح المشمولة','حصة المستخدم','المقيّد للمورد','المتبقي للشركة'],settlements,row=>[
   timestamp(row.date),dates(row.from,row.to),number(row.profit),number(row.share),number(row.supplierShare),number(row.legacyRetained)
  ]);
 const cashRows=cashLedgers.filter(row=>['IQD','USD'].includes(row.currency)).map(({currency,rows})=>
  detailTable('قيود القاصة · '+currencyName(currency),['التاريخ','الحركة والطرف','داخل','خارج','الرصيد بعد الحركة'],rows,row=>{
   const amount=numeric(row.amount);
   return [timestamp(row.date),label(row,cashKind(row.kind)||'حركة نقدية',row.party),
    amount===null?'غير متاح':amount<0?'—':number(amount,currency),
    amount===null||amount>=0?'—':number(-amount,currency),number(row.balance,currency)];
  })).join('');
 const pending=detailTable('طلبات التسليم المعلّقة من الفترة',['تاريخ الطلب','الاتجاه والطرف','المبلغ'],pendingTransfers,row=>[
  timestamp(row.date),label(row,row.direction==='incoming'?'من':'إلى',row.party),number(row.amount,row.currency)
 ]);
 const gaps=detailTable('أحدث قيود التحويل التي تحتاج مراجعة من أصل '+number(review?.differenceCount),
  ['التاريخ','القيد','المتوقّع','المسجّل','الفرق','عدد القيود المتوقّع / المسجّل'],review?.differences,row=>{
   const expected=numeric(row.expected),posted=numeric(row.posted);
   return [timestamp(row.at),label(row,cashKind(row.kind)||'تحويل'),number(expected,row.currency),number(posted,row.currency),
    number(expected===null||posted===null?null:posted-expected,row.currency),number(row.expectedCount)+' / '+number(row.postedCount)];
  });
 const actions=detailTable('آخر عمليات المستخدم في الفترة',['التاريخ','العملية والوصل','المخزن'],operations?.recent,row=>[
  timestamp(row.at),label(row,row.label||'عملية',row.archived?'وصل مؤرشف':''),row.receiptRestricted?'—':escapeHtml(row.warehouseName||'—')
 ]);
 return sales+profits+approvals+cashRows+pending+gaps+balances+actions||'<p class="reportEmpty">لا توجد قيود تفصيلية لعرضها ضمن هذه الفترة.</p>';
}

export function userActivityDocument(data,{detailed=false}={}){
 if(!data?.user?.id||!data.performance||!Array.isArray(data.performance.series))return null;
 const {user,performance:p,sales={},debts={},expenses={}}=data;
 if([data.accounting,data.review].some(section=>section?.ownerId&&section.ownerId!==user.id))return null;
 if(['from','to'].some(key=>data.accounting?.[key]!==undefined&&data.accounting[key]!==data[key]))return null;
 const period=dates(data.from,data.to),role=roleNames[user.userType]||'المكتب';
 const count=numeric(sales.count),revenue=numeric(sales.totalIQD);
 const average=count>0&&revenue!==null?number(revenue/count,'IQD'):'غير محتسب';
 const summary='<div class="reportSummary">'+[
  metric('إجمالي المبيعات',number(sales.totalIQD,'IQD')),metric('عدد فواتير البيع',number(sales.count)),metric('متوسط قيمة الفاتورة',average),
  metric('ربح الشركة من فواتير المستخدم',number(p.companyProfitIQD,'IQD')),metric('هامش ربح الفواتير المؤهلة',percent(p.marginPercent)),metric('حصة المستخدم المعتمدة بالتسويات',number(p.approvedShareIQD,'IQD')),
  ...(data.accounting?.period?[
   metric('ربح الفترة قبل التسويات',number(data.accounting.period.earned,'IQD')),
   metric('إجمالي المسوّى خلال الفترة',number(data.accounting.period.settled,'IQD')),
   metric('رصيد الأرباح الحالي · جميع الفترات',number(data.accounting.remaining,'IQD'))
  ]:[])
 ].join('')+'</div>';
 const definition='<p class="uaProfitBasis">ربح الشركة هو ربح فواتير الجملة والمنظومات المغلقة التي أصدرها المستخدم، قبل توزيع الأرباح وبحسب تاريخ الفاتورة. '+
  'أساس الهامش هو قيمة بضاعة الجملة وقيمة المنظومات المغلقة، ومجموعهما '+number(p.eligibleSalesIQD,'IQD')+'. حصة المستخدم هي المبلغ المخصّص له في التسويات التي اعتُمِدت خلال الفترة.'+
  (data.asOf?'<br>الأرصدة الحالية كما في '+timestamp(data.asOf)+' بتوقيت بغداد.':'')+'</p>';
 const series=p.series;
 const plots=chart(series,'salesIQD','المبيعات خلال الفترة','#136597')+chart(series,'companyProfitIQD','ربح الشركة خلال الفترة','#177454');
 const timeline=series.length?table('تفاصيل المبيعات والأرباح '+(periodTypes[p.granularity]||'خلال الفترة'),
  ['الفترة','عدد الفواتير','المبيعات (د.ع)','ربح الشركة (د.ع)'],series.map(row=>[
   dates(row.start,row.end),number(row.invoiceCount),number(row.salesIQD),number(row.companyProfitIQD)
  ])):'<p class="reportEmpty">لا توجد بيانات زمنية للفترة المختارة.</p>';
 const details=table('مبيعات المستخدم خلال الفترة',['نوع البيع','عدد الفواتير','إجمالي المبيعات (د.ع)'],[
  ['جملة',number(sales.wholesaleCount),number(sales.wholesaleIQD)],['منظومات',number(sales.systemCount),number(sales.systemIQD)]
 ]);
 const shares=table('تسويات حصة المستخدم خلال الفترة',['عدد التسويات المعتمدة','الأرباح المشمولة (د.ع)','حصة المستخدم (د.ع)','نسبة الحصة من الأرباح المشمولة'],[
  [number(p.approvedShareCount),number(p.approvedShareBaseIQD),number(p.approvedShareIQD),percent(p.approvedSharePercent)]
 ]);
 const customers=table('أرصدة الزبائن حتى '+escapeHtml(data.to||'تاريخ التقرير')+' · د.ع',
  ['عدد الزبائن','عليهم دين','ديون الزبائن','لصالح الزبائن','الصافي'],[
   [number(debts.customerCount),number(debts.debtorCount),number(debts.dueIQD),number(debts.creditIQD),number(debts.netIQD)]
  ]);
 const expensesTable=table('المصاريف خلال الفترة · د.ع',
  ['من أرباح المستخدم','بيع على الشركة','بيع على الزبون','تنصيب معتمد'],[
   [number(expenses.personalProfitIQD),number(expenses.companySaleIQD),number(expenses.customerSaleIQD),number(expenses.systemInstallationIQD)]
  ]);
 const fields=operationFields[user.userType],roleMetrics=data.operations?.[user.userType];
 const operationsTable=fields&&roleMetrics?table('نشاط '+role+' خلال الفترة',['العملية','العدد'],
  fields.map(([key,label])=>[label,number(roleMetrics[key])])):'';
 const body='<section class="activityReportDocument"><style>'+
  '.activityReportDocument{color:#183b4a}.activityReportDocument .reportSummary{grid-template-columns:repeat(3,minmax(0,1fr))}'+
  '.activityReportDocument .uaProfitBasis{color:#334d5b;font-size:12px;line-height:1.8;margin:8px 0 12px}'+
  '.activityReportDocument figure{margin:10px 0 14px;padding:8px 12px;border:1px solid #d5e0e5;border-radius:5px;break-inside:avoid}'+
  '.activityReportDocument figcaption{display:flex;justify-content:space-between;color:#173e4c}.activityReportDocument figcaption span{color:#425a65;font-size:11px}'+
  '.activityReportDocument .uaPlot{display:flex;align-items:stretch;gap:8px;direction:ltr}.activityReportDocument .uaPlot svg{height:76px;width:100%;min-width:0}'+
  '.activityReportDocument .uaScale{min-width:82px;display:flex;flex-direction:column;justify-content:space-between;text-align:right;font-size:11px;color:#405968}'+
  '.activityReportDocument .uaDateAxis{direction:ltr;display:flex;justify-content:space-between;gap:8px;margin-left:90px;font-size:10px;color:#405968}'+
  '.activityReportDocument table{margin:12px 0 0}.activityReportDocument caption{font-weight:bold;text-align:right;color:#173e4c;font-size:14px;padding:6px 0}'+
  '.activityReportDocument th,.activityReportDocument td{font-size:11px;padding:6px}.activityReportDocument table bdi{font-variant-numeric:tabular-nums}'+
  '</style>'+summary+definition+plots+details+operationsTable+profitSummary(data)+shares+expensesTable+customers+cashSummary(data)+timeline+
  priceHistory(activityPriceChanges(data.priceChanges),detailed)+(detailed?detailTables(data):'')+'</section>';
 return {title:'تقرير نشاط المستخدم',subtitle:escapeHtml(user.name)+' · '+role+' · '+period+(detailed?' · تفصيلي':''),body,
  filename:['نشاط',user.name,detailed?'تفصيلي':'',data.from||'البداية',data.to].filter(Boolean).join('-')};
}
