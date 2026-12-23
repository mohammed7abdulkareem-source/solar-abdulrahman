'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {canOpenPage} from './access-utils.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {supabase} from './supabase';
import {bindSoundUser,createNoticeTracker,soundEnabled,soundKey,setSoundEnabled,unlockNotificationSound} from './notification-sound.mjs';
import dynamic from 'next/dynamic';
import {notificationRefresh} from './notification-refresh.mjs';
import {enablePush,disablePush,pushSupported,registeredOnThisDevice} from './push-client';
import {notificationReadBoundary,applyConfirmedNotificationReads,mergeNotificationRows,markAllNotificationsRead,markNotificationIdsRead} from './notification-read-state.mjs';
import './notification-read.css';
import AppIcon from './app-icons';
import {noticeColumns} from './notification-history-data.mjs';
import {createAlertFilter} from './notice-priority.mjs';
import {notificationBanners} from './notification-details.mjs';
import {NoticeToast} from './notice-toast';
import {createForegroundAlerts} from './foreground-alerts.mjs';
import './notification-center.css';
import './notification-details.css';
import {profitNotificationTarget} from './profit-notification-route.mjs';
function LoadingPanel(){return <div className="empty" role="status">جاري التحميل…</div>;}
const LinkedNotice=dynamic(()=>import('./notification-inbox').then(m=>m.LinkedNotice),{loading:LoadingPanel});
const NotificationInbox=dynamic(()=>import('./notification-inbox').then(m=>m.NotificationInbox),{loading:LoadingPanel});
const NotificationAudioSettings=dynamic(()=>import('./notification-audio-settings'),{loading:LoadingPanel});
const AdminAnnouncement=dynamic(()=>import('./admin-announcement'),{loading:LoadingPanel});

function BellIcon(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>}
function PowerIcon(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v9M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>}

export default function NotificationCenter(props){
 if(!props.profile?.active||props.profile.id!==props.userId)return null;
 return <ScopedNotificationCenter key={salesAuthorizationKey(props.profile)} {...props}/>;
}
function PriceNoticeSettings({profile}){
 const manager=canOpenPage(profile,'wholesalePricing');
 const wholesale=manager||canOpenPage(profile,'sale'),system=manager||canOpenPage(profile,'system');
 if(!wholesale&&!system)return null;
 return <section className="noticeDevice noticePriceChannels" aria-label="إشعارات الأسعار">
  <h3><AppIcon name="tag" size={19}/>إشعارات الأسعار</h3>
  <div>
   {wholesale&&<span className="wholesale"><AppIcon name="tag" size={16}/>أسعار الجملة</span>}
   {system&&<span className="system"><AppIcon name="sun" size={16}/>أسعار المفرد للمنظومات</span>}
  </div>
  <p>يصلك إشعار مستقل عند تحديث كل قائمة. افتح الإشعار لمراجعة المواد والأسعار المعتمدة وقت التحديث.</p>
 </section>;
}

