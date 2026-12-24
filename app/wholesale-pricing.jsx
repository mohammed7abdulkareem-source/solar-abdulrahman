'use client';
import {memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {canManageWholesalePricing,isAdministrator} from './access-utils.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {priceListLabels} from './price-lists.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {formatMoney as money} from './money-format.mjs';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {VALUATION_EVENT} from './valuation-events.mjs';
import {saveRequest} from './save-request.mjs';
import {unlockNotificationSound,playNotificationSound} from './notification-sound.mjs';
import {WHOLESALE_PRICE_BATCH_LIMIT,availableWholesalePriceProducts,refreshWholesalePricing,wholesaleEffectivePrice,systemEffectivePrice,priceChannelValidation,wholesalePriceSaveNotice,wholesalePriceDraft,wholesalePriceChanged,wholesalePriceValidation,wholesalePriceItems,readWholesalePriceAttempt,rememberWholesalePriceAttempt,clearWholesalePriceAttempt} from './wholesale-pricing-utils.mjs';
import AppIcon from './app-icons';
import MoneyInput from './money-input';
import dynamic from 'next/dynamic';
const ProfitBasisUsers=dynamic(()=>import('./profit-basis-users'),{loading:()=><p className="wpLoading" role="status">جارٍ تحميل إعدادات الربح…</p>});
import './wholesale-pricing.css';

const dateLabel=value=>{const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}):'لم يُسجل تغيير بعد';};
const PAGE_SIZE=24;
const isManual=price=>price?.enabled===true&&Number(price.minPrice)>0;
const channelValue=(row,key)=>key==='wholesale'?row:row?.[key+'Price'];
const channels=Object.keys(priceListLabels);
function PriceChannel({row,draft,channel,disabled,restricted,onChange}){
 const price=channelValue(row,channel),value=channelValue(draft,channel);
 const system=channel==='system',inputId=channel+'-minimum-'+row.id;
 const label=priceListLabels[channel],inputName='سعر '+label+' — '+row.name;
 if(!price||!value)return <td className="wpPriceCell" data-price-channel={channel}><p className="wpRowError">تعذّر تحميل سعر {label}. حدّث القائمة للمحاولة مجدداً.</p></td>;
 const quote=edited=>system?systemEffectivePrice(row,edited,restricted):wholesaleEffectivePrice(row,edited,restricted,channel);
 const effective=quote(draft);
 const changed=price.enabled!==value.enabled||String(price.minPrice??'')!==value.minPrice;
 const error=priceChannelValidation(value,price);
 const old=changed?quote(null):null;
 const loss=!error&&!restricted&&value.enabled&&row.cost!=null&&effective.amount!=null&&Number(effective.amount)<Number(row.cost);
 const storedInactive=!value.enabled&&value.minPrice!=='';
 return <td className="wpPriceCell" data-price-channel={channel} data-manual={value.enabled} data-changed={changed}>
  <div className="wpChannelHead">
   <label htmlFor={inputId} className="wpPriceLabel"><AppIcon name={system?'sun':channel==='trade'?'tag':'package'} size={17}/>{label}</label>
   <label className="wpApply"><input type="checkbox" aria-label={'اعتماد '+inputName} checked={value.enabled} onChange={event=>onChange({enabled:event.target.checked})} disabled={disabled}/><span>يدوي</span></label>
  </div>
  <div className="wpPriceInput">
   <MoneyInput id={inputId} aria-label={inputName} value={value.minPrice} onChange={minPrice=>onChange({minPrice})} disabled={disabled} placeholder="أدخل السعر اليدوي" aria-invalid={!!error} aria-describedby={error?inputId+'-error':inputId+'-effective'}/>
   <span>د.ع</span>
  </div>
  {error?<p className="wpRowError" id={inputId+'-error'}>{error}</p>:
   <div className="wpEffective" id={inputId+'-effective'} data-label={changed?'السعر بعد الحفظ':inputName} data-floor-source={effective.source}>
    <small className="wpFloorSource">{effective.source==='cost'?'تلقائي حسب الكلفة':changed?'السعر بعد الحفظ':'السعر المعتمد'}</small>
    {effective.amount!=null?<strong className="wpCost"><bdi dir="ltr">{formatMaterialUnitPrice(effective.amount)}</bdi> <small>د.ع</small></strong>:!restricted&&<span>غير متاح</span>}
   </div>}
  {storedInactive&&!error&&<small className="wpInactive">السعر المكتوب غير مطبّق. فعّل «يدوي» لاعتماده.</small>}
  {changed&&old&&!error&&<small className="wpPrior">قبل التعديل · {old.amount==null?'تلقائي':<><bdi dir="ltr">{formatMaterialUnitPrice(old.amount)}</bdi> د.ع</>}</small>}
  {loss&&<small className="wpLoss" role="status"><AppIcon name="info" size={15}/>السعر أقل من الكلفة بمقدار <bdi dir="ltr">{money(Number(row.cost)-Number(effective.amount))}</bdi> د.ع</small>}
 </td>;
}

