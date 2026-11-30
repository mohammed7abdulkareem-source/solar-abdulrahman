// Run against the isolated local PostgREST and browser fixtures.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {api,createHarness,db,ids,rpc,scalar,sql,tokenFor} from './version4-browser-support.mjs';

assert.match(db,/^solar_[a-z0-9_]+_browser$/);
const stamp=Date.now(), supplier=-stamp;
const number=(value)=>Number(value);
const buyer=randomUUID(), manager=randomUUID(), other=randomUUID();
const primary=scalar('select solar_private.primary_warehouse()');
const secondary=scalar("select id from solar_private.warehouses where code='SAYADA'");
const names={supplier:'مورد اختبار الاستلام '+stamp, manager:'أحمد مسؤول الرئيسي '+stamp, buyer:'مستخدم دخول مباشر '+stamp};
const products=Array.from({length:8},(_,i)=>({id:supplier-i,code:'RCV'+stamp+'-'+i,name:'مادة استلام '+stamp+' '+i}));
const stock=(p,location=primary)=>scalar('select coalesce((select qty from solar_private.warehouse_stocks where product_id='+p.id+' and warehouse_id='+location+'),0)');
const check=(condition,message)=>assert.ok(condition,message);
const purchasePayload=(item,qty,location=primary)=>({kind:'purchase',mode:'credit',partyId:supplier,party:names.supplier,sourceCurrency:'IQD',warehouseId:location,notes:'اختبار الاستلام '+stamp,items:[{id:item.id,qty,price:1200}]});
const buy=(request,payload)=>rpc(buyer,'solar_invoice_save',{request_id:request,payload});
const queue=(who)=>rpc(who,'solar_inbound_receipts',{action:'list'});
const getReceipt=async(who,id)=>(await rpc(who,'solar_inbound_receipts',{action:'get',receipt_id:id})).receipt;
const notificationCount=()=>scalar("select count(*) from solar_notifications where event in ('purchase_received','inbound_receipt_pending')");
const managerNotices=()=>scalar("select count(*) from solar_notifications where user_id='"+manager+"' and event in ('purchase_received','inbound_receipt_pending')");
const financial=()=>sql("select md5(jsonb_build_array((select jsonb_agg(to_jsonb(v)order by id) from solar_private.supplier_fx_entries v where supplier_id="+supplier+"),(select jsonb_agg(jsonb_build_array(id,total,account_amount,source_subtotal,expenses)order by id) from transactions where kind='purchase' and party_id="+supplier+"))::text)");
const deepValues=(text)=>JSON.parse(sql(text));
const purchase=(id)=>sql('select count(*) from transactions where id='+id);
async function acceptHTTP(who,id,revision){
  const response=await fetch(api+'/rpc/solar_inbound_receipts',{method:'POST',headers:{authorization:'Bearer '+tokenFor(ids[who]||who),'content-type':'application/json'},body:JSON.stringify({action:'accept',receipt_id:id,expected_revision:revision})});
  return {status:response.status,body:await response.json()};
}
async function pendingRow(invoice){
  const row=(await queue(manager)).rows.find(row=>row.sourceType==='purchase' && String(row.sourceId)===String(invoice.id));
  check(row,'Purchaser receipt must be in the designated manager queue');return row;
}

function seed(){
  sql(`begin;
    insert into profiles(id,display_name,active,is_admin,user_type,phone,permissions) values
    ('${buyer}','${names.buyer}',true,false,'admin_staff','077001414201','{"purchase":true,"stock":true,"sale":true,"cash":true,"deletionRequests":true}'),
    ('${manager}','${names.manager}',true,false,'warehouse','077001414202','{}'),
    ('${other}','مسؤول مخزن آخر',true,false,'warehouse','077001414203','{}');
    insert into solar_private.warehouse_access(user_id,warehouse_ids) values
    ('${buyer}',array[${primary},${secondary}]::bigint[]),('${manager}',array[${primary}]::bigint[]),('${other}',array[${primary}]::bigint[]);
    insert into solar_private.inbound_managers(warehouse_id,manager_id) values(${primary},'${manager}') on conflict(warehouse_id)do update set manager_id=excluded.manager_id;
    insert into suppliers(id,name,account_currency) values(${supplier},'${names.supplier}','IQD');
    insert into products(id,code,name,qty,cost) values ${products.map(p=>"("+p.id+",'"+p.code+"','"+p.name+"',0,0)").join(',')};
    commit;`);
}

