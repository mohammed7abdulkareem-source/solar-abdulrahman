// Run after the V4 invoice fixture. No saves or edits. The harness denies
// external traffic and redirects financial reads to a loopback PostgREST.
import assert from 'node:assert/strict';
import {createHarness,fingerprint,rpc,sql} from './version4-browser-support.mjs';
const h=await createHarness('workspace-speed');
const before=fingerprint();
const calls=(name,from=0)=>h.calls.slice(from).filter(c=>c.path.endsWith('/'+name));
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const customer=kind=>JSON.parse(sql(`select jsonb_build_object('name',c.name,'id',c.id) from public.transactions t
 join public.customers c on t.party_id=c.id
 where t.warehouse_status='pending' and t.kind='${kind}'
 order by t.id desc limit 1`));
async function report(section,kind){
 const start=h.calls.length,person=customer(kind);
 const {ctx,page}=await h.open('admin','/?section='+section);
 if(section==='customerDebts'){
  await page.locator('.accountOpenCustomer').first().waitFor();
  await page.getByLabel('بحث الأرصدة',{exact:true}).fill(person.name);
  await button(page,'فتح كشف حساب '+person.name).first().click();
 }else{
  await page.locator('.directoryList [role=option]').first().waitFor();
  await page.getByRole('combobox',{name:'بحث عميل الكشف'}).fill(person.name);
  await page.locator('[data-customer-key="'+person.id+'"]').click();
 }
 await page.getByRole('heading',{name:person.name,exact:true}).waitFor();
 await button(page,'كشف حساب').click();
 await page.locator('.customerStatementLedger .ledgerOpenReceipt').first().click();
 const edit=button(page,'تعديل وصل البيع').first();
 await edit.waitFor();
 for(const name of ['customers','solar_inventory','solar_staff_directory','solar_exchange_rate_get']){
  assert.equal(calls(name,start).length,0,section+' opened with '+name);
 }
 await edit.click();
 await page.locator('.receiptEditor .saleTotals').waitFor();
 if(kind==='system')assert.ok(await page.getByLabel('مهندس تعديل الفاتورة',{exact:true}).locator('option').count()>=2);
 else await page.locator('.wholesaleInvoicePolicy[data-tier]').waitFor();
 assert.equal(calls('solar_statement_sale_for_edit',start).length,1);
 assert.equal(calls('solar_staff_directory',start).length,kind==='system'?1:0);
 assert.equal(calls('solar_invoice_stock',start).length,0);
 assert.equal(calls('solar_inventory',start).filter(c=>c.body?.action==='catalog').length,1);
 assert.ok(calls('customers',start).length>=1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await ctx.close();
 h.checks[section]={edit:kind,onlyLoadsDirectoryOnEdit:true};
}
try{
 const badge=await rpc('admin','solar_notification_badge',{});
 const {page,ctx}=await h.open('admin','/?section=sale');
 await page.locator('.wholesaleInvoicePolicy[data-tier]').waitFor();
 const warehouses=page.locator('.warehouseLocationField select');
 await page.waitForFunction(()=>document.querySelector('.warehouseLocationField select')?.value);
 const stock=await rpc('admin','solar_invoice_stock',{invoice_kind:'sale'});
 assert.equal(await warehouses.inputValue(),String(stock.selectedWarehouseId));
 assert.equal(calls('solar_invoice_stock').length,1);
 assert.equal(calls('solar_wholesale_pricing').length,1);
 assert.equal(calls('solar_inventory').length,0);
 assert.equal(calls('solar_notification_badge').length,1);
 assert.equal(calls('solar_notifications').length,0);
 const expected=badge.unread>99?'99+':badge.unread?String(badge.unread):'';
 assert.equal((await page.locator('.notificationBell').innerText()).trim(),expected);
 const second=stock.warehouses.find(w=>w.active&&w.id!==stock.selectedWarehouseId);
 assert.ok(second,'two active warehouse fixture required');
 for(const id of [second.id,stock.selectedWarehouseId]){
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/rpc/solar_inventory')&&r.request().postDataJSON().payload.warehouseId===id);
  await warehouses.selectOption(String(id));
  assert.ok((await response).ok());
  assert.equal(await warehouses.inputValue(),String(id));
 }
 assert.equal(calls('solar_invoice_stock').length,1);
 assert.equal(calls('solar_inventory').length,2);
 const full=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().includes('/solar_notifications?'));
 await button(page,'فتح الإشعارات').click();
 assert.ok((await full).ok());
 await page.locator('.noticeTabs').waitFor();
 assert.ok(calls('solar_notifications').some(c=>c.method==='HEAD'));
 h.checks.sale={priceList:true,warehouseSwitches:2,exactBadge:true,inboxOnDemand:true};
 await ctx.close();
 await report('customerStatement','sale');
 await report('customerDebts','system');
 const mark=h.calls.length;
 const queue=await h.open('warehouse','/?section=warehouse');
 const first=queue.page.locator('[id^="warehouse-order-"]').first();
 await first.locator('.warehouseOrderCreator').waitFor();
 await queue.page.waitForFunction(()=>document.querySelector('.warehouseLocationField option[value="1"]'));
 const inventory=()=>calls('solar_inventory',mark);
 assert.equal(inventory().filter(c=>c.body.action==='stock').length,0);
 assert.ok(inventory().some(c=>c.body.action==='context'&&c.body.payload.replacementQueue));
 await first.locator('summary').click();
 const requested=queue.page.waitForResponse(r=>r.url().endsWith('/rpc/solar_inventory')&&r.request().method()==='POST'&&r.request().postDataJSON().action==='stock');
 await first.locator('.warehouseSaleEdit:not([disabled])').first().click();
 assert.ok((await requested).ok());
 await queue.page.locator('.warehouseMaterialEditor').waitFor();
 assert.equal(inventory().find(c=>c.body.action==='stock').body.payload.warehouseId,1);
 await queue.ctx.close();
 h.checks.warehouse={summaryOnly:true,editorLoadsSelectedStock:true};
 assert.equal(fingerprint(),before);
 await h.finish();
 console.log(JSON.stringify(h.checks));
}catch(e){await h.fail(e);throw e;}finally{await h.close();}
