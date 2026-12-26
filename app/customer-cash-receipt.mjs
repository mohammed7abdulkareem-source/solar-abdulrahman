import {customerBalanceLabel,paymentDifferenceTitle,isPaymentDifference} from './payment-adjustment.mjs';
import {escapeHtml as e,invoiceDate} from './document-format.mjs';
import {money,receiptNumber} from './supplier-utils.mjs';
import {phoneContactDocument} from './phone-contact-utils.mjs';
const known=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
const amount=value=>known(value)?money(value):'غير متوفر';
const balanceLine=(label,value,kind)=>{const text=amount(value);return '<tr class="receiptBalance '+kind+'"><th scope="row">'+label+'</th><td class="receiptBalanceValue'+(text.length>12?' receiptLongAmount':'')+'"><bdi dir="ltr">'+text+'</bdi></td><td class="receiptCurrency">دينار عراقي</td></tr>';};
const dinars=n=>'<bdi dir="ltr">'+amount(n)+'</bdi> د.ع';
const account=n=>known(n)?(Number(n)===0?'الحساب مسدّد':dinars(Math.abs(n))+' · '+customerBalanceLabel(n)):'—';
const voucherNumber=n=>'<bdi dir="ltr">#'+e(n??'—')+'</bdi>';

function subsequentPayments(row){
 if(!row.hasAdjustments||!known(row.netTotal))return '';
 const changes=row.adjustments||[];
 return '<section class="receiptVoucherAppendix"><h3>الحركات اللاحقة على الوصل</h3>'+
  '<p class="receiptVoucherAllocation">يبقى أصل الوصل مسجّلاً يوم القبض. صافي التسديد الحالي بعد الحركات <b>'+dinars(row.netTotal)+'</b></p>'+
  (changes.length?'<table data-pdf-paginate class="receiptRelatedItems"><thead><tr><th>التاريخ</th><th>الوصل</th><th>الحركة</th><th>المبلغ د.ع</th><th>الصافي د.ع</th></tr></thead><tbody>'+
   [...changes].reverse().map(item=>'<tr><td><bdi>'+invoiceDate(item.date)+'</bdi></td><td>'+voucherNumber(item.receiptNo)+'</td><td>'+paymentDifferenceTitle(item.delta)+'</td><td>'+amount(Math.abs(item.delta))+'</td><td>'+amount(item.netTotal)+'</td></tr>').join('')+'</tbody></table>':'')+'</section>';
}

