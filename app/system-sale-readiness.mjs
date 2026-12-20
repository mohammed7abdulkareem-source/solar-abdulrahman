import {bookingSelectionKey} from './installation-utils.mjs';
import {formatMoney} from './money-format.mjs';
import {invoiceError} from './review-utils.mjs';
import {warrantyError} from './warranty-utils.mjs';

// The same checks drive step navigation and the final save. Never trust a
// calendar result for a different technician, day or time.
function installationCheck({installer,installers,installerId,address,scheduleEnabled,installDate,installTime,booking}){
 if(!installers?.length)return 'اطلب من الإدارة ربط حسابك بمهندس تنصيب.';
 if(!installer||!installerId||String(installer.id)!==String(installerId)||
    !installers.some(person=>String(person.id)===String(installerId)))return 'اختر مهندس تنصيب من القائمة المتاحة لحسابك.';
 if(!address?.trim())return 'اكتب عنوان التنصيب.';
 if(!scheduleEnabled)return '';
 if(!installDate||!installTime)return 'حدّد يوم التنصيب وساعته أو ألغِ تحديد الموعد.';
 if(booking?.key!==bookingSelectionKey(installDate,installerId,installTime,null))return 'انتظر تحديث جدول المهندس للموعد المحدد.';
 if(booking.conflict)return 'الموعد محجوز. اختر وقتاً آخر من جدول المهندس.';
 return booking.valid?'':'حدّث جدول الحجوزات للتحقق من توفّر الموعد.';
}

function priceCheck({pricingReady,pricingStatus,pricingStatusError,salePrice,expenses=0,materialsTotal,minimumQuote,belowMinimum,warranty,items=[]}){
 if(pricingStatusError)return 'تعذّر تأكيد سياسة التسعير. حدّث حالة التسعير.';
 if(!pricingReady||typeof pricingStatus?.systemFreePricing!=='boolean')return 'انتظر تأكيد سياسة تسعير المنظومات.';
 if(!Number.isFinite(Number(salePrice))||Number(salePrice)<=0)return 'أدخل سعراً للمنظومة أكبر من صفر.';
 if(!Number.isFinite(Number(expenses))||Number(expenses)<0)return 'أدخل مبلغ مصاريف صحيحاً لا يقل عن صفر.';
 // If unit costs are hidden the server alone can enforce the minimum.
 if(!pricingStatus.systemFreePricing&&materialsTotal!==null){
  if(!minimumQuote)return 'راجع أسعار المواد وكمياتها لحساب الحد الأدنى.';
  if(belowMinimum)return 'ارفع سعر المنظومة إلى '+formatMoney(minimumQuote.minimum)+' د.ع أو أكثر.';
 }
 return warrantyError(warranty,items);
}

export function systemSaleChecks(input){
 const {party,inventory,items=[],products=[],materialPrices}=input;
 const customer=!party?.trim()?'اختر العميل.':
  !inventory?.warehouseId?'اختر مخزن تجهيز المنظومة.':
  inventory.error?'تعذّر تحميل الرصيد. أعد تحميل بيانات المخزن.':
  !inventory.ready?'انتظر تحميل رصيد المخزن.':'';
 const materials=invoiceError(items.map(item=>({...item,price:0})),products,'system')||
  (materialPrices?.ready?'':materialPrices?.error?'تعذّر تحميل أسعار المواد. أعد المحاولة.':'انتظر تحميل أسعار المواد.');
 return [customer,installationCheck(input),materials,priceCheck(input)];
}
