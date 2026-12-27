'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import PhoneActions from './phone-actions';
import ReportActions from './report-actions';
import {formatMoney} from './money-format.mjs';
import {materialQuantity} from './material-quantity.mjs';
import {stockBookQuantity,stockPriceSource} from './inventory-balance-report.mjs';
import {accountAmount,capitalDinar,capitalView,capitalLineValue,capitalTime,cashName,valuationNote} from './capital-model.mjs';
import {capitalDocument} from './capital-document.mjs';
import {previewPdf} from './pdf-preview.mjs';

export function Amount({value,precise=false,usd=false}){
 const number=usd?formatMoney(value,'USD'):capitalDinar(value,precise);
 return <span className="capitalAmount capAmount" title={value==null?undefined:formatMoney(value,usd?'USD':'IQD')} data-minus={value<0||undefined}
  data-length={number.length>=16?'long':number.length>=12?'wide':undefined}>
  <bdi dir="ltr">{number}</bdi>{value!=null&&<small>{usd?'USD':'د.ع'}</small>}
 </span>;
}
export function openCapitalPreview(snapshot,personal,view){
 const {html,filename}=capitalDocument(snapshot,personal,view);
 void previewPdf(html,filename);
}

// Keep the PDF renderer idle while browsing. All actions for a selected report
// share a single HTML document based on the same authorized statement.
export function CapitalTools({snapshot,personal,view,precise,onPrecise,disabled}){
 const [open,setOpen]=useState(false);
 const empty=view&&!view.rows.length&&!view.pending.length&&view.filtered;
 const report=useMemo(()=>open&&!disabled&&!empty?capitalDocument(snapshot,personal,view):null,
  [open,disabled,empty,snapshot,personal,view]);
 return <div className="capTools">
  <div>
   <button type="button" className="capReportBtn" aria-expanded={open} disabled={disabled||empty} onClick={()=>setOpen(!open)}>
    <AppIcon name="printer" size={19}/>{view?view.filtered?'تقرير النتائج':'تقرير الكشف':'تقرير رأس المال'}
    <AppIcon name="chevron" size={16}/>
   </button>
   <button type="button" className="capPrecision" aria-pressed={precise} onClick={()=>onPrecise(!precise)}>
    <span aria-hidden="true">{precise&&<AppIcon name="check" size={16}/>}</span>إظهار الكسور
   </button>
  </div>
  {report&&<div className="capActions">
   <strong>{report.title}</strong>
   {view?.filtered&&<p>يشمل التقرير كل النتائج المطابقة للتصفية فقط.</p>}
   <ReportActions enabled html={report.html} filename={report.filename}/>
  </div>}
 </div>;
}

function StockItem({view,row,precise}){
 const qty=stockBookQuantity(row);
 return <li className="capItem capStock">
  <div className="capLine">
   <div><strong dir="auto">{row.name}</strong>
    <small>{[row.code,row.brand,row.category].filter(Boolean).join(' · ')}</small></div>
   <Amount value={capitalLineValue(view,row)} precise={precise}/>
  </div>
  <div className="capUnit">
   <span>الكمية الدفترية <bdi>{materialQuantity(qty)}</bdi></span>
   <span>{view.personalPrices?'سعر المادة':'كلفة الوحدة'} <Amount value={row.cost} precise={precise}/></span>
   {view.personalPrices&&stockPriceSource(row)&&<small>{stockPriceSource(row)}</small>}
  </div>
  {row.reservedQty>0&&<small className="capReserved">المتاح <bdi>{materialQuantity(row.qty)}</bdi> · المحجوز للنقل <bdi>{materialQuantity(row.reservedQty)}</bdi></small>}
 </li>;
}
function AccountItem({view,row,precise}){
 return <li className="capItem">
  <div className="capLine">
   <strong dir="auto">{row.name}</strong>
   <Amount value={capitalLineValue(view,row)} precise={precise}/>
  </div>
  {view.supplier&&row.currency==='USD'&&<div className="capForeign"><span>بعملة الحساب</span>
   <Amount value={accountAmount(row,view.credit)} usd/></div>}
  {row.phone&&<PhoneActions phone={row.phone} label={row.name}/>}
 </li>;
}
function CashItem({view,row,precise}){
 return <li className="capItem">
  <div className="capLine">
   <strong>{cashName(row)}</strong><Amount value={capitalLineValue(view,row)} precise={precise}/>
  </div>
  {view.dollar&&<div className="capForeign"><span>رصيد الدولار</span><Amount value={row.usd} usd/></div>}
 </li>;
}

