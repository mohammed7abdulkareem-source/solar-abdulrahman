import test from 'node:test';
import assert from 'node:assert/strict';
import {
 accountAccess,accountPermissions,accountRole,canChooseInstallers,changeAccountPermission,effectiveCustomGrants,
 selectedPermissionLabels,stockViewDraft,stockViewLabel
} from '../app/user-admin-permissions.mjs';
import {canOpenPage} from '../app/access-utils.mjs';
import {stockPricePermissions} from '../app/stock-price-permissions.mjs';

const locations={all:false,ids:[31,47],transferDirections:{fromPrimary:true,toPrimary:true,other:true}};
const readOnly={...locations,transferDirections:{fromPrimary:false,toPrimary:false,other:false}};
const team=['00000000-0000-0000-0000-000000415601','00000000-0000-0000-0000-000000415602'];
const choices=mask=>({stockViewConfigured:true,stockWholesalePrice:!!(mask&1),stockRetailPrice:!!(mask&2)});
const profile=(permissions,user_type='admin_staff')=>({user_type,permissions,active:true,is_admin:false});
const reopen=(user,warehouse)=>{
 const role=accountRole(user);
 return accountAccess(role,accountPermissions(user.permissions,user.user_type),warehouse,stockViewDraft(role,user.permissions));
};

for(const [role,sale,system] of [
 ['wholesaleRep',true,false],['retailRep',false,true],['salesOffice',true,true]
]){
 test(role+' keeps the assigned warehouses, all four stock views and the original selling rights through editing',()=>{
  for(let mask=0;mask<4;mask++){
   const view=choices(mask);
   const draft=accountPermissions({installerIds:team,stockCost:true,purchase:true,cash:true});
   const request=accountAccess(role,draft,locations,view);
   const user=profile(request.permissions);
   assert.deepEqual(request.warehouse,readOnly);
   assert.deepEqual(stockPricePermissions(user),{cost:false,wholesale:!!(mask&1),retail:!!(mask&2)});
   assert.equal(request.permissions.sale,sale);
   assert.equal(request.permissions.system,system);
   assert.equal(request.permissions.profitUsesWholesalePrice,true);
   assert.equal(request.permissions.purchase,undefined);
   assert.equal(request.permissions.cash,undefined);
   assert.deepEqual(request.permissions.installerIds,system?team:undefined);
   assert.deepEqual(reopen(user,request.warehouse),request);
   const summary=selectedPermissionLabels(role,draft,view);
   assert.ok(summary.includes(stockViewLabel(view)+' في الأرصدة والبحث'));
   assert.ok(summary.some(label=>label.includes('قبل تجهيز المخزن')));
  }
 });
}

test('installer stock access is optional, restricted to the selected warehouses and independent of assignment',()=>{
 const legacy={installations:true,layoutCustomize:true,stock:true,stockRetailPrice:true};
 const draft=accountPermissions(legacy,'installer');
 assert.deepEqual(stockViewDraft('installer',legacy),{...choices(0),stockViewConfigured:false});
 assert.deepEqual(accountAccess('installer',draft,locations).warehouse,readOnly);
 for(let mask=0;mask<4;mask++){
  const view=choices(mask);
  const request=accountAccess('installer',draft,locations,view);
  const user=profile({...request.permissions,installations:true,stock:true},'installer');
  assert.equal(request.permissions.layoutCustomize,true);
  assert.equal(request.permissions.stockViewConfigured,true);
  assert.deepEqual(stockPricePermissions(user),{cost:false,wholesale:!!(mask&1),retail:!!(mask&2)});
  assert.deepEqual(reopen(user,request.warehouse),request);
  const disabled=accountAccess('installer',draft,locations,{...view,stockViewConfigured:false});
  assert.deepEqual(stockViewDraft('installer',disabled.permissions),{...choices(0),stockViewConfigured:false});
  const converted=accountAccess('user',accountPermissions(user.permissions,'installer'),request.warehouse);
  assert.equal(converted.permissions.stock,false);
  assert.equal(converted.permissions.installations,false);
  assert.equal(converted.permissions.stockRetailPrice,false);
  assert.equal(converted.permissions.stockWholesalePrice,false);
 }
});

