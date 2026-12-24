import test from 'node:test';
import assert from 'node:assert/strict';
import {accessDifferences,describeAccess,filterAccounts,filterPermissionGroups,matchPricingControls,reviewAccount,warehouseSummary} from '../app/account-access-review.mjs';
import {accountAccess,accountPermissions,changeAccountPermission,resetAccountPermissions,stockViewDraft} from '../app/user-admin-permissions.mjs';
import {salesAuthorizationKey} from '../app/sales-read-scope.mjs';
import {readDraft,writeDraft} from '../app/invoice-draft-store.mjs';
import {invoicePayload} from '../app/currency-utils.mjs';
import {invoiceAttemptSignature} from '../app/inventory-valuation.mjs';
import {wholesalePricingReady,wholesalePricingIssues,wholesaleLinePricing} from '../app/wholesale-invoice-pricing.mjs';

const locations=[{id:1,name:'المخزن الرئيسي'},{id:6,name:'صيادة'},{id:2,name:'قديم',active:false}];
const team=[{id:'a',display_name:'صفاء'},{id:'b',display_name:'أحمد'}];
const scope={all:false,ids:[1,6],transferDirections:{fromPrimary:false,toPrimary:false,other:false}};
const setup=(role,p={},w=scope,view=stockViewDraft(role,p))=>reviewAccount(accountAccess(role,accountPermissions(p),w,view),true);
const diff=(a,b)=>accessDifferences(a,b,locations,team);
const summary=user=>describeAccess(user,locations,team);

