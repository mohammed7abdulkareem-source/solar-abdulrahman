'use client';
import dynamic from 'next/dynamic';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {saveRequest} from './save-request.mjs';
import {refreshAfterSave} from './data-refresh.mjs';
import CustomerPicker from './customer-picker';
import CustomerDebtNotice,{Dinar,useCustomerDebt} from './customer-debt-notice';
import {paymentPreview} from './debt-limit-utils.mjs';
import MoneyInput from './money-input';
import {fullPaymentAmount} from './payment-amount.mjs';
import ReportActions from './report-actions';
import {receiptNumber} from './supplier-utils.mjs';
import {paymentReason,systemPaymentDocument} from './system-payment-utils.mjs';
import {canReadPaymentKind} from './record-browser-utils.mjs';
import AppIcon from './app-icons';
import './customer-collection.css';

const CustomerPaymentHistory=dynamic(()=>import('./customer-payment-history'));
const PaymentHistory=dynamic(()=>import('./payment-history'));

function PaymentDocument({row,ledgerType,a4}){
 const doc=systemPaymentDocument({...row,ledgerType});
 return <ReportActions enabled html={a4(doc.title,doc.body,doc.total,doc.subtitle)}
  filename={doc.title+'-'+(row.draft?row.party+'-مسودة':receiptNumber(row))}/>;
}
function Step({number,children}){
 return <h2 className="collectionStep"><span>{number}</span>{children}</h2>;
}
function MovementReview({customer,charge,before,after,cashBefore,cashAfter,cashier,saved=false}){
 return <div className="collectionReview" data-charge={charge}>
  <div className="collectionReviewHead"><AppIcon name="user" size={17}/><bdi>{customer}</bdi></div>
  <div><span>الرصيد السابق</span><b><Dinar amount={before}/></b></div>
  <div className="collectionRemaining" aria-live="polite">
   <span>{after<0?'الرصيد الدائن بعد الحركة':charge?'الدين بعد الإضافة':'المتبقي بعد التسديد'}</span>
   <strong data-testid={saved?'system-saved-balance':'system-projected-balance'}><Dinar amount={Math.abs(after)}/></strong>
  </div>
  {charge?<p><AppIcon name="info" size={16}/>إضافة على الحساب دون حركة في القاصة.</p>:
   <><div className="collectionReviewHead"><AppIcon name="wallet" size={17}/>قاصة <bdi>{cashier}</bdi></div>
    {cashBefore!=null&&<div><span>الرصيد السابق</span><b><Dinar amount={cashBefore}/></b></div>}
    {cashAfter!=null&&<div><span>رصيد القاصة بعد القبض</span><strong><Dinar amount={cashAfter}/></strong></div>}
   </>}
 </div>;
}
function QuickDebtors({rows,select}){
 const [size,setSize]=useState(6);
 const due=useMemo(()=>rows.filter(c=>Number(c.balance)>0).sort((a,b)=>b.balance-a.balance),[rows]);
 if(!rows.length||rows.some(c=>c.balance==null))return null;
 return <section className="collectionPanel quickDebtors">
  <header><h2>حسابات بانتظار التسديد</h2><span>{due.length}</span></header>
  {due.length?<><p>مرتّبة حسب الدين من الأعلى إلى الأقل. اختر حساباً للتسديد.</p>
   <ul>{due.slice(0,size).map(row=><li key={row.id}>
    <button type="button" onClick={()=>select(String(row.id))}>
     <span><bdi>{row.name}</bdi><small>{row.owner_name||'غير مخصّص'}</small></span>
     <strong><Dinar amount={row.balance}/></strong>
    </button>
   </li>)}</ul>
   {size<due.length&&<button className="collectionDraft" type="button" onClick={()=>setSize(n=>n+10)}>عرض المزيد</button>}
  </>:<p>لا توجد ديون مستحقة على الزبائن ضمن صلاحياتك.</p>}
 </section>;
}
function SavedPayment({row,ledgerType,a4,onNext,onEdit}){
 const top=useRef(null);
 useEffect(()=>{top.current?.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});},[]);
 return <section className="collectionPanel collectionSaved" tabIndex={-1} ref={top}>
  <div className="collectionConfirmation" role="status">
   <span><AppIcon name="check" size={22}/></span>
   <h2>{row.cash?(ledgerType==='wholesale'?'تم حفظ تسديد الجملة':'تم حفظ تسديد المنظومات'):'تمت الإضافة على الحساب'}</h2>
   <p>وصل رقم <bdi>{receiptNumber(row)}</bdi> · <bdi>{new Date(row.date).toLocaleString('ar-IQ',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Baghdad'})}</bdi></p>
   <strong><Dinar amount={Math.abs(row.total)}/></strong>
  </div>
  <MovementReview customer={row.party} charge={!row.cash} before={row.oldBalance} after={row.remaining}
   cashier={row.cashOwnerName} cashBefore={row.cashBefore} cashAfter={row.cashAfter} saved/>
  <PaymentDocument row={row} ledgerType={ledgerType} a4={a4}/>
  <div className="collectionAfter">
   {onEdit&&<button type="button" onClick={onEdit}><AppIcon name="edit" size={17}/>تعديل هذا التسديد</button>}
   <button type="button" className="collectionSubmit" onClick={onNext}><AppIcon name="add" size={17}/>حركة جديدة</button>
  </div>
 </section>;
}

export default function SystemPayment({profile,onChanged,a4,ledgerType='system',initialCustomerId=''}){
 const wholesale=ledgerType==='wholesale';
 const contextRpc=wholesale?'solar_customer_payment_context':'solar_system_payment_context';
 const saveRpc=wholesale?'solar_customer_payment_save':'solar_system_payment_save';
 const [directory,setDirectory]=useState([]),[directoryLoading,setDirectoryLoading]=useState(true);
 const [customerId,setCustomerId]=useState(String(initialCustomerId)),[account,setAccount]=useState(null);
 const [amount,setAmount]=useState(''),[charge,setCharge]=useState(false),[reason,setReason]=useState('charge_extra_expense'),[notes,setNotes]=useState('');
 const [loading,setLoading]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[directoryError,setDirectoryError]=useState('');
 const [last,setLast]=useState(null),[draftDate,setDraftDate]=useState(''),[draftOpen,setDraftOpen]=useState(false);
 const [historyOpen,setHistoryOpen]=useState(false),[historyId,setHistoryId]=useState(null);
 const generation=useRef(0),pending=useRef(null),posting=useRef(false),directoryGeneration=useRef(0);
 const loadDirectory=useCallback(async()=>{
  const n=++directoryGeneration.current;setDirectoryLoading(true);setDirectoryError('');
  try{
   const {data,error}=await supabase.rpc(contextRpc,{customer_id:null});
   if(error)throw error;
   if(n===directoryGeneration.current)setDirectory(data.customers||[]);
  }catch(e){
   if(n===directoryGeneration.current){setDirectory([]);setDirectoryError(e.message||'تعذّر تحميل دليل الزبائن.');}
  }finally{if(n===directoryGeneration.current)setDirectoryLoading(false);}
 },[contextRpc]);
 const resetMovement=useCallback(()=>{
  setCharge(false);setReason('charge_extra_expense');setAmount('');setNotes('');setDraftOpen(false);setLast(null);
 },[]);
 const discardAccount=useCallback(id=>{
  setAccount(null);setCustomerId('');resetMovement();
  setDirectory(rows=>rows.filter(row=>String(row.id)!==String(id)));void loadDirectory();
 },[loadDirectory,resetMovement]);
 const load=useCallback(async()=>{
  const n=++generation.current;
  setAccount(null);
  if(!customerId){setLoading(false);return;}
  setLoading(true);
  try{
   const {data,error}=await supabase.rpc(contextRpc,{customer_id:Number(customerId)});
   if(error)throw error;
   if(String(data?.id)!==customerId||data.balance==null||!Number.isFinite(Number(data.balance))||!data.token)
    throw new Error('تعذّرت قراءة رصيد الزبون. حدّث الرصيد.');
   if(n===generation.current)setAccount(data);
  }catch(e){
   if(n===generation.current){
    if(e.code==='42501')discardAccount(customerId);
    setError(e.message||'تعذّر تحميل حساب الزبون.');
   }
  }finally{if(n===generation.current)setLoading(false);}
 },[customerId,contextRpc,discardAccount]);
 useEffect(()=>{void loadDirectory();return()=>{directoryGeneration.current++;};},[loadDirectory]);
 useEffect(()=>{void load();return()=>{generation.current++;};},[load]);
 const customer=directory.find(c=>String(c.id)===customerId);
 const value=Number(amount),balance=Number(account?.balance||0),limit=Math.max(0,balance);
 const preview=paymentPreview(balance,account?.cashBalance,value,charge);
 const debt=useCustomerDebt(profile,historyOpen||last?null:customerId,preview.change);
 const valid=!!account&&String(account.id)===customerId&&preview.valid&&(!charge||!!notes.trim())&&!debt.blocked;
 const frozen=saving||!!pending.current;
 const draft={draft:true,party:account?.name||'',total:-preview.change,date:draftDate,
  mode:charge?reason:'payment',oldBalance:balance,remaining:preview.balanceAfter,notes,
  creatorName:account?.creatorName,creatorPhone:account?.creatorPhone,cashOwnerName:account?.cashOwnerName};
 async function save(event){
  event.preventDefault();
  if(posting.current||saving||(!valid&&!pending.current))return;
  // A response can be lost after commit. A retry must use the same UUID and
  // exact payload even if the available ceiling has since changed.
  const request=pending.current||{request_id:crypto.randomUUID(),payload:{customerId:Number(customerId),
   invoiceId:null,amount:value,mode:draft.mode,notes,expectedToken:account.token}};
  pending.current=request;posting.current=true;setSaving(true);setError('');
  try{
   const {data,error}=await saveRequest(signal=>supabase.rpc(saveRpc,request).abortSignal(signal));
   if(error)throw error;
   if(!data?.id||data.remaining==null)throw new Error();
   pending.current=null;setLast(data);
   if(data.accountContext&&String(data.accountContext.id)===customerId)setAccount(data.accountContext);
   else refreshAfterSave(load);
   refreshAfterSave(loadDirectory);
   refreshAfterSave(onChanged,()=>setError('تم حفظ الوصل. تعذّر تحديث بقية الأقسام.'));
  }catch(e){
   if(e.code){
    pending.current=null;setError(e.message||'تعذّر الحفظ.');
    if(e.code==='42501')discardAccount(customerId);
    else if(['40001','PT409'].includes(e.code)){debt.refresh();await load();}
   }else setError('لم يصل تأكيد الحفظ. أعد التأكيد بنفس البيانات ولن يتكرر الوصل.');
  }finally{posting.current=false;setSaving(false);}
 }
 function choose(id){
  if(customerId===id)return;
  generation.current++;setCustomerId(id);setAccount(null);resetMovement();setError('');
 }
 function selectMode(add){
  if(add===charge)return;
  setCharge(add);setAmount('');setNotes('');setError('');setDraftOpen(false);
 }
 function refresh(){
  setError('');setDraftOpen(false);debt.refresh();void loadDirectory();void load();
 }
 function openHistory(id=null){setHistoryId(id);setHistoryOpen(true);window.scrollTo({top:0,behavior:'instant'});}
 function closeHistory(){setHistoryOpen(false);setHistoryId(null);resetMovement();refresh();window.scrollTo({top:0,behavior:'instant'});}
 const canHistory=canReadPaymentKind(profile,wholesale?'customer_payment':'system_payment');
 if(historyOpen&&canHistory)return wholesale?
  <CustomerPaymentHistory a4={a4} profile={profile} initialId={historyId} onChanged={onChanged} onBack={closeHistory}/>:
  <><div className="collectionHistoryTitle"><h2>سجل تسديدات المنظومات</h2><button type="button" onClick={closeHistory}>تسديد جديد</button></div>
   <PaymentHistory initialId={historyId} profile={profile} onChanged={onChanged} a4={a4} filterKind="system_payment"/></>;
 return <section className="customerCollection" dir="rtl">
  {(canHistory||!last)&&<header className="collectionHeader">
   {canHistory&&<button className="collectionHistory" type="button" disabled={frozen} onClick={()=>openHistory()}>
    <AppIcon name="receipt" size={17}/>{wholesale?'سجل التسديدات · تعديل وحذف':'سجل تسديدات المنظومات'}<AppIcon name="chevron" size={16}/>
   </button>}
   {!last&&<button type="button" disabled={loading||frozen} onClick={refresh} aria-label="تحديث الرصيد"><AppIcon name="refresh" size={19}/></button>}
  </header>}
  {directoryError&&!last&&<p role="alert" className="collectionError">{directoryError}<button type="button" onClick={loadDirectory}>إعادة تحميل الزبائن</button></p>}
  {last?<SavedPayment row={last} ledgerType={ledgerType} a4={a4} onEdit={canHistory?()=>openHistory(last.id):null}
   onNext={()=>{resetMovement();refresh();window.scrollTo({top:0,behavior:'instant'});}}/>:
   <form onSubmit={save} className="collectionForm">
    <fieldset disabled={frozen} className="collectionPanel collectionAccount">
     <Step number="1">حساب الزبون</Step>
     <CustomerPicker showDebt rows={directory} value={customerId} onChange={choose} loading={directoryLoading}/>
     {loading&&<p role="status">جارٍ تحميل رصيد الزبون…</p>}
     {!customerId&&!loading&&<p>اختر الزبون لعرض الرصيد وتسجيل الحركة على حسابه{wholesale?'.':' مباشرة دون تخصيصها لفاتورة واحدة.'}</p>}
     {account&&<div className="collectionBalance">
      <header><bdi>{account.name}</bdi><span>{wholesale?'جملة':'منظومات'}</span></header>
      <span>{balance<0?'رصيد دائن للزبون':balance===0?'الحساب مسدّد':'الدين المستحق'}</span>
      <strong data-testid="system-account-balance"><Dinar amount={Math.abs(balance)}/></strong>
      {customer?.owner_name&&<div><AppIcon name="user" size={16}/>مسؤول الحساب <bdi>{customer.owner_name}</bdi></div>}
     </div>}
    </fieldset>
    {!customerId&&!loading&&!directoryLoading&&!directoryError&&
     <QuickDebtors rows={directory} select={id=>{choose(id);window.scrollTo({top:0,behavior:'instant'});}}/>}
    {account&&<>
     <fieldset disabled={frozen} className="collectionPanel">
      <Step number="2">نوع الحركة والمبلغ</Step>
      <div className="collectionMode" role="group" aria-label={wholesale?'نوع حركة الجملة':'نوع حركة المنظومات'}>
       <button type="button" aria-pressed={!charge} onClick={()=>selectMode(false)}><AppIcon name="wallet" size={19}/>تسديد من الزبون</button>
       <button type="button" aria-pressed={charge} onClick={()=>selectMode(true)}><AppIcon name="document" size={19}/>إضافة على حسابه</button>
      </div>
      <p className="collectionHint" data-charge={charge}>{charge?'تزيد الإضافة رصيد الحساب دون قبض مبلغ في القاصة.':
       <>يقلّ دين الزبون ويُضاف المبلغ إلى قاصة <bdi>{account.cashOwnerName}</bdi>.</>}</p>
      {!charge&&!limit&&<p className="collectionWarning" role="status">لا يوجد دين مستحق للتسديد على هذا الحساب.</p>}
      <div className="collectionAmountLabel">
       <label htmlFor="collection-amount">{charge?'المبلغ المضاف':'مبلغ التسديد'}</label>
       {!charge&&<button type="button" disabled={!fullPaymentAmount(limit)} onClick={()=>{setAmount(fullPaymentAmount(limit));setError('');}}>كامل المبلغ</button>}
      </div>
      <div className="collectionAmount" data-error={preview.overpaid}>
       <MoneyInput id="collection-amount" aria-label={wholesale?'مبلغ حركة الجملة':'مبلغ حركة المنظومات'} value={amount}
        placeholder="0" required disabled={!charge&&!limit} onChange={v=>{setAmount(v);setError('');}}/>
       <span>د.ع</span>
      </div>
      {preview.overpaid?<p className="collectionError" role="alert">المبلغ أكبر من الرصيد المتاح للتسديد. الحد الأعلى <Dinar amount={limit}/></p>:
       amount!==''&&!preview.valid&&<p className="collectionError" role="alert">أدخل مبلغاً أكبر من صفر لا يتجاوز 1,000,000,000,000 د.ع.</p>}
      {charge&&<label>سبب الإضافة<select aria-label={wholesale?'سبب إضافة الجملة':'سبب إضافة المنظومات'} value={reason} onChange={e=>setReason(e.target.value)}>
       {['charge_extra_expense','charge_old_balance','charge_other'].map(r=><option key={r} value={r}>{paymentReason(r)}</option>)}
      </select></label>}
      <label>{charge?'تفاصيل الإضافة · مطلوبة':'ملاحظات التسديد · اختيارية'}
       <textarea aria-label={wholesale?'ملاحظات حركة الجملة':'ملاحظات حركة المنظومات'} value={notes}
        onChange={e=>setNotes(e.target.value)} placeholder={charge?'اكتب سبب زيادة الرصيد':'بيان مختصر يظهر على الوصل'} rows={2} required={charge} maxLength={2000}/>
      </label>
     </fieldset>
     <section className="collectionPanel">
      <Step number="3">المراجعة والحفظ</Step>
      {preview.valid&&<div className="collectionReviewAmount" data-charge={charge}>
       <span>{charge?'المبلغ المضاف':'مبلغ التسديد'}</span><strong><Dinar amount={value}/></strong>
      </div>}
      {preview.valid?<MovementReview customer={account.name} charge={charge} before={balance} after={preview.balanceAfter}
       cashier={account.cashOwnerName} cashBefore={account.cashBalance} cashAfter={preview.cashAfter}/>:
       <p>أدخل المبلغ لمراجعة الرصيد قبل الحفظ.</p>}
      <CustomerDebtNotice debt={debt} operation={charge?'الإضافة':'التسديد'} disabled={frozen}/>
      {error&&<p className="collectionError" role="alert">{error}</p>}
      <button type="submit" className="collectionSubmit" data-charge={charge} disabled={saving||(!pending.current&&(!valid||loading))}>
       <AppIcon name="check" size={19}/>{saving?'جارٍ الحفظ…':pending.current?'إعادة تأكيد الحفظ':charge?'إضافة المبلغ على الحساب':'حفظ التسديد'}
      </button>
      {valid&&!frozen&&<><button type="button" className="collectionDraft" aria-expanded={draftOpen}
       onClick={()=>{setDraftDate(new Date().toISOString());setDraftOpen(!draftOpen);}}><AppIcon name="printer" size={18}/>معاينة وحفظ وصل الحركة</button>
       {draftOpen&&<PaymentDocument row={draft} ledgerType={ledgerType} a4={a4}/>}</>}
     </section>
    </>}
   </form>}
  {(!account||last)&&error&&<p role="alert" className="collectionError">{error}</p>}
 </section>;
}
