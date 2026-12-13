// Requires a disposable solar_v4149_warehouse_browser clone with warehouse migrations.
// Browser requests stay on loopback PostgREST, with dedicated test-only roles and stock.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db,createHarness,ids,rpc,scalar,sql} from './version4-browser-support.mjs';
assert.equal(db,'solar_v4149_warehouse_browser');
const seed=Date.now(),main=scalar('select solar_private.primary_warehouse()'),other=scalar("select id from solar_private.warehouses where code='SAYADA'");
const worker=ids.warehouse,outsider=randomUUID(),buyer=randomUUID();
const panel=-seed,battery=panel-1,incoming=panel-2;
const names=['لوح 620 واط تجريبي','بطارية 16KW/314AH','انفيرتر تجريبي 6.6KW/IP66/HYBRID'];
const queue=who=>rpc(who,'solar_inbound_receipts',{action:'list'});
const stock=(id,field='qty',warehouse=main)=>scalar(`select coalesce((select ${field} from solar_private.warehouse_stocks where warehouse_id=${warehouse} and product_id=${id}),0)`);
const debt=()=>scalar(`select coalesce(sum(delta),0) from solar_private.supplier_fx_entries where supplier_id=${panel}`);
const forbidden=/PRIVATE-COMMERCIAL-NOTE|987,?654|197,?531|196,?421|سعر البيع|سعر الشراء|مجموع الأرباح|ربح الوصل|رصيد الزبون|كلفة المواد|\bIQD\b|\bUSD\b|د\.ع/;
const transferId=randomUUID();
async function fixtures(){
 const party='زبون اختبار المخزن '+String(seed).slice(-8);
 const supplier='مورد تجريبي '+String(seed).slice(-8);
 sql(`begin;
 update profiles set phone='07700101000' where id in ('${ids.admin}','${worker}') and coalesce(phone,'')='';
 insert into profiles(id,display_name,user_type,active,is_admin,permissions,phone) values
 ('${outsider}','مسؤول المخزن الآخر','warehouse',true,false,'{}','07700202000'),
 ('${buyer}','المشتري التجريبي','admin_staff',true,false,'{"purchase":true,"stock":true}','07700303000');
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values
 ('${worker}',array[${main}]::bigint[]),('${outsider}',array[${other}]::bigint[]),('${buyer}',array[${main}]::bigint[])
 on conflict(user_id) do update set warehouse_ids=excluded.warehouse_ids,all_warehouses=false;
 insert into solar_private.inbound_managers(warehouse_id,manager_id) values(${main},'${worker}') on conflict(warehouse_id) do update set manager_id=excluded.manager_id;
 insert into products(id,code,name,category,qty,cost) values
 (${panel},'W${seed}A','${names[0]}','ألواح',40,197531),
 (${battery},'W${seed}B','${names[1]}','بطاريات',20,196421),
 (${incoming},'W${seed}C','${names[2]}','انفيرتر',0,0);
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
 select ${main},id,qty from products where id in(${panel},${battery},${incoming})
 on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
 insert into customers(id,name,phone,customer_type,owner_id) values
 (${panel},'${party}','077${String(seed).slice(-8)}','wholesale','${ids.admin}');
 insert into suppliers(id,name,account_currency) values (${panel},'${supplier}','IQD');
 commit;`);
 const sale=await rpc('admin','solar_invoice_save',{request_id:randomUUID(),payload:{kind:'sale',mode:'credit',partyId:panel,party,warehouseId:main,notes:'PRIVATE-COMMERCIAL-NOTE',items:[{id:panel,qty:3,price:987654}]}});
 const purchase=await rpc(buyer,'solar_invoice_save',{request_id:randomUUID(),payload:{kind:'purchase',mode:'credit',partyId:panel,party:supplier,sourceCurrency:'IQD',warehouseId:main,items:[{id:incoming,qty:3,price:196421}]}});
 const intake=(await queue(worker)).rows.find(row=>row.sourceType==='purchase'&&String(row.sourceId)===String(purchase.id));
 assert.ok(intake);
 assert.equal(debt(),3*196421);
 assert.equal(stock(incoming),0);
 await rpc('admin','solar_inventory',{action:'transfer',request_id:transferId,payload:{fromId:main,toId:other,items:[{productId:battery,qty:5,revision:stock(battery,'revision')}]}});
 assert.equal(stock(battery,'reserved_qty'),5);
 assert.equal(stock(panel),37);
 const transfer=JSON.parse(sql(`select to_jsonb(t) from solar_private.stock_transfers t where id='${transferId}'`));
 return {sale,transfer,purchase,intake};
}
const button=(locator,name)=>locator.getByRole('button',{name,exact:true});
const noticeTypes=['warehouse_new','stock_transfer_pending','inbound_receipt_pending'];
function notices(rows){
 const refs=`job_id=${rows.sale.id} or stock_transfer_id='${rows.transfer.id}' or inbound_receipt_id='${rows.intake.id}'`;
 const all=JSON.parse(sql(`select json_agg(to_jsonb(n)) from solar_notifications n where ${refs}`));
 const own=all.filter(n=>n.user_id===worker);
 for(const type of noticeTypes)assert.equal(own.filter(n=>n.event===type).length,1,'missing or repeated warehouse notice '+type);
 assert.equal(all.some(n=>n.user_id===outsider),false);
 for(const n of own)assert.doesNotMatch(JSON.stringify([n.title,n.body,n.details]),forbidden);
 return Object.fromEntries(own.map(n=>[n.event,n.id]));
}
const h=await createHarness('warehouse-changes');
async function visual(page,label,focus){
 for(const width of [320,390,1366]){
  await page.setViewportSize({width,height:860});
  if(focus)await focus.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(80);
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('.warehouseQueueRow, .warehouseQueueRow button, .warehouseQueueRow textarea, .warehouseWorkTabs, .warehouseQueueTabs, .warehouseDevice button, .warehouseDevice, .dailyWarehouse, .warehouseOrderLine')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
  await page.screenshot({path:h.dir+'/'+label+'-'+width+'.png',animations:'disabled'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),label+' horizontal overflow '+width);
  assert.deepEqual(overflow,[],label+' controls overflow '+width);
  assert.doesNotMatch(await page.locator('.dailyWarehouse').innerText(),forbidden);
 }
 await page.setViewportSize({width:390,height:860});
 h.checks[label]=[320,390,1366];
}
async function openNotice(page,id,target){
 await button(page,'فتح الإشعارات').first().click();
 const notice=page.locator('.notificationList [data-notification-id="'+id+'"]');
 await notice.waitFor();
 assert.doesNotMatch(await notice.innerText(),forbidden);
 await notice.click();
 await target.waitFor();
 await target.locator('details[open]').waitFor();
 assert.equal(scalar("select count(*) from solar_notifications where id='"+id+"' and read_at is not null"),1);
}

