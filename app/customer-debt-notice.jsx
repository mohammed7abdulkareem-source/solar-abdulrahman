'use client';
import {useEffect,useState} from 'react';
import {supabase} from './supabase';
import {VALUATION_EVENT} from './valuation-events.mjs';
import AppIcon from './app-icons';
import {debtPreview} from './debt-limit-utils.mjs';
import {formatMoney} from './money-format.mjs';
import './debt-limits.css';

// Refetch on account changes, not on every key press. Old customer data
// must never flash on the next account or reappear after a failed request.
export function useCustomerDebt(profile,customerId,change){
 const [snapshot,setSnapshot]=useState(null),[revision,setRevision]=useState(0);
 const id=customerId?String(customerId):'';
 const key=id&&profile?.id?profile.id+'|'+id:'';
 const refresh=()=>setRevision(n=>n+1);
 useEffect(()=>{
  if(!key){setSnapshot(null);return;}
  let live=true;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  async function read(){
   try{
    const {data,error}=await supabase.rpc('solar_customer_debt_status',{customer_id:Number(id)}).abortSignal(controller.signal);
    if(error||String(data?.customerId)!==id||!Object.hasOwn(data,'limitIQD'))throw new Error();
    if(live)setSnapshot({key,data});
   }catch{
    if(live)setSnapshot({key,error:true});
   }finally{clearTimeout(timeout);}
  }
  void read();
  const retry=()=>{if(!document.hidden)refresh();};
  // A conflict during invoice submission already triggers a valuation refresh.
  // Keep the current notice on screen during background checks for this account.
  const timer=setInterval(retry,60000);
  window.addEventListener(VALUATION_EVENT,retry);
  window.addEventListener('online',retry);
  document.addEventListener('visibilitychange',retry);
  return ()=>{
   live=false;clearTimeout(timeout);clearInterval(timer);controller.abort();
   window.removeEventListener(VALUATION_EVENT,retry);
   window.removeEventListener('online',retry);
   document.removeEventListener('visibilitychange',retry);
  };
 },[key,id,revision]);
 const current=key&&snapshot?.key===key?snapshot:null;
 const preview=debtPreview(current?.data,change);
 return {preview,change,blocked:!!preview?.blocked,refresh,error:!!current?.error,owner:current?.data?.ownerName};
}

export function Dinar({amount}){
 return <bdi className="debtMoney" dir="rtl"><bdi dir="ltr">{formatMoney(amount)}</bdi> <small>د.ع</small></bdi>;
}

export default function CustomerDebtNotice({debt,operation='الفاتورة',disabled=false}){
 const {preview,error,refresh,owner,change}=debt;
 if(!preview&&!error)return null;
 const {before,after,blocked}=preview||{};
 return <section aria-label="سقف ديون المستخدم" className="debtNotice" data-danger={blocked||before?.excess>0}>
  <header>
   <span><AppIcon name="shield" size={16}/>سقف الدين{owner&&<> · <bdi>{owner}</bdi></>}</span>
   <button type="button" disabled={disabled} aria-label="تحديث سقف الدين" onClick={refresh}><AppIcon name="refresh" size={16}/></button>
  </header>
  {error?<p role="status">تعذّر عرض السقف. يتحقق النظام منه عند الحفظ.</p>:<>
   <div><span>ديون الزبائن الحالية</span><b><Dinar amount={before.used}/></b></div>
   <div><span>السقف المشترك</span><b><Dinar amount={before.limit}/></b></div>
   <div className="debtNoticeResult" role="status">
    <span>{after.excess>0?'التجاوز':'المتاح'}{change?' بعد '+operation:' حالياً'}</span>
    <strong><Dinar amount={after.excess||after.available}/></strong>
   </div>
   {blocked?<p role="alert">تتجاوز هذه الحركة سقف الدين. المتاح حالياً <Dinar amount={before.available}/>. سجّل تسديداً أو راجع الإدارة.</p>:
    before.available===0&&!change&&<p>بلغت الديون السقف. يبقى البيع النقدي والتسديد متاحين.</p>}
  </>}
 </section>;
}
