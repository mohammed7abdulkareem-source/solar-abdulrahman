// Run against a loopback Next build. Serve synthetic responses for all cloud requests.
import assert from 'node:assert/strict';
import {base,ids,tokenFor} from './version4-browser-support.mjs';
const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
const profile={id:ids.admin,display_name:'مدير تجريبي',phone:'07700000000',active:true,is_admin:true,user_type:'admin_staff',permissions:{}};
const owner={id:ids.owner,name:'مسؤول مبيعات تجريبي'};
const chosen={id:40,name:'شركة الاختبار للطاقة الشمسية والتجارة العامة المحدودة',phone:'07700000010 / 07501234567',
 owner_id:owner.id,owner_name:owner.name,customer_type:'wholesale'};
const customers=[...Array.from({length:36},(_,id)=>({...chosen,id:id+1,phone:null,name:'عميل تجريبي '+(id+1),customer_type:'system'})),chosen];
const invoices=Array.from({length:36},(_,i)=>({kind:'sale',cash:false,total:100,date:'2024-03-23T05:00:00Z',id:i+1,receiptNo:i+1}));
const record={...chosen,balance:123456789012.25,token:'local-1',rows:[
 ...invoices,{kind:'sale',cash:true,receiptNo:701,date:'2024-03-31T20:59:00Z',total:850,id:40},
 {kind:'sale',receiptNo:702,date:'2024-03-31T21:00:00Z',cash:false,total:123456786012.25,id:41},
 {id:42,date:'2024-04-02T09:00:00Z',kind:'customer_payment',total:500,receiptNo:703,canEditReceipt:true},
 {id:43,date:'2024-04-02T09:05:00Z',receiptRestricted:true,effect:-100,receiptNo:704,notes:'FORBIDDEN',canEditReceipt:true}
]};
const receipt={id:90000001,receiptNo:24,supplierId:2,party:'مجهز الاختبار',date:'2024-04-10T11:10:00Z',kind:'supplier_payment',
 amount:5700000,total:5700000,cash:true,cashCurrency:'IQD',cashAmount:5700000,accountRevision:1,accountCurrency:'USD',
 accountAmount:3366.8,marketRate:1693,creatorName:'محاسب تجريبي'};
