'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {supabase} from './supabase';
import {addInstallationDays,installationWeek,installationLocalDay,installationTime,installationConflict,installationSlotsForDay,bookingSelectionKey,installationFlexibleTask,hasInstallationAppointment} from './installation-utils.mjs';
import AppIcon from './app-icons';
import './installation-week.css';

const weekday=new Intl.DateTimeFormat('ar-IQ',{weekday:'short',timeZone:'Asia/Baghdad'});
const selectedDate=new Intl.DateTimeFormat('ar-IQ',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Baghdad'});
const initials=['س','ح','ن','ث','ر','خ','ج'];

function InvoiceBookings({busy,slots,engineer,activeDay,choose}){
 // Include the next day too. A three-hour appointment can span midnight.
 const schedule=slots.filter(s=>s.installerId===engineer.id);
 return <div className="invoiceBookings">
  {busy.map((slot,n)=>{
   const endDay=installationLocalDay(slot.end),endTime=installationTime(slot.end);
   const blocked=installationConflict(schedule,endDay,endTime);
   return <div key={slot.start+':'+n}>
    <b>محجوز من <bdi>{installationTime(slot.start)}</bdi> {installationLocalDay(slot.start)!==activeDay&&'(اليوم السابق) '}إلى <bdi>{endTime}</bdi>{endDay!==activeDay&&<> · <bdi>{endDay}</bdi></>}</b>
    {slot.party&&<span>{slot.party}{slot.receiptNo&&<> · <bdi dir="ltr">#{slot.receiptNo}</bdi></>}</span>}
    {(slot.responsibleName||slot.creatorName)&&<small>المسؤول {slot.responsibleName||slot.creatorName}</small>}
    {blocked?<small>الوقت قبل الحجز التالي أقل من ٣ ساعات.</small>:
     <button type="button" aria-label={'اختيار موعد '+endTime+' للمهندس '+engineer.name}
      onClick={()=>choose({date:endDay,time:endTime,installerId:engineer.id})}>
      اختيار الساعة <bdi>{endTime}</bdi>{endDay!==activeDay&&<> · <bdi>{endDay}</bdi></>}
     </button>}
   </div>;
  })}
 </div>;
}

export default function InstallationCalendar({date,selectedInstallerId,personalInstallerId,selectedTime='',excludeInvoiceId=null,onPick,onEngineerChange,onAvailability,onOpenJob}){
 const today=installationLocalDay(Date.now()),[day,setDay]=useState(date||today),[engineer,setEngineer]=useState(''),[result,setResult]=useState(null),[error,setError]=useState(null),[refresh,setRefresh]=useState(0);
 const activeDay=date||day,installerId=personalInstallerId??selectedInstallerId??engineer,days=installationWeek(activeDay),from=addInstallationDays(days[0],-1),to=addInstallationDays(days[6],1),key=JSON.stringify([from,to,installerId,excludeInvoiceId]);
 const [expandedDay,setExpandedDay]=useState(null);
 const [showWeek,setShowWeek]=useState(false),weekId=useId();
 const invoice=!!onPick,showCalendar=!invoice||showWeek;
 const pending=useRef(false),toggle=useRef(null);
 const data=result?.key===key?result.data:null,failed=error?.key===key?error.message:'',loading=!data&&!failed;
 useEffect(()=>{
  let live=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  pending.current=true;setError(null);
  async function load(){
   try{
    const {data,error}=await supabase.rpc('solar_installation_schedule',{
     date_from:from,date_to:to,installer_id:installerId||null,exclude_invoice_id:excludeInvoiceId?Number(excludeInvoiceId):null
    }).abortSignal(controller.signal);
    if(error)throw error;
    if(live)setResult({key,data});
   }catch(e){
    if(live){
     setResult(null);
     setError({key,message:e.code?e.message:'تعذّر تحميل جدول المواعيد. أعد المحاولة.'});
    }
   }finally{
    clearTimeout(timer);
    if(live)pending.current=false;
   }
  }
  void load();
  return ()=>{live=false;clearTimeout(timer);controller.abort();};
 },[key,refresh,from,to,installerId,excludeInvoiceId]);
 useEffect(()=>{
  // A background refresh must not cancel a slow initial request over mobile data.
  const update=()=>{if(document.visibilityState==='visible'&&!pending.current)setRefresh(n=>n+1);};
  const timer=setInterval(update,15000);
  window.addEventListener('focus',update);
  window.addEventListener('solar-notification',update);
  document.addEventListener('visibilitychange',update);
  return ()=>{
   clearInterval(timer);
   window.removeEventListener('focus',update);
   window.removeEventListener('solar-notification',update);
   document.removeEventListener('visibilitychange',update);
  };
 },[]);
 const slots=data?.slots||[],backlog=data?.backlog||[],flexible=showCalendar?backlog.filter(job=>installationFlexibleTask(job,activeDay)):[];
 const conflict=installerId&&selectedTime?installationConflict(slots.filter(s=>s.installerId===installerId),activeDay,selectedTime):null,selectionKey=bookingSelectionKey(activeDay,installerId,selectedTime,excludeInvoiceId);
 useEffect(()=>{onAvailability?.({key:selectionKey,loading,error:failed,conflict:!!conflict,valid:!!data&&!failed&&!conflict});},[selectionKey,loading,failed,!!conflict,!!data,onAvailability]);
 function chooseDay(value){setDay(value);onPick?.({date:value,time:selectedTime,installerId});}
 function chooseEngineer(value){setEngineer(value);onEngineerChange?.(value);}
 function pickTime(selection){
  setDay(selection.date);
  onPick(selection);
  setShowWeek(false);
  const trigger=toggle.current;
  trigger?.focus({preventScroll:true});
  trigger?.closest('.systemAppointment')?.scrollIntoView({block:'center'});
 }
 const shown=(data?.engineers||[]).filter(e=>!installerId||e.id===installerId);
 const showAll=expandedDay===activeDay;
 const flexibleJobs=showAll?flexible:flexible.slice(0,invoice?2:6);
 const todaySlots=showCalendar?installationSlotsForDay(slots,activeDay):[];
 return <>
  {invoice&&<div className="invoiceAppointmentStatus">
   <button type="button" ref={toggle} className="invoiceCalendarToggle" aria-expanded={showWeek} aria-controls={showWeek?weekId:undefined} onClick={()=>setShowWeek(!showWeek)}>
    <AppIcon name="calendar" size={17}/>{showWeek?'إخفاء الجدول':'جدول المواعيد'}<AppIcon name="chevron" size={14}/>
   </button>
   {failed?<div className="invoiceCalendarError" role="alert">{failed}<button type="button" onClick={()=>setRefresh(n=>n+1)}>إعادة المحاولة</button></div>
    :loading?<span role="status">جارٍ التحقق…</span>
    :installerId&&date&&selectedTime?<p className={conflict?'installationBookingConflict':'installationBookingAvailable'} role="status">
     {conflict?'يتعارض مع حجز قائم. اختر وقتًا آخر.':'متاح لمدة ٣ ساعات'}
    </p>:<span>مدة الحجز ٣ ساعات</span>}
  </div>}
  {showCalendar&&<section id={weekId} className="installationCalendar" aria-label={personalInstallerId?'جدول مواعيدي':'جدول مواعيد المهندسين'}><header><div><AppIcon name="calendar" size={19}/><h3>{personalInstallerId?'جدول مواعيدي':'جدول مواعيد المهندسين'}</h3></div><button type="button" aria-label="تحديث جدول المواعيد" onClick={()=>setRefresh(n=>n+1)} disabled={loading}><AppIcon name="refresh" size={16}/></button></header>
  {!invoice&&<><p className="installationCalendarHint">الحجز المحدد مدته ٣ ساعات. الأعمال بدون موعد وغير المنجزة تبقى ضمن أعمال كل يوم إلى أن يُنجز التنصيب.</p>
  <div className={'installationCalendarFilters'+(personalInstallerId?' personal':'')}><label>يوم الموعد<input aria-label="تاريخ جدول المواعيد" type="date" value={activeDay} onChange={e=>{if(e.target.value)chooseDay(e.target.value);}}/></label>{!personalInstallerId&&<label>مواعيد المهندس<select aria-label="عرض مواعيد مهندس" value={installerId} onChange={e=>chooseEngineer(e.target.value)}><option value="">كل المهندسين</option>{!data&&installerId&&<option value={installerId}>جاري تحميل المهندس…</option>}{data?.engineers.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>}</div></>}
  <nav className="installationWeekNav"><button type="button" onClick={()=>chooseDay(addInstallationDays(activeDay,-7))}>الأسبوع السابق</button><button type="button" onClick={()=>chooseDay(today)}>اليوم</button><button type="button" onClick={()=>chooseDay(addInstallationDays(activeDay,7))}>الأسبوع التالي</button></nav>
  <div className="installationWeekDays" role="group" aria-label="أيام جدول المواعيد">
   {days.map((d,index)=>{
    const date=new Date(d+'T12:00:00Z');
    const fixed=installationSlotsForDay(slots,d).length,rolling=backlog.filter(j=>installationFlexibleTask(j,d)).length;
    const description=selectedDate.format(date)+(loading||failed?'':' · '+fixed+' حجز · '+rolling+' عمل مرن');
    return <button type="button" key={d} aria-label={description} title={description} aria-pressed={d===activeDay}
     aria-current={d===today?'date':undefined} onClick={()=>chooseDay(d)}>
     <b><span>{weekday.format(date)}</span><abbr>{initials[index]}</abbr></b>
     <strong>{d.slice(8)}</strong>
     <small>{loading||failed?'—':fixed}<span> حجز</span></small>
    </button>;
   })}
  </div>
  {!loading&&!failed&&<p className="installationChosenDay" aria-live="polite">
   <strong>{selectedDate.format(new Date(activeDay+'T12:00:00Z'))}</strong>
   <span>{todaySlots.length} حجز ثابت · {flexible.length} عمل مرن</span>
  </p>}
  {!loading&&!failed&&(!invoice||flexible.length>0)&&<section className="installationFlexibleTasks" aria-label="أعمال بدون موعد ومؤجلة"><header><h4>أعمال بدون موعد ومؤجلة</h4><span>{flexible.length} مهمة</span></header><p>تُنفّذ حسب الوقت المتاح وتنتقل لليوم التالي حتى الإنجاز.</p>{flexibleJobs.map((j,n)=><article key={j.id||j.installerId+':'+n} className={hasInstallationAppointment(j)?'carried':'flexible'}><div><b>{j.party||'مهمة ضمن جدول المهندس'}{j.receiptNo&&' · #'+j.receiptNo}</b><small>{j.installerName||'لم يُسند مهندس'}{(j.responsibleName||j.creatorName)&&' · المسؤول: '+(j.responsibleName||j.creatorName)}</small><span>{hasInstallationAppointment(j)?'مرحّل من '+j.installDate+' · حسب الوقت المتاح':'بدون موعد · متاح خلال اليوم'}</span></div>{onOpenJob&&j.own&&j.id&&<button type="button" onClick={()=>onOpenJob(j)}>فتح المهمة</button>}</article>)}{!flexible.length&&<p>لا توجد أعمال مرنة أو مؤجلة لهذا اليوم.</p>}
   {flexible.length>(invoice?2:6)&&<button type="button" className="installationMore" aria-expanded={showAll} onClick={()=>setExpandedDay(showAll?null:activeDay)}>
    {showAll?'عرض أقل':'عرض جميع الأعمال المرنة'}
   </button>}</section>}
  {failed?invoice?null:<p className="workflowError" role="alert">{failed}<button type="button" onClick={()=>setRefresh(n=>n+1)}>إعادة التحميل</button></p>:loading?<p role="status">جاري تحميل الحجوزات…</p>:<div className="installationCalendarEngineers">{shown.map(e=>{const busy=todaySlots.filter(s=>s.installerId===e.id);return <article key={e.id}><h4>{e.name}<span>{busy.length?busy.length+' حجز':'لا توجد حجوزات'}</span></h4>{!busy.length?<p className="installationCalendarFree">لا توجد حجوزات لهذا المهندس في اليوم المختار.</p>:invoice?<InvoiceBookings busy={busy} slots={slots} engineer={e} activeDay={activeDay} choose={pickTime}/>:<div className="installationCalendarTable"><table><thead><tr><th>من</th><th>إلى</th><th>الحجز</th></tr></thead><tbody>{busy.map((s,n)=><tr key={s.start+':'+n}><td><bdi>{installationTime(s.start)}</bdi>{installationLocalDay(s.start)!==activeDay&&<small>اليوم السابق</small>}</td><td><bdi>{installationTime(s.end)}</bdi>{installationLocalDay(s.end)!==activeDay&&<small>{installationLocalDay(s.end)}</small>}</td><td><b>محجوز</b>{s.party&&<small>{s.party} · #{s.receiptNo}</small>}{(s.responsibleName||s.creatorName)&&<small>المسؤول: {s.responsibleName||s.creatorName}</small>}{onOpenJob&&s.own&&s.id&&<button type="button" onClick={()=>onOpenJob(s)}>فتح المهمة</button>}</td></tr>)}</tbody></table></div>}</article>;})}{!shown.length&&<p>لا يوجد مهندسو تنصيب فعّالون.</p>}</div>}
  </section>}
 </>;
}
