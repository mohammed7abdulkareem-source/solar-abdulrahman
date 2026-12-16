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

test('notification search includes channel, editor and approved prices while preserving automatic cost privacy',()=>{
 const prices=(event,amount)=>({event,body:'secret',details:{type:event,currency:'IQD',updatedByName:'أحمد',
  items:[
   {name:'16KW',oldEnabled:true,oldMinPrice:140000.75,enabled:true,minPrice:amount,cost:96543,code:'secret'},
   {name:'20KW',oldEnabled:false,oldMinPrice:178987,enabled:false,minPrice:119876}
  ]}});
 const wholesale=prices('wholesale_prices_updated',149000),system=prices('system_prices_updated',155000);
 const rows=[wholesale,system];
 assert.deepEqual(searchNotifications(rows,'المفرد أحمد ١٥٥٬٠٠٠'),[system]);
 assert.deepEqual(searchNotifications(rows,'الجملة 149,000'),[wholesale]);
 assert.deepEqual(searchNotifications(rows,'احمد ١٤٠٬٠٠٠٫٧٥'),rows);
 assert.deepEqual(searchNotifications(rows,'تلقائي'),rows);
 for(const hidden of ['secret','96543','178987','119876'])assert.deepEqual(searchNotifications(rows,hidden),[]);
});
