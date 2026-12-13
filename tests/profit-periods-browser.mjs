// Normal app routes, authenticated local PostgREST, and a fresh profit-periods-browser-fixture.sql.
import assert from 'node:assert/strict';
process.env.SOLAR_FIXTURE_DB ||= 'solar_v4144_profit_browser';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3542';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3508';
const {createHarness,db,ids,rpc,fingerprint}=await import('./version4-browser-support.mjs');
assert.ok(['solar_v4144_profit_browser','solar_v4150_profit_browser'].includes(db));
const day='2025-12-01';
const filters={date_from:day,date_to:day,sale_type:'all'};
const readBalance=(who,ownerId,from='',to='')=>rpc(who,'solar_profit_workspace',{action:'balance',payload:{ownerId,from,to,type:'all'}});
const h=await createHarness('profit-periods');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const view=(page,key)=>page.locator('[data-profit-scope="'+key+'"]');
async function expectAmount(page,testId,expected){
 await page.waitForFunction(({testId,expected})=>{
  const amount=document.querySelector('[data-testid="'+testId+'"] bdi')?.textContent;
  return amount!=null && Number(amount.replaceAll(',',''))===expected;
 },{testId,expected});
}
async function quickReport(page,ctx,region,label){
 const [preview]=await Promise.all([ctx.waitForEvent('page'),button(region,'معاينة وحفظ PDF').click()]);
 await preview.locator('#pdfPrint:not([disabled])').waitFor({timeout:60000});
 assert.ok(await preview.locator('.pdfPage img').count());
 await preview.evaluate(()=>{window.print=()=>{window.__verifiedPrint=true;};});
 await preview.locator('#pdfPrint').click();
 assert.equal(await preview.evaluate(()=>window.__verifiedPrint),true);
 const [file]=await Promise.all([preview.waitForEvent('download'),preview.locator('#pdfDownload').click()]);
 await file.saveAs(h.dir+'/'+label+'.pdf');
 await preview.close();
 return visibleText(await page.evaluate(()=>window.__documentHtmls.at(-1)));
}
async function setPeriod(page,from,to){
 await button(page,'فترة مخصصة').click();
 await page.getByLabel('بداية فترة الأرباح',{exact:true}).fill(from);
 await page.getByLabel('نهاية فترة الأرباح',{exact:true}).fill(to);
 await button(page,'تطبيق الفترة').click();
}
const visibleText=html=>html.replace(/<[^>]+>/g,' ').replaceAll(',','');
async function checkPostedFigures(){
 const [company,all,owner,personal,list]=await Promise.all([
  readBalance('admin','all',day,day),readBalance('admin','all'),
  readBalance('admin',ids.owner,day,day),readBalance('owner',ids.owner,day,day),
  rpc('admin','solar_profit_report_users',filters)
 ]);
 assert.equal(company.period.earned,5100);
 assert.deepEqual([all.period.earned,all.period.settled,all.remaining],[6100,1000,5100]);
 assert.deepEqual(owner.comparison,{companyEarned:4000,personalEarned:3200});
 assert.equal(personal.period.earned,3200);
 assert.ok(!('comparison' in personal));
 const userB=list.users.find(row=>row.id===ids.foreign);
 assert.deepEqual([userB.period.earned,userB.employeeShare,userB.supplierShare,userB.approvedAmount],[1100,250,750,1000]);
 await rpc('owner','solar_profit_report_users',filters,403);
 await rpc('owner','solar_profit_workspace',{action:'balance',payload:{ownerId:'all',from:day,to:day}},403);
 await rpc('owner','solar_profit_workspace',{action:'balance',payload:{ownerId:ids.foreign,from:day,to:day}},403);
}
try{
 const initial=fingerprint();
 await checkPostedFigures();
 const {page,ctx}=await h.open('admin','/?section=profit');
 await view(page,'company-period').waitFor();
 await h.layout(page,'company-period-overview',view(page,'company-period'));
 await setPeriod(page,day,day);
 await expectAmount(page,'profit-period-earned',5100);
 const chart=page.getByRole('region',{name:'تطور الربح',exact:true});
 assert.match(await chart.locator('.profitTrendReadout strong').innerText(),/5,100/);
 const periodExport=button(page,'تصدير التقرير');
 await periodExport.click();
 const actions=page.locator('.companyProfit .reportExport').first();
 const reportHtml=visibleText(await h.report(page,ctx,actions,'company-period-report'));
 assert.ok(reportHtml.includes(day)&&reportHtml.includes('5100'));
 const [printView]=await Promise.all([ctx.waitForEvent('page'),button(actions,'معاينة').click()]);
 await printView.locator('#pdfPrint:not([disabled])').waitFor();
 await printView.evaluate(()=>{window.print=()=>{window.__verifiedPrint=true;};});
 await printView.locator('#pdfPrint').click();
 assert.equal(await printView.evaluate(()=>window.__verifiedPrint),true);
 await printView.close();
 await view(page,'company-all-time').click();
 await expectAmount(page,'profit-period-earned',6100);
 await expectAmount(page,'profit-current-balance',5100);
 await expectAmount(page,'margin-internal',800);
 await expectAmount(page,'margin-customer',4700);
 await expectAmount(page,'margin-invoices',5500);
 await expectAmount(page,'margin-other',600);
 const splitDoc=await quickReport(page,ctx,page.locator('.marginPaper'),'company-split');
 for(const text of ['ضمن الشركة','ضمن الزبون','800','4700','5500','6100'])assert.ok(splitDoc.includes(text),text);
 await h.layout(page,'company-lifetime',view(page,'company-all-time'));
 await button(page,'تصدير التقرير').click();
 const lifetime=visibleText(await h.report(page,ctx,page.locator('.companyProfit .reportExport').first(),'company-lifetime-report'));
 assert.ok(lifetime.includes('6100')&&lifetime.includes('5100'));
 await view(page,'company-period').click();
 await expectAmount(page,'profit-period-earned',5100);
 const saleType=page.getByLabel('نوع مبيعات تقرير الأرباح',{exact:true});
 let rejected=false;
 h.setIntercept(async({route,call})=>{
  if(!rejected&&call.path.endsWith('solar_profit_workspace')&&call.body?.action==='balance'&&call.body.payload.type==='system'){
   rejected=true;
   await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'تعذر تحميل فترة الاختبار'})});
   return true;
  }
  return false;
 });
 await saleType.selectOption('system');
 await page.getByRole('alert').filter({hasText:'تعذر تحميل فترة الاختبار'}).waitFor();
 assert.equal((await page.getByTestId('profit-period-earned').innerText()).trim(),'—');
 h.setIntercept(null);
 await button(page,'إعادة تحميل الأرباح').click();
 await expectAmount(page,'profit-period-earned',600);
 await saleType.selectOption('all');
 await expectAmount(page,'profit-period-earned',5100);
 await view(page,'user-period').click();
 await button(page,'حسب الفترة').click();
 const a=page.locator('[data-profit-user="'+ids.owner+'"]'),b=page.locator('[data-profit-user="'+ids.foreign+'"]');
 await a.waitFor();
 assert.match(await a.innerText(),/3,200/);
 assert.match(await b.innerText(),/1,100/);
 await h.layout(page,'user-profits-period',a);
 const search=page.getByLabel('بحث عن مستخدم في الأرباح');
 await search.fill('التسعير المحدد');
 assert.equal(await b.count(),0);
 await search.fill('');
 await button(page,'تصدير القائمة').click();
 const roster=visibleText(await h.report(page,ctx,page.locator('.profitOwnersPanel .reportExport').first(),'staff-profit-period-report'));
 for(const value of ['بائع التسعير المحدد','بائع الكلفة الأصلية','3200','1100','250','750'])assert.ok(roster.includes(value),value);
 await a.click();
 await expectAmount(page,'profit-period-earned',3200);
 const detail=page.locator('.companyProfit');
 assert.match(await detail.innerText(),/4,000/);
 await h.layout(page,'individual-period-detail',page.getByRole('heading',{name:'أساس احتساب ربح المستخدم'}));
 await button(page,'تصدير التقرير').click();
 const ownerDoc=visibleText(await h.report(page,ctx,detail.locator('.reportExport').first(),'individual-profit-period'));
 assert.ok(ownerDoc.includes('3200')&&ownerDoc.includes('4000'));
 assert.ok(!ownerDoc.includes('بائع الكلفة الأصلية'));
 await button(page,'كل المستخدمين').click();
 await b.click();
 await expectAmount(page,'profit-period-earned',1100);
 const approved=detail.locator('section').filter({has:page.getByRole('heading',{name:'الحصص المعتمدة خلال الفترة'})}).last();
 for(const value of ['250','750'])assert.ok((await approved.innerText()).includes(value));
 await h.layout(page,'approved-user-supplier-shares',approved);
 await button(page,'من آخر تصفية').click();
 await expectAmount(page,'cycle-earned',1100);
 await expectAmount(page,'cycle-available',1100);
 const cycle=page.locator('.profitCycle');
 assert.match(await cycle.innerText(),/01\/12\/2025 19:30/);
 await h.layout(page,'since-approval',cycle);
 const recent=await quickReport(page,ctx,cycle,'since-approval');
 assert.ok(recent.includes('1100')&&!recent.includes('بائع التسعير المحدد'));
 await button(page,'كل المستخدمين').click();
 await button(page,'تصدير القائمة').click();
 const cycles=visibleText(await h.report(page,ctx,page.locator('.profitOwnersPanel .reportExport').first(),'cycles'));
 assert.ok(cycles.includes('3200')&&cycles.includes('1100')&&cycles.includes('4300'));
 const {page:own,ctx:ownCtx}=await h.open('owner','/?section=profit');
 await expectAmount(own,'cycle-earned',3200);
 assert.doesNotMatch(await own.locator('.profitCycle').innerText(),/ضمن الشركة|4,000|6,100/);
 await button(own,'حسب الفترة').click();
 await setPeriod(own,day,day);
 await expectAmount(own,'personal-period-earned',3200);
 assert.equal(await view(own,'company-period').count(),0);
 assert.equal(await view(own,'user-period').count(),0);
 assert.doesNotMatch(await own.locator('main').first().innerText(),/بائع الكلفة الأصلية|الربح على كلفة الشركة|4,000|5,100|6,100/);
 await h.layout(own,'own-period-report',own.getByTestId('personal-period-earned'));
 await button(own,'تصدير كشف أرباحي').click();
 const ownActions=own.locator('.reportExport:visible').first();
 const personalDoc=visibleText(await h.report(own,ownCtx,ownActions,'personal-period'));
 assert.ok(personalDoc.includes('3200'));
 assert.doesNotMatch(personalDoc,/بائع الكلفة الأصلية|الربح على كلفة الشركة|4000|5100|6100/);
 assert.equal(h.calls.filter(call=>call.who==='owner'&&call.path.endsWith('solar_profit_report_users')).length,0);
 await button(own,'تسوية أرباحي').click();
 await own.getByTestId('staff-profit-current-balance').waitFor();
 assert.equal(fingerprint(),initial);
 h.checks.verified={baghdadDay:day,periodCompany:5100,lifetimeEarned:6100,lifetimeRemaining:5100,employeeProfit:3200,employeeCompanyBasis:4000,paidShare:250,supplierShare:750,restrictedOwner:true,readOnly:true};
 await h.finish();
 console.log('PASS scoped company and individual profit reports, strict personal basis, rendered PDF previews and responsive layouts');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
