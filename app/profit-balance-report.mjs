import {money,dateKey,escapeHtml as e} from './supplier-utils.mjs';
import {saleExpensesOnCustomer} from './currency-utils.mjs';
import {companyProfitSplit,priceBasisNote,profitChannels,isExternalReset,externalResetCaption,periodSettlementLines,companySettlementNote,resetLedgerNote,settlementFilterNote} from './profit-insights.mjs';

export const companySaleExpenses=rows=>rows.reduce((sum,row)=>sum+(row.kind==='sale'&&!saleExpensesOnCustomer(row)?Number(row.expenses||0):0),0);

export function profitCharges(rows){
 const totals={materials:0,invoiceExpenses:0,customerExpenses:0,installation:0};
 for(const row of rows){
  if(!row.charges||row.receiptRestricted||row.incomplete)return null;
  for(const key of Object.keys(totals))totals[key]+=row.charges[key];
 }
 return totals;
}

export function profitSalesBreakdown(rows){
 const groups={
  sale:{kind:'sale',label:'بيع الجملة',count:0,sales:0,cost:0,profit:0},
  system:{kind:'system',label:'المنظومات المغلقة',count:0,sales:0,cost:0,profit:0}
 };
 for(const row of rows){
  if(row.kind!=='sale'&&row.kind!=='system')continue;
  const group=groups[row.kind];
  group.count++;
  group.sales=group.sales==null||row.sales==null?null:group.sales+Number(row.sales);
  group.cost=group.cost==null||row.cost==null?null:group.cost+Number(row.cost);
  group.profit+=Number(row.earned??0);
 }
 return Object.values(groups).map(group=>({...group,
  charges:profitCharges(rows.filter(row=>row.kind===group.kind)),
  marginPercent:group.sales?group.profit*100/group.sales:null}));
}

const saleLabels={all:'الجملة والمنظومات المغلقة',sale:'بيع الجملة',system:'المنظومات المغلقة'};
function saleFilterNote(type){
 return type==='all'?'':'<p class="notes">اختيار نوع البيع يصفّي الفواتير. تدخل مصاريف الفترة وأرباحها الخارجية وفروق الصرف كاملة في صافي الربح. '+settlementFilterNote+'</p>';
}
function amount(value){
 if(value==null)return '—';
 const text=money(value);
 return '<bdi dir="ltr" class="reportNumber'+(value<0?' negativeNumber':'')+(text.length>14?' reportNumberLong':'')+'">'+text+'</bdi>';
}
function periodLabel(from,to){
 return e(from||'البداية')+' — '+e(to||'اليوم');
}
function metricCards(metrics){
 return '<div class="reportSummary">'+metrics.map(([label,value])=>'<div class="reportMetric"><span>'+label+'</span><strong>'+amount(value)+' د.ع</strong></div>').join('')+'</div>';
}
function reportHeading(title){
 return '<h3 class="reportSectionTitle">'+title+'</h3>';
}
function reportTable(headers,widths,lines,empty,footer){
 const row=cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>';
 return '<table data-pdf-paginate'+(footer?' data-pdf-keep-footer-with-row':'')+'><colgroup>'+widths.map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup><thead><tr>'+headers.map(label=>'<th>'+label+'</th>').join('')+'</tr></thead><tbody>'+
  (lines.length?lines.map(row).join(''):'<tr><td colspan="'+headers.length+'" class="reportEmpty">'+empty+'</td></tr>')+'</tbody>'+
  (footer?'<tfoot>'+row(footer.map(value=>'<strong>'+value+'</strong>'))+'</tfoot>':'')+'</table>';
}

