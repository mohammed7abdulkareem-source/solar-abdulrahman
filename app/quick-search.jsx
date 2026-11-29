'use client';
import PhoneActions from './phone-actions';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import {canOpenPage,isWarehouse} from './access-utils.mjs';
import {sections} from './section-directory.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {searchCategories,scopedSearchResults,searchSections,balanceCaption,searchBalanceAmount} from './quick-search-utils.mjs';
import {formatMoney as money,currencyUnit as unit} from './money-format.mjs';

const labels={all:'الكل',customers:'العملاء',products:'المواد',suppliers:'الموردون'};
const empty={customers:[],products:[],suppliers:[],more:{}};
function PartyResult({row,supplier=false,onOpen}){
 const amount=searchBalanceAmount(row.balance);
 const currency=supplier?row.currency:'IQD';
 const content=<>
  <span><b>{row.name}</b><small>{supplier?'حساب المورد':row.customerType==='system'?'زبون منظومات':'زبون جملة'}</small></span>
  <span className={amount===null?'':amount>0?'quickSearchDebt':'quickSearchCredit'}>
   <small>{balanceCaption(amount,supplier)}</small>
   {amount!==null&&<strong><bdi>{money(Math.abs(amount),currency)} {unit(currency)}</bdi></strong>}
  </span>
 </>;
 return <div className="quickSearchPartyEntry">
  {onOpen?<button type="button" className="quickSearchParty" onClick={onOpen}>{content}<AppIcon name="chevron" size={16}/></button>:<div className="quickSearchParty">{content}</div>}
  <PhoneActions phone={row.phone} label={row.name}/>
 </div>;
}
export default function QuickSearch({open,onClose,profile,onNavigate,onOpenAccount}){
 const dialog=useRef(null),input=useRef(null),[query,setQuery]=useState(''),[pickedCategory,setCategory]=useState('all'),[response,setResponse]=useState({key:'',data:empty,status:'idle',error:''}),[retry,setRetry]=useState(0);
 const permissionKey=JSON.stringify(profile.permissions||{});
 const normalized=normalizeSearch(query),ready=normalized.length>=2,allowed=searchCategories(profile),category=allowed.includes(pickedCategory)?pickedCategory:'all',withEntities=allowed.length>1,sectionRows=category==='all'?searchSections(sections,profile,query):[];
 const requestKey=JSON.stringify([query,category,profile.id,profile.active,profile.user_type,profile.is_admin,permissionKey,retry]);
 const current=response.key===requestKey?response:{data:empty,status:ready&&withEntities?'loading':'idle',error:''};
 const result=scopedSearchResults(profile,category,current.data),loading=open&&ready&&current.status==='loading',error=current.error;
 useEffect(()=>{
  if(!open)return;
  const previousFocus=document.activeElement;
  dialog.current?.showModal();input.current?.focus();
  const before=document.body.style.overflow;document.body.style.overflow='hidden';
  return()=>{document.body.style.overflow=before;if(previousFocus?.isConnected)previousFocus.focus();};
 },[open]);
 useEffect(()=>{
  if(!open){setQuery('');setCategory('all');setResponse({key:'',data:empty,status:'idle',error:''});return;}
  if(!ready||!withEntities){setResponse({key:requestKey,data:empty,status:'idle',error:''});return;}
  let live=true,requestTimer;const controller=new AbortController();setResponse({key:requestKey,data:empty,status:'loading',error:''});
  const timer=setTimeout(async()=>{
   requestTimer=setTimeout(()=>controller.abort(),8000);
   try{
    const {data,error:failure}=await supabase.rpc('solar_quick_search',{term:query.trim(),category}).abortSignal(controller.signal);
    if(failure)throw failure;
    if(live)setResponse({key:requestKey,data:data||empty,status:'ready',error:''});
   }catch(e){if(live)setResponse({key:requestKey,data:empty,status:'error',error:e.code==='42501'?'تغيرت صلاحية البحث. حدّث البرنامج أو راجع الإدارة.':'تعذر البحث. تحقق من الاتصال وأعد المحاولة.'});}
   finally{clearTimeout(requestTimer);}
  },240);
  return()=>{live=false;clearTimeout(timer);clearTimeout(requestTimer);controller.abort();};
 },[open,query,category,ready,withEntities,profile.id,profile.active,profile.user_type,profile.is_admin,permissionKey,retry,requestKey]);
 const count=result.customers.length+result.products.length+result.suppliers.length+sectionRows.length;
 function account(kind,row){if(allowed.includes(kind)&&onOpenAccount&&onOpenAccount(kind,row)!==false)onClose();}
 function navigate(id){if(canOpenPage(profile,id)&&onNavigate(id)!==false)onClose();}
 function more(kind){if(category===kind)input.current?.focus();setCategory(kind);dialog.current?.querySelector('.quickSearchBody')?.scrollTo({top:0});}
 if(!open)return null;
 return <dialog ref={dialog} className="quickSearchDialog" aria-labelledby="quick-search-title" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose();}}}>
  <header className="quickSearchHeader"><div><h2 id="quick-search-title">البحث السريع</h2><small>{['الأقسام',...allowed.filter(id=>id!=='all').map(id=>labels[id])].join(' · ')}</small></div><button type="button" className="quickSearchClose" onClick={onClose} aria-label="إغلاق البحث"><AppIcon name="close" size={20}/></button></header>
  <div className="quickSearchInput"><AppIcon name="search" size={21}/><input ref={input} value={query} maxLength={100} onChange={e=>setQuery(e.target.value)} placeholder={withEntities?"اكتب اسم القسم أو ابحث بالاسم…":"اكتب اسم القسم…"} aria-label="البحث العام" autoComplete="off" enterKeyHint="search"/>{query&&<button type="button" aria-label="مسح البحث" onClick={()=>{setQuery('');input.current?.focus();}}><AppIcon name="close" size={16}/></button>}</div>
  {withEntities&&<div className="quickSearchTabs" role="group" aria-label="نوع نتائج البحث">{allowed.map(id=><button key={id} type="button" aria-pressed={category===id} onClick={()=>setCategory(id)}>{labels[id]}</button>)}</div>}
  <div className="quickSearchBody" aria-busy={loading}>
   {!ready&&<div className="quickSearchEmpty"><AppIcon name="search" size={28}/><b>{withEntities?"ابحث في الأقسام والبيانات المتاحة لك":"ابحث في أقسامك"}</b><p>اكتب حرفين أو أكثر لعرض النتائج.</p></div>}
   {ready&&sectionRows.length>0&&<section className="quickSearchGroup" aria-label="نتائج الأقسام"><h3><AppIcon name="grid" size={17}/>أقسام البرنامج</h3><div className="quickSearchSections">{sectionRows.map(([id,label])=><button key={id} type="button" onClick={()=>navigate(id)}><AppIcon name={id} size={18}/>{label}</button>)}</div></section>}
   {loading&&<p className="quickSearchState" role="status">جاري البحث…</p>}
   {error&&<div className="quickSearchError" role="alert">{error}<button type="button" onClick={()=>setRetry(v=>v+1)}>إعادة المحاولة</button></div>}
   {ready&&!loading&&!error&&count===0&&<p className="quickSearchState" role="status">لا توجد نتائج ضمن صلاحياتك. جرّب اسماً آخر.</p>}
   {result.customers.length>0&&<section className="quickSearchGroup" aria-label="نتائج العملاء"><h3><AppIcon name="customers" size={17}/>العملاء <small>{result.customers.length}{result.more.customers?'+':''}</small></h3>{result.customers.map(row=><PartyResult key={row.id} row={row} onOpen={()=>account('customers',row)}/>)}{result.more.customers&&<button type="button" className="quickSearchMore" onClick={()=>more('customers')}>{category==='customers'?'توجد نتائج أخرى؛ أكمل الاسم أو رقم الهاتف':'المزيد من العملاء'}</button>}</section>}
   {result.products.length>0&&<section className="quickSearchGroup" aria-label="نتائج المواد"><h3><AppIcon name="products" size={17}/>المواد <small>{result.products.length}{result.more.products?'+':''}</small></h3><p className="quickSearchScope">الكميات المتاحة في المخازن المسموحة لك</p>{result.products.map(row=><details className="quickSearchProduct" key={row.id}><summary><span className="quickSearchProductName"><b dir="auto">{row.name}</b><small>{[row.brand,row.category,row.code&&'كود '+row.code].filter(Boolean).join(' · ')}</small></span><span className={Number(row.qty)>0?'quickSearchStock':'quickSearchOut'}><small>المتوفر</small><strong>{money(row.qty)}</strong></span><AppIcon name="chevron" size={16}/>{!isWarehouse(profile)&&Object.hasOwn(row,'cost')&&<span className="quickSearchPrices"><span><small>آخر سعر بيع مسجّل</small><b>{row.lastSale?<bdi>{money(row.lastSale.amount)} د.ع</bdi>:'غير مسجّل'}</b></span><span><small>{row.personalPriceBasis?'سعر الجملة المحدد':'كلفة الوحدة'}</small><b>{row.cost==null?'غير محدد':<bdi>{money(row.cost)} د.ع</bdi>}</b></span></span>}</summary><div className="quickSearchProductDetail">{row.warehouses.map(w=><div key={w.id}><span>{w.name}{!w.active&&<small> · متوقف</small>}</span><b>{money(w.qty)} متاح{Number(w.reserved)>0&&<small> · {money(w.reserved)} محجوز</small>}</b></div>)}{!isWarehouse(profile)&&row.lastSale&&<p>آخر سعر بيع مسجّل ضمن صلاحياتك بتاريخ {new Date(row.lastSale.date).toLocaleDateString('en-GB',{timeZone:'Asia/Baghdad'})}. يتحدد سعر البيع عند إصدار الفاتورة.</p>}</div></details>)}{result.more.products&&<button type="button" className="quickSearchMore" onClick={()=>more('products')}>{category==='products'?'توجد نتائج أخرى؛ أكمل الاسم أو كود المادة':'المزيد من المواد'}</button>}</section>}
   {result.suppliers.length>0&&<section className="quickSearchGroup" aria-label="نتائج الموردين"><h3><AppIcon name="suppliers" size={17}/>الموردون <small>{result.suppliers.length}{result.more.suppliers?'+':''}</small></h3>{result.suppliers.map(row=><PartyResult key={row.id} row={row} supplier onOpen={canOpenPage(profile,'supplierStatement')?()=>account('suppliers',row):undefined}/>)}{result.more.suppliers&&<button type="button" className="quickSearchMore" onClick={()=>more('suppliers')}>{category==='suppliers'?'توجد نتائج أخرى؛ أكمل اسم المورد':'المزيد من الموردين'}</button>}</section>}
  </div>
 </dialog>;
}
