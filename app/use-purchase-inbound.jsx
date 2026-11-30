'use client';
import {useCallback,useEffect,useState} from 'react';
import {supabase} from './supabase';
import {watchStockPriceChanges} from './valuation-events.mjs';

export default function usePurchaseInbound(invoiceIds,scope){
 const ids=JSON.stringify([...new Set(invoiceIds.filter(id=>id!=null).map(String))].sort());
 const key=JSON.stringify([scope,ids]);
 const [snapshot,setSnapshot]=useState(null),[revision,setRevision]=useState(0);
 const refresh=useCallback(()=>setRevision(n=>n+1),[]);
 useEffect(()=>{
  if(ids!=='[]')return watchStockPriceChanges(refresh);
 },[ids,refresh]);
 useEffect(()=>{
  const requested=JSON.parse(ids);
  if(!requested.length)return;
  const controller=new AbortController();
  async function load(){
   const rows=new Map();
   for(let i=0;i<requested.length;i+=100){
    const {data,error}=await supabase.rpc('solar_inbound_receipts',{action:'purchases',purchase_ids:requested.slice(i,i+100)}).abortSignal(controller.signal);
    if(error)throw error;
    if(!Array.isArray(data?.rows))throw new Error('تعذّر قراءة حالة الاستلام');
    for(const receipt of data.rows)rows.set(String(receipt.sourceId),receipt);
   }
   if(!controller.signal.aborted)setSnapshot({key,rows});
  }
  load().catch(()=>{if(!controller.signal.aborted)setSnapshot({key,error:true});});
  return ()=>controller.abort();
 },[ids,key,revision]);
 function get(id){
  if(snapshot?.key!==key)return {status:'loading'};
  return snapshot.error?{status:'unavailable'}:snapshot.rows.get(String(id))||null;
 }
 return {get,refresh};
}
