// Realtime handles inserts immediately. Poll only to reconcile missed events,
// deletions and reads on other devices. Resume events often arrive together.
export function notificationRefresh({refresh,checkDevice,visible,clock=globalThis}){
 let poll,pending,online=false,subscribed=false,stopped=false,resuming=false;
 function flush(){
  const check=resuming;
  resuming=false;pending=undefined;
  if(stopped||!visible())return;
  refresh();
  if(check)checkDevice();
 }
 function schedule(resume=false){
  if(stopped||!visible())return;
  resuming=resuming||resume===true;
  if(pending===undefined)pending=clock.setTimeout(flush,150);
 }
 function startPolling(){
  clock.clearInterval(poll);
  poll=clock.setInterval(schedule,online?60000:10000);
 }
 startPolling();
 return {
  schedule,
  status(value){
   if(stopped)return;
   const connected=value==='SUBSCRIBED';
   if(connected&&!online&&subscribed)schedule();
   subscribed=true;
   if(online!==connected){online=connected;startPolling();}
  },
  stop(){
   stopped=true;
   clock.clearInterval(poll);
   clock.clearTimeout(pending);
  }
 };
}
