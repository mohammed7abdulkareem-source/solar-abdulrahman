'use client';
import './installation-schedule.css';
import './profit-settlements.css';
import './pending-systems.css';
import PhoneActions from './phone-actions';
import MoneyInput from './money-input';
import {installationProgress,installationApproval} from './installation-progress.mjs';
import {createPortal} from 'react-dom';
import AppIcon from './app-icons';
import {useCallback,useEffect,useRef,useState} from 'react';
import InstallationCalendar from './installation-calendar';
import InstallerAgenda from './installation-agenda';
import InstallationHandoff,{installationReviewer} from './installation-handoff';
import {installationBuckets,installationSearch,emptyFilters,matchesInstallationFilters,queuePageSize,appointmentLabel} from './installation-queue.mjs';
import {installationLocalDay,installationFlexibleTask} from './installation-utils.mjs';
import {saveRequest} from './save-request.mjs';
import {unlockNotificationSound,playNotificationSound} from './notification-sound.mjs';
import {supabase} from './supabase';
import {receiptNumber} from './supplier-utils.mjs';
import {approvedExpenseValue,installationPaidExpense} from './expense-review.mjs';
import {installationCost} from './review-utils.mjs';
import {formatProfitFigure,receiptProfitFigures} from './profit-material-document.mjs';
import './installation-financials.css';
import './installation-workspace.css';
const fmt=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const dateFormat=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'});
const dateText=value=>value?dateFormat.format(new Date(value)):'';
export default function InstallationWorkflow({profile,onChanged,selectedJob=null,onBack}){
 return <InstallationQueue key={[profile?.id,profile?.user_type,profile?.is_admin,profile?.permissions?.installations,profile?.permissions?.system].join('|')} profile={profile} onBack={onBack} onChanged={onChanged} selectedJob={selectedJob}/>;
}
function InstallationQueue({profile,onChanged,selectedJob,onBack}){
 const [jobs,setJobs]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[status,setStatus]=useState(''),[query,setQuery]=useState(''),[busy,setBusy]=useState(null),[message,setMessage]=useState(''),[toast,setToast]=useState(false);
 const engineer=profile?.user_type==='installer';
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(false),6500);return()=>clearTimeout(timer);},[toast]);
 const request=useRef({seq:0,controller:null}),actionBusy=useRef(false),resultsHeading=useRef(null),previousRow=useRef('');
 const [limit,setLimit]=useState(queuePageSize),[filters,setFilters]=useState(emptyFilters),[showFilters,setShowFilters]=useState(false);
 const [showCalendar,setShowCalendar]=useState(false),[focusedId,setFocusedId]=useState(String(selectedJob?.id??''));
 const refresh=useCallback(async()=>{
  request.current.controller?.abort();const controller=new AbortController(),seq=++request.current.seq;request.current.controller=controller;const timer=setTimeout(()=>controller.abort(),12000);
  try{const {data,error}=await supabase.rpc('solar_installation_jobs').abortSignal(controller.signal);if(seq!==request.current.seq)return;if(error)throw error;setJobs(data||[]);return data||[];}finally{clearTimeout(timer);if(seq===request.current.seq)request.current.controller=null;}
 },[]);
 useEffect(()=>{if(selectedJob?.id){previousRow.current='';setMessage('');setFocusedId(String(selectedJob.id));setFilters(emptyFilters);setShowFilters(false);setQuery('');setStatus('all');setShowCalendar(false);}},[selectedJob]);
 useEffect(()=>{let live=true;refresh().catch(()=>{if(live)setError('تعذر تحميل المهام. اضغط تحديث للمحاولة مجدداً.');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;request.current.seq++;request.current.controller?.abort();};},[refresh]);
 useEffect(()=>{
  if(!engineer&&focusedId)resultsHeading.current?.scrollIntoView({block:'start',behavior:'instant'});
 },[engineer,focusedId,selectedJob]);
 async function change(job,action,payload={}){
  if(actionBusy.current)return false;actionBusy.current=true;setBusy(job.id);setError('');setMessage('');void unlockNotificationSound();
  try{
   const {error}=await saveRequest(signal=>supabase.rpc('solar_installation_action',{job_id:job.id,expected_revision:job.installationRevision,action,payload}).abortSignal(signal));
   if(error)throw error;
   setMessage({start:'تم بدء التنصيب وتحديث المرحلة للجميع.',complete:'تم إرسال تقرير الوصل #'+receiptNumber(job)+' للمراجعة.',return_report:'أُعيد تقرير الوصل #'+receiptNumber(job)+' إلى '+(job.installerName||'مهندس التنصيب')+' للتصحيح.',close:'تم إغلاق الملف وتحديث المرحلة عند المهندس.',reopen:'تمت إعادة فتح الملف للمراجعة.',clear_expenses:'تم إلغاء المصاريف وإرجاع المدفوع إلى قاصة صاحبه وتحديث الربح.'}[action]);
   if(action==='close')setToast(true);
   if(!engineer)resultsHeading.current?.scrollIntoView({block:'start',behavior:'instant'});
   void playNotificationSound();
   const updated=await refresh().catch(()=>setError('تم حفظ الخطوة. تعذر تحديث القائمة. اضغط تحديث لرؤية آخر حالة.'));
   const submitted=action==='complete'&&updated?.find(row=>row.id===job.id&&row.installationStatus==='completed');
   if(submitted)setMessage('تم إرسال تقرير الوصل #'+receiptNumber(submitted)+' إلى '+installationReviewer(submitted)+' للمراجعة.');
   if(onChanged)void Promise.resolve().then(onChanged).catch(()=>{});
   return true;
  }catch(e){setError(['40001','PT409'].includes(e.code)?'تغيّرت حالة الملف. تم تحديث المهام. راجعها وأعد المحاولة.':e.message?.includes('لم يصل تأكيد')?'لم يصل تأكيد العملية. حدّث المهام للتحقق من المرحلة قبل إعادة المحاولة.':'تعذر تنفيذ العملية. حدّث المهام وتأكد من الصلاحية والمرحلة الحالية.');await refresh().catch(()=>{});return false;}
  finally{actionBusy.current=false;setBusy(null);}
 }
 useEffect(()=>{const update=()=>{if(document.visibilityState==='visible'&&!actionBusy.current&&!request.current.controller)refresh().catch(()=>{});};const timer=setInterval(update,15000);window.addEventListener('solar-notification',update);window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);return()=>{clearInterval(timer);window.removeEventListener('solar-notification',update);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};},[refresh]);
 async function reload(){
  setLoading(true);setError('');
  try{await refresh();}catch{setError('تعذر التحديث. تحقق من الاتصال.');}finally{setLoading(false);}
 }
 if(engineer)return <InstallerAgenda onBack={onBack} jobs={jobs} installerId={profile.id} selectedJob={selectedJob}
  loading={loading} busy={busy!==null} error={error} message={message} onRefresh={reload} onChange={change}/>;
 const today=installationLocalDay(Date.now());
 const current=focusedId?jobs.find(job=>String(job.id)===focusedId):null;
 const matchesSearch=installationSearch(query);
 const buckets=installationBuckets(jobs.filter(job=>matchesInstallationFilters(job,filters,today)&&matchesSearch(job)));
 const group=status||(buckets.active.length?'active':buckets.review.length?'review':buckets.closed.length?'closed':'active');
 const visible=buckets[group];
 const filterCount=Object.values(filters).filter(Boolean).length;
 const filterLabel=[
  filters.engineer==='none'?'غير مسند':filters.engineer&&jobs.find(j=>j.installerId===filters.engineer)?.installerName,
  filterOptions.find(([key])=>key===filters.stage)?.[1],filters.day
 ].filter(Boolean).join(' · ');
 function chooseJob(job){
  previousRow.current=String(job.id);
  setFocusedId(String(job.id));setShowCalendar(false);setToast(false);setMessage('');
 }
 function backToQueue(){
  setFocusedId('');setShowCalendar(false);setMessage('');
  requestAnimationFrame(()=>{
   const row=document.getElementById('installation-open-'+previousRow.current);
   const target=row||resultsHeading.current;
   target?.focus({preventScroll:true});
   target?.scrollIntoView({block:row?'center':'start',behavior:'instant'});
  });
 }
 function updateFilters(patch){
  setFilters(current=>({...current,...patch}));
  setStatus('all');setLimit(queuePageSize);
 }
 function reset(){
  updateFilters(emptyFilters);setQuery('');setShowFilters(false);
 }
 return <div ref={resultsHeading} tabIndex={-1} className="workflow installationRefresh installationWorkspace officeDesk" dir="rtl" data-file-open={!!focusedId}>
  {toast&&createPortal(<div className="installationActionToast" role="status"><AppIcon name="check" size={22}/><div><b>تم الغلق</b><span>تم اعتماد المصاريف وإغلاق ملف التنصيب بنجاح.</span></div><button type="button" aria-label="إغلاق تنبيه الغلق" onClick={()=>setToast(false)}>×</button></div>,document.body)}
  <header className="officeHeading">
   {focusedId||showCalendar?<button type="button" className="officeTool" onClick={backToQueue} disabled={busy!==null}><AppIcon name="arrow" size={18}/>العودة إلى القائمة</button>:
    <div className="officeTitle">
     <button type="button" className="officeTool officeIcon" onClick={onBack} aria-label="الرجوع إلى الشاشة السابقة"><AppIcon name="arrow" size={19}/></button>
     <h2>{profile.is_admin?'إدارة التنصيبات':'متابعة منظوماتي'}</h2>
    </div>}
   <div>
    {!focusedId&&!showCalendar&&<button type="button" className="officeTool officeSchedule" aria-label="جدول مواعيد المهندسين" onClick={()=>{previousRow.current='';setShowCalendar(true);}}>
     <AppIcon name="calendar" size={19}/><span>المواعيد</span>
    </button>}
    {!showCalendar&&<button type="button" className="officeTool officeIcon" aria-label="تحديث المهام" disabled={loading||busy!==null} onClick={reload}><AppIcon name="refresh" size={19}/></button>}
   </div>
  </header>
  {error&&<div className="workflowError" role="alert">{error}</div>}
  {message&&!toast&&<div className="workflowSuccess" role="status">{message}</div>}
  {focusedId?current?
   <OfficeFile key={current.id} job={current} today={today} busy={busy!==null} change={change}/>:
   <div className="workflowEmpty" role="status">{loading?'جارٍ تحميل الملف…':'الملف غير متاح'}</div>:
   showCalendar?<InstallationCalendar onOpenJob={chooseJob}/>:<>
   <section className="installationTools" aria-label="البحث وتصفية التنصيبات">
    <div className="installationSearchBar">
     <label className="installationSearch"><AppIcon name="search" size={19}/>
      <input type="search" aria-label="بحث بالتنصيبات" value={query} onChange={e=>{setQuery(e.target.value);setStatus(e.target.value?'all':'');setLimit(queuePageSize);}} placeholder="رقم الوصل، الزبون أو المادة"/>
     </label>
     <button type="button" className="officeTool installationFilterButton" aria-expanded={showFilters} onClick={()=>setShowFilters(v=>!v)}>
      <AppIcon name="filter" size={18}/>تصفية{filterCount>0&&<b>{filterCount}</b>}
     </button>
    </div>
    {showFilters&&<InstallationFilters filters={filters} jobs={jobs} onChange={updateFilters}/>}
    {filterCount>0&&<div className="installationFilterNote"><span>{filterLabel||'تصفية مفعّلة'}</span>
     <button type="button" onClick={()=>{updateFilters(emptyFilters);setShowFilters(false);}}>مسح التصفية</button></div>}
    <div className="officeStages" role="group" aria-label="ملخص حالات التنصيب">
     {queueGroups.map(([key,label])=><button key={key} type="button" data-stat={key} aria-pressed={group===key}
      onClick={()=>{setStatus(key);setLimit(queuePageSize);setShowFilters(false);}}>
      <b>{loading?'—':fmt(buckets[key].length)}</b><span>{label}</span>
     </button>)}
    </div>
   </section>
   {loading&&!jobs.length?<div className="workflowEmpty" role="status">جارٍ تحميل المهام…</div>:
    !visible.length?<div className="workflowEmpty">
     <AppIcon name="search" size={24}/>
     <h3>{query||filterCount?'لا توجد ملفات مطابقة':'لا توجد ملفات في هذه المرحلة'}</h3>
     {jobs.length>0&&<button className="installerControl" type="button" onClick={reset}>عرض كل التنصيبات</button>}
    </div>:<>
     <div className="officeList" aria-label="ملفات التنصيب">
      {visible.slice(0,limit).map(job=><JobRow key={job.id} job={job} onOpen={chooseJob} today={today}/>)}
     </div>
     {visible.length>limit&&<button className="installationMore" type="button" onClick={()=>setLimit(n=>n+queuePageSize)}>
      عرض المزيد · {fmt(limit)} من {fmt(visible.length)}
     </button>}
    </>}
  </>}
 </div>;
}

