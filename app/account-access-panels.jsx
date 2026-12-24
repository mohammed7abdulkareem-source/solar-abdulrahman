'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import PhoneActions from './phone-actions';
import {userDisplayName} from './user-name-utils.mjs';
import {priceListLabels} from './price-lists.mjs';
import {
 accountListLabel,changeAccountPermission,effectiveCustomGrants,permissionGroups,selectedPermissionLabels
} from './user-admin-permissions.mjs';
import {accessDifferences,describeAccess,filterAccounts,filterPermissionGroups,matchPricingControls} from './account-access-review.mjs';

const categories=[
 ['all','كل الصلاحيات'],['wholesale','بيع جملة الجملة'],['trade','بيع الجملة'],['system','بيع المنظومات'],
 ['viewer','المشاهدة فقط'],['user','صلاحيات مخصّصة'],['warehouse','مسؤولو المخازن'],
 ['installer','مهندسو التنصيب'],['admin','مديرو البرنامج']
];
const accessSources={wizard:'إدارة المستخدمين',inventory:'إعدادات المخزن',prices:'أساس الربح',removal:'إيقاف الحساب'};
const timeFormat=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const salesKeys=['sale','system'];
const suggestions={
 cash:'تشمل مشاهدة القاصة العمليات المالية الممنوحة أدناه.',
 profitSettlement:'يشمل طلب التسوية الاطلاع على أرباح المستخدم.',
 customerReconcile:'تتطلب المطابقة فتح كشف حساب العميل.',
 stockAdjust:'تشمل تسوية الرصيد المخزون وحركة المواد.',
 wholesalePricingManage:'يستطيع تعديل القوائم الثلاث لجميع المستخدمين.',
 exchangeRateEdit:'يشمل التعديل مشاهدة سعر الصرف.',
 tahseelDefaults:'يشمل التحصيل الكامل وتعديل نسبة الربح.'
};

export function AccessChanges({before,after,warehouses,users,preview=false}){
 const differences=accessDifferences(before,after,warehouses,users);
 if(!differences.length)return <p className="uaHint">{preview?'لم تتغيّر صلاحيات الحساب.':'حُدّثت الإعدادات دون تغيير الصلاحيات الظاهرة.'}</p>;
 return <section className="uaChanges">
  {preview&&<h3><AppIcon name="shield" size={18}/>التغييرات قبل الحفظ</h3>}
  <dl>{differences.map(d=><div className="uaChange" key={d.label} data-change={d.kind}>
   <dt>{d.label}</dt>
   {d.items?<dd><ul>{d.items.map(label=><li key={label}>{label}</li>)}</ul></dd>:
    <dd><span><small>قبل</small>{d.before}</span><span><small>بعد</small>{d.after}</span></dd>}
  </div>)}</dl>
 </section>;
}

function AccessHistory({entries,warehouses,users}){
 const [open,setOpen]=useState(false);
 if(!Array.isArray(entries)||!entries.length)return null;
 return <details className="uaHistory" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>آخر تغييرات الصلاحيات ({entries.length})<AppIcon name="chevron" size={16}/></summary>
  {open&&entries.map((entry,i)=><article key={entry.at+i}>
   <header><b>{entry.actor}</b><span>{accessSources[entry.source]}</span><time dateTime={entry.at}>{timeFormat.format(new Date(entry.at))}</time></header>
   <AccessChanges before={entry.before} after={entry.after} warehouses={warehouses} users={users}/>
  </article>)}
 </details>;
}

