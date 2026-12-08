import assert from 'node:assert/strict';
import {test} from 'node:test';
import {profitNotificationTarget,profitNoticeURL,readProfitLocation} from '../app/profit-notification-route.mjs';
import {workspaceURL} from '../app/workspace-history.mjs';

const id='f0000000-0000-4000-8000-000000000001';

test('profit notices identify the selected request and preserve ordinary settlement deep links',()=>{
 for(const event of ['profit_transfer_requested','profit_transfer_decided']){
  const target=profitNotificationTarget({event,profit_transfer_request_id:id});
  assert.deepEqual(target,{tab:'transfers',requestId:id});
  const url=profitNoticeURL(target,'https://solar.test/?section=warehouse&job=100&utm_medium=pwa');
  assert.deepEqual(readProfitLocation(url.search),target);
  assert.equal(url.searchParams.has('job'),false);
  assert.equal(url.searchParams.get('utm_medium'),'pwa');
  const next=new URL(workspaceURL('cash',url.href),url);
  assert.equal(next.searchParams.has('profitTab'),false);
  assert.equal(next.searchParams.has('profitRequest'),false);
 }
 const settlement=profitNotificationTarget({event:'profit_settlement_approved',profit_transfer_request_id:id});
 assert.deepEqual(settlement,{tab:'settlements',requestId:''});
 assert.deepEqual(readProfitLocation(profitNoticeURL(settlement,'https://solar.test').search),settlement);
 assert.equal(profitNotificationTarget({event:'stock_transfer_pending',profit_transfer_request_id:id}),null);
});

test('malformed, stale or unrelated request parameters cannot select another resource',()=>{
 for(const request of [null,'','bad','------------------------------------','x='+id]){
  const notice={event:'profit_transfer_requested',profit_transfer_request_id:request};
  const target=profitNotificationTarget(notice);
  assert.deepEqual(target,{tab:'transfers',requestId:''});
  assert.equal(profitNoticeURL(target,'https://solar.test').searchParams.has('profitRequest'),false);
 }
 assert.deepEqual(readProfitLocation('?section=profit&profitTab=transfers&profitRequest=bad'),{tab:'transfers',requestId:''});
 assert.deepEqual(readProfitLocation('?section=profit&profitTab=settlements&profitRequest='+id),{tab:'settlements',requestId:''});
 assert.deepEqual(readProfitLocation('?section=cash&profitTab=transfers&profitRequest='+id),{tab:undefined,requestId:''});
});
