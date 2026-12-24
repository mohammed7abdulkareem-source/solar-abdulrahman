import test from 'node:test';
import assert from 'node:assert/strict';
import {canOpenPage,canDeleteSale,canAccessSupplier,canSeeCash,representativeCustomerType} from '../app/access-utils.mjs';
import {cloudSnapshotAccess} from '../app/cloud-snapshot-access.mjs';
import {canReadPaymentKind,paymentKinds} from '../app/record-browser-utils.mjs';
import {salesRole,isPriceViewer} from '../app/sales-roles.mjs';
import {stockPricePermissions} from '../app/stock-price-permissions.mjs';
import {accountAccess} from '../app/user-admin-permissions.mjs';

const staff={id:'staff1',active:true,user_type:'admin_staff',is_admin:false};
const unexpected=['customers','customerCreate','salesHistory','sale','system','suppliers','purchase','supplierPayment','stockCost','stockMovement','warehouse','stockAdjust','cash','installations','warranty','tahseel','exchangeRate','customerPayment','profit','deletionRequests','users'];
const stale=Object.fromEntries(unexpected.map(key=>[key,true]));
const profile=role=>({...staff,permissions:accountAccess(role,{},null).permissions});
const none={cost:false,wholesale:false,retail:false};

for(const role of ['wholesaleViewer','retailViewer']){
 test(role+' can only view home, assigned inventory and its own price channel',()=>{
  const user=profile(role);
  Object.assign(user.permissions,stale);
  assert.equal(salesRole(user),role);
  assert.equal(isPriceViewer(user),true);
  for(const page of ['stock','home'])assert.equal(canOpenPage(user,page),true);
  for(const page of [...unexpected,'paymentHistory'])assert.equal(canOpenPage(user,page),false,page);
  assert.equal(canSeeCash(user),false);
  assert.equal(canAccessSupplier(user,{}),false);
  assert.equal(canDeleteSale(user,user.id,'sale'),false);
  for(const [kind] of paymentKinds)assert.equal(canReadPaymentKind(user,kind),false);
  assert.deepEqual(stockPricePermissions(user),{...none,[role==='retailViewer'?'retail':'wholesale']:true});
  const snapshot=cloudSnapshotAccess(user);
  assert.equal(snapshot.catalog,'inventory');
  for(const [key,value] of Object.entries(snapshot))if(key!=='catalog')assert.deepEqual(value,Array.isArray(value)?[]:false,key);
  assert.equal(cloudSnapshotAccess(user,'purchases').catalog,null);
 });
}
test('sales office can issue both receipt types without inheriting program administration',()=>{
 const user=profile('salesOffice');
 assert.equal(representativeCustomerType(user),null);
 const allowed=['home','stock','customers','customerCreate','salesHistory','sale','system','installations'];
 for(const page of [...allowed,...unexpected,'paymentHistory'])assert.equal(canOpenPage(user,page),allowed.includes(page),page);
 assert.deepEqual(stockPricePermissions(user),{cost:false,wholesale:true,retail:true});
 const snapshot=cloudSnapshotAccess(user);
 assert.deepEqual(snapshot.transactionKinds,['sale','system']);
 assert.deepEqual(snapshot.itemKinds,['sale','system']);
 assert.equal(snapshot.customers,true);
 assert.equal(snapshot.cashBalances,false);
 for(const kind of snapshot.itemKinds)assert.equal(canDeleteSale(user,user.id,kind),false);
 for(const [kind] of paymentKinds)assert.equal(canReadPaymentKind(user,kind),false);
});
test('conflicting and disabled sales roles do not enable selling or any price',()=>{
 const user=profile('salesOffice');
 for(const blocked of [{...user,active:false},{...user,permissions:{...user.permissions,wholesaleViewer:true}}]){
  assert.deepEqual(stockPricePermissions(blocked),none);
  for(const page of ['stock','sale','system','salesHistory'])assert.equal(canOpenPage(blocked,page),false);
 }
});
test('administrator, installation and warehouse accounts keep separate scopes',()=>{
 const admin={...staff,is_admin:true,user_type:'admin'};
 assert.equal(canOpenPage(admin,'users'),true);
 assert.deepEqual(stockPricePermissions(admin),{wholesale:true,trade:true,retail:true,cost:true});
 for(const user_type of ['warehouse','installer']){
  const user={...staff,user_type,permissions:stale};
  assert.equal(salesRole(user),null);
  assert.deepEqual(stockPricePermissions(user),none);
  for(const page of ['sale','system','users','stock','warehouse','stockMovement','installations'])
   assert.equal(canOpenPage(user,page),user_type==='warehouse'?['stock','warehouse','stockMovement'].includes(page):page==='installations',page);
 }
});
