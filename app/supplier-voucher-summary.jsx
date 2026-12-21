'use client';
import {formatMoney,currencyName,currencyUnit} from './money-format.mjs';
import {invoiceDate} from './document-format.mjs';
import {hasAmount,supplierPosition,voucherValues} from './supplier-voucher-values.mjs';
import {receiptNumber,supplierIsCharge} from './supplier-utils.mjs';
import './supplier-voucher-summary.css';

function Amount({value,currency}){
 return hasAmount(value)?<strong><bdi dir="ltr">{formatMoney(value,currency)}</bdi> <small>{currencyUnit(currency)}</small></strong>:<span>غير مسجّل</span>;
}

export default function SupplierVoucherSummary({row}){
 const charge=supplierIsCharge(row);
 const {primary,primaryCurrency,accountValue,accountCurrency,foreign,rate}=voucherValues(row,charge);
 return <section className="voucherSummary" dir="rtl" aria-label="ملخص وصل المورد">
  <header>
   <div><span>{charge?'إضافة على حساب مورد':'تسديد مورد'} <bdi dir="ltr">#{receiptNumber(row)}</bdi></span>
    <time dir="ltr">{invoiceDate(row.date)}</time></div>
   <h2><bdi>{row.party}</bdi></h2>
  </header>
  <div className="voucherSummaryCash"><span>{charge?'المبلغ المضاف':'المدفوع من القاصة'}</span>
   <Amount value={primary} currency={primaryCurrency}/>
  </div>
  {foreign&&<div><span>بعملة الحساب</span><Amount value={accountValue} currency={accountCurrency}/></div>}
  {foreign&&rate&&<div><span>الصرف المثبّت</span><b><bdi dir="ltr">{formatMoney(rate)}</bdi> د.ع لكل دولار</b></div>}
  {hasAmount(row.beforeBalance)&&<div><span>الرصيد السابق</span><Amount value={row.beforeBalance} currency={accountCurrency}/></div>}
  {hasAmount(row.afterBalance)?<div className="voucherSummaryBalance">
   <span>{charge?'بعد الإضافة':'بعد التسديد'}<small>{supplierPosition(row.afterBalance)}</small></span>
   <Amount value={row.afterBalance} currency={accountCurrency}/>
  </div>:<p>رصيد الحساب بعد الحركة غير متوفر لهذا الوصل.</p>}
  {charge&&<p>إضافة غير نقدية بعملة الحساب، {currencyName(accountCurrency)}. لم يُخصم مبلغ من القاصة.</p>}
  {row.creatorName&&<footer>صاحب الوصل <bdi>{row.creatorName}</bdi></footer>}
 </section>;
}
