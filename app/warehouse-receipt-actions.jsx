'use client';
import {useEffect,useId,useRef,useState} from 'react';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {warehouseReceiptDocument} from './warehouse-receipt-document.mjs';

export default function WarehouseReceiptActions({row,transfer=false,a4}){
 const [open,setOpen]=useState(false),panelId=useId(),panel=useRef(null);
 const title=transfer?(row.status==='pending'?'طلب تجهيز نقل مخزني':'وصل نقل مخزني'):'وصل تجهيز مخزني';
 const filename=title+' #'+(row.receiptNo??row.id);
 useEffect(()=>{
  if(open)panel.current?.scrollIntoView({block:'nearest'});
 },[open]);
 return <section className="warehouseReceiptActions" aria-label={title} ref={panel}>
  <button type="button" className="warehouseReceiptToggle" aria-expanded={open} aria-controls={panelId} onClick={()=>setOpen(value=>!value)}>
   <AppIcon name="printer" size={18}/>معاينة وطباعة ومشاركة<AppIcon name="chevron" size={18}/>
  </button>
  <div id={panelId} hidden={!open}>
   {open&&<ReportActions html={a4(title,warehouseReceiptDocument(row,transfer))} filename={filename}
    enabled shareLabel="مشاركة وإرسال" previewVariant="warehouse"/>}
  </div>
 </section>;
}
