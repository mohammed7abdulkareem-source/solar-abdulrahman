const pricingEvents=new Set(['wholesale_prices_updated','trade_prices_updated','system_prices_updated']);
const text=value=>typeof value==='string'?value:'';
const amount=value=>['number','string'].includes(typeof value)&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
export const notificationQuantity=value=>Number(value).toLocaleString('en-US',{maximumFractionDigits:20});

// A save can produce one notice per price list. Realtime can deliver these
// separately or the next refresh can deliver all three at once. Keep one banner
// per list while preserving the existing behavior for other notifications.
export function notificationBanners(current,arrivals){
 const first=arrivals[0];
 if(!first)return current;
 if(!pricingEvents.has(first.event))return [first];
 const incoming=new Map();
 for(const row of arrivals)if(pricingEvents.has(row.event)&&!incoming.has(row.event))incoming.set(row.event,row);
 return [...current.filter(row=>pricingEvents.has(row.event)&&!incoming.has(row.event)),...incoming.values()];
}

function approvedPrice(enabled,value){
 if(enabled===false)return {enabled:false,minPrice:null};
 const price=amount(value);
 if(enabled===true&&price>0)return {enabled:true,minPrice:price};
 return {enabled:null,minPrice:null};
}

// Whitelist fields for the inbox and its search index. The old model field
// can contain a private code. Neither saved inactive overrides nor automatic
// cost values belong in a notification.
export function structuredNotification(notice){
 const purchase=notice?.event==='purchase_received';
 if(!purchase&&!pricingEvents.has(notice?.event))return null;
 const system=notice.event==='system_prices_updated',details=notice.details;
 const valid=details&&typeof details==='object'&&!Array.isArray(details)&&details.type===notice.event&&Array.isArray(details.items)&&(purchase||details.currency==='IQD');
 const items=valid?details.items.map(row=>{
  const item=row&&typeof row==='object'&&!Array.isArray(row)?row:{};
  const identity={name:text(item.name)||'مادة غير مسماة',category:text(item.category),brand:text(item.brand)};
  if(purchase)return {...identity,qty:amount(item.qty)};
  const current=approvedPrice(item.enabled,item.minPrice);
  const previous=approvedPrice(item.oldEnabled,item.oldMinPrice);
  if(previous.enabled===null)return {...identity,...current};
  return {...identity,...current,oldEnabled:previous.enabled,oldMinPrice:previous.minPrice};
 }):null;
 const warehouseName=purchase&&valid?text(details.warehouseName).trim():'';
 const buyerName=purchase&&valid?text(details.buyerName).trim():'';
 const updatedByName=!purchase&&valid?text(details.updatedByName).trim():'';
 const itemSummary=!items?'افتح الإشعار للاطلاع على التفاصيل':purchase?items.length+' فقرة في المواد المستلمة':'عدد المواد المحدّثة '+items.length;
 const title=purchase?'دخول مواد جديدة':system?'تحديث أسعار المفرد للمنظومات':notice.event==='trade_prices_updated'?'تحديث أسعار الجملة':'تحديث أسعار جملة الجملة';
 const summary=[warehouseName&&'المخزن: '+warehouseName,buyerName&&'سجّل الشراء '+buyerName,itemSummary,
  updatedByName&&'بواسطة '+updatedByName].filter(Boolean).join(' · ');
 return {type:notice.event,purchase,system,title,currency:purchase?null:'IQD',items,warehouseName,buyerName,updatedByName,itemSummary,summary};
}

export function notificationPreview(notice){
 const structured=structuredNotification(notice);
 return structured?{title:structured.title,body:structured.summary}:{title:text(notice?.title),body:text(notice?.body)};
}
