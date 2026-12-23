'use client';
import {useMemo,useRef,useState} from 'react';
import AppIcon from './app-icons';
import {InsightMoney,PrintStatement} from './profit-cycle';
import ProfitMovement from './profit-movement';
import {customerCaption,findReceipts,receiptIndex,receiptReport,saleCaption} from './profit-receipt-index.mjs';
import {dateKey} from './supplier-utils.mjs';
import './profit-receipts.css';

export function ReceiptViews({value,onChange,disabled}){
 return <div className="receiptViews" role="group" aria-label="عرض الأرباح">
  {[['summary','المحصلة','chart'],['customers','حسب الزبون','users'],['receipts','حسب الوصل','receipt']].map(([id,name,icon])=>
   <button type="button" key={id} disabled={disabled} aria-pressed={value===id} onClick={()=>onChange(id)}>
    <AppIcon name={icon} size={17}/>{name}
   </button>)}
 </div>;
}

function Amounts({figures,compare}){
 const amounts=compare?[
  ['internal','ضمن الشركة',figures.internal],['customer','ضمن الزبون',figures.customer],
  ['net','محصلة الربح',figures.net]
 ]:[['net','ربحي من البيع',figures.customer]];
 return <span className="receiptFigures">{amounts.map(([key,title,value])=>
  <span className={'receiptFigure '+key} key={key}><span>{title}</span><InsightMoney value={value}/></span>
 )}</span>;
}

function ReceiptLine({row,balance,compare,a4,onChoose}){
 const title=<span className="receiptListTitle"><span><b>{row.party}</b>
  <small>{saleCaption(row)} · <bdi>{dateKey(row.date)}</bdi></small>
  {row.profitOwnerName&&<small>صاحب الربح · {row.profitOwnerName}</small>}
 </span>{!row.privateRow&&<AppIcon name="chevron" size={18}/>}</span>;
 const summary=<span className="receiptLookupRow">{title}
  <Amounts compare={compare} figures={{...row.margins,net:row.margins.company}}/>
 </span>;
 if(row.privateRow)return <article className="receiptPrivate">{summary}</article>;
 return <div className="receiptLookupEntry"><ProfitMovement row={{...row,value:row.earned,label:row.party}} ownerId={row.profitOwnerId} summary={summary}
  companyBasis={balance.ownerId==='all'} margins={row.margins} amountMode="earned" lastExternalReset={balance.lastExternalReset} a4={a4}/>
  {onChoose&&<button type="button" className="receiptChoose" onClick={()=>onChoose(row.key)}>
   عرض هذا الوصل فقط<AppIcon name="arrow" size={16}/>
  </button>}
 </div>;
}

const pageSize=20;
export function ReceiptLookup({rows,balance,ownerName,mode,compare=false,a4}){
 const panel=useRef(null);
 const [query,setQuery]=useState(''),[chosen,setChosen]=useState(null),[limit,setLimit]=useState(pageSize);
 const [single,setSingle]=useState(null);
 const index=useMemo(()=>receiptIndex(rows,balance,compare),[rows,balance,compare]);
 const selection=useMemo(()=>index&&findReceipts(index,query,chosen,single),[index,query,chosen,single]);
 if(!selection?.total)return <p className="accountAlert error" role="alert">تعذّرت مطابقة الوصولات مع سجل الأرباح. حدّث البيانات قبل عرض التفاصيل.</p>;
 const {customers,rows:receipts,total}=selection;
 const customer=chosen?customers[0]:null;
 const grouped=mode==='customers'&&!chosen;
 const list=grouped?customers:receipts;
 const title=grouped?'الأرباح حسب الزبون':'الأرباح حسب الوصل';
 function openAccount(id){
  setChosen(id);setSingle(null);setLimit(pageSize);
  panel.current?.scrollIntoView({block:'start'});
 }
 function isolate(key){
  setSingle(key);panel.current?.scrollIntoView({block:'start'});
 }
 const makeHtml=()=>a4(title,receiptReport({balance,ownerName,selection,compare,mode,query,customer}),'');
 return <section className="receiptExplorer" ref={panel} aria-label={title}>
  <section className="receiptLookupHead">
   {single?<div className="receiptListTitle"><span><b>{receipts[0]?saleCaption(receipts[0]):'الوصل المحدّد'}</b>
    <small>{receipts[0]?.party}</small></span>
    <button type="button" className="uiButton" onClick={()=>isolate(null)}><AppIcon name="arrow" size={15}/>كل النتائج</button></div>:
    chosen?<div className="receiptListTitle"><span><b>{customer?.party||'وصولات الزبون'}</b>
    {customer&&<small>{customerCaption(customer)}</small>}</span>
    <button type="button" className="uiButton" onClick={()=>openAccount(null)}><AppIcon name="arrow" size={15}/>الزبائن</button></div>:
    <label className="receiptLookupSearch"><AppIcon name="search" size={19}/>
     <input type="search" value={query} maxLength={120} onChange={e=>{setQuery(e.target.value);setLimit(pageSize);}}
      aria-label="بحث الأرباح باسم الزبون أو رقم الوصل" placeholder="اسم الزبون أو رقم الوصل"/>
    </label>}
   {selection.sharedNumber&&<p className="receiptNumberHint" role="status">يوجد أكثر من وصل بهذا الرقم. تحقّق من نوع البيع واسم الزبون لاختيار الوصل المطلوب.</p>}
   <div className="receiptLookupResult"  aria-live="polite">
    <span><b>{single?'ربح الوصل':chosen?'أرباح الزبون':query.trim()?'الأرباح المطابقة':'أرباح الفواتير'}</b>
     <small>{grouped?customers.length+' حساب · ':''}{total.count} وصل · {ownerName}</small></span>
    {total.count>0&&<Amounts compare={compare} figures={total}/>}
   </div>
   {total.count>0&&<><p>بعد مصاريف الفواتير والتنصيب المعتمدة، وقبل الحركات العامة والتسويات.</p>
    <PrintStatement title={title} makeHtml={makeHtml}/></>}
  </section>
  {list.length===0?<p className="companyProfitEmpty">لا توجد وصولات مطابقة في هذه الفترة.</p>:<>
   <h2>{grouped?'الزبائن':'الوصولات'} <span>الأحدث أولاً</span></h2>
   <div className="receiptLookupList">
    {grouped?customers.slice(0,limit).map(group=>
     <button type="button" key={group.key} className="receiptLookupRow" onClick={()=>openAccount(group.key)}>
      <span className="receiptListTitle"><span><b>{group.party}</b>
       <small>{customerCaption(group)} · {group.count} وصل · <bdi>{dateKey(group.last)}</bdi></small>
      </span><AppIcon name="chevron" size={18}/></span>
      <Amounts figures={group} compare={compare}/>
     </button>):receipts.slice(0,limit).map(row=>
      <ReceiptLine key={row.key} row={row} balance={balance} compare={compare} a4={a4} onChoose={receipts.length>1?isolate:null}/>)}
   </div>
   {list.length>limit&&<button type="button" className="uiButton" onClick={()=>setLimit(n=>n+pageSize)}>عرض المزيد · {list.length-limit} متبقٍ</button>}
  </>}
 </section>;
}
