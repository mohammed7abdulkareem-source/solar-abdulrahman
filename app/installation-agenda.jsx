'use client';
import {useEffect,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {installationReviewer} from './installation-handoff';
import {installationProgress} from './installation-progress.mjs';
import InstallationCalendar from './installation-calendar';
import PhoneActions from './phone-actions';
import MoneyInput from './money-input';
import {amountInput} from './customer-utils.mjs';
import {dayLabel,installationSearch,appointmentLabel,queuePageSize} from './installation-queue.mjs';
import './installation-field.css';
import {receiptNumber} from './supplier-utils.mjs';
import {hasInstallationAppointment,installationDailyTask,installationLocalDay} from './installation-utils.mjs';

const filters=[
 ['today','اليوم','أعمال اليوم'],['in_progress','التنفيذ','قيد التنفيذ'],['upcoming','القادمة','المواعيد القادمة'],
 ['completed','المراجعة','بانتظار المراجعة'],['archive','الأرشيف','المهام المغلقة'],['all','الكل','كل المهام']
];
const timestamp=new Intl.DateTimeFormat('ar-IQ',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Baghdad'});
const fmt=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:2});
const blankDraft={checks:{materials:false,tested:false,handover:false},notes:'',expenses:[]};
function previousDraft(job){
 const report=job.installationReport;
 if(job.installationReview?.status!=='returned'||!report?.submittedAt)return blankDraft;
 return {checks:{...blankDraft.checks,...report.checks},notes:report.notes||'',
  expenses:(report.expenses||[]).map(row=>({description:row.description||'',amount:String(row.amount??'')}))};
}
function matches(job,filter,today){
 const status=job.installationStatus;
 if(filter==='today')return status==='in_progress'||installationDailyTask(job,today);
 if(filter==='upcoming')return status==='pending'&&hasInstallationAppointment(job)&&job.installDate>today;
 if(filter==='archive')return status==='closed';
 return filter==='all'||filter===status;
}
function queueOrder(a,b){
 const rank=job=>({in_progress:0,pending:1,completed:2,closed:3})[job.installationStatus]??4;
 const phase=rank(a)-rank(b);
 if(phase)return phase;
 if(rank(a)>=2)return String(b.installationClosedAt||b.installationCompletedAt||'').localeCompare(String(a.installationClosedAt||a.installationCompletedAt||''))||Number(b.id)-Number(a.id);
 const appointment=job=>hasInstallationAppointment(job)?job.installDate+' '+job.installTime:'9999';
 return appointment(a).localeCompare(appointment(b))||Number(a.id)-Number(b.id);
}
export default function InstallerAgenda({jobs,installerId,selectedJob,loading,busy,error,message,onRefresh,onChange,onBack}){
 const [filter,setFilter]=useState('today'),[query,setQuery]=useState(''),[focusedId,setFocusedId]=useState(selectedJob?.id||'');
 const [calendar,setCalendar]=useState(false),[reportId,setReportId]=useState(''),[drafts,setDrafts]=useState({});
 const [limit,setLimit]=useState(queuePageSize);
 const today=installationLocalDay(Date.now()),own=jobs.filter(job=>String(job.installerId)===String(installerId));
 const term=query.trim(),matchesSearch=installationSearch(query);
 useEffect(()=>{if(selectedJob?.id){setFocusedId(selectedJob.id);setQuery('');setCalendar(false);setReportId('');}},[selectedJob]);
 const focused=focusedId?own.find(job=>String(job.id)===String(focusedId)):null;
 const activeFilter=focused?.installationStatus==='completed'?'completed':focused?.installationStatus==='closed'?'archive':focusedId||term?'all':filter;
 function selectFilter(value){setLimit(queuePageSize);setFilter(value);setFocusedId('');setQuery('');setCalendar(false);setReportId('');}
 const visible=own.filter(job=>{
  if(focusedId)return String(job.id)===String(focusedId);
  return matches(job,activeFilter,today)&&matchesSearch(job);
 }).sort(queueOrder);
 function draftKey(job){return job.id+':'+job.installationRevision;}
 async function act(job,action,payload){
  const ok=await onChange(job,action,payload);
  if(ok&&action==='start'){setReportId(String(job.id));setFocusedId(String(job.id));setQuery('');setCalendar(false);}
  if(ok&&action==='complete'){
   setReportId('');setFocusedId(String(job.id));setQuery('');setCalendar(false);
   setDrafts(previous=>{const next={...previous};delete next[draftKey(job)];return next;});
  }
  return ok;
 }
 const resultLabel=focusedId?'المهمة المحددة':term?'نتائج البحث':filters.find(([key])=>key===filter)[2];
 return <section className="fieldAgenda" dir="rtl" data-installer-workspace="">
  <header className="fieldHeading">
   {onBack&&<button type="button" className="fieldLight fieldBack" aria-label="الرجوع إلى الشاشة السابقة" onClick={onBack}><AppIcon name="arrow" size={22}/></button>}
   <div><h2>مهامي الميدانية</h2><p>{dayLabel(today)}</p></div>
   <button type="button" className="fieldLight" onClick={onRefresh} disabled={loading||busy} aria-label="تحديث المهام"><AppIcon name="refresh" size={18}/><span>تحديث</span></button>
  </header>
  <nav className="fieldFilters" aria-label="تصفية مهامي">
   {filters.map(([key,label,title])=>{
    const count=loading?'…':own.filter(job=>matches(job,key,today)).length;
    return <button type="button" key={key} data-agenda-filter={key} aria-label={title+' '+count}
      aria-pressed={!calendar&&activeFilter===key} onClick={()=>selectFilter(key)}>
     {label}<b>{count}</b>
    </button>;
   })}
  </nav>
  <div className="fieldSearch">
   <input type="search" aria-label="بحث بالتنصيبات" value={query} placeholder="الاسم، الهاتف أو الوصل"
    onChange={e=>{setFocusedId('');setQuery(e.target.value);setLimit(queuePageSize);setCalendar(false);setReportId('');}}/>
   <button type="button" className="fieldLight" aria-label="جدول مواعيدي" aria-expanded={calendar} onClick={()=>setCalendar(value=>!value)}>
    <AppIcon name={calendar?'close':'calendar'} size={18}/>{calendar?'المهام':'مواعيدي'}
   </button>
  </div>
  {error&&<div role="alert" className="fieldError">{error}</div>}
  {message&&<div role="status" className="fieldSuccess">{message}</div>}
  {calendar?<InstallationCalendar personalInstallerId={installerId} onOpenJob={job=>{
    setFocusedId(String(job.id));setQuery('');setCalendar(false);setReportId('');
   }}/>:<>
   <div className="fieldResult">
    <h3>{resultLabel}</h3>
    {focusedId?<button type="button" className="fieldLight" onClick={()=>selectFilter('all')}>العودة لكل المهام</button>:
     <span aria-live="polite">{loading?'جارٍ التحميل…':visible.length+' مهمة'}</span>}
   </div>
   {loading&&!own.length?<p className="fieldEmpty" role="status">جارٍ تحميل المهام…</p>:
    !visible.length?<div className="fieldEmpty">
     <p>{focusedId?'المهمة غير متاحة':term?'لم نعثر على مهمة مطابقة':'لا توجد مهام ضمن هذا الاختيار'}</p>
     {(activeFilter!=='all'||focusedId||term)&&<button type="button" className="fieldLight" onClick={()=>selectFilter('all')}>عرض كل المهام</button>}
    </div>:
    <div className="fieldList">{visible.slice(0,limit).map(job=><FieldJob key={job.id+':'+job.installationStatus} job={job} today={today} busy={busy} onChange={act}
      reportOpen={reportId===String(job.id)} toggleReport={()=>setReportId(reportId===String(job.id)?'':String(job.id))}
      draft={drafts[draftKey(job)]||previousDraft(job)} setDraft={draft=>setDrafts(previous=>({...previous,[draftKey(job)]:draft}))}/>)}</div>}
   {visible.length>limit&&<button type="button" className="fieldLight" onClick={()=>setLimit(n=>n+queuePageSize)}>
    عرض المزيد · {fmt(limit)} من {fmt(visible.length)}
   </button>}
  </>}
 </section>;
}

