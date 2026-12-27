'use client';
import dynamic from 'next/dynamic';

const InstallationCalendar=dynamic(()=>import('./installation-calendar'),{
 loading:()=> <div role="status">جارٍ تحميل المواعيد…</div>
});

// Both creation and amendment use the same appointment fields. The calendar
// keeps verifying an existing booking even while its weekly list is closed.
export default function SystemAppointment({enabled,onEnabled,installerId,disabled=false,date,time,onDate,onTime,onPick,onAvailability,invoiceId}){
 const editing=invoiceId!=null;
 return <div className="systemAppointment">
  <label className="saleOption">
   <input aria-label={editing?'تحديد موعد تعديل التنصيب':'تحديد موعد التنصيب'}
    disabled={disabled} type="checkbox" checked={enabled} onChange={e=>{
     onEnabled(e.target.checked);
     onAvailability(null);
     if(!e.target.checked){onDate('');onTime('');}
    }}/>
   <span>تحديد موعد التنصيب</span>
   {!enabled&&<small>اختياري</small>}
  </label>
  {enabled?<><div className="appointmentFields">
   <label>يوم التنصيب
    <input aria-label={editing?'تاريخ تعديل التنصيب':'يوم التنصيب'} required disabled={disabled}
     type="date" value={date} onChange={e=>onDate(e.target.value)}/>
   </label>
   <label>الساعة
    <input aria-label={editing?'ساعة تعديل التنصيب':'ساعة التنصيب'} required disabled={disabled}
     type="time" value={time} onChange={e=>onTime(e.target.value)}/>
   </label>
  </div>
  {!disabled&&<InstallationCalendar date={date} selectedInstallerId={installerId} selectedTime={time}
   excludeInvoiceId={invoiceId} onAvailability={onAvailability} onPick={onPick}/>}</>
   :<small>دون موعد، تظهر المهمة يوميًا للمهندس حتى إنجازها.</small>}
 </div>;
}