async function deviceChecks(){
 const {page,ctx}=await h.open('warehouse','/?section=warehouse');
 await page.locator('.warehouseOrder').first().waitFor();
 await page.locator('.warehouseDeviceEnable:not([disabled])').waitFor();
 await visual(page,'landing');
 const panel=page.locator('.warehouseDevice');
 await panel.locator('.warehouseDeviceInfo').click();
 await panel.getByText('المخازن المسموحة',{exact:true}).waitFor({timeout:5500});
 assert.match(await panel.innerText(),/المخزن الرئيسي/);
 assert.doesNotMatch(await panel.innerText(),/صيادة/);
 await visual(page,'alerts');
 // Emulate browser denial on a fresh load. Never subscribe a live push endpoint.
 await ctx.addInitScript(()=>Object.defineProperty(Notification,'permission',{value:'denied',configurable:true}));
 await page.reload();
 await button(panel,'تشغيل الصوت').click();
 await panel.getByRole('status').waitFor();
 assert.equal(await page.evaluate(uid=>localStorage.getItem('solar-notification-sound:'+uid),worker),'on');
 assert.match(await panel.getByRole('status').innerText(),/تم تشغيل/);
 await button(panel,'تجربة الصوت').waitFor();
 h.checks.soundWithoutDevicePermission=true;
 await ongoingAlerts(page);
 await ctx.close();
}
async function ongoingAlerts(page){
 // Local WebSockets are disabled by the harness. Exercise the actual inbox
 // refresh path with new rows created after the manager has opened the app.
 await page.evaluate(()=>{
  window.__warehouseNotes=0;
  const start=OscillatorNode.prototype.start;
  OscillatorNode.prototype.start=function(...args){window.__warehouseNotes++;return start.apply(this,args);};
 });
 const sample=panel-3;
 sql(`begin;
  insert into products(id,code,name,qty,cost) values (${sample},'W${seed}D','لوح إضافي',20,197531);
  insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values (${main},${sample},20)
   on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
  commit;`);
 const sale=await rpc('admin','solar_invoice_save',{request_id:randomUUID(),payload:{kind:'sale',mode:'credit',partyId:panel,party:'زبون اختبار المخزن '+String(seed).slice(-8),warehouseId:main,items:[{id:sample,qty:1,price:987654}]}});
 async function openBanner(title,target,notes){
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const banner=page.locator('.noticeBannerBody').filter({hasText:title});
  await banner.waitFor({timeout:7500});
  assert.doesNotMatch(await banner.innerText(),forbidden);
  await page.waitForFunction(n=>window.__warehouseNotes===n,notes,{timeout:4500});
  assert.match(await banner.innerText(),/المخزن الرئيسي/);
  await page.screenshot({path:h.dir+(notes===3?'/sale-alert.png':'/transfer-alert.png'),animations:'disabled'});
  await banner.click();
  await target.locator('details[open]').waitFor({timeout:6000});
 }
 await openBanner(/وصل تجهيز جديد/,page.locator('#warehouse-order-'+sale.id),3);
 await page.waitForTimeout(1000);
 const request=await rpc('admin','solar_inventory',{action:'transfer',request_id:randomUUID(),payload:{fromId:main,toId:other,items:[{productId:sample,qty:1,revision:stock(sample,'revision')}]}});
 const transfer=page.locator('.sourceTransferOrder.highlighted').filter({has:page.locator('summary[aria-label="تفاصيل طلب النقل #'+request.receiptNo+'"]')});
 await openBanner(/طلب نقل جديد/,transfer,6);
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await page.waitForTimeout(300);
 assert.equal(await page.evaluate(()=>window.__warehouseNotes),6);
 assert.equal(await page.locator('.noticeBannerBody').count(),0);
 h.checks.arrivals={sale:true,transfer:true,tones:2};
}

