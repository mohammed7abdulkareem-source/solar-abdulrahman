'use client';
import {useMemo,useState} from 'react';
import ReportActions from './report-actions';
import {userActivityDocument} from './user-activity-document.mjs';

export default function UserActivityReport({data,a4}){
 // Keep the chosen export mode on background refresh. New data regenerates
 // the HTML below, and ReportActions only uses a PDF matching that HTML.
 const scope=JSON.stringify([data?.user?.id,data?.user?.userType,data?.from,data?.to]);
 return <ActivityExport key={scope} data={data} a4={a4}/>;
}

function ActivityExport({data,a4}){
 const [detailed,setDetailed]=useState(false);
 const report=useMemo(()=>{
  const doc=userActivityDocument(data,{detailed});
  return doc?{filename:doc.filename,html:a4(doc.title,doc.body,'',doc.subtitle)}:null;
 },[data,a4,detailed]);
 if(!report)return null;
 return <section className="activityCard" aria-label="تقرير نشاط المستخدم">
  <h3>تقرير نشاط المستخدم</h3>
  <div className="activityExportModes" role="group" aria-label="نوع تقرير النشاط">
   <button type="button" aria-pressed={!detailed} onClick={()=>setDetailed(false)}>ملخّص</button>
   <button type="button" aria-pressed={detailed} onClick={()=>setDetailed(true)}>تفصيلي</button>
  </div>
  <p aria-live="polite">{detailed?'يشمل الملخّص والفواتير وقيود الأرباح والقاصة'+(data.priceChanges?.length?' وتعديلات الأسعار':'')+' خلال الفترة.':'يعرض المجاميع والأرصدة والرسوم البيانية للفترة المختارة.'}</p>
  <ReportActions key={String(detailed)} enabled html={report.html} filename={report.filename}/>
  <style jsx>{`
   .activityExportModes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;padding:4px;margin:12px 0 8px;background:#edf3f4;border-radius:12px}
   .activityExportModes button{border:0;border-radius:9px;color:#345761;background:transparent;min-height:44px;box-shadow:none;font-weight:700}
   .activityExportModes button[aria-pressed=true]{background:#096c62;color:white}
   p{font-size:.9rem;color:var(--activity-sub,#435f69);line-height:1.7;margin-bottom:10px}
  `}</style>
 </section>;
}