function FieldJob({job,today,busy,onChange,reportOpen,toggleReport,draft,setDraft}){
 const [expanded,setExpanded]=useState(false);
 const status=job.installationStatus,progress=installationProgress(job);
 const step=progress.returned?'returned':progress.step;
 const reviewer=installationReviewer(job),review=job.installationReview;
 const finished=status==='completed'||status==='closed';
 const editing=status==='in_progress'&&reportOpen;
 const showDetails=expanded&&!editing;
 const manager=job.responsibleName||job.creatorName||'الإدارة';
 const reference=receiptNumber(job);
 return <article className="workflowJob fieldTask" data-step={step} aria-label={'تنصيب '+(job.party||'منظومة')+' رقم '+reference} data-job-id={job.id} data-job-status={status}>
  <header>
   <span className="fieldState">{progress.label}</span>
   <span>ملف <bdi dir="ltr">#{reference}</bdi></span>
  </header>
  <h3>{job.party||'عميل منظومة'}</h3>
  <div className="fieldFact"><AppIcon name="calendar" size={18}/><bdi>{appointmentLabel(job,today)}</bdi></div>
  <div className="fieldFact"><AppIcon name="home" size={18}/><span>{job.customerAddress||'لم يُسجّل عنوان'}</span></div>
  <section className="fieldRoute" aria-label="متابعة الوصل بين المهندس والمسؤول" data-handoff-state={step}>
   <div className="fieldFact">
    <AppIcon name="users" size={18}/>
    <span>المهندس {job.installerName||'غير محدد'} · المسؤول {manager}</span>
   </div>
   {progress.returned&&review.notes&&<p className="fieldReason"><strong>سبب إعادة التقرير</strong>{review.notes}</p>}
   {step==='review'&&<p>{review?.status==='reopened'?'أُعيد فتح الملف للمراجعة':progress.report?'التقرير بانتظار اعتماد '+reviewer:'الملف قيد المراجعة'}</p>}
   {step==='closed'&&review?.actorName&&<p>أغلق الملف {review.actorName}</p>}
  </section>
  <div className="fieldActions">
   {!editing&&<button type="button" className="fieldLight" aria-expanded={showDetails} onClick={()=>setExpanded(value=>!value)}>
    <AppIcon name={showDetails?'close':'package'} size={18}/>
    {showDetails?'إخفاء التفاصيل':finished&&progress.report?'عرض التقرير والتفاصيل':'المواد والتواصل'}
   </button>}
   {status==='pending'&&<button type="button" className="fieldMain" disabled={busy||job.warehouseStatus!=='ready'} onClick={()=>onChange(job,'start')}>
    {job.warehouseStatus==='ready'?'بدء التنصيب':'بانتظار تجهيز المخزن'}
   </button>}
   {status==='in_progress'&&<button type="button" className={editing?'fieldLight':'fieldMain'} aria-expanded={editing}
     onClick={()=>{setExpanded(false);toggleReport();}}>
    {editing?'إخفاء تقرير الإنجاز':progress.returned?'تصحيح تقرير الإنجاز':'تقرير الإنجاز'}
   </button>}
  </div>
  {editing&&<CompletionReport reviewer={reviewer} busy={busy} draft={draft} setDraft={setDraft} onSubmit={payload=>onChange(job,'complete',payload)}/>}
  {showDetails&&<FieldDetails job={job} manager={manager}/>}
 </article>;
}