const rowComponents={stock:StockItem,accounts:AccountItem,cash:CashItem};
const explanations={
 stock:'تشمل الكمية الدفترية المواد المحجوزة للنقل. تُحسب القيمة قبل تقريب كلفة الوحدة.',
 usd:'تُضاف القيمة الدفترية بالدينار فقط إلى الموجودات. يظهر رصيد الدولار للمراجعة.',
 receivable:'مبالغ مستحقّة لنا على العملاء. تظهر المبالغ التي لهم ضمن المطلوبات.',
 advances:'مبالغ لصالح العملاء ناتجة عن أرصدتهم الدائنة.',
 payable:'مبالغ مستحقّة للموردين. تُعرض ديون الدولار بقيمتها الدفترية بالدينار.',
 prepayments:'أرصدة لنا لدى الموردين. تدخل ضمن الموجودات.'
};
const pageSize=20;
export function CapitalDetail({snapshot,group,personal,loading,precise,onPrecise}){
 const [query,setQuery]=useState(''),[sort,setSort]=useState('largest'),[currency,setCurrency]=useState('all');
 const [limit,setLimit]=useState(pageSize);
 const view=useMemo(()=>capitalView(group,{query,currency,sort}),[group,query,currency,sort]);
 const {category,rows,pending}=view,Item=rowComponents[category];
 const filterCurrency=group.supplier&&(currency!=='all'||(group.rows.some(r=>r.currency==='USD')&&group.rows.some(r=>r.currency==='IQD')));
 const cash=category==='cash',stock=category==='stock';
 const warning=stock&&valuationNote(rows);
 const placeholder=stock?'المادة أو الكود أو العلامة':cash?'صاحب القاصة أو طرف التسليم':'الاسم أو رقم الهاتف';
 const note=group.key==='iqd'?(snapshot.scope==='own'?'رصيد قاصتك المتاح. تظهر التسليمات المعلّقة للمتابعة فقط.':
  'يشمل الرصيد القاصات والمبالغ قيد الاستلام. يُحتسب كل مبلغ مرة واحدة.'):explanations[group.key];
 const update=(set,value)=>{setLimit(pageSize);set(value);};
 return <div className="capDetail" data-side={view.side}>
  <section className="capDetailSummary">
   <div className="capLine"><span>{view.filtered?'مجموع النتائج':'إجمالي الكشف'}</span>
    <Amount value={view.total} precise={precise}/></div>
   {view.dollar&&<div className="capLine"><span>رصيد الدولار</span><Amount value={view.original} usd/></div>}
   {view.filtered&&<div className="capLine capUnfiltered"><span>الإجمالي قبل التصفية</span><Amount value={group.total} precise={precise}/></div>}
   <p>{stock&&personal?'تشمل الكمية الدفترية المواد المحجوزة للنقل. تُحسب القيمة قبل تقريب سعر المادة.':note}</p>
   {warning&&<p className="capValuationNote">{warning}</p>}
  </section>
  <CapitalTools snapshot={snapshot} personal={personal} view={view} precise={precise} onPrecise={onPrecise} disabled={loading}/>
  {!!(group.rows.length||group.pending?.length)&&<div className="capFilters">
   <label className="capSearch"><AppIcon name="search" size={19}/>
    <input type="search" aria-label={placeholder} placeholder={placeholder} maxLength={120}
     value={query} onChange={e=>update(setQuery,e.target.value)}/>
    {query&&<button type="button" aria-label="مسح البحث" onClick={()=>update(setQuery,'')}><AppIcon name="close" size={16}/></button>}
   </label>
   <div className="capOptions">
    <span role="status">{stock?'الأصناف':cash?'الأرصدة':'الحسابات'} <bdi>{rows.length}</bdi></span>
    {filterCurrency&&<select aria-label="عملة حساب المورد" value={currency} onChange={e=>update(setCurrency,e.target.value)}>
     <option value="all">كل العملات</option><option value="IQD">الدينار</option><option value="USD">الدولار</option>
    </select>}
    {group.rows.length>1&&<select aria-label="ترتيب الكشف" value={sort} onChange={e=>update(setSort,e.target.value)}>
     <option value="largest">الأعلى قيمة</option><option value="name">حسب الاسم</option>
    </select>}
   </div>
  </div>}
  {rows.length?<div className="capList">
   <ul>{rows.slice(0,limit).map((row,i)=><Item key={i} row={row} view={view} precise={precise}/>)}</ul>
   {rows.length>limit&&<button type="button" className="capMore" onClick={()=>setLimit(limit+pageSize)}>
    عرض المزيد · {rows.length-limit} متبقٍ</button>}
  </div>:!pending.length&&<div className="capEmpty" role="status">
   {view.filtered?'لا توجد نتائج مطابقة.':'لا توجد أرصدة في هذا الكشف.'}
   {view.filtered&&<button type="button" onClick={()=>{update(setQuery,'');setCurrency('all');}}>مسح التصفية</button>}
  </div>}
  {!!pending.length&&<div className="capPending">
   <h2>تسليمات بانتظار الاستلام</h2><p>للمتابعة فقط. لا تُضاف إلى المجموع مرة أخرى.</p>
   <ul>{pending.map((r,i)=><li key={r.id??i} className="capItem"><div className="capLine">
    <div>من <strong>{r.senderName}</strong> إلى <strong>{r.recipientName}</strong>
     {r.createdAt&&<small><bdi dir="ltr">{capitalTime(r.createdAt)}</bdi></small>}
    </div><Amount value={r.amount} usd={view.dollar} precise={precise}/></div></li>)}</ul>
  </div>}
 </div>;
}
