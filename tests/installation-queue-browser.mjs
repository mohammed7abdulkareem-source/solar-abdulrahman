// Run against an isolated, migrated V4 fixture with the standard admin and seller.
// The harness blocks non-local network requests and uses a disposable PostgREST.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
process.env.SOLAR_FIXTURE_DB||='solar_v4148_install_browser';
process.env.SOLAR_FIXTURE_API||='http://127.0.0.1:3572';
process.env.SOLAR_APP_URL||='http://127.0.0.1:3562';
const {db,ids,createHarness,sql,rpc,fingerprint}=await import('./version4-browser-support.mjs');
assert.equal(db,'solar_v4148_install_browser');
const h=await createHarness('installation-queue');
const uid=randomUUID(),name='مهندس التجربة '+uid.slice(0,6),baseId=Date.now()*10;
const route='/?section=installations';
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const receipt=value=>'#'+String(value).replace(/\d/g,digit=>'٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
const visible=scope=>scope.locator('[data-job-id]').evaluateAll(nodes=>nodes.map(n=>Number(n.dataset.jobId)));
const widthList=[320,360,390,1366];
async function layout(page,scope,label,anchor){
 for(const width of widthList){
  await page.setViewportSize({width,height:885});
  await anchor.evaluate(node=>window.scrollBy({top:node.getBoundingClientRect().top-85,behavior:'instant'}));
  const clipped=await scope.locator('button,input,textarea,select,[data-job-id]').evaluateAll(nodes=>nodes.filter(node=>{
   const box=node.getBoundingClientRect();
   return box.width>0&&(box.left<-1||box.right>innerWidth+1);
  }).map(node=>node.className));
  assert.deepEqual(clipped,[],label+' controls clipped at '+width);
  // An SVG followed by plain text also matches :only-child. Check the label, not only the box.
  const clippedTools=await scope.locator('.officeTool').evaluateAll(buttons=>buttons.filter(button=>{
   if(!button.clientWidth)return false;
   if(button.scrollWidth>button.clientWidth+1)return true;
   const text=document.createRange();
   text.selectNodeContents(button);
   const bounds=button.getBoundingClientRect();
   return Array.from(text.getClientRects()).some(r=>r.width&&(r.left<bounds.left-1||r.right>bounds.right+1));
  }).map(button=>button.innerText||button.getAttribute('aria-label')));
  assert.deepEqual(clippedTools,[],label+' toolbar text clipped at '+width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow at '+width);
  await page.screenshot({path:h.dir+'/'+label+'-'+width+'.png',animations:'disabled'});
 }
 h.checks[label]=widthList;
 await page.setViewportSize({width:390,height:885});
}

try{
 // Thirteen pending tasks span two batches: four booked and nine flexible.
 sql(`begin;
 insert into public.profiles(id,display_name,username,user_type,is_admin,active,permissions,phone)
 values('${uid}','${name}','qa_${uid}','installer',false,true,'{}','07704148101');
 insert into public.transactions(id,kind,total,subtotal,cost,profit,payment_mode,cash,fx_pricing,
  party_name,customer_phone,customer_address,created_by,cashbox_user_id,installer_id,
  install_date,install_time,installation_status,warehouse_status)
 select ${baseId}+n,'system',3500000,3500000,3200000,300000,'credit',false,true,
  'منظومة حي الجامعة '||n,'07704148102','بغداد، حي الجامعة','${ids.owner}','${ids.owner}','${uid}',
  case when n<=4 then (now() at time zone 'Asia/Baghdad')::date + (n-2) end,
  case when n<=4 then '08:00'::time end,'pending',case when n=3 then 'pending' else 'ready' end
 from generate_series(1,13) as n;
 commit;`);
 const baseline=fingerprint();
 const jobs=await rpc(uid,'solar_installation_jobs',{});
 const todayTask=jobs.find(j=>Number(j.id)===baseId+2);
 assert.equal(jobs.length,13);
 assert.ok(jobs.every(j=>j.installerId===uid&&!j.canManage&&!('cost' in j)&&!('profit' in j)&&!('sellingPrice' in j)));
 const {page}=await h.open('admin',route);
 const panel=page.locator('.installationWorkspace');
 const search=panel.getByLabel('بحث بالتنصيبات');
 const calendar=panel.getByRole('region',{name:'جدول مواعيد المهندسين'});
 await panel.locator('[data-job-id]').first().waitFor();
 await panel.getByRole('heading',{name:'إدارة التنصيبات',exact:true}).waitFor();
 await button(panel,'الرجوع إلى الشاشة السابقة').waitFor();
 assert.equal(h.calls.filter(c=>c.path.endsWith('solar_installation_schedule')).length,0);
 await layout(page,panel,'office-queue',panel);
 await panel.locator('[data-stat="all"]').click();
 await panel.locator('.installationFilterButton').click();
 const filters=panel.locator('.installationExtraFilters');
 await filters.getByLabel('المهندس').selectOption(uid);
 assert.equal((await visible(panel)).length,12);
 await panel.getByRole('button',{name:/عرض المزيد/}).click();
 assert.deepEqual((await visible(panel)).sort(),jobs.map(j=>Number(j.id)).sort());
 const stage=filters.getByLabel('حالة المهمة');
 for(const [key,expected] of [['today',11],['pending',12],['in_progress',0],['completed',0],['expenses',0],['waiting',1],['ready',12],['upcoming',2],['flexible',9],['overdue',1],['returned',0]]){
  await stage.selectOption(key);
  assert.equal((await visible(panel)).length,expected,key);
 }
 await stage.selectOption('ready');
 await filters.getByLabel('تاريخ الموعد').fill(todayTask.installDate);
 assert.deepEqual(await visible(panel),[baseId+2]);
 await layout(page,panel,'office-filter',panel.locator('.installationTools'));
 await button(panel,'مسح التصفية').click();
 await search.fill(receipt(todayTask.receiptNo)+' بغداد مهندس ٠٧٧٠٤١٤٨١٠٢');
 assert.deepEqual(await visible(panel),[baseId+2]);
 const target=panel.locator('[data-job-id="'+todayTask.id+'"]');
 assert.equal(await target.locator('.officeJobContent').count(),0,'Search results stay compact');
 await button(target,'عرض ملف التنصيب').click();
 await target.locator('.officeJobContent').waitFor();
 assert.equal(await search.isVisible(),false,'Queue controls are hidden in the dedicated file');
 await layout(page,panel,'office-task',target);
 await button(panel,'العودة إلى القائمة').click();
 await target.locator('.officeJobContent').waitFor({state:'hidden'});
 assert.deepEqual(await visible(panel),[baseId+2]);
 await search.clear();
 await panel.getByRole('button',{name:/جدول مواعيد المهندسين/}).click();
 await calendar.getByLabel('عرض مواعيد مهندس').selectOption(uid);
 await calendar.locator('.installationCalendarEngineers').getByText(/منظومة حي الجامعة 2 /).waitFor();
 assert.equal(await calendar.locator('.installationCalendarEngineers article').count(),1);
 const flexible=calendar.locator('.installationFlexibleTasks');
 assert.equal(await flexible.locator('article').count(),6);
 await button(flexible,'عرض جميع الأعمال المرنة').click();
 assert.equal(await flexible.locator('article').count(),10);
 await button(flexible,'عرض أقل').click();
 assert.equal(await flexible.locator('article').count(),6);
 await layout(page,panel,'office-calendar',calendar);
 const initialDay=await calendar.getByLabel('تاريخ جدول المواعيد').inputValue();
 await button(calendar,'الأسبوع التالي').click();
 assert.notEqual(await calendar.getByLabel('تاريخ جدول المواعيد').inputValue(),initialDay);
 await button(calendar,'اليوم').click();
 assert.equal(await calendar.getByLabel('تاريخ جدول المواعيد').inputValue(),initialDay);
 await calendar.locator('.installationFlexibleTasks').getByRole('button',{name:'فتح المهمة'}).first().click();
 assert.equal((await visible(panel)).length,1);
 await button(panel,'العودة إلى القائمة').click();
 for(const [stage,count] of [['active',13],['review',0],['closed',0],['all',13]]){
  const stat=panel.locator('[data-stat="'+stage+'"]');
  await stat.click();
  assert.equal(await stat.getAttribute('aria-pressed'),'true');
  assert.equal(Number((await stat.locator('b').innerText()).replaceAll(',','')),count,stage);
  assert.equal((await visible(panel)).length,Math.min(12,count),stage);
 }
 const field=(await h.open(uid,route)).page;
 const tasks=field.locator('[data-installer-workspace]');
 await tasks.locator('[data-job-id]').first().waitFor();
 await tasks.getByRole('heading',{name:'مهامي الميدانية',exact:true}).waitFor();
 await button(tasks,'الرجوع إلى الشاشة السابقة').waitFor();
 await layout(field,tasks,'engineer-today',tasks);
 await tasks.locator('[data-agenda-filter="all"]').click();
 assert.equal((await visible(tasks)).length,12);
 await tasks.getByRole('button',{name:/عرض المزيد/}).click();
 assert.deepEqual((await visible(tasks)).sort(),jobs.map(j=>Number(j.id)).sort());
 await tasks.getByLabel('بحث بالتنصيبات').fill(receipt(todayTask.receiptNo)+' الجامعة');
 assert.deepEqual(await visible(tasks),[baseId+2]);
 assert.equal(await tasks.locator('.jobSalePrice,.approvalForm,.installationFinancials').count(),0);
 await tasks.getByRole('button',{name:/جدول مواعيدي/}).click();
 const personal=tasks.getByRole('region',{name:'جدول مواعيدي'});
 await personal.locator('.installationCalendarEngineers').getByText(/منظومة حي الجامعة 2 /).waitFor();
 assert.equal(await personal.getByLabel('عرض مواعيد مهندس').count(),0);
 await layout(field,tasks,'engineer-calendar',personal);
 await personal.locator('.installationCalendarEngineers').getByRole('button',{name:'فتح المهمة'}).click();
 assert.deepEqual(await visible(tasks),[baseId+2]);
 const unrelated=new Set(['transactions','transaction_items','customers','suppliers','solar_inventory','solar_cash_entries']);
 assert.deepEqual(h.calls.filter(call=>unrelated.has(call.path.split('/').at(-1))),[],
  'Opening installation queues and calendars must not request the company ledger');
 // The same calendar also checks and suggests slots on new system invoices.
 // A booking from 08:00 occupies three hours, ending exactly at 11:00.
 const sale=(await h.open('admin','/?section=system')).page;
 await sale.getByLabel('مهندس التنصيب',{exact:true}).selectOption(uid);
 const book=sale.getByLabel('تحديد موعد التنصيب',{exact:true});
 await book.check();
 await sale.getByLabel('يوم التنصيب',{exact:true}).fill(todayTask.installDate);
 const slot=sale.getByLabel('ساعة التنصيب',{exact:true});
 await slot.fill('08:10');
 const embedded=sale.locator('.installationCalendar');
 await embedded.locator('.installationBookingConflict').waitFor();
 const nextBooking=embedded.getByRole('button',{name:/اختيار موعد 11:00 للمهندس/});
 await sale.setViewportSize({width:320,height:885});
 assert.equal(await nextBooking.evaluate(el=>{
  const range=document.createRange();
  range.selectNodeContents(el.firstChild);
  return range.getClientRects().length===1&&el.scrollWidth<=el.clientWidth+1;
 }),true,'An adjacent appointment time must stay on a single line at 320px.');
 await nextBooking.click();
 await embedded.locator('.installationBookingAvailable').waitFor();
 assert.equal(await slot.inputValue(),'11:00');
 await layout(sale,embedded,'office-booking',embedded.locator('.installationCalendarEngineers'));
 await book.uncheck();
 await embedded.waitFor({state:'detached'});
 assert.equal(fingerprint(),baseline);
 await h.finish();
 console.log('PASS installation filters, paging, lazy calendar, exact Arabic receipt, staff and engineer scope, mobile layout and no change to accounting.');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
