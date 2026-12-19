'use client';
import AppIcon from './app-icons';
import PhoneActions from './phone-actions';
import {installationProgress} from './installation-progress.mjs';
import './installation-handoff.css';

const timeFormat=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'});
export function installationReviewer(job){
 return job.reviewerIsAdminTeam?'الإدارة':job.responsibleName||job.creatorName||'الإدارة';
}
function nextStep(job,progress,field){
 const review=job.installationReview;
 const reviewer=installationReviewer(job);
 const engineer=job.installerName||'المهندس';
 if(progress.step==='closed')return review?.status==='approved'&&review.actorName?'اعتمد '+review.actorName+' المصاريف وأغلق الملف.':'اكتملت مراجعة الملف وأُغلق.';
 if(progress.step==='dispatch'){
  if(!job.installerId)return 'بعد تجهيز المواد، يراجع المسؤول المصاريف ويغلق الملف مباشرة لعدم إسناده إلى مهندس.';
  return field?'ابدأ التنصيب بعد تأكيد المخزن تجهيز المواد.':'يؤكّد المخزن تجهيز المواد أولاً، ثم يبدأ المهندس التنصيب.';
 }
 if(progress.step==='review'){
  if(progress.canApprove){
   if(review?.status==='reopened')return 'أُعيد فتح الملف. راجع المبلغ المدفوع وأدخل الإجمالي النهائي قبل الإغلاق.';
   return progress.report?'راجع تقرير المهندس واعتمد مصاريف التنصيب لإغلاق الملف.':
    'اكتمل التجهيز. أدخل مصاريف التنصيب واعتمدها لإغلاق الملف.';
  }
  return (progress.report?'أُرسل التقرير إلى ':'أُحيل الملف إلى ')+reviewer+' لمراجعة المصاريف والإغلاق.';
 }
 if(progress.returned)return field?'صحّح التقرير وأعد إرساله إلى '+reviewer+'.':'يصحّح '+engineer+' التقرير ويعيد إرساله إلى '+reviewer+'.';
 if(job.installationStatus==='in_progress')return field?'أكمل الفحص وسجّل مصاريف المهمة في تقرير الإنجاز.':'تظهر مراجعة المصاريف بعد إرسال '+engineer+' تقرير الإنجاز.';
 return field?'اكتمل التجهيز. ابدأ التنصيب عند وصولك إلى الموقع.':'يبدأ '+engineer+' التنصيب، ثم يرسل تقريره بالمصاريف للمراجعة.';
}

export default function InstallationHandoff({job,field=false}){
 const engineer=job.installerName||'مهندس التنصيب';
 const manager=job.responsibleName||job.creatorName||'غير مسند';
 const review=job.installationReview;
 const managerPhone=job.responsibleId?job.responsiblePhone:job.creatorPhone;
 const progress=installationProgress(job);
 const {step,position,stages,returned}=progress;
 return <section className="installationHandoff" aria-label="متابعة الوصل بين المهندس والمسؤول" data-handoff-state={returned?'returned':step}>
  <ol className="workflowSteps" aria-label="مراحل التنصيب">{stages.map(([key,label],i)=>{
   const complete=position>i||step==='closed';
   return <li key={key} className={complete?'reached':''} aria-current={key===step?'step':undefined}>
    <span>{complete?<AppIcon name="check" size={18}/>:i+1}</span><small>{label}</small>
   </li>;
  })}</ol>
  <div className="installationNextStep">
   <strong>{nextStep(job,progress,field)}</strong>
   {returned&&review.notes&&<p><b>سبب الإعادة</b> {review.notes}</p>}
   {review?.at&&<small><time dateTime={review.at}>{timeFormat.format(new Date(review.at))}</time>
    {returned&&review.actorName&&' · أعاده '+review.actorName}</small>}
  </div>
  <dl className="installationParties">
   <div><dt><AppIcon name="tools" size={16}/>مهندس التنصيب</dt><dd>{job.installerName||'غير مسند'}</dd></div>
   <div><dt><AppIcon name="user" size={16}/>المستخدم المسؤول</dt><dd>{manager}</dd></div>
  </dl>
  {managerPhone&&<div className="installationHandoffContact jobResponsible"><span>التواصل مع المسؤول</span>
   <PhoneActions phone={managerPhone} label={'بالمسؤول '+manager}/></div>}
  {!field&&job.installerPhone&&<div className="installationHandoffContact"><span>التواصل مع المهندس</span>
   <PhoneActions phone={job.installerPhone} label={'بالمهندس '+engineer}/></div>}
 </section>;
}
