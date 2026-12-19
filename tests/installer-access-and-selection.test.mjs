import test from 'node:test';
import assert from 'node:assert/strict';
import {selectableInstallers,originalAppointmentUnchanged} from '../app/installer-assignments.mjs';
import {stockPricePermissions} from '../app/stock-price-permissions.mjs';
import {verifyBalancePrices} from '../app/inventory-balance-prices.mjs';
import {canOpenPage} from '../app/access-utils.mjs';
import {cloudSnapshotAccess} from '../app/cloud-snapshot-access.mjs';
import {searchCategories,scopedSearchResults} from '../app/quick-search-utils.mjs';

const profile={id:'seller',user_type:'admin_staff',active:true};
const scope={stock:true,stockViewConfigured:true};
const staff=['A','B','C'].map(id=>({id,user_type:'installer',active:id!=='C'})).concat(profile);
const item={id:1,name:'P',qty:4,bookQty:6,reserved:2,cost:101,retailPrice:240,wholesalePrice:135,
 retailPriceSource:'cost',wholesalePriceSource:'configured',warehouses:[{id:8,qty:4,bookQty:6,reserved:2}]};

test('a salesperson can only choose the active members of their assigned team',()=>{
 const available=permissions=>selectableInstallers({...profile,permissions},staff).map(x=>x.id);
 assert.deepEqual(available({}),['A','B']);
 assert.deepEqual(available({installerIds:['B','C']}),['B']);
 assert.deepEqual(available({installerIds:[]}),[]);
 assert.deepEqual(available({installerIds:'B'}),[]);
 assert.deepEqual(selectableInstallers({...profile,active:false},staff),[]);
 assert.deepEqual(selectableInstallers({...profile,is_admin:true,permissions:{installerIds:[]}},staff).map(p=>p.id),['A','B']);
});
test('keeping the original appointment retains its original engineer, day and time together',()=>{
 const job={installerId:'A',installDate:'2026-12-19',installTime:'12:34:00'};
 assert.equal(originalAppointmentUnchanged(job,'A','2026-12-19','12:34'),true);
 for(const args of [['B','2026-12-19','12:34'],['A','2026-12-20','12:34'],['A','2026-12-19','12:35'],['A','','']]){
  assert.equal(originalAppointmentUnchanged(job,...args),false);
 }
 assert.equal(originalAppointmentUnchanged({installerId:'A'},'A','',''),true);
});
test('installation credentials do not imply material access',()=>{
 for(const permissions of [{},{stock:true},{stockViewConfigured:true}]){
  const engineer={...profile,user_type:'installer',permissions};
  assert.deepEqual(searchCategories(engineer),['all']);
  assert.equal(canOpenPage(engineer,'stock'),false);
  assert.equal(canOpenPage(engineer,'installations'),true);
 }
});
for(const mask of [0,1,2,3]){
 const wholesale=!!(mask&1),retail=!!(mask&2);
 const flags={...scope,stockWholesalePrice:wholesale,stockRetailPrice:retail,stockCost:true};
 const rights={cost:false,wholesale,retail};
 test('read-only engineer inventory and quick search honor price mask '+mask,()=>{
  const user={...profile,user_type:'installer',permissions:{...flags,sale:true,system:true,warehouse:true}};
  assert.deepEqual(stockPricePermissions(user),rights);
  assert.deepEqual(searchCategories(user),['all','products']);
  assert.equal(canOpenPage(user,'stock'),true);
  for(const page of ['warehouse','stockMovement','cash','sale','system','customers','users'])assert.equal(canOpenPage(user,page),false);
  const snapshot=cloudSnapshotAccess(user);
  assert.equal(snapshot.transactions,false);
  assert.equal(snapshot.customers,false);
  const allowed={id:1,qty:4,...(wholesale?{wholesalePrice:135}:{}),...(retail?{retailPrice:240}:{})};
  const verify=row=>verifyBalancePrices({pricePermissions:rights,products:[row]},'installer');
  assert.doesNotThrow(()=>verify(allowed));
  assert.throws(()=>verify({...allowed,cost:100}));
  assert.throws(()=>verify({...allowed,wholesalePriceSource:'cost'}));
  const [visible]=scopedSearchResults(user,'all',{available:['products'],products:[item]}).products;
  assert.equal('wholesalePrice' in visible,wholesale);
  assert.equal('retailPrice' in visible,retail);
  for(const key of ['cost','bookQty','reserved','wholesalePriceSource','retailPriceSource'])assert.equal(key in visible,false);
  assert.equal('reserved' in visible.warehouses[0],false);
 });
 test('stock price mask '+mask+' never changes sale type or warehouse duties',()=>{
  for(const role of ['wholesaleRep','retailRep','salesOffice']){
   const user={...profile,permissions:{...flags,[role]:true,sale:true,system:true}};
   assert.deepEqual(stockPricePermissions(user),rights);
   assert.equal(canOpenPage(user,'sale'),role!=='retailRep');
   assert.equal(canOpenPage(user,'system'),role!=='wholesaleRep');
   assert.equal(canOpenPage(user,'installations'),role!=='wholesaleRep');
  }
  const manager={...profile,user_type:'warehouse',permissions:flags};
  assert.deepEqual(stockPricePermissions(manager),rights);
  assert.equal(canOpenPage(manager,'warehouse'),true);
  assert.equal(canOpenPage(manager,'system'),false);
 });
}