export function UserDirectory({users,warehouses,history,icons,loading,query,onQuery,status,onStatus,category,onCategory,onNew,onEdit,onRemove,onDebt,actorId,onRefresh}){
 const rows=useMemo(()=>users.map(user=>({user,summary:describeAccess(user,warehouses,users)})),[users,warehouses]);
 const shown=filterAccounts(rows,{query,status,category});
 const filtered=query||status!=='all'||category!=='all';
 return <>
  <header className="uaTitle"><div><h1>حسابات الفريق</h1><p>الصلاحيات وقوائم الأسعار والمخازن</p></div>
   <button type="button" className="uaPrimary" onClick={onNew} disabled={loading}><AppIcon name="userAdd" size={19}/>إضافة مستخدم</button>
  </header>
  <section className="uaDirectory" aria-label="دليل المستخدمين" aria-busy={loading}>
   <div className="uaDirectoryTools">
    <header><h2>دليل المستخدمين</h2>
     <button type="button" disabled={loading} onClick={onRefresh} aria-label="تحديث دليل المستخدمين"><AppIcon name="refresh" size={17}/>تحديث</button>
    </header>
    <div className="uaFilters">
     <label className="uaSearch"><AppIcon name="search" size={18}/><input aria-label="بحث المستخدمين" type="search" value={query} onChange={e=>onQuery(e.target.value)} placeholder="الاسم أو الهاتف أو المخزن"/></label>
     <label className="uaFilter"><span>الصلاحية</span><select aria-label="تصفية حسب الصلاحية" value={category} onChange={e=>onCategory(e.target.value)}>{categories.map(([id,text])=><option key={id} value={id}>{text}</option>)}</select></label>
     <label className="uaFilter"><span>حالة الحساب</span><select aria-label="حالة الحساب" value={status} onChange={e=>onStatus(e.target.value)}><option value="all">جميع الحالات</option><option value="active">فعّال</option><option value="inactive">موقوف</option></select></label>
    </div>
    <div className="uaCount" role="status">{loading?'جارٍ تحميل الحسابات…':<>عرض {shown.length} من {users.length} حساب</>}
     {filtered&&<button type="button" onClick={()=>{onQuery('');onStatus('all');onCategory('all');}}>مسح التصفية</button>}
    </div>
   </div>
   {!loading&&<><ul className="uaUserList">{shown.map(({user,summary:s})=>{
    const name=userDisplayName(user);
    return <li data-user-id={user.id} key={user.id}>
     <header className="uaUserHead">
      <div className="uaUserIdentity"><span className={'uaAvatar ua-'+s.role}><AppIcon name={icons[s.role]} size={21}/></span>
       <div><h3 dir="auto">{name}</h3><small>{s.roleLabel} {user.username&&<> · <bdi dir="ltr">@{user.username}</bdi></>}</small></div>
      </div>
      <span className={'uaStatus '+(s.active?'uaActive':'uaInactive')}>{s.active?'فعّال':'موقوف'}</span>
     </header>
     <dl className="uaUserFacts">
      <div><dt><AppIcon name="receipt" size={16}/>البيع</dt>
       <dd>{s.wholesale&&<span className="uaListBadge" data-tier={s.wholesale}>قائمة {priceListLabels[s.wholesale]}</span>}
        {s.system&&<span className="uaSystemBadge">المفرد للمنظومات</span>}{!s.sales&&(s.viewOnly?'مشاهدة فقط':'دون صلاحية بيع')}</dd>
      </div>
      <div><dt><AppIcon name="warehouse" size={16}/>المخازن</dt><dd>{s.warehouse}</dd></div>
      {(s.prices||s.role!=='installer'||user.permissions?.stock)&&<div><dt><AppIcon name="eye" size={16}/>أسعار العرض</dt><dd>{s.prices||'دون أسعار'}</dd></div>}
      {s.basis&&s.sales&&<div><dt><AppIcon name="coins" size={16}/>أساس الربح</dt><dd>{s.basis}</dd></div>}
      {s.teamText&&<div><dt><AppIcon name="tools" size={16}/>المهندسون</dt><dd>{s.teamText}</dd></div>}
     </dl>
     <AccessHistory entries={history[user.id]} warehouses={warehouses} users={users}/>
     <div className="uaRowActions">
      <button type="button" className="uaPrimary uaRightsLink" onClick={()=>onEdit(user,1)}><AppIcon name="shield" size={17}/>تعديل الصلاحيات</button>
      <button type="button" onClick={()=>onEdit(user,0)}><AppIcon name="edit" size={16}/>تعديل البيانات</button>
      {!['installer','warehouse'].includes(s.role)&&<button type="button" className="uaDebtLink" onClick={()=>onDebt(user)}><AppIcon name="wallet" size={15}/>سقف الدين</button>}
      {user.id!==actorId&&<button type="button" className="uaQuietDanger" onClick={()=>onRemove(user)}>حذف</button>}
     </div>
     {user.phone&&<PhoneActions phone={user.phone} label={name}/>}
    </li>;
   })}</ul>{!shown.length&&<p className="uaEmpty">{users.length?'لا يوجد حساب يطابق البحث.':'لا توجد حسابات في الدليل.'}</p>}</>}
  </section>
 </>;
}

function PermissionCheck({option,value,effective,onChange}){
 const [key,label]=option;
 const included=key==='installations'&&value.system===true;
 const blocked=key==='stockCost'&&value.profitUsesWholesalePrice===true;
 const hint=included?'مشمولة مع بيع المنظومات':blocked?'الكلفة محجوبة عند احتساب الربح بالسعر المقرّر':suggestions[key];
 return <label className="uaCheck">
  <input type="checkbox" data-permission={key} disabled={included||blocked} checked={effective[key]===true}
   onChange={e=>onChange(changeAccountPermission(value,key,e.target.checked))}/>
  <span>{key==='stockWholesalePrice'?'سعر '+accountListLabel(value):label}
   {hint&&<small className="uaIncluded">{hint}</small>}
  </span>
 </label>;
}

