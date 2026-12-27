'use client';
import {useMemo,useState} from 'react';
import {normalizeSearch} from './party-search-utils.mjs';
import {productGroups,productSummary,productsDocument,allocationNote,productQuantity} from './profit-products.mjs';
import {PrintStatement} from './profit-cycle';
import {AmountLine,DrillReceipt} from './profit-drill';
import {DashboardNumber} from './profit-dashboard.jsx';
import AppIcon from './app-icons';

function Facts({group,personal}){
 return <div className="pdFacts">
  <AmountLine label="قيمة المبيعات" value={group.sales}/>
  <AmountLine label="كلفة الشركة" value={group.actual}/>
  <AmountLine label="القيمة المقرّرة" value={group.basis}/>
  <AmountLine label="مصاريف الفاتورة والتنصيب" value={group.expenses}/>
  {!!group.reconciliation&&<AmountLine label="فرق مطابقة القيود" value={group.reconciliation}/>}
  <AmountLine label="ضمن الشركة" value={group.internal}/>
  <AmountLine label={personal?'ربح المستخدم':'ضمن الزبون'} value={group.customer}/>
  <AmountLine label="مجموع ربح الفواتير" value={group.company}/>
 </div>;
}

export default function ProfitProducts({balance,rows,ownerName,a4,byBrand,saleLabel}){
 const [query,setQuery]=useState(''),[chosen,setChosen]=useState(''),[limit,setLimit]=useState(24),[size,setSize]=useState(12);
 const groups=useMemo(()=>productGroups(rows,byBrand),[rows,byBrand]);
 const personal=balance.ownerId!=='all',key=personal?'customer':'company';
 const title=byBrand?'الأرباح حسب العلامة التجارية':'الأرباح حسب المادة';
 const list=useMemo(()=>{
  if(!groups)return [];
  const term=normalizeSearch(query.trim());
  return groups.filter(g=>!term||normalizeSearch(g.title+' '+g.subtitle).includes(term))
   .sort((a,b)=>b[key]-a[key]||a.title.localeCompare(b.title,'ar'));
 },[groups,key,query]);
 const summary=useMemo(()=>productSummary(list),[list]);
 if(!groups)return <div className="pdPanel" role="alert">تعذّر التحقق من توزيع ربح بعض الفواتير على المواد. راجع فواتير الفترة أو أعد التحديث.</div>;
 const makeHtml=()=>a4(title,productsDocument(list,{byBrand,title,ownerName,period:(balance.from||'البداية')+' — '+balance.to,query,saleLabel,personal}),'');
 const placeholder=byBrand?'اسم العلامة التجارية':'اسم المادة أو الكود أو العلامة';
 return <section className="pdProducts" aria-label={title}>
  <div className="pdPanel">
   <input aria-label={placeholder} type="search" value={query} placeholder={placeholder} onChange={e=>{setQuery(e.target.value);setLimit(24);setChosen('');}}/>
   <div className="pdTotal"><span>{personal?'ربح المستخدم':'ربح الفواتير'}</span><DashboardNumber value={summary[key]}/></div>
   <div className="pdLine"><span>{byBrand?'العلامات':'المواد'} · {list.length}</span><span>الكمية · <bdi>{productQuantity(summary.qty)}</bdi></span></div>
   <p className="pdNote">{allocationNote}</p>
   {list.length>0&&<PrintStatement title={title} makeHtml={makeHtml}/>}
  </div>
  {!list.length&&<p className="pdNote">لا توجد بنود مطابقة ضمن الفترة والاختيارات.</p>}
  {list.slice(0,limit).map(group=>{
   const open=group.id===chosen;
   return <article className="pdPanel pdGroup" key={group.id}>
    <button type="button" className="pdSelect" aria-expanded={open} onClick={()=>{setChosen(open?'':group.id);setSize(12);}}>
     <span><strong><bdi>{group.title}</bdi></strong>
      {group.subtitle&&<small><bdi>{group.subtitle}</bdi></small>}
      <small>{group.receipts.length} فاتورة · الكمية <bdi>{productQuantity(group.qty)}</bdi></small></span>
     <DashboardNumber value={group[key]}/><AppIcon name="chevron" size={17}/>
    </button>
    {open&&<>
     <Facts group={group} personal={personal}/>
     <h3>حصة {byBrand?'العلامة':'المادة'} في كل فاتورة</h3>
     {group.receipts.slice(0,size).map(entry=><DrillReceipt key={entry.row.key} balance={balance} a4={a4} row={entry.row}
      value={entry[key]} caption={'الكمية '+productQuantity(entry.qty)}/>)}
     {group.receipts.length>size&&<button type="button" className="pdAction" onClick={()=>setSize(n=>n+12)}>عرض فواتير إضافية</button>}
    </>}
   </article>;
  })}
  {list.length>limit&&<button type="button" className="pdAction" onClick={()=>setLimit(n=>n+24)}>عرض المزيد · {list.length-limit}</button>}
 </section>;
}
