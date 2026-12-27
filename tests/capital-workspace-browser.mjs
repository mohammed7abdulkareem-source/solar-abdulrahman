// Run against an isolated local v4 browser fixture. Use a real authenticated
// app session. Only the capital response changes to exercise edge cases.
import assert from 'node:assert/strict';
import {createHarness,fingerprint} from './version4-browser-support.mjs';
import {exampleCapital} from './capital-test-data.mjs';

const h=await createHarness('capital-workspace');
const s=exampleCapital(),before=fingerprint();
const additions=Array.from({length:41},(_,i)=>({
 id:500+i,name:'الفرع التجريبي '+(i+1)+(i%4===0?' لتجهيز وتركيب منظومات الطاقة الشمسية والبطاريات':''),
 balance:50000+i,phone:'0700000'+String(i+1001)
}));
const increment=additions.reduce((sum,r)=>sum+r.balance,0);
s.customers.rows.push(...additions);
s.customers.receivable+=increment;s.assets+=increment;
s.suppliers.rows[0].balance+=increment;s.suppliers.payable+=increment;s.liabilities+=increment;
for(const [part,field] of [[s.customers,'receivable'],[s.suppliers,'payable']]){
 part.rows[1].balance+=2000000000;part[field]+=2000000000;
}
s.suppliers.rows[1].amount+=2000000000;
s.assets+=2000000000;s.liabilities+=2000000000;
let payload=s;
const calls=()=>h.calls.filter(c=>c.path.endsWith('/solar_capital_current_snapshot')).length;
const sizes=[320,360,390,430,768,1024,1366];
try{
 h.setIntercept(async({route,call})=>{
  if(!call.path.endsWith('/solar_capital_current_snapshot'))return false;
  await route.fulfill({json:payload,headers:{'access-control-allow-origin':'*'}});
  return true;
 });
 const {page,ctx}=await h.open('admin','/?section=capital');
 const workspace=page.locator('.capPage'),summary=workspace.locator('.capHero'),detail=workspace.locator('.capDetail');
 const show=async key=>{
  await page.locator('[data-capital="'+key+'"]').click();
  await detail.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('capitalView'),key);
 };
 const back=async()=>{
  await workspace.locator('.capBack').click();await summary.waitFor();
  assert.equal(new URL(page.url()).searchParams.has('capitalView'),false);
 };
 const checkLayout=async(label,width,large)=>{
  await page.setViewportSize({width,height:860});
  await page.evaluate(async large=>{
   document.body.dataset.solarText=large?'large':'standard';
   await document.fonts.ready;
   window.scrollTo(0,0);
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },large);
  const errors=await page.evaluate(()=>{
   const bad=[];
   if(document.body.scrollWidth>innerWidth+1)bad.push('body');
   for(const el of document.querySelectorAll('.capPage :is(button,select,.capAmount,.capAmount bdi,.capItem,.capJump,.capHeader,.capActions)')){
    if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)bad.push(el.className+' '+el.textContent.slice(0,60));
    if(el.matches('.capAmount')&&el.offsetHeight>parseFloat(getComputedStyle(el).lineHeight)*1.7)bad.push('wrapped '+el.textContent);
   }
   return bad;
  });
  assert.deepEqual(errors,[],label+' @ '+width+'px '+errors.join(' | '));
  if([320,390,1366].includes(width))await page.screenshot({path:h.dir+'/'+label+'-'+width+'.png'});
 };
 await summary.waitFor();const initial=calls();
 assert.ok(initial>=1);
 assert.equal(await page.locator('.top .workspaceBack').count(),0);
 assert.equal(await workspace.locator('.capNet bdi').innerText(),'-201,350');
 for(const width of sizes)await checkLayout('summary',width,width<=360);
 await workspace.locator('.capPrecision').click();
 assert.equal(await workspace.locator('.capNet bdi').innerText(),'-201,349.77');
 for(const width of sizes)await checkLayout('precise',width,true);
 await page.setViewportSize({width:390,height:860});
 await show('payable');
 assert.equal(await detail.locator('.capItem').count(),2);
 const currency=detail.getByLabel('عملة حساب المورد');
 await currency.selectOption('USD');
 assert.equal(await detail.locator('.capItem').count(),1);
 assert.match(await detail.innerText(),/مورد خارجي/);
 assert.doesNotMatch(await detail.innerText(),/مورد السلفة|مورد محلي/);
 for(const width of [320,360,390])await checkLayout('payable',width,true);
 await page.goBack();await summary.waitFor();
 await page.goForward();await detail.waitFor();await back();
 await show('stock');
 await detail.getByRole('searchbox').fill('a١٢٣');
 assert.equal(await detail.locator('.capItem').count(),1);
 assert.match(await detail.innerText(),/300,000\.38/);
 assert.match(await detail.innerText(),/المحجوز للنقل/);
 await checkLayout('stock',320,true);
 await back();await show('receivable');
 const search=detail.getByRole('searchbox');
 await search.fill('٠٧٠٠٠٠٠٠٠٠١');
 assert.equal(await detail.locator('.capItem').count(),1);
 assert.match(await detail.locator('.capItem').innerText(),/عميل الشرق/);
 await search.fill('غير موجود');
 assert.ok(await detail.locator('.capReportBtn').isDisabled());
 await detail.getByRole('button',{name:'مسح التصفية'}).click();
 assert.equal(await detail.locator('.capItem').count(),20);
 await detail.locator('.capMore').click();assert.equal(await detail.locator('.capItem').count(),40);
 await search.fill('التجريبي');
 assert.equal(await detail.locator('.capItem').count(),20);
 assert.equal(await page.evaluate(()=>window.__documentHtmls.length),0,'a PDF was rendered during normal browsing');
 assert.equal(calls(),initial,'local filters or history reloaded the financial statement');
 await checkLayout('customers',390,false);
 await detail.locator('.capReportBtn').click();
 const html=await h.report(page,ctx,detail.locator('.reportExport'),'filtered');
 assert.equal((html.match(/الفرع التجريبي/g)||[]).length,41,'report was limited to the first page');
 assert.ok(h.checks.filteredPDF.pages>=2);
 assert.ok(html.includes(increment.toLocaleString('en-US')));
 assert.doesNotMatch(html,/عميل الشرق|عميل دائن/);
 await back();
 await workspace.locator('.capReportBtn').click();
 const report=await h.report(page,ctx,workspace.locator('.reportExport'),'total');
 assert.equal(h.checks.totalPDF.pages,1);
 assert.match(report,/-201,349\.77/);
 const [print]=await Promise.all([ctx.waitForEvent('page'),workspace.locator('.reportButton.print').click()]);
 await print.waitForFunction(()=>window.__printCalls>0);await print.close();
 assert.equal(calls(),initial);
 payload={...s,net:0};
 await workspace.locator('.capReload').click();
 await workspace.getByRole('alert').waitFor();
 assert.equal(await summary.count(),0);
 assert.equal(await workspace.locator('.reportExport').count(),0);
 payload=s;
 await workspace.getByRole('button',{name:'إعادة المحاولة'}).click();await summary.waitFor();
 assert.equal(calls(),initial+2);
 // The cash tab opens the same full workspace. Back goes to the capital
 // summary first, then to the originating cash overview.
 const cash=await h.open('admin','/?section=cash&cashView=profits');
 const cashLink=cash.page.getByRole('tab',{name:'تفاصيل رأس المال'});
 await cashLink.waitFor();
 await cash.page.setViewportSize({width:320,height:820});
 await cash.page.evaluate(async()=>{document.body.dataset.solarText='large';await document.fonts.ready;});
 assert.ok(await cashLink.evaluate(el=>el.parentElement.scrollWidth<=el.parentElement.clientWidth+1),'cash capital tab exceeds the viewport');
 await cash.page.locator('.cfProfit .cfFinanceStats').getByText('-201,350',{exact:true}).waitFor();
 await cashLink.click();
 await cash.page.locator('.capHero').waitFor();
 assert.equal(new URL(cash.page.url()).search,'?section=capital');
 await cash.page.locator('[data-capital=stock]').click();
 await cash.page.locator('.capDetail').waitFor();
 await cash.page.locator('.capBack').click();
 await cash.page.locator('.capHero').waitFor();
 await cash.page.locator('.capBack').click();
 await cashLink.waitFor();
 assert.equal(new URL(cash.page.url()).search,'?section=cash&cashView=profits');
 assert.equal(fingerprint(),before);
 h.checks.capital={sizes,localNavigation:true,noEagerDocuments:true,print:true,filteredRows:41,untouched:true};
 await h.finish();
 console.log('PASS capital workspace, narrow screens, larger fonts, browser history, local filters, complete PDF, share, print and invalid snapshot recovery');
}catch(e){
 await h.fail(e);throw e;
}finally{await h.close()}
