import AppIcon from './app-icons';
import {differenceLabel,iqDinar,numberText} from './replacement-utils.mjs';

export function ReadState({loading,error,data,reload}){
 if(error)return <div className="rxAlert" role="alert"><span>{error}</span><button type="button" onClick={reload}>إعادة المحاولة</button></div>;
 if(loading&&!data)return <div className="rxEmpty" role="status">جارٍ تحميل البيانات…</div>;
 return null;
}
import {warrantyCaption} from './replacement-invoice.mjs';
export function Coverage({value,asOf}){
 const {state,text}=warrantyCaption(value,asOf);
 return <span className="rxCoverage" data-coverage={state}><AppIcon name="shield" size={16}/>{text}</span>;
}
export function Product({item}){
 return <span className="rxProduct"><bdi>{item.name}</bdi>
  <small>{[item.brand,item.category,item.code&&'كود '+item.code].filter(Boolean).join(' · ')}</small>
 </span>;
}
export function ExchangePair({original,substitute,qty}){
 return <div className="rxPair">
  <div data-flow="out"><AppIcon name="package" size={19}/><div><span>البديل للتسليم</span><Product item={substitute}/></div><bdi>× {numberText(qty)}</bdi></div>
  <div data-flow="in"><AppIcon name="battery" size={19}/><div><span>البطارية المطلوب إرجاعها</span><Product item={original}/></div><bdi>× {numberText(qty)}</bdi></div>
 </div>;
}
export function Difference({amount,posted=false}){
 if(amount==null)return null;
 return <div className="rxDifference" data-dir={amount>0?'charge':amount<0?'credit':'none'}>
  <span>{amount===0?'فرق السعر':(posted?'فرق مسجّل ':'فرق عند التسليم ')+differenceLabel(amount)}</span>
  <strong>{amount===0?'بدون فرق':<bdi>{iqDinar(amount)}</bdi>}</strong>
 </div>;
}
export function Finder({label,value,onChange}){
 return <div className="rxSearch"><AppIcon name="search" size={20}/>
  <input type="search" aria-label={label} placeholder={label} maxLength={120} autoComplete="off" value={value} onChange={e=>onChange(e.target.value)}/>
  {value&&<button type="button" aria-label="مسح البحث" onClick={()=>onChange('')}><AppIcon name="close" size={18}/></button>}
 </div>;
}
export function WarehouseSelect({rows,value,change,all=false}){
 return <label className="rxField"><span>{all?'المخزن':'مخزن التسليم والإرجاع'}</span>
  <select value={value} onChange={e=>change(e.target.value)}>
   <option value="" disabled={!all}>{all?'جميع المخازن المسموحة':'اختر المخزن'}</option>
   {rows.filter(w=>all||w.active).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
  </select>
 </label>;
}
export function Units({value,max,onChange,label,minimum=1}){
 return <label className="rxField rxUnits"><span>{label}</span>
  <input inputMode="numeric" maxLength={12} value={value} autoComplete="off" onChange={event=>onChange(event.target.value)} aria-label={label}/>
  <small>من {minimum} إلى {numberText(max)}</small>
 </label>;
}
export function Pager({count,offset,setOffset,size}){
 return count>size||offset>0?<div className="rxPager">
  <button disabled={!offset} type="button" onClick={()=>setOffset(Math.max(0,offset-size))}>السابق</button>
  <span>{Math.floor(offset/size)+1} من {Math.max(1,Math.ceil(count/size))}</span>
  <button disabled={offset+size>=count} type="button" onClick={()=>setOffset(offset+size)}>التالي</button>
 </div>:null;
}
export function ChannelFilter({channels,value,change}){
 if(!channels||channels.length===1)return null;
 return <div className="rxSegments" aria-label="نوع الفاتورة" role="group">
  {[['','الكل'],['sale','جملة'],['system','مفرد · منظومات']].map(([key,text])=>
   <button type="button" aria-pressed={key===value} key={key} onClick={()=>change(key)}>{text}</button>)}
 </div>;
}
export function ReturnHome({title,back,refresh,loading}){
 return <header className="rxHeader">
  <button type="button" aria-label="رجوع" onClick={back}><AppIcon name="arrow" size={22}/></button>
  <h1>{title}</h1>
  {refresh&&<button type="button" aria-label="تحديث الاستبدال" onClick={refresh} disabled={loading}><AppIcon name="refresh" size={21}/></button>}
 </header>;
}
