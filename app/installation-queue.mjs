import {normalizeSearch} from './party-search-utils.mjs';
import {installationProgress} from './installation-progress.mjs';
import {hasInstallationAppointment,installationFlexibleTask,installationMatchesStatus} from './installation-utils.mjs';

const dayFormat=new Intl.DateTimeFormat('ar-IQ',{weekday:'long',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Baghdad'});
export const dayLabel=day=>dayFormat.format(new Date(day+'T12:00:00Z'));
export const queuePageSize=12;
export const emptyFilters={engineer:'',stage:'',day:''};

export function installationSearch(query){
 const words=normalizeSearch(query).split(/\s+/).filter(Boolean);
 if(!words.length)return ()=>true;
 return job=>{
  const receipt=String(job.receiptNo??job.receipt_no??'');
  const fields=normalizeSearch([job.party,job.customerPhone,job.customerAddress,job.installerName,
   job.responsibleName,job.creatorName,job.warehouseName,job.installDate,receipt,job.id,
   ...(job.items||[]).flatMap(item=>[item.name,item.brand])].join(' '));
  const phone=normalizeSearch(job.customerPhone).replace(/\D/g,'');
  return words.every(word=>{
   if(/^#\d+$/.test(word))return receipt===word.slice(1);
   if(fields.includes(word))return true;
   const fragment=word.replace(/[.()+-]/g,'');
   return /^\d+$/.test(fragment)&&phone.includes(fragment);
  });
 };
}

export function matchesInstallationFilters(job,filters,today){
 const {engineer,day,stage}=filters;
 if(engineer&&String(job.installerId||'none')!==engineer)return false;
 if(day&&(!hasInstallationAppointment(job)||job.installDate!==day))return false;
 switch(stage){
 case 'expenses': return installationProgress(job).canApprove;
 case 'today': case 'pending': case 'in_progress': case 'completed':
  return installationMatchesStatus(job,stage,today);
 case 'ready': return job.warehouseStatus==='ready';
 case 'waiting': return job.warehouseStatus!=='ready';
 case 'returned': return job.installationStatus==='in_progress'&&job.installationReview?.status==='returned';
 case 'overdue': return hasInstallationAppointment(job)&&installationFlexibleTask(job,today);
 case 'upcoming': return job.installationStatus==='pending'&&hasInstallationAppointment(job)&&job.installDate>today;
 case 'flexible': return !hasInstallationAppointment(job);
 default: return true;
 }
}

export function appointmentLabel(job,today){
 if(!hasInstallationAppointment(job))return 'بدون موعد محدد';
 const date=dayLabel(job.installDate);
 const when=job.installDate===today?'اليوم':installationFlexibleTask(job,today)?'مرحّل من '+date:date;
 return when+' · '+job.installTime.slice(0,5);
}

// Use the same lifecycle as the receipt. An unassigned dispatch can reach
// the review desk without an engineer ever marking a report complete.
export function installationBuckets(jobs){
 const groups={active:[],review:[],closed:[],all:jobs};
 for(const job of jobs){
  const {step}=installationProgress(job);
  groups[step==='dispatch'||step==='field'?'active':step].push(job);
 }
 return groups;
}
