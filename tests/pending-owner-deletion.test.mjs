import test from 'node:test';
import assert from 'node:assert/strict';
import {canDeleteSale} from '../app/access-utils.mjs';
import {accountAccess} from '../app/user-admin-permissions.mjs';

const staff={id:'owner',active:true,is_admin:false,user_type:'admin_staff'};
const pending={created_by:staff.id,warehouse_status:'pending',warehouse_revision:0,canDelete:true};
const scheduled={...pending,installation_status:'pending',installer_id:'engineer',install_date:'2026-12-19'};
for(const [role,kind] of [['wholesaleRep','sale'],['retailRep','system'],['salesOffice','sale'],['salesOffice','system']]){
 test(role+' only has a cancellation action for their own unprepared '+kind,()=>{
  const profile={...staff,permissions:accountAccess(role,{},null).permissions};
  const row=kind==='sale'?pending:scheduled;
  const visible=receipt=>canDeleteSale(profile,profile.id,kind,receipt);
  assert.equal(visible(row),true);
  assert.equal(visible(),false);
  assert.equal(canDeleteSale(profile,'other',kind,row),false);
  assert.equal(canDeleteSale({...profile,active:false},profile.id,kind,row),false);
  for(const patch of [
   {assignedReceipt:true},{operationalOwnerId:'recipient'},{created_by:'other'},
   {warehouseStatus:'ready'},{warehouse_status:'ready'},{warehouse_status:null},
   {warehouse_revision:2},{warehouse_prepared_by:'manager'},{canDelete:false},
   {profit_settlement_id:'settlement'},{profit_supplier_settlement_id:'other'}
  ])assert.equal(visible({...row,...patch}),false,JSON.stringify(patch));
  if(kind==='system'){
   assert.equal(visible({...row,install_date:null}),true);
   assert.equal(visible({...row,installation_expenses:1200}),false);
   for(const installation_status of ['in_progress','completed','closed'])assert.equal(visible({...row,installation_status}),false);
  }else assert.equal(visible({createdBy:staff.id,warehouseStatus:'pending',warehouseRevision:0}),true);
 });
}
test('the ability to review a prepared receipt still requires approval privileges',()=>{
 const ready={...scheduled,warehouse_status:'ready'};
 for(const role of ['retailViewer','wholesaleViewer','wholesaleRep']){
  const profile={...staff,permissions:accountAccess(role,{},null).permissions};
  assert.equal(canDeleteSale(profile,staff.id,'system',scheduled),false);
 }
 const ordinary={...staff,permissions:{system:true}};
 assert.equal(canDeleteSale(ordinary,staff.id,'system',ready),false);
 assert.equal(canDeleteSale({...ordinary,permissions:{system:true,deletionRequests:true}},staff.id,'system',ready),true);
 assert.equal(canDeleteSale({...staff,is_admin:true},'other','system',ready),true);
});
