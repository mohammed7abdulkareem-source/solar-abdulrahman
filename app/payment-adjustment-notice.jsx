'use client';
import './payment-adjustment.css';
import {useState} from 'react';
import dynamic from 'next/dynamic';
import {adjustmentStatus,differenceReceipt} from './payment-adjustment.mjs';
import {paymentDifferenceDocument} from './customer-cash-receipt.mjs';

const ReportActions=dynamic(()=>import('./report-actions'));
export default function PaymentAdjustmentNotice({result,a4}){
 const [opened,setOpened]=useState(null);
 if(!result)return null;
 const receipt=differenceReceipt(result),open=receipt&&receipt.id===opened;
 const doc=open&&paymentDifferenceDocument(receipt);
 return <aside className="paNotice">
  <p role="status">{typeof result==='string'?result:adjustmentStatus(result)}</p>
  {receipt&&a4&&<button type="button" className="paBack" aria-expanded={!!open} onClick={()=>setOpened(open?null:receipt.id)}>
   {open?'إخفاء خيارات الوصل':result.delta<0?'طباعة ومشاركة وصل ردّ الفرق':'طباعة ومشاركة وصل التكملة'}
  </button>}
  {doc&&a4&&<ReportActions enabled html={a4(doc.title,doc.body,doc.total,doc.subtitle)} filename={doc.title+'-'+receipt.receiptNo}/>}
 </aside>;
}
