// The layout is shared across a user's devices. Reading size belongs to
// this browser only, and must not carry over when a colleague signs in.
export function bindDisplayPreference(userId,update,browser=window,body=document.body){
 const key='solar-large-text:'+userId;
 let large=false,disposed=false;
 function apply(value,temporary=false){
  if(disposed)return;
  large=value;
  if(large)body.setAttribute('data-solar-text','large');
  else body.removeAttribute('data-solar-text');
  update({large,temporary});
 }
 function load(){
  let value=false;
  try{value=browser.localStorage.getItem(key)==='large';}catch{/* Storage may be blocked. */}
  apply(value);
 }
 function storage(event){
  if(event.key===null||event.key===key)load();
 }
 load();
 browser.addEventListener('storage',storage);
 return {
  toggle(){
   if(disposed)return;
   const next=!large;
   let temporary=false;
   try{
    if(next)browser.localStorage.setItem(key,'large');
    else browser.localStorage.removeItem(key);
   }catch{temporary=true;}
   apply(next,temporary);
  },
  dispose(){
   if(disposed)return;
   disposed=true;
   browser.removeEventListener('storage',storage);
   body.removeAttribute('data-solar-text');
  }
 };
}