const queueGroups=[['active','قيد العمل'],['review','المراجعة'],['closed','المغلقة'],['all','الكل']];
const filterOptions=[
 ['today','أعمال اليوم'],['waiting','بانتظار المخزن'],['ready','تم تجهيز المواد'],['pending','بانتظار البدء'],
 ['in_progress','قيد التنفيذ'],['returned','تقرير معاد للتصحيح'],['completed','تقرير بانتظار المراجعة'],
 ['expenses','جاهزة لاعتماد المصاريف'],['overdue','موعد مرحّل'],['upcoming','موعد قادم'],['flexible','بدون موعد']
];
function InstallationFilters({filters,jobs,onChange}){
 const engineers=new Map();
 for(const job of jobs)if(job.installerId&&job.installerName)engineers.set(job.installerId,job.installerName);
 return <div className="installationExtraFilters">
  <label>المهندس<select aria-label="المهندس" value={filters.engineer} onChange={event=>onChange({engineer:event.target.value})}>
   <option value="">كل المهندسين</option>
   {Array.from(engineers,([id,name])=><option key={id} value={id}>{name}</option>)}
   {filters.engineer&&filters.engineer!=='none'&&!engineers.has(filters.engineer)&&<option value={filters.engineer}>غير متاح</option>}
   <option value="none">غير مسند</option>
  </select></label>
  <label>حالة المهمة<select aria-label="حالة المهمة" value={filters.stage} onChange={event=>onChange({stage:event.target.value})}>
   <option value="">كل الحالات</option>
   {filterOptions.map(([key,label])=><option key={key} value={key}>{label}</option>)}
  </select></label>
  <label className="installFilterDay">تاريخ الموعد<input type="date" value={filters.day} onChange={event=>onChange({day:event.target.value})}/></label>
 </div>;
}