export function paymentDifferenceDocument(row){
 const refund=Number(row.total)<0,title=refund?'وصل ردّ فرق التسديد':'وصل تكملة التسديد';
 const number=receiptNumber(row),type=row.ledgerType==='wholesale'||row.kind==='customer_payment'?'جملة':'منظومات';
 const body='<section class="customerReceiptDocument"><header class="receiptVoucherHeader"><div class="receiptVoucherTitle"><small>شركة عزم الشرق</small><h2>'+title+'</h2>'+
  '<span>'+type+' · مرتبط بوصل التسديد '+voucherNumber(row.parentReceiptNo)+'</span></div>'+
  '<div class="receiptVoucherMeta"><div class="receiptVoucherNumber"><span>رقم الحركة</span><bdi dir="ltr">'+e(number)+'</bdi></div><time class="receiptVoucherDate" dir="ltr">'+invoiceDate(row.date)+'</time></div></header>'+
  '<div class="receiptVoucherGrid"><div class="receiptVoucherCustomer"><span>'+(refund?'أُعيد إلى':'استُلم من')+'</span><strong>'+e(row.party||'—')+'</strong></div>'+
  '<table class="receiptBalanceTable"><colgroup><col style="width:34%"><col style="width:42%"><col style="width:24%"></colgroup><tbody>'+
  balanceLine('الصافي السابق',row.netBefore,'receiptPrevious')+balanceLine(refund?'المبلغ المعاد':'المبلغ المقبوض',Math.abs(row.total),'receiptPaid')+
  balanceLine('الصافي الجديد',row.netTotal,'receiptRemaining')+'</tbody></table></div>'+
  '<div class="receiptVoucherAppendix"><h3>حساب العميل عند تسجيل الحركة</h3><table class="receiptRelatedItems"><thead><tr><th>قبل الحركة</th><th>بعد الحركة</th></tr></thead><tbody><tr><td>'+account(row.oldBalance)+'</td><td>'+account(row.remaining)+'</td></tr></tbody></table></div>'+
  (row.invoice?'<p class="receiptVoucherAllocation">المنظومة '+voucherNumber(receiptNumber(row.invoice))+' · المتبقي بعد الحركة '+account(row.invoiceAfter)+'</p>':'')+
  (row.reason?'<div class="receiptVoucherNotes notes"><span>السبب</span><p>'+e(row.reason)+'</p></div>':'')+
  '<div class="receiptVoucherSignature"><span>توقيع المستلم</span><i aria-hidden="true"></i></div>'+
  '<div class="receiptVoucherContact"><span>القاصة · <b>'+e(row.cashOwnerName||'—')+'</b></span><span>سجّل الحركة · <b>'+e(row.creatorName||'—')+'</b></span></div></section>';
 return {title,body,total:amount(Math.abs(row.total))+' د.ع',subtitle:type+' · وصل #'+number};
}
export function customerCashReceipt(row){
 if(isPaymentDifference(row))return paymentDifferenceDocument(row);
 const number=receiptNumber(row),invoice=row.invoice,wholesale=row.ledgerType==='wholesale';
 const body='<section class="customerReceiptDocument">'+
 '<header class="receiptVoucherHeader"><div class="receiptVoucherTitle"><small>شركة عزم الشرق</small><h2>وصل قبض</h2><span>'+ (wholesale?'تسديد حساب عميل · جملة':'تسديد حساب منظومات')+'</span></div><div class="receiptVoucherMeta"><div class="receiptVoucherNumber"><span>رقم الوصل</span><bdi dir="ltr">'+e(number)+'</bdi></div><time class="receiptVoucherDate" dir="ltr">'+invoiceDate(row.date)+'</time><small>'+ (row.draft?'مسودة — غير محفوظة':'وصل محفوظ')+'</small></div></header>'+
 '<div class="receiptVoucherGrid"><div class="receiptVoucherCustomer"><span>استلمت من السيد</span><strong>'+e(row.party||'—')+'</strong></div><table class="receiptBalanceTable" aria-label="الحساب السابق والتسديد والباقي"><colgroup><col style="width:32%"><col style="width:43%"><col style="width:25%"></colgroup><tbody>'+balanceLine('الحساب السابق',row.oldBalance,'receiptPrevious')+balanceLine('المبلغ المسدّد',Math.abs(Number(row.total||0)),'receiptPaid')+balanceLine('المبلغ الباقي',row.remaining,'receiptRemaining')+'</tbody></table></div>'+
 '<div class="receiptVoucherNotes notes" data-pdf-end><span>الملاحظات</span><p>'+e(row.notes||'')+'</p></div>'+
 '<div class="receiptVoucherSignature"><span>التوقيع</span><i aria-hidden="true"></i></div>'+
 '<div class="receiptVoucherContact"><span>المستلم: <b>'+e(row.cashOwnerName||row.creatorName||'—')+'</b></span>'+(row.creatorPhone?'<span>هاتف صاحب الوصل: '+phoneContactDocument(row.creatorPhone)+'</span>':'')+'</div>'+
 '<p class="receiptVoucherAllocation">التخصيص: '+(invoice?'المنظومة #'+e(receiptNumber(invoice)):'الحساب العام / الرصيد الافتتاحي')+(invoice?' · رصيد المنظومة قبل الحركة: '+amount(row.invoiceBefore)+' د.ع · رصيد المنظومة بعد الحركة: '+amount(row.invoiceAfter)+' د.ع':'')+'</p>'+
 subsequentPayments(row)+
 (invoice?.items?.length?'<section class="receiptVoucherAppendix"><h3>مواد المنظومة المرتبطة</h3><table class="receiptRelatedItems" data-pdf-paginate><thead><tr><th>المادة</th><th>العدد</th></tr></thead><tbody>'+invoice.items.map(i=>'<tr><td>'+e(i.name)+'<small>'+e([i.brand,i.category].filter(Boolean).join(' · '))+'</small></td><td class="documentNumber">'+money(i.qty)+'</td></tr>').join('')+'</tbody></table></section>':'')+'</section>';
 return {title:'وصل قبض',body,total:money(Math.abs(Number(row.total||0)))+' د.ع',subtitle:(wholesale?'تسديد جملة':'تسديد منظومات')+' · '+(row.draft?'مسودة — غير محفوظة':'وصل محفوظ #'+number)};
}