test('sale lists are exclusive and independent of permissions to display materials',()=>{
 for(const [tradeWholesale,expected] of [[false,'wholesale'],[true,'trade']]){
  const mixed=summary(setup('salesOffice',{tradeWholesale,installerIds:['a']},scope,
   {stockViewConfigured:true,stockRetailPrice:false,stockWholesalePrice:false}));
  assert.equal(mixed.wholesale,expected);
  assert.ok(mixed.system);
  assert.equal(mixed.basis,'السعر المقرّر');
  assert.equal(mixed.teamText,'صفاء');
  assert.equal(mixed.prices,'');
  const viewer=summary(setup('wholesaleViewer',{tradeWholesale}));
  assert.ok(viewer.viewOnly);
  assert.equal(viewer.prices,tradeWholesale?'الجملة':'جملة الجملة');
  assert.equal(viewer.sales,'');
  assert.equal(viewer.basis,null);
 }
 assert.equal(summary(setup('retailRep')).wholesale,null);
 assert.equal(summary(setup('admin',{profitUsesWholesalePrice:true})).basis,'الكلفة الفعلية');
});
test('unrelated changes never select a new tier or change the future basis',()=>{
 const saved={stock:true,sale:true,system:true,stockCost:true,profitUsesWholesalePrice:true,
  wholesaleFreePricing:true,tradeWholesale:true,installerIds:['b','a']};
 const draft=accountPermissions(saved);
 const clear=resetAccountPermissions(draft);
 for(const p of [draft,clear,accountAccess('user',saved,scope).permissions]){
  assert.equal(Object.hasOwn(p,'wholesaleFreePricing'),false);
  assert.equal(p.tradeWholesale,true);
  assert.equal(p.profitUsesWholesalePrice,true);
  assert.deepEqual(p.installerIds,['b','a']);
 }
 assert.ok(!clear.sale&&!clear.system&&!clear.stockCost);
 const before=setup('user',saved),after=setup('user',changeAccountPermission(draft,'profitSettlement',true));
 assert.deepEqual(diff(before,after).map(d=>d.kind),['added']);
 assert.equal(diff(before,after)[0].items.length,2);
});
test('review uses real permissions for both presets and custom accounts',()=>{
 const a=setup('salesOffice');
 const b=setup('user',{stock:true,stockCost:false,stockWholesalePrice:true,stockRetailPrice:true,
  sale:true,system:true,salesHistory:true,customerCreate:true,profitUsesWholesalePrice:true,warranty:false,tahseel:false});
 assert.deepEqual(diff(a,b).map(d=>d.label),['نوع المستخدم']);
 assert.deepEqual(diff(b,{...b,permissions:{...b.permissions,customers:true}})[0].items,['إدارة زبائنه · إضافة وتعديل وحذف']);
 assert.equal(summary(setup('user',{stockWholesalePrice:true})).prices,'');
 assert.equal(summary(setup('user',{sale:true,stockWholesalePrice:true})).prices,'جملة الجملة');
 const changes=diff(setup('user',{sale:true,stock:true,stockCost:true}),setup('user',{
  tradeWholesale:true,sale:true,stock:true,stockCost:true,profitUsesWholesalePrice:true,stockWholesalePrice:true}));
 assert.deepEqual(changes.map(d=>d.label),['قوائم البيع','أساس ربح الفواتير الجديدة','أسعار الأرصدة والبحث']);
 assert.equal(changes[2].before,'الكلفة');
 assert.equal(changes[2].after,'الجملة');
 assert.deepEqual(diff(b,{...b,active:false}),[{label:'حالة الحساب',before:'فعّال',after:'موقوف'}]);
});
test('warehouse, engineer selections and directions compare by effective scope',()=>{
 const a=setup('retailRep',{installerIds:['b','a']});
 assert.deepEqual(diff(a,setup('retailRep',{installerIds:['a','b']},{...scope,ids:['6',1]})),[]);
 assert.equal(diff(a,setup('retailRep',{installerIds:[]}))[0].after,'لم يُحدّد مهندس');
 assert.equal(diff(a,setup('retailRep'))[0].after,'جميع المهندسين الفعّالين');
 assert.equal(warehouseSummary('user',{...scope,ids:[2,4]},locations),'قديم (موقوف)، مخزن رقم 4');
 assert.equal(diff(a,setup('retailRep',{installerIds:['a','b']},{...scope,all:true}))[0].after,'جميع المخازن الحالية والجديدة');
 const route={...scope,transferDirections:{...scope.transferDirections,toPrimary:true}};
 for(const role of ['warehouse','user']){
  const before=setup(role,{stock:true}),after=setup(role,{stock:true},route);
  assert.equal(diff(before,after)[0].label,'اتجاهات النقل');
 }
 for(const role of ['installer','user','wholesaleRep','wholesaleViewer','salesOffice']){
  assert.equal(summary(setup(role,{},route)).transfers,'');
 }
 const installer=setup('installer',{},scope,{stockViewConfigured:true,stockRetailPrice:true,stockWholesalePrice:false});
 assert.equal(summary(installer).prices,'المفرد');
 assert.equal(summary(setup('installer')).warehouse,'مواد مهام التنصيب فقط');
 assert.equal(summary(installer).warehouse,'المخزن الرئيسي، صيادة');
});
test('directory distinguishes viewing a tier from selling it even for disabled users',()=>{
 const rows=['wholesaleRep','wholesaleRep','salesOffice','wholesaleViewer'].map((role,i)=>{
  const user={...setup(role,{tradeWholesale:i!==0}),active:i!==2,display_name:'أحمد '+i,phone:'077'+i};
  return {user,summary:summary(user)};
 });
 const filter=opts=>filterAccounts(rows,opts).map(r=>r.user.phone);
 assert.deepEqual(filter({category:'trade'}),['0771','0772']);
 assert.deepEqual(filter({category:'trade',status:'active'}),['0771']);
 assert.deepEqual(filter({category:'system',status:'inactive'}),['0772']);
 assert.deepEqual(filter({query:'احمد ٣',category:'viewer'}),['0773']);
 assert.deepEqual(filter({query:'المخزن الرئيسي',category:'wholesale'}),['0770']);
 assert.deepEqual(filter({query:'٠٧٧٢'}),['0772']);
});
test('search accepts Arabic definite articles, inflections and effective linked permissions',()=>{
 const options=(q,selected=false)=>filterPermissionGroups(accountPermissions({system:true}),q,selected).flatMap(g=>g.matching.map(([key])=>key));
 for(const q of ['تَسديد','التسديد','تسديدات'])assert.ok(options(q).includes('customerPayment'));
 assert.ok(options('الكلفة').includes('stockCost'));
 assert.ok(options('بيع المفرد').includes('system'));
 assert.ok(options('متابعة',true).includes('installations'));
 assert.ok(!options('الصندوق',true).length);
 assert.equal(matchPricingControls('أساس الربح',false,{}).basis,true);
 assert.equal(matchPricingControls('أساس الربح',true,{}).basis,false);
 assert.equal(matchPricingControls('قائمة الجملة',true,{}).list,true);
});
test('a warehouse-only change invalidates a stale draft without erasing initial drafts on upgrade',()=>{
 const profile={...setup('user',{sale:true}),id:'alice'};
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const id=writeDraft(profile,'sale',{warehouseId:1,notes:'اختبار',items:[{id:13,price:'120',qty:2}]},null,storage);
 assert.equal(readDraft({...profile,access_revision:0},'sale',storage).id,id);
 assert.equal(readDraft({...profile,access_revision:1},'sale',storage),null);
 assert.notEqual(salesAuthorizationKey({...profile,access_revision:1}),salesAuthorizationKey({...profile,access_revision:2}));
 for(const kind of ['sale','system','purchase']){
  const payload=revision=>invoicePayload(kind,{accessRevision:revision,warehouseId:1,total:240},[{id:13,price:120,qty:2}]);
  assert.equal(payload('3').accessRevision,3);
  assert.equal(payload(0).accessRevision,0);
  assert.equal(invoiceAttemptSignature(payload(1)),invoiceAttemptSignature(payload(2)));
 }
});
test('a reference is informational and invalid amounts cannot masquerade as zero',()=>{
 const state={currency:'IQD',wholesaleTier:'trade',revision:0,products:[{id:11,floorSource:'cost',effectiveMinPrice:300}]};
 for(const invalid of [false,true,[],[1],{},' ','NaN',Infinity,-1]){
  assert.equal(wholesalePricingReady({...state,revision:invalid}),false);
  assert.equal(wholesalePricingIssues(state,[{id:11,price:invalid}]).length,1);
  assert.equal(wholesaleLinePricing({products:[{id:11,enabled:true,minPrice:invalid}]},11).price,null);
 }
 assert.deepEqual(wholesalePricingIssues(state,[{id:11,price:299}]),[]);
});