function ScopedNotificationCenter({profile,userId,onOpen,onTransfer,onWarehouse,onStockTransfer,onInbound,onReplacement,onProfit,onDeleteRequest,warehouse=false,admin=false}){
 const [banners,setBanners]=useState([]),toast=banners[0];
 const [tab,setTab]=useState('inbox'),[refresh,setRefresh]=useState(0);
 const [linkedId,setLinkedId]=useState(''),[composeStarted,setComposeStarted]=useState(false);
 const coordinator=useRef(null),panelOpen=useRef(false),statusRevision=useRef(0);
 const [checking,setChecking]=useState(true);
 const [blocked,setBlocked]=useState(false);
 const tracker=useRef(createNoticeTracker()),alive=useRef(true),latestLoad=useRef(0),panel=useRef(null);
 const [loadError,setLoadError]=useState(''),[loading,setLoading]=useState(false),[noticeOwner,setNoticeOwner]=useState(userId),[unreadTotal,setUnreadTotal]=useState(null),[readBusy,setReadBusy]=useState(false),[readMessage,setReadMessage]=useState(''),[readError,setReadError]=useState(false);
 const currentUser=useRef(userId),sessionEpoch=useRef(0),readAllLock=useRef(false),readController=useRef(null),readingIds=useRef(new Set()),confirmedReads=useRef(new Map()),arrivals=useRef(new Map()),arrivalVersion=useRef(0);currentUser.current=userId;
 const current=(owner,epoch)=>alive.current&&currentUser.current===owner&&sessionEpoch.current===epoch;
 const [enabled,setEnabled]=useState(false),[supported,setSupported]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[notices,setNotices]=useState([]),[open,setOpen]=useState(false),[error,setError]=useState(false);
 const device=useRef(null),alerts=useRef(createAlertFilter());
 function deviceEnabled(){
  if(!pushSupported()||Notification.permission!=='granted')return false;
  // Cover the initial subscription check, even if a push arrives at launch.
  try{return device.current!==false&&localStorage.getItem('solar_push_user')===userId;}
  catch{return device.current===true;}
 }
 function deviceState(value){device.current=value;setEnabled(value);}
 function receive(rows,initial=false,realtime=false){
  if(!alive.current)return;
  const fresh=initial?(tracker.current.baseline(rows),[]):tracker.current.receive(rows,realtime);
  if(!fresh.length)return;
  const unread=alerts.current(fresh.filter(n=>!n.read_at&&!confirmedReads.current.has(n.id)));
  if(unread.length){
   if(!panelOpen.current&&document.visibilityState==='visible')setBanners(current=>notificationBanners(current,unread));
   for(const row of unread)void coordinator.current?.notify(row.id);
  }
  window.dispatchEvent(new Event('solar-notification'));
  if(fresh.some(n=>n.stock_transfer_id||n.inbound_receipt_id||n.replacement_id))window.dispatchEvent(new Event('solar-warehouse-queue-changed'));
  if(fresh.some(n=>profitNotificationTarget(n)?.tab==='transfers'))window.dispatchEvent(new Event('solar-profit-handoff-change'));
 }
 async function load(initial=false,full=panelOpen.current){
  if(readAllLock.current||readingIds.current.size)return;
  const request=++latestLoad.current,owner=userId,epoch=sessionEpoch.current,version=arrivalVersion.current;
  setLoading(true);
  try{
   const [list,count]=await Promise.all([
    supabase.from('solar_notifications').select(full?noticeColumns:'id,read_at').eq('user_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(30),
    supabase.from('solar_notifications').select('id',{count:'exact',head:true}).eq('user_id',owner).is('read_at',null)
   ]);
   if(!current(owner,epoch)||request!==latestLoad.current)return;
   if(list.error)throw list.error;
   const rows=list.data||[],newer=[...arrivals.current.values()].filter(entry=>entry.version>version).map(entry=>entry.notice);
   // Closed bell polling needs only identities and read states. Fetch the
   // protected contents when the user opens the inbox or an arrival was missed.
   if(!full&&!initial&&rows.some(n=>!n.read_at&&!tracker.current.has(n.id)))return void load(false,true);
   receive(rows,initial);
   if(full)setNotices(mergeNotificationRows(rows,newer,confirmedReads.current));
   if(count.error||!Number.isFinite(count.count))throw count.error||new Error('Unread count unavailable');
   setLoadError('');
   if(arrivalVersion.current!==version){void load();return;}
   arrivals.current.clear();setUnreadTotal(count.count);
  }catch{if(current(owner,epoch)&&request===latestLoad.current){setUnreadTotal(null);setLoadError('تعذر تحديث الإشعارات وعدد غير المقروء. تحقق من الاتصال وأعد المحاولة.');}}
  finally{if(current(owner,epoch)&&request===latestLoad.current)setLoading(false);}
 }
 function confirmReads(rows,owner,epoch){
  if(!current(owner,epoch))return;
  const changed=rows.filter(row=>!confirmedReads.current.has(row.id));
  for(const row of rows)confirmedReads.current.set(row.id,row.read_at);
  setNotices(value=>applyConfirmedNotificationReads(value,confirmedReads.current));
  setUnreadTotal(value=>value===null?null:Math.max(0,value-changed.length));
 }
 async function markAllRead(){
  const before=notificationReadBoundary(notices);
  if(readAllLock.current||loading||unreadTotal===null||unreadTotal===0||!before||noticeOwner!==userId)return;
  const owner=userId,epoch=sessionEpoch.current,controller=new AbortController();
  readAllLock.current=true;readController.current=controller;++latestLoad.current;setLoading(false);setReadBusy(true);setReadMessage('');setReadError(false);
  const timeout=setTimeout(()=>controller.abort(),45000);
  try{
   const result=await markAllNotificationsRead(supabase,{userId:owner,before,signal:controller.signal,onConfirmed:rows=>confirmReads(rows,owner,epoch)});
   if(current(owner,epoch))setReadMessage(result.updatedCount?'تم تعليم '+result.updatedCount+' إشعارًا كمقروء.':'تم التحقق؛ الإشعارات السابقة مقروءة بالفعل.');
  }catch(error){if(current(owner,epoch)){setReadError(true);setReadMessage(error.updatedCount?'تم تأكيد قراءة '+error.updatedCount+' إشعارًا ولم تكتمل البقية. أعد المحاولة.':'لم يتأكد إكمال قراءة الإشعارات. حدّث القائمة وأعد المحاولة.');}}
  finally{clearTimeout(timeout);if(current(owner,epoch)){readAllLock.current=false;readController.current=null;setReadBusy(false);void load();}}
 }
 async function markOneRead(notice){
  if(notice.read_at||confirmedReads.current.has(notice.id)||readingIds.current.has(notice.id))return;
  const owner=userId,epoch=sessionEpoch.current;
  readingIds.current.add(notice.id);++latestLoad.current;setLoading(false);
  try{await markNotificationIdsRead(supabase,{userId:owner,ids:[notice.id],onConfirmed:rows=>confirmReads(rows,owner,epoch)});}
  catch{if(current(owner,epoch)){setReadError(true);setReadMessage('لم يتأكد تعليم الإشعار كمقروء. أعد المحاولة.');}}
  finally{if(current(owner,epoch)){readingIds.current.delete(notice.id);void load();}}
 }
 function showInbox(id=''){
  setLinkedId(id);
  setTab('inbox');
  setBanners([]);
  setOpen(true);
  void load(false,true);
 }
 async function checkDevice(){
  const revision=++statusRevision.current;
  const supported=pushSupported();
  setSupported(supported);
  setBlocked(supported&&Notification.permission==='denied');
  try{
   const active=await registeredOnThisDevice(userId);
   if(revision===statusRevision.current)deviceState(active);
  }catch{
   if(revision===statusRevision.current)deviceState(false);
  }finally{
   if(revision===statusRevision.current)setChecking(false);
  }
 }
 useEffect(()=>bindSoundUser(userId),[userId]);
 useEffect(()=>{
  panelOpen.current=open;
  if(open)setBanners([]);
 },[open]);
 useEffect(()=>{
  const url=new URL(window.location.href);
  const id=url.searchParams.get('notice');
  if(!id)return;
  url.searchParams.delete('notice');
  window.history.replaceState(window.history.state,'',url);
  if(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)){
   setLinkedId(id);
   setOpen(true);
  }
 },[]);
 useEffect(()=>{
  alive.current=true;sessionEpoch.current++;readAllLock.current=false;
  readingIds.current=new Set();confirmedReads.current=new Map();arrivals.current=new Map();arrivalVersion.current=0;
  setNoticeOwner(userId);setNotices([]);setUnreadTotal(null);setReadBusy(false);setReadMessage('');setReadError(false);
  setBanners([]);tracker.current=createNoticeTracker();alerts.current=createAlertFilter();
  void checkDevice();void load(true);
  const epoch=sessionEpoch.current,checkingArrivals=new Set();
  const updates=notificationRefresh({
   visible:()=>current(userId,epoch)&&document.visibilityState==='visible'&&navigator.onLine!==false,
   refresh:()=>void load(),
   checkDevice:()=>{
    if(panelOpen.current)setRefresh(n=>n+1);
    void checkDevice();
   }
  });
  async function arrival(id){
   if(!current(userId,epoch)||!id||checkingArrivals.has(id)||tracker.current.has(id))return;
   checkingArrivals.add(id);
   try{
    // Re-check visibility under the active user for both worker and realtime events.
    const {data:n,error}=await supabase.from('solar_notifications').select(noticeColumns).eq('user_id',userId).eq('id',id).maybeSingle();
    if(!current(userId,epoch)||error||!n)return;
    arrivals.current.set(n.id,{notice:n,version:++arrivalVersion.current});
    receive([n],false,true);
    setNotices(v=>mergeNotificationRows(v,[n],confirmedReads.current));
    setUnreadTotal(null);
    updates.schedule();
   }catch{/* The next foreground refresh retries the inbox. */}
   finally{checkingArrivals.delete(id);}
  }
  coordinator.current=createForegroundAlerts(userId,{onPush:arrival,deviceEnabled});
  const channel=supabase.channel('notices-'+userId).on('postgres_changes',{
   event:'INSERT',schema:'public',table:'solar_notifications',filter:'user_id=eq.'+userId
  },({new:row})=>{if(row?.user_id===userId)void arrival(row.id);}).subscribe(updates.status);
  const update=()=>updates.schedule();
  const resume=()=>{
   if(document.visibilityState!=='visible'){setBanners([]);return;}
   updates.schedule(true);
  };
  const settings=e=>{
   if(e.detail?.userId!==userId)return;
   ++statusRevision.current;
   deviceState(!!e.detail.enabled);setChecking(false);
  };
  const storage=e=>{if(e.key==='solar_push_user'||e.key===null){device.current=null;void checkDevice();}};
  const unlock=()=>{if(soundEnabled(userId))void unlockNotificationSound();};
  window.addEventListener('storage',storage);
  window.addEventListener('solar-inbound-receipt-changed',update);
  window.addEventListener('focus',update);
  window.addEventListener('online',resume);
  window.addEventListener('solar-push-setting',settings);
  document.addEventListener('visibilitychange',resume);
  document.addEventListener('pointerdown',unlock);
  document.addEventListener('keydown',unlock);
  return ()=>{
   alive.current=false;latestLoad.current++;sessionEpoch.current++;statusRevision.current++;
   readController.current?.abort();coordinator.current?.dispose();supabase.removeChannel(channel);
   updates.stop();
   window.removeEventListener('storage',storage);
   window.removeEventListener('solar-inbound-receipt-changed',update);
   window.removeEventListener('focus',update);
   window.removeEventListener('online',resume);
   window.removeEventListener('solar-push-setting',settings);
   document.removeEventListener('visibilitychange',resume);
   document.removeEventListener('pointerdown',unlock);
   document.removeEventListener('keydown',unlock);
  };
 },[userId]);
 useEffect(()=>{
  if(unreadTotal===null)return;
  if(unreadTotal>0)navigator.setAppBadge?.(unreadTotal)?.catch(()=>{});
  else navigator.clearAppBadge?.()?.catch(()=>{});
 },[unreadTotal]);
 useEffect(()=>()=>{navigator.clearAppBadge?.()?.catch(()=>{});},[userId]);
 const dismissBanner=useCallback(()=>{
  setBanners(current=>current[0]===toast?current.slice(1):current);
 },[toast]);
 useEffect(()=>{
  if(!toast)return;
  const timer=setTimeout(dismissBanner,8000);
  return()=>clearTimeout(timer);
 },[toast,dismissBanner]);
 useEffect(()=>{
  if(!open)return;
  const previous=document.activeElement,overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  panel.current?.querySelector('.notificationClose')?.focus({preventScroll:true});
  const onKeyDown=e=>{
   if(e.key==='Escape')setOpen(false);
   if(e.key!=='Tab')return;
   const focusable='button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]';
   const nodes=Array.from(panel.current?.querySelectorAll(focusable)||[]).filter(n=>n.getClientRects().length);
   const first=nodes[0],last=nodes.at(-1);
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  };
  window.addEventListener('keydown',onKeyDown);
  return ()=>{
   document.body.style.overflow=overflow;
   window.removeEventListener('keydown',onKeyDown);
   if(previous?.isConnected)previous.focus({preventScroll:true});
  };
 },[open]);
 async function action(fn){
  if(busy)return;
  setBusy(true);setMessage('');setError(false);
  try{await fn();}
  catch(e){
   if(pushSupported())setBlocked(Notification.permission==='denied');
   setError(true);setMessage(e.message||'تعذر تنفيذ العملية');
  }finally{setBusy(false);}
 }
 async function togglePush(){
  if(!supported||blocked){setTab('settings');setOpen(true);void checkDevice();return;}
  const epoch=sessionEpoch.current;
  await action(async()=>{
   ++statusRevision.current;
   if(enabled){
    try{await disablePush({userId,isCurrent:()=>current(userId,epoch)});}
    finally{
     if(current(userId,epoch))window.dispatchEvent(new CustomEvent('solar-push-setting',{detail:{userId,enabled:false}}));
    }
    setMessage('تم إيقاف إشعارات هذا الجهاز.');
    return;
   }
   const audio=unlockNotificationSound();
   await enablePush(userId);
   if(!current(userId,epoch))return;
   window.dispatchEvent(new CustomEvent('solar-push-setting',{detail:{userId,enabled:true}}));
   setBlocked(false);
   // Retain an explicit in-app mute when enabling system notifications again.
   try{if(localStorage.getItem(soundKey(userId))===null)setSoundEnabled(userId,true);}catch{}
   await audio;
   setMessage('تم تشغيل إشعارات هذا الجهاز.');
  });
 }
 async function testPush(){
  await action(async()=>{
   const {error}=await supabase.rpc('solar_push_test');
   if(error)throw new Error('تعذّر إرسال التجربة. انتظر دقيقة إذا أرسلت إشعاراً للتو.');
   setMessage('تم طلب إشعار تجريبي. راقب إشعارات الجهاز.');
   await load();
  });
 }
 async function openNotice(notice,fromToast=false){
  const owner=userId,epoch=sessionEpoch.current;
  await markOneRead(notice);
  if(!current(owner,epoch))return;
  const profit=profitNotificationTarget(notice);
  if(notice.replacement_id){setOpen(false);onReplacement?.(String(notice.replacement_id));}
  else if(notice.event==='inbound_receipt_pending'&&notice.inbound_receipt_id){setOpen(false);onInbound?.(notice.inbound_receipt_id);}
  else if(notice.delete_request_id){setOpen(false);onDeleteRequest?.(notice.delete_request_id);}
  else if(notice.stock_transfer_id){setOpen(false);onStockTransfer?.(notice.stock_transfer_id);}
  else if(profit){setOpen(false);onProfit?.(profit);}
  else if(notice.transfer_id){setOpen(false);onTransfer?.(notice.transfer_id);}
  else if(notice.job_id&&notice.event?.startsWith('warehouse_')){setOpen(false);onWarehouse?.(String(notice.job_id),notice.event);}
  else if(notice.job_id){setOpen(false);onOpen(String(notice.job_id));}
  else if(fromToast)showInbox(notice.id);
 }
 const visibleNotices=noticeOwner===userId?notices:[];
 const total=noticeOwner===userId?unreadTotal:null;
 const unread=total??visibleNotices.filter(n=>!n.read_at).length;
 const tabs=[['inbox','الوارد'],['settings','الإعدادات']];
 if(admin)tabs.push(['send','إرسال إشعار']);
 function switchTab(next){
  setTab(next);setLinkedId('');setReadMessage('');
  if(next==='send')setComposeStarted(true);
  if(next==='settings'&&!busy)void checkDevice();
 }
 function refreshInbox(){
  setRefresh(n=>n+1);
  setReadMessage('');
  void load();
 }
 return <div className="notificationDock" aria-label="الإشعارات">
  <button type="button" className="notificationBell" aria-label="فتح الإشعارات" title="الإشعارات" aria-expanded={open} onClick={()=>showInbox()}>
   <BellIcon/>{unread>0&&<span dir="ltr">{unread>99?'99+':unread}</span>}
  </button>
  <button type="button" className={'pushToggle '+(enabled?'enabled':'disabled')} aria-label={enabled?'إيقاف إشعارات هذا الجهاز':'تشغيل إشعارات هذا الجهاز'} title={enabled?'إيقاف الإشعارات':'تشغيل الإشعارات'} disabled={busy||checking} onClick={togglePush}><PowerIcon/></button>
  {toast&&!open&&noticeOwner===userId&&createPortal(<NoticeToast notice={toast} onOpen={()=>{setBanners([]);void openNotice(toast,true);}} onClose={dismissBanner}/>,document.body)}
  {open&&createPortal(<div dir="rtl" className="notificationOverlay noticeLayer" role="presentation" onClick={()=>setOpen(false)}>
   <section ref={panel} className="notificationPanel noticeCenter" role="dialog" aria-modal="true" aria-labelledby="notification-title" onClick={e=>e.stopPropagation()}>
    <header className="noticeHead">
     <div className="noticeHeading">
      <span className="noticeHeadBell"><BellIcon/></span>
      <div><h2 id="notification-title">الإشعارات</h2><small data-testid="notification-unread-count" aria-live="polite">
       {total===null?(loadError?'تعذّر تحديث العدد':'جاري التحديث…'):total+' غير مقروء'}
      </small></div>
     </div>
     <div>
      {tab==='inbox'&&!linkedId&&<button type="button" className="noticeIconButton" aria-label="تحديث الإشعارات" onClick={refreshInbox} disabled={loading||readBusy}><AppIcon name="refresh" size={18}/></button>}
      <button type="button" className="notificationClose noticeIconButton" aria-label="إغلاق" onClick={()=>setOpen(false)}><AppIcon name="close" size={21}/></button>
     </div>
    </header>
    <nav className="noticeTabs" aria-label="أقسام الإشعارات">
     {tabs.map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>switchTab(key)}>{label}</button>)}
    </nav>
    {tab==='inbox'&&readMessage&&<p role={readError?'alert':'status'} className={'notificationReadMessage'+(readError?' error':'')}>{readMessage}</p>}
    {tab==='inbox'&&(linkedId?<LinkedNotice key={linkedId} userId={userId} id={linkedId} confirmedReads={confirmedReads.current} onBack={()=>showInbox()} onOpen={openNotice} onRead={markOneRead}/>:
     <NotificationInbox userId={userId} rows={visibleNotices} unreadTotal={total} confirmedReads={confirmedReads.current} loading={loading}
      loadError={loadError} refresh={refresh} onRefresh={refreshInbox} onRead={markOneRead} onOpen={openNotice} readBusy={readBusy} onMarkAll={markAllRead}/>)}
    {tab==='settings'&&<div className="noticeSettings">
     <section className="noticeDevice">
      <div><h3><BellIcon/>إشعارات الجهاز</h3><span className={enabled?'active':''}>{checking?'جاري التحقق…':!supported?'غير مدعومة':blocked?'محظورة':enabled?'مفعّلة':'متوقفة'}</span></div>
      {!supported&&<p className="pushHint">استخدم متصفحاً يدعم الإشعارات. على iPhone أضف البرنامج للشاشة الرئيسية وافتحه من الأيقونة.</p>}
      {blocked&&<p className="pushHint">اسمح بالإشعارات من إعدادات الموقع في المتصفح، ثم ارجع للبرنامج وفعّلها.</p>}
      {supported&&!blocked&&warehouse&&!enabled&&<p className="pushHint">فعّلها لتصلك طلبات التجهيز حتى عند إغلاق البرنامج.</p>}
      {blocked&&<div className="panelPushActions">
       <button type="button" disabled={checking||busy} onClick={()=>{setMessage('');void checkDevice();}}><AppIcon name="refresh" size={17}/>تحقّق من الإذن</button>
      </div>}
      {supported&&!blocked&&<div className="panelPushActions">
       <button type="button" className={enabled?'stop':'start'} disabled={busy||checking} onClick={togglePush}>
        <PowerIcon/>{enabled?'إيقاف الإشعارات':'تشغيل الإشعارات'}
       </button>
       {enabled&&<button type="button" className="pushTest" disabled={busy} onClick={testPush}>إرسال تجربة</button>}
      </div>}
      {message&&<p role={error?'alert':'status'} className={error?'pushMessage error':'pushMessage'}>{message}</p>}
     </section>
     <NotificationAudioSettings userId={userId} deviceEnabled={enabled} checking={checking}/>
     <PriceNoticeSettings profile={profile}/>
    </div>}
    {admin&&composeStarted&&<div className="noticeCompose" hidden={tab!=='send'}><AdminAnnouncement onSent={()=>load()}/></div>}
   </section>
  </div>,document.body)}
 </div>;
}
