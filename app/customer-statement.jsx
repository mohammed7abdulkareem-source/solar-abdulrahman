'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import StatementDirectory,{directoryDefaults} from './statement-directory';
import CustomerAccountView from './customer-account-view';
import {customerAccount} from './compact-party-utils.mjs';
import {MatchAccount} from './reconciliation-workspace';
import {canOpenPage,isAdministrator} from './access-utils.mjs';
import {ownerKey} from './party-balances-utils.mjs';
import {debtorStateKey} from './debtor-view.mjs';
import './customer-ledger.css';

function useStatementRequest(name){
 const ref=useRef(null);
 const [state,setState]=useState({busy:false});
 const cancel=useCallback(()=>{ref.current?.abort();ref.current=null;},[]);
 useEffect(()=>cancel,[cancel]);
 const read=useCallback(async(id)=>{
  cancel();
  const controller=new AbortController();
  ref.current=controller;
  const timer=setTimeout(()=>controller.abort(),20000);
  setState(old=>({id,busy:true,data:old.id===id?old.data:null}));
  try{
   const {data,error}=await supabase.rpc(name,id?{customer_id:Number(id)}:{}).abortSignal(controller.signal);
   if(error)throw error;
   if(id?String(data?.id)!==id||!Array.isArray(data.rows):!Array.isArray(data))throw new Error();
   if(ref.current===controller)setState({id,busy:false,data});
  }catch(e){
   const denied=e.code==='42501';
   if(ref.current===controller)setState({id,busy:false,denied,error:denied?'لم تعد لديك صلاحية عرض هذا الحساب.':
    id?'تعذّر تحميل كشف الحساب. تحقّق من الاتصال وأعد المحاولة.':'تعذّر تحميل دليل العملاء. تحقّق من الاتصال وأعد المحاولة.'});
  }finally{clearTimeout(timer);}
 },[name,cancel]);
 return [state,read,()=>{cancel();setState({busy:false});}];
}

export default function CustomerStatement({profile,canReconcile,onChanged,a4,initialId='',returnState,onBack,onPayment,onSale,onFollowInstallation,renderSaleEditor,onDeleteInvoice}){
 const scope=debtorStateKey(profile),prior=returnState?.scope===scope?returnState:null;
 const [selection,setSelection]=useState(()=>prior?.directory||directoryDefaults);
 const [id,setId]=useState(String(initialId||''));
 const [directory,loadDirectory]=useStatementRequest('solar_statement_customers');
 const [ledger,load,cancel]=useStatementRequest('solar_customer_statement');
 const origin=useRef(prior?.origin||null),restore=useRef(false);
 const [restoreView,setRestoreView]=useState(prior?.view);
 const rows=directory.data||[];
 useEffect(()=>{void loadDirectory();},[loadDirectory]);
 useEffect(()=>{if(id)void load(id);},[id,load]);
 useEffect(()=>{
  if(!directory.data)return;
  setSelection(old=>old.owner==='all'||directory.data.some(c=>ownerKey(c.owner_id)===old.owner)?old:{...old,owner:'all'});
 },[directory.data]);
 useEffect(()=>{
  if(id||directory.busy||!restore.current||!origin.current)return;
  const frame=requestAnimationFrame(()=>{
   restore.current=false;
   document.querySelector('[data-customer-key="'+Number(origin.current.id)+'"]')?.focus({preventScroll:true});
   window.scrollTo({top:origin.current.y,behavior:'instant'});
  });
  return ()=>cancelAnimationFrame(frame);
 },[id,directory.busy]);
 function choose(row){
  if(!row)return;
  origin.current={y:window.scrollY,id:row.id};
  setRestoreView(undefined);setId(String(row.id));window.scrollTo({top:0,behavior:'instant'});
 }
 function close(){
  cancel();restore.current=true;setId('');setRestoreView(undefined);
  if(ledger.denied)void loadDirectory();
 }
 const remember=view=>({scope,directory:selection,view,origin:origin.current});
 const changed=()=>Promise.all([load(id),loadDirectory(),onChanged?.()]);
 if(!id)return <StatementDirectory {...{rows,onBack,choose}} admin={isAdministrator(profile)} values={selection} change={setSelection}
  busy={directory.busy||!directory.data&&!directory.error} error={directory.error} retry={()=>loadDirectory()}/>;
 if(ledger.id!==id||!ledger.data)return <section className="ledgerShell" dir="rtl">
  <header className="ledgerHead"><button type="button" onClick={close}>رجوع إلى اختيار العميل</button></header>
  {ledger.id===id&&ledger.error?<div className="ledgerNotice ledgerWarning" role="alert">{ledger.error}
   {!ledger.denied&&<button type="button" onClick={()=>load(id)}>إعادة المحاولة</button>}</div>:
   <div className="ledgerNotice" role="status">جارٍ تحميل كشف الحساب…</div>}
 </section>;
 const account=customerAccount(ledger.data),wholesale=account.customerType==='wholesale';
 return <CustomerAccountView key={id} profile={profile} account={account} balanceStatus={ledger.busy?'loading':'ready'} a4={a4} initialStatement={restoreView}
  backLabel="رجوع إلى اختيار العميل" onBack={close} onRefresh={()=>load(id)} onAccountChanged={changed}
  onFollowInstallation={onFollowInstallation} renderSaleEditor={renderSaleEditor} onDeleteInvoice={onDeleteInvoice}
  onPayment={onPayment&&canOpenPage(profile,wholesale?'customerPayment':'systemPayment')?view=>onPayment(account,remember(view)):undefined}
  onSale={onSale&&canOpenPage(profile,wholesale?'sale':'system')?view=>onSale(account,remember(view)):undefined}
  renderMatch={canReconcile?()=> <MatchAccount standalone customerId={Number(id)} ledger={ledger.data} onSaved={changed}/>:undefined}/>;
}
