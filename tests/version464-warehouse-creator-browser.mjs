// Run with the disposable v4 PostgREST fixture. The harness restricts all
// requests to loopback and blocks non-local writes.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHarness,ids,rpc,sql} from './version4-browser-support.mjs';

const h=await createHarness('warehouse-creator');
const stamp=Date.now(),rep=randomUUID(),longName='أحمد محمد عبدالكريم مسؤول المبيعات والتجهيزات الكهربائية';
const author=id=>sql("select solar_private.user_name(display_name,username,honorific) from profiles where id='"+id+"'");
const docs=[
 {kind:'sale',person:rep,party:'مؤسسة المعدات الكهربائية والطاقة المتجددة للتجارة العامة'},
 {kind:'system',person:ids.admin,party:'منزل الربيع'},
 {kind:'sale',person:ids.owner,party:'شركة النور'}
];
const card=(page,id)=>page.locator('#warehouse-order-'+id);
const orders=(user,id)=>rpc(user,'solar_inventory',{action:'orders',request_id:null,payload:{state:'',search:'@id:'+id}});

async function seed(){
 sql(`begin;
 insert into profiles(id,display_name,honorific,is_admin,user_type,permissions)
 values('${rep}','${longName}','المهندس',false,'admin_staff','{"sale":true,"warehouse":true}');
 insert into products(id,name,code,category,qty,cost) values
  (${stamp},'12KW Hybrid','WH-${stamp}','انفيرتر',25,500000);
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty)
  values(1,${stamp},25) on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
 commit;`);
 for(const [index,d] of docs.entries()){
  const partyId=stamp+index,system=d.kind==='system';
  d.party+=' '+String(stamp).slice(-5);
  sql(`insert into customers(id,name,customer_type,owner_id) values
   (${partyId},'${d.party}','${system?'system':'wholesale'}','${d.person}')`);
  const payload={kind:d.kind,mode:'credit',partyId,party:d.party,warehouseId:1,
   items:[{id:stamp,qty:1,price:system?0:750000}],
   ...(system?{installerId:ids.installer,total:950000,customerAddress:'بغداد، الكرادة'}:{})};
  const receipt=await rpc(d.person,'solar_invoice_save',{request_id:randomUUID(),payload});
  d.id=receipt.id;d.creator=author(d.person);
  const [row]=(await orders('warehouse',d.id)).rows;
  assert.equal(row.creatorName,d.creator);assert.equal(row.preparedBy,null);
  assert.ok(!['created_by','creatorId','username','profit','total'].some(k=>k in row));
  d.token=row.token;
 }
 assert.equal(docs[0].creator,'المهندس '+longName);
 assert.equal((await orders(rep,docs[0].id)).rows[0].creatorName,undefined);
 assert.equal((await orders('admin',docs[2].id)).rows[0].creatorName,docs[2].creator);
}

try{
 await seed();
 const {page,ctx}=await h.open('warehouse','/?section=warehouse');
 const short=docs[2],sale=card(page,short.id);
 await sale.locator('.warehouseOrderCreator').waitFor();
 for(const d of docs){
  const el=card(page,d.id);
  assert.equal(await el.locator('details').evaluate(e=>e.open),false);
  assert.equal(await el.locator('summary .warehouseOrderCreator bdi').textContent(),d.creator);
 }
 const widths=[320,360,390,430,768,1366];
 for(const width of widths){
  await page.setViewportSize({width,height:width<768?860:960});
  await page.evaluate(()=>document.fonts.ready);
  await sale.evaluate(el=>el.scrollIntoView({block:'center'}));
  const issues=await page.evaluate(()=>{
   const problems=[];
   for(const el of [document.documentElement,...document.querySelectorAll('.warehouseOrder summary,.warehouseRowTitle,.warehouseOrderCreator,.warehouseOrderCreator span')]){
    if(el.scrollWidth>el.clientWidth+2)problems.push('overflow '+el.className);
   }
   for(const tag of document.querySelectorAll('.warehouseOrderCreator')){
    const name=tag.parentElement.querySelector(':scope > bdi');
    const a=tag.getBoundingClientRect(),b=name.getBoundingClientRect();
    if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)problems.push('overlap');
    if(!a.height||parseFloat(getComputedStyle(tag).fontSize)>=parseFloat(getComputedStyle(name).fontSize))problems.push('badge size');
   }
   return problems;
  });
  assert.deepEqual(issues,[],width+' '+issues.join(','));
  await page.screenshot({path:h.dir+'/orders-'+width+'.png',animations:'disabled'});
 }
 h.checks.widths=widths;
 await page.setViewportSize({width:390,height:845});
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:h.dir+'/queue.png',animations:'disabled'});
 await sale.locator('summary').click();
 assert.equal(await sale.locator('.warehousePreparedBy').count(),0);
 await sale.locator('.warehouseReceiptToggle').click();
 const doc=await h.report(page,ctx,sale.locator('.reportExport'),'pending','مشاركة وإرسال');
 assert.ok(doc.includes('منشئ الوصل')&&doc.includes(short.creator)&&!doc.includes('جهّز الوصل'));
 await rpc('warehouse','solar_warehouse_action',{invoice_id:short.id,expected_token:short.token,action:'ready'},204);
 await page.locator('.warehouseDailyOrders [data-queue-filter=ready]').click();
 await sale.locator('.warehouseOrderCreator').waitFor();
 assert.equal(await sale.locator('.warehouseOrderCreator bdi').textContent(),short.creator);
 if(!await sale.locator('details').evaluate(e=>e.open))await sale.locator('summary').click();
 const preparer=author(ids.warehouse);
 assert.notEqual(preparer,short.creator);
 assert.ok((await sale.locator('.warehousePreparedBy').textContent()).includes(preparer));
 await sale.locator('.warehousePreparedBy').evaluate(el=>el.scrollIntoView({block:'center'}));
 await page.screenshot({path:h.dir+'/prepared.png',animations:'disabled'});
 await sale.locator('.warehouseReceiptToggle').click();
 const ready=await h.report(page,ctx,sale.locator('.reportExport'),'ready','مشاركة وإرسال');
 for(const word of ['منشئ الوصل',short.creator,'جهّز الوصل',preparer])assert.ok(ready.includes(word),word);
 await page.locator('.warehouseDailyOrders [data-queue-filter=all]').click();
 await page.getByLabel('بحث فواتير التجهيز').fill(short.party);
 await page.locator('.warehouseDailySearch .warehouseFind').click();
 await page.locator('.warehouseListHead').filter({hasText:'نتائج البحث'}).waitFor();
 assert.equal(await sale.locator('.warehouseOrderCreator bdi').textContent(),short.creator);
 h.checks.authorIndependentOfPreparation=true;
 h.checks.search=true;
 await h.finish();
 console.log(JSON.stringify(h.checks));
}catch(error){await h.fail(error);throw error}finally{await h.close()}
