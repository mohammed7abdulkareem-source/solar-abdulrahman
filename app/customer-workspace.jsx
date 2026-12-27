'use client';
import {userDisplayName} from './user-name-utils.mjs';

import dynamic from 'next/dynamic';
import {documentSection} from './document-section';
import CustomerDirectory from './customer-directory.jsx';
import {directoryFailure} from './customer-directory.mjs';
import {useEffect,useRef,useState} from 'react';
import MoneyInput from './money-input';
import AppIcon from './app-icons';
const CustomerAccountView=dynamic(()=>documentSection(import('./customer-account-view')),{loading:()=> <p className="miniEmpty" role="status">جارٍ فتح الحساب…</p>});
const CustomerOwnerTransfer=dynamic(()=>import('./customer-owner-transfer'));
import {customerAccount} from './compact-party-utils.mjs';
import {salesRole} from './sales-roles.mjs';
import {canOpenPage,representativeCustomerType} from './access-utils.mjs';
const CustomerAccountMatch=dynamic(()=>import('./reconciliation-workspace').then(m=>m.CustomerAccountMatch));
import {checkCustomer,customerDirectory,customerRecord,saveCustomer} from './customer-store.mjs';
import {customerMatches,customerNameKey,customerPhoneKey,filteredCustomers,validOpening} from './customer-utils.mjs';
import {money} from './reconciliation-utils.mjs';

