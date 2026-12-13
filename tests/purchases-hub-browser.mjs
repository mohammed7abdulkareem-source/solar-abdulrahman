// Disposable local database seeded from purchases-hub-browser-fixture.sql.
// No save, delete or external sharing. All database traffic stays on loopback.
import assert from 'node:assert/strict';
process.env.SOLAR_FIXTURE_DB ||= 'solar_v4148_purchase_browser';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3561';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3571';
const {base,createHarness,db,fingerprint,ids,sql}=await import('./version4-browser-support.mjs');
assert.equal(db,'solar_v4148_purchase_browser');
const h=await createHarness('purchases-hub');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const field=(scope,name)=>scope.getByLabel(name,{exact:true});
const route='/?section=purchasesHub';
const num=value=>Number(value.replaceAll(',',''));
const numbers=async loc=>(await loc.allTextContents()).map(num);
let revision=200;

async function layout(page,scope,label){
 for(const mode of ['premium','general']){
  await page.evaluate(({userId,mode,revision})=>{
   const layout={mode,revision,order:[],mobileColumns:3,desktopColumns:6};
   window.dispatchEvent(new CustomEvent('solar-section-layout',{detail:{userId,layout}}));
  },{userId:ids.admin,mode,revision:++revision});
  await page.waitForFunction(expected=>document.body.dataset.workspaceDesign===expected,mode);
  for(const width of [320,360,390,1366]){
   await page.setViewportSize({width,height:900});
   await scope.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const issues=await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('.purchasesHub, .invoiceWorkspace, .purchaseHubItems li, .purchaseHubSummary, .purchaseBlock, .deskSummary, .purchaseHubFilter, .deskTable, .deskTable tr, .purchaseHubOptions, .purchaseHubOverview, .purchaseHubTotal')];
    return [document.documentElement,...nodes].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2)
     .slice(0,4).map(el=>[el.className,el.clientWidth,el.scrollWidth]);
   });
   const test=mode+'-'+label+'-'+width;
   await page.screenshot({path:h.dir+'/'+test+'.png',animations:'disabled'});
   assert.deepEqual(issues,[],test+' horizontal overflow');
  }
 }
 await page.setViewportSize({width:390,height:920});
 h.checks[label+'Responsive']=true;
}
try{
 const before=fingerprint();
 const {page,ctx}=await h.open('admin',route);
 const hub=page.locator('[data-purchases-hub]');
 const cards=hub.locator('.purchaseHubReceipt');
 const count=async n=>{
  await hub.locator('.purchaseHubCount').filter({hasText:new RegExp('^'+n+' فاتورة')}).waitFor();
  assert.equal(await cards.count(),Math.min(20,n));
 };
 const totals=async expected=>assert.deepEqual(await numbers(hub.locator('.purchaseHubTotals bdi')),expected);
 const search=field(hub,'بحث المشتريات السابقة');
 const reset=()=>button(hub,'مسح التصفية').click();
 await count(23);await totals([11162500,29175]);
 await hub.locator('.purchaseStatus.direct').first().waitFor();
 await layout(page,hub.locator('.purchaseHubOverview'),'hub');
 await hub.locator('.purchaseHubMore').click();assert.equal(await cards.count(),23);
 await button(hub,'نقدي').click();await count(2);await totals([225000,21975]);
 await button(hub,'آجل').click();await count(21);await totals([10937500,7200]);
 await reset();
 await search.fill('بطارية 16kw');await count(3);await totals([29175]);
 await search.fill('مورد السوق');await count(2);await totals([362500]);
 await search.fill('#٢٣');await count(1);await totals([225000]);
 await search.fill('اسم غير موجود');await count(0);await totals([]);await reset();
 await button(hub,'تصفية المشتريات').click();
 const filters=hub.locator('.purchaseHubOptions');
 const day=sql("select (created_at at time zone 'Asia/Baghdad')::date from transactions where notes='qa4148-iqd'");
 await field(filters,'من تاريخ').fill(day);
 await field(filters,'إلى تاريخ').fill(day);await count(5);
 await layout(page,filters,'filters');
 await filters.getByRole('combobox',{name:'المخزن',exact:true}).selectOption({label:'المخزن الرئيسي'});await count(4);
 await filters.getByRole('combobox',{name:'عملة الشراء',exact:true}).selectOption('USD');await count(2);await totals([25575]);
 await filters.getByRole('combobox',{name:'حالة الاستلام',exact:true}).selectOption('pending');await count(1);await totals([3600]);
 await reset();await count(23);
 if(!await filters.isVisible())await button(hub,'تصفية المشتريات').click();
 await filters.getByRole('combobox',{name:'حالة الاستلام',exact:true}).selectOption('accepted');await count(1);await totals([137500]);
 await filters.getByRole('combobox',{name:'حالة الاستلام',exact:true}).selectOption('direct');await count(2);
 await reset();if(await filters.isVisible())await button(hub,'تصفية المشتريات').click();
 h.checks.filtersAndCurrencyTotals=true;
 const card=cards.nth(1),summary=card.locator('.purchaseHubSummary'),details=card.locator('.purchaseHubDetails');
 await summary.click();
 assert.match(await details.innerText(),/21,975/);
 assert.match(await details.innerText(),/دخول مباشر/);
 assert.equal(await details.locator('.purchaseHubItems li').count(),2);
 await layout(page,details.locator('.purchaseHubItems'),'items');
 if(!process.env.QUICK){
  await button(details,'معاينة وحفظ ومشاركة').click();
  const html=await h.report(page,ctx,details,'purchase');
  assert.match(html,/HYBRID-6.6KW/);
  assert.match(html,/21,975/);
  await page.evaluate(()=>{
   const open=window.open.bind(window);
   window.open=(...args)=>{
    const win=open(...args);
    if(win)win.print=()=>window.__printCalls++;
    return win;
   };
  });
  const printing=page.waitForEvent('popup');
  await button(details,'طباعة').click();
  const printed=await printing;
  await printed.locator('.pdfPage img').first().waitFor();
  await page.waitForFunction(()=>window.__printCalls===1);
  await printed.close();
  h.checks.print=true;
 }
 await summary.click();
 await cards.first().locator('.purchaseHubSummary').click();
 await button(hub,'تعديل الوصل رقم 23').click();
 const form=page.locator('.invoiceWorkspace');
 const qty=field(form,'الكمية — BMS');
 await qty.waitFor();
 assert.equal(num(await qty.inputValue()),1);
 await qty.fill('2');
 await button(form,'معاينة تعديل الشراء').click();
 const review=form.locator('[data-purchase-correction-review]');
 await review.waitFor();
 assert.ok(await button(form,'تأكيد تعديل الشراء').isEnabled(),await review.innerText());
 await layout(page,review,'correction');
 await qty.fill('1');await review.waitFor({state:'hidden'});
 await button(page,'رجوع إلى المشتريات').click();
 await count(23);
 await button(hub,'فاتورة شراء جديدة').click();
 await form.waitFor();
 const warehouse=field(form,'مخزن استلام المشتريات'),direct=field(form,'دخول مباشر');
 await direct.waitFor();assert.equal(await direct.isChecked(),false);
 await direct.check();await warehouse.selectOption('2');assert.equal(await direct.count(),0);
 await warehouse.selectOption('1');assert.equal(await direct.isChecked(),false);
 await layout(page,form.locator('.purchaseReceiving'),'new');
 await form.locator('.partySearch input').fill('السوق');
 await form.getByRole('option',{name:'مورد في السوق',exact:true}).click();
 await field(form,'صرف فاتورة الشراء').fill('1500');
 await field(form,'البحث عن مادة').fill('0481');
 await button(form,'إضافة BMS').click();
 await qty.fill('2');await field(form,'سعر الشراء — BMS').fill('225000');
 await field(form,'المصاريف الإضافية').fill('6000');
 await field(form,'ملاحظات الفاتورة').fill('مسودة اختبار');
 assert.match(await form.locator('.deskSummary').innerText(),/456,000/);
 await layout(page,form.locator('.deskItems'),'new-item');
 assert.equal(await form.locator('.reportButton.download').count(),0);
 const draft=form.locator('.purchaseDraftExport');
 await draft.locator('summary').click();
 await draft.locator('.reportButton.download:not([disabled])').waitFor({timeout:120000});
 if(!process.env.QUICK){
  const draftHtml=await h.report(page,ctx,draft,'draft');
  assert.match(draftHtml,/456,000/);
  assert.match(draftHtml,/مسودة اختبار/);
 }
 h.checks.previewEditAndDraft=true;
 await page.goto(base+'/?section=purchase&embedded=1');
 await page.locator('.deskHistory > summary').click();
 await count(23);await search.fill('BMS');await count(1);
 await cards.first().locator('.purchaseHubSummary').click();
 await button(hub,'تعديل الوصل رقم 23').click();
 await button(page,'معاينة تعديل الشراء').waitFor();
 h.checks.embeddedHistory=true;
 const {page:staff}=await h.open('owner',route);
 const allowed=staff.locator('[data-purchases-hub]');
 await allowed.waitFor();
 assert.equal(await button(allowed,'تعريف مادة جديدة').count(),0);
 await field(allowed,'بحث المشتريات السابقة').fill('ABDULRAHMAN');
 await allowed.locator('.purchaseHubEmpty').waitFor();
 await button(allowed,'فاتورة شراء جديدة').click();
 await staff.locator('.partySearch input').fill('ABDULRAHMAN');
 await staff.locator('.partySearchResults').waitFor();
 assert.equal(await staff.locator('.partySearchResults [role=option]').count(),0);
 const {page:denied}=await h.open('manager',route);
 await denied.waitForLoadState('networkidle');
 assert.equal(await denied.locator('[data-purchases-hub]').count(),0);
 assert.equal(fingerprint(),before);
 h.checks.permissionsAndNoFinancialMutation=true;
 await h.finish();
 console.log('PASS purchase filters, currencies, responsive RTL, receipts, edit preview, draft and access controls');
}catch(e){await h.fail(e);throw e}finally{await h.close()}
