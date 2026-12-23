'use client';

import {useEffect} from 'react';
import {isPriceViewer} from './sales-roles.mjs';
import {canOpenPage,isEngineer,isWarehouse} from './access-utils.mjs';
import {loadExchangeRate} from './currency-store.mjs';
import {publishValuation} from './valuation-events.mjs';
import {watchPageRate,readsInitialRate} from './startup-pages.mjs';

export default function ExchangeRateSync({profile,page,mode}){
 const permitted=watchPageRate(page,mode)&&!isPriceViewer(profile)&&!isEngineer(profile)&&!isWarehouse(profile)
  &&['exchangeRate','purchase','stock','cash','supplierPayment'].some(section=>canOpenPage(profile,section));
 useEffect(()=>{
  if(!permitted)return;
  let live=true,busy=false;
  const check=async()=>{
   if(!live||busy||document.hidden||navigator.onLine===false)return;
   busy=true;
   try{
    const settings=await loadExchangeRate();
    if(live)publishValuation(settings,{initialProbe:true});
   }catch{/* The next visible refresh will retry. */}finally{busy=false;}
  };
  // These forms fetch their own initial rate, including currency settings.
  if(!readsInitialRate(page))void check();
  const timer=setInterval(check,page==='home'?60000:10000);
  window.addEventListener('online',check);
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',check);
  return ()=>{
   live=false;
   clearInterval(timer);
   window.removeEventListener('online',check);
   window.removeEventListener('focus',check);
   document.removeEventListener('visibilitychange',check);
  };
 },[profile.id,permitted,page]);
 return null;
}
