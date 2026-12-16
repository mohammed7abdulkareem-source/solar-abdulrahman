import {priceBasisNote,profitChannels,isExternalReset,externalResetCaption,periodSettlementLines,resetLedgerNote,settlementFilterNote} from './profit-insights.mjs';
import {money,escapeHtml as e,dateKey} from './supplier-utils.mjs';

// The period is a signed movement total. Only retainedProfit represents today's
// balance. Never allocate a reset to individual invoices or rewrite a snapshot.
export function profitStatementSummary(data){
 const period=data.period,rows=data.rows||[];
 if(period?.externalCount!=null){
  return {...period,lastExternalReset:data.lastExternalReset,hasReset:!!data.lastExternalReset||period.externalCount>0};
 }
 // Older overview responses contain the original ledger only. In older period
 // responses the reset delta is included in adjustments, not in settled.
 let earned=0,internalSettled=0,externalSettled=0,externalCount=0,adjustments=0;
 let lastExternalReset=data.lastExternalReset;
 for(const row of rows){
  internalSettled+=Number(row.settled??0);
  if(row.kind!=='external_adjustment'){earned+=Number(row.value);continue;}
  const delta=Number(row.adjustment?.delta??row.value);
  if(!isExternalReset(row)){adjustments+=delta;continue;}
  externalCount++;
  externalSettled-=delta;
  const at=row.adjustment.createdAt||row.date;
  if(!lastExternalReset||Date.parse(at)>Date.parse(lastExternalReset.at))lastExternalReset={at,before:row.adjustment.before,after:0};
 }
 internalSettled=Number(period?.settled??internalSettled);
 if(period?.adjustments!=null)adjustments=Number(period.adjustments)+externalSettled;
 return {earned:period?.earned??earned,internalSettled,externalSettled,externalCount,settled:internalSettled+externalSettled,
  adjustments,available:period?.available??data.available,lastExternalReset,hasReset:!!lastExternalReset||externalCount>0};
}

function statementRow(row){
 const label=row.receiptRestricted?'أثر حسابي':isExternalReset(row)?'تسوية خارجية · تصفير الرصيد':
  row.kind==='external_adjustment'?'تعديل رصيد خارجي':e(row.label)+(row.receiptNo!=null?' #'+e(row.receiptNo):'');
 return '<tr><td>'+e(dateKey(row.date))+'</td><td>'+label+(row.deleted?' · ألغيت الحركة':'')+'</td><td>'+money(row.value)+'</td><td>'+money(row.settled)+'</td><td>'+money(row.available)+'</td></tr>';
}

export function profitStatementRows(rows,total,{snapshot=false,hasReset=rows.some(isExternalReset)}={}){
 const heading=snapshot?'الحركات المحفوظة وقت طلب التسوية':'حركات الفترة · جميع المبالغ بالدينار العراقي';
 const title=snapshot?'الربح المطلوب تسويته وقت الطلب':hasReset?'صافي أثر حركات الفترة':'غير المسوّى من أرباح الفترة';
 const note=snapshot?' · هذه لقطة محفوظة للطلب، وليست الرصيد الحالي.':hasReset?' · '+resetLedgerNote:'';
 return '<h3 class="reportSectionTitle">'+heading+'</h3><table data-pdf-paginate><colgroup><col style="width:15%"><col style="width:34%"><col style="width:17%"><col style="width:17%"><col style="width:17%"></colgroup>'+
  '<thead><tr><th>التاريخ</th><th>الحركة / الوصل</th><th>الربح / الأثر د.ع</th><th>'+(hasReset?'المسوّى داخلياً':'المسوّى سابقًا')+'</th><th>'+(snapshot?'صافي الأثر وقت الطلب':hasReset?'صافي الأثر':'غير المسوّى')+'</th></tr></thead><tbody>'+
  (rows.length?rows.map(statementRow).join(''):'<tr><td colspan="5" class="reportEmpty">لا توجد حركات ضمن الفترة.</td></tr>')+
  '</tbody></table><p class="notes">'+title+': <b>'+money(total)+' د.ع</b>'+note+'</p>';
}

export function profitStatementDocument(data,from,to){
 const rows=data.rows||[];
 const summary=profitStatementSummary(data);
 const {earned,settled,adjustments,available,lastExternalReset,hasReset}=summary;
 const metrics=[
  [data.period&&data.saleType?'ربحك المعتمد للتقسيم خلال الفترة':'ربح الفترة قبل التسويات',earned],
  ...(hasReset||data.period?.externalCount!=null?periodSettlementLines(summary):[
   ['المسوّى من أرباح الفترة',settled],
   ...(adjustments?[['أثر التسويات الخارجية على الرصيد',adjustments]]:[]),
   ['غير المسوّى من أرباح الفترة',available]
  ])
 ];
 const resetNote=lastExternalReset?'<p>'+e(externalResetCaption(lastExternalReset))+
  (lastExternalReset.before!=null?' · الرصيد قبل التسوية <bdi dir="ltr">'+money(lastExternalReset.before)+'</bdi> د.ع':'')+' · الرصيد بعدها 0 د.ع</p>':'';
 const saleLabels={all:'الجملة والمنظومات المغلقة',sale:'بيع الجملة',system:'المنظومات المغلقة'};
 const salesLabel=saleLabels[data.saleType];
 const channels=profitChannels({rows,type:data.saleType}).filter(group=>group.count);
 const invoices=channels.length?'<h3 class="reportSectionTitle">ربح الفواتير حسب نوع البيع</h3><div class="reportSummary">'+channels.map(group=>
  '<div class="reportMetric"><span>'+group.label+' · '+group.count+' فاتورة</span><strong><bdi dir="ltr">'+money(group.customer)+'</bdi> د.ع</strong></div>'
 ).join('')+'</div><p class="notes">'+priceBasisNote+'</p>':'';
 return '<div class="meta"><div>المستخدم: '+e(data.ownerName)+'</div><div>الفترة: '+e(from||'البداية')+' — '+e(to||'اليوم')+'</div><div>العملة: الدينار العراقي · IQD</div><div>عدد الحركات: '+rows.length+'</div>'+(salesLabel?'<div>المبيعات: '+salesLabel+'</div>':'')+'</div>'+
  '<h3 class="reportSectionTitle">الرصيد الحالي · جميع الفترات</h3><div class="reportCurrentBalance"><strong>الرصيد المتبقي بعد التسوية: '+money(data.retainedProfit)+' د.ع</strong>'+resetNote+'<p>يشمل الأرباح والتوزيعات والتسويات الخارجية المسجّلة على المستخدم حتى اليوم.</p></div>'+
  (hasReset&&salesLabel&&data.saleType!=='all'?'<p class="notes">'+settlementFilterNote+'</p>':'')+
  '<h3 class="reportSectionTitle">نتائج الفترة المختارة</h3><div class="reportSummary">'+metrics.map(([label,value])=>'<div class="reportMetric"><span>'+label+'</span><strong>'+money(value)+' د.ع</strong></div>').join('')+'</div>'+invoices+profitStatementRows(rows,available,{hasReset});
}
