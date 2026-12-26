'use client';

import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import {cashKind} from './cash-utils.mjs';
import {currencyUnit,formatMoney} from './money-format.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {dateKey} from './supplier-utils.mjs';
import ProfitMovement from './profit-movement';
import {invoiceMargins,isExternalReset,resetLedgerNote} from './profit-insights.mjs';
import {LatestExternalReset} from './user-activity-performance';
import {wholesaleListLabel} from './price-lists.mjs';
import {activityInvoiceMargin,pricingBasisNote,pricingTypes,assignmentNote} from './user-activity-pricing.mjs';
import './profit-settlements.css';

const pageSize=15;
const cashTime=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',hour:'numeric',minute:'2-digit'});
const saleTypes={sale:'بيع الجملة',system:'بيع منظومة'};
const sourceNames={sale:'جملة',system:'منظومة',external_profit:'ربح خارجي',external_adjustment:'تسوية خارجية',personal_distribution:'توزيع أرباح',profit_expense:'مصروف من الأرباح',expense:'مصروف',fx_gain:'فرق الصرف'};

function Amount({value,currency='IQD',signed=false}){
 if(value==null||!Number.isFinite(Number(value)))return <span>غير متاح</span>;
 return <b className={value<0?'activityLoss':signed&&value>0?'activityGain':''}>
  <bdi dir="ltr">{signed&&value>0?'+':''}{formatMoney(value,currency)}</bdi> <small>{currencyUnit(currency)}</small>
 </b>;
}

function Figures({items,currency}){
 return <dl className="activityFigures">{items.map(([label,value])=>
  <div key={label}><dt>{label}</dt><dd><Amount value={value} currency={currency}/></dd></div>
 )}</dl>;
}

function identity(row){
 if(row.receiptRestricted)return ['أثر حسابي',dateKey(row.date)];
 return [row.label,row.party,row.name,row.code,row.category,row.brand,row.beneficiaryName,row.receiptNo,row.date&&dateKey(row.date),sourceNames[row.kind]||cashKind(row.kind),isExternalReset(row)?'تصفير الرصيد':''];
}

