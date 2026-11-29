// Background refreshes share an in-flight read. An explicit change of filter or
// a refresh after preparing a receipt needs a new snapshot immediately.
export function beginWarehouseQueueRead(slot,{background=false,timeoutMs=30000}={}){
 if(background&&slot.current)return null;
 slot.current?.abort();
 const controller=new AbortController();
 slot.current=controller;
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 return {
  signal:controller.signal,
  finish(){
   clearTimeout(timer);
   if(slot.current===controller)slot.current=null;
  }
 };
}
