'use client';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {saveRequest} from './save-request.mjs';
import AppIcon from './app-icons';
import MoneyInput from './money-input';
import {userDisplayName} from './user-name-utils.mjs';
import {debtStatus,validDebtLimit} from './debt-limit-utils.mjs';
import {Dinar} from './customer-debt-notice';

export default function UserDebtLimits({initialUser,users,onExit}){
 const [owner,setOwner]=useState(initialUser.id),[rows,setRows]=useState(null),[reload,setReload]=useState(0);
 const [error,setError]=useState('');
 useEffect(()=>{
  let live=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  setRows(null);setError('');
  async function load(){
   try{
    const {data,error}=await supabase.rpc('solar_user_debt_limits').abortSignal(controller.signal);
    if(error||!Array.isArray(data))throw error||new Error();
    if(live)setRows(data);
   }catch{if(live)setError('تعذّر تحميل الديون. أعد المحاولة.');}
   finally{clearTimeout(timer);}
  }
  void load();
  return ()=>{live=false;clearTimeout(timer);controller.abort();};
 },[reload]);
 const row=rows?.find(r=>r.userId===owner),user=users.find(u=>u.id===owner);
 const eligible=users.filter(u=>['admin_staff','user'].includes(u.user_type)||u.id===owner||rows?.some(r=>r.userId===u.id&&(r.limitIQD!=null||r.usedIQD>0)));
 if(!row||!user)return <div className="uaPanel debtAdmin" role="status">
  <button type="button" onClick={onExit}>رجوع إلى المستخدمين</button>
  {!rows&&!error?<p>جارٍ تحميل أرصدة الزبائن…</p>:<><p>{error||'تعذّر العثور على حساب المستخدم.'}</p>
   <button type="button" onClick={()=>setReload(n=>n+1)}>إعادة المحاولة</button></>}
 </div>;
 return <LimitEditor key={owner+'-'+reload} {...{row,user,users:eligible,onExit,setOwner,setRows}} onRefresh={()=>setReload(n=>n+1)}/>;
}

