'use client';
import AppIcon from './app-icons';
import {installationProgress} from './installation-progress.mjs';
import './installation-handoff.css';

const timeFormat=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'});
export function installationReviewer(job){
 return job.reviewerIsAdminTeam?'الإدارة':job.responsibleName||job.creatorName||'الإدارة';
}
function nextStep(job,progress){
 const review=job.installationReview;
 const reviewer=installationReviewer(job);
 const engineer=job.installerName||'المهندس';
 if(progress.step==='closed')return review?.status==='approved'&&review.actorName?'اعتمد '+review.actorName+' المصاريف وأغلق الملف.':'اكتملت مراجعة الملف وأُغلق.';
 if(progress.step==='dispatch'){
  if(!job.installerId)return 'بعد تجهيز المواد، يراجع المسؤول المصاريف ويغلق الملف مباشرة لعدم إسناده إلى مهندس.';
  return 'بعد تجهيز المواد يبدأ '+engineer+' التنصيب.';
 }
 if(progress.step==='review'){
  if(progress.canApprove){
   if(review?.status==='reopened')return 'أُعيد فتح الملف. راجع المبلغ المدفوع وأدخل الإجمالي النهائي قبل الإغلاق.';
   return progress.report?'راجع تقرير المهندس واعتمد مصاريف التنصيب لإغلاق الملف.':
    'اكتمل التجهيز. أدخل مصاريف التنصيب واعتمدها لإغلاق الملف.';
  }
  return (progress.report?'أُرسل التقرير إلى ':'أُحيل الملف إلى ')+reviewer+' لمراجعة المصاريف والإغلاق.';
 }
 if(progress.returned)return 'يصحّح '+engineer+' التقرير ويعيد إرساله إلى '+reviewer+'.';
 if(job.installationStatus==='in_progress')return 'تظهر مراجعة المصاريف بعد إرسال '+engineer+' تقرير الإنجاز.';
 return 'يبدأ '+engineer+' التنصيب، ثم يرسل تقريره بالمصاريف للمراجعة.';
}

export default function InstallationHandoff({job}){
 const review=job.installationReview;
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
   <strong>{nextStep(job,progress)}</strong>
   {returned&&review.notes&&<p><b>سبب الإعادة</b> {review.notes}</p>}
   {review?.at&&<small><time dateTime={review.at}>{timeFormat.format(new Date(review.at))}</time>
    {returned&&review.actorName&&' · أعاده '+review.actorName}</small>}
  </div>
 </section>;
}
