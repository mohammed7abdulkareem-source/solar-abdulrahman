'use client';
import AppIcon from './app-icons';
import PhoneActions from './phone-actions';
import {balanceDate,legacyReason,partyType} from './party-balances-utils.mjs';
import {Amount} from './debtor-controls';
import {canOpenPage} from './access-utils.mjs';

function LastPayment({row}){
 return <div className="duePaid" role="cell">
  <span className="duePaidLabel">آخر تسديد</span>
  {row.last_payment==null?<span className="dueUnpaid">لا يوجد تسديد مسجّل</span>:<>
   <b><Amount value={row.last_payment}/></b>
   <time dir="ltr" dateTime={row.last_payment_at}>{balanceDate(row.last_payment_at)}</time>
  </>}
 </div>;
}

function Debtor({row,open,pay,profile,grouped,options,admin}){
 const {showPhone,showType}=options;
 const paymentPage=row.customer_type==='wholesale'?'customerPayment':'systemPayment';
 const canPay=!!pay&&canOpenPage(profile,paymentPage);
 const hasActions=!!open||canPay;
 const owner=admin&&!grouped&&options.ownerId==='all';
 return <div role="row" className="accountDataRow dueRow" data-due-id={row.id}
  data-phone={showPhone} data-actions={hasActions} data-linked={!!open}
  onClick={open?event=>{
   if(!event.target.closest('button,a,.phoneContacts')&&!window.getSelection()?.toString())open(row);
  }:undefined}>
  <div className="dueIdentity" role="cell">
   {open?<button type="button" className="accountOpenCustomer" aria-label={'فتح كشف حساب '+row.name} onClick={()=>open(row)}>
    <bdi>{row.name}</bdi>
   </button>:<bdi>{row.name}</bdi>}
  </div>
  <div className="dueMeta" role="cell">
   {showType&&<span className={'accountTypeBadge dueBadge '+row.customer_type}>
    <AppIcon name={row.customer_type==='wholesale'?'receipt':'sun'} size={14}/>{partyType(row.customer_type)}
   </span>}
   {owner&&<span><AppIcon name="user" size={14}/><bdi>{row.owner_name||'غير مخصّص'}</bdi></span>}
  </div>
  <div className="accountAmountCell dueAmount" role="cell">
   <span>الدين المتبقي</span><strong><Amount value={row.balance}/></strong>
  </div>
  <LastPayment row={row}/>
  {showPhone&&<div className="dueContact" role="cell">
   {row.phone?.trim()?<PhoneActions phone={row.phone} label={row.name}/>:<span>لا يوجد رقم هاتف</span>}
  </div>}
  {hasActions&&<div className="dueActions" role="cell">
   {open&&<button type="button" className="dueStatement" onClick={()=>open(row)} aria-label={'كشف حساب '+row.name}>
    <AppIcon name="document" size={16}/>كشف الحساب</button>}
   {canPay&&<button type="button" className="duePay" onClick={()=>pay(row)} aria-label={'تسديد حساب '+row.name}>
    <AppIcon name="wallet" size={16}/>تسديد</button>}
  </div>}
 </div>;
}

export function DebtorList({view,options,profile,open,pay,visibleCount,more,reset,admin,filtered}){
 const {rows,groups}=view;
 if(!rows.length)return <div className="duePanel dueEmpty">
  <AppIcon name={filtered?'search':'check'} size={25}/>
  <h2>{filtered?'لا توجد ديون مطابقة':'لا توجد ديون مستحقة'}</h2>
  {filtered?<><p>جرّب اسماً أو رقماً آخر، أو اعرض جميع المدينين.</p>
   <button type="button" onClick={reset}>مسح التصفية</button></>:
   <p>تظهر هنا حسابات العملاء ذات الرصيد المدين فقط.</p>}
 </div>;
 let remaining=visibleCount;
 return <>
  <div role="table" aria-label="قائمة المدينين" className="debtorTable dueTable">
   {groups.map(group=>{
    if(remaining<=0)return null;
    const page=group.rows.slice(0,remaining);
    remaining-=page.length;
    return <section key={group.id} role="rowgroup" className="dueGroup" aria-label={group.name||'العملاء'}>
     {options.groupByOwner&&<div role="row"><div role="cell" className="dueGroupHeading">
      <div><strong><AppIcon name="users" size={17}/><bdi>{group.name}</bdi></strong><small>{group.rows.length} عميل</small></div>
      <b><Amount value={group.total}/></b>
     </div></div>}
     {page.map(row=><Debtor key={row.id} row={row} grouped={options.groupByOwner} {...{profile,admin,options,open,pay}}/>)}
    </section>;
   })}
  </div>
  {rows.length>visibleCount&&<button type="button" className="dueMore" onClick={more}>
   <AppIcon name="chevron" size={18}/>عرض المزيد <small>{visibleCount} من {rows.length}</small>
  </button>}
 </>;
}

export function LegacyMovements({rows}){
 if(!rows.length)return null;
 return <details className="accountLegacy dueLegacy">
  <summary><AppIcon name="info" size={19}/><span><b>حركات قديمة للمراجعة ({rows.length})</b><small>منفصلة عن إجمالي الديون</small></span><AppIcon name="chevron" size={17}/></summary>
  <div><p>لم ترتبط هذه الحركات بحساب محدّد. تظهر في ملحق مستقل ولا تُحتسب ضمن المجموع أو تصفية آخر تسديد.</p>
   {rows.map(row=><article key={row.id}>
    <div><bdi>{row.name||'بدون اسم'}</bdi><span>{legacyReason(row)}</span>
     <small>{row.owner_name} · <bdi dir="ltr">{balanceDate(row.date)}</bdi> · <bdi>#{row.receipt_no||row.id}</bdi></small></div>
    <strong><Amount value={row.effect}/></strong>
   </article>)}
  </div>
 </details>;
}
