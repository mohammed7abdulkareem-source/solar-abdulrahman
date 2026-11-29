// Share an in-flight read per signed-in account. A confirmed write invalidates
// a read that started earlier, so every waiter receives the newer snapshot.
export function createLatestLoader(read){
 const jobs=new Map();
 return function load(key,{fresh=false}={}){
  let job=jobs.get(key);
  if(!job){job={revision:0,promise:null};jobs.set(key,job);}
  if(fresh)job.revision++;
  if(job.promise)return job.promise;
  job.promise=(async()=>{
   for(;;){
    const revision=job.revision;
    try{
     const result=await read(key);
     if(revision===job.revision)return result;
    }catch(error){
     if(revision===job.revision)throw error;
    }
   }
  })().finally(()=>{if(jobs.get(key)===job)jobs.delete(key);});
  return job.promise;
 };
}

// Postgres changes missed while disconnected are not replayed on rejoin.
export function watchWorkspaceRefresh(refresh,browser=window,page=document,delay=250){
 let timer,stopped=false,receivedChannelStatus=false;
 function schedule(){
  if(stopped)return;
  clearTimeout(timer);
  timer=setTimeout(refresh,delay);
 }
 function resume(){
  if(page.visibilityState==='visible'&&browser.navigator.onLine!==false)schedule();
 }
 function onPageShow(event){if(event.persisted)resume();}
 browser.addEventListener('online',resume);
 browser.addEventListener('pageshow',onPageShow);
 page.addEventListener('visibilitychange',resume);
 return {
  schedule,
  subscriptionChanged(status){
   if(receivedChannelStatus&&status==='SUBSCRIBED')resume();
   receivedChannelStatus=true;
  },
  stop(){
   stopped=true;
   clearTimeout(timer);
   browser.removeEventListener('online',resume);
   browser.removeEventListener('pageshow',onPageShow);
   page.removeEventListener('visibilitychange',resume);
  }
 };
}
// Saving is confirmed by the protected RPC; refreshing other sections must not
// keep the receipt in a saving state, or turn a refresh failure into a save retry.
export function refreshAfterSave(refresh,onError){
 Promise.resolve().then(()=>refresh?.()).catch(error=>onError?.(error));
}