function FileHeading({job,progress}){
 return <header className="officeIdentity">
  <div><small>ملف <bdi dir="ltr">#{receiptNumber(job)}</bdi></small><h3>{job.party||'عميل منظومة'}</h3></div>
  <span className="workflowStatus">{progress.label}</span>
 </header>;
}
function JobRow({job,today,onOpen}){
 const progress=installationProgress(job);
 return <article className="workflowJob officeRow" data-job-id={job.id} data-job-status={job.installationStatus} data-step={progress.returned?'returned':progress.step}>
  <FileHeading job={job} progress={progress}/>
  <div className="officeFacts">
   <div><AppIcon name="tools" size={17}/><span>{job.installerName||'بدون مهندس'}</span></div>
   <div><AppIcon name="warehouse" size={17}/><span>{job.warehouseName||'مخزن التجهيز'}</span></div>
   <div><AppIcon name="calendar" size={17}/><bdi>{appointmentLabel(job,today)}</bdi></div>
  </div>
  <div className="officeRowEnd">
   <span><AppIcon name="package" size={17}/>{fmt(job.items?.length)} مادة</span>
   <button type="button" id={'installation-open-'+job.id} className="officeOpen" data-approve={progress.canApprove} onClick={()=>onOpen(job)}>
    {progress.canApprove?'مراجعة المصاريف':'عرض ملف التنصيب'}<AppIcon name="arrow" size={17}/>
   </button>
  </div>
 </article>;
}