function PriceHistory({row}){
 if(!channels.some(key=>channelValue(row,key)?.updatedAt))return null;
 return <details className="wpHistory">
  <summary>آخر تعديل</summary>
  {channels.map(key=>[channelValue(row,key),priceListLabels[key]]).map(([price,label])=>price?.updatedAt&&<small key={label} className="wpProductMeta"><b>{label}</b> · {dateLabel(price.updatedAt)}{price.updatedByName?' · '+price.updatedByName:''}</small>)}
 </details>;
}

const ProductPriceRow=memo(function ProductPriceRow({row,edited,visibleChannels,restricted,disabled,onChange,onReset}){
 const draft=edited||wholesalePriceDraft(row);
 const changed=wholesalePriceChanged(row,draft);
 return <tr className={changed?'isDirty':''} data-price-product={row.id}>
  <td className="wpProduct">
   <div className="wpProductHead">
    <bdi className="wpProductName">{row.name}</bdi>
    <span className="wpQty">متوفر <bdi dir="ltr">{money(row.qty)}</bdi></span>
   </div>
   <span className="wpProductMeta">{[row.code&&'كود '+row.code,row.brand,row.category].filter(Boolean).join(' · ')}</span>
   <div className="wpStock">
    {!restricted&&row.cost!=null&&<span className="wpCostNote">كلفة الوحدة <bdi dir="ltr">{formatMaterialUnitPrice(row.cost)}</bdi> د.ع</span>}
    <PriceHistory row={row}/>
   </div>
   {changed&&<div className="wpEditMeta"><span className="wpRowChanged">غير محفوظ</span>
    <button type="button" onClick={()=>onReset(row.id)} disabled={disabled} aria-label={'التراجع عن تعديل '+row.name}>تراجع</button></div>}
  </td>
  {visibleChannels.map(key=><PriceChannel key={key} channel={key} row={row} draft={draft} restricted={restricted} disabled={disabled} onChange={patch=>onChange(row,patch,key)}/>)}
 </tr>;
});

