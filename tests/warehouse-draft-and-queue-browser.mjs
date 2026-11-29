import assert from 'node:assert/strict';
import {base,createHarness} from './version4-browser-support.mjs';

const h=await createHarness('warehouse-draft-and-queue');
try{
 const {page,ctx}=await h.open('admin');
 const warehouses=[{id:1,name:'المخزن الأول',active:true,primary:true},{id:2,name:'المخزن الثاني',active:true}];
 const product={id:87,name:'لوح تجريبي',code:'0087',brand:'Test',qty:8,stockRevision:3};
 const requests=[];
 const counts={orders:31,transfer_queue:31};
 await ctx.route('**/rest/v1/rpc/solar_inventory',async route=>{
  const {action,payload}=route.request().postDataJSON();
  if(action==='stock')return route.fulfill({json:{warehouses,products:[product],canTransfer:true,transferDirections:{fromPrimary:true,toPrimary:true}}});
  if(action==='transfer'){
   requests.push(route.request().postDataJSON());
   if(requests.length===1)return route.abort('connectionreset');
   return route.fulfill({json:{id:'test-transfer'}});
  }
  if(action==='transfers')return route.fulfill({json:[]});
  if(Object.hasOwn(counts,action)){
   const count=counts[action];
   const rows=Array.from({length:Math.max(0,Math.min(30,count-payload.offset))},(_,i)=>{
    const number=payload.offset+i+1;
    return {id:String(number),receiptNo:number,kind:'sale',status:'pending',party:'عميل تجريبي',actor:'مسؤول التجهيز',
     fromName:warehouses[0].name,toName:warehouses[1].name,warehouseName:warehouses[0].name,
     date:'2026-11-01T12:00:00Z',items:[{productId:87,name:product.name,qty:1}]};
   });
   return route.fulfill({json:{rows,count,statusCounts:{pending:count,ready:0,resolved:0,all:count}}});
  }
  return route.fallback();
 });

 await page.goto(base+'/?section=stock');
 await page.getByRole('button',{name:'نقل مواد',exact:true}).click();
 const form=page.locator('form.inventoryTransfer');
 await form.getByLabel('إلى مخزن').selectOption('2');
 await form.getByRole('button',{name:/لوح تجريبي/}).click();
 const qty=form.getByLabel('كمية نقل لوح تجريبي');
 await qty.fill('5');
 await form.getByLabel('ملاحظة النقل').fill('الطلب التجريبي');
 product.qty=3;product.stockRevision=4;
 await form.getByRole('button',{name:'تحديث الكميات'}).click();
 await page.waitForFunction(()=>document.querySelector('.inventoryTransferLine input')?.max==='3',null,{timeout:5000});
 assert.equal(await qty.inputValue(),'5');
 assert.equal(await form.getByLabel('ملاحظة النقل').inputValue(),'الطلب التجريبي');
 assert.equal(await form.getByLabel('إلى مخزن').inputValue(),'2');
 assert.equal(await qty.evaluate(input=>input.validity.rangeOverflow),true);
 await form.getByText('الكمية المطلوبة تتجاوز المتوفر.').waitFor();
 const submit=form.getByRole('button',{name:'إرسال طلب النقل للتجهيز'});
 await submit.click();
 assert.equal(requests.length,0,'insufficient quantity must not send a transfer');
 await qty.fill('2');
 await submit.click();
 const retry=form.getByRole('button',{name:'إعادة تأكيد نفس الطلب'});
 await retry.waitFor();
 assert.equal(await qty.isDisabled(),true);
 assert.deepEqual(requests[0].payload.items,[{productId:87,qty:2,revision:4}]);
 product.qty=1;product.stockRevision=5;
 await page.evaluate(()=>window.dispatchEvent(new Event('solar-exchange-rate-updated')));
 await page.waitForFunction(()=>document.querySelector('.inventoryTransferLine input')?.max==='1');
 await retry.click();
 await page.getByRole('heading',{name:'وصولات النقل'}).waitFor();
 assert.equal(requests.length,2);
 assert.deepEqual(requests[1],requests[0],'uncertain transfer must replay the exact request and revision');
 h.checks.transferDraftPreserved=true;
 h.checks.uncertainTransferReplaysOriginalRequest=true;

 await page.goto(base+'/?section=warehouse');
 for(const [action,pane,container,card] of [
  ['orders','فواتير البيع','.warehouseDailyOrders','.warehouseOrder'],
  ['transfer_queue',/طلبات نقل المخازن/,'.warehouseTransferQueue','.sourceTransferOrder']
 ]){
  await page.getByRole('navigation',{name:'نوع تجهيز المخزن'}).getByRole('button',{name:pane}).click();
  const queue=page.locator(container);
  await queue.getByRole('button',{name:'التالي'}).click();
  await queue.locator(card+' .warehouseRowIdentity').getByText('#31',{exact:true}).waitFor();
  counts[action]=30;
  await page.getByRole('button',{name:'تحديث قائمة التجهيز'}).click();
  await queue.locator(card+' .warehouseRowIdentity').getByText('#1',{exact:true}).waitFor({timeout:5000});
  assert.equal(await queue.locator(card).count(),30);
  assert.equal(await queue.locator('.archivePagination').count(),0);
  h.checks[action+'RecoveredLastPage']=true;
 }
 await h.finish();
 console.log('PASS warehouse transfer draft refresh, uncertain retry and both queue pagination recoveries');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