function OfficeFile({job,busy,change,today}){
 const progress=installationProgress(job);
 const {canApprove,step}=progress;
 const closed=step==='closed';
 const financials=installationFinancials(job);
 const [selection,setSelection]=useState(null);
 const selected=selection?.step===step?selection.panel:canApprove||closed?'expenses':'overview';
 const showMoney=Boolean(job.canManage||financials||job.sellingPrice!=null||job.installationReport?.submittedAt);
 const panels=[['overview','المتابعة'],['items','المواد ('+fmt(job.items?.length)+')'],...(showMoney?[['expenses',closed?'الحساب':'المصاريف']]:[])];
 const panel=panels.some(([key])=>key===selected)?selected:'overview';
 return <article className="workflowJob officeFile" data-step={progress.returned?'returned':step} data-job-id={job.id} data-job-status={job.installationStatus}>
  <FileHeading job={job} progress={progress}/>
  <div className="officeJobContent">
   <InstallationHandoff job={job}/>
   <div className="officeFileNav" role="group" aria-label="أقسام الملف">
    {panels.map(([key,label])=><button key={key} type="button" aria-pressed={panel===key} aria-controls={panel===key?'office-panel-'+key:undefined}
     onClick={()=>setSelection({step,panel:key})}>{label}</button>)}
   </div>
   {panel==='overview'&&<VisitInfo job={job} today={today}/>}
   {panel==='items'&&<Materials job={job}/>}
   {showMoney&&<div className="officePanel" id="office-panel-expenses" hidden={panel!=='expenses'}>
    <OfficeAccounts job={job} financials={financials} canApprove={canApprove} closed={closed} busy={busy} change={change}/>
   </div>}
  </div>
 </article>;
}
function VisitInfo({job,today}){
 const manager=job.responsibleName||job.creatorName||'غير مسند';
 const managerPhone=job.responsibleId?job.responsiblePhone:job.creatorPhone;
 const times=[['installationStartedAt','بدء العمل'],['installationCompletedAt','إرسال التقرير'],['installationClosedAt','إغلاق الملف']];
 const flexible=installationFlexibleTask(job,today);
 return <div className="officePanel" id="office-panel-overview">
  <dl className="officeInfo">
   <div><dt>المخزن</dt><dd>{job.warehouseName||'غير محدد'} · {job.warehouseStatus==='ready'?'تم التجهيز':'بانتظار التجهيز'}</dd></div>
   <div><dt>الموعد</dt><dd><bdi>{appointmentLabel(job,today)}</bdi>{flexible&&<small>ضمن أعمال اليوم حتى إنجاز المهمة</small>}</dd></div>
   <div><dt>العنوان</dt><dd>{job.customerAddress||'غير محدد'}</dd></div>
  </dl>
  <h4>التواصل</h4>
  <dl className="officeInfo">
   {[
    ['الزبون',job.party,job.customerPhone],['المهندس',job.installerName,job.installerPhone],['المسؤول',manager,managerPhone]
   ].map(([role,name,phone])=><div key={role}><dt>{role}</dt><dd>{name||'غير مسند'}
    {phone?<PhoneActions phone={phone} label={'ب'+role+' '+(name||'')}/>:name&&<small>رقم الهاتف غير متاح</small>}
   </dd></div>)}
  </dl>
  {times.some(([key])=>job[key])&&<><h4>سجل المراحل</h4><dl className="officeInfo">
   {times.map(([key,label])=>job[key]&&<div key={key}><dt>{label}</dt><dd><time dateTime={job[key]}>{dateText(job[key])}</time></dd></div>)}
  </dl></>}
 </div>;
}
function Materials({job}){
 return <div className="officePanel" id="office-panel-items">
  <h4><AppIcon name="warehouse" size={18}/>{job.warehouseName||'مخزن التجهيز'}</h4>
  <p>{job.warehouseStatus==='ready'?'تم تجهيز المواد':'بانتظار تجهيز المواد'}</p>
  {job.items?.length?<ul className="officeMaterials">{job.items.map((item,i)=><li key={item.id||i}>
   <span><bdi>{item.name}</bdi>{item.brand&&<small>{item.brand}</small>}</span>
   <b dir="ltr">× {fmt(item.qty)}</b>
  </li>)}</ul>:<p>لا توجد مواد مسجلة</p>}
 </div>;
}
function OfficeAccounts({job,financials,canApprove,closed,busy,change}){
 const report=job.installationReport||{};
 return <>
  {report.submittedAt&&<div className="jobReport" tabIndex={-1}><h4><AppIcon name="document" size={19}/>تقرير الإنجاز{job.installerName&&' · '+job.installerName}</h4><p>{report.notes}</p>{(report.expenses||[]).map((e,i)=><div key={i}><span>{e.description}</span><b>{fmt(e.amount)} د.ع</b></div>)}<div><span>المصاريف المرفوعة للمراجعة</span><b>{fmt(report.expenseTotal)} د.ع</b></div></div>}
  {job.canManage&&job.canReturnReport&&!closed&&<ReturnReport key={job.installationRevision} busy={busy} onSend={payload=>change(job,'return_report',payload)}/>}
  {!financials&&job.sellingPrice!=null&&Number.isFinite(Number(job.sellingPrice))&&<div className="jobSalePrice"><span>سعر بيع المنظومة</span><strong><bdi>{fmt(job.sellingPrice)}</bdi> <small>د.ع</small></strong></div>}
  {financials&&<InstallationFinancials amounts={financials} closed={closed} expanded={closed}/>}
  {job.canManage&&job.canClearExpenses!==false&&!closed&&(installationPaidExpense(job)>0||Number(job.installationExpenses)>0)&&<div className="cancelInstallationExpenses"><p>مصاريف التنصيب المدفوعة · {fmt(installationPaidExpense(job))} د.ع</p><button type="button" className="workflowSecondary" disabled={busy} onClick={()=>confirm('إلغاء مصاريف التنصيب وإرجاع المدفوع إلى قاصة صاحبه؟')&&change(job,'clear_expenses',{notes:'إلغاء مصاريف التنصيب المعتمدة'})}>إلغاء مصاريف التنصيب وإرجاعها للقاصة</button></div>}
  {canApprove&&<ApproveInstallation job={job} financials={financials} busy={busy} onSubmit={payload=>change(job,'close',payload)}/>}
  {job.canManage&&!canApprove&&!closed&&installationProgress(job).step!=='review'&&<div className="installDeferred"><AppIcon name="wallet" size={19}/><span>{job.warehouseStatus!=='ready'?
    (job.installerId?'تُعتمد المصاريف بعد تجهيز المخزن واستلام تقرير المهندس.':'تُعتمد المصاريف بعد تجهيز المخزن.'):
    'يسجّل المهندس المصاريف مع التقرير. يُحتسب المبلغ عند اعتمادك وإغلاق الملف.'}</span></div>}
  {job.canManage&&closed&&(job.canReopen!==false||job.installationExpenseNotes)&&<div className="jobFinancials">{job.installationExpenseNotes&&<p>{job.installationExpenseNotes}</p>}{job.canReopen!==false&&<button disabled={busy} onClick={()=>confirm('إعادة فتح الملف للمراجعة؟ تظل المصاريف المعتمدة مسجّلة ويمكنك تعديلها بعد الفتح.')&&change(job,'reopen')}>إعادة فتح للمراجعة</button>}</div>}
 </>;
}
function ReturnReport({busy,onSend}){
 const [notes,setNotes]=useState('');
 return <details className="installationReturn"><summary><AppIcon name="exchange" size={16}/>إرجاع التقرير للتعديل</summary>
  <form onSubmit={event=>{event.preventDefault();if(!busy&&notes.trim())void onSend({notes:notes.trim()});}}>
   <label>سبب إعادة التقرير للمهندس<textarea required maxLength={4000} value={notes} onChange={event=>setNotes(event.target.value)} disabled={busy}/></label>
   <button type="submit" className="workflowSecondary" disabled={busy||!notes.trim()}>إعادة التقرير للمهندس</button>
  </form></details>;
}
function installationFinancials(job){
 if(!job.canManage||job.total==null||job.expenses===undefined||job.installationExpenses===undefined)return null;
 if(job.cost==null){
  if(!job.personalPriceBasis||job.profit==null)return null;
  const netProfit=Number(job.profit),installationExpenses=Number(job.installationExpenses);
  if(![netProfit,installationExpenses,Number(job.total),Number(job.expenses)].every(Number.isFinite))return null;
  return {kind:'system',personalBasis:true,costHidden:true,sales:Number(job.total),invoiceExpenses:Number(job.expenses),
   installationExpenses,netProfit,beforeInstallation:netProfit+installationExpenses};
 }
 const [sales,materialsCost,invoiceExpenses,installationExpenses]=[job.total,job.cost,job.expenses,job.installationExpenses].map(Number);
 if(![sales,materialsCost,invoiceExpenses,installationExpenses].every(Number.isFinite))return null;
 const grossProfit=sales-materialsCost,totalCost=installationCost(job);
 return {kind:'system',personalBasis:job.personalPriceBasis===true,sales,materialsCost,invoiceExpenses,installationExpenses,grossProfit,
  beforeInstallation:grossProfit-invoiceExpenses,totalCost,netProfit:sales-totalCost};
}
function InstallationFinancials({amounts,closed,expanded}){
 const figures=receiptProfitFigures(amounts,{provisional:!closed,showInvoiceExpenses:true});
 const [,saleLabel,sale]=figures[0];
 const rows=[...figures.slice(1,-1),...(amounts.costHidden?[]:[['totalCost','إجمالي الكلفة والمصاريف',amounts.totalCost]]),figures.at(-1)];
 return <details className="installationFinancials" open={expanded}>
  <summary><span className="installationFinancialsTitle">تفاصيل ربح المنظومة</span><span className="jobSalePrice"><span>{saleLabel}</span><strong><bdi dir="ltr">{fmt(sale)}</bdi> <small>د.ع</small></strong></span></summary>
  <dl>{rows.map(([key,label,value])=><div key={key} className={key==='net'?'installationNet'+(value<0?' loss':''):undefined}><dt>{label}</dt><dd><bdi dir="ltr">{formatProfitFigure(key,value,fmt)}</bdi> <small>د.ع</small></dd></div>)}</dl>
 </details>;
}
function ApproveInstallation({job,financials,busy,onSubmit}){
 const [amount,setAmount]=useState(()=>approvedExpenseValue(job)),[notes,setNotes]=useState(job.installationExpenseNotes||'');
 const [error,setError]=useState(''),[draftRevision,setDraftRevision]=useState(job.installationRevision);
 const stale=draftRevision!==job.installationRevision;
 const {amount:approved,paid,proposal,valid,change,net}=installationApproval(job,amount,financials);
 const effect=change>0?'يُخصم من قاصتك عند الإغلاق':change<0?'يُعاد إلى قاصة من دفع المبلغ':'لا توجد حركة على القاصة';
 const zeroWarning=valid&&approved===0&&(proposal>0||paid>0);
 function updateAmount(next){setAmount(next);setError('');}
 function reload(){
  updateAmount(approvedExpenseValue(job));
  setNotes(job.installationExpenseNotes||'');
  setDraftRevision(job.installationRevision);
 }
 async function submit(event){
  event.preventDefault();
  if(busy)return;
  if(stale)return setError('تغيّر الملف. حمّل القيم الحالية قبل الاعتماد.');
  if(!valid)return setError('أدخل مصاريف صحيحة أو اختر «بدون مصاريف».');
  const lines=[
   'إغلاق ملف '+(job.party||'المنظومة')+' رقم '+receiptNumber(job)+'؟',
   approved>0?'مصاريف التنصيب النهائية '+fmt(approved)+' د.ع':'سيُغلق الملف بدون مصاريف تنصيب.',
   ...(zeroWarning&&proposal>0?['مقترح المهندس '+fmt(proposal)+' د.ع ولن يُعتمد.']:[]),
   effect+(change?' '+fmt(Math.abs(change))+' د.ع':''),
   ...(net!=null?['صافي الربح '+fmt(net)+' د.ع']:[])
  ];
  if(confirm(lines.join('\n')))await onSubmit({amount:approved,notes:notes.trim()});
 }
 return <form className="approvalForm" tabIndex={-1} onSubmit={submit}>
  <h4><AppIcon name="wallet" size={20}/>اعتماد مصاريف التنصيب</h4>
  {stale?<div className="workflowError" role="alert">تغيّر الملف أثناء المراجعة.<button type="button" onClick={reload}>تحميل القيم الحالية</button></div>:
   <p className="workflowHint">أدخل الإجمالي النهائي. عند الإغلاق يُسجّل الفرق عن المدفوع سابقًا فقط.</p>}
  {paid>0&&<dl className="installReviewAmounts"><div><dt>المدفوع سابقًا</dt><dd><bdi>{fmt(paid)}</bdi> د.ع</dd></div></dl>}
  <div className="installAmountChoices">
   {proposal!=null&&<button type="button" disabled={busy||stale} onClick={()=>updateAmount(String(proposal))}>استخدام مبلغ التقرير</button>}
   <button type="button" disabled={busy||stale} onClick={()=>updateAmount('0')}>بدون مصاريف</button>
  </div>
  <label className="workflowField">المصاريف النهائية المعتمدة · د.ع<MoneyInput aria-label="المصاريف النهائية للمنظومة" value={amount} disabled={busy||stale} placeholder="أدخل الإجمالي" onChange={updateAmount}/></label>
  <label className="workflowField">ملاحظات الاعتماد (اختياري)<textarea value={notes} maxLength={4000} disabled={busy||stale} placeholder="سبب تعديل المبلغ أو ملاحظات الإغلاق" onChange={e=>setNotes(e.target.value)}/></label>
  {valid&&!stale&&<div className="installationApprovalPreview" role="status">
   <h5>الأثر عند الإغلاق</h5>
   <dl>
    {net!=null&&<div><dt>الربح قبل مصاريف التنصيب</dt><dd><bdi dir="ltr">{fmt(financials.beforeInstallation)}</bdi> د.ع</dd></div>}
    <div><dt>مصاريف التنصيب النهائية</dt><dd><bdi dir="ltr">{fmt(approved)}</bdi> د.ع</dd></div>
    {net!=null&&<div className={'installationNet'+(net<0?' loss':'')}><dt>صافي الربح بعد الإغلاق</dt><dd><bdi dir="ltr">{fmt(net)}</bdi> د.ع</dd></div>}
   </dl>
   <p className="expenseDifference"><span>{effect}</span>{change!==0&&<b><bdi dir="ltr">{fmt(Math.abs(change))}</bdi> د.ع</b>}</p>
   {zeroWarning&&<p className="installExpenseWarning">{proposal>0?'سيُغلق الملف دون اعتماد مصاريف التقرير. ':''}{paid>0?'سيُعاد كامل المدفوع إلى قاصة من دفعه.':''}</p>}
   {change>0&&<p className="installExpenseWarning">يُسجّل الصرف حتى إذا أصبح رصيد القاصة سالبًا.</p>}
  </div>}
  {error&&<p className="workflowError" role="alert">{error}</p>}
  <button className="workflowPrimary" disabled={busy||stale}><AppIcon name="check" size={20}/>{busy?'جاري الاعتماد…':'اعتماد المصاريف وإغلاق الملف'}</button>
 </form>;
}
