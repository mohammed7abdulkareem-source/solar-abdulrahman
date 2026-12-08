// Run on an isolated copy of the fresh profit-handoff-browser fixture, after migrations.
import assert from 'node:assert/strict';
process.env.SOLAR_FIXTURE_DB ||= 'solar_v4146_price_browser';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3546';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3525';
const {createHarness,db,ids,sql,rpc,fingerprint}=await import('./version4-browser-support.mjs');
assert.equal(db,'solar_v4146_price_browser');
const h=await createHarness('profit-handoff-prices');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const personal=110000,actual=130000,priorPersonal=290000,priorCompany=370000;
const formatted=n=>n.toLocaleString('en-US');
async function showsAmount(locator,n){
 await locator.filter({hasText:formatted(n)}).first().waitFor();
 assert.equal((await locator.first().innerText()).trim(),formatted(n));
}
const balances=()=>Promise.all([
 ['foreign',ids.foreign],['owner',ids.owner],['admin','all']
].map(async ([who,ownerId])=>(await rpc(who,'solar_profit_workspace',{
 action:'balance',payload:{ownerId,type:'all'}
})).period.earned));
const handoffRequest=(page,action)=>page.waitForResponse(response=>
 response.url().endsWith('/rpc/solar_profit_handoff')&&response.request().postDataJSON()?.action===action);

function seed(){
 assert.equal(sql("select count(*) from transactions where kind='system'"),'5','Use the fresh, unmodified synthetic fixture');
 // The original five belong to the configured-price user. The sixth has an ordinary
 // cost-basis issuer, and captures the published material price at real invoice save.
 sql(`begin;
 update public.profiles set permissions=permissions||'{"installations":true}' where id='${ids.foreign}';
 insert into public.customers(id,name,customer_type,owner_id)
 values(-414606,'منظومة فرق السعر','system','${ids.foreign}');
 do $$declare saved_id bigint;begin
  perform set_config('request.jwt.claim.sub','${ids.foreign}',true);
  saved_id:=(public.solar_invoice_save(gen_random_uuid(),jsonb_build_object(
   'kind','system','mode','credit','partyId',-414606,'party','منظومة فرق السعر','warehouseId',1,
   'installerId','${ids.installer}','customerAddress','عنوان تجريبي','total',250000,
   'items','[{"id":-414501,"qty":1,"price":0}]'::jsonb))->>'id')::bigint;
  update public.transactions set warehouse_status='ready' where id=saved_id;
  perform set_config('request.jwt.claim.sub','${ids.installer}',true);
  perform public.solar_installation_action(saved_id,0,'start','{}');
  perform public.solar_installation_action(saved_id,1,'complete','{"notes":"تم","checks":{"materials":true,"tested":true,"handover":true},"expenses":[]}');
  perform set_config('request.jwt.claim.sub','${ids.foreign}',true);
  perform public.solar_installation_action(saved_id,2,'close','{"amount":10000}');
 end$$;
 set constraints all immediate;
 commit;`);
}

try{
 seed();
 const unchanged=fingerprint();
 assert.deepEqual(await balances(),[actual,priorPersonal,priorCompany+actual]);
 const {page:admin}=await h.open('admin','/?section=profit');
 await admin.setViewportSize({width:1366,height:920});
 await showsAmount(admin.getByTestId('profit-period-earned').locator('bdi'),priorCompany+actual);
 await button(admin,'المبيعات والمنظومات').click();
 await button(admin,'تحويل الأرباح لمستخدم آخر').click();
 await admin.getByRole('checkbox',{name:'تحويل ربح الفاتورة 6',exact:true}).check();
 const panel=admin.locator('.profitTransferPanel');
 assert.ok(!(await panel.innerText()).includes(formatted(actual)),'An unpriced selection displayed the company margin as the transfer');
 await panel.getByRole('combobox').selectOption(ids.owner);
 await button(panel,'معاينة التغيير').click();
 await showsAmount(panel.locator('.profitTransferPreview strong bdi'),personal);
 await button(panel,'إلغاء').click();

 const {page:sender}=await h.open('foreign','/?section=profit&profitTab=transfers');
 await sender.setViewportSize({width:360,height:900});
 await button(sender,'اختيار الوصل رقم 6').click();
 await showsAmount(sender.locator('.handoffSelected .handoffMoney bdi'),actual);
 const recipientField=sender.getByRole('combobox',{name:/المستخدم المستلم/});
 await recipientField.selectOption(ids.owner);
 await showsAmount(sender.locator('.handoffReview .handoffMoney bdi'),personal);
 await recipientField.selectOption(ids.admin);
 await showsAmount(sender.locator('.handoffReview .handoffMoney bdi'),actual);
 await recipientField.selectOption(ids.owner);
 await showsAmount(sender.locator('.handoffReview .handoffMoney bdi'),personal);
 await h.layout(sender,'recipient-price-quote',sender.locator('.handoffDest'));
 const pending=handoffRequest(sender,'request');
 await button(sender,'إرسال طلب التحويل').click();
 const submitted=await pending;
 assert.ok(submitted.ok(),await submitted.text());
 const offer=await submitted.json();
 assert.equal(offer.amount,personal);
 assert.equal(offer.status,'pending');
 assert.deepEqual(await balances(),[actual,priorPersonal,priorCompany+actual]);

 const {page:recipient}=await h.open('owner','/?section=profit&profitTab=transfers&profitRequest='+offer.id);
 const card=recipient.locator('[data-profit-request="'+offer.id+'"]');
 await showsAmount(card.locator('.handoffMoney bdi'),personal);
 assert.ok(!(await card.innerText()).includes(formatted(actual)),'Recipient saw the company margin');
 const acceptance=handoffRequest(recipient,'accept');
 await button(card,'قبول التحويل').click();
 const accepted=await acceptance;
 assert.ok(accepted.ok(),await accepted.text());
 assert.deepEqual(await accepted.json(),{id:offer.id,status:'accepted',amount:personal});
 assert.deepEqual(await balances(),[0,priorPersonal+personal,priorCompany+actual]);

 await recipient.goto(process.env.SOLAR_APP_URL+'/?section=profit');
 await showsAmount(recipient.getByTestId('personal-period-earned').locator('bdi'),priorPersonal+personal);
 await showsAmount(recipient.getByTestId('personal-current-balance').locator('bdi'),priorPersonal+personal);
 const personalReport=recipient.getByRole('region',{name:'تقرير أرباحي'});
 await personalReport.locator('summary').filter({hasText:'حركات أرباح الفترة'}).click();
 const received=personalReport.locator('.profitMovement').filter({hasText:formatted(personal)});
 await received.waitFor();
 assert.ok(!(await received.innerText()).includes(formatted(actual)));
 await h.layout(recipient,'beneficiary-report',personalReport);
 await admin.goto(process.env.SOLAR_APP_URL+'/?section=profit');
 await showsAmount(admin.getByTestId('profit-period-earned').locator('bdi'),priorCompany+actual);
 assert.equal(fingerprint(),unchanged);
 h.checks.basis={sale:250000,actualMaterial:110000,assignedMaterial:130000,closingExpense:10000,companyMargin:actual,recipientMargin:personal,userAfter:priorPersonal+personal,companyAfter:priorCompany+actual};
 await h.finish();
 console.log('PASS eligible recipient price in admin preview, consent, posted personal earnings and unchanged company report');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
