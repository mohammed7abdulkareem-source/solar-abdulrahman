// Run only with the isolated v4 browser fixture. The harness requires loopback
// PostgREST and a disposable ..._browser database and denies external requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {base,createHarness,ids,rpc,sql,scalar,cash} from './version4-browser-support.mjs';

const fixture=Date.now(),panel=fixture,battery=fixture+1;
const buyer='مكتب الضياء '+fixture,home='منزل النور '+fixture;
const day=sql("select greatest(coalesce(max(install_date),current_date),current_date)+2 from transactions");
const stock=id=>scalar('select qty from solar_private.warehouse_stocks where warehouse_id=1 and product_id='+id);
const receipt=id=>JSON.parse(sql('select to_jsonb(t) from transactions t where id='+Number(id)));
const h=await createHarness('sale-forms');
const byLabel=(page,name)=>page.getByLabel(name,{exact:true});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const checkbox=(page,name)=>page.getByRole('checkbox',{name,exact:true});

async function fixtureData(){
 sql(`begin;
  insert into products(id,name,code,category,qty,cost) values
   (${panel},'لوح شمسي 645W','PA-${panel}','ألواح',25,100000),
   (${battery},'بطارية 16KW/314AH','BA-${battery}','بطارية',12,1200000);
  insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
   values(1,${panel},25),(1,${battery},12)
   on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
  insert into customers(id,name,customer_type,owner_id) values
   (${panel},'${buyer}','wholesale','${ids.admin}'),(${battery},'${home}','system','${ids.admin}');
  commit;`);
 const system={kind:'system',mode:'credit',party:home,partyId:battery,warehouseId:1,
  installerId:ids.installer,customerAddress:'بغداد، الكرادة، شارع الجامعة',total:2200000,
  items:[{id:battery,qty:1,price:0},{id:panel,qty:3,price:0}],installDate:day};
 const save=installTime=>rpc('admin','solar_invoice_save',{request_id:randomUUID(),payload:{...system,installTime}});
 const other=await save('14:09'),current=await save('09:30');
 return {other,current};
}

