'use client';
import {useEffect,useRef,useState} from 'react';
import dynamic from 'next/dynamic';
import AppIcon from './app-icons';
import {useWarehouseInventory} from './warehouse-data';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import MovementCriteriaReport from './movement-criteria-report';
import './stock-movements.css';
import './material-movement.css';
import './movement-report-workspace.css';
import './movement-ledger-layout.css';

const MaterialMovementLedger=dynamic(()=>import('./material-movement-ledger'),{loading:()=><p role="status">جاري فتح كشف الحركة…</p>});
const reports=[
 {id:'ledger',title:'حركة مادة محددة',icon:'package',description:'الداخل والخارج، الحجز والرصيد بعد كل حركة.'},
 {id:'customer',title:'مادة وعميل',icon:'customers',description:'حدّد المادة والعميل لمراجعة الكميات والوصولات.'},
 {id:'materials',title:'جميع الحركات',icon:'exchange',description:'ابحث بالوصل أو الطرف وصفِّ النتائج حسب المخزن والفترة.'}
];

function SelectedReport({report,profile,a4,onOpenMaterial}){
 const inventory=useWarehouseInventory({aggregate:true});
 if(report.id==='ledger')return <MaterialMovementLedger initial={report.initial} profile={profile} inventory={inventory} a4={a4}/>;
 return <MovementCriteriaReport onOpenMaterial={onOpenMaterial} mode={report.id} inventory={inventory} a4={a4}/>;
}
function MovementWorkspace({profile,a4,initialSelection}){
 const [report,setReport]=useState(()=>initialSelection?.productId?{...reports[0],initial:initialSelection}:null);
 const heading=useRef(null),previousMode=useRef(null);
 useEffect(()=>{
  if(report)heading.current?.focus();
  else if(previousMode.current)document.querySelector('[data-movement-mode="'+previousMode.current+'"]')?.focus();
 },[report]);
 function open(choice){previousMode.current=choice.id;setReport(choice);}
 function openMaterial(productId,{warehouseId,from,to}={}){
  open({...reports[0],initial:{productId:String(productId),warehouseId:String(warehouseId||''),from:from||'',to:to||''}});
  window.scrollTo({top:0,behavior:'instant'});
 }

 return <section className="movementWorkspace movementReportWorkspace" data-active-movement-mode={report?.id||'chooser'}>
  <header className="workspaceHead movementReportHeader">
   {!report&&<span className="movementHeaderGlyph"><AppIcon name="exchange" size={26}/></span>}<div><h1 ref={heading} tabIndex={-1}>{report?.title||'حركة المواد'}</h1>{!report&&<p>تتبّع رصيد مادة أو راجع حركة المخازن خلال فترة محددة.</p>}</div>
   {report&&<button type="button" className="movementReportBack" onClick={()=>setReport(null)}><AppIcon name="arrow" size={17}/>تغيير نوع الكشف</button>}
  </header>
  {report?<SelectedReport onOpenMaterial={openMaterial} key={report.id} report={report} profile={profile} a4={a4}/>:<div className="movementReportChoices" aria-label="نوع كشف الحركة">
   {reports.map(choice=><button key={choice.id} type="button" className="movementReportChoice" aria-label={choice.title} data-movement-mode={choice.id} onClick={()=>open(choice)}>
    <span className="movementChoiceIcon"><AppIcon name={choice.icon} size={23}/></span>
    <span className="movementChoiceText"><strong>{choice.title}</strong><small>{choice.description}</small></span><AppIcon name="chevron" size={19}/>
   </button>)}
  </div>}
 </section>;
}
export default function StockMovements({profile,a4,initialSelection}){
 return <MovementWorkspace initialSelection={initialSelection} key={salesAuthorizationKey(profile)} profile={profile} a4={a4}/>;
}
