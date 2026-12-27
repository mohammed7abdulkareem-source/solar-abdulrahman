'use client';

import {useEffect,useState} from 'react';
import {subscribeProfitChanges} from './profit-refresh.mjs';
import {supabase} from './supabase';
import {canOpenPage,isAdministrator} from './access-utils.mjs';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {verifyProfitBalance,verifyProfitUsers} from './profit-report-model.mjs';

function useProfitRead(scope,{profile,owner='all',from='',to='',type='all',tx,refresh=0,enabled=true,includeReceipts=false,includeDashboard=false,includeItems=false}){
 const [result,setResult]=useState(null);
 const admin=isAdministrator(profile);
 const allowed=!!profile?.id && canOpenPage(profile,'profit') && (admin || (scope==='balance' && owner===profile.id));
 const active=enabled && allowed;
 const [commit,setCommit]=useState(0),[check,setCheck]=useState(0);
 useEffect(()=>active?subscribeProfitChanges(changed=>(changed?setCommit:setCheck)(n=>n+1)):undefined,[active]);
 const key=JSON.stringify([salesAuthorizationKey(profile),scope,owner,from,to,type,commit,includeReceipts,includeDashboard,includeItems]);
 useEffect(()=>{
  if(!active){
   setResult(null);
   return;
  }
  const controller=new AbortController();
  async function read(){
   try{
    const query=scope==='users'
     ?supabase.rpc('solar_profit_report_users',{date_from:from||null,date_to:to||null,sale_type:type})
     :supabase.rpc('solar_profit_workspace',{action:'balance',payload:{ownerId:owner,from,to,type,includeReceipts,includePriceList:includeReceipts,
       includeDashboard:admin&&includeDashboard,includeItems:admin&&includeReceipts&&includeItems}});
    const {data,error}=await query.abortSignal(controller.signal);
    if(error)throw error;
    const verified=scope==='users'?verifyProfitUsers(data,{from,to,type}):verifyProfitBalance(data,{owner,from,to,type,admin});
    if(!controller.signal.aborted)setResult({key,tx,refresh,data:verified});
   }catch(err){
    if(!controller.signal.aborted)setResult({key,tx,refresh,error:err.message||'تعذّر تحميل الأرباح. أعد المحاولة.'});
   }
  }
  void read();
  return ()=>controller.abort();
 },[active,key,scope,admin,owner,from,to,type,tx,refresh,check,includeReceipts,includeDashboard,includeItems]);
 const current=active && result?.key===key && result.tx===tx && result.refresh===refresh?result:null;
 return {data:current?.data,loading:active&&!current,error:current?.error||(enabled&&!allowed?'لا تملك صلاحية عرض هذا التقرير.':'')};
}

export function useProfitReportBalance(options){
 const {data,loading,error}=useProfitRead('balance',options);
 return {balance:data??null,loading,error};
}

export function useProfitReportUsers(options){
 const {data,loading,error}=useProfitRead('users',options);
 return {users:data??[],loading,error};
}