export function CustomPermissions({value,onChange,onReset,children}){
 const [query,setQuery]=useState(''),[onlySelected,setOnlySelected]=useState(false);
 const effective=effectiveCustomGrants(value),selected=selectedPermissionLabels('user',value).length;
 const filtered=!!query.trim()||onlySelected;
 const groups=filterPermissionGroups(value,query,onlySelected);
 const check=option=><PermissionCheck key={option[0]} option={option} value={value} effective={effective} onChange={onChange}/>;
 const sales=groups.flatMap(g=>g.matching).filter(([key])=>salesKeys.includes(key));
 const controls=matchPricingControls(query,onlySelected,value);
 const showList=children&&(controls.list||sales.some(([key])=>key==='sale'));
 return <>
  <div className="uaPermissionTools">
   <label className="uaSearch"><AppIcon name="search" size={17}/><input type="search" aria-label="بحث في الصلاحيات" value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث عن صلاحية، مثل التسديد"/></label>
   <button type="button" aria-pressed={onlySelected} onClick={()=>setOnlySelected(!onlySelected)}>المحددة فقط ({selected})</button>
   {filtered&&<button type="button" className="uaClear" onClick={()=>{setQuery('');setOnlySelected(false);}}>عرض الكل</button>}
  </div>
  {!groups.length&&!controls.basis&&!showList&&<p className="uaEmpty" role="status">{onlySelected&&!selected?'لا توجد صلاحيات محددة.':'لا توجد صلاحية مطابقة.'}</p>}
  {!filtered&&<p className="uaHint">صلاحيات المبيعات والعملاء والتسديدات والأرباح تخص سجلات المستخدم.</p>}
  {!!sales.length&&<fieldset className="uaAccessCard uaChannelChecks">
   <legend><AppIcon name="receipt" size={17}/>نوع البيع المسموح</legend>
   <div className="uaScopeOptions">{sales.map(check)}</div>
   {!filtered&&<p className="uaHint">يمكن اختيار النوعين معاً أو تركهما فارغين لمنع البيع.</p>}
  </fieldset>}
  {showList&&children}
  {controls.basis&&<fieldset className="uaProfitBasis">
   <legend>أساس ربح الفواتير الجديدة</legend>
   <label className="uaCheck"><input type="checkbox" data-permission="profitUsesWholesalePrice" checked={value.profitUsesWholesalePrice===true}
    onChange={e=>onChange(changeAccountPermission(value,'profitUsesWholesalePrice',e.target.checked))}/>
    احتساب الربح حسب السعر المقرّر لكل نوع بيع</label>
   <p>{value.profitUsesWholesalePrice?'يعتمد الربح على قائمة الجملة المختارة أو سعر المفرد للمنظومات. عند غياب سعر مفعّل تُستخدم الكلفة الحالية.':'يعتمد الربح على الكلفة الفعلية للمواد.'}</p>
   {(value.profitUsesWholesalePrice||value.stockCost)&&<p>{value.profitUsesWholesalePrice?'يُحجب سعر الكلفة عن الأرصدة والبحث.':'عند تفعيل السعر المقرّر ستُلغى صلاحية عرض الكلفة في الأرصدة والبحث.'}</p>}
   <p>تحتفظ الفواتير والتسويات السابقة بأرقامها.</p>
  </fieldset>}
  <div className="uaPermissionGroups">{groups.map(group=>{
   const options=group.matching.filter(([key])=>!salesKeys.includes(key));
   if(!options.length)return null;
   const total=group.options.filter(([key])=>!salesKeys.includes(key));
   const count=total.filter(([key])=>effective[key]===true).length;
   return <details key={group.title+filtered} className="uaPermissionGroup" open={filtered||undefined}>
    <summary><AppIcon name={group.icon} size={19}/><b>{group.title}</b><small>{count} من {total.length}</small><AppIcon name="chevron" size={15}/></summary>
    {group.priceControls&&<p className="uaHint uaPriceNote">عرض الأسعار في الأرصدة والبحث مستقل عن حق البيع وأساس الربح.</p>}
    <div>{options.map(check)}</div>
   </details>;
  })}</div>
  {!filtered&&<div className="uaPermissionBar"><span>الصلاحيات المحددة <b>{selected}</b> من {permissionGroups.reduce((n,g)=>n+g.options.length,0)}</span><button type="button" className="uaQuietDanger" onClick={onReset}>تصفير الصلاحيات</button></div>}
 </>;
}
