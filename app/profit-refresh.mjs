// Invalidate only after a confirmed write. Other tabs receive a new nonce,
// never an account ID, amount or authorization token.
const changeEvent='solar-profit-changed';
export function publishProfitChange(){
 if(typeof window==='undefined')return;
 window.dispatchEvent(new Event(changeEvent));
 try{window.localStorage.setItem(changeEvent,Date.now()+'-'+Math.random());}
 catch{/* Private browsing may block storage. Resume and polling still work. */}
}

export function subscribeProfitChanges(refresh,{poll=true}={}){
 if(typeof window==='undefined')return ()=>{};
 let lastRead=0;
 const changed=()=>{lastRead=Date.now();refresh(true);};
 const storage=event=>{if(event.key===changeEvent)changed();};
 // Resume or check for changes made on another device in the background.
 // Coalesce the focus/visibility pair on mobile and skip hidden tabs.
 const resume=()=>{
  if(document.hidden||Date.now()-lastRead<1000)return;
  lastRead=Date.now();
  refresh(false);
 };
 window.addEventListener(changeEvent,changed);
 window.addEventListener('storage',storage);
 window.addEventListener('focus',resume);
 window.addEventListener('online',resume);
 window.addEventListener('pageshow',resume);
 document.addEventListener('visibilitychange',resume);
 const timer=poll?window.setInterval(resume,60000):null;
 return ()=>{
  window.removeEventListener(changeEvent,changed);
  window.removeEventListener('storage',storage);
  window.removeEventListener('focus',resume);
  window.removeEventListener('online',resume);
  window.removeEventListener('pageshow',resume);
  document.removeEventListener('visibilitychange',resume);
  if(timer!==null)window.clearInterval(timer);
 };
}