const errors=[],batches=[];
let denied=false,disconnect=false;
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
  if(path==='rpc/solar_statement_customers')return reply(denied?[]:customers);
  if(path==='rpc/solar_customer_statement'){
   if(denied)return reply({code:'42501',message:'access denied'},403);
   if(disconnect)return route.abort('failed');
   assert.equal(req.postDataJSON().customer_id,chosen.id);
   return reply(record);
  }
  if(path==='rpc/solar_customer_invoice_report_batch'){
   const {invoice_ids}=req.postDataJSON();
   batches.push(invoice_ids);
   return reply({customerName:chosen.name,rows:invoice_ids.map(id=>({id,kind:'sale',items:[{product_name:'مادة '+id,price:100,qty:1}]}))});
  }
  if(path==='rpc/solar_payment_history')return reply(req.postDataJSON().action==='get'?{type:'supplier',receipt}:{rows:[receipt],count:1});
  if(path==='rpc/solar_fx'&&req.postDataJSON().action==='statement')return reply({supplierId:2,revision:2,currency:'IQD',rows:[
   {id:1,created_at:'2024-01-02T10:00:00Z',currency:'USD',revision:1,entry_type:'opening',delta:3500},
   {id:2,created_at:receipt.date,currency:'USD',revision:1,transaction:{id:receipt.id,kind:receipt.kind,total:receipt.total,cash:true},delta:-3366.80}
  ]});
  return reply([]);
 });
 const page=await ctx.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 const button=name=>page.getByRole('button',{name,exact:true});
 const field=name=>page.getByLabel(name,{exact:true});
 const widthCheck=async (target=page)=>{
  for(const width of [320,360,390,430,650,768,874,875,1024,1366]){
   await target.setViewportSize({width,height:844});
   const issues=await target.evaluate(()=>[...document.querySelectorAll('html,.ledgerMoney,.ledgerTrail,.ledgerPosted,.ledgerHead,.voucherSummary,.pdfSide')].filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
   assert.deepEqual(issues,[],'overflow at width '+width+': '+JSON.stringify(issues));
  }
  await target.setViewportSize({width:390,height:844});
 };
 await page.goto(base);
 await page.locator('.generalSectionCard').first().waitFor();
 assert.equal(await page.locator('.generalCategoryNav').count(),0);
 assert.equal(await page.getByText('الوصول السريع',{exact:true}).count(),0);
 await page.locator('.generalSectionCard[href*="customerStatement"]').click();
 const options=page.locator('.directoryList [role=option]');
 await options.first().waitFor();
 assert.equal(await options.count(),30);
 await page.locator('button.ledgerMore').click();assert.equal(await options.count(),37);
 await button('جملة').click();assert.equal(await options.count(),1);
 const search=field('بحث عميل الكشف');
 await search.fill('+٩٦٤٧٥٠١٢٣٤٥٦٧');
 await search.press('ArrowDown');await search.press('Enter');
 const balance=page.getByTestId('statement-balance');
 await balance.filter({hasText:'123,456,789,012.25'}).waitFor();
 assert.equal(await page.locator('.ledgerExport').count(),0);
 const rows=page.locator('.ledgerRows article');
 assert.equal(await rows.count(),30);assert.equal(await rows.first().getAttribute('data-entry'),'43');
 assert.equal(await rows.first().getByRole('button').count(),0);
 assert.ok(!(await page.locator('.ledgerRows').innerText()).includes('FORBIDDEN'));
 await widthCheck();
 await page.locator('button.ledgerMore').click();assert.equal(await rows.count(),40);
 await button('مبيعات').click();
 await page.locator('.partyInvoiceItems').first().waitFor();
 assert.equal(batches[0].length,30);
 await button('تسديدات').click();assert.equal(await rows.count(),1);
 assert.match(await rows.first().innerText(),/123,456,789,112.25/);
 assert.match(await page.locator('.ledgerMatch').innerText(),/500/);
 await button('مسح التصفية').click();
 await button('تصفية حركات الحساب').click();
 await field('من تاريخ').fill('2024-04-01');await field('إلى تاريخ').fill('2024-03-31');
 assert.equal(await button('تصدير').isDisabled(),true);
 await field('من تاريخ').fill('2024-03-01');await button('عرض النتائج').click();
 assert.equal(await balance.innerText(),'3,600');
 await button('مسح التصفية').click();await field('بحث حركات الحساب').fill('#٧٠١');
 assert.equal(await rows.count(),1);assert.match(await rows.innerText(),/بلا أثر/);
 await button('مسح التصفية').click();await button('تصدير').click();
 const report=page.locator('.ledgerExport');
 await report.locator('.reportButton.download:enabled').waitFor({timeout:55000});
 const [popup]=await Promise.all([page.waitForEvent('popup'),report.locator('.reportButton.preview').click()]);
 await popup.locator('#pdfDownload:enabled').waitFor();
 assert.ok(await popup.locator('.pdfPage').count()>1);await popup.close();
 const [csv]=await Promise.all([page.waitForEvent('download'),report.locator('.ledgerCsv').click()]);
 const {readFile}=await import('node:fs/promises');
 const file=await readFile(await csv.path(),'utf8');assert.ok(file.includes('123456789012.25')&&!file.includes('FORBIDDEN'));
 await button('إغلاق التصدير').click();
 disconnect=true;await button('تحديث الحساب').click();
 await page.locator('.ledgerWarning').first().waitFor();assert.equal(await rows.count(),0);
 disconnect=false;await button('إعادة المحاولة').click();await balance.waitFor();
 denied=true;await button('تحديث الحساب').click();
 await page.getByText(/لم تعد لديك صلاحية/).first().waitFor();
 assert.equal(await rows.count(),0);assert.equal(await report.count(),0);
 await button('رجوع إلى اختيار العميل').click();
 await search.waitFor();assert.equal(await search.inputValue(),'+٩٦٤٧٥٠١٢٣٤٥٦٧');assert.equal(await options.count(),0);

 await page.goto(base+'/?section=paymentHistory');
 await page.locator('.paymentArchiveCard.supplier').waitFor();
 if(!await page.locator('.paymentArchiveDetail').count())await button('تفاصيل الوصل والمعاينة').click();
 await page.locator('.voucherSummaryBalance').waitFor();
 const voucher=await page.locator('.voucherSummary').innerText();
 for(const amount of ['5,700,000','1,693','3,366.80','3,500','133.20'])assert.ok(voucher.includes(amount),amount);
 await widthCheck();
 const [preview]=await Promise.all([page.waitForEvent('popup'),page.locator('.paymentArchiveDetail .reportButton.preview').click()]);
 await preview.locator('#pdfDownload:enabled').waitFor();
 assert.equal(await preview.locator('.pdfPage').count(),1);
 assert.match(await preview.title(),/وصل تسديد مورد #24/);
 await widthCheck(preview);
 await preview.selectOption('#pdfZoom','3');
 assert.ok(await preview.evaluate(()=>document.querySelector('.pdfPages').scrollWidth>innerWidth));
 await preview.close();
 assert.deepEqual(errors,[]);
 console.log('PASS customer statement, balances, visibility, printable report, supplier voucher and mobile widths');
}finally{await browser.close();}
