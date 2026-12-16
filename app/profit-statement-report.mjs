import {priceBasisNote,profitChannels} from './profit-insights.mjs';
import {money,escapeHtml as e,dateKey} from './supplier-utils.mjs';

export function profitStatementRows(rows,total,{snapshot=false}={}){
 return '<h3 class="reportSectionTitle">'+(snapshot?'الحركات المحفوظة وقت طلب التسوية':'حركات الفترة · جميع المبالغ بالدينار العراقي')+'</h3><table data-pdf-paginate><colgroup><col style="width:15%"><col style="width:34%"><col style="width:17%"><col style="width:17%"><col style="width:17%"></colgroup><thead><tr><th>التاريخ</th><th>الحركة / الوصل</th><th>الربح / الأثر د.ع</th><th>المسوّى سابقًا</th><th>غير المسوّى</th></tr></thead><tbody>'+(rows.length?rows.map(r=>'<tr><td>'+e(dateKey(r.date))+'</td><td>'+(r.receiptRestricted?'أثر حسابي':e(r.label)+(r.receiptNo!=null?' #'+e(r.receiptNo):''))+(r.deleted?' · ألغيت الحركة':'')+'</td><td>'+money(r.value)+'</td><td>'+money(r.settled)+'</td><td>'+money(r.available)+'</td></tr>').join(''):'<tr><td colspan="5" class="reportEmpty">لا توجد حركات ضمن الفترة.</td></tr>')+'</tbody></table><p class="notes">'+(snapshot?'الربح المطلوب تسويته وقت الطلب':'غير المسوّى من أرباح الفترة')+': <b>'+money(total)+' د.ع</b>'+(snapshot?' · هذه لقطة محفوظة للطلب، وليست الرصيد الحالي.':'')+'</p>';
}

export function profitStatementDocument(data,from,to){
 const rows=data.rows||[];
 const adjustments=rows.filter(row=>row.kind==='external_adjustment');
 const current=data.period?.earned??rows.reduce((sum,row)=>sum+(row.kind==='external_adjustment'?0:Number(row.value)),0);
 const settled=data.period?.settled??rows.reduce((sum,row)=>sum+Number(row.settled),0);
 const externalDelta=data.period?.adjustments??adjustments.reduce((sum,row)=>sum+Number(row.adjustment.delta),0);
 const available=data.period?.available??data.available;
 const saleLabels={all:'الجملة والمنظومات المغلقة',sale:'بيع الجملة',system:'المنظومات المغلقة'};
 const salesLabel=saleLabels[data.saleType];
 const channels=profitChannels({rows,type:data.saleType}).filter(group=>group.count);
 const invoices=channels.length?'<h3 class="reportSectionTitle">ربح الفواتير حسب نوع البيع</h3><div class="reportSummary">'+channels.map(group=>
  '<div class="reportMetric"><span>'+group.label+' · '+group.count+' فاتورة</span><strong><bdi dir="ltr">'+money(group.customer)+'</bdi> د.ع</strong></div>'
 ).join('')+'</div><p class="notes">'+priceBasisNote+'</p>':'';
 return '<div class="meta"><div>المستخدم: '+e(data.ownerName)+'</div><div>الفترة: '+e(from||'البداية')+' — '+e(to||'اليوم')+'</div><div>العملة: الدينار العراقي · IQD</div><div>عدد الحركات: '+rows.length+'</div>'+(salesLabel?'<div>المبيعات: '+salesLabel+'</div>':'')+'</div>'+
  '<h3 class="reportSectionTitle">الرصيد الحالي · جميع الفترات</h3><div class="reportCurrentBalance"><strong>الرصيد المتبقي بعد التسوية: '+money(data.retainedProfit)+' د.ع</strong><p>يشمل الأرباح والتوزيعات والتسويات الخارجية المسجّلة على المستخدم حتى اليوم.</p></div>'+
  '<h3 class="reportSectionTitle">نتائج الفترة المختارة</h3><div class="reportSummary">'+[[data.period?'ربحك المعتمد للتقسيم خلال الفترة':'ربح الفترة قبل التسويات',current],...(adjustments.length||externalDelta?[['أثر التسويات الخارجية على الرصيد',externalDelta]]:[]),['المسوّى من أرباح الفترة',settled],['غير المسوّى من أرباح الفترة',available]].map(([label,value])=>'<div class="reportMetric"><span>'+label+'</span><strong>'+money(value)+' د.ع</strong></div>').join('')+'</div>'+invoices+profitStatementRows(rows,available);
}