async function checkReceiptLifecycle(){
 const [ordinary,direct,elsewhere]=products;
 const legacy=scalar("select coalesce(min(t.id),0) from transactions t where t.kind='purchase' and t.warehouse_id="+primary+" and not exists(select from solar_private.inbound_receipts r where r.source_type='purchase' and r.source_id=t.id::text)");
 if(legacy){
  assert.deepEqual((await rpc('admin','solar_inbound_receipts',{action:'purchases',purchase_ids:[legacy]})).rows,[]);
  assert.equal((await queue(manager)).rows.some(r=>r.sourceType==='purchase' && String(r.sourceId)===String(legacy)),false);
 }
 const history=(who,p)=>rpc(who,'solar_inventory',{action:'material_report',payload:{productId:p.id,warehouseId:primary}});
 const startingNotices=notificationCount();
 const payload=purchasePayload(ordinary,3),key=randomUUID(),first=await buy(key,payload);
 assert.equal(stock(ordinary),0);assert.equal(purchase(first.id),'1');
 assert.deepEqual(await buy(key,payload),first);assert.equal(notificationCount(),startingNotices+1);
 const pending=await pendingRow(first);
 assert.equal(pending.status,'pending');assert.equal(pending.issuerId,buyer);
 assert.equal((await history('admin',ordinary)).rows.length,0);
 const notices=deepValues("select jsonb_agg(to_jsonb(n)) from solar_notifications n where event='inbound_receipt_pending' and user_id='"+manager+"'");
 assert.equal(notices.length,1);
 const notice=notices[0];
 assert.doesNotMatch(notice.title+' '+notice.body+' '+JSON.stringify(notice.details),/كلفة|سعر|supplierId|الاجمالي|source_price/);
 assert.equal((await getReceipt(manager,pending.id)).items.some(i=>i.name===ordinary.name && number(i.qty)===3),true);
 for(const actor of [buyer,other,ids.admin]){
   const denied=await acceptHTTP(actor,pending.id,pending.revision);
   assert.equal(denied.status,403,JSON.stringify(denied));assert.equal(stock(ordinary),0);
 }
 const priorFinance=financial();
 const concurrent=await Promise.all([acceptHTTP(manager,pending.id,pending.revision),acceptHTTP(manager,pending.id,pending.revision)]);
 assert.ok(concurrent.some(r=>r.status===200),JSON.stringify(concurrent));
 assert.ok(concurrent.every(r=>[200,409].includes(r.status)),JSON.stringify(concurrent));
 assert.equal(stock(ordinary),3);assert.equal(financial(),priorFinance);
 const accepted=await getReceipt(manager,pending.id);
 assert.equal(accepted.status,'accepted');assert.equal(accepted.responsibleId,manager);
 const purchaseMovement=(await history('admin',ordinary)).rows[0];
 assert.equal(purchaseMovement.inboundMode,'accepted');assert.equal(purchaseMovement.inboundResponsibleName,names.manager);
 assert.equal(Date.parse(purchaseMovement.date),Date.parse(accepted.acceptedAt));
 assert.equal((await queue(manager)).rows.some(r=>r.id===pending.id),false);
 const afterAccept=managerNotices(),directKey=randomUUID(),directPayload={...purchasePayload(direct,4),directInbound:true};
 const posted=await buy(directKey,directPayload);await buy(directKey,directPayload);
 assert.equal(stock(direct),4);assert.equal(managerNotices(),afterAccept);
 const directStatus=(await rpc(buyer,'solar_inbound_receipts',{action:'purchases',purchase_ids:[posted.id]})).rows[0];
 assert.equal(directStatus.status,'direct');assert.equal(directStatus.responsibleId,buyer);
 const immediateMovement=(await history('admin',direct)).rows[0];
 assert.equal(immediateMovement.inboundMode,'direct');assert.equal(immediateMovement.inboundResponsibleName,names.buyer);
 assert.equal((await queue(manager)).rows.some(r=>String(r.sourceId)===String(posted.id)),false);
 const atOther=await buy(randomUUID(),purchasePayload(elsewhere,2,secondary));
 assert.equal(stock(elsewhere),0);assert.equal(stock(elsewhere,secondary),2);
 assert.equal((await queue(manager)).rows.some(r=>String(r.sourceId)===String(atOther.id)),false);
 return {invoice:first,accepted,posted};
}


