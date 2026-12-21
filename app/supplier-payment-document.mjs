import {escapeHtml,invoiceDate} from './document-format.mjs';
import {formatMoney,currencyUnit,currencyName} from './money-format.mjs';
import {phoneContactDocument} from './phone-contact-utils.mjs';
import {hasAmount,supplierPosition,voucherValues} from './supplier-voucher-values.mjs';

function moneyText(value,currency){
 if(!hasAmount(value))return 'غير مسجّل';
 const number=formatMoney(value,currency);
 return '<span class="svMoney'+(number.length>16?' svLong':'')+'"><bdi dir="ltr">'+number+'</bdi> <small>'+currencyUnit(currency)+'</small></span>';
}

function fact(label,html){
 return '<div class="svFact"><span>'+label+'</span><strong>'+html+'</strong></div>';
}

function balance(label,value,currency,closing=false){
 if(!hasAmount(value))return '';
 return '<div class="svBalance'+(closing?' svClosing':'')+'"><span>'+label+'</span><strong>'+moneyText(value,currency)+'</strong>'+
  (closing?'<small>'+supplierPosition(value)+'</small>':'')+'</div>';
}

export function supplierPaymentDocument(row,receiptNo,chargeReason){
 const charge=Boolean(chargeReason);
 const title=charge?'وصل إضافة على حساب مورد':'وصل تسديد مورد';
 const saved=Boolean(row.id&&!row.draft);
 const numbered=receiptNo!=null&&receiptNo!=='مسودة'&&String(receiptNo).trim()!=='';
 const {primary,primaryCurrency,accountCurrency,accountValue,foreign,rate}=voucherValues(row,charge);
 const date=invoiceDate(row.date);
 const time=date==='—'?'':new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',hour:'numeric',minute:'2-digit',numberingSystem:'latn'}).format(new Date(row.date));
 const state=row.voided?'وصل ملغى':saved?'وصل محفوظ':'مسودة — غير محفوظة';
 const subtitle=state+(numbered?' #'+escapeHtml(receiptNo):'');
 const status='<span class="svState">'+state+'</span>';
 const receiptFact=numbered?fact('رقم الوصل','<bdi class="svNumber" dir="ltr">#'+escapeHtml(receiptNo)+'</bdi>'):'';
 const dateFact=date==='—'?'':fact('تاريخ الوصل','<bdi dir="ltr">'+date+'</bdi><span class="svTime">'+escapeHtml(time)+'</span>');
 const identity='<div class="svIdentity"><div class="svParty"><div>المورد '+status+'</div><strong><bdi>'+escapeHtml(row.party||'—')+'</bdi></strong></div>'+
  '<div class="svFacts">'+receiptFact+dateFact+'</div></div>';
 const rateText=rate?'<span>سعر الصرف المثبّت</span> <b><bdi dir="ltr">'+formatMoney(rate)+'</bdi> د.ع لكل دولار</b>':'';
 const secondary=foreign?'<div class="svConversion"><span>المبلغ بعملة حساب المورد</span><strong>'+moneyText(accountValue,accountCurrency)+'</strong></div>':'';
 const showRate=foreign||accountCurrency==='USD';
 const payment='<div class="svPayment"><div class="svPaid"><span>'+(charge?'المبلغ المضاف على الحساب':'المدفوع من القاصة')+
  '</span><strong>'+moneyText(primary,primaryCurrency)+'</strong></div>'+secondary+
  (showRate&&rateText?'<div class="svRate">'+rateText+'</div>':'')+'</div>';
 const balances=balance('الرصيد قبل الحركة',row.beforeBalance,accountCurrency)+
  balance(charge?'الرصيد بعد الإضافة':'الرصيد بعد التسديد',row.afterBalance,accountCurrency,true);
 const unit=row.accountCurrency?'عملة حساب المورد: <bdi dir="ltr">'+escapeHtml(accountCurrency)+'</bdi> · '+currencyName(accountCurrency):currencyName(accountCurrency);
 const breakdown=balances?'<section class="svBalances"><h3>رصيد حساب المورد <small>'+unit+'</small></h3>'+balances+'</section>':
  '<p class="svMissing">'+(row.accountCurrency?unit+'<br>':'')+'أرصدة الحساب غير متوفرة لهذا الوصل.</p>';
 const contact=(row.creatorName?fact('صاحب الوصل','<bdi>'+escapeHtml(row.creatorName)+'</bdi>'):'')+
  (row.creatorPhone?fact('هاتف صاحب الوصل',phoneContactDocument(row.creatorPhone)):'');
 const content=String(row.notes??'').trim();
 const notes=content&&!/^[.،–—_\s-]+$/.test(content)?'<section class="svNotes" data-pdf-end><h3>الملاحظات</h3> <p>'+escapeHtml(content)+'</p></section>':'';
 const expense=Number(row.expenses)>0?'<div class="svExpenses">'+fact('المصاريف',moneyText(row.expenses,'IQD'))+'</div>':'';
 const reason=charge?'<p class="svStatus">'+escapeHtml(chargeReason)+' · حركة غير نقدية لا تخصم من القاصة.</p>':'';
 const warning=row.voided?'<p class="svStatus">وصل ملغى · تُعرض بيانات الحركة الأصلية قبل الإلغاء.</p>':'';
 const signatures=saved&&!row.voided?'<div class="svSignatures"><span>توقيع صاحب الوصل</span><span>'+(charge?'توقيع الحسابات':'توقيع المستلم')+'</span></div>':'';
 return {title,subtitle,total:primary===null?'':formatMoney(primary,primaryCurrency)+' '+currencyUnit(primaryCurrency),
  body:'<section class="supplierVoucher'+(charge?' isCharge':'')+(row.voided?' isVoid':!saved?' isDraft':'')+'" data-pdf-flow>'+
   identity+warning+payment+reason+breakdown+expense+(contact?'<div class="svContact">'+contact+'</div>':'')+notes+signatures+'</section>'};
}