async function totals(region,amount,count){
 const card=region.locator('.saleTotals');
 await card.waitFor();
 assert.ok(await card.getByText('السعر الإجمالي',{exact:true}).isVisible());
 assert.ok(await card.getByText('العدد الكلي',{exact:true}).isVisible());
 assert.deepEqual(await card.locator('bdi').allTextContents(),[amount,count]);
}
async function mobile(page,region){
 for(const [width,large] of [[320,true],[360,true],[390,false],[430,false],[768,false],[1366,false]]){
  await page.setViewportSize({width,height:844});
  await page.evaluate(large=>{
   document.body.dataset.solarText=large?'large':'standard';
   return document.fonts.ready;
  },large);
  const failures=await region.evaluate(box=>{
   const errors=[];
   if(document.documentElement.scrollWidth>innerWidth+1)errors.push('page');
   for(const el of box.querySelectorAll('button,input,textarea,select,.saleOption,.saleTotals,.invoiceBookings>div,.systemFormHeading')){
    if(!el.offsetHeight)continue;
    const r=el.getBoundingClientRect();
    if(r.left<-.5||r.right>innerWidth+.5||(!el.matches('input,select,textarea')&&el.scrollWidth>el.clientWidth+2))
     errors.push(el.getAttribute('aria-label')||el.className||el.textContent.slice(0,25));
    if(el.matches('input:not([type=checkbox]),textarea,select')&&parseFloat(getComputedStyle(el).fontSize)<16)
     errors.push(el.className+' zoom');
   }
   return errors;
  });
  assert.deepEqual(failures,[],'width '+width+' '+JSON.stringify(failures));
 }
 await page.setViewportSize({width:390,height:844});
}
async function keyboard(page,field,list=false){
 await field.focus();
 await page.evaluate(()=>{
  Object.defineProperties(visualViewport,{
   height:{configurable:true,value:384},offsetTop:{configurable:true,value:44}
  });
  visualViewport.dispatchEvent(new Event('resize'));
 });
 await page.waitForFunction(()=>!document.querySelector('.appMobileBar').getClientRects().length);
 for(const y of [44,16]){
  await page.evaluate(y=>{
   Object.defineProperty(visualViewport,'offsetTop',{configurable:true,value:y});
   visualViewport.dispatchEvent(new Event('scroll'));
  },y);
  await page.waitForFunction(()=>{
   const input=document.activeElement.getBoundingClientRect();
   const top=document.querySelector('.premiumTopbar').getBoundingClientRect().bottom;
   return input.top>=top-1&&input.bottom<=visualViewport.offsetTop+visualViewport.height+1;
  },null,{timeout:3000});
 }
 if(list)await page.waitForFunction(()=>{
  const list=document.querySelector('.deskCatalogList,.partySearchResults');
  return list?.getBoundingClientRect().bottom<=visualViewport.offsetTop+visualViewport.height+1;
 },null,{timeout:3000});
 await field.blur();
 await page.evaluate(()=>{
  delete visualViewport.height;delete visualViewport.offsetTop;
  visualViewport.dispatchEvent(new Event('resize'));
 });
 await page.waitForFunction(()=>document.querySelector('.appMobileBar').getClientRects().length);
}
async function save(page,label){
 const response=page.waitForResponse(r=>r.url().includes('/rpc/solar_invoice_save')&&r.request().method()==='POST');
 await button(page,label).click();
 const r=await response,body=await r.json();
 assert.equal(r.status(),200,JSON.stringify(body));
 return body;
}
async function edit(page,name){
 await page.goto(base+'/?section=salesHistory');
 const card=page.locator('.saleHistoryCard').filter({hasText:name}).first();
 await button(card,'تعديل الفاتورة').click();
 await page.locator('.receiptEditor .saleTotals').waitFor();
}
async function add(page,id,qty,price){
 await byLabel(page,'البحث عن مادة').fill(String(id));
 await page.locator('.deskProduct:not([disabled])').first().click();
 await page.locator('[data-quantity-id="'+id+'"]').fill(qty);
 await page.locator('[data-quantity-id="'+id+'"]').press('Enter');
 assert.ok(await page.locator('[data-invoice-price]').first().evaluate(el=>el===document.activeElement));
 await page.locator('[data-invoice-price]').first().fill(price);
}
async function wholesale(page){
 const editor=page.locator('.saleWorkspace');
 await editor.locator('.wholesaleInvoicePolicy[data-tier]').waitFor();
 assert.equal(await editor.locator('.deskHistory').count(),0);
 assert.equal(await page.getByText('الفواتير السابقة',{exact:true}).count(),0);
 assert.equal(await button(page,'تحديث الأسعار').count(),0);
 assert.equal(await byLabel(page,'المصاريف الإضافية').count(),0);
 assert.equal(await checkbox(page,'إضافة مصاريف').isChecked(),false);
 assert.equal(await page.locator('.warrantyFields').count(),0);
 await totals(editor,'0','0');
 await mobile(page,editor);
 await keyboard(page,editor.locator('.partySearch input'),true);
 await editor.locator('.partySearch input').fill(buyer);
 await page.getByRole('option').filter({hasText:buyer}).click();
 await keyboard(page,byLabel(page,'البحث عن مادة'),true);
 await add(page,panel,'3','150000');
 await add(page,battery,'2','1500000');
 await totals(editor,'3,450,000','5');
 const qty=editor.locator('[data-quantity-id="'+panel+'"]');
 await qty.fill('.5');
 await totals(editor,'3,075,000','2.5');
 await qty.fill('3.00001');
 await totals(editor,'3,450,001.5','5.00001');
 await qty.fill('3');
 await keyboard(page,qty);
 await keyboard(page,editor.locator('[data-invoice-price]').first());
 const expenses=checkbox(page,'إضافة مصاريف');
 await expenses.check();
 const amount=byLabel(page,'المصاريف الإضافية');
 await keyboard(page,amount);
 await amount.fill('25000');
 await totals(editor,'3,475,000','5');
 await expenses.uncheck();
 assert.equal(await amount.count(),0);
 await totals(editor,'3,450,000','5');
 await expenses.check();
 await amount.fill('25000');
 await checkbox(page,'المصاريف على حساب الزبون').uncheck();
 await totals(editor,'3,450,000','5');
 await editor.locator('.deskSummaryToggle').click();
 assert.equal(await editor.locator('[data-summary-label="مصاريف على الزبون"]').count(),0);
 assert.match(await editor.locator('[data-summary-label="مصاريف تخصم من الربح"]').innerText(),/25,000/);
 assert.match(await editor.locator('[data-summary-label="صافي ربح الفاتورة"]').innerText(),/725,000/);
 await checkbox(page,'إضافة ضمان للفاتورة').check();
 await editor.locator('.warrantyTerm input').first().fill('12');
 await keyboard(page,byLabel(page,'شروط الضمان'));
 await byLabel(page,'ملاحظات الفاتورة').fill('اختبار المسودة');
 await keyboard(page,byLabel(page,'ملاحظات الفاتورة'));
 await mobile(page,editor);
 await page.getByText('مسودة محفوظة على هذا الجهاز',{exact:true}).waitFor();
 await page.reload();
 await button(page,'استعادة المسودة').click();
 await editor.waitFor();
 assert.ok(await expenses.isChecked());
 assert.equal(await amount.inputValue(),'25,000');
 assert.equal(await checkbox(page,'المصاريف على حساب الزبون').isChecked(),false);
 assert.ok(await checkbox(page,'إضافة ضمان للفاتورة').isChecked());
 await totals(editor,'3,450,000','5');
 const saved=await save(page,'حفظ وإرسال للمخزن');
 const confirmation=page.locator('.invoiceSavedReceipt');
 await totals(confirmation,'3,450,000','5');
 const customerCopy=await h.report(page,page.context(),confirmation.locator('.reportExport').first(),'wholesale');
 assert.match(customerCopy,/3,450,000/);
 assert.doesNotMatch(customerCopy,/المصاريف الإضافية على الزبون|صافي ربح الفاتورة/);
 assert.match(customerCopy,/مجموع الكميات: <b[^>]*>5<\/b>/);
 assert.equal(await page.locator('.deskHistory').count(),0);
 const sale=receipt(saved.id);
 assert.deepEqual([sale.total,sale.cost,sale.profit,sale.expenses,sale.expenses_on_customer,sale.warehouse_status,sale.warranty.enabled],
  [3450000,2700000,725000,25000,false,'pending',true]);
 const quantities=[stock(panel),stock(battery)];
 await edit(page,buyer);
 assert.ok(await expenses.isChecked());
 assert.equal(await checkbox(page,'المصاريف على حساب الزبون').isChecked(),false);
 assert.equal(await checkbox(page,'تجهيز مباشر عند حفظ وصل الجملة').count(),0);
 assert.ok(await byLabel(page,'مخزن تجهيز الفاتورة').isDisabled());
 await expenses.uncheck();
 await button(page,'تراجع').click();
 assert.equal(await amount.inputValue(),'25,000');
 await checkbox(page,'المصاريف على حساب الزبون').check();
 await totals(editor,'3,475,000','5');
 await save(page,'حفظ التعديل');
 const revised=receipt(saved.id);
 assert.deepEqual([revised.total,revised.profit,revised.expenses_on_customer],[3475000,750000,true]);
 assert.deepEqual([stock(panel),stock(battery)],quantities);
 await page.goto(base+'/?section=sale');
 await byLabel(page,'طريقة الدفع').selectOption('cash');
 await add(page,panel,'1','150000');
 await checkbox(page,'تجهيز مباشر عند حفظ وصل الجملة').check();
 const direct=receipt((await save(page,'حفظ وتجهيز مباشر')).id);
 assert.deepEqual([direct.total,direct.expenses,direct.warehouse_status,direct.cash],[150000,0,'ready',true]);
 assert.deepEqual([stock(panel),stock(battery)],[quantities[0]-1,quantities[1]]);
}
async function system(page,{other,current}){
 const before=receipt(current.id),untouched=receipt(other.id),balance=[stock(panel),stock(battery)];
 await edit(page,home);
 const editor=page.locator('.systemAmendment');
 await editor.locator('.installationBookingAvailable').waitFor();
 assert.equal(await editor.locator('.installationCalendar').count(),0);
 await totals(editor,'2,200,000','4');
 assert.equal(await byLabel(page,'تعديل مصاريف التنصيب المعتمدة').count(),0);
 assert.ok(await byLabel(page,'مخزن تجهيز المنظومة').isDisabled());
 await keyboard(page,byLabel(page,'عنوان تعديل الفاتورة'));
 const time=byLabel(page,'ساعة تعديل التنصيب');
 await time.fill('15:00');
 await editor.locator('.installationBookingConflict').waitFor();
 const posted=h.calls.filter(c=>c.path.endsWith('/solar_invoice_save')).length;
 await button(page,'حفظ التعديل').click();
 await editor.getByRole('alert').filter({hasText:'الموعد محجوز'}).waitFor();
 assert.equal(h.calls.filter(c=>c.path.endsWith('/solar_invoice_save')).length,posted);
 await button(page,'جدول المواعيد').click();
 assert.equal(await editor.locator('.installationWeekDays button').count(),7);
 await mobile(page,editor);
 await editor.getByRole('button',{name:/اختيار موعد 17:09/}).click();
 await editor.locator('.installationBookingAvailable').waitFor();
 assert.equal(await time.inputValue(),'17:09');
 assert.equal(await editor.getByRole('alert').filter({hasText:'الموعد محجوز'}).count(),0);
 assert.equal(await editor.locator('.installationCalendar').count(),0);
 assert.ok(await button(page,'جدول المواعيد').evaluate(el=>el===document.activeElement));
 await time.fill('09:30');
 await editor.locator('.installationBookingAvailable').waitFor();
 await checkbox(page,'مصاريف التنصيب').check();
 const expense=byLabel(page,'تعديل مصاريف التنصيب المعتمدة');
 await expense.fill('120000');
 await editor.getByTestId('system-expense-difference').waitFor();
 await keyboard(page,expense);
 await checkbox(page,'مصاريف التنصيب').uncheck();
 await keyboard(page,byLabel(page,'تعديل سعر المنظومة'));
 await byLabel(page,'ملاحظات تعديل المنظومة').fill('تعديل الملاحظة فقط');
 await editor.locator('.purchaseDraftExport summary').click();
 const preview=await h.report(page,page.context(),editor.locator('.reportExport'),'system-edit');
 assert.match(preview,/تعديل الملاحظة فقط/);
 assert.match(preview,/09:30/);
 assert.match(preview,/مجموع الكميات: <b[^>]*>4<\/b>/);
 assert.match(preview,/2,200,000/);
 await save(page,'حفظ التعديل');
 const amended=receipt(current.id);
 for(const key of ['total','profit','cost','expenses','installation_expenses','install_date','install_time','installer_id','warehouse_id','warehouse_status'])
  assert.equal(amended[key],before[key],key);
 assert.equal(amended.notes,'تعديل الملاحظة فقط');
 assert.deepEqual(receipt(other.id),untouched);
 assert.deepEqual([stock(panel),stock(battery)],balance);
}
async function approvedExpense(page,id){
 // Simulate a picked invoice, then approve and reopen it with the real workflow.
 sql("update transactions set warehouse_status='ready' where id="+id);
 const balance=cash(ids.admin);
 const act=(action,payload={},actor='admin')=>rpc(actor,'solar_installation_action',{
  job_id:id,expected_revision:receipt(id).installation_revision,action,payload
 },204);
 await act('start',{},'installer');
 await act('complete',{checks:{materials:true,tested:true,handover:true},
  notes:'تقرير تجريبي',expenses:[{description:'تنصيب',amount:120000}]},'installer');
 await act('close',{amount:120000});
 await act('reopen');
 sql("update transactions set warehouse_status='pending' where id="+id);
 assert.equal(cash(ids.admin),balance-120000);
 await edit(page,home);
 const input=byLabel(page,'تعديل مصاريف التنصيب المعتمدة');
 const enabled=checkbox(page,'مصاريف التنصيب');
 assert.ok(await enabled.isChecked());
 assert.equal(await input.inputValue(),'120,000');
 await enabled.uncheck();
 assert.equal(await input.count(),0);
 await button(page,'تراجع').click();
 assert.equal(await input.inputValue(),'120,000');
 await byLabel(page,'ملاحظات تعديل المنظومة').fill('إبقاء المصاريف المعتمدة');
 await save(page,'حفظ التعديل');
 assert.equal(receipt(id).installation_expenses,120000);
 assert.equal(cash(ids.admin),balance-120000);
 await edit(page,home);
 await input.fill('70000');
 await save(page,'حفظ التعديل');
 assert.equal(receipt(id).installation_expenses,70000);
 assert.equal(cash(ids.admin),balance-70000);
 await edit(page,home);
 await enabled.uncheck();
 await save(page,'حفظ التعديل');
 assert.equal(receipt(id).installation_expenses,0);
 assert.equal(cash(ids.admin),balance);
}
async function newSystem(page){
 const before=stock(panel);
 await page.goto(base+'/?section=system');
 const form=page.locator('.azmSystemSale');
 await form.locator('.partySearch input').fill(home);
 await page.getByRole('option').filter({hasText:home}).click();
 await byLabel(page,'مهندس التنصيب').selectOption(ids.installer);
 await byLabel(page,'عنوان التنصيب').fill('عنوان التنصيب');
 await checkbox(page,'تحديد موعد التنصيب').check();
 await byLabel(page,'يوم التنصيب').fill(day);
 await byLabel(page,'ساعة التنصيب').fill('18:00');
 await form.locator('.installationBookingAvailable').waitFor();
 await button(page,'جدول المواعيد').click();
 // The 09:30 appointment ends at 12:30, too close to the 14:09 booking.
 await form.getByRole('button',{name:/اختيار موعد 17:09/}).waitFor();
 assert.equal(await form.getByRole('button',{name:/اختيار موعد 12:30/}).count(),0);
 assert.match(await form.locator('.invoiceBookings').innerText(),/أقل من ٣ ساعات/);
 await button(page,'إخفاء الجدول').click();
 await byLabel(page,'البحث عن مادة').fill(String(panel));
 await page.locator('.deskProduct:not([disabled])').first().click();
 await page.locator('[data-quantity-id="'+panel+'"]').fill('2');
 await form.getByTestId('system-materials-total').waitFor();
 const price=byLabel(page,'سعر المنظومة');
 await price.fill('400000');
 await keyboard(page,price);
 await mobile(page,form);
 await totals(form,'400,000','2');
 const result=await save(page,'حفظ المنظومة وإسناد التنصيب');
 await totals(page.locator('.systemSaleSaved'),'400,000','2');
 const record=receipt(result.id);
 assert.deepEqual([record.total,record.install_date,record.install_time,record.installation_expenses,record.warehouse_status],
  [400000,day,'18:00:00',0,'pending']);
 assert.equal(stock(panel),before-2);
}
async function restrictedSeller(){
 const account=fixture+2,name='مركز الأمل '+account;
 sql("insert into customers(id,name,customer_type,owner_id) values ("+account+",'"+name+"','system','"+ids.owner+"')");
 const created=await rpc('owner','solar_invoice_save',{request_id:randomUUID(),payload:{
  kind:'system',mode:'credit',party:name,partyId:account,warehouseId:1,installerId:ids.installer,
  customerAddress:'بغداد',total:240000,items:[{id:panel,qty:1,price:0}]
 }});
 const {page}=await h.open('owner','/?section=sale');
 await edit(page,name);
 const region=page.locator('.systemAmendment');
 await totals(region,'240,000','1');
 assert.equal(await checkbox(page,'مصاريف التنصيب').count(),0);
 assert.equal(await byLabel(page,'تعديل مصاريف التنصيب المعتمدة').count(),0);
 assert.equal(await checkbox(page,'تحديد موعد تعديل التنصيب').isChecked(),false);
 const before=receipt(created.id);
 await byLabel(page,'عنوان تعديل الفاتورة').fill('بغداد - الكرادة');
 await save(page,'حفظ التعديل');
 const after=receipt(created.id);
 assert.equal(after.customer_address,'بغداد - الكرادة');
 for(const key of ['cost','total','profit','installation_expenses','warehouse_id','warehouse_status','installer_id'])
  assert.equal(after[key],before[key],key);
 assert.equal(Object.hasOwn(h.calls.findLast(c=>c.path.endsWith('/solar_invoice_save')).body.payload,'requestedInstallationExpenses'),false);
}
async function priceRetry(page){
 let reject=true;
 h.setIntercept(async({route,call})=>{
  if(!reject||!call.path.endsWith('/solar_wholesale_pricing'))return false;
  await route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},json:{message:'تعذر تأكيد الأسعار الآن'}});
  return true;
 });
 await page.goto(base+'/?section=sale');
 const editor=page.locator('.saleWorkspace');
 await editor.locator('.salePriceError').waitFor();
 assert.ok(await button(editor,'حفظ وإرسال للمخزن').isDisabled());
 assert.equal(await button(editor,'تحديث الأسعار').count(),0);
 reject=false;
 await button(editor,'إعادة المحاولة').click();
 await editor.locator('.wholesaleInvoicePolicy[data-tier]').waitFor();
 await editor.locator('.salePriceError').waitFor({state:'detached'});
 assert.equal(await button(editor,'إعادة المحاولة').count(),0);
 h.setIntercept(null);
}
async function purchases(page){
 await page.goto(base+'/?section=purchase');
 await page.locator('.purchaseWorkspace').waitFor();
 await byLabel(page,'المصاريف الإضافية').waitFor();
 await page.locator('.deskHistory > summary').waitFor();
 assert.equal(await page.locator('.saleOption,.saleHeading,.saleTotals').count(),0);
}
try{
 const systems=await fixtureData();
 const {page}=await h.open('admin','/?section=sale');
 await wholesale(page);h.checks.wholesale=true;
 await system(page,systems);h.checks.system=true;
 await approvedExpense(page,systems.current.id);h.checks.approvedExpense=true;
 await newSystem(page);h.checks.newSystem=true;
 await priceRetry(page);h.checks.pricingRetry=true;
 await purchases(page);h.checks.purchases=true;
 await restrictedSeller();h.checks.restrictedSeller=true;
 await h.finish();
 console.log('PASS sale totals, keyboard, drafts, expense allocation, stock, appointment checks and system edits.');
}catch(e){await h.fail(e);throw e}finally{await h.close()}
