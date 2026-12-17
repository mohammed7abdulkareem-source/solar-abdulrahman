import test from 'node:test';
import assert from 'node:assert/strict';
import {canOpenPage} from '../app/access-utils.mjs';
import {stockPricePermissions} from '../app/stock-price-permissions.mjs';
import {
 accountAccess,accountPermissions,accountRole,changeAccountPermission,resetAccountPermissions,
 roleLabels,selectedPermissionLabels
} from '../app/user-admin-permissions.mjs';

const office=permissions=>({active:true,user_type:'admin_staff',is_admin:false,permissions});
const scope={all:false,ids:[12,15],transferDirections:{other:true,fromPrimary:true,toPrimary:true}};

for(const [role,label,sale,price] of [
 ['wholesaleRep','مندوب جملة','sale','wholesale'],['retailRep','مندوب مفرد','system','retail']
]){
 test(label+' uses only the relevant sales channel and authorized stock price',()=>{
  const saved={all:true,stockCost:true,stockRetailPrice:true,stockWholesalePrice:true,capital:true,purchase:true,
   salesDeleteOwn:true,sale:true,system:true,customGrant:true,wholesalePricingManage:true,profit:true,warehouse:true};
  const draft=accountPermissions(saved);
  const request=accountAccess(role,draft,scope);
  const member=office(request.permissions);
  assert.equal(roleLabels[role],label);
  assert.equal(request.role,'user');
  assert.equal(accountRole(member),role);
  assert.deepEqual(stockPricePermissions(member),{cost:false,wholesale:price==='wholesale',retail:price==='retail'});
  assert.equal(member.permissions.profitUsesWholesalePrice,true);
  assert.equal(member.permissions.salesDeleteOwn,false);
  assert.equal(member.permissions.customGrant,undefined);
  for(const key of [sale,'stock','salesHistory','customerCreate'])assert.equal(canOpenPage(member,key),true,key);
  for(const key of [sale==='sale'?'system':'sale','tahseel','purchase','cash','profit','capital','users','stockAdjust','wholesalePricing','warehouse','warranty','installations'])assert.equal(canOpenPage(member,key),false,key);
  assert.deepEqual(request.warehouse,{all:false,ids:[12,15],transferDirections:{other:false,fromPrimary:false,toPrimary:false}});
  assert.equal(scope.transferDirections.other,true);
  assert.equal(draft.capital,true);
  assert.equal(draft.wholesaleRep,false);
  assert.equal(draft.retailRep,false);
  assert.ok(selectedPermissionLabels(role,draft).some(value=>value.includes(price==='wholesale'?'الجملة':'المفرد')));
  // Saving a phone or name change must not broaden the active role.
  const decoded=accountPermissions(member.permissions);
  assert.deepEqual(accountAccess(accountRole(member),decoded,request.warehouse),request);
  const converted=accountAccess('user',decoded,request.warehouse);
  assert.equal(accountRole(office(converted.permissions)),'user');
  assert.equal(converted.permissions.wholesaleRep,false);
  assert.equal(converted.permissions.retailRep,false);
  assert.equal(converted.permissions.profitUsesWholesalePrice,true);
  assert.deepEqual(stockPricePermissions(office(converted.permissions)),{cost:false,wholesale:false,retail:false});
  assert.equal(converted.permissions.sale,false);
  assert.equal(converted.permissions.system,false);
 });
}

test('editing a legacy account snapshots its effective inventory prices without granting extra prices',()=>{
 for(const original of [
  {stock:true},{stock:true,sale:true,profitUsesWholesalePrice:true},
  {stock:true,system:true,profitUsesWholesalePrice:true},
  {stock:true,sale:true,system:true,profitUsesWholesalePrice:true},
  {stock:true,stockCost:false,stockRetailPrice:true,stockWholesalePrice:false}
 ]){
  const flags=accountPermissions(original);
  assert.deepEqual(stockPricePermissions(office(flags)),stockPricePermissions(office(original)));
  assert.deepEqual([flags.stockCost,flags.stockWholesalePrice,flags.stockRetailPrice].map(v=>typeof v),['boolean','boolean','boolean']);
 }
});

test('price controls preserve separate stock access and honor a personal price basis',()=>{
 let flags=accountPermissions();
 for(const key of ['stockCost','stockWholesalePrice','stockRetailPrice'])flags=changeAccountPermission(flags,key,true);
 assert.equal(flags.stock,false);
 assert.equal(canOpenPage(office(flags),'stock'),false);
 flags=changeAccountPermission(flags,'stock',true);
 assert.deepEqual(stockPricePermissions(office(flags)),{cost:true,wholesale:true,retail:true});
 flags=changeAccountPermission(flags,'stockWholesalePrice',false);
 assert.deepEqual(stockPricePermissions(office(flags)),{cost:true,wholesale:false,retail:true});
 flags=changeAccountPermission(flags,'profitUsesWholesalePrice',true);
 assert.equal(flags.stockCost,false);
 assert.equal(changeAccountPermission(flags,'stockCost',true).stockCost,false);
 assert.deepEqual(stockPricePermissions(office(flags)),{cost:false,wholesale:false,retail:true});
 const searchOnly=changeAccountPermission(flags,'stock',false);
 assert.equal(canOpenPage(office(searchOnly),'stock'),false);
 assert.equal(searchOnly.stockRetailPrice,true);
 const reduced=resetAccountPermissions(flags);
 assert.equal(reduced.stock,false);
 for(const key of ['stockCost','stockWholesalePrice','stockRetailPrice'])assert.equal(reduced[key],false);
});

test('administrator and field roles take precedence over old sales flags',()=>{
 const member=office({wholesaleRep:true});
 assert.equal(accountRole({...member,is_admin:true}),'admin');
 for(const user_type of ['warehouse','installer']){
  assert.equal(accountRole({...member,user_type}),user_type);
  const draft=accountPermissions({stock:true,warehouse:true},user_type);
  assert.deepEqual(stockPricePermissions(office(draft)),{cost:false,wholesale:false,retail:false});
 }
});
