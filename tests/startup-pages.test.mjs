import test from 'node:test';
import assert from 'node:assert/strict';
import {needsCloudSnapshot,workspaceSnapshotScope} from '../app/startup-pages.mjs';
test('sections backed by scoped APIs open independently; financial editors wait for complete shared data',()=>{
 for(const page of ['home','salesHistory','paymentHistory','systemPayment','customerPayment','deletionRequests','cash','installations','warehouse','capital','userActivity','customers','customerCreate'])assert.equal(needsCloudSnapshot(page),false,page);
 for(const page of ['sale','system','purchase','products','profit','customerStatement'])assert.equal(needsCloudSnapshot(page),true,page);
});

test('only the columns dashboard needs shared balances and purchases request a narrow snapshot',()=>{
 for(const mode of [undefined,'general','groups','premium','office','solar'])assert.equal(workspaceSnapshotScope('home',mode),'none');
 assert.equal(workspaceSnapshotScope('home','columns'),'full');
 for(const page of ['installations','stock','warehouse','userActivity','paymentHistory','customerPayment','systemPayment','deletionRequests'])assert.equal(workspaceSnapshotScope(page,'columns'),'none',page);
 for(const page of ['purchase','purchasesHub'])assert.equal(workspaceSnapshotScope(page),'purchases',page);
 for(const page of ['supplierPayment','supplierStatement','suppliers'])assert.equal(workspaceSnapshotScope(page),'full',page);
 for(const page of ['system','salesHistory','customerStatement','customers','customerCreate','customerDebts'])assert.equal(workspaceSnapshotScope(page),'directory',page);
 for(const page of ['cash','capital'])assert.equal(workspaceSnapshotScope(page),'finance',page);
 for(const page of ['products','brands'])assert.equal(workspaceSnapshotScope(page),'catalog',page);
 assert.equal(workspaceSnapshotScope('sale'),'wholesale');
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
