import {movementLabel,inboundMovementCaption,escapeHtml as e} from './warehouse-utils.mjs';
import {formatMoney,formatWholeDinar} from './money-format.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
const dateFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',year:'numeric'});
const clockFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
export function movementTime(value){
 const instant=new Date(value);
 return !value||Number.isNaN(instant.valueOf())?'—':dateFormat.format(instant)+', '+clockFormat.format(instant);
}
import {materialQuantity,sumMaterialQuantities,materialDifference} from './material-quantity.mjs';
export {materialQuantity,sumMaterialQuantities} from './material-quantity.mjs';
const quantity=materialQuantity;
export function materialSignedQuantity(row){
 const inQty=Number(row.inQty||0),outQty=Number(row.outQty||0);
 if(!Number.isFinite(inQty)||!Number.isFinite(outQty)||inQty<0||outQty<0)return {direction:'none',text:'—',inQty,outQty};
 const direction=inQty>0&&outQty>0?'mixed':inQty>0?'in':outQty>0?'out':'none';
 const text=direction==='mixed'?'+'+quantity(row.inQty)+' / −'+quantity(row.outQty):direction==='in'?'+'+quantity(row.inQty):direction==='out'?'−'+quantity(row.outQty):'0';
 return {direction,text,inQty,outQty};
}
export function materialLastVisibleBalances(rows){
 const last=new Map();
 for(const row of rows){const key=row.warehouseId!=null?'id:'+row.warehouseId:'name:'+String(row.warehouseName||'');last.set(key,{warehouseId:row.warehouseId??null,warehouseName:row.warehouseName||'غير محدد',balance:row.balance??null});}
 return [...last.values()];
}
export function filterMovementProducts(products,query=''){
 const words=normalizeSearch(query).split(/\s+/).filter(Boolean);
 return products.filter(product=>{const text=normalizeSearch([product.name,product.code,product.brand,product.category].join(' '));return words.every(word=>text.includes(word));});
}
export const materialSelectionLabel=product=>[product?.name,product?.brand,product?.category,product?.code].filter(Boolean).join(' · ');
// A finished response is usable only for the exact selected material and
// applied filters. Actor/permission isolation remains part of the caller key.
export function materialReportMatchesSelection(data,selection){
 if(!data||!selection||selection.productId==null||String(selection.productId)===''||data.product?.id==null||String(data.product.id)!==String(selection.productId))return false;
 if(!Array.isArray(data.rows)||!Array.isArray(data.warehouses))return false;
 if((data.from||'')!==(selection.from||'')||(data.to||'')!==(selection.to||'')||data.withPrices!==(selection.withPrices===true))return false;
 if(data.withPrices===true&&data.canShowPrices===false)return false;
 const warehouses=new Set(data.warehouses.map(w=>String(w?.id??'')));
 if(warehouses.has('')||warehouses.size!==data.warehouses.length)return false;
 if(data.rows.some(row=>row?.productId==null||String(row.productId)!==String(selection.productId)||!warehouses.has(String(row.warehouseId))))return false;
 const warehouse=selection.warehouseId==null?'':String(selection.warehouseId);
 return !warehouse||(data.warehouses.length>0&&data.warehouses.every(item=>String(item.id)===warehouse)&&data.rows.every(row=>String(row.warehouseId)===warehouse));
}
// Restricted rows carry only the stock effect, including in local search and print.
function ledgerRow(row){
 if(!String(row.id).startsWith('restricted:'))return row;
 const {id,kind,productId,warehouseId,warehouseName,date,inQty,outQty,balance}=row;
 return {id,kind,productId,warehouseId,warehouseName,date,inQty,outQty,balance};
}
const isCancelledReservation=row=>row.preparationStatus==='cancelled'&&(row.kind==='transfer_reserved'||(row.kind==='transfer_out'&&!row.preparedAt));
const isReservationRow=row=>row.kind==='transfer_reserved'||row.kind==='transfer_cancelled'||isCancelledReservation(row);
export function materialMovementPresentation(source){
 const row=ledgerRow(source);
 const kind=row.kind,cancelledReservation=isCancelledReservation(row),isReservation=isReservationRow(row);
 const label=cancelledReservation?'حجز نقل ملغى':{purchase:'شراء مواد',sale:'بيع جملة',system:'بيع منظومة',transfer_reserved:'حجز للنقل',transfer_cancelled:'إلغاء حجز النقل',transfer_out:'نقل صادر',transfer_in:'نقل وارد',transfer_return_in:'عكس نقل · إعادة للمصدر',transfer_return_out:'عكس نقل · سحب من الوجهة',stock_adjustment:'تسوية رصيد مخزني'}[kind]||movementLabel[kind]||kind||'حركة مخزنية';
 const partyLabel=kind==='purchase'?'المورّد':['sale','system','replacement_in','replacement_out'].includes(kind)?'العميل':['transfer_reserved','transfer_out','transfer_cancelled'].includes(kind)?'إلى مخزن':kind==='transfer_in'?'من مخزن':'الطرف';
 const preparationApplicable=['sale','system','transfer_reserved','transfer_cancelled','transfer_out','transfer_in','transfer_return_in','transfer_return_out'].includes(kind);
 const preparationLabel=preparationApplicable?({awaiting_receipt:'بانتظار استلام الوجهة',ready:'تم التجهيز',posted:'تم النقل',prepared:'تم التجهيز',pending:'بانتظار التجهيز',cancelled:'أُلغي النقل',reversed:'تم عكس النقل'}[row.preparationStatus]||(row.preparedAt?'تم تسجيل التجهيز':'لم يُسجّل تجهيز')):null;
 const stockNote=kind==='replacement_in'?'أُضيفت المادة الأصلية إلى الرصيد المتاح بعد تأكيد استلامها.':
  kind==='replacement_out'?'خُصمت المادة البديلة عند تسليمها للزبون.':cancelledReservation?(row.preparedAt?'أُلغي الطلب قبل الاستلام ورجعت الكمية إلى المتاح في مخزن المصدر.':'حجز سابق أُلغي دون تجهيز؛ إعادة الكمية مثبتة بحركة إلغاء الحجز.'):kind==='transfer_reserved'?(row.preparationStatus==='awaiting_receipt'?'الكميات محجوزة في المصدر بانتظار تأكيد استلام الوجهة.':'كمية محجوزة للنقل؛ تقلّل المتاح ولم تُجهّز بعد.'):kind==='transfer_cancelled'?'إلغاء الحجز يعيد الكمية إلى المتاح.':kind==='transfer_out'?'خصم المصدر مثبت بتاريخ طلب النقل؛ وقت التجهيز موضح بصورة مستقلة.':['sale','system'].includes(kind)?'خصم البيع من المتاح يُثبت عند تسجيل الفاتورة؛ التجهيز حالة مستقلة.':'';
 return {label,partyLabel,party:row.party||(String(row.id).startsWith('restricted:')?'بيانات محجوبة':'غير مسجل'),receiving:inboundMovementCaption(row),preparerLabel:preparationApplicable?'مسؤول تجهيز المخزن':null,preparationApplicable,preparationLabel,isReservation,stockNote};
}
export function materialVisibleTotals(rows){
 return {in:sumMaterialQuantities(rows.map(row=>row.inQty)),out:sumMaterialQuantities(rows.map(row=>row.outQty)),count:rows.length,reservedOut:sumMaterialQuantities(rows.filter(isReservationRow).map(row=>row.outQty)),reservationReleased:sumMaterialQuantities(rows.filter(row=>row.kind==='transfer_cancelled').map(row=>row.inQty))};
}
export const ledgerTypes=[
 ['all','كل الحركات'],['purchase','المشتريات'],['sale','بيع الجملة'],['system','بيع المنظومات'],
 ['reservation','الحجز وإلغاؤه'],['transfer','النقل وعكسه'],['stock_adjustment','تسويات الجرد'],['replacement','الاستبدال']
];
export function materialMovementGroup(row){
 if(row.kind==='replacement_out'||row.kind==='replacement_in')return 'replacement';
 if(isReservationRow(row))return 'reservation';
 return row.kind?.startsWith('transfer_')?'transfer':row.kind;
}
export function filterMaterialRows(rows,direction='all',query='',type='all'){
 const words=normalizeSearch(query).replace(/#\s+(?=\d)/g,'#').split(/\s+/).filter(Boolean);
 return rows.map(ledgerRow).filter(r=>{
  if(direction==='in'&&!(Number(r.inQty)>0)||direction==='out'&&!(Number(r.outQty)>0))return false;
  if(type!=='all'&&materialMovementGroup(r)!==type)return false;
  if(!words.length)return true;
  const view=materialMovementPresentation(r);
  const text=normalizeSearch([r.party,r.receiptNo,r.note,r.warehouseName,r.createdByName,r.preparedByName,r.executedByName,view.receiving,view.preparationLabel,movementLabel[r.kind],view.label].join(' '));
  return words.every(w=>/^#\d+$/.test(w)?normalizeSearch(r.receiptNo)===w.slice(1):text.includes(w));
 });
}
export function materialPrice(row){
 const p=ledgerRow(row).pricing;
 if(!p||!['system_total','transfer_cost','purchase','sale'].includes(p.kind))return {label:'لا يوجد سعر متاح لهذا المستند',unit:'—',total:'—'};
 if(p.kind==='system_total')return {label:'سعر المنظومة إجمالي؛ سعر المادة غير موزّع',unit:'—',total:'—'};
 const display=p.kind==='transfer_cost'?formatWholeDinar:formatMoney;
 return {label:p.kind==='transfer_cost'?'كلفة نقل مثبتة':p.kind==='purchase'?'سعر شراء مثبت':'سعر بيع مثبت',unit:p.unitPrice==null?'—':display(p.unitPrice)+' د.ع',total:p.lineTotal==null?'—':display(p.lineTotal)+' د.ع'};
}
export const materialReportPeriod=(from,to)=>{const date=value=>value?value.split('-').reverse().join('/'):'البداية';return from||to?date(from)+' — '+(to?date(to):'اليوم'):'جميع الفترات';};
const noteParts=value=>{const chars=Array.from(String(value||''));return Array.from({length:Math.ceil(chars.length/260)},(_,i)=>chars.slice(i*260,(i+1)*260).join(''));};
export function materialMovementDocument(data,source,{direction='all',query='',type='all',newest=false}={}){
 if(!data)return '';
 const rows=source.map(ledgerRow);
 // Always compute the last balance in the database's chronological order.
 const ordered=newest?[...rows].reverse():rows;
 const p=data.product,priced=data.withPrices===true,totals=materialVisibleTotals(rows),warehouses=data.warehouses||[],columns=priced?[14,15,10,13,24,9,15]:[16,18,12,28,10,16],lastBalances=materialLastVisibleBalances(rows);
 const number=value=>'<bdi>'+quantity(value)+'</bdi>';
 const css='<style>.materialLedgerReport{color:#18384b}.materialLedgerReport .mlReportHeading{border-inline-start:3px solid #18876e;background:#edf5f7;padding:7px 10px;margin:0 0 6px}.materialLedgerReport .mlReportHeading h2{font-size:16px;line-height:1.4;margin:0 0 3px;overflow-wrap:anywhere;color:#123e50}.materialLedgerReport .mlReportHeading p{font-size:10px;margin:0}.materialLedgerReport .mlReportMeta{font-size:10px;line-height:1.6;margin:5px 0 8px}.materialLedgerReport .mlReportMeta span{display:inline-block;margin-inline-end:12px}.materialLedgerReport table{table-layout:fixed;width:100%;font-size:10px;border:1px solid #9aafbd!important;margin:7px 0}.materialLedgerReport th{font-size:10px;padding:6px 3px;background:#e2edf4!important;color:#173b4f!important;font-weight:800!important;border:1px solid #acbcc7!important;line-height:1.5}.materialLedgerReport td{font-size:10px;line-height:1.55;padding:4px 3px;overflow-wrap:anywhere;border:1px solid #c2ced6!important;vertical-align:middle}.materialLedgerReport bdi{font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}.materialLedgerReport .mlReportMain td{font-size:10px}.materialLedgerReport .mlReportMain td small{display:block;font-size:9px;color:#526d7b;line-height:1.4}.materialLedgerReport .mlReportParty{text-align:start}.materialLedgerReport .mlReportDate{white-space:nowrap}.materialLedgerReport h3{font-size:12px;margin:11px 0 5px;color:#123e50}.materialLedgerReport p{font-size:10px;line-height:1.6}.materialLedgerReport .mlReportScope{padding:5px 7px;background:#edf6f3;border-inline-start:3px solid #16866b;margin:5px 0}.materialLedgerReport .mlReportIn,.materialLedgerReport .mlReportIn bdi{color:#086a50!important;font-weight:700!important}.materialLedgerReport .mlReportOut,.materialLedgerReport .mlReportOut bdi{color:#aa3538!important;font-weight:700!important}.materialLedgerReport .mlReportBalance{background:#dceef6!important;font-weight:800!important;color:#123e50!important}.materialLedgerReport .mlSignedQuantity{font-weight:800!important;overflow-wrap:anywhere}.materialLedgerReport .mlReportNote{white-space:pre-wrap;text-align:start;font-size:10px;color:#304e5e!important}.materialLedgerReport .mlReportReservation{color:#78520a!important}.materialLedgerReport tfoot td{background:#e9f4f0!important;border-top:2px solid #21846c!important;font-weight:800!important}.materialLedgerReport tfoot span{display:inline-block;margin-inline:10px}.materialLedgerReport tr:nth-child(even) td:not(.mlReportBalance){background:#f8fafb}.materialLedgerReport .mlReportCurrent{background:#e6f4ed!important}.materialLedgerReport .mlLastBalances{font-size:10px;padding:6px 8px;background:#edf5fb;border:1px solid #c2d6e3}.materialLedgerReport .mlLastBalances span{display:inline-block;margin-inline-end:14px;line-height:1.8}.materialLedgerReport .mlDetailReference{font-size:9px;line-height:1.6}.materialLedgerReport .mlDetailsTitle{margin-top:15px}.materialLedgerReport .mlDetailField{display:inline;line-height:1.7}.materialLedgerReport .mlDetailField+.mlDetailField:before{content:" · ";color:#7c919b}</style>';
 const heading='<div class="mlReportHeading"><h2>'+e(p.name)+'</h2><p><b>النوع:</b> '+e(p.category||'غير محدد')+' · <b>البراند:</b> '+e(p.brand||'غير محدد')+' · <b>الكود:</b> '+e(p.code||'—')+'</p></div>';
 const meta='<div class="mlReportMeta"><span>بتوقيت بغداد · '+(newest?'الأحدث أولاً':'الأقدم أولاً')+'</span><span><b>الفترة:</b> '+e(materialReportPeriod(data.from,data.to))+'</span><span>'+(priced?'بالأسعار المثبتة · دينار عراقي IQD':'بدون أسعار')+'</span><span><b>المخازن:</b> '+e(warehouses.map(w=>w.name).join(' · '))+'</span><span><b>المعروض:</b> '+e({all:'جميع الاتجاهات',in:'دخول فقط',out:'خروج فقط'}[direction]||'جميع الاتجاهات')+(type!=='all'?' · '+e(ledgerTypes.find(([key])=>type===key)?.[1]||''):'')+(query?' · البحث: '+e(query):'')+' · '+quantity(rows.length)+' حركة</span></div>';
 const bodyRows=ordered.map(row=>{
  const price=priced?materialPrice(row):null,view=materialMovementPresentation(row),signed=materialSignedQuantity(row),[day,time]=movementTime(row.date).split(', ');
  return '<tr data-movement-id="'+e(row.id)+'"><td class="mlReportDate"><bdi>'+e(day)+'</bdi><small><bdi>'+e(time)+'</bdi></small></td><td><b'+(view.isReservation?' class="mlReportReservation"':'')+'>'+e(view.label)+'</b></td><td class="mlSignedQuantity '+(signed.direction==='in'?'mlReportIn':signed.direction==='out'?'mlReportOut':'')+'"><bdi>'+e(signed.text)+'</bdi></td>'+(price?'<td>'+e(price.unit)+'</td>':'')+'<td class="mlReportParty"><b>'+e(view.partyLabel)+': '+e(view.party)+'</b><small>'+e(row.warehouseName||'غير محدد')+'</small></td><td><bdi>'+e(row.receiptNo??'—')+'</bdi></td><td class="mlReportBalance">'+number(row.balance)+'</td></tr>';
 }).join('');
 const movements='<table class="mlReportMain" data-pdf-paginate data-pdf-keep-footer-with-row><colgroup>'+columns.map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup><thead><tr><th>التاريخ</th><th>نوع الحركة</th><th>الكمية + / −</th>'+(priced?'<th>سعر الوحدة د.ع</th>':'')+'<th>المورّد / العميل · المخزن</th><th>رقم الوصل</th><th>الرصيد بعد الحركة</th></tr></thead><tbody>'+bodyRows+(!rows.length?'<tr><td colspan="'+columns.length+'">لا توجد حركة مطابقة للفترة والبحث.</td></tr>':'')+'</tbody><tfoot><tr><td colspan="'+columns.length+'">مجاميع الحركات الظاهرة <span class="mlReportIn">إجمالي الداخل: '+number(totals.in)+'</span><span class="mlReportOut">إجمالي الخارج: '+number(totals.out)+'</span><span>صافي الحركة: '+number(materialDifference(totals.in,totals.out))+'</span></td></tr></tfoot></table>';
 const last='<div class="mlLastBalances"><b>الرصيد بعد آخر حركة ظاهرة:</b> '+(lastBalances.length?lastBalances.map(w=>'<span data-last-warehouse="'+e(w.warehouseId??w.warehouseName)+'">'+e(w.warehouseName)+' '+number(w.balance)+'</span>').join(''):'لا توجد حركة ظاهرة؛ لا يُستنتج رصيد من مجاميع الدخول والخروج.')+'</div>';
 const summary='<h3>ملخص المخازن خلال الفترة · قبل البحث والاتجاه</h3><p>أرصدة أول وآخر حركة مسموحة ضمن الفترة، وليست رصيد بداية ونهاية التاريخ عند وجود حركات غير ظاهرة. المتاح حاليًا رصيد مستقل عن تاريخ نهاية الكشف.</p><table data-pdf-paginate class="mlReportWarehouseSummary"><colgroup>'+[24,16,12,12,16,20].map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup><thead><tr><th>المخزن</th><th>قبل أول حركة بالفترة</th><th>دخول الفترة</th><th>خروج الفترة</th><th>بعد آخر حركة بالفترة</th><th>المتاح حاليًا</th></tr></thead><tbody>'+warehouses.map(w=>'<tr><td>'+e(w.name)+'</td><td>'+number(w.beforeFirst)+'</td><td class="mlReportIn">'+number(w.inQty)+'</td><td class="mlReportOut">'+number(w.outQty)+'</td><td class="mlReportBalance">'+number(w.afterLast)+'</td><td class="mlReportCurrent">'+number(w.currentQty)+'</td></tr>').join('')+'</tbody></table>';
 const detailRows=ordered.map(row=>{
  const view=materialMovementPresentation(row),price=priced?materialPrice(row):null,fields=[];
  if(row.createdByName)fields.push('المستخدم: '+row.createdByName);
  if(view.receiving)fields.push(view.receiving);
  else if(row.executedByName&&row.executedByName!==row.createdByName)fields.push('منفّذ الحركة: '+row.executedByName);
  if(view.preparationApplicable){
   if(row.preparedByName)fields.push(view.preparerLabel+': '+row.preparedByName);
   if(row.preparationStatus)fields.push('حالة التجهيز: '+view.preparationLabel);
   if(row.preparedAt)fields.push('وقت التجهيز: '+movementTime(row.preparedAt));
  }
  if(price){fields.push(price.label);if(price.total!=='—')fields.push('مبلغ الفقرة: '+price.total);}
  const notes=noteParts(row.note),reference='<b>وصل #'+e(row.receiptNo??'—')+'</b><br>'+e(view.label)+'<br>'+e(row.warehouseName||'غير محدد')+'<br>'+e(movementTime(row.date));
  return (fields.length?'<tr data-detail-for="'+e(row.id)+'"><td class="mlDetailReference">'+reference+'</td><td class="mlReportNote">'+fields.map(field=>'<span class="mlDetailField">'+e(field)+'</span>').join('')+'</td></tr>':'')+notes.map((note,index)=>'<tr data-note-for="'+e(row.id)+'"><td class="mlDetailReference">'+(index?'تكملة البيان<br>':'البيان<br>')+reference+'</td><td class="mlReportNote">'+e(note)+'</td></tr>').join('');
 }).join('');
 const appendix=detailRows?'<h3 class="mlDetailsTitle">ملحق تفاصيل الحركات</h3><p>المستخدم ومسؤول التجهيز والبيان الكامل، بحسب البيانات المثبتة لكل وصل.</p><table class="mlReportDetails" data-pdf-paginate><colgroup><col style="width:26%"><col style="width:74%"></colgroup><thead><tr><th>مرجع الحركة</th><th>التفاصيل والبيان</th></tr></thead><tbody>'+detailRows+'</tbody></table>':'';
 const reservationSummary=totals.reservedOut||totals.reservationReleased?'<p>من ضمن المجاميع الظاهرة: حجز ضمن الخروج '+number(totals.reservedOut)+' · استعادة المتاح بإلغاء الحجز '+number(totals.reservationReleased)+'. هذه كميات تاريخية ظاهرة، وليست رصيد الحجوزات الحالي.</p>':'';
 const legend='<p>+ زيادة المتاح · − تخفيض المتاح. الرصيد بعد كل حركة هو القيمة المثبتة لمخزنها، ولا يعاد احتسابه عند البحث أو التصفية. لكل مخزن رصيد مستقل.</p><p>الحجز يقلّل المتاح من المصدر وإلغاؤه يعيده. يظهر دخول المخزن الرئيسي عند تأكيد الاستلام أو تسجيل دخول مباشر. البيع يخصم المتاح عند تسجيل الفاتورة بصورة مستقلة عن التجهيز.</p>';
 return css+'<section class="materialLedgerReport">'+heading+meta+movements+last+legend+(data.scope==='own'?'<p class="mlReportScope">يعرض الكشف وصولاتك المسموحة فقط؛ الرصيد المخزني قد يتأثر بحركات مستخدمين آخرين لا تظهر تفاصيلها.</p>':'')+summary+reservationSummary+appendix+'</section>';
}
