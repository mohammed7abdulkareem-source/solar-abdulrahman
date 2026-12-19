'use client';
import {Fragment,useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import StructuredNotification from './structured-notification';
import {structuredNotification,notificationPreview} from './notification-details.mjs';
import {releaseNotice} from './release-notice.mjs';
import {noticeColumns,useNotificationHistory} from './notification-history';
import {supabase} from './supabase';

const baghdad={timeZone:'Asia/Baghdad'};
const day=new Intl.DateTimeFormat('ar-IQ',{...baghdad,day:'numeric',month:'long',year:'numeric'});
const time=new Intl.DateTimeFormat('ar-IQ',{...baghdad,hour:'numeric',minute:'2-digit'});

function noticeIcon(n){
 const event=n.event||'';
 if(event.startsWith('profit_'))return 'chart';
 if(event.startsWith('stock_transfer_')||n.stock_transfer_id)return 'truck';
 if(n.inbound_receipt_id||event.startsWith('warehouse_')||event==='purchase_received')return 'warehouse';
 if(n.transfer_id||event.startsWith('cash_'))return 'wallet';
 if(n.delete_request_id||event==='invoice_deleted')return 'trash';
 if(event==='wholesale_prices_updated')return 'tag';
 if(event==='system_prices_updated')return 'sun';
 if(n.job_id)return 'tools';
 return event==='admin_message'?'building':'info';
}

function NoticeIcon({notice,release}){
 const icon=release?'refresh':noticeIcon(notice);
 return <span className={'noticeGlyph '+icon}><AppIcon name={icon} size={19}/></span>;
}

export function NoticeToast({notice,onOpen,onClose}){
 const {title,body}=notificationPreview(notice);
 const release=releaseNotice(notice);
 return <aside className={'notificationToast noticeBanner'+(release?' noticeReleaseToast':'')} role="status" dir="rtl">
  <button type="button" className="noticeBannerBody" onClick={onOpen}>
   <NoticeIcon notice={notice} release={release}/>
   <span><b>{title}</b><span>{release?'عرض تفاصيل التحديث':body}</span></span>
  </button>
  <button type="button" className="noticeIconButton" aria-label="إخفاء التنبيه" onClick={onClose}><AppIcon name="close" size={18}/></button>
 </aside>;
}

function ReleaseCard({notice,release,onOpen}){
 return <article className={'noticeRelease'+(notice.read_at?' read':'')} data-notification-id={notice.id} aria-label={notice.title}>
  <header>
   <NoticeIcon notice={notice} release={release}/>
   <h4>{release.heading} <bdi dir="ltr">{release.version}</bdi></h4>
   {!notice.read_at&&<span className="noticeDot" role="img" aria-label="غير مقروء"/>}
  </header>
  <ul>{release.highlights.map((line,index)=><li key={index}>{line}</li>)}</ul>
  <footer>
   <time dateTime={notice.created_at}>{time.format(new Date(notice.created_at))}</time>
   {notice.read_at?<span><AppIcon name="check" size={17}/>مقروء</span>:
    <button type="button" onClick={()=>onOpen(notice)}><AppIcon name="check" size={17}/>تعليم كمقروء</button>}
  </footer>
 </article>;
}

function NotificationCard({notice,expanded,onToggle,onOpen}){
 const release=releaseNotice(notice);
 if(release)return <ReleaseCard notice={notice} release={release} onOpen={onOpen}/>;
 const details=structuredNotification(notice);
 if(details)return <StructuredNotification notice={notice} data={details} expanded={expanded} onToggle={onToggle}/>;
 const hasDestination=notice.transfer_id||notice.stock_transfer_id||notice.delete_request_id||notice.inbound_receipt_id||notice.job_id||notice.event?.startsWith('profit_');
 return <button type="button" data-notification-id={notice.id} className={'noticeRow'+(notice.read_at?' read':'')} onClick={()=>onOpen(notice)}>
  <NoticeIcon notice={notice}/>
  <span className="noticeText">
   <b>{notice.title}</b>
   <span>{notice.body}</span>
   <time dateTime={notice.created_at}>{time.format(new Date(notice.created_at))}</time>
  </span>
  <span className="noticeMarkers">
   {!notice.read_at&&<span className="noticeDot" aria-label="غير مقروء" role="img"/>}
   {hasDestination&&<AppIcon name="chevron" size={15}/>}
  </span>
 </button>;
}

// A general push may refer to an older notice. Resolve it under the current
// account's permissions instead of trusting any text in the push payload.
export function LinkedNotice({userId,id,confirmedReads,onBack,onRead,onOpen}){
 const [result,setResult]=useState(null),[attempt,setAttempt]=useState(0);
 const [expanded,setExpanded]=useState(true);
 const read=useRef(onRead);
 read.current=onRead;
 useEffect(()=>{
  const controller=new AbortController();
  async function lookup(){
   try{
    const {data,error}=await supabase.from('solar_notifications').select(noticeColumns)
     .eq('user_id',userId).eq('id',id).abortSignal(controller.signal).maybeSingle();
    if(controller.signal.aborted)return;
    if(error)throw error;
    setResult({notice:data});
    if(data)void read.current(data);
   }catch{if(!controller.signal.aborted)setResult({failed:true});}
  }
  void lookup();
  return ()=>controller.abort();
 },[userId,id,attempt]);
 const notice=result?.notice;
 const readAt=notice?.read_at||confirmedReads.get(id);
 return <div className="noticeLinked">
  <button type="button" className="noticeBack" onClick={onBack}><AppIcon name="arrow" size={18}/>العودة إلى الوارد</button>
  {!result?<p role="status">جاري فتح الإشعار…</p>:result.failed?
   <p role="alert">تعذّر تحميل الإشعار. <button onClick={()=>{setResult(null);setAttempt(n=>n+1);}}>إعادة المحاولة</button></p>:
   result.notice?<div className="notificationList">
    <h3>{day.format(new Date(result.notice.created_at))}</h3>
    <NotificationCard notice={{...notice,read_at:readAt}} expanded={expanded} onToggle={()=>setExpanded(v=>!v)} onOpen={onOpen}/>
   </div>:<p role="status">الإشعار غير متاح لهذا الحساب.</p>}
 </div>;
}

export function NotificationInbox({userId,rows,unreadTotal,confirmedReads,loading,loadError,refresh,onRefresh,onRead,onOpen,readBusy,onMarkAll}){
 const [unreadOnly,setUnreadOnly]=useState(false),[search,setSearch]=useState(''),[expandedId,setExpandedId]=useState('');
 const history=useNotificationHistory({userId,open:true,rows,unreadTotal,unreadOnly,search,confirmedReads,refresh,expandedId});
 const list=useRef(null);
 useEffect(()=>{if(list.current)list.current.scrollTop=0;setExpandedId('');},[search,unreadOnly,refresh]);
 const today=day.format(new Date()),yesterday=day.format(new Date(Date.now()-86400000));
 const searching=!!search.trim(),busy=loading||history.loading;
 function toggleDetails(row){
  if(expandedId===row.id){setExpandedId('');return;}
  setExpandedId(row.id);
  void onRead(row);
 }
 return <>
  <div className="noticeFilters">
   <label className="noticeSearch">
    <AppIcon name="search" size={19}/>
    <input type="search" aria-label="بحث في الإشعارات" placeholder="ابحث في الإشعارات…" maxLength={150}
     value={search} onChange={e=>setSearch(e.target.value)}/>
   </label>
   <div className="noticeTools">
    <div role="group" aria-label="تصفية الإشعارات">
     <button type="button" aria-pressed={!unreadOnly} onClick={()=>setUnreadOnly(false)}>الكل</button>
     <button type="button" aria-pressed={unreadOnly} onClick={()=>setUnreadOnly(true)}>غير المقروء</button>
    </div>
    <button type="button" className="noticeMarkAll" title="تعليم كل الإشعارات السابقة كمقروءة"
     disabled={readBusy||loading||!unreadTotal||!rows.length} onClick={onMarkAll}>
     <AppIcon name="check" size={16}/>{readBusy?'جاري تعليم الإشعارات…':'الكل مقروء'}
    </button>
   </div>
  </div>
  <div className="notificationList" ref={list} aria-busy={busy||readBusy}>
   {loadError&&<p role="alert">{loadError} <button type="button" disabled={loading} onClick={onRefresh}>إعادة المحاولة</button></p>}
   {searching&&history.hasMore&&<small className="noticeSearchScope">البحث ضمن {history.loadedCount} إشعار. اعرض المزيد للبحث في الأقدم.</small>}
   {history.rows.map((notice,index)=>{
    const date=day.format(new Date(notice.created_at));
    const start=index===0||day.format(new Date(history.rows[index-1].created_at))!==date;
    return <Fragment key={notice.id}>
     {start&&<h3>{date===today?'اليوم':date===yesterday?'أمس':date}</h3>}
     <NotificationCard notice={notice} expanded={expandedId===notice.id} onToggle={()=>toggleDetails(notice)} onOpen={onOpen}/>
    </Fragment>;
   })}
   {!history.rows.length&&!loadError&&!history.error&&(busy?<p role="status">جاري تحميل الإشعارات…</p>:
    <div className="noticeEmpty" role="status">
     <AppIcon name={searching?'search':'check'} size={25}/>
     <b>{searching?'لا توجد نتائج مطابقة':unreadOnly?'قرأت كل إشعاراتك':'لا توجد إشعارات بعد'}</b>
    </div>)}
   {history.error&&<p role="alert">{history.error} <button type="button" onClick={history.retry}>إعادة المحاولة</button></p>}
   {!history.error&&history.hasMore&&<button type="button" className="noticeMore read" disabled={history.loading} onClick={history.loadMore}>
    {history.loading?'جاري التحميل…':'عرض المزيد'}<AppIcon name="chevron" size={16}/>
   </button>}
  </div>
 </>;
}
