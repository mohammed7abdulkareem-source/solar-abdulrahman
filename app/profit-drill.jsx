'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import ProfitMovement from './profit-movement';
import {PrintStatement} from './profit-cycle';
import {DashboardNumber} from './profit-dashboard.jsx';
import {metricTitle,profitDashboard,receiptMetric,isOperating,isInvoice,financialEvent,balanceBreakdown,
 paymentAmount,wholeDinar,percentText} from './profit-dashboard.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {dateKey,escapeHtml} from './supplier-utils.mjs';

export function AmountLine({label,value,onOpen}){
 const content=<><span>{label}</span><DashboardNumber value={value}/>{onOpen&&<AppIcon name="chevron" size={16}/>}</>;
 return onOpen?<button type="button" className="pdAmountLine" onClick={onOpen}>{content}</button>:<div className="pdAmountLine">{content}</div>;
}

export function DrillReceipt({a4,balance,row,value,caption}){
 const heading=(row.kind==='system'?'منظومة':'جملة')+(row.receiptNo?' #'+row.receiptNo:'');
 const summary=<span className="pdReceipt">
  <span><strong>{row.party||'بيع نقدي'}</strong><small>{heading} · <bdi>{dateKey(row.date)}</bdi></small>
   {caption&&<small>{caption}</small>}</span>
  <DashboardNumber value={value}/><AppIcon name="chevron" size={16}/>
 </span>;
 return <div className="pdReceiptWrap"><ProfitMovement row={{...row,value:row.earned,label:row.party}} summary={summary}
  ownerId={row.profitOwnerId} a4={a4} amountMode="earned" margins={row.margins} companyBasis={balance.ownerId==='all'}
  lastExternalReset={balance.lastExternalReset}/></div>;
}

function takeRows(rows,metric){
 if(['operating','other','externalProfit','fx','remaining','distributed'].includes(metric))return [];
 const charges=['expenses','invoiceExpenses','installation','customerExpenses'].includes(metric);
 return rows.filter(r=>!charges||receiptMetric(r,metric)!==0).reverse();
}
function takeOther(balance,metric){
 const filter={operating:isOperating,expenses:isOperating,fx:r=>r.kind==='fx_gain',externalProfit:r=>r.kind==='external_profit',
  net:r=>!isInvoice(r),other:r=>!isInvoice(r)}[metric];
 return filter?balance.rows.filter(r=>financialEvent(r)&&filter(r)).reverse():[];
}
const eventLabel=event=>event.kind==='withdrawal'?'سحب إدارة':'تسوية معتمدة';

function detailReport({title,figure,formulas,ownerName,period,entries,saleLabel,note}){
 const money=n=>'<bdi dir="ltr">'+wholeDinar(n)+'</bdi>';
 const table=entries.length?'<table><thead><tr><th>التاريخ</th><th>الحركة</th><th>البيان</th><th>المبلغ</th></tr></thead><tbody>'+
  entries.map(([day,label,caption,value])=>'<tr><td><bdi>'+escapeHtml(day)+'</bdi></td><td>'+escapeHtml(label)+'</td><td>'+escapeHtml(caption)+'</td><td>'+money(value)+'</td></tr>').join('')+
  '</tbody></table>':'';
 return '<section data-pdf-flow><p>'+[ownerName,period,saleLabel].filter(Boolean).map(escapeHtml).join(' · ')+'</p>'+
  '<h2>'+escapeHtml(title)+' · <bdi>'+escapeHtml(figure)+'</bdi></h2><p>المبالغ بأقرب دينار عراقي</p>'+
  (note?'<p>'+escapeHtml(note)+'</p>':'')+
  (formulas.length?'<table><tbody>'+formulas.map(([k,n])=>'<tr><td>'+escapeHtml(k)+'</td><td>'+money(n)+'</td></tr>').join('')+'</tbody></table>':'')+
  table+'</section>';
}

