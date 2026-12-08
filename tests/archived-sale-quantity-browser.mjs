// Run on a disposable database. The browser harness redirects every data request to loopback PostgREST.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHarness, db, ids, rpc, sql} from './version4-browser-support.mjs';

assert.match(db,/^solar_[a-z0-9_]+_browser$/);
const run=Date.now();
const materialA=run,materialB=run+1,supplier=run,customer=run,laterCustomer=run+1;
const customerName='زبون تعديل بيع '+run;
const itemA='لوح اختبار '+run,itemB='بطارية اختبار '+run;
const stock=(id,warehouse)=>Number(sql('select qty from solar_private.warehouse_stocks where product_id='+id+' and warehouse_id='+warehouse));
const cost=id=>Number(sql('select cost from products where id='+id));
const sourceState=id=>JSON.parse(sql('select jsonb_build_object(\'id\',t.id,\'owner\',t.created_by,\'receipt\',t.receipt_no,\'date\',t.created_at,\'total\',t.total,\'cost\',t.cost,\'profit\',t.profit,\'lines\',(select jsonb_agg(jsonb_build_array(product_id,qty,price,cost) order by product_id) from transaction_items where transaction_id=t.id)) from transactions t where t.id='+id));
const save=payload=>rpc('admin','solar_invoice_save',{request_id:randomUUID(),payload});
const balance=async()=>Number((await rpc('admin','solar_customer_get',{customer_id:customer})).balance);
const near=(value,expected,threshold=0.011)=>assert.ok(Math.abs(value-expected)<threshold,'Expected '+expected+', got '+value);

function seed(){
 sql(`begin;
 insert into profiles(id,display_name,is_admin,user_type,phone,active,permissions)
 values('${ids.admin}','مدير الاختبار',true,'admin_staff','07700400101',true,'{}') on conflict(id) do update set phone=excluded.phone;
 insert into brands(id,name) values(${run},'ماركة ' || ${run}::text);
 insert into products(id,name,code,category,brand_id,qty,cost)
 values(${materialA},'${itemA}','SA-${run}','ألواح',${run},0,0),(${materialB},'${itemB}','SB-${run}','بطاريات',${run},0,0);
 insert into customers(id,name,customer_type,owner_id)
 values(${customer},'${customerName}','wholesale','${ids.admin}'),(${laterCustomer},'زبون مقارن ${run}','wholesale','${ids.admin}');
 insert into suppliers(id,name,account_currency) values(${supplier},'مورد الاختبار ${run}','IQD');
 insert into solar_private.warehouses(name,code) values('مخزن اختبار البيع ${run}','SALE-EDIT-${run}');
 commit;`);
 return Number(sql("select id from solar_private.warehouses where code='SALE-EDIT-"+run+"'"));
}

async function main(){
 const warehouse=seed();
 const purchase=(countA,priceA,countB,priceB)=>save({
  kind:'purchase',warehouseId:warehouse,mode:'credit',sourceCurrency:'IQD',accountRevision:0,exchangeRate:1,marketRate:1500,
  partyId:supplier,party:'مورد الاختبار '+run,items:[{id:materialA,qty:countA,price:priceA},{id:materialB,qty:countB,price:priceB}]
 });
 await purchase(10,100,10,120);
 const original=await save({kind:'sale',mode:'credit',warehouseId:warehouse,partyId:customer,party:customerName,items:[{id:materialA,qty:2,price:300},{id:materialB,qty:3,price:250}]});
 await purchase(8,200,7,240);
 assert.equal(cost(materialA),150);assert.equal(cost(materialB),180);
 const later=await save({kind:'sale',mode:'credit',warehouseId:warehouse,partyId:laterCustomer,party:'زبون مقارن '+run,items:[{id:materialA,qty:1,price:375}]});
 const before=sourceState(original.id),unrelated=sourceState(later.id);
 assert.deepEqual([before.total,before.cost,before.profit],[1350,560,790]);
 assert.equal(await balance(),1350);
 const h=await createHarness('archived-sale-quantity');
 try{
  const {page}=await h.open('admin','/?section=salesHistory');
  const card=page.locator('.saleHistoryCard').filter({hasText:customerName});
  await card.getByRole('button',{name:'تعديل الفاتورة'}).click();
  await page.getByRole('textbox',{name:'الكمية — '+itemA,exact:true}).fill('1');
  await page.getByRole('button',{name:'حذف '+itemB,exact:true}).click();
  const blockedDialog=process.env.SOLAR_EXPECT_COST_BLOCK==='1'
   ?page.waitForEvent('dialog',{predicate:dialog=>dialog.message().includes('تغيرت كلفة المخزون بعد البيع')})
   :null;
  const responsePromise=page.waitForResponse(r=>r.url().includes('/rpc/solar_invoice_save')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'حفظ التعديل',exact:true}).click();
  const response=await responsePromise;
  const saved=await response.json();
  if(process.env.SOLAR_EXPECT_COST_BLOCK==='1'){
   assert.equal(response.status(),409);
   assert.match(saved.message,/تغيرت كلفة المخزون بعد البيع/);
   assert.ok((await blockedDialog).message().includes(saved.message));
   assert.deepEqual(sourceState(original.id),before);
   assert.equal(stock(materialA,warehouse),15);assert.equal(stock(materialB,warehouse),14);
   console.log('Reproduced the cost-change alert in previous sales:', saved.message);
   return;
  }
  assert.equal(response.status(),200,JSON.stringify(saved));
  await page.getByText('تم حفظ تعديل الفاتورة وتصحيح حسابها والمخزون.').waitFor();
  const after=sourceState(original.id);
  assert.deepEqual([after.id,after.owner,after.receipt,after.date],[before.id,before.owner,before.receipt,before.date]);
  assert.deepEqual([after.total,after.cost,after.profit,after.lines],[300,100,200,[[materialA,1,300,100]]]);
  assert.equal(await balance(),300);
  assert.deepEqual(sourceState(later.id),unrelated);
  assert.equal(stock(materialA,warehouse),16);assert.equal(stock(materialB,warehouse),17);
  near(cost(materialA),(15*150+100)/16);near(cost(materialB),(14*180+3*120)/17);
  await card.getByText('تفاصيل المواد (1)',{exact:true}).waitFor();
  await h.layout(page,'archived-sale-updated',card);
  h.checks.corrected={retainedHistoricalCost:after.cost,profit:after.profit,availableA:16,availableB:17,customerBalance:300};
  await h.finish();
  console.log('Passed archived sale quantity correction and removal after a later purchase and sale.');
 }catch(e){await h.fail(e);throw e;}finally{await h.close();}
}
await main();
