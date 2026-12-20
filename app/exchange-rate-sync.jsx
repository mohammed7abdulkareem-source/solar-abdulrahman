'use client';
import {isPriceViewer} from './sales-roles.mjs';
import {canOpenPage,isEngineer,isWarehouse} from './access-utils.mjs';
import {useEffect} from 'react';
import {loadExchangeRate} from './currency-store.mjs';
import {publishValuation} from './valuation-events.mjs';

export default function ExchangeRateSync({profile,home=false}){
 const permitted=!isPriceViewer(profile)&&!isEngineer(profile)&&!isWarehouse(profile)&&['exchangeRate','purchase','stock','cash','supplierPayment'].some(page=>canOpenPage(profile,page));
 useEffect(()=>{
  if(!permitted)return;
  let live=true,busy=false;
  const check=async()=>{if(!live||busy||document.hidden)return;busy=true;try{const settings=await loadExchangeRate();if(live)publishValuation(settings,{initialProbe:true});}catch{/* Saving still validates the authoritative revision. */}finally{busy=false;}};
  // The dashboard has no editable invoice. Recheck immediately on entering
  // a workspace and retain the shorter interval there.
  check();const timer=setInterval(check,home?60000:10000);
  window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
  return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
 },[profile.id,permitted,home]);
 return null;
}
