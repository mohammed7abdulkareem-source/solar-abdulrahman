process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const base=process.env.SOLAR_TEST_BASE_URL||'http://127.0.0.1:3073',api=process.env.SOLAR_RPC_TEST_URL||'http://127.0.0.1:3079',db=process.env.SOLAR_FIXTURE_DB||'solar_v365_browser';
for(const url of [base,api])assert.match(url,/^http:\/\/(127\.0\.0\.1|localhost):\d+$/);assert.match(db,/^solar_v\d+_browser$/);
const sql=q=>execFileSync('python',['/workspace/solar-review/v359/db.py',db],{input:q,encoding:'utf8'}).trim();
const ids={warehouse:'00000000-0000-0000-0000-000000003652',admin:'00000000-0000-0000-0000-000000003650'},encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const dir='/workspace/solar-review/v365/browser';await mkdir(dir,{recursive:true});const failures=[],calls=[],priceRequests=[];let committed=null,releaseAck,cancelDelete=false;const hold=new Promise(r=>{releaseAck=r;});
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']}),contexts=[];
async function open(who,section){const uid=ids[who],raw=encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'authenticated',sub:uid,exp:Math.floor(Date.now()/1000)+3600}),token=raw+'.'+createHmac('sha256','solar-local-test-only-signing-secret-347').update(raw).digest('base64url');
 const ctx=await browser.newContext({viewport:{width:390,height:900}});contexts.push(ctx);ctx.setDefaultTimeout(20000);
 await ctx.addInitScript(({uid,token})=>{localStorage.setItem('sb-afxxaafsuscwyjzrnagc-auth-token',JSON.stringify({access_token:token,refresh_token:'local-fixture',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:uid,email:'fixture@local.test',aud:'authenticated'}}));window.__invoiceHtmls=[];const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'srcdoc');Object.defineProperty(HTMLIFrameElement.prototype,'srcdoc',{...d,set(html){if(html.includes('class="warehouseSlip"'))window.__invoiceHtmls.push(html);return d.set.call(this,html);}});},{uid,token});
 await ctx.routeWebSocket(/supabase/,socket=>socket.close());
 await ctx.route('https://afxxaafsuscwyjzrnagc.supabase.co/**',async route=>{const req=route.request(),u=new URL(req.url());if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'access-control-allow-origin':'*'}});if(u.pathname==='/auth/v1/user')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:uid,email:'fixture@local.test',aud:'authenticated'})});
  if(u.pathname.startsWith('/rest/v1/')){const headers={...req.headers(),authorization:'Bearer '+token};delete headers.apikey;delete headers.host;delete headers.origin;const r=await ctx.request.fetch(api+u.pathname.replace('/rest/v1','')+u.search,{method:req.method(),headers,data:req.postDataBuffer()||undefined}),body=await r.text();
   const payload=req.postData()?JSON.parse(req.postData()):null;if(u.pathname.endsWith('/solar_warehouse_action'))calls.push({who,payload,status:r.status()});
   if(who==='warehouse'&&u.pathname.endsWith('/solar_inventory')&&r.status()===200)assert.ok(!/"(?:price|cost|profit|total|companyQty|invoiceAccount)"/.test(body),'warehouse financial response');
   if(who==='admin'&&u.pathname.endsWith('/solar_warehouse_pricing')&&payload?.action==='approve'){priceRequests.push(payload);if(priceRequests.length===1){assert.equal(r.status(),200,body);committed=JSON.parse(body);await hold;return route.abort('failed');}}
   if(r.status()>=400&&!['PT409'].some(c=>body.includes(c)))failures.push({who,path:u.pathname,status:r.status(),body});return route.fulfill({response:r,body});
  }return route.abort();});
 await ctx.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname==='127.0.0.1'||u.protocol==='data:')return route.continue();if(u.hostname==='afxxaafsuscwyjzrnagc.supabase.co')return route.fallback();return route.abort();});
 const page=await ctx.newPage();page.on('dialog',d=>cancelDelete&&d.type()==='confirm'?d.dismiss():d.accept());page.on('pageerror',e=>failures.push(e.message));await page.goto(base+'/?section='+section);return {page,ctx,token};
}
const w=await open('warehouse','warehouse'),page=w.page;await page.locator('.warehouseOrder').first().waitFor();
const system=page.locator('.warehouseOrder').filter({hasText:'عميل تعديل المنظومة'}),sale=page.locator('.warehouseOrder').filter({hasText:'عميل تعديل الجملة'});
await system.locator('.warehousePickList>summary').click();await system.getByRole('button',{name:'تعديل المواد',exact:true}).click();let editor=system.locator('.warehouseMaterialEditor');await editor.getByRole('button',{name:'إضافة لوح مضاف',exact:true}).waitFor();
await editor.getByLabel('عدد انفيرتر التعديل',{exact:true}).fill('1');await editor.getByLabel('عدد بطارية التعديل',{exact:true}).fill('2');
await editor.getByLabel('بحث لإضافة مادة للوصل').fill('لوح');await editor.getByRole('button',{name:'إضافة لوح مضاف',exact:true}).click();await editor.getByLabel('عدد لوح مضاف',{exact:true}).fill('3');assert.equal(await editor.locator('.warehouseFinalLines>article').count(),3);
await editor.getByRole('button',{name:'حذف بطارية التعديل',exact:true}).click();cancelDelete=true;await editor.getByRole('button',{name:'حفظ 2 فقرة',exact:true}).click();cancelDelete=false;assert.equal(calls.length,0);await editor.getByRole('button',{name:'تراجع عن الحذف',exact:true}).click();
assert.equal(await editor.locator('.warehouseFinalLines>article').count(),3);await page.screenshot({path:dir+'/system-all-lines-mobile.png',fullPage:false});await page.setViewportSize({width:320,height:800});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:dir+'/editor-320px.png',fullPage:false});await page.setViewportSize({width:390,height:900});
await editor.getByRole('button',{name:'حفظ 3 فقرة',exact:true}).click();await editor.waitFor({state:'detached'});assert.equal(calls.length,1);assert.equal(calls[0].payload.lines.length,3);
await system.locator('.warehouseOrderLine').nth(2).waitFor();
assert.equal(await system.locator('.warehouseOrderLine').count(),3);
const systemData=JSON.parse(sql("select row_to_json(x) from(select id,total,cost from transactions where kind='system' and party_name='عميل تعديل المنظومة') x;"));assert.equal(systemData.total,10000);assert.equal(systemData.cost,1400);
await system.getByRole('button',{name:'معاينة وطباعة ومشاركة',exact:true}).click();
const popWait=page.waitForEvent('popup');await system.getByRole('button',{name:'معاينة',exact:true}).click();const popup=await popWait;await popup.locator('.pdfPage img').first().waitFor();await popup.screenshot({path:dir+'/warehouse-three-lines-preview.png',fullPage:true});await popup.close();const html=await page.evaluate(()=>window.__invoiceHtmls.at(-1));for(const name of ['انفيرتر التعديل','بطارية التعديل','لوح مضاف'])assert.ok(html.includes(name));assert.ok(!html.includes('سعر الوحدة'));await writeFile(dir+'/warehouse-three-lines.html',html);
await system.getByRole('button',{name:'تم التجهيز ✓',exact:true}).click();await system.waitFor({state:'detached'});
await sale.locator('.warehousePickList>summary').click();await sale.getByRole('button',{name:'تعديل المواد',exact:true}).click();editor=sale.locator('.warehouseMaterialEditor');await editor.getByRole('button',{name:'إضافة لوح مضاف',exact:true}).click();await editor.getByLabel('عدد لوح مضاف',{exact:true}).fill('2');
const stockBefore=sql("select md5(jsonb_agg(to_jsonb(s) order by warehouse_id,product_id)::text) from solar_private.warehouse_stocks s;");
await editor.getByRole('button',{name:'حفظ 3 فقرة',exact:true}).click();await editor.waitFor({state:'detached'});await sale.getByText('تعديلات المواد بانتظار تسعير الإدارة',{exact:true}).waitFor();assert.equal(await sale.locator('.warehouseOrderLine').count(),3);assert.equal(await sale.getByRole('button',{name:'تم التجهيز ✓',exact:true}).isDisabled(),true);assert.equal(await page.locator('.warehousePricing').count(),0);
assert.equal(sql("select md5(jsonb_agg(to_jsonb(s) order by warehouse_id,product_id)::text) from solar_private.warehouse_stocks s;"),stockBefore);assert.equal(Number(sql("select total from transactions where kind='sale' and party_name='عميل تعديل الجملة';")),3000);await page.screenshot({path:dir+'/wholesale-awaiting-pricing.png',fullPage:false});
const a=await open('admin','salesHistory'),queue=a.page.locator('.warehousePricing');await queue.getByRole('button').filter({hasText:'عميل تعديل الجملة'}).click();await queue.getByLabel('سعر المادة الجديدة لوح مضاف').fill('500');await a.page.screenshot({path:dir+'/admin-pricing-mobile.png',fullPage:false});await queue.getByRole('button',{name:'اعتماد الأسعار وتحديث الوصل',exact:true}).click();
for(let i=0;i<100&&!committed;i++)await new Promise(r=>setTimeout(r,50));assert.ok(committed);assert.equal(committed.total,4000);releaseAck();await queue.locator('.workflowError').waitFor();await queue.getByRole('button',{name:'اعتماد الأسعار وتحديث الوصل',exact:true}).click();await queue.getByText('تم اعتماد الأسعار وتحديث جميع فقرات الوصل والمخزون وإشعار مسؤول التجهيز.',{exact:true}).waitFor();assert.equal(priceRequests.length,2);assert.equal(priceRequests[0].request_id,priceRequests[1].request_id);
assert.equal(Number(sql("select count(*) from solar_private.warehouse_price_requests;")),1);assert.equal(Number(sql("select total from transactions where kind='sale' and party_name='عميل تعديل الجملة';")),4000);assert.equal(Number(sql("select count(*) from transaction_items where transaction_id=(select id from transactions where kind='sale' and party_name='عميل تعديل الجملة');")),3);
await page.getByRole('button',{name:'بحث / تحديث',exact:true}).click();await sale.getByRole('button',{name:'تم التجهيز ✓',exact:true}).waitFor();await page.waitForFunction(el=>!el.disabled,await sale.getByRole('button',{name:'تم التجهيز ✓',exact:true}).elementHandle());assert.equal(await sale.locator('.warehouseOrderLine').count(),3);await page.screenshot({path:dir+'/complete-priced-invoice-warehouse.png',fullPage:false});
// Existing editor keeps all paragraphs on a conflict and offers an explicit reload.
await sale.getByRole('button',{name:'تعديل المواد',exact:true}).click();editor=sale.locator('.warehouseMaterialEditor');sql("update transactions set notes='تعديل متزامن للاختبار' where kind='sale' and party_name='عميل تعديل الجملة';");await editor.getByRole('button',{name:'حفظ 3 فقرة',exact:true}).click();const reload=editor.getByRole('button',{name:'إلغاء تعديلاتي وتحميل أحدث نسخة',exact:true});
await reload.waitFor();
assert.equal(await editor.locator('.warehouseFinalLines>article').count(),3);
// Hold the fresh row until we verify that a second click cannot race the reload.
let releaseReload;
const slowReload=new Promise(resolve=>{releaseReload=resolve;});
const isReload=req=>req.url().endsWith('/rpc/solar_inventory')&&req.method()==='POST'&&
 req.postDataJSON()?.action==='orders'&&req.postDataJSON()?.payload?.search?.startsWith('@id:');
await page.route('**/rest/v1/rpc/solar_inventory',async route=>{
 if(isReload(route.request()))await slowReload;
 await route.fallback();
});
const cancel=editor.getByRole('button',{name:'إلغاء',exact:true});
try{
 await Promise.all([page.waitForRequest(isReload),reload.click()]);
 assert.equal(await cancel.isDisabled(),true);
 assert.equal(await editor.locator('button.warehouseRestore').isDisabled(),true);
}finally{releaseReload();}
await editor.locator('button.warehouseRestore').waitFor({state:'detached'});
await cancel.click();
await sale.getByRole('button',{name:'تم التجهيز ✓',exact:true}).click();
await sale.waitFor({state:'detached'});
await a.page.setViewportSize({width:1024,height:768});assert.ok(await a.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await a.page.screenshot({path:dir+'/admin-tablet.png',fullPage:false});
assert.deepEqual(failures,[]);const result={ok:true,systemParagraphs:3,wholesaleParagraphs:3,warehouseFinancialFields:false,unpricedBooksAndStockUnchanged:true,pricingRequests:priceRequests.length,pricingCommits:1,staleEditorPreserved:true,productionWriteRequests:0};await writeFile(dir+'/results.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));for(const ctx of contexts)await ctx.close();await browser.close();
