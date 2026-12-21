// Run against a loopback Next build with SOLAR_APP_URL and SOLAR_PLAYWRIGHT_MODULE.
// All data is local. No live API or financial writes are needed for this check.
import assert from 'node:assert/strict';
import {base,ids,tokenFor} from './version4-browser-support.mjs';
const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const profile={id:ids.owner,display_name:'مندوب اختبار',phone:'07700000000',active:true,user_type:'admin_staff',is_admin:false,
 permissions:{retailRep:true,system:true,profitUsesWholesalePrice:true,installerIds:[ids.admin]}};
const products=[{id:11,name:'بطارية اختبار',code:'0011',qty:4,cost:null},{id:12,name:'لوح اختبار',code:'0012',qty:20,cost:null}];
let free=true,priceState='current';
const data={
 customers:[{id:91,name:'عميل اختبار',customer_type:'system',owner_id:ids.owner}],
 'rpc/solar_section_layout':{mode:'general',revision:1,mobileColumns:3,desktopColumns:6,order:[]},
 'rpc/solar_staff_directory':[{id:ids.admin,active:true,display_name:'مهندس اختبار',user_type:'installer'}],
 'rpc/solar_exchange_rate_get':{rate:1500}
};
try{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 context.setDefaultTimeout(9000);
 await context.addInitScript(session=>{
  localStorage.setItem('sb-afxxaafsuscwyjzrnagc-auth-token',JSON.stringify(session));
 },{user:{id:ids.owner},access_token:tokenFor(ids.owner),refresh_token:'local',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'});
 await context.routeWebSocket(/.*/,socket=>socket.close());
 await context.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===new URL(base).origin)return route.continue();
  if(url.hostname!=='afxxaafsuscwyjzrnagc.supabase.co')return route.abort();
  const path=url.pathname.replace('/rest/v1/',''),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const json=value=>route.fulfill({headers,json:value});
  if(path==='profiles')return json(request.headers().accept?.includes('object')?profile:[profile]);
  if(path==='/auth/v1/user')return json({id:ids.owner});
  if(path==='rpc/solar_inventory')return json(request.postDataJSON().action==='catalog'?products:{
   warehouses:[{id:1,name:'المخزن الرئيسي',active:true}],products,valuationRevision:1
  });
  if(path==='rpc/solar_customer_debt_status')return json({
   customerId:request.postDataJSON().customer_id,limitIQD:9000000,usedIQD:1000000,creditIQD:0
  });
  if(path==='rpc/solar_operation_status')return json({sale:false,purchase:false,system:false,systemFreePricing:free,systemMarkupPercent:15});
  if(path==='rpc/solar_system_material_prices'){
   if(priceState==='failed')return route.fulfill({headers,status:503,json:{message:'تعذّر تحديث الأسعار'}});
   return json({items:request.postDataJSON().product_ids.map(productId=>{
    const priceHidden=priceState==='restricted'&&productId===11;
    return {productId,priceHidden,priceSource:productId===11?'configured':'cost',materialPrice:priceHidden?null:productId===11?2500000:150000};
   })});
  }
  return json(data[path]||[]);
 });
 const page=await context.newPage(),failures=[];
 page.on('pageerror',e=>failures.push(e.message));
 await page.goto(base+'/?section=system');
 const price=page.getByLabel('سعر المنظومة',{exact:true}),step=page.locator('#system-step-4');
 const amount=step.getByTestId('system-materials-total'),comparison=step.getByTestId('system-price-difference');
 const minimum=step.getByTestId('system-minimum-price'),save=page.locator('.deskSave');
 const refresh=()=>page.evaluate(()=>window.dispatchEvent(new Event('solar-notification')));
 const assertText=(node,text)=>node.filter({hasText:text}).waitFor();
 await price.waitFor();
 assert.equal(await amount.count(),0);
 await page.locator('.partySearch input[role=combobox]').fill('عميل');
 await page.getByRole('option',{name:/عميل اختبار/}).click();
 await page.getByLabel('عنوان التنصيب',{exact:true}).fill('بغداد');
 for(const [id,qty] of [[11,'٢'],[12,'١٢']]){
  const search=page.locator('[data-invoice-search]');
  await search.fill('00'+id);await search.press('Enter');
  await page.locator('[data-quantity-id="'+id+'"]').fill(qty);
 }
 await assertText(amount,'6,800,000');
 assert.equal(await price.inputValue(),'');
 assert.equal(await minimum.count(),0);
 await price.fill('٦٬٥٠٠٬٠٠٠');
 await assertText(comparison,'300,000');
 assert.equal(await comparison.getAttribute('data-tone'),'loss');
 await assertText(page.locator('.systemReviewPriceAlert'),'300,000');
 assert(await save.isEnabled(),'Free pricing permits selling below the reference with a warning');
 await price.fill('6800000');
 assert.equal(await comparison.getAttribute('data-tone'),'equal');
 await price.fill('7800000');
 await assertText(comparison,'1,000,000');
 assert.equal(await comparison.getAttribute('data-tone'),'gain');
 await price.fill('8000001');
 await assertText(page.locator('.debtNotice'),'تتجاوز هذه الحركة');
 assert(await save.isDisabled(),'Above the shared customer limit');
 await price.fill('8000000');
 await assertText(page.locator('.debtNotice'),'المتاح بعد الفاتورة');
 assert(await save.isEnabled(),'Exact limit should still allow the sale');
 await price.fill('7800000');
 free=false;await refresh();
 await assertText(minimum,'7,820,000');
 assert(await save.isDisabled());
 await step.getByRole('button',{name:'استخدام الحد الأدنى للسعر'}).click();
 assert.equal(await price.inputValue(),'7,820,000');
 assert(await save.isEnabled());
 priceState='restricted';await refresh();
 await assertText(step,'محجوب');
 for(const node of [comparison,amount,minimum])assert.equal(await node.count(),0);
 assert(!/6,800,000|1,020,000/.test(await page.locator('.deskCheckout').innerText()));
 priceState='failed';await refresh();
 await assertText(step,'تعذّر تحديث المجموع');
 assert(await save.isDisabled());
 priceState='current';await step.getByRole('button',{name:'تحديث حالة التسعير'}).click();
 await assertText(amount,'6,800,000');
 await page.locator('[data-quantity-id="12"]').fill('');
 await assertText(step,'راجع المواد');
 assert.equal(await amount.count(),0);
 await page.getByRole('button',{name:'حذف لوح اختبار'}).click();
 await assertText(amount,'5,000,000');
 for(const width of [320,390,768,1366]){
  await page.setViewportSize({width,height:844});
  const fits=await step.evaluate(node=>[node,...node.querySelectorAll('.systemPriceField *')].every(e=>!e.clientWidth||e.scrollWidth<=e.clientWidth+2));
  assert(fits,'Pricing overflow at '+width);
 }
 assert.deepEqual(failures,[]);
 console.log('PASS system invoice pricing, minimum, access, recovery and layout');
}finally{await browser.close();}