async function otherWarehouse(records){
 const {ctx,page}=await h.open(outsider,'/?section=warehouse');
 await page.locator('.warehouseDailyOrders .warehouseEmpty').waitFor({timeout:10000});
 const alerts=page.locator('.warehouseDevice');
 await alerts.locator('.warehouseDeviceInfo').click();
 await alerts.getByText('المخازن المسموحة',{exact:true}).waitFor();
 assert.match(await alerts.innerText(),/صيادة/);
 assert.doesNotMatch(await alerts.innerText(),/المخزن الرئيسي/);
 assert.equal(await page.locator('#warehouse-order-'+records.sale.id).count(),0);
 assert.equal(await page.locator('#inbound-receipt-'+records.intake.id).count(),0);
 await page.locator('.warehouseWorkTabs button').filter({hasText:/طلبات النقل/}).click();
 await page.locator('.warehouseTransferQueue p.warehouseEmpty').filter({hasText:/لا توجد/}).waitFor({timeout:7500});
 assert.equal(await page.locator('.transferAmendBtn, .transferCancelBtn, .warehouseSaleCancel, .inboundCancelForm').count(),0);
 h.checks.excludesOtherWarehouses=true;
 await ctx.close();
}
async function cancelWithConfirmation(page,row,name,label){
 await button(row,'إلغاء الوصل').click();
 const form=row.locator('form').filter({has:page.locator('input[type="checkbox"]')});
 const submit=button(form,name);
 assert.equal(await submit.isDisabled(),true);
 await form.getByLabel('سبب الإلغاء',{exact:true}).fill('عُدِل عن الطلب، المواد باقية في المخزن الأصلي.');
 assert.equal(await submit.isDisabled(),true);
 await form.getByRole('checkbox').check();
 await visual(page,label,form);
 await submit.click();
 await row.waitFor({state:'detached'});
}
async function inboundFlow(page,row,{purchase,intake}){
 await cancelWithConfirmation(page,row,'تأكيد إلغاء الوصل','cancel-inbound');
 assert.equal(sql("select status from solar_private.inbound_receipts where id='"+intake.id+"'"),'cancelled');
 assert.equal(scalar('select count(*) from transactions where id='+purchase.id),0);
 assert.equal(debt(),0);
 assert.equal(stock(incoming),0);
 assert.ok(!(await queue(worker)).rows.some(r=>r.id===intake.id));
 h.checks.purchaseReversedWithoutPosting=true;
}
async function saleFlow(page,row,{sale}){
 await button(row,'تعديل المواد').click();
 const editor=row.locator('.warehouseMaterialEditor');
 await editor.getByLabel('عدد '+names[0],{exact:true}).fill('2');
 await visual(page,'edit-sale',editor);
 await button(editor,'حفظ 1 فقرة').click();
 await editor.waitFor({state:'detached'});
 assert.equal(stock(panel),38);
 assert.equal(scalar('select total from transactions where id='+sale.id),2*987654);
 await button(row,'إلغاء الوصل').click();
 await button(row,'تراجع').click();
 assert.equal(stock(panel),38);
 await cancelWithConfirmation(page,row,'تأكيد إلغاء الفاتورة','cancel-sale');
 assert.equal(stock(panel),40);
 assert.equal(scalar('select count(*) from transactions where id='+sale.id),0);
 assert.equal(scalar('select count(*) from solar_private.deleted_sales where invoice_id='+sale.id),1);
 assert.equal(scalar("select count(*) from solar_private.warehouse_audit where action='cancel' and actor_id='"+worker+"' and invoice_id="+sale.id),1);
 h.checks.saleRevisedAndReversed=true;
}
async function transferFlow(page,row){
 const previous=stock(panel);
 await button(row,'تعديل النقل').click();
 const form=row.locator('.transferAmend');
 await form.locator('[data-transfer-qty="'+battery+'"]').fill('٣');
 await form.locator('[data-transfer-search]').fill('W'+seed+'A');
 await form.locator('[data-transfer-add="'+panel+'"]').click();
 await form.locator('[data-transfer-qty="'+panel+'"]').fill('2');
 await form.getByLabel('سبب التعديل',{exact:true}).fill('تعديل كمية البطاريات وإضافة الألواح');
 await visual(page,'edit-transfer',form);
 await button(form,'حفظ التعديل').click();
 await form.waitFor({state:'detached'});
 assert.equal(stock(battery,'reserved_qty'),3);
 assert.equal(stock(battery),17);
 assert.equal(stock(panel,'reserved_qty'),2);
 assert.equal(stock(panel),previous-2);
 assert.equal(scalar("select count(*) from solar_private.stock_transfer_edits where transfer_id='"+transferId+"' and actor_id='"+worker+"'"),1);
 await row.locator('.transferCancelBtn').click();
 await form.getByLabel('سبب الإلغاء',{exact:true}).fill('توقف النقل وبقيت المواد في مخزن المصدر');
 await visual(page,'cancel-transfer',form);
 await button(form,'تأكيد الإلغاء').click();
 await form.waitFor({state:'detached'});
 assert.equal(sql("select status from solar_private.stock_transfers where id='"+transferId+"'"),'cancelled');
 assert.equal(stock(battery),20);
 assert.equal(stock(battery,'reserved_qty'),0);
 assert.equal(stock(panel),previous);
 assert.equal(stock(panel,'reserved_qty'),0);
 assert.equal(stock(battery,'qty',other),0);
 assert.equal(scalar("select count(*) from solar_notifications where stock_transfer_id='"+transferId+"' and user_id='"+ids.admin+"' and event='stock_transfer_cancelled'"),1);
 h.checks.transferAmendedAndReleased=true;
}
const operations=async()=>(await rpc('admin','solar_user_activity',{payload:{ownerId:worker}})).operations;
try{
 const records=await fixtures(),inbox=notices(records);
 const baseline=await operations();
 await deviceChecks();
 await otherWarehouse(records);
 const {page}=await h.open('warehouse','/?section=warehouse');
 const sale=page.locator('#warehouse-order-'+records.sale.id);
 const transfer=page.locator('.sourceTransferOrder.highlighted').filter({has:page.locator('summary[aria-label="تفاصيل طلب النقل #'+records.transfer.receipt_no+'"]')});
 const intake=page.locator('#inbound-receipt-'+records.intake.id);
 await openNotice(page,inbox.warehouse_new,sale);
 await visual(page,'sale',sale.locator('.warehousePrepareActions'));
 await saleFlow(page,sale,records);
 await openNotice(page,inbox.stock_transfer_pending,transfer);
 await visual(page,'transfer',transfer.locator('.transferAdjustments'));
 await transferFlow(page,transfer);
 await openNotice(page,inbox.inbound_receipt_pending,intake);
 await visual(page,'inbound',intake);
 await inboundFlow(page,intake,records);
 const after=await operations();
 const actions=['edited','cancelled','transfersEdited','transfersCancelled','inboundDeclined'];
 for(const key of actions)assert.equal(after.warehouse[key],baseline.warehouse[key]+1,key);
 const events=after.recent.slice(0,5);
 assert.deepEqual(events.map(e=>e.kind),['purchase_declined','transfer_cancel','transfer_edit','warehouse_cancel','warehouse_edit']);
 assert.ok(events.slice(-2).every(e=>e.archived));
 for(const event of events)assert.doesNotMatch(JSON.stringify(event),forbidden);
 h.checks.activityActions=actions;
 h.checks.notifications=true;
 await h.finish();
 console.log('PASS warehouse manager notices, sale correction and cancellation, transfer edits and released reservations, pending purchase cancellation, RTL 320/390/1366');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
