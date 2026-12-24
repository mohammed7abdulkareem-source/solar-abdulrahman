// Run only on a migrated loopback fixture (admin + two active users, stock
// and posted sales). No invoice, price or announcement is submitted.
import assert from 'node:assert/strict';
import {createHarness,db} from './version4-browser-support.mjs';

assert.match(db,/^solar_v4[34]\w*_browser$/);
const h=await createHarness('reports-pricing-drafts');
const clicked=(page,name)=>page.getByRole('button',{name,exact:true}).click();
const called=(from,endpoint)=>h.calls.slice(from).some(c=>c.path.endsWith('/'+endpoint));
try{
 const {page,ctx}=await h.open('admin','/?section=profit');
 await page.locator('.marginNet').waitFor();
 assert.ok(!called(0,'transactions')&&!called(0,'solar_inventory')&&!called(0,'solar_staff_directory'));
 assert.ok(!called(0,'solar_exchange_rate_get'));
 await page.locator('[data-profit-scope="company-all-time"]').click();
 await clicked(page,'حسب الزبون');
 await page.locator('.receiptLookupRow').first().click();
 await page.locator('.receiptLookupEntry').first().waitFor();
 await h.layout(page,'customer',page.locator('.receiptLookupHead'));
 await clicked(page,'حسب الوصل');
 await page.locator('.receiptLookupEntry').first().waitFor();
 await page.getByLabel('بحث الأرباح باسم الزبون أو رقم الوصل').fill('#٩٩٩٩٩٩٩٩٩٩٩٩');
 await page.getByText(/لا توجد وصولات مطابقة/).waitFor();
 await clicked(page,'المحصلة');
 await clicked(page,'تسويات المستخدمين');
 await page.locator('.staffProfit').waitFor();
 assert.ok(called(0,'solar_staff_directory'));
 await clicked(page,'تقارير الأرباح');
 await clicked(page,'المبيعات والمنظومات');
 await clicked(page,'تحويل الأرباح لمستخدم آخر');
 await page.locator('.profitTransferPanel select option').nth(1).waitFor({state:'attached'});
 await ctx.close();

 const start=h.calls.length;
 const price=await h.open('admin','/?section=wholesalePricing');
 const first=price.page.locator('[data-price-product]').first();
 await first.waitFor();
 assert.ok(!called(start,'solar_profit_basis_users'));
 for(const channel of ['wholesale','trade','system']){
  const cell=first.locator('[data-price-channel="'+channel+'"]');
  await cell.getByRole('textbox').fill('1234567');
  await cell.getByRole('checkbox').check();
 }
 await h.layout(price.page,'prices',first);
 assert.equal(await price.page.getByRole('button',{name:'إلزام الجملة'}).count(),0);
 assert.equal(await price.page.locator('.wpTabs button').count(),2);
 await clicked(price.page,'أساس الربح');
 await price.page.locator('.wpBasisPanel .wpScopeUsers').waitFor();
 await clicked(price.page,'الأسعار');
 assert.equal(await first.locator('.wpPriceCell input[type=checkbox]:checked').count(),3);
 await first.locator('.wpEditMeta button').click();
 assert.equal(await price.page.locator('.wpEditMeta').count(),0);
 await price.ctx.close();

 const admin=await h.open('admin','/');
 await clicked(admin.page,'فتح الإشعارات');
 await clicked(admin.page,'إرسال إشعار');
 await admin.page.getByLabel('عنوان إشعار الإدارة').fill('معاينة فقط');
 await admin.page.getByLabel('رسالة الإدارة').fill('رسالة تجريبية');
 await clicked(admin.page,'معاينة الإشعار');
 await admin.page.locator('.adminAnnouncementPreview').waitFor();
 await clicked(admin.page,'تحديد أسماء');
 for(const i of [0,1])await admin.page.locator('.recipientList input').nth(i).check();
 await clicked(admin.page,'معاينة الإشعار');
 const preview=admin.page.locator('.adminAnnouncementPreview');
 await preview.waitFor();
 assert.match(await preview.textContent(),/إدارة الشركة/);
 assert.equal(await admin.page.locator('.recipientChips button').count(),2);
 await h.layout(admin.page,'preview',preview);
 assert.ok(!h.calls.some(c=>c.path.endsWith('/solar_admin_announcement')&&c.body.action==='send'));
 await admin.ctx.close();

 for(const kind of ['sale','purchase','system']){
  const start=h.calls.length;
  const {page:p,ctx:c}=await h.open('admin','/?section='+kind);
  await p.locator('[data-invoice-search]').first().click();
  await p.locator('.deskProduct').first().click();
  assert.ok(!called(start,'transactions')&&!called(start,'transaction_items'));
  const input=p.locator('.invoiceWorkspace textarea').first();
  await c.setOffline(true);
  await p.waitForFunction(()=>!navigator.onLine);
  await input.fill('اختبار انقطاع الاتصال '+kind);
  await p.waitForFunction(kind=>Object.keys(localStorage).some(k=>k.startsWith('solar-invoice-draft-v1:')&&
   k.endsWith(':'+kind)&&JSON.parse(localStorage[k]).data.notes.includes(kind)),kind);
  assert.ok(await p.locator('.deskSave').isDisabled());
  await c.setOffline(false);
  await p.reload();
  await clicked(p,'استعادة المسودة');
  assert.equal(await input.inputValue(),'اختبار انقطاع الاتصال '+kind);
  await input.fill('مغادرة فورية');
  await p.reload();
  await p.locator('.draftRecovery').waitFor();
  await clicked(p,'استعادة المسودة');
  assert.equal(await input.inputValue(),'مغادرة فورية');
  await p.reload();
  await clicked(p,'بدء فاتورة جديدة');
  await p.locator('[data-invoice-search]').first().waitFor();
  await c.close();
 }
 await h.finish();
}catch(error){
 await h.fail(error);
 throw error;
}finally{await h.close();}