function LimitEditor({row,user,users,onExit,setOwner,onRefresh,setRows}){
 const [enabled,setEnabled]=useState(row.limitIQD!=null),[input,setInput]=useState(String(row.limitIQD??''));
 const [saving,setSaving]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState(''),[outdated,setOutdated]=useState(false);
 const attempt=useRef(null),lock=useRef(false);
 const current=debtStatus(row.limitIQD,row.usedIQD);
 const valid=!enabled||validDebtLimit(input),amount=enabled?Number(input):null;
 const next=enabled&&valid?debtStatus(amount,row.usedIQD):null;
 const changed=valid&&row.limitIQD!==amount;
 const frozen=saving||!!attempt.current;
 function clear(){setNotice('');setError('');}
 async function save(event){
  event.preventDefault();
  if(lock.current||!changed||outdated)return;
  lock.current=true;setSaving(true);clear();
  const request=attempt.current||{target_user:user.id,amount,expected_revision:row.revision,request_id:crypto.randomUUID()};
  attempt.current=request;
  try{
   const {data,error}=await saveRequest(signal=>supabase.rpc('solar_set_user_debt_limit',request).abortSignal(signal));
   if(error)throw error;
   const updated=Array.isArray(data)&&data.find(x=>x.userId===user.id);
   if(!updated)throw new Error();
   attempt.current=null;setRows(data);setEnabled(updated.limitIQD!=null);setInput(String(updated.limitIQD??''));
   if(updated.limitIQD!==request.amount)setError('عُدّل السقف مجدداً. يظهر آخر سقف معتمد.');
   else setNotice(amount==null?'تم إلغاء سقف الدين.':'تم حفظ سقف الدين للمستخدم.');
  }catch(e){
   if(e.code){attempt.current=null;setOutdated(e.code==='PT409');setError(e.message||'تعذّر الحفظ.');}
   else setError('لم يصل تأكيد الحفظ. أعد التأكيد بنفس البيانات.');
  }finally{lock.current=false;setSaving(false);}
 }
 return <div className="debtAdmin">
  <header className="debtAdminTitle">
   <button type="button" disabled={frozen} onClick={onExit}><AppIcon name="arrow" size={17}/>الدليل</button>
   <h1>سقف الدين</h1>
   <button type="button" disabled={frozen} onClick={onRefresh} aria-label="تحديث السقف والأرصدة"><AppIcon name="refresh" size={18}/></button>
  </header>
  <label className="debtUserChoice">المستخدم المسؤول عن الزبائن
   <select value={user.id} disabled={frozen} onChange={e=>setOwner(e.target.value)}>
    {users.map(u=><option key={u.id} value={u.id}>{userDisplayName(u)}{u.active?'':' · موقوف'}</option>)}
   </select>
  </label>
  <section className="debtOverview" aria-label="ديون الزبائن">
   <header><span>مجموع ديون الزبائن</span><span>عدد المدينين {row.debtorCount}</span></header>
   <strong data-testid="debt-total"><Dinar amount={row.usedIQD}/></strong>
   <div className="debtSplit">
    <div>زبائن الجملة<b><Dinar amount={row.wholesaleIQD}/></b></div>
    <div>زبائن المنظومات<b><Dinar amount={row.systemsIQD}/></b></div>
   </div>
   <div className="debtCapacity" data-state={!current?'open':current.excess?'excess':!current.available?'full':'ready'}>
    <div><span>السقف الحالي</span><b>{current?<Dinar amount={current.limit}/>:'دون سقف'}</b></div>
    {current&&<><div className="debtMeter" aria-hidden="true"><i style={{width:current.ratio+'%'}}/></div>
     <div><span>{current.excess?'التجاوز الحالي':'المتاح للبيع الآجل'}</span><b><Dinar amount={current.excess||current.available}/></b></div></>}
   </div>
  </section>
  <form className="debtAdminForm" onSubmit={save}>
   <h2>تحديد سقف الدين</h2>
   <p>سقف واحد للجملة والمنظومات. لا يُخصم رصيد زبون دائن من دين زبون آخر.</p>
   <label className="debtEnable"><input type="checkbox" checked={enabled} disabled={frozen||outdated}
    onChange={e=>{setEnabled(e.target.checked);clear();}}/>تفعيل سقف الدين لهذا المستخدم</label>
   {enabled&&<label>سقف الدين بالدينار العراقي
    <MoneyInput inputMode="numeric" placeholder="مثال 10,000,000" aria-label="سقف الدين بالدينار العراقي"
     disabled={frozen||outdated} value={input} onChange={v=>{setInput(v);clear();}} required/>
   </label>}
   {enabled&&!valid&&input!==''&&<p className="debtWarning" role="alert">أدخل مبلغاً صحيحاً بالدينار دون كسور.</p>}
   {changed&&<div className="debtChange" role="status">
    {!enabled?'بعد الحفظ لن يكون لهذا المستخدم سقف دين.':<>
     {next.excess>0?<span>الدين الحالي أعلى من السقف المقترح بمقدار <Dinar amount={next.excess}/>. تبقى الديون مسجّلة وتتوقف زيادتها.</span>:
      <span>المتاح بعد تعديل السقف <strong><Dinar amount={next.available}/></strong></span>}
     {amount===0&&<span>السقف صفر يمنع أي زيادة في الدين.</span>}
    </>}
   </div>}
   <p className="debtPolicy"><AppIcon name="info" size={17}/>عند بلوغ السقف يبقى البيع النقدي والتسديد متاحين.</p>
   {error&&<p className="debtWarning" role="alert">{error}</p>}
   {notice&&<p className="debtSuccess" role="status"><AppIcon name="check" size={17}/>{notice}</p>}
   {outdated?<button type="button" className="uaPrimary" onClick={onRefresh}>تحميل السقف الحالي</button>:
    <button type="submit" className={'uaPrimary'+(enabled?'':' debtDisable')} disabled={!changed||saving}>
     {saving?'جارٍ الحفظ…':attempt.current?'إعادة تأكيد الحفظ':!enabled&&current?'إلغاء سقف الدين':'حفظ سقف الدين'}
    </button>}
   {row.changedAt&&<small>آخر تعديل {row.changedBy&&'بواسطة '+row.changedBy+' · '}
    <bdi>{new Date(row.changedAt).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'})}</bdi>
   </small>}
  </form>
 </div>;
}