// Both print paths reconcile to the posted company total. The customer margin
// is already net of any invoice-level expenses in the beneficiary's ledger.
function splitSummary(split){
 const values=row=>[amount(row.internal),amount(row.customer),amount(row.invoices),amount(row.other),amount(row.net)];
 const users=split.users.map(user=>['<b>'+e(user.name)+'</b><br><small>'+e(user.count)+' فاتورة</small>',...values(user)]);
 return reportHeading('كيف تكوّن ربح الشركة؟')+
  metricCards([['ضمن الشركة',split.internal],['ضمن الزبون',split.customer],['مجموع ربح الفواتير',split.invoices]])+
  '<div class="reportCurrentBalance"><strong>صافي ربح الشركة &nbsp; '+amount(split.net)+' د.ع</strong>'+
  '<p>يشمل أثر المصاريف والأرباح الخارجية وفرق الصرف بمقدار '+amount(split.other)+' د.ع.</p></div>'+
  '<p>ربح الشركة من المواد يساوي السعر المقرّر للمستخدم مطروحًا منه كلفة الشركة. ربح البيع للزبون يُحسب بعد خصم السعر المقرّر ومصاريف الفاتورة التي تتحمّلها الشركة.</p>'+
  reportHeading('تفصيل الربح حسب المستخدم · بالدينار العراقي')+
  reportTable(['المستخدم','ضمن الشركة','ضمن الزبون','ربح الفواتير','أثر الحركات','صافي الربح'],[20,16,16,16,16,16],
   users,'لا توجد حركات ضمن هذه الفترة.',users.length?['المجموع',...values(split)]:null);
}
function channelSummary(balance){
 const channels=profitChannels(balance);
 if(!channels.length||channels.some(row=>row.company===null))return '';
 return reportHeading('ربح الفواتير حسب نوع البيع · د.ع')+
  '<p class="profitBasisCaption">'+priceBasisNote+'</p>'+
  reportTable(['نوع البيع','عدد الفواتير','ضمن الشركة','ضمن الزبون','محصلة الربح'],[26,14,20,20,20],
   channels.map(row=>[row.label,row.count,amount(row.internal),amount(row.customer),amount(row.company)]));
}
function companyUserSettlements(balance){
 const summary=balance.userSettlements;
 if(!summary||balance.ownerId!=='all'||balance.type!=='all')return '';
 return reportHeading('تسويات المستخدمين وأرصدتهم')+
  metricCards([['المسوّى خارجيًا خلال الفترة',summary.externalSettled],['مجموع أرصدة المستخدمين الحالية',summary.remaining]])+
  '<p class="notes">عدد التسويات الخارجية خلال الفترة '+e(summary.externalCount)+'. '+companySettlementNote+'</p>';
}
export function profitSplitDocument(balance){
 if(balance?.ownerId!=='all'||!Object.hasOwn(saleLabels,balance.type))return '';
 const split=companyProfitSplit(balance);
 if(!split)return '';
 return '<section class="profitReportPrint"><div class="meta"><div>فترة التقرير &nbsp; <b>'+periodLabel(balance.from,balance.to)+'</b></div>'+
  '<div>'+saleLabels[balance.type]+' · '+e(split.count)+' فاتورة</div></div>'+
  saleFilterNote(balance.type)+splitSummary(split)+companyUserSettlements(balance)+channelSummary(balance)+'</section>';
}
function receiptNumber(row){
 return row.receiptNo!=null?'<br><small>وصل #'+e(row.receiptNo)+'</small>':'';
}
function approvedShares(users){
 const columns=[['approvedCount','عدد التسويات'],['approvedAmount','الربح الذي جرت تسويته'],['employeeShare','حصة المستخدم المصروفة'],['supplierShare','المقيّد لحساب المورد'],['legacyRetained','المتبقي للشركة من التسويات السابقة']];
 const totals=columns.map(([key])=>users.reduce((sum,user)=>sum+Number(user[key]),0));
 const lines=users.filter(user=>user.approvedCount>0).map(user=>[
  e(user.name),...columns.map(([key])=>amount(user[key]))
 ]);
 if(lines.length>1)lines.push(['<b>المجموع</b>',...totals.map(amount)]);
 return reportHeading('توزيع الأرباح حسب تاريخ اعتماد التسوية · د.ع')+
  '<p>يشمل جميع التسويات المعتمدة خلال الفترة، بكل أنواع المبيعات، حتى لو كان الوصل من فترة أقدم.</p>'+
  reportTable(['المستخدم',...columns.map(([,label])=>label)],[22,10,17,17,17,17],lines,'لا توجد تسويات معتمدة خلال الفترة.');
}
function movementDetail(rows,settlementColumns){
 if(!rows.length)return '';
 const lines=rows.map(row=>{
  const restricted=row.receiptRestricted;
  const label=restricted?'أثر حسابي':isExternalReset(row)?'تسوية خارجية · تصفير الرصيد':e(row.label||'حركة أرباح')+receiptNumber(row);
  return [e(dateKey(row.date)),label+(row.deleted?' · ملغاة':''),amount(row.value),amount(row.settled),amount(row.available)];
 });
 return reportHeading('تفاصيل الحركات والتسويات · د.ع')+
  reportTable(['التاريخ','الحركة / الوصل','أثر الحركة',...settlementColumns],[14,35,17,17,17],lines);
}
export function profitBalanceReport({balance,ownerName,from,to,rows=[],expenses,fx,externalProfit,type='all',scope,selectedUser,userSummary=selectedUser,allocationSummary}){
 if(!balance?.period)return '';
 const personal=Boolean(balance.ownerId && balance.ownerId!=='all');
 const allTime=scope==='company-all-time';
 if(((scope==='company-period'||allTime)&&personal)||(scope==='user-period'&&!personal))return '';
 const reportType=balance.type??type,reportFrom=balance.from===undefined?from:balance.from,reportTo=balance.to??to;
 if(allTime&&(reportFrom||reportType!=='all'||balance.asOf&&reportTo&&reportTo!==dateKey(balance.asOf)))return '';
 const scopeTitle=personal?'أرباح المستخدم للفترة':allTime?'أرباح الشركة العامة · جميع الفترات':'أرباح الشركة للفترة';
 const periodTitle=allTime?'نتائج الشركة منذ بداية السجل':'نتائج الفترة المختارة';
 const billedKeys=new Set(rows.map(row=>row.key??'tx:'+row.id));
 const movementRows=(balance.rows||[]).filter(row=>row.deleted||!billedKeys.has(row.key));
 const groups=profitSalesBreakdown(rows).filter(group=>reportType==='all'||group.kind===reportType);
 const split=balance.ownerId==='all'?companyProfitSplit(balance):null;
 const breakdown=groups.map(group=>'<div class="reportMetric"><span>'+group.label+' · '+group.count+' فاتورة</span>'+
  '<strong>ربح المبيعات '+amount(group.profit)+' د.ع</strong>'+
  '<div>المبيعات '+amount(group.sales)+' د.ع</div>'+
  (group.charges?'<div>قيمة المواد '+amount(group.charges.materials)+' د.ع</div>'+
   '<div>مصاريف الفواتير المخصومة '+amount(group.charges.invoiceExpenses)+' د.ع</div>'+
   (group.kind==='system'?'<div>مصاريف التنصيب المعتمدة '+amount(group.charges.installation)+' د.ع</div>':'')+
   (group.charges.customerExpenses?'<div>مصاريف على الزبون خارج الربح '+amount(group.charges.customerExpenses)+' د.ع</div>':''):'')+
  '<div>إجمالي الكلفة '+amount(group.cost)+' د.ع</div>'+
  '<div>هامش الربح '+(group.marginPercent==null?'—':amount(group.marginPercent)+'%')+'</div></div>').join('');
 const metrics=split?[]:balance.comparison&&personal?
  [['الربح على كلفة الشركة',balance.comparison.companyEarned],['ربح المستخدم المعتمد للتقسيم',balance.comparison.personalEarned]]:
  [['ربح الفترة قبل التسويات',balance.period.earned]];
 const reset=personal&&balance.lastExternalReset;
 const settlementColumns=balance.ownerId==='all'?['تسوية الحركة','صافي الأثر']:
  reset||balance.period.externalCount?['المسوّى داخليًا','صافي الأثر']:['المسوّى','غير المسوّى'];
 if(personal&&(reset||balance.period.externalCount!=null))metrics.push(...periodSettlementLines(balance.period));
 else {
  if(personal&&balance.period.adjustments)metrics.push(['أثر التسويات الخارجية على الرصيد',balance.period.adjustments]);
  metrics.push([balance.userSettlements?'إجمالي تسويات الحركات':'المسوّى من أرباح الفترة',balance.period.settled],[balance.ownerId==='all'?'صافي أثر حركات الفترة':'غير المسوّى من أرباح الفترة',balance.period.available]);
 }
 const salesLines=rows.map(row=>[
  e(dateKey(row.date)),row.receiptRestricted?'أثر حسابي':(row.kind==='system'?'منظومة':'جملة')+'<br>'+e(row.party||(row.incomplete?'تفاصيل الوصل غير متاحة':'نقدي'))+receiptNumber(row),
  amount(row.sales),amount(row.cost),amount(row.earned),amount(row.settled),amount(row.available)
 ]);
 const billedExpenses=companySaleExpenses(rows);
 const current=reportHeading('الرصيد الحالي · جميع الفترات')+
  '<div class="reportCurrentBalance"><strong>الأرباح المتبقية بعد التسوية: '+amount(balance.remaining)+' د.ع</strong>'+
  (reset?'<p>'+e(externalResetCaption(reset))+' بتوقيت بغداد · الرصيد قبل التسوية '+amount(reset.before)+' د.ع · الرصيد بعدها 0 د.ع</p>':'')+
  '<p>'+(personal?reset?resetLedgerNote:'رصيد هذا المستخدم لجميع الفترات بعد توزيعات الأرباح والتسويات الخارجية.':'إجمالي أرباح الشركة المتبقية لجميع الفترات بعد التوزيعات المعتمدة.')+'</p></div>';
 return '<div class="meta"><div>نطاق التقرير: '+scopeTitle+'</div><div>المستخدم: '+e(ownerName)+'</div><div>فترة العمليات: '+periodLabel(reportFrom,reportTo)+'</div><div>المبيعات: '+saleLabels[reportType]+'</div></div>'+
  (personal?current:'')+
  (split?splitSummary(split):'')+channelSummary(balance)+saleFilterNote(reportType)+
  reportHeading((split?'تسوية أرباح الفترة':periodTitle)+' · د.ع')+metricCards(metrics)+
  (personal?'':current+companyUserSettlements(balance))+
  reportHeading('الربح حسب نوع البيع')+'<div class="reportSummary">'+breakdown+'</div>'+
  (billedExpenses>0?'<p class="notes">مصاريف وصولات الجملة على الشركة: '+amount(billedExpenses)+' د.ع. مخصومة ضمن ربح المبيعات المعروض، ولا تُطرح مرة أخرى.</p>':'')+
  reportHeading('بنود ربح الفترة · د.ع')+
  metricCards([['المصاريف التشغيلية للفترة',expenses],['فرق الصرف المحقق',fx],['الأرباح الخارجية',externalProfit]])+
  (personal&&userSummary?.id===balance.ownerId&&userSummary.approvedCount!=null?approvedShares([userSummary]):'')+
  (!personal&&allocationSummary?.approvedCount!=null?approvedShares([{...allocationSummary,name:'جميع المستخدمين'}]):'')+
  (rows.some(row=>row.incomplete)?'<p class="notes">تظهر علامة — عندما تكون تفاصيل المبيعات أو الكلفة غير متاحة. يعرض كشف الأرباح المبالغ المثبّتة لهذه الحركات.</p>':'')+
  reportHeading('تفاصيل المبيعات · '+rows.length+' فاتورة')+
  reportTable(['التاريخ','العملية / العميل / الوصل','المبيعات د.ع','الكلفة مع المصاريف','الربح قبل التسوية',...settlementColumns],[12,23,13,13,13,13,13],salesLines,'لا توجد مبيعات ضمن الفترة والاختيارات.')+
  movementDetail(movementRows,settlementColumns);
}