async function checkPendingEditAndCancellation(){
 const p=products[4], debt=()=>scalar("select coalesce(sum(delta),0) from solar_private.supplier_fx_entries where supplier_id="+supplier);
 const beforeDebt=debt(), body=purchasePayload(p,2), purchase=await buy(randomUUID(),body);
 const pending=await pendingRow(purchase);
 assert.equal(debt()-beforeDebt,2400);assert.equal(stock(p),0);
 const edit={...body,invoiceId:purchase.id,expectedRevision:purchase.pricingRevision,items:[{id:p.id,qty:3,price:1200}]};
 const plan=await rpc(buyer,'solar_purchase_correction_preview',{payload:edit});
 assert.ok(plan.canApply,JSON.stringify(plan));
 const request=randomUUID(), reviewed={...edit,purchaseCorrectionToken:plan.token};
 const updated=await buy(request,reviewed);await buy(request,reviewed);
 assert.equal(updated.id,purchase.id);assert.equal(stock(p),0);assert.equal(debt()-beforeDebt,3600);
 const revised=await getReceipt(manager,pending.id);
 assert.equal(revised.items[0].qty,3);assert.ok(Number(revised.revision)>Number(pending.revision));
 assert.equal((await acceptHTTP(manager,revised.id,pending.revision)).status,409);
 const remove=(who,action,id,payload)=>rpc(who,'solar_receipt_delete_requests',{action,request_id:id,payload});
 const context=await remove(buyer,'context',null,{invoiceId:purchase.id});
 const cancellation=await remove(buyer,'request',randomUUID(),{invoiceId:purchase.id,expectedToken:context.token});
 const detail=await remove(ids.admin,'get',cancellation.id,{});
 const decision=await remove(ids.admin,'approve',cancellation.id,{expectedToken:detail.reviewToken});
 assert.equal(decision.status,'approved');assert.equal(stock(p),0);assert.equal(debt(),beforeDebt);
 assert.equal((await queue(manager)).rows.some(r=>r.id===pending.id),false);
 assert.notEqual((await acceptHTTP(manager,revised.id,revised.revision)).status,200);
}
async function checkTransfers(){
 const p=products[5];
 await buy(randomUUID(),purchasePayload(p,10,secondary));
 const inv=(action,request,payload)=>rpc(ids.admin,'solar_inventory',{action,request_id:request,payload});
 const revision=(id)=>scalar("select revision from solar_private.warehouse_stocks where warehouse_id="+id+" and product_id="+p.id);
 const send=async(qty,direct)=>{
  const r=await inv('transfer',randomUUID(),{fromId:secondary,toId:primary,directInbound:direct,items:[{productId:p.id,qty,revision:revision(secondary)}]});
  assert.equal(r.status,'pending');
  return inv('prepare_transfer',randomUUID(),{id:r.id,expectedRevision:0});
 };
 const waiting=await send(3,false);
 assert.equal(waiting.status,'awaiting_receipt');assert.equal(stock(p),0);assert.equal(stock(p,secondary),7);
 const transfer=(await queue(manager)).rows.find(r=>r.sourceType==='transfer' && r.sourceId===waiting.id);check(transfer,'Missing incoming transfer queue item');
 assert.equal((await acceptHTTP(manager,transfer.id,transfer.revision)).status,200);
 assert.equal(stock(p),3);assert.equal(stock(p,secondary),7);
 const before=notificationCount(), immediate=await send(2,true);
 assert.equal(immediate.status,'posted');assert.equal(stock(p),5);assert.equal(stock(p,secondary),5);assert.equal(notificationCount(),before);
}

