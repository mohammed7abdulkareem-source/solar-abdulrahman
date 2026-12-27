'use client';
import {useEffect,useRef} from 'react';

// AppFrame accounts for Safari viewport panning and hides the bottom bar on
// keyboard open. Measure after it has updated. Never pull the user back while
// they scroll through the invoice with a field still focused.
export function useInvoiceVisibility(enabled){
 const ref=useRef(null);
 useEffect(()=>{
  const form=ref.current,viewport=window.visualViewport;
  if(!enabled||!form)return;
  const phone=window.matchMedia('(max-width: 900px)');
  let frame,offset=viewport?.offsetTop||0;
  function reveal(){
   const field=document.activeElement;
   if(!phone.matches||!form.contains(field)||!field.matches('input:not([type=checkbox]):not([type=radio]),textarea,select'))return;
   if(viewport&&Math.abs(viewport.scale-1)>.01)return;
   const y=viewport?.offsetTop||0;
   const top=y+(document.querySelector('.premiumTopbar')?.offsetHeight||0)+8;
   const bottom=y+(viewport?.height||window.innerHeight)-(document.querySelector('.appMobileBar')?.offsetHeight||0)-8;
   const room=bottom-top,input=field.getBoundingClientRect();
   if(room<input.height)return;
   const price=field.closest('.systemPriceComparison');
   const group=price||field.closest('.deskQuantity,.deskUnitPrice,.warrantyTerm,.appointmentFields label,.saleExpenseBody>label,.deskField');
   const box=group?.getBoundingClientRect();
   let area=box&&box.height<=room?box:input;
   if(price&&area===input){
    const amount=price.querySelector('.systemPriceReferenceValue strong')?.getBoundingClientRect();
    if(amount&&input.bottom-amount.top<=room)area={top:amount.top,bottom:input.bottom};
   }
   if(field.matches('[role=combobox],[data-invoice-search]')){
    const list=Math.max(0,Math.min(240,room-input.height-12));
    form.style.setProperty('--invoice-results-height',list+'px');
    area={top:input.top,bottom:input.bottom+list+6};
   }
   const delta=area.top<top?area.top-top:area.bottom>bottom?area.bottom-bottom:0;
   if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'instant'});
  }
  function schedule(){
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(reveal);});
  }
  function onPan(){
   if(offset!==viewport.offsetTop){offset=viewport.offsetTop;schedule();}
  }
  const price=form.querySelector('.systemPriceComparison');
  const observer=price&&typeof ResizeObserver==='function'?new ResizeObserver(()=>{
   if(price.contains(document.activeElement))schedule();
  }):null;
  observer?.observe(price);
  form.addEventListener('focusin',schedule);
  viewport?.addEventListener('resize',schedule);
  viewport?.addEventListener('scroll',onPan);
  window.addEventListener('resize',schedule);
  return ()=>{
   observer?.disconnect();
   form.removeEventListener('focusin',schedule);
   viewport?.removeEventListener('resize',schedule);
   viewport?.removeEventListener('scroll',onPan);
   window.removeEventListener('resize',schedule);
   cancelAnimationFrame(frame);
  };
 },[enabled]);
 return ref;
}
