import {cycleCaption,isExternalReset,profitChannels,validProfitCycle} from './profit-insights.mjs';

export const pricingTypes={wholesale:'سعر جملة الجملة',trade:'سعر الجملة',system:'سعر المفرد للمنظومات'};
export {priceBasisNote as pricingBasisNote} from './profit-insights.mjs';
export const assignmentNote='يتبع ربح الفاتورة المستفيد المسجّل بعد قبول التحويل. تبقى المبيعات في سجلّ مُصدر الفاتورة.';
const text=value=>typeof value==='string'?value.trim():'';
const validMoney=value=>Number.isFinite(value)&&Number.isSafeInteger(Math.round(value*100));
const units=value=>Math.round(value*100);
function changePrice(enabled,amount){
 if(enabled===false)return 'تلقائي حسب الكلفة';
 if(enabled===true&&validMoney(amount)&&amount>0)return amount;
 return 'غير متاح';
}

// Only active prices may appear in the UI, search or printed history.
// Missing historic prices are distinct from an explicit return to automatic pricing.
export function activityPriceChanges(changes){
 if(!Array.isArray(changes))return [];
 return changes.filter(row=>row&&!row.receiptRestricted&&Object.hasOwn(pricingTypes,row.channel)).map(row=>({
  id:row.id,date:row.date,channel:row.channel,label:pricingTypes[row.channel],
  name:text(row.name)||'مادة غير مسمّاة',code:text(row.code),brand:text(row.brand),category:text(row.category),
  updatedByName:text(row.updatedByName),dormant:row.enabled===false&&row.oldEnabled===false,
  before:changePrice(row.oldEnabled,row.oldMinPrice),after:changePrice(row.enabled,row.minPrice)
 }));
}

// An issued invoice can be assigned to a different profit beneficiary.
// Derive the difference only from the two booked amounts on that invoice.
export function activityInvoiceMargin(row){
 if(!row?.recognized||row.receiptRestricted||!validMoney(row.companyProfitIQD)||!validMoney(row.beneficiaryProfitIQD))return null;
 return {
  beneficiary:text(row.beneficiaryName)||'غير محدّد',
  basis:row.personalBasis===true?'أسعار المواد المعتمدة عند البيع':row.personalBasis===false?'الكلفة الفعلية عند البيع':'',
  profit:row.beneficiaryProfitIQD,
  difference:(units(row.companyProfitIQD)-units(row.beneficiaryProfitIQD))/100
 };
}

export function activityProfitDetails(account){
 if(!account||!Array.isArray(account.rows))return {channels:[],cycle:null};
 const channels=profitChannels(account).filter(row=>row.count>0);
 const cycle=account.cycle&&validProfitCycle(account.cycle,account.period,account.rows)
  ?{...account.cycle,caption:cycleCaption(account.cycle)}:null;
 return {channels,cycle};
}

// The cash/activity feed does not include profit-only ledger entries.
// Use the period-filtered rows, never the all-time reset for this list.
export function recentActivityWithAdjustments(recent,rows){
 if(!Array.isArray(recent)||!Array.isArray(rows))return recent;
 const adjustments=rows.filter(row=>row.kind==='external_adjustment'&&!row.receiptRestricted&&row.adjustment);
 if(!adjustments.length)return recent;
 const entries=adjustments.map(row=>({
  id:row.key,date:row.date,kind:row.kind,currency:'IQD',
  label:isExternalReset(row)?'تسوية خارجية بتصفير الرصيد':'تعديل رصيد الأرباح',
  amount:isExternalReset(row)?row.adjustment.before:row.adjustment.delta,
  balanceAfter:row.adjustment.after
 }));
 return entries.concat(recent).sort((a,b)=>Date.parse(b.date||b.at)-Date.parse(a.date||a.at)).slice(0,50);
}
