'use client';
import AppIcon from './app-icons';
import {balanceDate} from './party-balances-utils.mjs';
import {customerDirection,previousBalance,ledgerEffect} from './customer-ledger-utils.mjs';
import PartyInvoiceLines from './party-invoice-lines';
import {IQD} from './customer-ledger-panels';

export function MovementSummary({row,open,detail=false}){
 const type=row.effect>0?'debit':row.effect<0?'credit':'neutral';
 const title=row.label+(row.receiptNo?' #'+row.receiptNo:'');
 const rest=Number(row.balance);
 const priceDiff=row.amount!==Math.abs(Number(row.effect))&&row.effect!==0;
 return <div className="ledgerMovement" data-effect={type}>
  <div className="ledgerMovementTop">
   <div><span className="ledgerMark"><AppIcon name={row.category==='invoices'?'receipt':row.category==='payments'?'banknote':'document'} size={17}/></span>
    <div><b>{row.label}</b><span><time dateTime={row.date} dir="ltr">{balanceDate(row.date)}</time>{!!row.receiptNo&&<bdi dir="ltr">#{row.receiptNo}</bdi>}</span></div>
   </div>
   <div className="ledgerPosted"><strong><IQD amount={row.amount}/></strong>
    <span>{ledgerEffect(row)}{priceDiff&&<> · <IQD absolute amount={row.effect}/></>}</span>
   </div>
  </div>
  {row.notes&&<p className="ledgerNote">{row.notes}</p>}
  <div className="ledgerTrail">
   <div><span>الرصيد السابق</span><b><IQD amount={previousBalance(row)}/></b></div>
   <div><span>بعد الحركة</span><b><IQD amount={rest}/></b></div>
  </div>
  <div className="ledgerLineEnd">
   <small>{customerDirection(rest)}</small>
   {row.receiptRestricted?<small>التفاصيل محدودة بالصلاحية</small>:!detail&&<button type="button" className="miniMovementRow ledgerOpenReceipt" aria-label={'فتح '+title} onClick={()=>open(row)}>
    {row.receiptNo?'فتح الوصل':'تفاصيل الحركة'}<AppIcon name="chevron" size={16}/>
   </button>}
  </div>
 </div>;
}

export function LedgerRows({account,rows,invoiceData,invoiceView,open,limit,more}){
 if(!rows.length)return <div className="ledgerNotice" role="status"><AppIcon name="document"/>لا توجد حركات مطابقة ضمن الفترة.</div>;
 return <>
  <div className="customerStatementLedger ledgerRows" role="list" aria-label="حركات كشف الحساب">
   {rows.slice(0,limit).map(row=><article key={row.id} role="listitem" className="ledgerPanel" data-entry={row.id}>
    <MovementSummary row={row} open={open}/>
    {invoiceView&&!row.receiptRestricted&&<PartyInvoiceLines account={account} row={row} documents={invoiceData.documents} loading={invoiceData.loading}/>}
   </article>)}
  </div>
  {rows.length>limit&&<button type="button" className="ledgerMore" onClick={more}>عرض المزيد <small>{limit} من {rows.length}</small></button>}
 </>;
}
