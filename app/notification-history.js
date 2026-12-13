'use client';
import {useEffect,useState} from 'react';
import {supabase} from './supabase';
import {mergeNotificationRows} from './notification-read-state.mjs';
import {noticePageSize,olderNotifications,searchNotifications} from './notification-history-data.mjs';

export {noticeColumns} from './notification-history-data.mjs';

// Only the live first page drives alerts and the mark-all boundary. Browsing
// old records must never put those records into the arrival tracker.
export function useNotificationHistory({userId,open,rows,unreadTotal,unreadOnly,search,confirmedReads,refresh,expandedId}){
 const [page,setPage]=useState(null);
 const [request,setRequest]=useState(null);
 const boundary=open&&rows.length===noticePageSize?rows.at(-1):null;
 const id=boundary?.id,date=boundary?.created_at;
 const scope=JSON.stringify([userId,open,unreadOnly,refresh,date,id]);
 const loaded=page?.scope===scope?page:null;
 const pending=request?.scope===scope?request:null;
 const unreadOnFirst=rows.filter(row=>!row.read_at).length;
 const moreOnServer=!!boundary&&(!unreadOnly||unreadTotal==null||unreadTotal>unreadOnFirst);
 // A page of recent read messages can hide every outstanding action.
 const autoLoad=!!unreadOnly&&!loaded&&moreOnServer&&unreadOnFirst<noticePageSize;
 useEffect(()=>{
  setPage(current=>current?.scope===scope?current:null);
  setRequest(current=>current?.scope===scope?current:null);
 },[scope]);
 useEffect(()=>{
  if(!pending&&!autoLoad)return;
  const controller=new AbortController();
  const previous=pending?.rows||[];
  const cursor=previous.at(-1)||{id,created_at:date};
  async function load(){
   try{
    const next=await olderNotifications(supabase,{userId,cursor,unreadOnly,signal:controller.signal});
    if(!controller.signal.aborted)setPage({scope,rows:previous.concat(next.rows),hasMore:next.hasMore});
   }catch{
    if(!controller.signal.aborted)setPage({scope,rows:previous,hasMore:true,error:'تعذّر تحميل الإشعارات الأقدم. أعد المحاولة.'});
   }finally{
    if(!controller.signal.aborted)setRequest(null);
   }
  }
  void load();
  return ()=>controller.abort();
 },[scope,userId,id,date,unreadOnly,pending,autoLoad]);

 const loading=!!pending||autoLoad;
 const hasMore=moreOnServer&&(loaded?.hasMore??true);
 function loadMore(){
  if(hasMore&&!loading)setRequest({scope,rows:loaded?.rows||[]});
 }
 const all=open?mergeNotificationRows(loaded?.rows||[],rows,confirmedReads,Infinity):[];
 const visible=unreadOnly?all.filter(row=>!row.read_at||row.id===expandedId):all;
 return {rows:searchNotifications(visible,search),loadedCount:visible.length,hasMore,loading,
  error:loading?'':loaded?.error||'',loadMore,retry:loadMore};
}
