export const balancePriceOptions=[
 {key:'cost',field:'cost',total:'value',unit:'سعر الكلفة',value:'القيمة بالكلفة'},
 {key:'wholesale',field:'wholesalePrice',total:'wholesaleValue',unit:'سعر جملة الجملة',value:'القيمة بسعر جملة الجملة',source:'wholesalePriceSource'},
 {key:'trade',field:'tradePrice',total:'tradeValue',unit:'سعر الجملة',value:'القيمة بسعر الجملة',source:'tradePriceSource'},
 {key:'retail',field:'retailPrice',total:'retailValue',unit:'سعر بيع المفرد',value:'القيمة بسعر المفرد',source:'retailPriceSource'}
];

// Never infer one price from another. Automatic prices, including a genuine
// zero, must come from the server for that specific channel and exchange rate.
export function verifyBalancePrices(result,viewerChannel=null){
 const allowed={trade:false,...result?.pricePermissions};
 // Field engineers can be shown either, both or neither unit price.
 // All read-only responses omit company costs and pricing sources.
 const mismatch=viewerChannel==='installer'?allowed?.cost!==false:
  viewerChannel!==null&&(!['wholesale','trade','retail'].includes(viewerChannel)||
   balancePriceOptions.some(({key})=>allowed?.[key]!== (key===viewerChannel)));
 if(mismatch||!Array.isArray(result?.products)||balancePriceOptions.some(({key})=>typeof allowed?.[key]!=='boolean')){
  throw new Error('تعذّر تأكيد صلاحيات عرض أسعار المخزون. حدّث الأرصدة وأعد المحاولة.');
 }
 for(const {key,field,source} of balancePriceOptions){
  if(!allowed[key]){
   if(viewerChannel&&result.products.some(p=>p&&(Object.hasOwn(p,field)||(source&&Object.hasOwn(p,source)))))throw new Error('تغيّرت صلاحيات الأسعار. حدّث الأرصدة.');
   continue;
  }
  if(result.products.some(p=>!Number.isFinite(p?.[field])||source&&(viewerChannel?Object.hasOwn(p,source):!['configured','cost'].includes(p[source])))){
   throw new Error('تعذّر تأكيد أسعار المواد. حدّث الأرصدة وأعد المحاولة.');
  }
 }
}

// The report and screen use the same selection and both permission checks.
// Even a previously checked channel disappears immediately after revocation.
export function visibleBalancePrices(profileGrants,serverGrants,selection){
 return Object.fromEntries(balancePriceOptions.map(({key})=>[key,
  profileGrants?.[key]===true&&serverGrants?.[key]===true&&selection?.[key]===true
 ]));
}