function auditLines(metric,v,balance){
 const current=balanceBreakdown(balance);
 if(metric==='remaining')return current?[
  ['الأرباح منذ البداية',current.earned],...(!v.company?[['تعديلات الرصيد الخارجية',current.adjustments]]:[]),
  ['حصص الموظفين',-current.employee],['حصص المجهّزين',-current.supplier],['سحوبات الإدارة',-current.withdrawn],
  ...(current.correction?[['فرق مطابقة الرصيد المسجّل',current.correction]]:[]),['الرصيد الحالي',v.remaining]
 ]:[['الرصيد الحالي',v.remaining]];
 if(metric==='distributed'&&v.paid)return [['حصة الموظفين',v.paid.employee],['حصة المجهّزين',v.paid.supplier],['سحوبات الإدارة',v.paid.withdrawn]];
 if(metric==='net'||metric==='margin')return [
  ['ربح الفواتير',v.invoices,'receipts'],['مصاريف التشغيل',-v.operating,'operating'],
  ['أرباح خارجية',v.externalProfit,'externalProfit'],['فرق الصرف',v.fx,'fx'],
  ...(metric==='margin'?[['صافي الربح',v.net,'net'],['إجمالي المبيعات',v.sales,'sales']]:[])
 ];
 if(metric==='expenses')return [['مصاريف الفواتير',v.invoiceExpenses,'invoiceExpenses'],['التنصيب',v.installation,'installation'],['التشغيل',v.operating,'operating']];
 if(metric==='combined')return [['ضمن الشركة',v.internal,'internal'],['ضمن الزبون',v.customer,'customer']];
 return [];
}