function Ledger({title,rows,filters=[],initialFilter='',hint,placeholder="الاسم، الوصل أو التاريخ",empty="لا توجد حركات خلال الفترة المختارة.",children}){
 const [search,setSearch]=useState(''),[filter,setFilter]=useState(initialFilter),[limit,setLimit]=useState(pageSize);
 const searching=search.trim().length>0;
 const index=useMemo(()=>searching&&Array.isArray(rows)?rows.map(row=>normalizeSearch(identity(row).join(' '))):null,[rows,searching]);
 if(!Array.isArray(rows))return <p className="activityFeedback">تفاصيل {title} غير متاحة.</p>;
 const predicate=filters.find(([key])=>filter===key)?.[2];
 const words=normalizeSearch(search).replace(/#/g,'').split(/\s+/).filter(Boolean);
 const matching=rows.filter((row,i)=>{
  if(predicate&&!predicate(row))return false;
  if(!words.length)return true;
  return words.every(word=>index[i].includes(word));
 });
 return <section className="activityCard activityLedger" aria-label={title}>
  <div className="activityLedgerHead"><h3>{title}</h3><span>{formatMoney(matching.length)} من {formatMoney(rows.length)}</span></div>
  {hint&&rows.length>0&&<p>{hint}</p>}
  {rows.length>0&&<div className="activityLedgerTools">
   <label><AppIcon name="search" size={17}/><input type="search" aria-label={'بحث في '+title} placeholder={placeholder} maxLength={120}
    value={search} onChange={e=>{setSearch(e.target.value);setLimit(pageSize);}}/></label>
   {filters.length>0&&<select aria-label={'تصفية '+title} value={filter} onChange={e=>{setFilter(e.target.value);setLimit(pageSize);}}>
    <option value="">الكل</option>{filters.map(([key,name])=><option key={key} value={key}>{name}</option>)}
   </select>}
  </div>}
  {matching.length?<ul className="activityEntries">{matching.slice(0,limit).map(row=>
   <li key={row.key??row.id}>{children(row)}</li>
  )}</ul>:<p className="activityFeedback">{rows.length?'لا توجد نتائج مطابقة.':empty}</p>}
  {matching.length>limit&&<button type="button" className="activityMore" onClick={()=>setLimit(n=>n+pageSize)}>عرض المزيد <AppIcon name="chevron" size={18}/></button>}
 </section>;
}

function Entry({title,row,children}){
 return <div className="activityEntry">
  <div><strong dir="auto">{title}</strong>{row.party&&<span dir="auto">{row.party}</span>}
   <small><bdi>{dateKey(row.date)}</bdi> · {cashTime.format(new Date(row.date))}{row.receiptNo!=null&&<> · وصل <bdi>#{row.receiptNo}</bdi></>}</small>
  </div>
  <div className="activityEntryValue">{children}</div>
 </div>;
}

export function ActivityCustomers({data}){
 const filters=[['debtor','عليهم دين',r=>r.balanceIQD>0],['credit','لهم رصيد',r=>r.balanceIQD<0],['zero','حساب متعادل',r=>Number(r.balanceIQD)===0]];
 return <Ledger title="أرصدة الزبائن" rows={data.customerBalances} filters={filters} placeholder="ابحث باسم الزبون"
  empty="لا يوجد زبائن مرتبطون بهذا المستخدم."
  hint={<>الزبائن المرتبطون بالمستخدم حالياً. يشمل رصيد كل زبون جميع حركاته حتى <bdi>{data.to||'اليوم'}</bdi>، بما فيها الحركات السابقة للفترة.</>}>
  {row=><div className="activityEntry">
   <div><strong dir="auto">{row.party||'زبون بلا اسم'}</strong></div>
   <div className="activityEntryValue"><Amount value={Math.abs(row.balanceIQD)}/>
    <span>{row.balanceIQD>0?'على الزبون':row.balanceIQD<0?'لصالح الزبون':'حساب متعادل'}</span>
   </div>
  </div>}
 </Ledger>;
}

function PriceValue({value}){
 return typeof value==='number'?<Amount value={value}/>:<span>{value}</span>;
}

export function ActivityPrices({rows}){
 const filters=Object.entries(pricingTypes).map(([channel,label])=>[channel,label,row=>row.channel===channel]);
 return <Ledger rows={rows} title="تعديلات الأسعار" filters={filters} placeholder="المادة أو الرمز أو التاريخ"
  hint="يعرض السجل السعر المعتمد قبل كل تعديل وبعده. عند اختيار التسعير التلقائي تُعتمد كلفة المادة وقت البيع.">
  {row=><article className={'activityPriceChange '+row.channel}>
   <div className="activityPriceHeading">
    <strong dir="auto">{row.name}</strong><span>{row.label}</span>
   </div>
   <div className="activityPriceMeta">{[row.code&&'رمز المادة '+row.code,row.category,row.brand].filter(Boolean).join(' · ')}</div>
   <dl><div><dt>قبل التعديل</dt><dd><PriceValue value={row.before}/></dd></div>
    <div><dt>بعد التعديل</dt><dd><PriceValue value={row.after}/></dd></div>
   </dl>
   {row.dormant&&<small>عُدّل السعر اليدوي وبقي التسعير التلقائي معتمداً.</small>}
   <footer>{row.updatedByName&&<span>أجرى التعديل <bdi>{row.updatedByName}</bdi></span>}
    <time dateTime={row.date}><bdi>{dateKey(row.date)}</bdi> · {cashTime.format(new Date(row.date))}</time>
   </footer>
  </article>}
 </Ledger>;
}

function InvoiceDetails({row}){
 const share=activityInvoiceMargin(row);
 return <>
  {share&&<p>المستفيد من الربح <strong dir="auto">{share.beneficiary}</strong>{share.basis&&<> · {share.basis}</>}</p>}
  <Figures items={[[row.expensesOnCustomer?'مصاريف يتحمّلها الزبون':'مصاريف الفاتورة',row.expensesIQD],
   ...(row.kind==='system'?[['مصاريف التنصيب',row.installationExpensesIQD]]:[]),
   ...(share?[['فرق سعر المواد',share.difference],['ربح المستفيد',share.profit]]:[])]}/>
  <p>{row.recognized?'ربح الشركة هو مجموع فرق سعر المواد وربح المستفيد بعد احتساب المصاريف.':'تدخل قيمة الفاتورة ضمن المبيعات ويُعتمد الربح عند إغلاق الملف.'}</p>
 </>;
}

export function ActivityInvoices({data}){
 const filters=[['sale','الجملة',r=>r.kind==='sale'],['system','المنظومات',r=>r.kind==='system'],
  ['open','بانتظار الإغلاق',r=>r.kind==='system'&&!r.recognized],['loss','الخسائر',r=>r.recognized&&r.companyProfitIQD<0],
  ['assigned','ربح لمستفيد آخر',r=>r.recognized&&r.beneficiaryId&&r.beneficiaryId!==data.user.id]];
 return <div className="activityBreakdown">
  <Figures items={[['جملة',data.sales.wholesaleIQD],['منظومات',data.sales.systemIQD],['إجمالي المبيعات',data.sales.totalIQD],['ربح الشركة المحقّق',data.performance?.companyProfitIQD]]}/>
  <Ledger rows={data.invoices} title="فواتير البيع" filters={filters} hint="تُعرض الفواتير باسم مُصدرها. افتح الفاتورة لمراجعة المصاريف والمستفيد من الربح.">{row=>
   <details className="activityInvoice">
    <summary>
     <Entry title={row.kind==='sale'&&row.wholesaleTier?'بيع · '+wholesaleListLabel(row.wholesaleTier):saleTypes[row.kind]} row={row}>
      <Amount value={row.totalIQD}/>
      {row.recognized?<span>ربح الشركة <Amount value={row.companyProfitIQD}/></span>:<span className="activityWaiting">{row.kind==='system'?'بانتظار إغلاق المنظومة':'غير محتسب'}</span>}
     </Entry>
     <AppIcon name="chevron" size={17}/>
    </summary>
    <InvoiceDetails row={row}/>
   </details>
  }</Ledger>
 </div>;
}

function ProfitBreakdown({profits}){
 const {channels,cycle}=profits;
 return <>
  {channels.length>0&&<section className="activityCard">
   <h3>أرباح الفواتير حسب نوع البيع</h3>
   <p>{assignmentNote}</p>
   <div className="activityMargins">
    {channels.map(row=><article key={row.kind} className={row.kind}>
     <h4>{row.label}<small>{row.count} فاتورة</small></h4>
     <dl>{[['فرق سعر المواد',row.internal],['ربح المستخدم',row.customer],['ربح الشركة',row.company]].map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd><Amount value={value}/></dd></div>
     )}</dl>
    </article>)}
   </div>
   <p>{pricingBasisNote}</p>
  </section>}
  {cycle&&cycle.kind!=='beginning'&&<section className="activityCard">
   <h3>{cycle.caption}</h3>
   <Figures items={[['ربح الحركات اللاحقة',cycle.earned],['الرصيد المرحّل',cycle.carried],
    ['أثر التعديلات والتوزيعات',cycle.adjustments],['صافي أثر الحركات',cycle.available]]}/>
   <p>يشمل صافي الحركات أي تصحيحات لقيود سابقة. يُعتمد رصيد الأرباح الحالي لجميع الفترات عند التسوية.</p>
  </section>}
 </>;
}

export function ActivityProfit({data,a4,profits}){
 const account=data.accounting;
 if(!account)return <p className="activityFeedback">تفاصيل حساب الأرباح غير متاحة.</p>;
 const {period,lastExternalReset}=account;
 const filters=[['invoices','أرباح الفواتير',r=>['sale','system'].includes(r.kind)],
  ['sale','أرباح الجملة',r=>r.kind==='sale'],['system','أرباح المنظومات',r=>r.kind==='system'],
  ['resets','التسويات الخارجية',isExternalReset],
  ['adjustments','تعديلات الرصيد الأخرى',r=>r.kind==='external_adjustment'&&!isExternalReset(r)],
  ['other','حركات أخرى',r=>!['sale','system'].includes(r.kind)],
  ['negative','أثر سالب',r=>r.value<0]];
 if(!lastExternalReset)filters.push(['unsettled','غير مسوّى',r=>r.available!==0]);
 return <div className="activityBreakdown">
  <section className="activityCard">
   <h3>أرباح المستخدم خلال الفترة</h3>
   <Figures items={[['نتيجة الحركات بالكلفة الفعلية',account.comparison?.companyEarned],['ربح المستخدم قبل التسويات',period.earned],
    ['إجمالي المسوّى',period.settled],['صافي أثر حركات الفترة',period.available],
    ['تعديلات الرصيد الأخرى',period.adjustments],['رصيد الأرباح الحالي لجميع الفترات',account.remaining]]}/>
   {period.externalCount>0&&<div className="activitySettlementSplit">
    <h4>تفصيل التسويات خلال الفترة</h4>
    <Figures items={[['المسوّى داخل البرنامج',period.internalSettled],['المسوّى خارجيًا',period.externalSettled]]}/>
    <p>عدد التسويات الخارجية خلال الفترة <bdi>{formatMoney(period.externalCount)}</bdi></p>
   </div>}
   <LatestExternalReset reset={lastExternalReset}/>
   <p>يشمل الربح أرباح الفواتير المنسوبة إلى المستخدم والأرباح الخارجية وفروق الصرف بعد خصم المصاريف. يشمل الرصيد الحالي جميع الفترات حتى آخر تحديث.</p>
  </section>
  <ProfitBreakdown profits={profits}/>
  <details className="activityCard activitySettlements"><summary>التسويات المعتمدة خلال الفترة <span>({data.settlements?.length??0})</span></summary>
   {data.settlements?.length?data.settlements.map(row=><section key={row.id}>
    <h4>اعتماد <bdi>{dateKey(row.date)}</bdi></h4>
    <p>فترة التسوية من <bdi>{row.from||'البداية'}</bdi> إلى <bdi>{row.to||dateKey(row.date)}</bdi></p>
    <Figures items={[['أرباح التسوية',row.profit],['حصة المستخدم',row.share],['حصة المورد',row.supplierShare],['المتبقي للشركة',row.legacyRetained]]}/>
   </section>):<p>لا توجد تسويات معتمدة في الفترة.</p>}
  </details>
  <Ledger rows={account.rows} title="حركات الربح" hint={lastExternalReset?resetLedgerNote:'المبلغ البارز هو المتبقي من الحركة. افتح الحركة لمراجعة طريقة احتسابها.'} filters={filters}>{row=>
   <ProfitMovement row={row} ownerId={data.user.id} a4={a4} amountMode={lastExternalReset?'earned':'open'} lastExternalReset={lastExternalReset} margins={account.comparison?invoiceMargins(account,row):null}
    meta={(saleTypes[row.kind]?saleTypes[row.kind]+' · ':'')+(lastExternalReset?'':'أثر الحركة '+formatMoney(row.value)+' د.ع · ')+'المسوّى داخل البرنامج '+formatMoney(row.settled)+' د.ع'}/>
  }</Ledger>
 </div>;
}

export function ActivityCash({data,initialFilter}){
 const amounts=initialFilter==='collections'?data.collections:initialFilter==='expenses'?data.expenses?.cash:null;
 const [currency,setCurrency]=useState(amounts?.USD&&!Number(amounts.IQD)?'USD':'IQD');
 const ledger=data.cashLedgers?.find(item=>item.currency===currency);
 const pending=(data.pendingTransfers||[]).filter(row=>row.currency===currency);
 const filters=[['in','داخل',r=>r.amount>0],['out','خارج',r=>r.amount<0],['transfers','التحويلات',r=>r.kind?.includes('transfer')],
  ['collections','تسديدات العملاء والردود',r=>['customer_payment','system_payment','customer_refund','system_refund','customer_supplement','system_supplement'].includes(r.kind)],
  ['expenses','المصاريف',r=>['expense','cash_expense','handover_expense'].includes(r.kind)],
  ['capital','رأس المال والأرباح',r=>['capital_deposit','capital_withdraw','profit_distribution','distribution','external_profit'].includes(r.kind)]];
 return <div className="activityBreakdown">
  {data.cashLedgers?.length>0&&<section className="activityCard">
   <div className="activityLedgerHead"><h3>القاصة خلال الفترة</h3>
    <div className="activityChartSwitch" role="group" aria-label="عملة كشف القاصة">
     {['IQD','USD'].map(code=><button type="button" key={code} aria-pressed={currency===code} onClick={()=>setCurrency(code)}>{code==='USD'?'دولار':'دينار'}</button>)}
    </div>
   </div>
   {ledger?<Figures currency={currency} items={[['أول الفترة',ledger.opening],['المبالغ الداخلة',ledger.incoming],['المبالغ الخارجة',ledger.outgoing],['آخر الفترة',ledger.closing]]}/>:<p>كشف هذه العملة غير متاح.</p>}
  </section>}
  {pending.length>0&&<section className="activityCard activityPending">
   <h3>قيد الاستلام · طلبات الفترة</h3>
   <ul className="activityEntries">{pending.map(row=><li key={row.id}>
    <Entry row={row} title={row.direction==='incoming'?'وارد من':'صادر إلى'}><Amount value={row.amount} currency={row.currency}/></Entry>
   </li>)}</ul>
  </section>}
  {ledger&&<Ledger key={currency} rows={ledger.rows} title="حركات القاصة" filters={filters} initialFilter={initialFilter}
   hint="الأرصدة تشمل كل قيود القاصة حتى وقت الحركة، حتى عند تصفية القائمة.">{row=>
   <Entry title={cashKind(row.kind)} row={row}>
    <Amount value={row.amount} currency={currency} signed/>
    <span>الرصيد بعد الحركة <Amount value={row.balance} currency={currency}/></span>
   </Entry>
  }</Ledger>}
 </div>;
}
