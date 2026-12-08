// Run against the isolated database seeded with profit-handoff-browser-fixture.sql.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
process.env.SOLAR_FIXTURE_DB ||= 'solar_v4145_consent_browser';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3544';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3514';
const {createHarness,db,ids,rpc,sql,fingerprint}=await import('./version4-browser-support.mjs');
assert.equal(db,'solar_v4145_consent_browser');
const h=await createHarness('profit-handoff');
const handoff=(who,action,payload={},requestId=null)=>rpc(who,'solar_profit_handoff',{action,request_id:requestId,payload});
const readBalance=(who,ownerId)=>rpc(who,'solar_profit_workspace',{action:'balance',payload:{ownerId,type:'all'}});
const systemId=no=>Number(sql("select id from public.transactions where kind='system' and receipt_no="+no));
const customerState=()=>sql("select md5(jsonb_agg(to_jsonb(c) order by c.id)::text) from public.customers c");
const button=(scope,label)=>scope.getByRole('button',{name:label,exact:true});
const transferTab=page=>button(page,'تحويل ربح منظومة');
const receiptRow=(page,id)=>page.locator('[data-profit-request="'+id+'"]');
const approveNo=1,rejectNo=2,cancelNo=3,adminNo=4;
async function verifySearchFits(page){
 const search=page.getByRole('searchbox',{name:'بحث عن منظومة'});
 await search.waitFor();
 for(const width of [320,360,390]){
  await page.setViewportSize({width,height:800});
  await search.focus();
  const sizes=await search.evaluate(input=>{
   const bounds=input.getBoundingClientRect(),card=input.closest('form').getBoundingClientRect();
   return {page:document.documentElement.scrollWidth,pan:window.scrollX,inside:bounds.left>=card.left&&bounds.right<=card.right};
  });
  assert.ok(sizes.page<=width+1,'Focused handoff picker overflows viewport at '+width);
  assert.equal(sizes.pan,0,'Focusing search shifted the page at '+width);
  assert.ok(sizes.inside,'Search escaped its card at '+width);
 }
 await page.setViewportSize({width:390,height:920});
}
async function verifyBalances(expectedOwner,expectedOther){
 const [sender,recipient,company]=await Promise.all([readBalance('owner',ids.owner),readBalance('foreign',ids.foreign),readBalance('admin','all')]);
 assert.deepEqual([sender.period.earned,recipient.period.earned,company.period.earned],[expectedOwner,expectedOther,370000]);
}
async function waitForRequest(who,id,status){
 for(let attempt=0;attempt<25;attempt++){
  const {rows}=await handoff(who,'requests',{id});
  if(rows.some(row=>row.id===id&&row.status===status))return rows.find(row=>row.id===id);
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 assert.fail('Expected status '+status+' for '+id);
}
async function sendFromUI(page,no,note){
 await transferTab(page).click();
 await button(page,'طلب جديد').click();
 if(no===approveNo)await page.getByRole('searchbox',{name:'بحث عن منظومة'}).fill('منظومة قبول');
 await button(page,'اختيار الوصل رقم '+no).click();
 await page.getByRole('combobox',{name:/المستخدم المستلم/}).selectOption(ids.foreign);
 await page.getByRole('textbox',{name:/ملاحظة للمستلم/}).fill(note);
 if(no===approveNo)await h.layout(page,'selected-system-and-recipient',page.locator('.handoffComposer'));
 const sent=page.waitForResponse(response=>{
  return response.url().endsWith('/rpc/solar_profit_handoff')&&response.request().postDataJSON()?.action==='request';
 });
 await button(page,'إرسال طلب التحويل').click();
 const response=await sent;
 assert.ok(response.ok(),await response.text());
 const result=await response.json();
 assert.equal(result.status,'pending');
 const sentBody=response.request().postDataJSON();
 assert.deepEqual(await handoff('owner','request',sentBody.payload,sentBody.request_id),result);
 await waitForRequest('owner',result.id,'pending');
 return result;
}
async function openNotification(page,role,event,id){
 const notices=JSON.parse(sql("select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'recipient',n.user_id)),'[]') from public.solar_notifications n where n.event='"+event+"' and n.profit_transfer_request_id='"+id+"'"));
 assert.equal(notices.length,1,'Exactly one '+event+' notification');
 assert.equal(notices[0].recipient,ids[role]);
 await button(page,'فتح الإشعارات').click();
 const panel=page.getByRole('dialog',{name:'الإشعارات',exact:true});
 await panel.locator('button[data-notification-id="'+notices[0].id+'"]').click();
 await page.waitForURL(url=>url.searchParams.get('profitRequest')===id);
 await receiptRow(page,id).waitFor();
 return receiptRow(page,id);
}
try{
 const before=fingerprint(),customers=customerState();
 const catalog=await handoff('owner','systems');
 assert.deepEqual(catalog.rows.map(row=>row.receiptNo).sort((a,b)=>a-b),[1,2,3,4]);
 assert.equal(catalog.rows.find(row=>row.receiptNo===approveNo).amount,71000);
 const pageTwo=await handoff('owner','systems',{limit:1,offset:1});
 assert.equal(pageTwo.rows.length,1);assert.equal(pageTwo.total,4);
 const named=await handoff('owner','systems',{search:'منظومة قبول'});
 assert.equal(named.rows.length,1);assert.equal(named.rows[0].receiptNo,approveNo);
 assert.equal((await handoff('foreign','systems')).rows.length,0);
 assert.ok((await handoff('owner','recipients')).rows.some(row=>row.id===ids.foreign));
 await verifyBalances(290000,0);
 const {page:sender}=await h.open('owner','/?section=profit');
 await transferTab(sender).click();
 await verifySearchFits(sender);
 const sent=await sendFromUI(sender,approveNo,'قبول تجريبي');
 await verifyBalances(290000,0);
 const {page:recipient}=await h.open('foreign');
 await openNotification(recipient,'foreign','profit_transfer_requested',sent.id);
 await recipient.reload();
 const incoming=receiptRow(recipient,sent.id);
 await incoming.waitFor();
 assert.ok(!(await incoming.textContent()).includes('منظومة قبول'),'Incoming card disclosed a protected customer name');
 await h.layout(recipient,'arrival-and-decision',incoming);
 const decisionResponse=recipient.waitForResponse(response=>response.url().endsWith('/rpc/solar_profit_handoff')&&response.request().postDataJSON()?.action==='accept');
 await button(incoming,'قبول التحويل').click();
 const response=await decisionResponse;
 assert.ok(response.ok(),await response.text());
 const decision=await response.json();
 const operation=response.request().postDataJSON();
 assert.equal(decision.status,'accepted');
 assert.deepEqual(await handoff('foreign','accept',operation.payload,operation.request_id),decision,'Approval replay changed the result');
 await waitForRequest('owner',sent.id,'accepted');
 await verifyBalances(219000,71000);
 const acquired=(await handoff('foreign','systems')).rows.find(row=>row.amount===71000);
 assert.ok(acquired?.receiptRestricted && String(acquired.invoiceId).startsWith('restricted:') && acquired.receiptNo==null);
 const outcome=await openNotification(sender,'owner','profit_transfer_decided',sent.id);
 await outcome.locator('text=تم التحويل').waitFor();
 await h.layout(sender,'accepted-sender-request');
 // Second system exercises a refusal. The sender can offer it again after refusal.
 const refused=await sendFromUI(sender,rejectNo,'رفض تجريبي');
 const refusedRow=await openNotification(recipient,'foreign','profit_transfer_requested',refused.id);
 await button(refusedRow,'رفض الطلب').click();
 await waitForRequest('owner',refused.id,'declined');
 await verifyBalances(219000,71000);
 assert.ok((await handoff('owner','systems')).rows.some(row=>row.receiptNo===rejectNo));
 const withdrawn=await sendFromUI(sender,cancelNo,'إلغاء تجريبي');
 await button(sender,'المرسلة').click();
 await button(receiptRow(sender,withdrawn.id),'إلغاء الطلب').click();
 await waitForRequest('foreign',withdrawn.id,'cancelled');
 await verifyBalances(219000,71000);
 const third=await handoff('admin','requests',{direction:'incoming'});
 assert.ok(!third.rows.some(row=>row.id===sent.id),'A third party saw private request details');
 const oldAction={invoiceIds:[systemId(adminNo)],ownerId:ids.foreign,note:'توجيه إداري تجريبي'};
 const preview=await rpc('admin','solar_profit_transfer',{action:'preview',payload:oldAction});
 const direct=await rpc('admin','solar_profit_transfer',{action:'apply',request_id:randomUUID(),payload:{...oldAction,expectedToken:preview.token}});
 assert.equal(direct.ownerId,ids.foreign);
 await verifyBalances(145000,145000);
 assert.equal(fingerprint(),before,'A profit transfer mutated sales, inventory or cash data');
 assert.equal(customerState(),customers,'A profit transfer mutated the buyer account');
 h.checks.attribution={initial:290000,afterAccepted:219000,recipientAfterAccepted:71000,company:370000,closedSystems:4};
 h.checks.decisions=['accepted','declined','cancelled'];h.checks.financialRecordsUnchanged=true;
 await h.finish();
 console.log('PASS recipient consent, scoped system picker and approvals, notification navigation, rejection/cancellation and original invoice accounting.');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
