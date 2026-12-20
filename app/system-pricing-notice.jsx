'use client';
import {useEffect,useId,useRef} from 'react';
import AppIcon from './app-icons';
import MoneyInput from './money-input';
import {formatMoney,formatWholeDinar} from './money-format.mjs';
import {priceDistance} from './system-price-preview.mjs';
import './system-price-field.css';

const materialHelp={
 empty:'أضف المواد وأدخل الكميات ليظهر المجموع.',
 invalid:'راجع المواد والكميات لإظهار المجموع.',
 pending:'جارٍ تحديث أسعار المواد…',
 stockError:'تعذّر تحميل رصيد المخزن. راجع مخزن التجهيز.',
 error:'تعذّر تحديث المجموع.',
 hidden:'المجموع محجوب حسب صلاحيات عرض الأسعار.'
};

function MaterialReference({preview,onMaterials,historical,id}){
 const visible=preview.state==='ready';
 const action=preview.state==='empty'?'إضافة المواد':'مراجعة المواد';
 return <div className="systemPriceReference" data-ready={visible} id={id}>
  <div className="systemPriceReferenceTitle">
   <AppIcon name="package" size={18}/>
   <span>مجموع أسعار المواد</span>
   {visible&&<small>{historical?'أسعار الوصل':'سعر المفرد'}</small>}
  </div>
  <div className="systemPriceReferenceValue">
   {visible?<strong data-testid="system-materials-total"><bdi dir="ltr">{formatWholeDinar(preview.total)}</bdi> <small>د.ع</small></strong>
    :<span role="status">{materialHelp[preview.state]}</span>}
   {onMaterials&&['ready','empty','invalid'].includes(preview.state)&&
    <button type="button" aria-label={action} title={action} onClick={onMaterials}>
     {visible?<><AppIcon name="edit" size={16}/><span>تعديل</span></>:action}
    </button>}
  </div>
 </div>;
}

function Difference({value,afterExpenses=false}){
 const tone=value==null?'empty':value<0?'loss':value===0?'equal':'gain';
 const label=afterExpenses?'المواد والمصاريف':'مجموع المواد';
 return <div className="systemPriceDifference" data-tone={tone}
  data-testid={afterExpenses?'system-expense-difference':'system-price-difference'}>
  {value==null?<span>أدخل سعر البيع لمقارنته بمجموع المواد.</span>
   :value===0?<span>سعر البيع يساوي {label}.</span>
   :<>
    <span>{value<0&&<AppIcon name="info" size={17}/>} {value<0?'أقل من':'أعلى من'} {label}</span>
    <strong>{priceDistance(value)}</strong>
   </>}
 </div>;
}

function PricingRule({status,error,reload,quote,preview,belowMinimum,historical,onUseMinimum,minimumActionLabel,minimumActionDisabled}){
 if(error)return <div className="systemPricingPolicy error" role="alert">
  {error} <button type="button" onClick={reload}>تحديث حالة التسعير</button>
 </div>;
 if(typeof status?.systemFreePricing!=='boolean')return <p className="systemPricingPolicy" role="status">جارٍ التحقق من سياسة التسعير…</p>;
 if(status.systemFreePricing)return null;
 if(preview.state==='hidden')return <p className="systemPricingPolicy" role="status">يتحقق النظام من الحد الأدنى للسعر عند الحفظ.</p>;
 if(!quote||preview.state!=='ready'){
  return <p className="systemPricingPolicy">{historical
   ?'عند تغيير السعر أو المواد، تُطبّق سياسة التسعير الحالية.'
   :'نسبة الربح المطلوبة '+status.systemMarkupPercent+'٪. يظهر الحد الأدنى بعد تأكيد أسعار المواد والكميات.'}</p>;
 }
 return <section className="systemPricingPolicy required" aria-label="الحد الأدنى لربح المنظومة" data-below={belowMinimum}>
  <div className="systemPriceFloor">
   <span>الحد الأدنى للبيع · {quote.percent}٪</span>
   <strong data-testid="system-minimum-price"><bdi dir="ltr">{formatMoney(quote.minimum)}</bdi> د.ع</strong>
  </div>
  {belowMinimum&&<p className="systemPricingLow" role="alert">السعر أقل من الحد المسموح. ارفع السعر إلى الحد الأدنى أو أكثر.</p>}
  {onUseMinimum&&<button type="button" disabled={minimumActionDisabled} onClick={onUseMinimum}>
   {minimumActionLabel||'استخدام الحد الأدنى للسعر'}
  </button>}
 </section>;
}