test('warehouse access keeps transfer directions and never imports a staff cost or a sales grant',()=>{
 for(let mask=0;mask<4;mask++){
  const request=accountAccess('warehouse',{sale:true,system:true,stockCost:true,installerIds:team},locations,choices(mask));
  assert.deepEqual(request.warehouse,locations);
  assert.equal(request.permissions.installerIds,undefined);
  assert.equal(request.permissions.sale,undefined);
  assert.equal(request.permissions.stockCost,undefined);
  const user=profile({...request.permissions,stock:true,stockMovement:true,warehouse:true},'warehouse');
  assert.deepEqual(stockPricePermissions(user),{cost:false,wholesale:!!(mask&1),retail:!!(mask&2)});
  assert.deepEqual(reopen(user,locations),request);
 }
});

test('all engineers, no engineers and named engineers are distinct choices for system sellers',()=>{
 for(const role of ['retailRep','salesOffice','user']){
  assert.equal(canChooseInstallers(role,{system:true}),true);
  for(const list of [null,[],team]){
   const draft=accountPermissions({system:true,installerIds:list,customGrant:true});
   const request=accountAccess(role,draft,locations);
   assert.deepEqual(request.permissions.installerIds,list);
   assert.deepEqual(reopen(profile(request.permissions),request.warehouse),request);
   if(role==='user')assert.equal(request.permissions.customGrant,true);
  }
  const draft=accountPermissions({system:true,installerIds:[...team,...team]});
  assert.deepEqual(accountAccess(role,draft,locations).permissions.installerIds,team);
  assert.deepEqual(accountAccess(role,{...draft,installerIds:null},locations).permissions.installerIds,null);
 }
 assert.equal(canChooseInstallers('user',{sale:true}),false);
 for(const role of ['wholesaleRep','warehouse','installer','wholesaleViewer','retailViewer','admin']){
  const draft={system:true,installerIds:team};
  assert.equal(canChooseInstallers(role,draft),false);
  assert.equal(accountAccess(role,draft,locations).permissions.installerIds,undefined);
 }
});

test('price viewers keep the selected single channel even when switching from an account showing both prices',()=>{
 for(const role of ['retailViewer','wholesaleViewer']){
  const {permissions}=accountAccess(role,{system:true,...choices(3)},locations,choices(3));
  assert.equal(permissions.stockWholesalePrice,role==='wholesaleViewer');
  assert.equal(permissions.stockRetailPrice,role==='retailViewer');
  assert.equal(permissions.stockViewConfigured,undefined);
  assert.equal(permissions.system,false);
  assert.equal(permissions.sale,false);
  assert.equal(stockViewDraft(role,permissions),null);
 }
});

test('the installation review shown for sellers matches their own workflow without a separate grant',()=>{
 for(const role of ['salesOffice','retailRep','wholesaleRep','wholesaleViewer','retailViewer']){
  const {permissions}=accountAccess(role,{},locations);
  const visible=canOpenPage(profile(permissions),'installations');
  assert.equal(visible,role==='salesOffice'||role==='retailRep');
  const labels=selectedPermissionLabels(role,permissions);
  assert.equal(labels.some(label=>label.includes('عمل المهندس')),visible);
  assert.equal(labels.some(label=>label.includes('اعتماد المصاريف')),visible);
  assert.equal(permissions.installations,false);
  assert.equal(permissions.installationsAll,false);
 }
 for(const installations of [true,false]){
  const draft=accountPermissions({system:true,installations});
  assert.equal(effectiveCustomGrants(draft).installations,true);
  assert.equal(selectedPermissionLabels('user',draft).filter(label=>label.includes('إغلاقها')).length,1);
  const request=accountAccess('user',draft,locations);
  assert.equal(request.permissions.installations,installations);
  assert.equal(canOpenPage(profile(request.permissions),'installations'),true);
  const removed=changeAccountPermission(draft,'system',false);
  assert.equal(effectiveCustomGrants(removed).installations,installations);
  assert.equal(canOpenPage(profile(removed),'installations'),installations);
 }
});
