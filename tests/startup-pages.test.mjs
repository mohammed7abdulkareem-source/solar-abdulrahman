import test from 'node:test';
import assert from 'node:assert/strict';
import {needsCloudSnapshot,workspaceSnapshotScope,watchPageRate,readsInitialRate} from '../app/startup-pages.mjs';
test('sections backed by scoped APIs open independently; editors wait for their required directory',()=>{
 for(const page of ['home','profit','salesHistory','paymentHistory','systemPayment','customerPayment','deletionRequests','cash','installations','warehouse','capital','userActivity','customers','customerCreate','customerDebts','customerStatement'])assert.equal(needsCloudSnapshot(page),false,page);
 for(const page of ['sale','system','purchase','products'])assert.equal(needsCloudSnapshot(page),true,page);
});

test('only the columns dashboard needs shared balances and purchases request a narrow snapshot',()=>{
 for(const mode of [undefined,'general','groups','premium','office','solar'])assert.equal(workspaceSnapshotScope('home',mode),'none');
 assert.equal(workspaceSnapshotScope('home','columns'),'dashboard');
 for(const page of ['installations','stock','warehouse','userActivity','paymentHistory','customerPayment','systemPayment','deletionRequests'])assert.equal(workspaceSnapshotScope(page,'columns'),'none',page);
 assert.equal(workspaceSnapshotScope('purchasesHub'),'purchases');
 assert.equal(workspaceSnapshotScope('purchase',undefined,true),'purchases');
 for(const page of ['purchase','sale','system'])assert.equal(workspaceSnapshotScope(page),page+'Form',page);
 assert.equal(workspaceSnapshotScope('supplierPayment'),'paymentSuppliers');
 for(const page of ['supplierStatement','suppliers'])assert.equal(workspaceSnapshotScope(page),'supplierAccounts',page);
 assert.equal(workspaceSnapshotScope('salesHistory'),'directory');
 for(const page of ['customerStatement','customerDebts'])assert.equal(workspaceSnapshotScope(page),'none',page);
 assert.equal(workspaceSnapshotScope('cash'),'finance');
 assert.equal(workspaceSnapshotScope('capital'),'capital');
 assert.equal(workspaceSnapshotScope('brands'),'brands');
 assert.equal(workspaceSnapshotScope('products'),'catalog');
 assert.equal(workspaceSnapshotScope('customers'),'customerReport');
 assert.equal(workspaceSnapshotScope('customerCreate'),'newCustomer');
 assert.equal(workspaceSnapshotScope('profit'),'profit');
 assert.equal(workspaceSnapshotScope('tahseel'),'quote');
});

test('initial exchange-rate probe avoids a duplicate fetch and real changes invalidate prices',async t=>{
 const original=globalThis.window;
 globalThis.window=new EventTarget();
 t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original;});
 const {publishValuation,VALUATION_EVENT}=await import('../app/valuation-events.mjs?startup');
 const seen=[];
 window.addEventListener(VALUATION_EVENT,event=>seen.push(event.detail.revision));
 publishValuation({revision:5},{initialProbe:true});
 publishValuation({revision:5},{initialProbe:true});
 assert.deepEqual(seen,[]);
 publishValuation({revision:6},{initialProbe:true});
 publishValuation({revision:7});
 assert.deepEqual(seen,[6,7]);
});

test('historical reports and the default home have no live exchange-rate timer',()=>{
 for(const name of ['home','profit','users','userActivity','warehouse','updates','installations','paymentHistory','customerStatement','customerDebts']){
  assert.equal(watchPageRate(name,'general'),false,name);
 }
 for(const name of ['purchase','supplierPayment','exchangeRate']){
  assert.equal(watchPageRate(name),true);
  assert.equal(readsInitialRate(name),true);
 }
 assert.equal(watchPageRate('home','columns'),true);
 for(const name of ['stock','wholesalePricing','system','sale']){
  assert.equal(watchPageRate(name),true);
  assert.equal(readsInitialRate(name),false);
 }
});