export function profitUsersReport({users,from,to,type='all'}){
 if(!Array.isArray(users)||users.some(user=>!user.period))return '';
 const compare=users.some(user=>user.comparison);
 const earned=users.reduce((sum,user)=>sum+Number(user.period.earned),0);
 const available=users.reduce((sum,user)=>sum+Number(user.period.available),0);
 const settled=users.reduce((sum,user)=>sum+Number(user.period.settled),0);
 const adjustments=users.reduce((sum,user)=>sum+Number(user.period.adjustments||0),0);
 const reconciled=users.some(user=>user.period.externalCount!=null||user.lastExternalReset);
 const headers=['المستخدم',...(compare?['الربح على كلفة الشركة']:[]),'الربح المعتمد للتقسيم','المسوّى',reconciled?'صافي الأثر':'غير المسوّى'];
 const lines=users.map(user=>[
  '<b>'+e(user.name)+'</b><br><small>'+e(user.invoiceCount)+' فاتورة</small>',
  ...(compare?[amount(user.comparison?.companyEarned)]:[]),amount(user.period.earned),amount(user.period.settled),amount(user.period.available)
 ]);
 const metrics=[['الربح المعتمد للتقسيم',earned],[reconciled?'إجمالي المسوّى':'المسوّى من أرباح الفترة',settled],[reconciled?'صافي أثر حركات الفترة':'غير المسوّى من أرباح الفترة',available]];
 if(adjustments)metrics.push([reconciled?'تعديلات الرصيد الأخرى':'أثر التسويات الخارجية على الرصيد',adjustments]);
 const settlementRows=users.map(user=>[
  '<b>'+e(user.name)+'</b>'+(user.lastExternalReset?'<br><small>'+e(externalResetCaption(user.lastExternalReset))+'</small>':''),
  amount(user.period.internalSettled),amount(user.period.externalSettled),amount(user.period.adjustments),'<strong>'+amount(user.remaining)+'</strong>'
 ]);
 const sum=key=>users.reduce((total,user)=>total+user.period[key],0);
 const balances=reconciled?reportHeading('التسويات خلال الفترة والأرصدة الحالية · د.ع')+
  '<p class="notes">يشمل الرصيد الحالي جميع الفترات وأنواع المبيعات. '+resetLedgerNote+'</p>'+
  reportTable(['المستخدم','المسوّى داخليًا','المسوّى خارجيًا','تعديلات أخرى','الرصيد الحالي'],[28,18,18,18,18],settlementRows,'',
   ['المجموع',amount(sum('internalSettled')),amount(sum('externalSettled')),amount(adjustments),amount(users.reduce((total,user)=>total+user.remaining,0))]):'';
 return '<div class="meta"><div>نطاق التقرير: أرباح المستخدمين للفترة</div><div>فترة العمليات: '+periodLabel(from,to)+'</div><div>المبيعات: '+saleLabels[type]+'</div><div>عدد المستخدمين: '+users.length+'</div></div>'+
  balances+
  reportHeading('إجمالي أرباح المستخدمين للفترة · د.ع')+
  metricCards(metrics)+
  saleFilterNote(type)+reportHeading('أرباح كل مستخدم في الفترة · د.ع')+
  reportTable(headers,compare?[28,18,18,18,18]:[34,22,22,22],lines,'لا يوجد مستخدمون ضمن التقرير.')+
  (users.every(user=>user.approvedCount!=null)?approvedShares(users):'');
}
