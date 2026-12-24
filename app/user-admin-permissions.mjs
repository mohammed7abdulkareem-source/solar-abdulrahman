import {canOpenPage} from './access-utils.mjs';
import {cashPermissionOptions} from './cash-permissions.mjs';
import {fixedSalesRoleLabels,fixedSalesRoles,isPriceViewer,salesRole} from './sales-roles.mjs';
import {assignedWholesaleList,wholesaleListLabel} from './price-lists.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {ownUserPermissions} from './user-scope.mjs';

export const roleLabels={user:'صلاحيات مخصّصة',...fixedSalesRoleLabels,warehouse:'مسؤول مخزن',installer:'مهندس تنصيب',admin:'مدير البرنامج'};
export function accountRole(user){
 if(user?.user_type==='warehouse'||user?.user_type==='installer')return user.user_type;
 if(user?.is_admin)return 'admin';
 return salesRole(user)||'user';
}
const roleFlags=selected=>Object.fromEntries(fixedSalesRoles.map(key=>[key,key===selected]));
// Drive the role summary, review and final grants from the same channel choices.
export function salesPreset(role){
 if(!fixedSalesRoles.includes(role))return null;
 const profile={active:true,user_type:'admin_staff',permissions:{[role]:true}};
 const viewOnly=isPriceViewer(profile);
 const {wholesale,retail}=stockPricePermissions(profile);
 const price=wholesale&&retail?'سعر الجملة وسعر المفرد':wholesale?'سعر بيع الجملة':'سعر بيع المفرد';
 const sales=viewOnly?'مشاهدة فقط':wholesale&&retail?'بيع الجملة والمنظومات':wholesale?'بيع الجملة فقط':'بيع المفرد عبر فواتير المنظومات فقط';
 return {viewOnly,wholesale,retail,price,sales};
}
const stockPrices=[['stockCost','سعر الكلفة'],['stockWholesalePrice','سعر بيع الجملة'],['stockRetailPrice','سعر بيع المفرد']];
export const permissionGroups=[
 {title:'المبيعات والعملاء',icon:'receipt',options:[
  ['sale','بيع جملة'],['system','بيع منظومات'],['salesHistory','المبيعات السابقة الخاصة به'],['deletionRequests','طلبات حذف الوصولات الخاصة به'],
  ['customerCreate','إضافة زبون جملة أو مفرد · لزبائنه فقط'],['customers','إدارة زبائنه · إضافة وتعديل وحذف'],
  ['customerPayment','تسديد جملة'],['systemPayment','تسديد منظومات'],['customerDebts','مدينون العملاء'],['customerStatement','كشف حساب عميل'],['customerReconcile','مطابقة حساب العميل'],
  ['wholesalePricingManage','إدارة قوائم الأسعار الثلاث']]},
 {title:'المشتريات والموردون',icon:'truck',options:[
  ['purchase','فاتورة شراء'],['suppliers','إضافة الموردين'],['supplierPayment','تسديد مورد'],['supplierStatement','كشف حساب مورد'],['supplierBalances','أرصدة الموردين']]},
 {title:'المخزون والتجهيز',icon:'warehouse',options:[
  ['stock','المخزون'],['warehouse','تجهيز فواتيره فقط'],['stockMovement','حركات وصولاته بدون أسعار'],['stockAdjust','تسوية رصيد المخزون'],
  ['products','تعريف المواد'],['brands','إضافة البراندات'],['installations','متابعة منظوماته ومراجعتها وإغلاقها فقط']]},
 {title:'أسعار الأرصدة والبحث',icon:'tag',options:stockPrices,priceControls:true},
 {title:'التحصيل والضمان',icon:'sun',options:[
  ['tahseel','التحصيل بمصاريف العرض وربح ثابت ١٥٪'],['tahseelFull','التحصيل الكامل وتعديل نسبة الربح'],['tahseelDefaults','حفظ مصاريف التحصيل العامة'],['warranty','فحص ضمان فاتورة']]},
 {title:'الصندوق والأرباح',icon:'wallet',options:[
  ['cash','مشاهدة قاصته'],...cashPermissionOptions,['profit','مشاهدة أرباحه فقط حسب الفترة'],['profitSettlement','طلب تسوية وصرف أرباحه'],['capital','رأس المال']]},
 {title:'سعر الصرف والتخصيص',icon:'settings',options:[
  ['exchangeRate','مشاهدة سعر الصرف'],['exchangeRateEdit','تعديل سعر الصرف'],['layoutCustomize','تخصيص ترتيب وحجم أقسامه']]}
];
export const warehouseDirections=[['fromPrimary','من المخزن الرئيسي إلى المخازن الأخرى'],['toPrimary','من المخازن الأخرى إلى المخزن الرئيسي'],['other','بين المخازن الأخرى']];
const otherRoleActions={
 installer:['التنصيبات المسندة إليه'],warehouse:['تجهيز الفواتير','أرصدة المخازن المخصصة له','حركة المواد ضمن مخازنه'],admin:['جميع أقسام البرنامج','إدارة المستخدمين والصلاحيات']
};
export function fieldRoleActions(role,permissions){
 const preset=salesPreset(role);
 if(!preset)return otherRoleActions[role]||[];
 if(preset.viewOnly)return [
  'البحث عن المواد بالاسم أو الرمز',
  (preset.wholesale?'سعر '+accountListLabel(permissions):preset.price)+' في الأرصدة والبحث',
  'عرض الكميات المتاحة في المخازن المسموحة له'
 ];
 return [
  preset.sales,'إضافة زبائنه ومراجعة فواتيره السابقة','حذف فواتيره قبل تجهيز المخزن',
  ...(canChooseInstallers(role,{})?['متابعة تجهيز منظوماته وعمل المهندس','مراجعة التقرير واعتماد المصاريف وإغلاق ملفاته فقط']:[]),
  'عرض الكميات المتاحة في المخازن المسموحة له'
 ];
}
const keys=permissionGroups.flatMap(group=>group.options.map(([key])=>key));
const cashKeys=cashPermissionOptions.map(([key])=>key);

