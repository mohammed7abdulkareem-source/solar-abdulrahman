import assert from 'node:assert/strict';
import {base,createHarness} from './version4-browser-support.mjs';

const h=await createHarness('warehouse-slow-queue');
let release;
try{
 const {page,ctx}=await h.open('warehouse');
 const slowCalls={orders:0,transfer_queue:0};
 const warehouse={id:1,active:true,primary:true,name:'مخزن الاختبار'};
 let hold;
 await ctx.route('**/rest/v1/rpc/solar_inventory',async route=>{
  const {action,payload}=route.request().postDataJSON();
  if(action==='stock')return route.fulfill({json:{warehouses:[warehouse],products:[],pendingTransferCount:0}});
  if(!Object.hasOwn(slowCalls,action))return route.fallback();
  const slow=payload.search==='slow-queue';
  if(slow){slowCalls[action]++;await hold;}
  const row={id:'1',receiptNo:slow?42:8,date:'2026-11-20T12:00:00Z',status:'pending',items:[],kind:'sale',
   warehouseName:warehouse.name,fromName:warehouse.name,toName:'المخزن الثاني',party:'عميل الاختبار'};
  await route.fulfill({json:{rows:[row],count:1,statusCounts:{all:1,pending:1,ready:0,resolved:0}}});
 });
 await page.goto(base+'/?section=warehouse');
 const nav=page.getByRole('navigation',{name:'نوع تجهيز المخزن'});
 for(const [action,pane,section,input] of [
  ['orders','فواتير البيع','.warehouseDailyOrders','بحث فواتير التجهيز'],
  ['transfer_queue',/طلبات نقل المخازن/,'.warehouseTransferQueue','بحث طلبات النقل']
 ]){
  await nav.getByRole('button',{name:pane}).click();
  const queue=page.locator(section);
  await queue.locator('.warehouseRowIdentity').getByText('#8',{exact:true}).waitFor();
  hold=new Promise(resolve=>{release=resolve;});
  const pending=page.waitForRequest(req=>req.url().endsWith('/rpc/solar_inventory')&&
   req.postDataJSON()?.action===action&&req.postDataJSON().payload?.search==='slow-queue');
  await queue.getByLabel(input).fill('slow-queue');
  await queue.getByRole('button',{name:'بحث / تحديث'}).click();
  await pending;
  await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('solar-notification'));});
  // Serve the held snapshot and verify both that it renders and that focus and
  // notifications did not issue duplicate reads while it was pending.
  release();
  await queue.locator('.warehouseRowIdentity').getByText('#42',{exact:true}).waitFor();
  assert.equal(slowCalls[action],1,action+' must keep an outstanding read across automatic refreshes');
  h.checks[action+'SlowReadSurvivesRefresh']=true;
 }
 await h.finish();
 console.log('PASS warehouse invoice and transfer searches on slow connections');
}catch(error){release?.();await h.fail(error);throw error;}
finally{await h.close();}
