import {canOpenPage} from './access-utils.mjs';
import {amountInput} from './customer-utils.mjs';
import {formatMoney} from './money-format.mjs';

const paymentPages={customer_payment:'customerPayment',system_payment:'systemPayment'};
export const isPaymentDifference=row=>row?.isAdjustment===true||['payment_refund','payment_supplement'].includes(row?.mode??row?.payment_mode);
export function canAdjustPayment(profile,row){
 return !!row&&!row.receiptRestricted&&!isPaymentDifference(row)&&row.canAdjustPayment===true&&
  Object.hasOwn(paymentPages,row.kind)&&canOpenPage(profile,paymentPages[row.kind]);
}
export const paymentDate=value=>new Date(value).toLocaleDateString('en-GB',{timeZone:'Asia/Baghdad'});
export const customerBalanceLabel=value=>value<0?'لصالح العميل':value>0?'مطلوب من العميل':'الحساب مسدّد';
export const paymentDifferenceTitle=delta=>delta<0?'ردّ فرق التسديد':'تكملة التسديد';
export function adjustmentStatus(result){
 if(result?.message)return result.message;
 if(!result?.delta)return 'تم تحديث بيانات الوصل.';
 const amount=n=>formatMoney(n)+' د.ع';
 return (result.delta<0?'تم ردّ ':'تم قبض ')+amount(Math.abs(result.delta))+' · وصل #'+result.movementReceiptNo+
  ' · صافي التسديد #'+result.receiptNo+' الآن '+amount(result.total)+'.';
}

// Customer payments store up to two decimal places. Subtract integer minor
// units for the preview. The server derives the actual delta under its lock.
const units=n=>Math.round(Number(n)*100);
const known=n=>n!=null&&n!==''&&Number.isFinite(Number(n));
export function paymentAdjustmentPreview(context,input,notes='',mode='net'){
 const invalid=error=>({valid:false,error});
 if(!context||!known(context.total)||!known(context.balance))return invalid('تعذّر قراءة أرصدة التسديد.');
 const cash=context.cash===true,refunding=mode==='refund';
 if(cash&&!context.datedDifference)return invalid('حدّث بيانات التسديد قبل تعديل المبلغ.');
 const raw=amountInput(input);
 if(!raw)return invalid('');
 if(!/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(raw)||Number(raw)>1e12)return invalid('أدخل مبلغاً صحيحاً بالدينار.');
 const current=units(context.total),entered=units(raw);
 if(refunding&&(!cash||!entered||entered>current))return invalid('أدخل مبلغاً أكبر من صفر ولا يتجاوز صافي التسديد.');
 const next=refunding?current-entered:cash?entered:-entered;
 if(!cash&&entered===0)return invalid('أدخل مبلغاً أكبر من صفر.');
 const deltaUnits=next-current,delta=deltaUnits/100;
 const amount=Math.abs(next)/100,remaining=(units(context.balance)-deltaUnits)/100;
 const cashAfter=cash&&known(context.cashBalance)?(units(context.cashBalance)+deltaUnits)/100:null;
 const invoiceAfter=cash&&known(context.invoiceRemaining)?(units(context.invoiceRemaining)-deltaUnits)/100:null;
 const changed=deltaUnits!==0||notes!==(context.notes??'');
 const error=cash&&delta<0&&cashAfter!=null&&cashAfter<0?'رصيد قاصة صاحب التسديد الأصلي لا يكفي لردّ الفرق.':
  cash&&delta>0&&remaining<0?'المبلغ الإضافي يتجاوز رصيد العميل المستحق.':
  cash&&delta>0&&invoiceAfter!=null&&invoiceAfter<0?'المبلغ الإضافي يتجاوز المتبقي على المنظومة المرتبطة.':
  !cash&&context.kind==='system_payment'&&!notes.trim()?'اكتب سبب الإضافة على الحساب.':'';
 return {amount,delta,remaining,cashAfter,invoiceAfter,changed,error,valid:changed&&!error};
}

export function differenceReceipt(result){
 if(!result?.movementId||!result.delta)return null;
 return {id:result.movementId,receiptNo:result.movementReceiptNo,date:result.postedAt,party:result.party,
  total:result.delta,cash:true,mode:result.mode,kind:result.kind,ledgerType:result.kind==='customer_payment'?'wholesale':'system',
  isAdjustment:true,parentReceiptNo:result.receiptNo,originalTotal:result.originalTotal,netBefore:result.netBefore,netTotal:result.total,
  oldBalance:result.oldBalance,remaining:result.remaining,reason:result.reason,cashOwnerName:result.cashOwnerName,creatorName:result.actorName,
  ...(result.invoiceNo!=null?{invoice:{receiptNo:result.invoiceNo},invoiceBefore:result.invoiceBefore,invoiceAfter:result.invoiceAfter}:{})};
}
