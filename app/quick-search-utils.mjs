import {canAccessSupplier,canOpenPage,isAdministrator,isEngineer,isWarehouse} from './access-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';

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
 for(const key of allowed){
  if(key==='all'||(category!=='all'&&key!==category)||!Array.isArray(response?.[key]))continue;
  visible[key]=key==='suppliers'?response[key].filter(row=>canAccessSupplier(profile,row)):response[key];
  visible.more[key]=response.more?.[key]===true;
 }
 return visible;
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
