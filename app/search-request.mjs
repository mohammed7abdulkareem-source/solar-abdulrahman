// Home and the search dialog can request the same scoped results at the same time.
// Share only unfinished reads. Opening a search later always reads current stock.
export function createSearchReader(read){
 const pending=new Map();
 return function acquire(key,params){
  let job=pending.get(key);
  if(!job){
   const controller=new AbortController();
   job={controller,readers:0};
   pending.set(key,job);
   const timeout=setTimeout(()=>controller.abort(),8000);
   job.promise=Promise.resolve().then(()=>read(params,controller.signal)).finally(()=>{
    clearTimeout(timeout);
    if(pending.get(key)===job)pending.delete(key);
   });
  }
  job.readers++;
  let released=false;
  return {promise:job.promise,release(){
   if(released)return;
   released=true;
   if(--job.readers===0&&pending.get(key)===job){
    pending.delete(key);
    job.controller.abort();
   }
  }};
 };
}