// The keyboard can shrink the visible area without changing the layout.
// Move only on focus or resize, and only when part of the comparison is covered.
function usePriceVisibility(){
 const ref=useRef(null);
 useEffect(()=>{
  const panel=ref.current,field=panel.querySelector('input'),viewport=window.visualViewport;
  let frame;
  function reveal(){
   if(document.activeElement!==field||!window.matchMedia('(max-width: 900px)').matches||viewport&&Math.abs(viewport.scale-1)>.01)return;
   const top=(viewport?.offsetTop||0)+(document.querySelector('.premiumTopbar')?.offsetHeight||0)+8;
   const bottom=(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight)-(document.querySelector('.appMobileBar')?.offsetHeight||0)-8;
   const rect=panel.getBoundingClientRect(),input=field.getBoundingClientRect();
   const amount=panel.querySelector('.systemPriceReferenceValue strong');
   // With very little height, keep the reference amount and sale input visible
   // in preference to explanatory text or the expenses of an older invoice.
   const referenceTop=amount?.getBoundingClientRect().top??input.top;
   const area=rect.height<=bottom-top?rect:input.bottom-referenceTop<=bottom-top
    ?{top:referenceTop,bottom:input.bottom}:input;
   const delta=area.top<top?area.top-top:area.bottom>bottom?area.bottom-bottom:0;
   if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'instant'});
  }
  function schedule(){
   cancelAnimationFrame(frame);
   // Wait for AppFrame to hide the mobile bar before measuring the viewport.
   frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(reveal);});
  }
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;
  observer?.observe(panel);
  field.addEventListener('focus',schedule);
  viewport?.addEventListener('resize',schedule);
  return ()=>{
   observer?.disconnect();
   field.removeEventListener('focus',schedule);
   viewport?.removeEventListener('resize',schedule);
   cancelAnimationFrame(frame);
  };
 },[]);
 return ref;
}

export default function SystemPriceField({preview,price,onChange,onMaterials,editing=false,historical=false,expenses=0,...policy}){
 const id=useId(),panel=usePriceVisibility();
 const free=policy.status?.systemFreePricing===true&&!policy.error;
 return <div className="systemPriceField">
  <div className="systemPriceComparison" ref={panel}>
   <MaterialReference preview={preview} onMaterials={onMaterials} historical={historical} id={id+'-materials'}/>
   <div className="systemPriceLabel">
    <label htmlFor={id}>سعر بيع المنظومة</label>
    {free&&<span title="البيع الحر للمنظومات متاح">بيع حر</span>}
   </div>
   <div className="systemPriceEntry" data-low={preview.difference<0||preview.afterExpenses<0||policy.belowMinimum}>
    <MoneyInput id={id} aria-label={editing?'تعديل سعر المنظومة':'سعر المنظومة'} required
     aria-describedby={id+'-materials '+id+'-comparison'} aria-invalid={!!policy.belowMinimum}
     placeholder="أدخل سعر البيع" value={price} onChange={onChange}/>
    <span>د.ع</span>
   </div>
   <div id={id+'-comparison'} className="systemPriceResult" data-below={!!policy.belowMinimum||preview.afterExpenses<0} role="status" aria-atomic="true">
    {preview.state==='ready'&&<>
     <Difference value={preview.difference}/>
     {editing&&expenses>0&&Number.isFinite(expenses)&&<>
      <div className="systemPriceExpenses"><span>مصاريف الفاتورة والتنصيب</span><b>{formatMoney(expenses)} د.ع</b></div>
      {preview.afterExpenses!=null&&<Difference value={preview.afterExpenses} afterExpenses/>}
     </>}
    </>}
   </div>
  </div>
  <PricingRule preview={preview} historical={historical} {...policy}/>
 </div>;
}
