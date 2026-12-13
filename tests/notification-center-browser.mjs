// Disposable copy of the authenticated profit-handoff fixture, with loopback PostgREST.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

process.env.SOLAR_FIXTURE_DB ||= 'solar_v4147_inbox_browser';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3557';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3537';
const {createHarness,db,base,fingerprint,ids,sql}=await import('./version4-browser-support.mjs');
assert.equal(db,'solar_v4147_inbox_browser');
const h=await createHarness('notification-center');
const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
const dialog=page=>page.getByRole('dialog',{name:'الإشعارات',exact:true});
const notice=(panel,id)=>panel.locator('[data-notification-id="'+id+'"]');
const open=async page=>{
 await button(page,'فتح الإشعارات').click();
 await dialog(page).waitFor();
 return dialog(page);
};
const soundEnabled='solar-notification-sound:'+ids.owner;
const soundConfig='solar-notification-audio:'+ids.owner;
const starts=page=>page.evaluate(()=>window.notificationTones.length);

function seed(){
 sql(`delete from solar_notifications where user_id in ('${ids.owner}','${ids.foreign}');
 insert into solar_notifications(user_id,event,title,body,created_at,read_at)
 select '${ids.owner}','test',case when n=1 then 'طلب تجهيز خاص' else 'إشعار الفرع '||n end,
 'تحديث المخزن الرئيسي '||n,now() - n*interval '10 minutes',
 case when n<3 or n=38 then null else now() end
 from generate_series(1,40) n;
 insert into solar_notifications(user_id,event,title,body)
 values('${ids.foreign}','test','محتوى خاص بحساب آخر','خاص')`);
}
function insertNotice(event,title){
 const id=randomUUID();
 return JSON.parse(sql(`insert into solar_notifications as n(id,user_id,event,title,body)
  values('${id}','${ids.owner}','${event}','${title}','إشعار وارد للتجربة') returning row_to_json(n)`));
}
async function installObservers(page){
 let channel;
 await page.addInitScript(()=>{
  window.notificationTones=[];
  const start=OscillatorNode.prototype.start;
  OscillatorNode.prototype.start=function(...args){
   window.notificationTones.push(this.frequency.value);
   return start.apply(this,args);
  };
 });
 await page.routeWebSocket(/supabase/,ws=>ws.onMessage(raw=>{
  const {topic,event,ref,payload}=JSON.parse(String(raw));
  if(!['phx_join','heartbeat','phx_leave'].includes(event))return;
  const changes=(payload?.config?.postgres_changes||[]).map((item,i)=>({...item,id:i+1}));
  const noticeBinding=changes.find(item=>item.table==='solar_notifications'&&item.event==='INSERT');
  if(noticeBinding)channel={ws,topic,binding:noticeBinding.id};
  ws.send(JSON.stringify({topic,event:'phx_reply',ref,payload:{status:'ok',response:{postgres_changes:changes}}}));
 }));
 return record=>{
  assert.ok(channel,'Missing notification subscription');
  const data={schema:'public',table:'solar_notifications',type:'INSERT',commit_timestamp:new Date().toISOString(),errors:null,columns:[],record,old_record:{}};
  channel.ws.send(JSON.stringify({topic:channel.topic,event:'postgres_changes',ref:null,payload:{ids:[channel.binding],data}}));
 };
}
let revision=30;
async function layout(page,panel,label){
 const userId=label==='announcement'?ids.admin:ids.owner;
 for(const mode of ['premium','general']){
  await page.evaluate(({userId,mode,revision})=>{
   const layout={mode,revision,order:[],mobileColumns:3,desktopColumns:6};
   window.dispatchEvent(new CustomEvent('solar-section-layout',{detail:{userId,layout}}));
  },{userId,mode,revision:++revision});
  await page.waitForFunction(expected=>document.body.dataset.workspaceDesign===expected,mode);
  for(const width of [320,360,390,1366]){
   await page.setViewportSize({width,height:800});
   assert.ok(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&node.getBoundingClientRect().right<=innerWidth+1&&node.getBoundingClientRect().left>=-1),label+' overflow at '+width);
   if(label==='inbox'){
    const clear=await panel.getByLabel('بحث في الإشعارات').evaluate(input=>{
     const icon=input.parentElement.querySelector('svg').getBoundingClientRect();
     return input.getBoundingClientRect().right<=icon.left;
    });
    assert.ok(clear,'Search text and icon overlap at '+width);
    const fullHeight=await panel.locator('[data-notification-id]').evaluateAll(rows=>
     rows.length>0&&rows.every(row=>row.scrollHeight<=row.clientHeight+1));
    assert.ok(fullHeight,'Notification text clipped in '+mode+' at '+width);
   }
   if(width!==320)await page.screenshot({path:h.dir+'/'+mode+'-'+label+'-'+width+'.png',animations:'disabled'});
  }
 }
 await page.setViewportSize({width:390,height:800});
 h.checks[label]=true;
}
async function poll(page){
 const complete=page.waitForResponse(response=>response.url().includes('/solar_notifications')&&response.request().method()==='HEAD');
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await complete;
}
h.setIntercept(async({route,response})=>{
 if(response.status()>=400)return false;
 await route.fulfill({response,headers:{...response.headers(),'access-control-allow-origin':'*','access-control-expose-headers':'content-range,range-unit,preference-applied'}});
 return true;
});
try{
 seed();
 const before=fingerprint();
 const {page}=await h.open('owner');
 const emit=await installObservers(page);
 await page.reload();
 const panel=await open(page);
 const count=panel.getByTestId('notification-unread-count');
 await count.filter({hasText:'3 غير مقروء'}).waitFor();
 assert.equal(await button(panel,'إرسال إشعار').count(),0);
 assert.ok(!(await panel.innerText()).includes('محتوى خاص بحساب آخر'));
 await layout(page,panel,'inbox');
 const firstControl=button(panel,'تحديث الإشعارات');
 await firstControl.focus();
 await page.keyboard.press('Shift+Tab');
 assert.ok(await button(panel,'عرض المزيد').evaluate(node=>node===document.activeElement));
 await page.keyboard.press('Tab');
 assert.ok(await firstControl.evaluate(node=>node===document.activeElement));
 await button(panel,'عرض المزيد').click();
 const older=panel.getByText('إشعار الفرع 38',{exact:true});
 await older.waitFor();
 await button(panel,'غير المقروء').click();
 await older.waitFor();
 assert.equal(await panel.getByText('إشعار الفرع 8',{exact:true}).count(),0);
 const search=panel.getByLabel('بحث في الإشعارات');
 await search.fill('تجهيز خاص');
 await panel.getByText('طلب تجهيز خاص',{exact:true}).waitFor();
 await older.waitFor({state:'hidden'});
 assert.equal(await starts(page),0,'Historical page triggered a tone');
 await search.fill('');
 await button(panel,'الكل').click();
 await button(panel,'الإعدادات').click();
 await button(panel,'تشغيل صوت التنبيهات').click();
 await button(panel,'واضحة').click();
 await panel.getByRole('checkbox',{name:'صوت تأكيد حفظ العمليات'}).uncheck();
 const volume=panel.getByRole('slider',{name:'مستوى الصوت'});
 await volume.focus();
 await page.keyboard.press('Home');
 await page.keyboard.press('ArrowRight');
 assert.equal(await volume.inputValue(),'10');
 const played=await starts(page);
 assert.ok(played>0);
 await button(panel,'تجربة الصوت').click();
 await page.waitForFunction(count=>window.notificationTones.length>count,played);
 const oneChime=await starts(page)-played;
 await layout(page,panel,'settings');
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 assert.ok(await button(page,'فتح الإشعارات').evaluate(b=>document.activeElement===b));
 await page.reload();
 await open(page);
 await count.filter({hasText:'3 غير مقروء'}).waitFor();
 await button(panel,'الإعدادات').click();
 assert.equal(await button(panel,'واضحة').getAttribute('aria-pressed'),'true');
 assert.equal(await volume.inputValue(),'10');
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),soundEnabled),'on');
 const saved=JSON.parse(await page.evaluate(key=>localStorage.getItem(key),soundConfig));
 assert.equal(saved.tone,'clear');
 assert.equal(saved.volume,10);
 assert.equal(saved.confirmations,false);
 assert.equal(await panel.getByRole('checkbox',{name:'صوت تأكيد حفظ العمليات'}).isChecked(),false);
 await panel.locator('.notificationClose').click();
 assert.equal(await starts(page),0,'Reload replayed old notices');
 h.checks.persistenceAndFocus=true;
 const first=insertNotice('test','وصول إشعار جديد');
 emit(first);
 await page.locator('.notificationToast').filter({hasText:first.title}).waitFor();
 await page.waitForFunction(()=>window.notificationTones.length>0);
 assert.equal(await starts(page),oneChime);
 const acknowledged=await page.evaluate(row=>new Promise(resolve=>{
  const message=new MessageChannel();
  const timer=setTimeout(()=>resolve(false),1500);
  message.port1.onmessage=event=>{
   clearTimeout(timer);
   resolve(event.data.played);
   message.port1.close();
  };
  navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{
   data:{type:'SOLAR_PUSH_ARRIVAL',id:row.id,userId:row.user_id,deadline:Date.now()+650},
   ports:[message.port2]
  }));
 }),first);
 assert.equal(acknowledged,true,'Worker did not receive the in-app audio acknowledgement');
 emit(first);
 await poll(page);
 await open(page);
 await notice(panel,first.id).waitFor();
 await count.filter({hasText:'4 غير مقروء'}).waitFor();
 assert.equal(await starts(page),oneChime,'Repeated realtime or poll replayed new notice');
 await button(panel,'الإعدادات').click();
 await button(panel,'إيقاف صوت التنبيهات').click();
 await panel.locator('.notificationClose').click();
 const muted=insertNotice('profit_decided','تحديث الأرباح');
 await poll(page);
 await page.locator('.notificationToast button').filter({hasText:muted.title}).click();
 await page.waitForURL(url=>url.searchParams.get('section')==='profit');
 assert.equal(await starts(page),oneChime,'Muted alert played');
 assert.equal(sql("select read_at is not null from solar_notifications where id='"+muted.id+"'"),'t');
 h.checks.realtimeAndPolling=true;
 const oldId=sql("select id from solar_notifications where title='إشعار الفرع 38'");
 const foreignId=sql("select id from solar_notifications where title='محتوى خاص بحساب آخر'");
 await page.goto(base+'/?notice='+oldId);
 await notice(panel,oldId).waitFor();
 await button(panel,'العودة إلى الوارد').click();
 await count.filter({hasText:'3 غير مقروء'}).waitFor();
 assert.equal(sql("select read_at is not null from solar_notifications where id='"+oldId+"'"),'t');
 await page.goto(base+'/?notice='+foreignId);
 await panel.getByText('الإشعار غير متاح لهذا الحساب.').waitFor();
 assert.equal(sql("select read_at is null from solar_notifications where id='"+foreignId+"'"),'t');
 assert.ok(!(await panel.innerText()).includes('محتوى خاص بحساب آخر'));
 h.checks.linkedNoticePermissions=true;
 const admin=await h.open('admin');
 const adminPanel=await open(admin.page);
 await button(adminPanel,'إرسال إشعار').click();
 await adminPanel.getByLabel('عنوان إشعار الإدارة').waitFor();
 await layout(admin.page,adminPanel,'announcement');
 assert.equal(fingerprint(),before);
 await h.finish();
 console.log('PASS inbox, filtering, audio preview and persistence, realtime/poll deduplication, routing and admin view');
}catch(error){await h.fail(error);throw error;}finally{await h.close();}
