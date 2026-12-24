// Disposable migrated loopback fixture with product 42602 in two warehouses.
// Simulate only account provisioning in Auth. The wizard, inventory, invoice
// prices and permissions all use the migrated database.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHarness,db,ids,sql,rpc} from './version4-browser-support.mjs';

assert.match(db,/^solar_v44\w*_browser$/);
const productId=42602;
const find=data=>data.products.find(row=>row.id===productId);
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const adminCall=(action,key,payload)=>JSON.parse(sql(
 "select public.solar_admin_user_wizard('"+ids.admin+"',"+quote(action)+","+
 (key?quote(key):'null')+","+quote(JSON.stringify(payload))+"::jsonb)"));
const created=new Set();
async function adminHandler(body){
 const {action,request_id:key,password,...input}=body;
 if(action==='directory')return {ok:true,...adminCall(action,null,{})};
 if(action==='save_details'){
  assert.ok(!input.user_id&&password.length>=12);
  assert.match(key,/^[\da-f-]{36}$/);
  created.add(key);
  sql("insert into public.profiles(id,display_name,active,is_admin,user_type,permissions) values ("+
   quote(key)+",'حساب تجريبي',false,false,'admin_staff','{}')");
  return {ok:true,...adminCall(action,key,{...input,user_id:key,creating:true})};
 }
 assert.equal(action,'finalize');
 assert.ok(created.has(input.user_id));
 return {ok:true,...adminCall(action,key,input)};
}
const h=await createHarness('trade-lists',{adminHandler});
const click=(p,name)=>p.getByRole('button',{name,exact:true}).click();
const {checks}=h;
try{
 const {page:p}=await h.open('admin','/?section=users');
 p.setDefaultTimeout(9000);
 const userName='trade_'+randomUUID().slice(0,8);
 await click(p,'إضافة مستخدم');
 await p.getByLabel('الاسم الظاهر',{exact:true}).fill('مسؤول المبيعات التجريبي');
 await p.getByLabel('اسم المستخدم',{exact:true}).fill(userName);
 await p.getByLabel('رقم هاتف المستخدم',{exact:true}).fill('07700440044');
 await p.getByLabel('كلمة المرور',{exact:true}).fill('test-only '+randomUUID());
 await click(p,'حفظ البيانات والمتابعة');
 const role=p.getByLabel('نوع المستخدم',{exact:true});
 await role.waitFor();
 const [uid]=created;
 const profile=()=>JSON.parse(sql("select solar_private.staff_wizard_user("+quote(uid)+")"));
 assert.equal(profile().active,false);
 await role.selectOption('retailRep');
 assert.equal(await p.locator('[name=ua-wholesale-list]').count(),0);
 await role.selectOption('salesOffice');
 const list=tier=>p.locator('[name=ua-wholesale-list][value='+tier+']');
 await list('trade').check();
 await h.layout(p,'role',p.locator('.uaListAssignment'));
 await click(p,'مراجعة المخازن');
 await p.getByRole('checkbox',{name:'المخزن الرئيسي',exact:true}).check();
 await h.layout(p,'warehouses',p.locator('.uaWarehouseScope'));
 await click(p,'مراجعة الحساب');
 assert.equal(await p.locator('.uaListReview dd').textContent(),'الجملة');
 await p.locator('.uaAccountStatus input').first().check();
 await h.layout(p,'review',p.locator('.uaReview'));
 await click(p,'حفظ إعدادات المستخدم');
 const account=p.locator('[data-user-id="'+uid+'"]');
 await account.waitFor();
 assert.equal(await account.locator('.uaListBadge').textContent(),'قائمة الجملة');
 const saved=profile();
 assert.deepEqual(saved.warehouse.ids,[1]);
 assert.ok(saved.active&&saved.permissions.tradeWholesale&&saved.permissions.sale&&saved.permissions.system);
 checks.adminSetup=true;

 const {page:manager}=await h.open('admin','/?section=wholesalePricing');
 manager.setDefaultTimeout(9000);
 await manager.getByLabel('البحث في أسعار المواد').fill('12KW');
 const card=manager.locator('[data-price-product="'+productId+'"]');
 const channel=key=>card.locator('[data-price-channel="'+key+'"]');
 await card.waitFor();
 const before=find(await rpc('admin','solar_wholesale_pricing',{action:'state'}));
 assert.ok(before.enabled);
 const trade=before.tradePrice.minPrice===1099000?1095000:1099000;
 await manager.locator('.wpSummary button').nth(2).click();
 assert.equal(await card.locator('.wpPriceCell').count(),1);
 await channel('trade').getByRole('textbox').fill(String(trade));
 await channel('trade').getByRole('checkbox').check();
 await h.layout(manager,'editor',channel('trade'));
 await manager.locator('.wpSummary button').first().click();
 assert.equal(await card.locator('.wpPriceCell').count(),3);
 await click(manager,'حفظ الأسعار');
 await manager.locator('.wpSuccess').waitFor();
 const after=find(await rpc('admin','solar_wholesale_pricing',{action:'state'}));
 assert.equal(after.tradePrice.minPrice,trade);
 assert.equal(after.revision,before.revision);
 assert.deepEqual(after.systemPrice,before.systemPrice);
 checks.editedIndependentList=true;
 async function saleView(tier,label,price){
  const {page,ctx}=await h.open(uid,'/?section=sale');
  page.setDefaultTimeout(9000);
  const policy=page.locator('.wholesaleInvoicePolicy');
  await policy.getByText('قائمة البيع · '+label,{exact:true}).waitFor();
  assert.equal(await policy.locator('select,[type=radio]').count(),0);
  await page.locator('.deskCatalogSearch input').fill('12KW');
  await page.getByRole('button',{name:'إضافة '+after.name,exact:true}).click();
  const approved=page.getByTestId('approved-material-price-'+productId);
  assert.equal(Number((await approved.textContent()).replace(/[^0-9]/g,'')),price);
  await h.layout(page,'sale-'+tier,approved);
  await ctx.close();
 }
 await saleView('trade','الجملة',trade);
 const {page:stock}=await h.open(uid,'/?section=stock');
 stock.setDefaultTimeout(9000);
 const item=stock.locator('[data-stock-product="'+productId+'"]');
 await item.locator('[data-stock-unit=trade]').waitFor();
 assert.equal(await item.locator('[data-stock-unit=wholesale],[data-stock-unit=cost]').count(),0);
 assert.equal(await item.locator('[data-stock-unit=retail]').count(),1);
 assert.equal(await item.locator('.inventoryQty strong').textContent(),String(find(await rpc(uid,'solar_inventory',{action:'stock'})).qty));
 await h.layout(stock,'stock',item);
 await click(stock,'فتح الإشعارات');
 const inbox=stock.locator('.notificationList');
 await inbox.locator('.structuredNotice.trade .structuredNoticeToggle').first().click();
 assert.equal(await inbox.locator('.structuredNotice.wholesale').count(),0);
 await h.layout(stock,'inbox',inbox.locator('.structuredNotice.trade').first());
 checks.scopedStockAndNotices=true;
 await click(account,'تعديل');
 await click(p,'حفظ البيانات والمتابعة');
 assert.ok(await list('trade').isChecked());
 await list('wholesale').check();
 await click(p,'مراجعة المخازن');
 await click(p,'مراجعة الحساب');
 await click(p,'حفظ إعدادات المستخدم');
 await account.waitFor();
 assert.notEqual(profile().permissions.tradeWholesale,true);
 assert.deepEqual(profile().warehouse,saved.warehouse);
 await saleView('wholesale','جملة الجملة',before.minPrice);
 checks.switchedList=true;
 await h.finish();
 console.log(checks);
}catch(error){console.log(h.errors);await h.fail(error);throw error;}
finally{await h.close();}
