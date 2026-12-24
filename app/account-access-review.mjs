// Use the same effective rights for the directory, pre-save review and history.
// The snapshots are deliberately independent of any invoice calculation.
import {canOpenPage} from './access-utils.mjs';
import {searchCategories} from './quick-search-utils.mjs';
import {assignedWholesaleList,priceListLabels} from './price-lists.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {
 accountRole,canChooseInstallers,effectiveCustomGrants,permissionGroups,
 roleLabels,salesPreset,warehouseDirections
} from './user-admin-permissions.mjs';
import {userDisplayName} from './user-name-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';

export function warehouseSummary(role,access,warehouses){
 if(role==='admin')return 'جميع المخازن بحكم دور المدير';
 if(!access||!Array.isArray(access.ids))return 'تعذّر التحقق من مخازن الحساب';
 if(access.all)return 'جميع المخازن الحالية والجديدة';
 if(!access.ids.length)return 'لم يُحدّد مخزن';
 return [...access.ids].sort().map(id=>{
  const w=warehouses.find(w=>String(w.id)===String(id));
  return w?w.name+(w.active===false?' (موقوف)':''):'مخزن رقم '+id;
 }).join('، ');
}

export function reviewAccount(access,active){
 const {role,permissions,warehouse}=access;
 return {user_type:role==='user'?'admin_staff':role,is_admin:role==='admin',
  active,warehouse,permissions:role==='warehouse'?{...permissions,stock:true,stockMovement:true,warehouse:true}:
   role==='installer'?{...permissions,installations:true,stock:permissions.stockViewConfigured===true}:permissions};
}

const priceGrants=['stockCost','stockWholesalePrice','stockRetailPrice'];
const options=permissionGroups.flatMap(g=>g.options).filter(([key])=>!priceGrants.includes(key));
const orderedIds=ids=>Array.isArray(ids)?[...new Set(ids.map(String))].sort():null;
const uniqueText=labels=>labels.filter(Boolean).join('، ');

export function describeAccess(user,warehouses=[],users=[]){
 const role=accountRole(user),p=user.permissions||{},preset=salesPreset(role);
 // A suspended account retains its configuration. Label suspension separately.
 const profile={...user,active:true};
 const sale=canOpenPage(profile,'sale'),system=canOpenPage(profile,'system');
 const list=assignedWholesaleList(p),prices=stockPricePermissions(profile);
 const wholesale=sale?list:null;
 const warehouse=role==='installer'&&!canOpenPage(profile,'stock')?'مواد مهام التنصيب فقط':
   warehouseSummary(role,user.warehouse,warehouses);
 const transfers=preset||role==='installer'?'':role==='admin'?'جميع الاتجاهات':
  uniqueText(warehouseDirections.filter(([key])=>user.warehouse?.transferDirections?.[key]).map(([,label])=>label));
 const personal=role!=='admin'&&(p.profitUsesWholesalePrice===true||!!preset);
 const basis=role==='user'||sale||system?(personal?'السعر المقرّر':'الكلفة الفعلية'):null;
 const team=canChooseInstallers(role,p)?orderedIds(p.installerIds):undefined;
 const teamText=team===undefined?'':team===null?'جميع المهندسين الفعّالين':!team.length?'لم يُحدّد مهندس':
  team.map(id=>userDisplayName(users.find(u=>u.id===id),'مهندس غير متاح')).join('، ');
 const displayPrices=!searchCategories(profile).includes('products')?'':uniqueText([prices.cost&&'الكلفة',prices.wholesale&&priceListLabels.wholesale,
  prices.trade&&priceListLabels.trade,prices.retail&&'المفرد']);
 const sales=uniqueText([sale&&priceListLabels[list],system&&priceListLabels.system]);
 // Compare actual shared actions even when switching from a preset to a
 // custom role. Creating customers alone does not confer full management.
 const grants=options.filter(([key])=>{
  if(key==='layoutCustomize')return role==='admin'||p.layoutCustomize===true;
  if(key==='customers')return role==='admin'||role==='user'&&p.customers===true;
  if(key==='wholesalePricingManage')return canOpenPage(profile,'wholesalePricing');
  return canOpenPage(profile,key);
 }).map(([key])=>key);
 return {role,roleLabel:roleLabels[role],active:user.active===true,wholesale,system,basis,sales,warehouse,
  transfers,prices:displayPrices,team,teamText,grants,viewOnly:preset?.viewOnly===true,
  warehouseKey:role==='admin'||role==='installer'&&!canOpenPage(profile,'stock')?role:
   user.warehouse?.all?'all':orderedIds(user.warehouse?.ids)};
}