function FieldDetails({job,manager}){
 const managerPhone=job.responsibleId?job.responsiblePhone:job.creatorPhone;
 const report=job.installationReport||{},items=job.items||[],review=job.installationReview;
 const history=[['installationStartedAt','بدء العمل'],['installationCompletedAt','إرسال التقرير'],['installationClosedAt','إغلاق الملف']].filter(([key])=>job[key]);
 return <div className="fieldDetails">
  {report.submittedAt&&<section>
   <h4>تقرير الإنجاز المرسل</h4>
   <p>{report.notes}</p>
   {(report.expenses||[]).map((row,i)=><div key={i} className="fieldPair"><span>{row.description}</span><b>{fmt(row.amount)} د.ع</b></div>)}
   <div className="fieldPair fieldTotal"><span>إجمالي مصاريف التقرير</span><b>{fmt(report.expenseTotal)} د.ع</b></div>
  </section>}
  <section>
   <h4>التواصل</h4>
   <div className="fieldPair"><span>الزبون</span>{job.customerPhone?<PhoneActions phone={job.customerPhone} label={'بالزبون '+(job.party||'')}/>:<span>الرقم غير متوفر</span>}</div>
   {managerPhone&&<div className="fieldPair"><span>المسؤول</span><PhoneActions phone={managerPhone} label={'بالمسؤول '+manager}/></div>}
  </section>
  <section>
   <h4>مواد المنظومة</h4>
   <p className="fieldFact"><AppIcon name="warehouse" size={18}/>{job.warehouseName||'مخزن غير محدد'} · {job.warehouseStatus==='ready'?'تم التجهيز':'بانتظار التجهيز'}</p>
   {items.length>0?<ul>{items.map((item,i)=><li key={item.id||i} className="fieldPair">
    <span><bdi>{item.name}</bdi>{item.brand&&<small>{item.brand}</small>}</span><b>× <bdi>{item.qty}</bdi></b>
   </li>)}</ul>:<p>لا توجد مواد مسجلة</p>}
  </section>
  {(history.length>0||review?.at)&&<section>
   <h4>سجل المهمة</h4>
   {history.map(([key,label])=><div key={key} className="fieldPair"><span>{label}</span><time dateTime={job[key]}>{timestamp.format(new Date(job[key]))}</time></div>)}
   {review?.at&&review.status==='returned'&&<div className="fieldPair"><span>إعادة التقرير {review.actorName&&'من '+review.actorName}</span><time dateTime={review.at}>{timestamp.format(new Date(review.at))}</time></div>}
  </section>}
 </div>;
}
function CompletionReport({busy,draft,setDraft,onSubmit,reviewer}){
 const {checks,notes,expenses}=draft;
 const [error,setError]=useState('');
 const form=useRef(null);
 useEffect(()=>{form.current?.scrollIntoView({block:'start'});},[]);
 const count=Object.values(checks).filter(Boolean).length;
 const total=expenses.reduce((s,e)=>s+Math.round((Number(amountInput(e.amount))||0)*100),0)/100;
 const submit=async e=>{
  e.preventDefault();
  setError('');
  if(busy)return;
  if(!Object.values(checks).every(Boolean)||!notes.trim())return setError('أكمل الفحص واكتب ملخص التنفيذ.');
  const actual=[];
  for(const row of expenses){
   const amount=Number(amountInput(row.amount));
   if(!Number.isFinite(amount)||amount<=0||amount>1e9)return setError('أدخل مبلغًا أكبر من صفر لكل مصروف أو احذف السطر غير المطلوب.');
   actual.push({description:row.description.trim()||'مصروف',amount});
  }
  if(!confirm('تأكيد انتهاء التنصيب وإرسال التقرير إلى '+reviewer+'؟\nإجمالي المصاريف المقترحة '+fmt(total)+' د.ع'))return;
  await onSubmit({checks,notes:notes.trim(),expenses:actual});
 };
 return <form ref={form} className="completionForm fieldReport" aria-label="تقرير إنجاز التنصيب" onSubmit={submit}>
  <fieldset disabled={busy}>
   <legend><b>1</b>فحص وتسليم المنظومة</legend>
   <div className="fieldPair fieldProgress">
    <progress aria-label="تقدّم فحص المنظومة" max={3} value={count}/>
    <span aria-live="polite">{count} من 3</span>
   </div>
   {[
    ['materials','تمت مطابقة وتركيب المواد'],
    ['tested','تم فحص التشغيل والسلامة'],
    ['handover','تم شرح التشغيل وتسليم المنظومة للزبون']
   ].map(([key,label])=><label className="fieldCheck" key={key}>
    <input type="checkbox" checked={checks[key]} onChange={e=>setDraft({...draft,checks:{...checks,[key]:e.target.checked}})}/>
    <span>{label}</span>
   </label>)}
   <label className="fieldNote">ملخص التنفيذ والملاحظات
    <textarea required maxLength={4000} value={notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="اكتب الأعمال المنجزة ونتيجة الفحص…"/>
   </label>
  </fieldset>
  <fieldset disabled={busy}>
   <legend><b>2</b>مصاريف المهمة</legend>
   <p>أضف المصاريف إن وجدت. تُصرف عند اعتماد المسؤول وإغلاق الملف.</p>
   {expenses.map((x,i)=><div className="fieldExpense" key={i}>
    <label>بيان المصروف {i+1}
     <input aria-label={'بيان المصروف '+(i+1)} maxLength={500} placeholder="بيان المصروف (اختياري)" value={x.description} onChange={e=>setDraft({...draft,expenses:expenses.map((v,k)=>k===i?{...v,description:e.target.value}:v)})}/>
    </label>
    <label>المبلغ · د.ع
     <MoneyInput aria-label={'مبلغ المصروف '+(i+1)} placeholder="0" value={x.amount} onChange={amount=>setDraft({...draft,expenses:expenses.map((v,k)=>k===i?{...v,amount}:v)})}/>
    </label>
    <button type="button" className="fieldRemove" aria-label={'حذف المصروف '+(i+1)} onClick={()=>setDraft({...draft,expenses:expenses.filter((_,k)=>k!==i)})}>
     <AppIcon name="trash" size={18}/>حذف
    </button>
   </div>)}
   <button type="button" className="fieldLight" disabled={expenses.length>=50} onClick={()=>setDraft({...draft,expenses:[...expenses,{description:'',amount:''}]})}>
    <AppIcon name="add" size={18}/>إضافة مصروف
   </button>
   <div className="fieldPair fieldTotal"><span>إجمالي مصاريف التقرير</span><b>{fmt(total)} د.ع</b></div>
  </fieldset>
  <fieldset disabled={busy}>
   <legend><b>3</b>إرسال التقرير للمراجعة</legend>
   <p>يُرسل التقرير إلى <strong>{reviewer}</strong></p>
   {error&&<p role="alert" className="fieldError">{error}</p>}
   <button className="fieldMain" type="submit">{busy?'جارٍ الإرسال…':'إكمال التنصيب وإرسال التقرير'}</button>
  </fieldset>
 </form>;
}
