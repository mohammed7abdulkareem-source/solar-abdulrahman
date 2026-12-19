// Run only on a disposable local PostgREST fixture, with outbound traffic blocked by the harness.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db,sql,rpc,scalar,cash,createHarness} from './version4-browser-support.mjs';

assert.match(db,/^solar_v4156_seller[a-z0-9_]*_browser$/);
const h=await createHarness('seller-installation');
const engineer=randomUUID(),second=randomUUID(),office=randomUUID(),rep=randomUUID(),material=Date.now();
const seed=(id,role,name,permissions)=>sql(`insert into public.profiles(id,display_name,username,active,is_admin,user_type,permissions,phone)
 values('${id}','${name}','test_${id}',true,false,'${role}','${JSON.stringify(permissions)}','07700000000')`);
const jobs=who=>rpc(who,'solar_installation_jobs',{});
const advance=(who,id,action,payload={},code=204)=>rpc(who,'solar_installation_action',{
 job_id:id,expected_revision:scalar('select installation_revision from public.transactions where id='+id),action,payload
},code);
const invoice=async(who,number,party,installerId)=>{
 sql(`insert into public.customers(id,name,customer_type,owner_id) values(${number},'${party}','system','${who}')`);
 const saved=await rpc(who,'solar_invoice_save',{request_id:randomUUID(),payload:{
  kind:'system',mode:'credit',partyId:number,party,total:2600000,installerId,warehouseId:1,
  customerAddress:'عنوان التجربة',items:[{id:material,qty:1,price:0}]
 }});
 return Number(saved.id);
};
try{
 seed(engineer,'installer','مهندس الفريق',{installations:true});
 seed(second,'installer','مهندس ثانٍ',{installations:true});
 seed(office,'admin_staff','إداري التجربة',{salesOffice:true,installerIds:[engineer]});
 seed(rep,'admin_staff','مندوب التجربة',{retailRep:true,installerIds:[engineer,second]});
 sql(`insert into public.products(id,name,code,category,qty,cost) values (${material},'بطارية التنصيب','T-${material}','بطاريات',8,1500000);
 insert into solar_private.system_product_prices(product_id,enabled,minimum_price) values (${material},true,1800000);
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values ('${rep}',array[1]::bigint[]),('${office}',array[1]::bigint[])`);
 const sale=await invoice(rep,material,'منظومة المندوب',engineer);
 const another=await invoice(rep,material+1,'منظومة المهندس الثاني',second);
 const other=await invoice(office,material+2,'منظومة الإداري',engineer);
 const first=await jobs(rep);
 assert.deepEqual(first.map(j=>Number(j.id)).sort(),[sale,another].sort());
 assert.ok(first.every(j=>j.warehouseStatus==='pending'&&!j.canCloseFile));
 assert.deepEqual((await jobs(office)).map(j=>Number(j.id)),[other]);
 const {page}=await h.open(rep,'/?section=installations');
 const root=page.locator('.installationWorkspace');
 const card=root.locator('[data-job-id="'+sale+'"]');
 await card.waitFor();
 const toggle=root.locator('.installationFilterButton');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.click();
 const picker=root.locator('.installationExtraFilters').getByLabel('المهندس',{exact:true});
 await picker.selectOption(engineer);
 assert.equal(await root.locator('[data-job-id]').count(),1);
 assert.equal(await root.locator('.officeJobContent').count(),0,'A single filtered result must remain a summary');
 await card.getByRole('button',{name:'عرض ملف التنصيب',exact:true}).click();
 await root.getByRole('button',{name:'العودة إلى القائمة',exact:true}).waitFor();
 assert.equal(await card.locator('.approvalForm').count(),0,'A pending dispatch cannot be closed');
 await h.layout(page,'pending-dispatch',card);
 const tabs=card.getByRole('group',{name:'أقسام الملف'});
 assert.equal(await tabs.getByRole('button',{name:'المتابعة'}).getAttribute('aria-pressed'),'true');
 await tabs.getByRole('button',{name:/المواد/}).click();
 await card.getByText('بطارية التنصيب',{exact:true}).waitFor();
 await tabs.getByRole('button',{name:'المصاريف',exact:true}).click();
 assert.match(await card.innerText(),/بعد تجهيز المخزن/);
 assert.equal(await card.locator('.approvalForm').count(),0);
 assert.doesNotMatch(await card.textContent(),/1,500,000|1,100,000/);
 await root.getByRole('button',{name:'العودة إلى القائمة',exact:true}).click();
 assert.equal(await picker.inputValue(),engineer,'Returning should retain the engineer selection');
 assert.equal(await root.locator('[data-job-id]').count(),1);
 await h.layout(page,'filtered-by-engineer',card);
 for(const [user,id,amount] of [[rep,sale,125000],[office,other,0]]){
  const before=cash(user);
  const {rows}=await rpc('admin','solar_warehouse_orders',{search_text:'@id:'+id,state:''});
  await rpc('admin','solar_warehouse_action',{invoice_id:id,expected_token:rows[0].token,action:'ready'},204);
  await advance(engineer,id,'start');
  await advance(engineer,id,'complete',{checks:{materials:true,tested:true,handover:true},notes:'تم اختبار المنظومة وتسليمها',expenses:[]});
  assert.equal(cash(user),before);
  const job=(await jobs(user)).find(j=>Number(j.id)===id);
  assert.ok(job.canCloseFile&&job.canManage&&!job.canReopen&&!job.canClearExpenses);
  await advance(user===rep?office:rep,id,'close',{amount},403);
  const {page:history}=await h.open(user,'/?section=salesHistory');
  const receipt=history.locator('.saleHistoryCard').filter({hasText:user===rep?'منظومة المندوب':'منظومة الإداري'}).first();
  await receipt.waitFor();
  const label=user===rep?'representative':'office';
  await h.layout(history,label+'-receipt',receipt.locator('.saleJobTracking'));
  await receipt.getByRole('button',{name:'متابعة ملف التنصيب'}).click();
  const current=history.locator('[data-job-id="'+id+'"]');
  await current.locator('.approvalForm').waitFor();
  if(amount)await current.getByLabel('المصاريف النهائية للمنظومة',{exact:true}).fill(String(amount));
  else await current.getByRole('button',{name:'بدون مصاريف',exact:true}).click();
  const preview=current.locator('.installationApprovalPreview');
  await preview.waitFor();
  assert.equal(await preview.locator('.installationNet bdi').innerText(),(800000-amount).toLocaleString('en-US'));
  assert.match(await preview.innerText(),amount?/يُخصم من قاصتك/:/لا توجد حركة على القاصة/);
  assert.equal(cash(user),before,'Previewing expenses must not post them');
  await h.layout(history,label+'-approval',current.locator('.approvalForm'));
  assert.doesNotMatch(await current.innerText(),/1,500,000|1,100,000/);
  await current.getByRole('button',{name:'اعتماد المصاريف وإغلاق الملف',exact:true}).click();
  await history.locator('.installationActionToast').waitFor();
  await history.locator('[data-job-id="'+id+'"][data-job-status="closed"]').waitFor();
  assert.equal(cash(user),before-amount);
  assert.equal(scalar('select profit from public.transactions where id='+id),1100000-amount);
  assert.equal(scalar('select count(*) from public.solar_cash_entries where job_id='+id),amount?1:0);
  await current.getByRole('button',{name:'الحساب',exact:true}).click();
  assert.equal(await current.locator('.installationFinancials .installationNet bdi').innerText(),(800000-amount).toLocaleString('en-US'));
  assert.doesNotMatch(await current.textContent(),/1,500,000|1,100,000/);
  assert.equal(await current.getByRole('button',{name:/فتح الملف/}).count(),0);
  await history.getByRole('button',{name:'العودة إلى القائمة',exact:true}).click();
  await history.locator('[data-stat="closed"]').click();
  await history.locator('[data-job-id="'+id+'"][data-job-status="closed"]').waitFor();
 }
 await h.finish();
 console.log('PASS seller scope, engineer filter, receipt tracking, approvals, cash and company profit');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