const emptyForm=profile=>({name:'',phone:'',customerType:representativeCustomerType(profile)||'system',ownerId:profile.id,opening:false,amount:'',direction:'1'});
function editForm(record,profile){
 return {name:record.name,phone:record.phone,customerType:record.customerType,ownerId:record.ownerId||profile.id,
  opening:Number(record.openingBalance)!==0,amount:record.openingBalance?String(Math.abs(record.openingBalance)):'',
  direction:record.openingBalance<0?'-1':'1'};
}
const typeLabel=type=>type==='wholesale'?'بيع جملة':'منظومات';
export default function CustomerWorkspace({profile,staff=[],revision=0,onChanged,onPayment,onSale,onFollowInstallation,renderSaleEditor,onDeleteInvoice,initialAccountId=null,initialCreate=false}){
 const [records,setRecords]=useState([]),[form,setForm]=useState(()=>emptyForm(profile)),[editing,setEditing]=useState(null),[detail,setDetail]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[editingId,setEditingId]=useState(null),[filters,setFilters]=useState({}),[error,setError]=useState(''),[notice,setNotice]=useState(''),[lookup,setLookup]=useState(null),[directoryError,setDirectoryError]=useState(''),[uncertain,setUncertain]=useState(false);
 const attempt=useRef(null),generation=useRef(0),panel=useRef(null),detailGeneration=useRef(0);
 const [editorOpen,setEditorOpen]=useState(()=>initialCreate&&!initialAccountId&&canOpenPage(profile,'customerCreate'));
 const directoryRead=useRef(null),listPosition=useRef(0);
 const [openingInitial,setOpeningInitial]=useState(Boolean(initialAccountId));
 const repType=representativeCustomerType(profile),fixedRole=salesRole(profile);
 const isAdmin=!!profile.is_admin,canManage=isAdmin||(!fixedRole&&profile.permissions?.customers===true);
 const edited=editing&&Object.entries(editForm(editing,profile)).some(([key,value])=>form[key]!==value);
 async function load(){
  directoryRead.current?.abort();
  const controller=new AbortController();
  directoryRead.current=controller;
  const n=++generation.current;setLoading(true);setDirectoryError('');
  try{const data=await customerDirectory(controller.signal);if(n===generation.current)setRecords(data);}
  catch(e){if(n===generation.current){setDirectoryError(directoryFailure(e));setRecords([]);}}
  finally{if(n===generation.current)setLoading(false);}
 }
 const needsDirectory=!openingInitial&&!detail&&(!editorOpen||(!editing&&customerNameKey(form.name).length>=2));
 useEffect(()=>{
  if(!needsDirectory){setLoading(openingInitial);return;}
  void load();
  return()=>{generation.current++;directoryRead.current?.abort();};
 },[revision,needsDirectory,openingInitial]);
 useEffect(()=>{if(initialAccountId)showAccount(initialAccountId);return()=>{detailGeneration.current++;};},[initialAccountId]);
 const checkName=editing&&customerNameKey(form.name)===customerNameKey(editing.name)?'':form.name;
 const checkPhone=editing&&customerPhoneKey(form.phone)===customerPhoneKey(editing.phone)?'':form.phone;
 const lookupKey=JSON.stringify([checkName,checkPhone,editing?.id??null]);
 const needsLookup=!!(checkName.trim()||checkPhone.trim());
 const checking=needsLookup&&lookup?.key!==lookupKey;
 const checked=lookup?.key===lookupKey?lookup.rows:[];
 const checkError=lookup?.key===lookupKey&&lookup.failed;
 useEffect(()=>{
  if(!needsLookup)return;
  let live=true;
  const timer=setTimeout(async()=>{
   try{const rows=await checkCustomer(checkName,checkPhone,editing?.id);if(live)setLookup({key:lookupKey,rows});}
   catch{if(live)setLookup({key:lookupKey,rows:[],failed:true});}
  },250);
  return()=>{live=false;clearTimeout(timer);};
 },[checkName,checkPhone,editing?.id,lookupKey,needsLookup]);
 const exact=customerMatches(records,checkName,checkPhone,editing?.id);
 const duplicates=[...checked,...exact.filter(c=>!checked.some(x=>String(x.id)===String(c.id))).map(c=>({id:c.id,name:c.name,reason:'name'}))];
 const similar=form.name.trim().length>=2?filteredCustomers(records,form.name).filter(c=>String(c.id)!==String(editing?.id)&&!duplicates.some(x=>String(x.id)===String(c.id))).slice(0,3):[];
 const signed=form.opening?Number(form.amount)*Number(form.direction):0;
 const proposedBalance=Number(editing?.balance||0)-Number(editing?.openingBalance||0)+signed;
 const change=(key,value)=>{setForm(f=>({...f,[key]:value}));setError('');setNotice('');};
 function cancel(){if(uncertain)return;setEditorOpen(false);detailGeneration.current++;setEditing(null);setForm(emptyForm(profile));setError('');setNotice('');attempt.current=null;}
 function evictDeniedAccount(id){
  setRecords(current=>current.filter(row=>String(row.id)!==String(id)));
  setDetail(null);setEditing(null);setEditorOpen(false);setForm(emptyForm(profile));
  if(needsDirectory)void load();
 }
 async function edit(id){
  if(busy||uncertain||!canManage)return;
  const n=++detailGeneration.current;setEditingId(id);setError('');setNotice('');
  try{const record=await customerRecord(id);if(n!==detailGeneration.current)return;setEditorOpen(true);setDetail(null);setEditing(record);setForm(editForm(record,profile));attempt.current=null;panel.current?.scrollIntoView({behavior:'smooth',block:'start'});}
  catch(e){if(n===detailGeneration.current){if(e.code==='42501')evictDeniedAccount(id);setError(e.message||'تعذر فتح تعديل الزبون');}}
  finally{if(n===detailGeneration.current)setEditingId(null);}
 }
 async function refresh(){if(uncertain)return;setError('');await load();if(editing)await edit(editing.id);}
 async function changed(){
  try{await Promise.all([load(),onChanged?.(true)]);}
  catch{setDirectoryError('تعذّر تحديث بقية بيانات البرنامج بعد الحفظ.');}
 }
 async function submit(event){
  event.preventDefault();if(busy||(!uncertain&&duplicates.length))return;setError('');setNotice('');
  if(customerNameKey(form.name).length<2){setError('اكتب اسم الزبون كاملاً');return;}
  if(form.opening&&(form.amount===''||!validOpening(signed))){setError('أدخل مبلغاً افتتاحياً صحيحاً');return;}
  const payload={id:editing?.id||attempt.current?.id||Date.now(),name:form.name.trim(),phone:form.phone.trim(),customerType:repType||form.customerType,...(editing?{}:{ownerId:form.ownerId||profile.id}),...(!fixedRole&&(editing||form.opening)?{openingBalance:signed}:{}),...(editing?{token:editing.token}:{})};
  if(attempt.current)attempt.current.id=payload.id;
  setBusy(true);setUncertain(false);
  try{
   const saved=await saveCustomer(attempt,editing?'update':'create',payload);
   if(!editing){
    setRecords(current=>[saved,...current.filter(row=>String(row.id)!==String(saved.id))]);
    setFilters({});
   }
   setForm(emptyForm(profile));setEditing(null);setEditorOpen(false);setDetail(null);
   setNotice(editing?'تم حفظ بيانات الزبون وتعديل الرصيد الافتتاحي في الحساب.':'تم تسجيل الزبون «'+saved.name+'».');
   void changed();
  }
  catch(e){setError(e.message||'تعذر تأكيد الحفظ. أعد المحاولة بنفس البيانات.');if(attempt.current){attempt.current.id=payload.id;setUncertain(true);}}
  finally{setBusy(false);}
 }
 async function showAccount(id){
  if(busy)return;
  if(!detail)listPosition.current=window.scrollY;
  const request=++detailGeneration.current;
  setEditingId(id);setEditorOpen(false);setError('');
  setDetail(current=>String(current?.id)===String(id)?current:null);
  try{
   const record=await customerRecord(id);
   if(String(record?.id)!==String(id))throw new Error('تعذر تأكيد حساب العميل المحدد. أعد المحاولة.');
   if(request===detailGeneration.current){setDetail(record);if(!detail)window.scrollTo({top:0,behavior:'instant'});}
  }catch(e){
   if(request===detailGeneration.current){if(e.code==='42501')evictDeniedAccount(id);else if(e.code)setDetail(null);setError(e.message||'تعذر فتح الحساب');}
  }finally{if(request===detailGeneration.current){setEditingId(null);setOpeningInitial(false);}}
 }
 function closeAccount(){detailGeneration.current++;setDetail(null);setEditingId(null);requestAnimationFrame(()=>window.scrollTo({top:listPosition.current,behavior:'instant'}));}
 async function refreshAccountAfterSave(){
  const request=detailGeneration.current;
  await changed();
  if(detail&&request===detailGeneration.current)await showAccount(detail.id);
 }
 async function remove(record){
  if(busy||uncertain||!canManage||!confirm('حذف الزبون '+record.name+'؟ لا يمكن حذف زبون لديه حركات حساب.'))return;
  setBusy(true);setError('');try{const latest=await customerRecord(record.id);await saveCustomer(attempt,'delete',{id:latest.id,token:latest.token});if(editing?.id===record.id)cancel();setDetail(null);setNotice('تم حذف الزبون الخالي من الحركات.');await changed();}catch(e){setError(e.message||'تعذر الحذف');if(attempt.current){setUncertain(true);setError('لم يتأكد رد الحذف. حدّث الصفحة وتحقق من وجود الزبون قبل أي عملية جديدة.');}}finally{setBusy(false);}
 }

 const alerts=<>{error&&<p className="miniAlert" role="alert">{error}</p>}{notice&&<p className="miniSuccess" role="status">{notice}</p>}</>;
 if(openingInitial)return <p className="miniEmpty" role="status">جارٍ فتح حساب العميل…</p>;
 if(detail&&!editorOpen){
  const wholesale=detail.customerType==='wholesale';
  return <div>{alerts}<CustomerAccountView key={detail.id} profile={profile} account={customerAccount(detail)}
   balanceStatus={editingId!=null?'loading':error?'error':'ready'} backLabel="رجوع إلى العملاء" onBack={closeAccount}
   onRefresh={()=>showAccount(detail.id)} onAccountChanged={refreshAccountAfterSave}
   onFollowInstallation={onFollowInstallation} renderSaleEditor={renderSaleEditor} onDeleteInvoice={onDeleteInvoice} onEdit={canManage?()=>edit(detail.id):undefined}
   onPayment={onPayment&&canOpenPage(profile,wholesale?'customerPayment':'systemPayment')?()=>onPayment(detail):undefined}
   onSale={onSale&&canOpenPage(profile,wholesale?'sale':'system')?()=>onSale(detail):undefined}
   renderMatch={canOpenPage(profile,'customerReconcile')?()=> <CustomerAccountMatch customerId={detail.id} onSaved={refreshAccountAfterSave}/>:undefined}/></div>;
 }
 if(editorOpen)return <section className="miniParty miniPartyEditor customerWorkspace"><header className="miniPageHead"><button type="button" className="miniIcon" aria-label="رجوع للعملاء" disabled={busy||uncertain} onClick={cancel}><AppIcon name="arrow" size={19}/></button><h1>{editing?'تعديل العميل':'إضافة زبون'}</h1><span/></header>{alerts}<div className="customerEditor" ref={panel}>   <form onSubmit={submit}><fieldset disabled={busy||uncertain}>
    <label>اسم الزبون <input aria-label="اسم الزبون" value={form.name} onChange={e=>change('name',e.target.value)} maxLength={150} placeholder="الاسم الكامل للزبون" autoFocus required/></label>
    <label>رقم الهاتف<input aria-label="رقم هاتف الزبون" value={form.phone} onChange={e=>change('phone',e.target.value)} maxLength={40} inputMode="tel" dir="ltr" placeholder="07xx xxx xxxx"/></label>
    {form.name.trim()||form.phone.trim()?<div className={'customerDuplicate '+(duplicates.length?'exists':'')} aria-live="polite">{uncertain?'أعد تأكيد نفس طلب الحفظ لمعرفة نتيجته.':checking?'جاري التحقق من التسجيل…':duplicates.length?<><strong>هذا الزبون مسجّل مسبقاً</strong><span>{duplicates.some(d=>d.reason==='phone')?'رقم الهاتف مرتبط بزبون مسجّل.':'يوجد زبون بنفس الاسم؛ استخدم الحساب المسجّل.'}</span>{canManage&&duplicates.filter(d=>d.id!=null).slice(0,2).map(d=><button type="button" key={d.id} onClick={()=>edit(d.id)}>فتح الزبون المسجّل: {d.name}</button>)}{duplicates.some(d=>d.id==null)&&<span>الحساب لدى مستخدم آخر؛ راجع الإدارة.</span>}</>:checkError?'تعذر التحقق المباشر؛ سيُفحص التكرار عند الحفظ.':form.name.trim()?'✓ لا يوجد تسجيل مطابق ضمن نتائج الفحص.':'ابحث بالاسم أو الهاتف قبل الإضافة.'}</div>:null}
    {canManage&&!duplicates.length&&similar.length>0&&<div className="customerSimilar"><b>أسماء مشابهة — تأكد قبل الإضافة</b>{similar.map(c=><button type="button" key={c.id} onClick={()=>edit(c.id)}>{c.name}<span>فتح الحساب ←</span></button>)}</div>}
    <label>نوع الزبون<select aria-label="نوع الزبون" value={repType||form.customerType} disabled={!!repType} onChange={e=>change('customerType',e.target.value)}>
     {repType!=='wholesale'&&<option value="system">مفرد · منظومات</option>}
     {repType!=='system'&&<option value="wholesale">جملة · بيع جملة</option>}
    </select></label>
    {!isAdmin&&<div className="customerOwnershipNote"><strong>يتبع حسابك تلقائياً</strong><span>{userDisplayName(profile)}</span></div>}{isAdmin&&!editing&&<label>المستخدم المسؤول<select aria-label="المستخدم المسؤول عن الزبون" value={form.ownerId} onChange={e=>change('ownerId',e.target.value)}>{[...new Map([{id:profile.id,display_name:userDisplayName(profile,'حسابي')},...staff.filter(u=>u.active!==false&&!['installer','warehouse'].includes(u.user_type))].map(u=>[u.id,u])).values()].map(u=><option key={u.id} value={u.id}>{userDisplayName(u,'مستخدم')}</option>)}</select></label>}
    {!fixedRole&&<section className={'customerOpening '+(form.opening?'enabled':'')}><label className="customerCheck"><input aria-label="رصيد افتتاحي إن وجد" type="checkbox" checked={form.opening} onChange={e=>change('opening',e.target.checked)}/><span><strong>رصيد افتتاحي</strong><small>حساب سابق على بداية التعامل</small></span></label>{form.opening&&<div className="customerOpeningFields"><label>مبلغ الرصيد الافتتاحي · د.ع<MoneyInput aria-label="مبلغ الرصيد الافتتاحي" value={form.amount} onChange={v=>change('amount',v)} placeholder="مثال: 2,000,000" required/></label><label>اتجاه الرصيد<select aria-label="اتجاه الرصيد الافتتاحي" value={form.direction} onChange={e=>change('direction',e.target.value)}><option value="1">لنا على العميل</option><option value="-1">للعميل عندنا</option></select></label></div>}{editing&&<div className="openingEditSummary"><span>الافتتاحي المسجل <b>{money(Math.abs(editing.openingBalance))} د.ع {editing.openingBalance<0?'للعميل':'لنا'}</b></span><span>الرصيد الكلي بعد الحفظ <b>{money(Math.abs(proposedBalance))} د.ع {proposedBalance<0?'للعميل':'لنا'}</b></span><small>تعديل الافتتاحي يصحح الحساب ويحفظ سجل التغيير.</small></div>}</section>}
   </fieldset><div className="customerEditorActions"><button className="customerPrimary" disabled={busy||(!uncertain&&duplicates.length>0)} type="submit">{busy?'جاري الحفظ…':uncertain?'إعادة تأكيد الحفظ':editing?'حفظ التعديل والرصيد':'إضافة الزبون'}</button>{editing&&<button type="button" disabled={busy||uncertain} onClick={cancel}>إلغاء التعديل</button>}</div></form>
   {isAdmin&&editing&&<div className="customerEditorTransfer">
    <span>المسؤول الحالي <b>{editing.ownerName||'غير مسند'}</b></span>
    <CustomerOwnerTransfer key={editing.id} account={editing} disabled={busy||uncertain||edited} onSaved={async result=>{
     setNotice(result.message);setEditing(null);setForm(emptyForm(profile));void changed();await showAccount(result.id);
    }}/>
    {edited&&<small>احفظ تعديلات العميل قبل تحويله.</small>}
   </div>}
   {editing&&Number(editing.balance)===0&&!(editing.rows||[]).length&&<button type="button" className="miniDelete" disabled={busy||uncertain} onClick={()=>remove(editing)}>حذف العميل</button>}</div></section>;
 return <CustomerDirectory {...{records,isAdmin,busy,uncertain,editingId,loading,directoryError,alerts,
  refresh,showAccount,filters,setFilters}} startCreation={()=>{cancel();setDetail(null);setEditorOpen(true);}}/>;
}
