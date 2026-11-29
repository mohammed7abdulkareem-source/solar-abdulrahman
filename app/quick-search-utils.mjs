import {canAccessSupplier,canOpenPage,isAdministrator,isEngineer,isWarehouse} from './access-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';

export function searchCategories(profile){
 if(!profile?.active)return ['all'];
 const financial=!isEngineer(profile)&&!isWarehouse(profile),admin=isAdministrator(profile);
 return ['all',
  ...(financial&&canOpenPage(profile,'customers')?['customers']:[]),
  ...(!isEngineer(profile)&&(isWarehouse(profile)||admin||['stock','stockMovement','warehouse','sale','system','purchase'].some(id=>canOpenPage(profile,id)))?['products']:[]),
  ...(financial&&canOpenPage(profile,'suppliers')?['suppliers']:[])];
}
export function scopedSearchResults(profile,category,response){
 const allowed=searchCategories(profile);
 const visible={customers:[],products:[],suppliers:[],more:{}};
 if(response?.viewerId!=null&&String(response.viewerId)!==String(profile?.id))return visible;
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
 const material={
  id:row.id,name:row.name,code:row.code,brand:row.brand,category:row.category,
  qty:searchQuantity(row.qty),reserved:searchQuantity(row.reserved),bookQty:searchQuantity(row.bookQty),
  warehouses:Array.isArray(row.warehouses)?row.warehouses.filter(hasAvailableStock).map(w=>({
   id:w.id,name:w.name,active:w.active,qty:searchQuantity(w.qty),
   reserved:searchQuantity(w.reserved),bookQty:searchQuantity(w.bookQty)
  })):[]
 };
 if(isWarehouse(profile)||isEngineer(profile))return material;
 const admin=isAdministrator(profile),stock=canOpenPage(profile,'stock'),purchase=canOpenPage(profile,'purchase');
 const personal=usesPersonalSalePrices(profile);
 const canUseCost=!personal&&(admin||stock||purchase);
 if(canUseCost&&row.personalPriceBasis!==true&&Object.hasOwn(row,'cost')){
  material.cost=searchBalanceAmount(row.cost);
 }
 if(!canUseCost&&(canOpenPage(profile,'sale')||canOpenPage(profile,'system')||(personal&&stock))&&Object.hasOwn(row,'materialPrice')){
  material.materialPrice=searchBalanceAmount(row.materialPrice);
  material.personalPriceBasis=personal;
  if(['cost','configured'].includes(row.priceSource))material.priceSource=row.priceSource;
 }
 if(admin&&Object.hasOwn(row,'salePrice')){
  material.salePrice=searchBalanceAmount(row.salePrice);
  if(['cost','configured'].includes(row.salePriceSource))material.salePriceSource=row.salePriceSource;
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