const notes={
 sales:'إجمالي بيع الجملة والمنظومات المغلقة حسب التصفية، دون المبالغ التي يتحمّلها الزبون كمصاريف.',
 materials:'القيم المثبّتة عند تسجيل البيع. لا يُعاد تسعير وصولات سابقة بأسعار اليوم.',
 expenses:'مصاريف الفواتير على الشركة، والتنصيب المعتمد، ومصاريف التشغيل. تُستبعد المصاريف التي يتحمّلها الزبون.',
 net:'ربح الفواتير بعد مصاريفها، مطروحاً منه التشغيل، مع الأرباح الخارجية وفرق الصرف.',
 margin:'صافي الربح مقسوماً على المبيعات ومضروباً في ١٠٠. لا تُحسب نسبة عند غياب مبيعات موجبة.',
 internal:'فرق السعر المقرّر للمستفيد عن كلفة المواد الحقيقية في الفاتورة.',
 customer:'سعر البيع بعد خصم قيمة المواد المقرّرة ومصاريف الفاتورة والتنصيب على الشركة، قبل تقسيم الربح.',
 combined:'مجموع الربح ضمن الشركة وضمن الزبون قبل الحركات التشغيلية.',
 distributed:'بحسب تاريخ اعتماد التسوية أو السحب. لا يُجمع وصل الصرف المرتبط بالتسوية مرة ثانية. يشمل جميع أنواع البيع.',
 remaining:'الرصيد الفعلي منذ البداية بعد التوزيع والتسويات، ويشمل جميع أنواع البيع.'
};
export default function ProfitDrill({metric,balance,rows,a4,ownerName,onOpen,onReport,saleLabel}){
 const [limit,setLimit]=useState(24),[query,setQuery]=useState('');
 const v=useMemo(()=>profitDashboard(balance,rows),[balance,rows]);
 const paid=metric==='distributed',current=metric==='remaining',ratio=metric==='margin';
 const formula=auditLines(metric,v,balance);
 const title=metricTitle(metric,v.company),period=current?'منذ البداية حتى الآن':(balance.from||'البداية')+' — '+balance.to;
 const receipts=useMemo(()=>takeRows(rows,metric),[rows,metric]);
 const other=useMemo(()=>takeOther(balance,metric),[balance,metric]);
 const payments=paid?balance.dashboard?.events||[]:[];
 const term=normalizeSearch(query.trim());
 const matches=(...parts)=>!term||normalizeSearch(parts.filter(Boolean).join(' ')).includes(term);
 const selected=receipts.filter(r=>matches(r.party,r.profitOwnerName,r.receiptNo));
 const ledger=other.filter(r=>matches(r.label,r.receiptNo,r.ownerName));
 const events=payments.filter(r=>matches(r.ownerName,r.receiptNo,eventLabel(r)));
 const count=selected.length+ledger.length+events.length;
 const history=receipts.length+other.length+payments.length;
 const makeHtml=()=>{
  const entries=[
   ...receipts.map(r=>[dateKey(r.date),r.kind==='system'?'منظومة':'جملة',r.party+(r.receiptNo?' #'+r.receiptNo:''),receiptMetric(r,metric)]),
   ...other.map(r=>[dateKey(r.date),r.label,r.ownerName||ownerName,['expenses','operating'].includes(metric)?-r.value:r.value]),
   ...payments.map(r=>[dateKey(r.date),eventLabel(r),r.ownerName+(r.receiptNo?' #'+r.receiptNo:''),paymentAmount(r)])
  ];
  return a4(title,detailReport({title,figure:ratio?percentText(v.margin):wholeDinar(v[metric])+' د.ع',formulas:formula,
   ownerName,period,entries,saleLabel:current||paid?'جميع أنواع البيع':saleLabel,note:notes[metric]}),'');
 };
 return <section className="pdDrill">
  <div className="pdPanel">
   <div className="pdTotal"><span>{title}</span><DashboardNumber value={v[metric]} percent={ratio}/></div>
   <small>{ownerName} · <bdi>{period}</bdi></small>
   {notes[metric]&&<p className="pdNote">{notes[metric]}</p>}
   {formula.map(([label,n,key])=><AmountLine key={label} label={label} value={n} onOpen={key&&n!=null?()=>key==='receipts'?onReport(key):onOpen(key):null}/>)}
   {current&&<button type="button" className="pdAction" onClick={()=>onOpen('history')}>كل التوزيعات منذ البداية<AppIcon name="arrow" size={16}/></button>}
   {(current||paid)&&<button type="button" className="pdAction" onClick={()=>onReport('settled')}>التسويات والتوزيع</button>}
   {!term&&<PrintStatement title={title} makeHtml={makeHtml}/>}
  </div>
  {history>0&&<div className="pdPanel">
   <div className="pdLine"><h2>{paid?'حركات التوزيع':'مصادر المبلغ'}</h2><b>{count}</b></div>
   {history>5&&<input type="search" value={query} placeholder="بحث بالاسم أو رقم الوصل" aria-label="بحث في تفاصيل المؤشر" onChange={e=>{setQuery(e.target.value);setLimit(24);}}/>}
   {term&&<small>البحث في تفاصيل المؤشر فقط. امسح البحث لطباعة الكشف الكامل.</small>}
   {ledger.slice(0,limit).map(row=><ProfitMovement key={row.ownerId+row.key} row={row} ownerId={row.ownerId} a4={a4} companyBasis={v.company}
    amountMode="earned" lastExternalReset={balance.lastExternalReset}/>)}
   {selected.slice(0,Math.max(0,limit-ledger.length)).map(row=><DrillReceipt key={row.key} {...{a4,row,balance}}
    value={receiptMetric(row,metric)} caption={row.profitOwnerName}/>)}
   {events.slice(0,limit).map((r,i)=><article className="pdEvent" key={[r.ownerId,r.date,r.kind,i].join('/')}>
    <div className="pdLine"><b>{r.ownerName}</b><DashboardNumber value={paymentAmount(r)}/></div>
    <small>{eventLabel(r)} {r.receiptNo&&'#'+r.receiptNo} · <bdi>{dateKey(r.date)}</bdi></small>
    {r.kind==='settlement'&&<><AmountLine label="إجمالي الربح محلّ التسوية" value={r.approved}/>
     <AmountLine label="للموظف" value={r.employee}/><AmountLine label="للمجهّز" value={r.supplier}/></>}
   </article>)}
   {count===0&&<p className="pdNote">لا توجد حركات مطابقة للبحث.</p>}
   {count>limit&&<button className="pdAction" type="button" onClick={()=>setLimit(n=>n+24)}>عرض المزيد · {count-limit}</button>}
  </div>}
  {!current&&!ratio&&!history&&<p className="pdNote">لا توجد حركات لهذا المؤشر ضمن الاختيارات.</p>}
 </section>;
}
