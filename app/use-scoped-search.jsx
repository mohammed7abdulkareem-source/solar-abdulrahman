'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {scopedSearchResults,searchCategories} from './quick-search-utils.mjs';
import {watchStockPriceChanges} from './valuation-events.mjs';
import {createSearchReader} from './search-request.mjs';

const search=createSearchReader((params,signal)=>supabase.rpc('solar_quick_search',params).abortSignal(signal));

export default function useScopedSearch({profile,query,category='products',enabled=true}){
 const [response,setResponse]=useState(null),[revision,setRevision]=useState(0);
 const retry=useCallback(()=>setRevision(value=>value+1),[]);
 const term=query.trim(),ready=normalizeSearch(term).length>=2;
 const allowed=searchCategories(profile);
 const active=enabled&&ready&&!!profile?.id&&allowed.length>1&&allowed.includes(category);
 const scope=salesAuthorizationKey(profile),key=JSON.stringify([scope,category,term]);
 const liveProfile=useRef(profile);
 liveProfile.current=profile;
 const withProducts=active&&allowed.includes('products')&&(category==='all'||category==='products');

 useEffect(()=>{
  if(withProducts)return watchStockPriceChanges(retry);
 },[withProducts,retry]);

 useEffect(()=>{
  if(!active){setResponse(null);return;}
  let current=true,request;
  setResponse(previous=>({key,data:previous?.key===key?previous.data:null,status:'loading',error:''}));
  const timer=setTimeout(async()=>{
   request=search(key,{term,category});
   try{
    const {data,error}=await request.promise;
    if(error)throw error;
    const viewer=liveProfile.current;
    if(!current||salesAuthorizationKey(viewer)!==scope)return;
    if(data?.viewerId!=null&&String(data.viewerId)!==String(viewer.id))throw Object.assign(new Error('Search account changed'),{code:'42501'});
    setResponse({key,data:scopedSearchResults(viewer,category,data),status:'ready',error:''});
   }catch(error){
    if(current)setResponse({key,data:null,status:'error',error:error?.code==='42501'
     ?'تغيّرت صلاحية البحث. حدّث البرنامج أو راجع الإدارة.':'تعذّر البحث. تحقق من الاتصال وأعد المحاولة.'});
   }finally{request.release();request=null;}
  },240);
  return()=>{current=false;clearTimeout(timer);request?.release();};
 },[active,key,scope,category,term,revision]);

 const visible=active&&response?.key===key?response:null;
 return {result:visible?.data||{products:[],customers:[],suppliers:[],more:{}},ready,
  loading:active&&(!visible||visible.status==='loading'),error:visible?.error||'',retry};
}
