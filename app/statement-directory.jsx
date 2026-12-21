'use client';
import {useId,useMemo,useRef,useState} from 'react';
import {filterAccountCustomers,ownerKey,partyType} from './party-balances-utils.mjs';
import {partyInitials} from './compact-party-utils.mjs';
import AppIcon from './app-icons';

const types=[['all','الكل'],['wholesale','جملة'],['system','منظومات']];
const step=30;
export const directoryDefaults={owner:'all',category:'all',query:'',limit:step};

export default function StatementDirectory({admin,values,change,rows,busy,error,retry,choose,onBack}){
 const {query,owner,category,limit}=values;
 const listId=useId(),input=useRef(null);
 const [cursor,setCursor]=useState(-1);
 const {owners,counts,matches}=useMemo(()=>{
  const owners=new Map();
  if(admin)for(const r of rows)owners.set(ownerKey(r.owner_id),r.owner_name||'غير مخصّص');
  const accessible=admin&&owner!=='all'?rows.filter(r=>ownerKey(r.owner_id)===owner):rows;
  const found=filterAccountCustomers(accessible,query);
  const wholesale=found.filter(c=>c.customer_type==='wholesale').length;
  return {owners:[...owners].sort((a,b)=>a[1].localeCompare(b[1],'ar')),
   counts:{all:found.length,wholesale,system:found.length-wholesale},
   matches:category==='all'?found:found.filter(c=>c.customer_type===category)};
 },[rows,query,owner,category,admin]);
 const visible=matches.slice(0,limit);
 const update=patch=>{setCursor(-1);change({...values,limit:step,...patch});};
 const filtered=owner!=='all'||category!=='all'||!!query.trim();
 function keys(e){
  if(e.nativeEvent.isComposing)return;
  if(e.key==='Escape'){update({query:''});return;}
  if(busy||!visible.length)return;
  if(e.key==='Enter'){e.preventDefault();choose(visible[Math.max(cursor,0)]);return;}
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  e.preventDefault();
  const next=Math.min(visible.length-1,Math.max(0,cursor+(e.key==='ArrowDown'?1:-1)));
  setCursor(next);
  document.getElementById(listId+'-'+next)?.scrollIntoView({block:'nearest'});
 }
 return <section className="ledgerShell statementDirectory" dir="rtl" aria-label="دليل كشف حساب العميل">
  <header className="ledgerHead">
   {onBack&&<button type="button" className="ledgerIcon" aria-label="الرجوع إلى الشاشة السابقة" onClick={onBack}><AppIcon name="arrow" size={19}/></button>}
   <h1>كشف حساب عميل</h1>
   <button type="button" className="ledgerIcon" aria-label="تحديث العملاء" onClick={retry} disabled={busy}><AppIcon name="refresh" size={19}/></button>
  </header>
  <div className="directorySearch">
   <div><strong>اختر العميل</strong><span aria-live="polite">{!busy&&!error&&'عدد النتائج '+matches.length}</span></div>
   <div className="ledgerSearch"><AppIcon name="search" size={19}/>
    <input type="search" role="combobox" ref={input} aria-expanded={!busy&&!error} aria-controls={listId} aria-autocomplete="list"
     aria-activedescendant={visible[cursor]?listId+'-'+cursor:undefined}
     aria-label="بحث عميل الكشف" autoComplete="off" value={query} maxLength={160} onChange={e=>update({query:e.target.value})}
     placeholder="اسم العميل أو رقم الهاتف" onKeyDown={keys}/>
    {query&&<button type="button" aria-label="مسح بحث العميل" onClick={()=>{update({query:''});input.current?.focus();}}><AppIcon name="close" size={18}/></button>}
   </div>
   <div className="ledgerTabs directoryTabs" role="group" aria-label="نوع عميل الكشف">
    {types.map(([key,name])=><button type="button" key={key} aria-label={name} aria-pressed={category===key} onClick={()=>update({category:key})}>
     {name}{!busy&&!error&&<small>{counts[key]}</small>}</button>)}
   </div>
  </div>
  {(admin||filtered)&&<div className="directoryFilters">
   {admin&&<label><AppIcon name="users" size={18}/> <select aria-label="مستخدم دليل الكشف" value={owner} onChange={e=>update({owner:e.target.value})}>
    <option value="all">جميع المسؤولين</option>
    {owners.map(([id,name])=><option key={id} value={id}>{name}</option>)}
   </select></label>}
   {filtered&&<button type="button" onClick={()=>update(directoryDefaults)}>مسح التصفية</button>}
  </div>}
  {busy?<div className="ledgerNotice" role="status">جارٍ تحميل حسابات العملاء…</div>:
   error?<div role="alert" className="ledgerNotice ledgerWarning">{error}<button type="button" onClick={retry}>إعادة المحاولة</button></div>:
   <>
    <div className="directoryList" role="listbox" id={listId} aria-label="نتائج بحث العملاء">
     {visible.map((r,i)=><button type="button" role="option" key={r.id} id={listId+'-'+i} aria-selected={i===cursor}
      onFocus={()=>setCursor(i)} onClick={()=>choose(r)} data-customer-key={r.id}>
      <span className="directoryAvatar" aria-hidden="true">{partyInitials(r.name)}</span>
      <span className="directoryPerson"><bdi>{r.name}</bdi>
       <span><em data-kind={r.customer_type}>{partyType(r.customer_type)}</em>
        {admin&&<span><AppIcon name="user" size={14}/><bdi>{r.owner_name||'غير مخصّص'}</bdi></span>}
       </span>
       {r.phone&&<bdi dir="ltr">{r.phone}</bdi>}
      </span>
      <AppIcon name="chevron" size={17}/>
     </button>)}
    </div>
    {!matches.length&&<div className="ledgerNotice" role="status"><AppIcon name="search"/>{filtered?'لا يوجد عميل مطابق للبحث.':'لا توجد حسابات عملاء متاحة ضمن صلاحياتك.'}</div>}
    {limit<matches.length&&<button className="ledgerMore" type="button" onClick={()=>change({...values,limit:limit+step})}>عرض المزيد <small>{limit} من {matches.length}</small></button>}
   </>}
 </section>;
}
