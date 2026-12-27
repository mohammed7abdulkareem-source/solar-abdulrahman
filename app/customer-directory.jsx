'use client';
import {useMemo,useRef} from 'react';
import PhoneActions from './phone-actions';
import AppIcon from './app-icons';
import {formatWholeDinar as dinar,formatMoney} from './money-format.mjs';
import {directoryResults,customerBalanceType} from './customer-directory.mjs';
import './customer-directory.css';

const statuses={all:'الكل',due:'عليهم',credit:'لهم',zero:'مسدّد'};
const directions={due:'مستحق لنا',credit:'رصيد للعميل',zero:'مسدّد'};
const perPage=12;

function DirectoryCard({customer:c,disabled,open,pending,admin}){
 const state=customerBalanceType(c.balance),amount=Math.abs(Number(c.balance));
 return <article className="clientEntry" data-balance={state}>
  <button className="customerCard" type="button" aria-label={'حساب '+c.name} disabled={disabled} onClick={()=>open(c.id)}>
   <span className="clientIdentity"><b>{c.name}</b>
    <small>{c.customerType==='system'?'منظومات':'بيع جملة'}{admin&&c.ownerName?' · '+c.ownerName:''}</small>
   </span>
   <span className="clientAmount"><small>{directions[state]}</small>
    <strong title={formatMoney(amount)+' د.ع'}><bdi dir="ltr">{amount>0&&amount<1?formatMoney(amount):dinar(amount)}</bdi> <small>د.ع</small></strong>
   </span>
   <AppIcon name="chevron" size={17}/>
  </button>
  {pending&&<span className="clientOpening" role="status">جارٍ فتح كشف الحساب…</span>}
  {c.phone&&<div className="clientPhone"><PhoneActions phone={c.phone} label={c.name}/></div>}
 </article>;
}

export default function CustomerDirectory({records,isAdmin,busy,uncertain,editingId,loading,directoryError,alerts,
 refresh,showAccount,filters,setFilters,startCreation}){
 const {type='all',balance='all',query='',owner='all',sort='newest',page=1,filtersOpen=false}=filters;
 const anchor=useRef(null);
 const owners=useMemo(()=>[...new Map(records.filter(c=>c.ownerId).map(c=>[String(c.ownerId),c.ownerName||'غير مسمّى']))]
  .sort((a,b)=>a[1].localeCompare(b[1],'ar')),[records]);
 const {totals,rows}=useMemo(()=>directoryResults(records,{type,balance,query,owner,sort}),[records,type,balance,query,owner,sort]);
 const pages=Math.max(1,Math.ceil(rows.length/perPage)),current=Math.min(page,pages);
 const visible=rows.slice((current-1)*perPage,current*perPage);
 const filtered=type!=='all'||owner!=='all'||sort!=='newest',ready=!directoryError&&(!loading||records.length>0);
 const apply=(key,value)=>setFilters(f=>({...f,[key]:value,page:1}));
 function go(next){setFilters(f=>({...f,page:next}));anchor.current?.scrollIntoView({block:'start',behavior:'instant'});}
 return <section className="clientBook" aria-label="دليل العملاء">
  <header><h1>العملاء{ready&&<span>{records.length}</span>}</h1>
   <button type="button" disabled={loading} aria-label="تحديث العملاء" onClick={refresh}><AppIcon name="refresh" size={19}/></button>
   <button type="button" className="clientAdd" aria-label="زبون جديد" disabled={busy||uncertain} onClick={startCreation}>
    <AppIcon name="add" size={20}/>إضافة</button>
  </header>
  {alerts}
  {directoryError&&<div className="clientFailure" role="alert">
   <AppIcon name="info" size={22}/><strong>{directoryError}</strong>
   <button type="button" onClick={refresh} disabled={loading}><AppIcon name="refresh" size={17}/>إعادة المحاولة</button>
  </div>}
  {loading&&<div className="clientLoading" role="status">{records.length?'جارٍ تحديث الأرصدة…':'جارٍ تحميل العملاء…'}</div>}
  {ready&&<>
   <div className="clientSearch">
    <label><AppIcon name="search" size={18}/>
     <input aria-label="بحث الزبائن المسجلين" type="search" value={query} onChange={e=>apply('query',e.target.value)} maxLength={150} placeholder="اسم العميل أو الهاتف أو المسؤول"/>
    </label>
    <button type="button" className={filtersOpen||filtered?'selected':''} aria-label="تصفية العملاء" aria-expanded={filtersOpen} onClick={()=>apply('filtersOpen',!filtersOpen)}>
     <AppIcon name="filter" size={19}/>
    </button>
   </div>
   {filtersOpen&&<div className="clientFilters">
    <label>نوع البيع<select aria-label="تصفية نوع الزبون" value={type} onChange={e=>apply('type',e.target.value)}>
     <option value="all">الكل</option><option value="system">مفرد · منظومات</option><option value="wholesale">جملة</option>
    </select></label>
    {isAdmin&&<label>مسؤول العميل<select value={owner} onChange={e=>apply('owner',e.target.value)}>
     <option value="all">الجميع</option>{owners.map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select></label>}
    <label>الترتيب<select value={sort} onChange={e=>apply('sort',e.target.value)}>
     <option value="newest">الأحدث</option><option value="amount">الأكبر رصيداً</option><option value="name">الاسم</option>
    </select></label>
   </div>}
   <div className="clientStates" role="group" aria-label="حالة الرصيد">{Object.entries(statuses).map(([id,label])=>
    <button key={id} type="button" data-state={id} onClick={()=>apply('balance',id)} aria-pressed={balance===id}>
     {label}<bdi>{totals[id]}</bdi></button>)}</div>
   <div className="clientCount" ref={anchor}><span>{rows.length} عميل</span>
    {(filtered||query||balance!=='all')&&<button type="button" onClick={()=>setFilters({})}>مسح التصفية</button>}</div>
   {visible.length?<div className="clientResults">{visible.map(c=><DirectoryCard key={c.id} customer={c} disabled={busy||editingId!=null}
    open={showAccount} admin={isAdmin} pending={String(c.id)===String(editingId)}/>)}</div>:
    <p className="uiEmpty">{records.length?'لا توجد نتائج تطابق البحث والتصفية.':'لا توجد حسابات عملاء ضمن صلاحياتك.'}</p>}
   {pages>1&&<nav className="miniPagination clientPages">
    <button type="button" disabled={current===1} onClick={()=>go(current-1)}>السابق</button><span><bdi dir="ltr">{current} / {pages}</bdi></span>
    <button type="button" disabled={current===pages} onClick={()=>go(current+1)}>التالي</button>
   </nav>}
  </>}
 </section>;
}
