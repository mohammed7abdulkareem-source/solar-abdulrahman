'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';

function errorMessage(error,fallback){
 return /[\u0600-\u06FF]/.test(error?.message||'')?error.message:fallback;
}
async function call(action,payload,requestId,signal){
 const request=supabase.rpc('solar_replacements',{action,payload,request_id:requestId});
 const {data,error}=await (signal?request.abortSignal(signal):request);
 if(error)throw error;
 if(!data||typeof data!=='object')throw new Error('تعذّر التحقق من نتيجة العملية.');
 return data;
}

// Discard stale results immediately on user, filter or warehouse changes.
// Only the currently visible view subscribes to notifications.
export function useReplacementRead(action,payload,viewer,{live=false}={}){
 const [state,setState]=useState(null),[refreshId,setRefreshId]=useState(0);
 const reload=useCallback(()=>setRefreshId(v=>v+1),[]);
 const params=JSON.stringify(payload);
 const key=JSON.stringify([action,params,viewer]);
 useEffect(()=>{
  if(!action)return;
  const controller=new AbortController();
  setState(previous=>({key,loading:true,data:previous?.key===key?previous.data:null}));
  call(action,JSON.parse(params),null,controller.signal).then(data=>{
   if(data.viewer&&data.viewer!==viewer)throw new Error('تغيّر الحساب. أعد فتح القسم.');
   if(!controller.signal.aborted)setState({key,data});
  }).catch(error=>{
   if(!controller.signal.aborted)setState({key,error:errorMessage(error,'تعذّر تحميل البيانات. تحقّق من الاتصال وأعد المحاولة.')});
  });
  return ()=>controller.abort();
 },[action,key,params,viewer,refreshId]);
 useEffect(()=>{
  if(!live||!action)return;
  let timer;
  const refresh=()=>{
   clearTimeout(timer);
   if(document.visibilityState==='visible')timer=setTimeout(reload,250);
  };
  window.addEventListener('solar-warehouse-queue-changed',refresh);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{
   clearTimeout(timer);
   window.removeEventListener('solar-warehouse-queue-changed',refresh);
   document.removeEventListener('visibilitychange',refresh);
  };
 },[action,live,reload]);
 const current=state?.key===key?state:null;
 return {data:current?.data,loading:!!action&&(!current||!!current.loading),error:current?.error,reload};
}

export function useReplacementCommand(onSaved){
 const [saving,setSaving]=useState(false),[error,setError]=useState('');
 const locked=useRef(false),attempt=useRef(null),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function submit(action,payload){
  if(locked.current)return;
  locked.current=true;setSaving(true);setError('');
  try{
   const key=JSON.stringify([action,payload]);
   if(attempt.current?.key!==key)attempt.current={key,id:crypto.randomUUID()};
   const data=await call(action,payload,attempt.current.id);
   attempt.current=null;
   if(mounted.current)onSaved(data,action);
  }catch(e){
   if(e.code)attempt.current=null;
   if(mounted.current)setError(errorMessage(e,'تعذّر تأكيد الحفظ. أعد المحاولة بالبيانات نفسها، أو راجع سجل الاستبدال.'));
  }finally{
   locked.current=false;
   if(mounted.current)setSaving(false);
  }
 }
 return {submit,saving,error};
}

export function useDelayedValue(value){
 const [stable,setStable]=useState(value);
 useEffect(()=>{const id=setTimeout(()=>setStable(value),250);return ()=>clearTimeout(id);},[value]);
 return stable;
}
