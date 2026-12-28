import {escapeHtml as e} from './warehouse-utils.mjs';
import {invoiceLines,warrantyCaption} from './replacement-invoice.mjs';
import {baghdadDayKey} from './baghdad-day.mjs';
import {paperStyle} from './replacement-paper.mjs';
import {replacementDate as date,numberText as num,iqDinar,differenceLabel,replacementStages,replacementKind,monthLabel,monthlyBreakdown} from './replacement-utils.mjs';

const material=p=>'<bdi>'+e(p.name)+'</bdi><br><small>'+e([p.brand,p.category,p.code].filter(Boolean).join(' · '))+'</small>';
const invoice=row=>replacementKind(row.kind)+' <bdi>#'+num(row.receiptNo)+'</bdi>';
const price=n=>n==null?'':differenceLabel(n)+(n?' · <bdi>'+iqDinar(n)+'</bdi>':'');
const fields=values=>'<div class="paperFacts">'+values.map(([label,text])=>'<div><span>'+label+'</span><strong>'+text+'</strong></div>').join('')+'</div>';
const table=(head,rows,caption,style='')=>'<table class="'+style+'"><caption>'+caption+'</caption><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
 rows.map(row=>'<tr>'+row.map(value=>'<td>'+value+'</td>').join('')+'</tr>'+
   (row.note?'<tr><td class="paperEventNote" colspan="'+head.length+'">'+e(row.note)+'</td></tr>':'')).join('')+'</tbody></table>';
const stamp=value=>'<bdi dir="ltr">'+date(value)+'</bdi>';
const paper=body=>'<section class="replacementPaper" data-pdf-flow>'+body+'</section>';

export function replacementSlip(a4,r){
 const facts=[['الزبون',e(r.customer)],['فاتورة البيع',invoice(r)],['مخزن التسليم والإرجاع',e(r.warehouse)],['صاحب الطلب',e(r.requestedBy)]];
 const events=[['إنشاء الطلب',e(r.requestedBy),stamp(r.requestedAt),num(r.qty)]];
 if(r.dispatchedAt)events.push(['تسليم البديل',e(r.dispatchedBy),stamp(r.dispatchedAt),num(r.qty)]);
 for(const b of r.returns)events.push(['استلام '+e(b.product||'المادة')+(b.note?'<br><small>'+e(b.note)+'</small>':''),e(b.by),stamp(b.at),num(b.qty)]);
 if(r.cancelledAt)events.push(['إلغاء الطلب<br>'+e(r.cancellationReason),e(r.cancelledBy),stamp(r.cancelledAt),'—']);
 const difference=r.difference==null||r.cancelledAt?'':'<div class="paperHighlight"><div>فرق السعر الإجمالي'+
  (r.difference?'<small>'+(r.movementNo?'قيد الحساب <bdi>#'+num(r.movementNo)+'</bdi> · دون حركة نقدية':'يُسجّل عند تسليم البديل')+'</small>':'')+
  '</div><strong>'+price(r.difference)+'</strong></div>';
 const body=fields(facts)+
  table(['ت','المادة الأصلية','المادة البديلة','العدد','الضمان والتسلسل'],invoiceLines(r).map((line,i)=>[
   num(i+1),material(line.original),material(line.substitute),
   num(line.qty)+(r.dispatchedAt?'<br><small>المستلم '+num(line.returned??0)+'</small>':''),
   e(warrantyCaption(line.coverage,baghdadDayKey(new Date(r.requestedAt))).text)+
    (line.originalSerial?'<br><small>الأصلية · </small><bdi>'+e(line.originalSerial)+'</bdi>':'')+
    (line.substituteSerial?'<br><small>البديل · </small><bdi>'+e(line.substituteSerial)+'</bdi>':'')
  ]),'فقرات الاستبدال · ضمان المادة في تاريخ الطلب','paperItems')+
  '<div class="paperReason"><b>سبب الاستبدال</b>'+e(r.reason)+'</div>'+difference+
  table(['المرحلة','المسؤول','التاريخ والوقت','العدد'],events,'سجلّ التنفيذ · توقيت بغداد')+
  (r.cancelledAt?'':'<div class="paperSign"><div>توقيع مسؤول المخزن</div><div>توقيع المستلم</div></div>');
 return a4('فاتورة استبدال #'+num(r.id),paper(body),
  r.dispatchedAt?'المستلم '+num(r.returned)+' من '+num(r.qty)+' · المتبقي '+num(r.qty-r.returned):replacementStages[r.status],
  replacementStages[r.status]+' · '+date(r.requestedAt,false),{styles:paperStyle,caption:r.dispatchedAt?'استلام المواد الراجعة':'حالة الطلب'});
}

export function replacementReport(a4,data,scope){
 const hasAmounts=data.charged!=null;
 const summary=[['بدائل مسلّمة',num(data.dispatched)],['مواد مستلمة',num(data.received)],
  ['بانتظار الإرجاع في بداية الشهر',num(data.opening)],['بانتظار الإرجاع في نهاية الفترة',num(data.waiting)]];
 if(hasAmounts)summary.push(['فروق على الزبائن',iqDinar(data.charged)],['فروق لصالح الزبائن',iqDinar(data.credited)]);
 const {staff,materials}=monthlyBreakdown(data.events);
 const rows=data.events.map(row=>{
  const out=row.event==='dispatch';
  const cells=[
   '<bdi>#'+num(row.id)+'</bdi> · <b>'+(out?'تسليم بديل':'استلام راجع')+'</b><br>'+stamp(row.date)+'<br>'+e(row.warehouse)+'<br>'+e(row.actor),
   invoice(row)+'<br>'+e(row.customer)+'<br><small>صاحب الطلب · '+e(row.requester)+'</small>',
   material(out?row.substitute:row.original),num(row.qty),...(hasAmounts?[price(row.difference)||'—']:[])];
  if(row.reason)cells.note='سبب الاستبدال · '+row.reason;
  return cells;
 });
 const totals=(label,title,items,format)=>table([label,'بدائل مسلّمة','مواد مستلمة'],
  items.map(x=>[format(x),num(x.dispatched),num(x.received)]),title,'paperSummary');
 const body=fields(summary)+
  '<div class="paperHighlight"><b>طلبات جديدة · '+num(data.requested)+'</b><b>مجهّزة · '+num(data.dispatchedRequests)+'</b><b>ملغاة · '+num(data.cancelled)+'</b></div>'+
  '<p>البدائل المسلّمة · جملة '+num(data.sale)+' · مفرد '+num(data.system)+'</p>'+
  (rows.length?totals('المادة','الكميات حسب المادة',materials,material)+totals('صاحب الطلب','الكميات حسب صاحب الطلب',staff,x=>e(x.name))+
   table(['الحركة والمخزن والمسؤول','الفاتورة والزبون','المادة','العدد',...(hasAmounts?['فرق السعر']:[])],rows,'تفاصيل الحركات','paperEvents'):
   '<p>لا توجد عمليات تسليم أو استلام خلال هذا الشهر.</p>');
 return a4('تقرير استبدال المواد',paper(body),num(data.waiting)+' قطعة',
  monthLabel(data.month)+' · '+e(scope)+' · توقيت بغداد',{styles:paperStyle,caption:'بانتظار الإرجاع حتى نهاية الفترة'});
}
