'use client';
import {useState} from 'react';
import {a4} from './document-template.mjs';
import ReportActions from './report-actions';
import {receiptNumber,supplierDocument} from './supplier-utils.mjs';

export function PurchaseExport({row}){
 const doc=supplierDocument(row);
 return <SavedInvoiceExport loading={row.inboundReceipt?.status==='loading'} html={a4(doc.title,doc.body,doc.total,doc.subtitle)} name={'وصل-'+receiptNumber(row)}/>;
}
export function SavedInvoiceExport({html,name,loading=false}){const [open,setOpen]=useState(false);return <div className="savedInvoiceExport"><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>{open?'إخفاء خيارات التصدير':'معاينة وحفظ ومشاركة'}</button>{open&&<ReportActions enabled={!loading} disabledNotice="جاري تحميل حالة استلام المخزن…" html={html} filename={name}/>}</div>;}
