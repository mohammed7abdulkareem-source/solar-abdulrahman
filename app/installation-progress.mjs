import {amountInput} from './customer-utils.mjs';
import {installationPaidExpense,installationExpenseDifference} from './expense-review.mjs';

// A report proposes a cost. Only a successful office close records money.
// Jobs without a field assignment can go straight from dispatch to review.
export function installationProgress(job){
 const status=job.installationStatus;
 const closed=status==='closed';
 const dispatched=job.warehouseStatus==='ready';
 const returned=status==='in_progress'&&job.installationReview?.status==='returned';
 const report=Boolean(job.installationReport?.submittedAt);
 const field=Boolean(job.installerId||report||job.installationStartedAt);
 const readyForReview=status==='completed'||!job.installerId;
 const step=closed?'closed':!dispatched?'dispatch':readyForReview?'review':'field';
 const canApprove=step==='review'&&job.canCloseFile===true&&job.canManage===true;
 const stages=[['dispatch','التجهيز'],...(field?[['field',returned?'التصحيح':'التنصيب']]:[]),['review','المصاريف'],['closed','الإغلاق']];
 const label=closed?'ملف مغلق':!dispatched?'بانتظار التجهيز':
  returned?'تصحيح التقرير':readyForReview?(report?'مراجعة التقرير':'مراجعة الملف'):
  status==='in_progress'?'قيد التنفيذ':'جاهز للتنصيب';
 return {step,stages,position:stages.findIndex(([key])=>key===step),label,returned,report,canApprove};
}

export function installationApproval(job,raw,financials){
 const value=amountInput(raw);
 const amount=Number(value);
 const paid=installationPaidExpense(job);
 const proposal=job.installationReport?.submittedAt?Number(job.installationReport.expenseTotal??0):null;
 const valid=value!==''&&Number.isFinite(amount)&&amount>=0&&amount<=1e9;
 const change=valid?Math.round(installationExpenseDifference(job,value)*100)/100:null;
 // The existing net can already include an earlier payout on a reopened job.
 // Recalculate the preview from the amount before installation expenses.
 const net=valid&&Number.isFinite(financials?.beforeInstallation)?financials.beforeInstallation-amount:null;
 return {amount,valid,paid,proposal,change,net};
}
