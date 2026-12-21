// Run against a loopback Next build. Serve synthetic responses for all cloud requests.
import assert from 'node:assert/strict';
import {base,ids,tokenFor} from './version4-browser-support.mjs';
import {baghdadToday} from '../app/party-balances-utils.mjs';
const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
const profile={id:ids.admin,display_name:'مدير تجريبي',phone:'07700000000',active:true,is_admin:true,user_type:'admin_staff',permissions:{}};
const owner={id:ids.owner,name:'مسؤول مبيعات تجريبي'};
const sample={name:'شركة الاختبار للطاقة الشمسية وأعمال الصيانة',owner_id:owner.id,owner_name:owner.name,phone:'07700000001 / 07700000002'};
const rows=[
 {...sample,id:11,customer_type:'wholesale',balance:123456789012.34,last_payment:1000,last_payment_at:'2024-10-31T21:01:00Z'},
 {...sample,id:12,customer_type:'system',balance:250000,name:'عميل ثان',phone:null},
 {...sample,id:13,customer_type:'system',balance:0},
 {...sample,id:14,customer_type:'system',balance:-3500}
];
const calls=[],errors=[];
let state='ready',resume;
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',hasTouch:true});
 ctx.setDefaultTimeout(10000);
 await ctx.addInitScript(session=>localStorage.setItem('sb-afxxaafsuscwyjzrnagc-auth-token',JSON.stringify(session)),
  {user:{id:ids.admin},access_token:tokenFor(ids.admin),refresh_token:'local',expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer'});
 await ctx.routeWebSocket(/.*/,socket=>socket.close());
 await ctx.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===new URL(base).origin)return route.continue();
  if(url.hostname!=='afxxaafsuscwyjzrnagc.supabase.co')return route.abort();
  const path=url.pathname.replace('/rest/v1/',''),headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const reply=(json,status=200)=>route.fulfill({status,headers,json});
  if(path==='profiles')return reply(req.headers().accept?.includes('object')?profile:[profile]);
  if(path==='/auth/v1/user')return reply({id:ids.admin});
  if(path==='rpc/solar_section_layout')return reply({mode:'general',revision:1,mobileColumns:3,desktopColumns:6,order:[]});
  if(path==='rpc/solar_party_balances'){
   const {as_of,report_kind}=req.postDataJSON();
   calls.push({as_of,report_kind});
   if(state==='denied')return reply({code:'42501',message:'invalid scope'},403);
   if(state==='offline')return route.abort('failed');
   if(state==='waiting')await new Promise(resolve=>{resume=resolve;});
   const records=as_of===baghdadToday()?rows:[rows[1]];
   return reply({rows:records,as_of,owners:[owner],scope:'جميع المستخدمين'});
  }
  if(path==='rpc/solar_user_debt_limits')return reply([{userId:owner.id,usedIQD:123457039012.34,limitIQD:150000000000}]);
  return reply([]);
 });
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/?section=customerDebts');
 const button=name=>page.getByRole('button',{name,exact:true});
 const field=name=>page.getByLabel(name,{exact:true});
 const total=page.getByTestId('debt-total');
 const cards=page.locator('.dueRow');
 const amount=async text=>total.filter({hasText:text}).waitFor();
 await amount('123,457,039,012.34');
 assert.equal(await cards.count(),2);
 assert.equal(await page.locator('.reportExport').count(),0);
 const initial=calls.length;
 await page.evaluate(()=>document.fonts.ready);
 for(const width of [320,360,390,430,589,590,670,768,819,820,900,1024,1180,1440]){
  await page.setViewportSize({width,height:844});
  const overflows=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.dueWorkspace,.dueSummary,.dueRow,.duePaid,.dueActions,.dueContact,.dueAmount,.dueIdentity')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className));
  assert.deepEqual(overflows,[],'unexpected width '+width+' '+JSON.stringify(overflows));
  const splitAmounts=await page.locator('.dueMoney bdi').evaluateAll(nodes=>nodes.filter(n=>{
   const range=document.createRange();
   range.selectNodeContents(n);
   return range.getClientRects().length>1;
  }).map(n=>n.textContent));
  assert.deepEqual(splitAmounts,[],'amount split across lines at '+width);
 }
 await page.setViewportSize({width:390,height:844});
 await field('مستخدم تقرير المدينين').selectOption(owner.id);
 await page.locator('.dueCapacity').waitFor();
 await button('منظومات').click();await amount('250,000');
 assert.equal(await page.locator('.dueCapacity').count(),0);
 await field('بحث الأرصدة').fill('لا يطابق');
 await page.locator('.dueEmpty').waitFor();
 assert.ok(await button('تصدير').isDisabled());
 await page.locator('.dueEmpty button').click();
 await amount('123,457,039,012.34');
 await field('بحث الأرصدة').fill('+9647700000002');
 assert.equal(await cards.count(),1);
 await button('مسح بحث الأرصدة').click();
 await field('ترتيب المدينين').selectOption('lowest');
 assert.equal(await cards.first().getAttribute('data-due-id'),'12');
 assert.equal(calls.length,initial,'filtering and sorting should not reload the ledger');
 await button('تصفية').click();
 const date=field('الرصيد لغاية');
 await date.fill('');
 await page.getByRole('alert').filter({hasText:'اختر تاريخاً'}).waitFor();
 assert.equal(await cards.count(),0);
 assert.equal(calls.length,initial,'invalid date must not reach the server');
 state='waiting';
 const pending=page.waitForRequest(req=>req.method()==='POST'&&req.url().includes('solar_party_balances'));
 await date.fill('2024-12-01');await pending;
 await page.locator('.dueLoading').waitFor();
 assert.ok(resume);
 state='ready';
 await date.fill(baghdadToday());await amount('123,457,039,012.34');
 resume();await page.waitForTimeout(120);
 assert.equal(await cards.count(),2);
 await date.fill('2024-12-10');await amount('250,000');
 assert.equal(await page.locator('.duePay').count(),0);
 await button('عرض النتائج').click();
 for(const failure of ['offline','denied']){
  state=failure;
  await button('تحديث الأرصدة').click();
  await page.getByRole('alert').filter({hasText:failure==='offline'?'تعذّر تحميل':'صلاحية'}).waitFor();
  assert.equal(await cards.count(),0);
  assert.equal(await total.count(),0);
  assert.ok(await button('تصدير').isDisabled());
  state='ready';await button('إعادة المحاولة').click();await amount('250,000');
 }
 await button('عرض رصيد اليوم').click();await amount('123,457,039,012.34');
 assert.equal(await page.locator('.duePay').count(),2);
 assert.ok(calls.every(c=>c.report_kind==='customers'));
 assert.deepEqual(errors,[]);
 console.log('PASS customer debts: screen widths, scopes, search and sorting, capacities, dates, stale replies and recovery');
}finally{await browser.close();}
