import test from 'node:test';
import assert from 'node:assert/strict';
import {installationProgress,installationApproval} from '../app/installation-progress.mjs';

const sample={
 warehouseStatus:'ready',installationStatus:'completed',canManage:true,canCloseFile:true,
 installerId:'engineer',installationReport:{submittedAt:'2026-12-19',expenseTotal:120000},
 installationPaidExpenses:50000,installationExpenses:50000
};

test('assigned installations reach approval only after dispatch and the engineer report stage',()=>{
 const stages=job=>installationProgress({...sample,...job});
 const blocked=stages({warehouseStatus:'pending',installationStatus:'pending'});
 assert.equal(blocked.step,'dispatch');
 assert.equal(blocked.canApprove,false);
 assert.deepEqual(blocked.stages.map(([id])=>id),['dispatch','field','review','closed']);
 for(const installationStatus of ['pending','in_progress']){
  assert.equal(stages({installationStatus}).step,'field');
  assert.equal(stages({installationStatus}).canApprove,false);
 }
 assert.equal(stages({installationStatus:'in_progress',installationReview:{status:'returned'}}).returned,true);
 assert.equal(stages({}).step,'review');
 assert.equal(stages({}).canApprove,true);
 for(const patch of [{canManage:false},{canCloseFile:false},{warehouseStatus:'pending'},{installationStatus:'closed'}]){
  assert.equal(stages(patch).canApprove,false);
 }
 assert.equal(stages({installationStatus:'closed'}).step,'closed');
});

test('the direct path without an assigned engineer does not invent a report or field stage',()=>{
 const job={...sample,installerId:null,installationReport:{},installationStatus:'pending'};
 const {step,stages,report,canApprove}=installationProgress(job);
 assert.deepEqual(stages.map(([id])=>id),['dispatch','review','closed']);
 assert.deepEqual([step,report,canApprove],['review',false,true]);
 assert.equal(installationProgress({...job,warehouseStatus:'pending'}).canApprove,false);
 assert.equal(installationProgress({...job,canCloseFile:false}).canApprove,false);
 assert.equal(installationApproval(job,'0').proposal,null);
});

test('the preview separates the proposed amount, cash movement and final profit on a reopened file',()=>{
 const financials={beforeInstallation:700000};
 const review=amount=>installationApproval(sample,amount,financials);
 assert.deepEqual(review('١٢٠٬٠٠٠'),{amount:120000,paid:50000,change:70000,proposal:120000,valid:true,net:580000});
 assert.equal(review('50000').change,0);
 assert.equal(review('50000').net,650000);
 assert.equal(review('49000.75').change,-999.25);
 assert.equal(review('50000.01').change,.01);
 assert.equal(review('750000').net,-50000);
 assert.equal(installationApproval(sample,'10000',null).net,null);
 // Only the amount previously paid out affects the cashbox.
 assert.equal(installationApproval({...sample,installationPaidExpenses:35000},'55000').change,20000);
});

test('an explicit zero reverses paid expenses, but a missing or invalid amount cannot be approved',()=>{
 const zero=installationApproval(sample,'0',{beforeInstallation:300000});
 assert.deepEqual(zero,{amount:0,paid:50000,change:-50000,proposal:120000,valid:true,net:300000});
 for(const input of ['',null,' ','-1','1,000,000,001','.','لا يوجد']){
  const result=installationApproval(sample,input,{beforeInstallation:300000});
  assert.equal(result.valid,false);
  assert.equal(result.change,null);
  assert.equal(result.net,null);
 }
});
