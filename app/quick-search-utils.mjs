import {canAccessSupplier,canOpenPage,isAdministrator,isEngineer,isWarehouse} from './access-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {isPriceViewer} from './sales-roles.mjs';
import {balancePriceOptions} from './inventory-balance-prices.mjs';

export function searchCategories(profile){
 if(!profile?.active)return ['all'];
 const financial=!isEngineer(profile)&&!isWarehouse(profile),admin=isAdministrator(profile);
 return ['all',
  ...(financial&&canOpenPage(profile,'customers')?['customers']:[]),
  ...((isWarehouse(profile)||admin||['stock','stockMovement','warehouse','sale','system','purchase'].some(id=>canOpenPage(profile,id)))?['products']:[]),
  ...(financial&&canOpenPage(profile,'suppliers')?['suppliers']:[])];
}
export function scopedSearchResults(profile,category,response){
 const allowed=searchCategories(profile);
 const visible={customers:[],products:[],suppliers:[],more:{}};
 if(response?.viewerId!=null&&String(response.viewerId)!==String(profile?.id))return visible;
 // A role change can retain the same user ID. A read-only viewer must
 // never reuse warehouse totals from a previous sales or office session.
 if((isPriceViewer(profile)||isEngineer(profile))&&Array.isArray(response?.available)&&response.available.some(key=>key!=='products'))return visible;
 for(const key of allowed){
  if(key==='all'||(category!=='all'&&key!==category)||!Array.isArray(response?.[key]))continue;
  if(Array.isArray(response.available)&&!response.available.includes(key))continue;
  if(key==='products'){
   const available=response.products.filter(hasAvailableStock);
   visible.products=available.map(row=>projectSearchProduct(row,profile));
   // A legacy response may have counted unavailable rows toward its limit.
   visible.more.products=response.more?.products===true && available.length>0 && available.length===response.products.length;
  }else{
   visible[key]=key==='suppliers'?response[key].filter(row=>canAccessSupplier(profile,row)):response[key];
   visible.more[key]=response.more?.[key]===true;
  }
 }
 return visible;
}
function hasAvailableStock(row){
 return row?.id!=null && searchBalanceAmount(row.qty)>0;
}
function searchQuantity(value){
 return searchBalanceAmount(value)===null?null:value;
}
function projectSearchProduct(row,profile){
 const viewer=isPriceViewer(profile)||isEngineer(profile);
 const quantities=item=>({
  qty:searchQuantity(item.qty),
  ...(!viewer?{reserved:searchQuantity(item.reserved),bookQty:searchQuantity(item.bookQty)}:{})
 });
 const material={
  id:row.id,name:row.name,code:row.code,brand:row.brand,category:row.category,
  ...quantities(row),
  warehouses:Array.isArray(row.warehouses)?row.warehouses.filter(hasAvailableStock).map(w=>({
   id:w.id,name:w.name,active:w.active,...quantities(w)
  })):[]
 };
 const rights=stockPricePermissions(profile);
 for(const {key,field,source} of balancePriceOptions){
  if(!rights[key]||!Object.hasOwn(row,field))continue;
  // A cached single-price payload may have stored a wholesale quote as cost.
  if(key==='cost'&&row.personalPriceBasis===true)continue;
  material[field]=searchBalanceAmount(row[field]);
  if(!viewer&&source&&['cost','configured'].includes(row[source]))material[source]=row[source];
 }
 // Older materialPrice/salePrice values were wholesale quotes. They cannot
 // identify a retail price, even for a viewer with only the system permission.
 if(rights.wholesale&&!viewer&&!Object.hasOwn(row,'wholesalePrice')&&!Object.hasOwn(row,'tradePrice')&&!Object.hasOwn(row,'retailPrice')){
  if(isAdministrator(profile)&&Object.hasOwn(row,'salePrice')){
   material.salePrice=material.wholesalePrice=searchBalanceAmount(row.salePrice);
   if(['cost','configured'].includes(row.salePriceSource))material.salePriceSource=material.wholesalePriceSource=row.salePriceSource;
  }else if(!rights.cost&&!rights.retail&&Object.hasOwn(row,'materialPrice')){
   material.materialPrice=material.wholesalePrice=searchBalanceAmount(row.materialPrice);
   if(['cost','configured'].includes(row.priceSource))material.priceSource=material.wholesalePriceSource=row.priceSource;
  }
 }
 return material;
}
const sectionAliases={
 cash:'القاصة القاصات',
 cashTransfers:'تحويل القاصة تحويلات القاصات',
 stock:'المخزن المخازن أرصدة المواد',
 stockMovement:'حركة المخزون',
 warehouse:'تجهيز المخازن',
 customers:'دليل الزبائن زبون',
 customerCreate:'إضافة عميل جديد',
 customerStatement:'كشف حساب زبون',
 customerDebts:'ديون الزبائن',
 salesHistory:'فواتير البيع وصولات البيع',
 replacements:'استبدال مواد تبديل مادة راجعة إنفيرتر انفرتر ألواح بطارية بطاريات إرجاع بديل ضمان',
 installations:'تركيب المنظومات'
};
export function matchesSectionQuery(id,label,query){
 const text=normalizeSearch(label+' '+(sectionAliases[id]||''));
 return normalizeSearch(query).split(/\s+/).filter(Boolean).every(word=>text.includes(word));
}
export function searchSections(sections,profile,query){
 if(!normalizeSearch(query))return [];
 return sections.flatMap(([,rows])=>rows).filter(([id,label])=>canOpenPage(profile,id)&&matchesSectionQuery(id,label,query));
}
export function searchBalanceAmount(balance){
 if(typeof balance!=='number'&&(typeof balance!=='string'||!balance.trim()))return null;
 const amount=Number(balance);
 return Number.isFinite(amount)?amount:null;
}
export function balanceCaption(balance,supplier=false){
 const n=searchBalanceAmount(balance);
 if(n===null)return 'الرصيد غير متاح';
 return n===0?'الحساب مسدد':supplier?(n>0?'مستحق للمورد':'رصيدنا عند المورد'):(n>0?'مطلوب من الزبون':'رصيد للزبون');
}