// Switching a fixed role to a custom account starts without business
// grants. Keep the previous receipt pricing basis until the admin changes it.
export function accountPermissions(values={},userType='admin_staff'){
 const converting=fixedSalesRoles.some(key=>values?.[key]===true);
 const fieldRole=['warehouse','installer'].includes(userType);
 const next=ownUserPermissions(converting?{profitUsesWholesalePrice:true}:
  fieldRole?{layoutCustomize:values?.layoutCustomize===true}:values||{});
 delete next.wholesaleFreePricing;
 if(Array.isArray(values?.installerIds))next.installerIds=[...values.installerIds];
 next.tradeWholesale=values?.tradeWholesale===true;
 const profile={active:true,user_type:userType,permissions:next};
 Object.assign(next,roleFlags(null));
 const prices=stockPricePermissions(profile);
 next.stockCost=prices.cost;
 next.stockWholesalePrice=prices.wholesale||prices.trade===true;
 next.stockRetailPrice=prices.retail;
 // Capture the effective legacy grants before any related checkbox changes.
 for(const key of ['tahseel','salesHistory','warranty','exchangeRate']){
  next[key]=canOpenPage(profile,key);
 }
 for(const key of keys)if(!Object.hasOwn(next,key))next[key]=false;
 return next;
}

export function canChooseInstallers(role,permissions){
 return role==='salesOffice'||role==='retailRep'||(role==='user'&&permissions.system===true);
}

// Defaults apply the first time a role is selected. Explicit unchecked prices
// must survive editing and must never be inferred from the invoice channel.
export function stockViewDraft(role,values={}){
 const preset=salesPreset(role);
 if(preset?.viewOnly||role==='admin'||role==='user')return null;
 const configured=values?.stockViewConfigured===true;
 return {
  stockViewConfigured:role!=='installer'||configured,
  stockWholesalePrice:configured?values.stockWholesalePrice===true:!!preset?.wholesale,
  stockRetailPrice:configured?values.stockRetailPrice===true:!!preset?.retail
 };
}

export function accountUsesWholesaleList(role,permissions={},stockView=stockViewDraft(role,permissions)){
 if(role==='admin')return true;
 if(role==='user')return permissions.sale===true||permissions.stockWholesalePrice===true;
 return salesPreset(role)?.wholesale===true||stockView?.stockViewConfigured===true&&stockView.stockWholesalePrice===true;
}
export function accountListLabel(permissions){
 return wholesaleListLabel(assignedWholesaleList(permissions));
}
export function stockViewLabel(permissions){
 const names=stockPrices.filter(([key])=>permissions[key]===true)
  .map(([key,name])=>key==='stockWholesalePrice'?'سعر '+accountListLabel(permissions):name);
 return names.join('، ')||'الكميات فقط دون أسعار';
}

const withoutTransfers=warehouse=>warehouse?{
 ...warehouse,transferDirections:{fromPrimary:false,toPrimary:false,other:false}
}:null;