export function accessDifferences(before,after,warehouses=[],users=[]){
 const a=describeAccess(before,warehouses,users),b=describeAccess(after,warehouses,users);
 const changes=[];
 function compare(label,key,display=key){
  if(JSON.stringify(a[key])!==JSON.stringify(b[key]))changes.push({label,before:a[display]||'لا يوجد',after:b[display]||'لا يوجد'});
 }
 if(a.active!==b.active)changes.push({label:'حالة الحساب',before:a.active?'فعّال':'موقوف',after:b.active?'فعّال':'موقوف'});
 compare('نوع المستخدم','role','roleLabel');
 compare('قوائم البيع','sales');
 compare('أساس ربح الفواتير الجديدة','basis');
 compare('أسعار الأرصدة والبحث','prices');
 compare('المخازن','warehouseKey','warehouse');
 compare('اتجاهات النقل','transfers');
 compare('مهندسو التنصيب','team','teamText');
 // Administrator and field roles have a different record scope. The role
 // change is displayed separately rather than presenting their grants as
 // ordinary office permissions.
 const shared=![a.role,b.role].some(role=>['admin','warehouse','installer'].includes(role));
 for(const [label,from,to,kind] of [['صلاحيات مضافة',a,b,'added'],['صلاحيات مسحوبة',b,a,'removed']]){
  const items=options.filter(([key])=>(shared||key==='layoutCustomize'||key==='stock')&&!['sale','system'].includes(key)&&to.grants.includes(key)&&!from.grants.includes(key)).map(([,name])=>name);
  if(items.length)changes.push({label,items,kind});
 }
 return changes;
}

export function filterAccounts(rows,{query='',status='all',category='all'}={}){
 const words=searchWords(query);
 return rows.filter(({user,summary:s})=>{
  if(status!=='all'&&(status==='active')!==s.active)return false;
  if(category!=='all'&&!({
   wholesale:s.wholesale==='wholesale',trade:s.wholesale==='trade',system:s.system,
   viewer:s.viewOnly,warehouse:s.role==='warehouse',installer:s.role==='installer',
   user:s.role==='user',admin:s.role==='admin'
  })[category])return false;
  const text=normalizeSearch([userDisplayName(user),user.username,user.phone,s.roleLabel,s.sales,s.warehouse,s.prices].join(' '));
  return words.every(word=>text.includes(word));
 });
}

// Both «تسديد» and «التسديد» should find settlement permissions.
function searchWords(query){
 return normalizeSearch(query).split(/\s+/).filter(Boolean).map(word=>
  word.startsWith('ال')&&word.length>3?word.slice(2):word);
}
function matches(words,text){
 const terms=normalizeSearch(text);
 return words.every(word=>terms.includes(word));
}
const aliases={
 system:'المفرد التنصيب فواتير المنظومات',sale:'جملة الجملة قائمة أسعار الجملة فواتير',
 wholesalePricingManage:'سعر المادة الجملة المفرد المنظومات',
 stockWholesalePrice:'قوائم اسعار جملة الجملة',stockRetailPrice:'منظومات',
 stockCost:'تكلفة المواد الكلفة',profit:'ربح المستخدم',profitSettlement:'تصفية ربح المستخدم',
 customerPayment:'تسديدات العملاء الزبون',systemPayment:'تسديدات المنظومات المفرد',supplierPayment:'تسديدات المجهز',
 suppliers:'المجهزين',customerStatement:'الزبون',stock:'المخازن المخزن الرصيد الأرصدة',
 stockMovement:'حركة المواد',warehouse:'المخازن المخزن',cash:'القاصة'
};
export function matchPricingControls(query,onlySelected,value){
 const words=searchWords(query);
 return {
  list:matches(words,'قائمة أسعار بيع جملة الجملة للمشاهدة أسعار الجملة'),
  basis:(!onlySelected||value.profitUsesWholesalePrice===true)&&matches(words,'أساس ربح الفواتير الجديدة احتساب الأرباح الكلفة الفعلية السعر المقرر')
 };
}
export function filterPermissionGroups(value,query='',onlySelected=false){
 const effective=effectiveCustomGrants(value),words=searchWords(query);
 return permissionGroups.map(group=>({...group,matching:group.options.filter(([key,label])=>{
  if(onlySelected&&effective[key]!==true)return false;
  return matches(words,[group.title,label,aliases[key]].join(' '));
 })})).filter(group=>group.matching.length>0);
}