export default function WholesalePricing({profile}){
 const allowed=canManageWholesalePricing(profile),userId=profile?.id;
 const [panel,setPanel]=useState('prices'),[basisOpened,setBasisOpened]=useState(false);
 const [list,setList]=useState('all');
 const visibleChannels=useMemo(()=>list==='all'?channels:[list],[list]);
 const top=useRef(null),catalog=useRef(null);
 const [data,setData]=useState(null),[drafts,setDrafts]=useState({}),[query,setQuery]=useState(''),[filter,setFilter]=useState('available'),[limit,setLimit]=useState(PAGE_SIZE),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(null),[conflict,setConflict]=useState(false),[reloadWarning,setReloadWarning]=useState(false);
 const sequence=useRef(0),controller=useRef(null),lock=useRef(false),mounted=useRef(true),liveUser=useRef(userId);liveUser.current=userId;
 const personalPrices=usesPersonalSalePrices(profile);
 const products=useMemo(()=>availableWholesalePriceProducts(data?.products),[data?.products]),dirtyRows=products.filter(row=>wholesalePriceChanged(row,drafts[row.id])),dirtyCount=dirtyRows.length;
 const rowErrors=Object.fromEntries(dirtyRows.map(row=>[row.id,wholesalePriceValidation(drafts[row.id],row)]).filter(([,message])=>message));
 const frozen=loading||busy||!!pending||conflict||!data;
 const edits=useRef(false),suspendRefresh=useRef(true);
 edits.current=dirtyCount>0;
 suspendRefresh.current=!data||loading||busy||!!pending||conflict;
 const [refreshError,setRefreshError]=useState(false);
 const load=useCallback(async(background=false)=>{
  if(!allowed||lock.current||(background&&(suspendRefresh.current||controller.current)))return;
  const request=++sequence.current;controller.current?.abort();const nextController=new AbortController();controller.current=nextController;
  if(!background){setLoading(true);setError('');}const timer=setTimeout(()=>nextController.abort(),15000);
  try{
   const result=await supabase.rpc('solar_wholesale_pricing',{action:'state'}).abortSignal(nextController.signal);
   if(request!==sequence.current||liveUser.current!==userId)return;
   if(result.error)throw result.error;
   if(!result.data?.canManage||result.data.currency!=='IQD'||!Array.isArray(result.data.products))throw new Error('تعذر تحميل أسعار المواد ضمن صلاحيات حسابك.');
   setRefreshError(false);
   if(background)setData(previous=>refreshWholesalePricing(previous,result.data,edits.current));
   else{setData(result.data);setDrafts({});setConflict(false);setReloadWarning(false);setLimit(PAGE_SIZE);}
  }catch(failure){if(request===sequence.current&&liveUser.current===userId){
   if(background)setRefreshError(true);
   else{setData(null);setError(nextController.signal.aborted?'تأخر تحميل أسعار المواد. تحقق من الاتصال وحاول مجدداً.':failure.message||'تعذر تحميل أسعار المواد.');}
  }}finally{clearTimeout(timer);if(controller.current===nextController)controller.current=null;if(!background&&request===sequence.current&&liveUser.current===userId)setLoading(false);}
 },[allowed,userId]);
 useEffect(()=>{mounted.current=true;setData(null);setDrafts({});setNotice('');setPending(readWholesalePriceAttempt(userId));setConflict(false);setReloadWarning(false);void load();return()=>{mounted.current=false;++sequence.current;controller.current?.abort();};},[load,userId]);
 useEffect(()=>{
  if(!allowed)return;
  const refresh=()=>{if(document.visibilityState==='visible')void load(true);};
  const events=[VALUATION_EVENT,'solar-warehouse-changed','solar-notification','focus','online'];
  for(const event of events)window.addEventListener(event,refresh);
  document.addEventListener('visibilitychange',refresh);
  const timer=setInterval(refresh,60000);
  return()=>{clearInterval(timer);for(const event of events)window.removeEventListener(event,refresh);document.removeEventListener('visibilitychange',refresh);};
 },[allowed,load]);
 useEffect(()=>{if(error||notice)top.current?.scrollIntoView({block:'nearest'});},[notice,error]);
 useEffect(()=>{setLimit(PAGE_SIZE);},[query,filter,list]);
 const matches=useMemo(()=>{
  const words=normalizeSearch(query).split(/\s+/).filter(Boolean);
  return products.filter(row=>{
   if(words.length){
    const text=normalizeSearch([row.name,row.code,row.brand,row.category].join(' '));
    if(!words.every(word=>text.includes(word)))return false;
   }
   // Keep the row visible until save, even when changing its mode under a filter.
   switch(filter){
    case 'active':return visibleChannels.some(key=>isManual(channelValue(row,key)));
    case 'auto':return visibleChannels.some(key=>!isManual(channelValue(row,key)));
    case 'changed':return wholesalePriceChanged(row,drafts[row.id]);
    default:return true;
   }
  });
 },[products,query,filter,drafts,visibleChannels]);
 const changeRow=useCallback((row,patch,channel)=>{
  if(frozen)return;
  setDrafts(previous=>{
   const current=previous[row.id]||wholesalePriceDraft(row);
   const key=channel+'Price';
   const next=channel==='wholesale'?{...current,...patch}:{...current,[key]:{...current[key],...patch}};
   if(!wholesalePriceChanged(row,next)){const copy={...previous};delete copy[row.id];return copy;}
   return {...previous,[row.id]:next};
  });
  setError('');setNotice('');
 },[frozen]);
 const resetRow=useCallback(id=>{
  if(frozen)return;
  setDrafts(previous=>{const next={...previous};delete next[id];return next;});
  setError('');setNotice('');
 },[frozen]);
 function reload(){if(busy||pending)return;if(Object.keys(drafts).length){setReloadWarning(true);return;}void load();}
 async function write(action,payload){
  if(lock.current||!allowed||(!pending&&(!data||loading||conflict)))return;
  const attempt=pending||{id:crypto.randomUUID(),action,payload};
  if(!rememberWholesalePriceAttempt(userId,attempt)){setError('تعذر تجهيز الحفظ على هذا الجهاز. تحقق من مساحة الجهاز وإعدادات المتصفح ثم حاول مجدداً.');return;}
  lock.current=true;setBusy(true);setError('');setNotice('');setPending(attempt);void unlockNotificationSound();
  ++sequence.current;controller.current?.abort();
  try{
   const result=await saveRequest(signal=>supabase.rpc('solar_wholesale_pricing',{action:attempt.action,request_id:attempt.id,payload:attempt.payload}).abortSignal(signal));
   if(result.error)throw result.error;
   if(!result.data?.canManage||result.data.currency!=='IQD'||!Array.isArray(result.data.products))throw new Error('لم يصل تأكيد كامل لحفظ أسعار المواد.');
   clearWholesalePriceAttempt(userId,attempt.id);
   if(!mounted.current||liveUser.current!==userId)return;
   setPending(null);setConflict(false);setReloadWarning(false);
   setData(result.data);
   setDrafts(previous=>{const next={...previous};for(const item of attempt.payload.items)delete next[item.productId];return next;});
   setNotice(wholesalePriceSaveNotice(attempt.action,attempt.payload,result.data));
   window.dispatchEvent(new CustomEvent('solar-wholesale-pricing'));void playNotificationSound();
  }catch(failure){
   if(!mounted.current||liveUser.current!==userId)return;
   const definitive=/^[0-9A-Z]{5}$/.test(failure.code||'');
   if(definitive){clearWholesalePriceAttempt(userId,attempt.id);setPending(null);if(['PT409','40001'].includes(failure.code))setConflict(true);}
   setError(definitive?(['PT409','40001'].includes(failure.code)?'تغيّرت الأسعار بواسطة مستخدم آخر. تعديلاتك محفوظة أمامك؛ حدّث القائمة وراجع الأسعار قبل الحفظ.':failure.message||'تعذر حفظ أسعار المواد.'):'لم يتأكد الحفظ بسبب الاتصال. أعد تأكيد الطلب نفسه أدناه لتجنب تكرار التغيير أو الإشعار.');
  }finally{lock.current=false;if(mounted.current&&liveUser.current===userId)setBusy(false);}
 }
 function save(event){
  event.preventDefault();if(frozen||!dirtyCount)return;
  if(Object.keys(rowErrors).length){setError('راجع أسعار المواد المشار إليها قبل الحفظ.');return;}
  void write('save',{items:wholesalePriceItems(products,drafts)});
 }
 if(!allowed)return <p className="wpAlert" role="alert">إدارة أسعار المواد غير متاحة ضمن صلاحيات حسابك.</p>;
 return <section className="wholesalePricing" aria-label="إدارة أسعار المواد">
  <nav className="wpTabs" aria-label="أقسام أسعار المواد" ref={top}>
   {[
    ['prices','الأسعار','tag',dirtyCount>0],
    ...(isAdministrator(profile)?[['basis','أساس الربح','users']]:[])
   ].map(([key,title,icon,dirty])=><button type="button" key={key} aria-label={title} aria-pressed={panel===key}
    onClick={()=>{setPanel(key);if(key==='basis')setBasisOpened(true);}}>
    <AppIcon name={icon} size={18}/><span>{title}</span>{dirty&&<i title="تعديلات غير محفوظة" aria-label="تعديلات غير محفوظة"/>}
   </button>)}
  </nav>
  {error&&<p className="wpAlert" role="alert">{error}</p>}{notice&&<p className="wpSuccess" role="status">{notice}</p>}
  {pending&&<div className="wpPending" role="status"><span>يوجد طلب حفظ لم يتأكد بعد. تبقى بيانات الطلب ثابتة حتى تأكيد النتيجة.</span><button type="button" disabled={busy||loading} onClick={()=>write(pending.action,pending.payload)}>{busy?'جاري التأكيد…':'تأكيد حفظ أسعار المواد السابق'}</button></div>}
  {isAdministrator(profile)&&basisOpened&&<div className="wpBasisView" hidden={panel!=='basis'}><ProfitBasisUsers key={userId} actorId={userId}/></div>}
  {panel==='basis'?null:loading?<div className="wpLoading" role="status"><AppIcon name="refresh" size={19}/>جاري تحميل المواد والأسعار…</div>:!data?<div className="wpEmpty"><p>لم تُحمّل قائمة الأسعار.</p><button type="button" onClick={()=>void load()}><AppIcon name="refresh" size={17}/>إعادة التحميل</button></div>:<>
   {reloadWarning&&<div className="wpReloadWarning"><span>تحديث القائمة يلغي التعديلات غير المحفوظة على الأسعار.</span><div><button type="button" onClick={()=>void load()}>تحديث وإلغاء التعديلات</button><button type="button" onClick={()=>setReloadWarning(false)}>الاحتفاظ بالتعديلات</button></div></div>}
   <div className="wpSummary" role="group" aria-label="عرض قائمة أسعار">
    {['all',...channels].map(key=>
     <button key={key} type="button" aria-pressed={list===key} onClick={()=>setList(key)}>
      <span>{key==='all'?'كل القوائم':priceListLabels[key]}</span>
      <small>{key==='all'?money(products.length)+' مادة متوفرة':money(products.filter(row=>isManual(channelValue(row,key))).length)+' بسعر يدوي'}</small>
     </button>)}
   </div>
   <form onSubmit={save}>
    <section className="wpCatalog" ref={catalog}>
     <header className="wpCatalogHead">
      <h3>{list==='all'?'أسعار المواد':priceListLabels[list]} <small>د.ع</small></h3>
      <div className="wpCatalogActions">
       <button type="button" className="wpCatalogRefresh" aria-label="تحديث أسعار المواد" title="تحديث" disabled={busy||!!pending} onClick={reload}><AppIcon name="refresh" size={17}/></button>
       <button type="submit" className="wpQuickSave" aria-label="حفظ الأسعار" disabled={frozen||!dirtyCount||Object.keys(rowErrors).length>0}>
        <AppIcon name={busy?'refresh':'check'} size={17}/>{busy?'جارٍ الحفظ…':dirtyCount?'حفظ ('+dirtyCount+')':'حفظ'}</button>
      </div>
     </header>
     {refreshError&&<p className="wpScopeError" role="status">تعذّر تحديث الكلفة. <button type="button" onClick={()=>void load(true)}>إعادة المحاولة</button></p>}
     <div className="wpFilters">
      <label className="wpSearch"><AppIcon name="search" size={18}/>
       <input aria-label="البحث في أسعار المواد" value={query} onChange={event=>setQuery(event.target.value)} placeholder="اسم المادة أو الكود أو العلامة"/>
       {query&&<button type="button" aria-label="مسح البحث" onClick={()=>setQuery('')}><AppIcon name="close" size={16}/></button>}
      </label>
      <label className="wpFilterSelect"><span className="wpVisuallyHidden">عرض</span>
       <select aria-label="تصفية أسعار المواد" value={filter} onChange={event=>setFilter(event.target.value)}>
        <option value="available">كل المواد المتوفرة</option><option value="active">بسعر يدوي</option><option value="auto">بسعر تلقائي</option>
        <option value="changed">التعديلات الحالية</option>
       </select>
      </label>
      <span className="wpFilterCount">العدد {money(matches.length)}</span>
     </div>
     <details className="wpGuide"><summary><AppIcon name="info" size={16}/>كيف يُعتمد السعر؟</summary>
      <p>لكل مستخدم قائمة واحدة للبيع بالجملة، إما «جملة الجملة» أو «الجملة». المنظومات تعتمد سعر المفرد فقط. أدخل السعر المقرّر وحدّد «يدوي» ثم احفظ. يمكن تعديل سعر البيع داخل فاتورة الجملة.</p>
      <p>عند إلغاء التحديد يُحفظ الرقم للرجوع إليه وتُستخدم الكلفة الحالية تلقائياً. يسري التعديل على العمليات الجديدة ويصل إشعار لكل قائمة تغيّرت حسب الصلاحيات.</p>
     </details>
     {!!dirtyCount&&<div className="wpReviewLine"><span>{Object.keys(rowErrors).length?'راجع الأسعار غير الصالحة':'مواد معدّلة ('+dirtyCount+')'}</span>
      <button type="button" onClick={()=>{setList('all');setFilter(filter==='changed'?'available':'changed');setQuery('');}}>{filter==='changed'?'عرض الكل':'مراجعة التعديلات'}</button></div>}
     {!matches.length?<div className="wpEmpty"><AppIcon name="package" size={25}/><p>{query||filter!=='available'?'لا توجد مواد متوفرة مطابقة للبحث والتصفية.':'لا توجد مواد بكميات متوفرة ضمن مخازنك المسموحة.'}</p>{(query||filter!=='available')&&<button type="button" onClick={()=>{setFilter('available');setQuery('');}}>إلغاء التصفية</button>}</div>:<div className="wpTableWrap"><table className="wpTable" data-list={list}><thead className="wpVisuallyHidden"><tr><th scope="col">المادة</th>{visibleChannels.map(key=><th key={key} scope="col">{priceListLabels[key]}</th>)}</tr></thead><tbody>{matches.slice(0,limit).map(row=>
      <ProductPriceRow key={row.id} row={row} visibleChannels={visibleChannels} edited={drafts[row.id]} restricted={personalPrices||row.personalPriceBasis===true}
       disabled={frozen||(!drafts[row.id]&&dirtyCount>=WHOLESALE_PRICE_BATCH_LIMIT)} onChange={changeRow} onReset={resetRow}/>
     )}</tbody></table></div>}
     {matches.length>limit&&<button type="button" className="wpLoadMore" onClick={()=>setLimit(value=>value+PAGE_SIZE)}>عرض {Math.min(PAGE_SIZE,matches.length-limit)} مادة أخرى</button>}
    </section>
    {!!dirtyCount&&<div className="wpSaveBar"><div>
     <b>بانتظار الحفظ ({dirtyCount})</b>
     <button type="button" onClick={()=>{setList('all');setFilter('changed');setQuery('');catalog.current?.scrollIntoView({block:'start'});}}>مراجعة التعديلات</button></div>
     <button type="submit" aria-label="حفظ الأسعار من أسفل القائمة" disabled={frozen||!!Object.keys(rowErrors).length}>
      <AppIcon name={busy?'refresh':'check'} size={18}/>{busy?'جارٍ الحفظ…':'حفظ التعديلات'}</button>
    </div>}
    {dirtyCount>=WHOLESALE_PRICE_BATCH_LIMIT&&<p className="wpPrivateNote">احفظ هذه التعديلات قبل تعديل مواد أخرى.</p>}
   </form>
  </>}
 </section>;
}