export function accountAccess(role,permissions,warehouse,stockView=stockViewDraft(role,permissions)){
 const preset=salesPreset(role);
 // Send an explicit false as well, so returning to the original list is unambiguous.
 const flags={...roleFlags(role),tradeWholesale:permissions.tradeWholesale===true};
 const {installerIds,stockViewConfigured,wholesaleFreePricing,...custom}=permissions;
 // An older client omits this key. Null deliberately restores all active
 // engineers, while [] blocks assigning one until a name is selected.
 const team=canChooseInstallers(role,permissions)?
  {installerIds:Array.isArray(installerIds)?[...new Set(installerIds)]:null}:{};
 if(role==='user')return {role,permissions:{...custom,...flags,...team},
  warehouse:permissions.stock===true?warehouse:withoutTransfers(warehouse)};
 if(role==='admin')return {role,permissions:flags,warehouse:null};
 const view=stockViewDraft(role,stockView);
 if(role==='installer'||role==='warehouse'){
  return {role,permissions:{...flags,...view,layoutCustomize:permissions.layoutCustomize===true},
   warehouse:role==='installer'?withoutTransfers(warehouse):warehouse};
 }
 const {viewOnly,wholesale,retail}=preset;
 return {
  role:'user',
  permissions:{
   ...flags,...team,sale:!viewOnly&&wholesale,system:!viewOnly&&retail,
   stock:true,stockCost:false,...(view||{stockWholesalePrice:wholesale,stockRetailPrice:retail}),
   salesHistory:!viewOnly,customerCreate:!viewOnly,profitUsesWholesalePrice:true,
   ownSales:true,ownPayments:true,ownCustomers:true,ownProfit:true,
   salesDeleteOwn:false,salesDeleteAll:false,installations:false,installationsAll:false,
   tahseel:false,warranty:false,layoutCustomize:false
  },
  warehouse:withoutTransfers(warehouse)
 };
}
export function resetAccountPermissions(values={}){
 const next={...values};
 // Unrecognized metadata survives an edit. An explicit reset also turns off
 // legacy boolean grants while retaining the mandatory own-account isolation.
 for(const key of Object.keys(next))if(typeof next[key]==='boolean')next[key]=false;
 for(const key of keys)next[key]=false;
 // Reset business grants only. Pricing choices and the selected team
 // remain independent of unrelated section edits.
 delete next.wholesaleFreePricing;
 if(values.tradeWholesale===true)next.tradeWholesale=true;
 if(values.profitUsesWholesalePrice===true)next.profitUsesWholesalePrice=true;
 return ownUserPermissions(next);
}
export function changeAccountPermission(values,key,enabled){
 if(key==='stockCost'&&enabled&&values.profitUsesWholesalePrice===true)return values;
 const next={...values,[key]:enabled};
 if(enabled){
  if(key==='profitUsesWholesalePrice')next.stockCost=false;
  if(cashKeys.includes(key))next.cash=true;
  if(key==='exchangeRateEdit')next.exchangeRate=true;
  if(key==='profitSettlement')next.profit=true;
  if(key==='stockAdjust'){next.stock=true;next.stockMovement=true;}
  if(key==='customerReconcile')next.customerStatement=true;
  if(key==='tahseelFull'||key==='tahseelDefaults')next.tahseel=true;
  if(key==='tahseelDefaults')next.tahseelFull=true;
 }else{
  if(key==='cash'){for(const cashKey of cashKeys)next[cashKey]=false;next.cashAdminTools=false;}
  if(key==='exchangeRate')next.exchangeRateEdit=false;
  if(key==='profit')next.profitSettlement=false;
  if(key==='stock'||key==='stockMovement')next.stockAdjust=false;
  if(key==='customerStatement')next.customerReconcile=false;
  if(key==='tahseel'){next.tahseelFull=false;next.tahseelDefaults=false;}
  if(key==='tahseelFull')next.tahseelDefaults=false;
 }
 return next;
}
// Selling systems includes the user's own installation workflow. Keep the
// independent grant intact so turning sales off restores its previous value.
export function effectiveCustomGrants(perms){
 return perms.system===true?{...perms,installations:true}:perms;
}
export function selectedPermissionLabels(role,perms,stockView=stockViewDraft(role,perms)){
 if(role!=='user')return [...fieldRoleActions(role,perms),
  ...(stockView?.stockViewConfigured?[stockViewLabel({...stockView,tradeWholesale:perms.tradeWholesale})+' في الأرصدة والبحث']:[]),
  ...(['installer','warehouse'].includes(role)&&perms.layoutCustomize?['تخصيص ترتيب وحجم أقسامه']:[])];
 const effective=effectiveCustomGrants(perms);
 return permissionGroups.flatMap(group=>group.options.filter(([key])=>effective[key]===true).map(([key,label])=>key==='stockWholesalePrice'?'سعر '+accountListLabel(perms):label));
}
