import test from 'node:test';
import assert from 'node:assert/strict';
import {canDeleteSale,canOpenPage,representativeCustomerType} from '../app/access-utils.mjs';
import {canReadPaymentKind} from '../app/record-browser-utils.mjs';
import {allowedSaleHistoryKinds} from '../app/sales-read-scope.mjs';
import {cloudSnapshotAccess} from '../app/cloud-snapshot-access.mjs';

for(const [role,kind,type] of [
 ['wholesaleRep','sale','wholesale'],
 ['retailRep','system','system']
]){
 test(role+' can follow own sales and any applicable installations without inherited payment or deletion permissions',()=>{
  // Even a stale snapshot containing grants from a previous account role
  // must only expose the current representative's channel.
  const user={id:'seller',active:true,user_type:'admin_staff',permissions:{
   [role]:true,customerCreate:true,salesHistory:true,sale:true,system:true,stock:true,
   salesDeleteOwn:true,deletionRequests:true,installations:true,cash:true,purchase:true
  }};
  assert.equal(representativeCustomerType(user),type);
  assert.deepEqual(allowedSaleHistoryKinds(user),[kind]);
  assert.deepEqual(cloudSnapshotAccess(user).transactionKinds,[kind]);
  assert.equal(cloudSnapshotAccess(user).staff,kind==='system');
  assert.equal(canOpenPage(user,'customers'),true);
  assert.equal(canOpenPage(user,'customerCreate'),true);
  assert.equal(canOpenPage(user,'installations'),kind==='system');
  assert.equal(canOpenPage({...user,permissions:{...user.permissions,system:false}},'installations'),false);
  for(const page of ['paymentHistory','deletionRequests','tahseel','cash','warranty']){
   assert.equal(canOpenPage(user,page),false,page);
  }
  for(const payment of ['system_payment','customer_payment'])assert.equal(canReadPaymentKind(user,payment),false);
  assert.equal(canDeleteSale(user,user.id,kind),false);
  assert.equal(canDeleteSale(user,user.id),false);
  assert.equal(canOpenPage({...user,active:false},kind),false);
 });
}

test('existing office users keep their independent workflows',()=>{
 const user={id:'staff',active:true,user_type:'admin_staff',permissions:{
  system:true,customerCreate:true,wholesaleRep:false,retailRep:false
 }};
 assert.equal(representativeCustomerType(user),null);
 assert.equal(canOpenPage(user,'installations'),true);
 assert.equal(canOpenPage(user,'paymentHistory'),true);
 assert.equal(canDeleteSale(user,user.id,'system'),true);
});
