import {wholesaleListLabel} from './price-lists.mjs';
import {resetLedgerNote} from './profit-insights.mjs';
import {materialQuantity} from './material-quantity.mjs';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {money,dateKey,escapeHtml as e} from './supplier-utils.mjs';

// The saved profit remains authoritative. These labels describe who bore the
// expense; they do not apply a second deduction to the accounting movement.
export function profitInvoiceExpense(breakdown){
 if(breakdown.kind!=='sale'||typeof breakdown.invoiceExpensesOnCustomer!=='boolean')return {label:'مصاريف الفاتورة',amount:breakdown.invoiceExpenses};
 return breakdown.invoiceExpensesOnCustomer
  ?{label:'مصاريف الفاتورة على الزبون',amount:breakdown.customerInvoiceExpenses??breakdown.invoiceExpenses}
  :{label:'مصاريف الفاتورة على الشركة',amount:breakdown.companyInvoiceExpenses??breakdown.invoiceExpenses};
}
export function profitMaterialLabels(breakdown){
 const prescribed=breakdown.personalBasis||breakdown.costHidden;
 let note;
 if(breakdown.costHidden)note='تظهر أسعار المواد المتاحة لك كما ثُبّتت في الوصل.';
 else if(breakdown.personalBasis)note='يُحتسب ربح المستخدم بعد طرح أسعار مواد الوصل المقرّرة والمصاريف المعتمدة.';
 else if(breakdown.kind==='system')note='سعر المنظومة إجمالي متفق عليه. يُحتسب الربح بعد طرح كلفة المواد والمصاريف المعتمدة.';
 else note='ربح الفقرة = مبلغ بيع الفقرة − كلفتها المحفوظة وقت البيع.';
 if(breakdown.kind==='sale'&&breakdown.invoiceExpensesOnCustomer&&Number(breakdown.customerInvoiceExpenses)>0)
  note+=' تُضاف المصاريف إلى حساب الزبون دون أن تُخصم من الربح.';
 if(breakdown.kind==='system'&&prescribed)
  note+=' يُعتمد سعر المفرد للمنظومات الجديدة عند تفعيله. تحفظ كل فاتورة أسعارها الأصلية.';
 if(breakdown.kind==='sale'){
  if(breakdown.wholesaleTier)note+=' قائمة البيع المعتمدة «'+wholesaleListLabel(breakdown.wholesaleTier)+'».';
  if(prescribed)note+=' يُعتمد سعر الجملة المقرّر لهذه الفاتورة وقت البيع، أو الكلفة الحالية عند غياب السعر المفعّل.';
 }
 if(!breakdown.costHidden&&breakdown.items?.some(item=>Number.isFinite(item.unitCost)&&!Number.isInteger(item.unitCost)))
  note+=' تُعرض الكلفة لأقرب دينار، ويُحتسب الإجمالي والربح من الكلفة الدقيقة.';
 return {unit:prescribed?'سعر المادة المقرّر':'الكلفة / وحدة',line:prescribed?'مجموع سعر الفقرة':'كلفة الفقرة',note};
}
export function formatProfitFigure(key,value,format=money){
 return key==='materials'||key==='totalCost'?formatMaterialUnitPrice(value):format(value);
}
export function receiptProfitFigures(b,{provisional=false,showInvoiceExpenses=false}={}){
 const system=b.kind==='system',invoiceExpense=profitInvoiceExpense(b);
 const companyExpense=Number(b.companyInvoiceExpenses??(b.invoiceExpensesOnCustomer===true?0:b.invoiceExpenses)??0);
 const installation=Number(b.installationExpenses??0),gross=Number(b.grossProfit);
 const other=Math.round((Number(b.netProfit)-gross+companyExpense+installation)*100)/100;
 return [
  ['sale',system?'سعر بيع المنظومة':'مبلغ بيع المواد',b.sales],
  ...(b.costHidden?[]:[
   ['materials',b.personalBasis?'مجموع أسعار المواد المقرّرة عند البيع':'كلفة المواد عند البيع',b.materialsCost],
   ['gross','مجمل الربح قبل المصاريف',gross],
  ]),
  ...(showInvoiceExpenses||Number(invoiceExpense.amount)?[['invoice',invoiceExpense.label,invoiceExpense.amount]]:[]),
  ...(!b.costHidden&&system&&(showInvoiceExpenses||companyExpense)?[['beforeInstallation','الربح قبل مصاريف التنصيب',gross-companyExpense]]:[]),
  ...(system||installation?[['installation','مصاريف التنصيب المعتمدة',installation]]:[]),
  ...(!b.costHidden&&Math.abs(other)>=.005?[['adjustment','تعديلات ربح أخرى',other]]:[]),
  ['net',provisional?'صافي الربح غير النهائي':'صافي الربح',b.netProfit],
 ];
}
export function pendingProfitFigures(row){
 const figures=receiptProfitFigures({kind:'system',sales:row.total,materialsCost:row.materialCost,personalBasis:row.personalBasis,costHidden:row.costHidden,
  grossProfit:Number(row.total)-Number(row.materialCost),invoiceExpenses:row.invoiceExpenses,
  installationExpenses:row.approvedExpenses,netProfit:row.receiptProvisionalProfit??row.provisionalProfit},{provisional:true});
 if(row.profitAttributedElsewhere)figures.push(['contribution','حصة هذا الحساب من الربح غير النهائي',row.provisionalProfit]);
 return figures;
}
// Compare amounts only when they belong to the same confirmed movement.
// The personal and settlement views do not pass an administrative split.
export function receiptMargins(breakdown,movement,{margins,companyBasis=false}={}){
 if(!margins||!breakdown||movement?.receiptRestricted||breakdown.costHidden||
  ![margins.internal,margins.customer,margins.company].every(Number.isFinite)||
  movement.value!==breakdown.netProfit||movement.value!==(companyBasis?margins.company:margins.customer))return [];
 return [['فرق سعر المواد',margins.internal],['ربح المستخدم المعتمد',margins.customer],['ربح الشركة من الفاتورة',margins.company]];
}
export function profitMaterialDocument(breakdown,movement,options){
 const system=breakdown.kind==='system',items=breakdown.items||[],labels=profitMaterialLabels(breakdown);
 const amount=(value,format=money)=>{if(value==null)return '—';const text=format(value);return '<bdi dir="ltr" class="reportNumber'+(text.length>14?' reportNumberLong':'')+'">'+text+'</bdi>'};
 const head='<div class="meta"><div><b>الزبون:</b> '+e(breakdown.party||'زبون نقدي')+'</div><div><b>الوصل:</b> #'+e(breakdown.receiptNo)+'</div><div><b>التاريخ:</b> '+e(dateKey(breakdown.date))+'</div><div><b>منشئ الوصل:</b> '+e(breakdown.creatorName||'—')+'</div>'+(breakdown.responsibleName?'<div><b>المسؤول عن الوصل:</b> '+e(breakdown.responsibleName)+'</div>':'')+'<div><b>مخزن التجهيز:</b> '+e(breakdown.warehouseName||'—')+'</div><div><b>العملة:</b> الدينار العراقي · IQD</div></div>';
 const table='<table data-pdf-paginate><thead><tr><th>المادة / البراند / الفئة</th><th>العدد</th>'+(system?'':'<th>سعر البيع / وحدة</th><th>مبلغ البيع</th>')+'<th>'+labels.unit+'</th><th>'+labels.line+'</th>'+(system?'':'<th>ربح الفقرة</th>')+'</tr></thead><tbody>'+items.map(i=>'<tr><td>'+e(i.name)+'<br><small>'+e([i.code&&'كود '+i.code,i.brand,i.category].filter(Boolean).join(' · '))+'</small></td><td>'+amount(i.qty,materialQuantity)+'</td>'+(system?'':'<td>'+amount(i.unitPrice)+'</td><td>'+amount(i.lineSales)+'</td>')+'<td>'+amount(i.unitCost,formatMaterialUnitPrice)+'</td><td>'+amount(i.lineCost,formatMaterialUnitPrice)+'</td>'+(system?'':'<td>'+amount(i.lineProfit)+'</td>')+'</tr>').join('')+'</tbody></table>';
 const margins=receiptMargins(breakdown,movement,options);
 const comparison=margins.length?'<h3 class="reportSectionTitle">تفصيل ربح الفاتورة</h3><div class="reportSummary">'+
  margins.map(([label,value])=>'<div class="reportMetric"><span>'+label+'</span><strong>'+amount(value)+' د.ع</strong></div>').join('')+'</div>':'';
 const settlement=options?.companyBasis||options?.lastExternalReset?
  (options.companyBasis?'تسوية الحركة ':'المسوّى داخليًا ')+amount(movement.settled)+' د.ع · صافي أثر الحركة '+amount(movement.available)+' د.ع'+
  (options.companyBasis?'':'<br>'+resetLedgerNote):
  'المسوّى سابقًا: '+money(movement.settled)+' د.ع · غير المسوّى: '+money(movement.available)+' د.ع';
 const summary='<div class="notes">'+receiptProfitFigures(breakdown).map(([key,label,value])=>e(label)+': '+formatProfitFigure(key,value)+' د.ع').join('<br>')+'<br>'+settlement+'</div>';
 return {title:'تفاصيل أرباح '+(system?'منظومة':'جملة'),body:head+'<p class="notes">'+labels.note+'</p>'+'<h3 class="reportSectionTitle">تفاصيل المواد · '+items.length+' فقرة</h3>'+table+'<h3 class="reportSectionTitle">مطابقة ربح الحركة والتسويات</h3>'+summary+comparison,total:money(breakdown.netProfit)+' د.ع',subtitle:'وصل #'+breakdown.receiptNo};
}