const button=(page,label)=>page.getByRole('button',{name:label,exact:true});
const h=await createHarness('main-warehouse-inbound');
try{
 seed();
 const records=await checkReceiptLifecycle();
 await checkPendingEditAndCancellation();
 await checkTransfers();
 h.checks.pendingCorrectionCancellationAndTransfer=true;
 h.checks.lifecycle={confirmed:records.accepted.status,foreignManagerDenied:true,concurrentApprovalOnce:true,directWithoutNotice:true,secondaryImmediate:true};
 // Exercises the visible purchase form and manager notification with separate accounts.
 const {page:purchaseUI}=await h.open(buyer,'/?section=purchase');
 const picker=purchaseUI.locator('.deskMeta').getByRole('combobox').first();
 await picker.fill(names.supplier);await purchaseUI.getByRole('option').filter({has:purchaseUI.getByText(names.supplier,{exact:true})}).click();
 await purchaseUI.getByLabel('طريقة الدفع',{exact:true}).selectOption('credit');
 await purchaseUI.getByLabel('عملة الشراء',{exact:true}).selectOption('IQD');
 const direct=purchaseUI.getByRole('checkbox',{name:'دخول مباشر',exact:true});
 const destination=purchaseUI.getByLabel('مخزن استلام المشتريات',{exact:true});
 await destination.selectOption(String(primary));await direct.waitFor();assert.equal(await direct.isChecked(),false);
 await direct.check();await destination.selectOption(String(secondary));await direct.waitFor({state:'detached'});
 await destination.selectOption(String(primary));await direct.waitFor();assert.equal(await direct.isChecked(),false);
 const product=products[3];
 await purchaseUI.getByLabel('البحث عن مادة',{exact:true}).fill(product.code);await button(purchaseUI,'إضافة '+product.name).click();
 await purchaseUI.getByLabel('الكمية — '+product.name,{exact:true}).fill('2');
 await purchaseUI.getByLabel('سعر الشراء — '+product.name,{exact:true}).fill('1500');
 const saved=purchaseUI.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/rpc/solar_invoice_save'));
 await button(purchaseUI,'حفظ الوصل').click();
 const saveResponse=await saved;assert.equal(saveResponse.status(),200);
 const created=await saveResponse.json(), row=await pendingRow(created);
 assert.equal(stock(product),0);
 const {page:warehouse}=await h.open(manager);
 await button(warehouse,'فتح الإشعارات').click();
 const dialog=warehouse.getByRole('dialog',{name:'الإشعارات',exact:true});
 const bellAction=dialog.getByRole('button',{name:/تأكيد استلام مواد المخزن الرئيسي/}).filter({hasText:'وصل شراء #'+created.receiptNo});
 await bellAction.click();
 const approval=warehouse.getByRole('button',{name:'تأكيد استلام المواد',exact:true});
 await approval.waitFor();await warehouse.getByText(product.name,{exact:true}).first().waitFor();
 await h.layout(warehouse,'manager-review',approval);
 const response=warehouse.waitForResponse(r=>r.request().postDataJSON()?.action==='accept'&&r.url().includes('/rpc/solar_inbound_receipts'));
 await approval.click();assert.equal((await response).status(),200);
 assert.equal(stock(product),2);assert.equal((await getReceipt(manager,row.id)).responsibleId,manager);
 h.checks.managerBellApproval=true;
 const {page:directUI}=await h.open(buyer,'/?section=purchase');
 const directPicker=directUI.locator('.deskMeta').getByRole('combobox').first();
 await directPicker.fill(names.supplier);await directUI.getByRole('option').filter({has:directUI.getByText(names.supplier,{exact:true})}).click();
 await directUI.getByLabel('طريقة الدفع',{exact:true}).selectOption('credit');
 await directUI.getByLabel('عملة الشراء',{exact:true}).selectOption('IQD');
 await directUI.getByLabel('مخزن استلام المشتريات',{exact:true}).selectOption(String(primary));
 await directUI.getByRole('checkbox',{name:'دخول مباشر',exact:true}).check();
 const last=products[6];await directUI.getByLabel('البحث عن مادة',{exact:true}).fill(last.code);await button(directUI,'إضافة '+last.name).click();
 await directUI.getByLabel('الكمية — '+last.name,{exact:true}).fill('1');await directUI.getByLabel('سعر الشراء — '+last.name,{exact:true}).fill('1350');
 const directSubmit=directUI.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/rpc/solar_invoice_save'));
 const prior=managerNotices();await button(directUI,'حفظ الوصل').click();
 const directResponse=await directSubmit;assert.equal(directResponse.status(),200);const savedDirect=await directResponse.json();
 assert.equal(savedDirect.inboundReceipt.status,'direct');assert.equal(savedDirect.inboundReceipt.responsibleId,buyer);
 assert.equal(managerNotices(),prior);assert.equal(stock(last),1);h.checks.directPurchaseForm=true;
 await h.finish();console.log('Passed purchase, stock, responsibility, notice, concurrency and manager approval checks.');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
