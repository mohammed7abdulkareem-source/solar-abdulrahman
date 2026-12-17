import {canOpenPage} from './access-utils.mjs';
import {cashPermissionOptions} from './cash-permissions.mjs';
import {stockPricePermissions} from './stock-price-permissions.mjs';
import {ownUserPermissions} from './user-scope.mjs';

export const roleLabels={user:'إداري بصلاحيات محددة',wholesaleRep:'مندوب جملة',retailRep:'مندوب مفرد',warehouse:'مسؤول مخزن',installer:'مهندس تنصيب',admin:'مدير البرنامج'};
export const isSalesRep=role=>role==='wholesaleRep'||role==='retailRep';
export function accountRole(user){
 if(user?.user_type==='warehouse'||user?.user_type==='installer')return user.user_type;
 if(user?.is_admin)return 'admin';
 if(user?.permissions?.wholesaleRep===true)return 'wholesaleRep';
 if(user?.permissions?.retailRep===true)return 'retailRep';
 return 'user';
}
const stockPrices=[['stockCost','سعر الكلفة'],['stockWholesalePrice','سعر بيع الجملة'],['stockRetailPrice','سعر بيع المفرد']];
export const permissionGroups=[
 {title:'المبيعات والعملاء',icon:'receipt',options:[
  ['sale','بيع جملة'],['system','بيع منظومات'],['salesHistory','المبيعات السابقة الخاصة به'],['deletionRequests','طلبات حذف الوصولات الخاصة به'],
  ['customerCreate','إضافة زبون جملة أو مفرد · لزبائنه فقط'],['customers','إدارة زبائنه · إضافة وتعديل وحذف'],
  ['customerPayment','تسديد جملة'],['systemPayment','تسديد منظومات'],['customerDebts','مدينون العملاء'],['customerStatement','كشف حساب عميل'],['customerReconcile','مطابقة حساب العميل'],
  ['wholesalePricingManage','إدارة أسعار الجملة والمفرد للمنظومات وضبط إلزام الجملة'],['wholesaleFreePricing','بيع الجملة بأي سعر ضمن نطاق الأسعار المسموح']]},
 {title:'المشتريات والموردون',icon:'truck',options:[
  ['purchase','فاتورة شراء'],['suppliers','إضافة الموردين'],['supplierPayment','تسديد مورد'],['supplierStatement','كشف حساب مورد'],['supplierBalances','أرصدة الموردين']]},
 {title:'المخزون والتجهيز',icon:'warehouse',options:[
  ['stock','المخزون'],['warehouse','تجهيز فواتيره فقط'],['stockMovement','حركات وصولاته بدون أسعار'],['stockAdjust','تسوية رصيد المخزون'],
  ['products','تعريف المواد'],['brands','إضافة البراندات'],['installations','غلق منظوماته فقط']]},
 {title:'أسعار الأرصدة والبحث',icon:'tag',options:stockPrices,priceControls:true},
 {title:'التحصيل والضمان',icon:'sun',options:[
  ['tahseel','التحصيل بمصاريف العرض وربح ثابت ١٥٪'],['tahseelFull','التحصيل الكامل وتعديل نسبة الربح'],['tahseelDefaults','حفظ مصاريف التحصيل العامة'],['warranty','فحص ضمان فاتورة']]},
 {title:'الصندوق والأرباح',icon:'wallet',options:[
  ['cash','مشاهدة قاصته'],...cashPermissionOptions,['profit','مشاهدة أرباحه فقط حسب الفترة'],['profitSettlement','طلب تسوية وصرف أرباحه'],['capital','رأس المال']]},
 {title:'سعر الصرف والتخصيص',icon:'settings',options:[
  ['exchangeRate','مشاهدة سعر الصرف'],['exchangeRateEdit','تعديل سعر الصرف'],['layoutCustomize','تخصيص ترتيب وحجم أقسامه']]}
];
export const warehouseDirections=[['fromPrimary','من المخزن الرئيسي إلى المخازن الأخرى'],['toPrimary','من المخازن الأخرى إلى المخزن الرئيسي'],['other','بين المخازن الأخرى']];
const repActions=['إضافة زبائنه ومراجعة مبيعاته السابقة','عرض الكميات المتاحة في المخازن المسموحة له'];
export const fieldRoleActions={
 wholesaleRep:['بيع الجملة فقط','عرض سعر بيع الجملة في الأرصدة والبحث',...repActions],
 retailRep:['بيع المفرد عبر فواتير المنظومات فقط','عرض سعر بيع المفرد في الأرصدة والبحث',...repActions],
 installer:['التنصيبات المسندة إليه'],warehouse:['تجهيز الفواتير','أرصدة المخازن المخصصة له','حركة المواد ضمن مخازنه'],admin:['جميع أقسام البرنامج','إدارة المستخدمين والصلاحيات']
};
const keys=permissionGroups.flatMap(group=>group.options.map(([key])=>key));
const cashKeys=cashPermissionOptions.map(([key])=>key);

// Switching a representative to a custom account starts without business
// grants. Keep the previous receipt pricing basis until the admin changes it.
export function accountPermissions(values={},userType='admin_staff'){
 const converting=values?.wholesaleRep===true||values?.retailRep===true;
 const next=ownUserPermissions(converting?{profitUsesWholesalePrice:true}:values||{});
 const profile={active:true,user_type:userType,permissions:next};
 next.wholesaleRep=false;
 next.retailRep=false;
 const prices=stockPricePermissions(profile);
 next.stockCost=prices.cost;
 next.stockWholesalePrice=prices.wholesale;
 next.stockRetailPrice=prices.retail;
 // Capture the effective legacy grants before any related checkbox changes.
 for(const key of ['tahseel','salesHistory','warranty','exchangeRate']){
  next[key]=canOpenPage(profile,key);
 }
 for(const key of keys)if(!Object.hasOwn(next,key))next[key]=false;
 return next;
}

// The edge wizard accepts the existing office role. Build each representative
// from a fixed allowlist so a former role's grants and transfers cannot persist.
export function accountAccess(role,permissions,warehouse){
 if(!isSalesRep(role))return {role,permissions,warehouse};
 const wholesale=role==='wholesaleRep';
 return {
  role:'user',
  permissions:{
   wholesaleRep:wholesale,retailRep:!wholesale,sale:wholesale,system:!wholesale,
   stock:true,stockCost:false,stockWholesalePrice:wholesale,stockRetailPrice:!wholesale,
   salesHistory:true,customerCreate:true,profitUsesWholesalePrice:true,
   ownSales:true,ownPayments:true,ownCustomers:true,ownProfit:true,
   salesDeleteOwn:false,salesDeleteAll:false,installations:false,installationsAll:false,
   tahseel:false,warranty:false,layoutCustomize:false
  },
  warehouse:warehouse?{...warehouse,transferDirections:{fromPrimary:false,toPrimary:false,other:false}}:null
 };
}
export function resetAccountPermissions(values={}){
 const next={...values};
 // Unrecognized metadata survives an edit. An explicit reset also turns off
 // legacy boolean grants while retaining the mandatory own-account isolation.
 for(const key of Object.keys(next))if(typeof next[key]==='boolean')next[key]=false;
 for(const key of keys)next[key]=false;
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
export function selectedPermissionLabels(role,perms){
 if(role!=='user')return [...fieldRoleActions[role],...(['installer','warehouse'].includes(role)&&perms.layoutCustomize?['تخصيص ترتيب وحجم أقسامه']:[])];
 return permissionGroups.flatMap(group=>group.options.filter(([key])=>perms[key]===true).map(([,label])=>label));
}
