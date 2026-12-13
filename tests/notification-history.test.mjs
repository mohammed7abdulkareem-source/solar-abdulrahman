import test from 'node:test';
import assert from 'node:assert/strict';
import {searchNotifications} from '../app/notification-history-data.mjs';
import {mergeNotificationRows,notificationReadBoundary} from '../app/notification-read-state.mjs';

test('notification search matches Arabic names and receipt digits without exposing hidden purchase fields',()=>{
 const receipt={title:'تَجهيز إيصال رقم ۳۲',body:'المبلغ ١٢٥٬٠٠٠ د.ع'};
 const purchase={event:'purchase_received',title:'hidden-title',body:'supplier-secret',details:{
  type:'purchase_received',warehouseName:'الرئيسي',items:[{name:'لوح 600W',brand:'FULLMAX',qty:20,cost:873514}]
 }};
 const rows=[receipt,purchase];
 assert.deepEqual(searchNotifications(rows,'ايصال #٣٢ 125000'),[receipt]);
 assert.deepEqual(searchNotifications(rows,'الرئيسي fullmax ٦٠٠w'),[purchase]);
 for(const query of ['hidden-title','supplier-secret','873514']){
  assert.deepEqual(searchNotifications(rows,query),[]);
 }
});

test('order and bulk-read boundary respect PostgreSQL sub-millisecond times before UUID ties',()=>{
 const older={id:'f',created_at:'2026-12-13T10:11:12.100001+00:00'};
 const recent={id:'a',created_at:'2026-12-13T10:11:12.100024+00:00'};
 const tied={...recent,id:'c'};
 assert.deepEqual(mergeNotificationRows([older,recent],[tied,recent]),[tied,recent,older]);
 assert.equal(notificationReadBoundary([older,recent]),recent.created_at);
});
