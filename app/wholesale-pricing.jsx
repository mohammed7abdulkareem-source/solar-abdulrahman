'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {canManageWholesalePricing,isAdministrator} from './access-utils.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {formatMoney as money} from './money-format.mjs';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {VALUATION_EVENT} from './valuation-events.mjs';
import {saveRequest} from './save-request.mjs';
import {unlockNotificationSound,playNotificationSound} from './notification-sound.mjs';
import {WHOLESALE_PRICE_BATCH_LIMIT,availableWholesalePriceProducts,refreshWholesalePricing,reconcileWholesaleSave,wholesaleEffectivePrice,systemEffectivePrice,priceChannelValidation,wholesalePriceSaveNotice,wholesalePriceDraft,wholesalePriceChanged,wholesalePriceValidation,wholesalePriceItems,wholesaleConfigurationDraft,wholesaleConfigurationChanged,wholesaleConfigurationValidation,wholesaleConfigurationPayload,wholesaleConfigurationUser,readWholesalePriceAttempt,rememberWholesalePriceAttempt,clearWholesalePriceAttempt} from './wholesale-pricing-utils.mjs';
import AppIcon from './app-icons';
import MoneyInput from './money-input';
import ProfitBasisUsers from './profit-basis-users';
import './wholesale-pricing.css';

const dateLabel=value=>{const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}):'لم يُسجل تغيير بعد';};
const PAGE_SIZE=40;
const hasScopeState=state=>['all','selected'].includes(state?.scopeMode)&&typeof state?.scopeConfigured==='boolean'&&Array.isArray(state?.eligibleUsers)&&Array.isArray(state?.selectedUserIds);
const scopeStatus=user=>user.effectiveEnforced===true?'سعر إلزامي':user.reason==='override'?'بيع حر بصلاحية':user.reason==='outside_scope'?'بيع حر · خارج النطاق':user.reason==='disabled'?'الإلزام متوقف':'بانتظار التحديث';
const isManual=price=>price?.enabled===true&&Number(price.minPrice)>0;
function PriceChannel({row,draft,system=false,disabled,restricted,onChange}){
 const price=system?row.systemPrice:row;
 const value=system?draft.systemPrice:draft;
 const channel=system?'system':'wholesale',inputId=channel+'-minimum-'+row.id;
 const label=system?'سعر المنظومات (المفرد)':'سعر الجملة';
 const inputName=(system?label:'سعر المادة اليدوي')+' — '+row.name;
 if(!price||!value)return <td className="wpPriceCell" data-price-channel={channel}><p className="wpRowError">تعذّر تحميل سعر المنظومات. حدّث القائمة للمحاولة مجدداً.</p></td>;
 const effective=system?systemEffectivePrice(row,draft,restricted):wholesaleEffectivePrice(row,draft,restricted);
 const changed=price.enabled!==value.enabled||String(price.minPrice??'')!==value.minPrice;
 const error=priceChannelValidation(value,price);
 return <td className="wpPriceCell" data-price-channel={channel}>
  <div className="wpChannelHead">
   <label htmlFor={inputId} className="wpPriceLabel"><AppIcon name={system?'sun':'package'} size={17}/>{label}</label>
   <label className="wpApply"><input type="checkbox" aria-label={'اعتماد '+inputName} checked={value.enabled} onChange={event=>onChange({enabled:event.target.checked})} disabled={disabled}/><span>يدوي</span></label>
  </div>
  <div className="wpPriceInput">
   <MoneyInput id={inputId} aria-label={inputName} value={value.minPrice} onChange={minPrice=>onChange({minPrice})} disabled={disabled} placeholder="سعر اختياري" aria-invalid={!!error} aria-describedby={error?inputId+'-error':inputId+'-effective'}/>
   <span>د.ع</span>
  </div>
  {error?<p className="wpRowError" id={inputId+'-error'}>{error}</p>:
   <div className="wpEffective" id={inputId+'-effective'} data-label={changed?'السعر بعد الحفظ':system?'سعر المنظومات المعتمد':'الحد الأدنى لسعر المادة'} data-floor-source={effective.source}>
    <small className="wpFloorSource">{effective.source==='cost'?'تلقائي حسب الكلفة':changed?'السعر بعد الحفظ':'السعر المعتمد'}</small>
    {effective.amount!=null?<strong className="wpCost"><bdi dir="ltr">{system?formatMaterialUnitPrice(effective.amount):money(effective.amount)}</bdi> <small>د.ع</small></strong>:!restricted&&<span>غير متاح</span>}
   </div>}
 </td>;
}

function PriceHistory({row}){
 if(!row.updatedAt&&!row.systemPrice?.updatedAt)return null;
 return <details className="wpHistory">
  <summary>آخر تعديل</summary>
  {[[row,'الجملة'],[row.systemPrice,'المنظومات']].map(([price,label])=>price?.updatedAt&&<small key={label} className="wpProductMeta"><b>{label}</b> · {dateLabel(price.updatedAt)}{price.updatedByName?' · '+price.updatedByName:''}</small>)}
 </details>;
}

export default function WholesalePricing({profile}){
 const allowed=canManageWholesalePricing(profile),userId=profile?.id;
 const [data,setData]=useState(null),[drafts,setDrafts]=useState({}),[query,setQuery]=useState(''),[filter,setFilter]=useState('available'),[limit,setLimit]=useState(PAGE_SIZE),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[pending,setPending]=useState(null),[conflict,setConflict]=useState(false),[reloadWarning,setReloadWarning]=useState(false);
 const [configurationDraft,setConfigurationDraft]=useState(null),[usersQuery,setUsersQuery]=useState('');
 const sequence=useRef(0),controller=useRef(null),lock=useRef(false),mounted=useRef(true),liveUser=useRef(userId);liveUser.current=userId;
 const personalPrices=usesPersonalSalePrices(profile);
 const products=useMemo(()=>availableWholesalePriceProducts(data?.products),[data?.products]),dirtyRows=products.filter(row=>wholesalePriceChanged(row,drafts[row.id])),dirtyCount=dirtyRows.length;
 const rowErrors=Object.fromEntries(dirtyRows.map(row=>[row.id,wholesalePriceValidation(drafts[row.id],row)]).filter(([,message])=>message));
 const frozen=loading||busy||!!pending||conflict||!data;
 const scopeReady=hasScopeState(data),configuration=configurationDraft||wholesaleConfigurationDraft(data),configurationDirty=wholesaleConfigurationChanged(data,configurationDraft),configurationNeedsSave=scopeReady&&(!data.scopeConfigured||configurationDirty),configurationError=wholesaleConfigurationValidation(configuration,data?.eligibleUsers),scopeUsers=(data?.eligibleUsers||[]).filter(user=>!usersQuery||normalizeSearch(user.name).includes(normalizeSearch(usersQuery)));
 const selectedCount=configuration.mode==='all'?(data?.eligibleUsers?.length||0):configuration.userIds.length;
 const allUsersInput=useRef(null);
 useEffect(()=>{if(allUsersInput.current)allUsersInput.current.indeterminate=configuration.mode==='selected'&&selectedCount>0;},[configuration.mode,selectedCount,loading,scopeReady]);
 const edits=useRef(false),suspendRefresh=useRef(true);
 edits.current=dirtyCount>0||configurationDirty;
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
   else{setData(result.data);setDrafts({});setConfigurationDraft(null);setConflict(false);setReloadWarning(false);setLimit(PAGE_SIZE);}
  }catch(failure){if(request===sequence.current&&liveUser.current===userId){
   if(background)setRefreshError(true);
   else{setData(null);setError(nextController.signal.aborted?'تأخر تحميل أسعار المواد. تحقق من الاتصال وحاول مجدداً.':failure.message||'تعذر تحميل أسعار المواد.');}
  }}finally{clearTimeout(timer);if(controller.current===nextController)controller.current=null;if(!background&&request===sequence.current&&liveUser.current===userId)setLoading(false);}
 },[allowed,userId]);
 useEffect(()=>{mounted.current=true;setData(null);setDrafts({});setConfigurationDraft(null);setUsersQuery('');setNotice('');setPending(readWholesalePriceAttempt(userId));setConflict(false);setReloadWarning(false);void load();return()=>{mounted.current=false;++sequence.current;controller.current?.abort();};},[load,userId]);
 useEffect(()=>{
  if(!allowed)return;
  const refresh=()=>{if(document.visibilityState==='visible')void load(true);};
  const events=[VALUATION_EVENT,'solar-warehouse-changed','solar-notification','focus','online'];
  for(const event of events)window.addEventListener(event,refresh);
  document.addEventListener('visibilitychange',refresh);
  const timer=setInterval(refresh,60000);
  return()=>{clearInterval(timer);for(const event of events)window.removeEventListener(event,refresh);document.removeEventListener('visibilitychange',refresh);};
 },[allowed,load]);
 useEffect(()=>{setLimit(PAGE_SIZE);},[query,filter]);
 const matches=useMemo(()=>{
  const needle=normalizeSearch(query);
  return products.filter(row=>{
   if(needle&&!normalizeSearch([row.name,row.code,row.brand,row.category].join(' ')).includes(needle))return false;
   // Keep the row visible until save, even when changing its mode under a filter.
   switch(filter){
    case 'active':return isManual(row);
    case 'auto':return !isManual(row);
    case 'system-active':return isManual(row.systemPrice);
    case 'system-auto':return !!row.systemPrice&&!isManual(row.systemPrice);
    case 'changed':return wholesalePriceChanged(row,drafts[row.id]);
    default:return true;
   }
  });
 },[products,query,filter,drafts]);
 function changeRow(row,patch,system=false){
  if(frozen)return;
  setDrafts(previous=>{
   const current=previous[row.id]||wholesalePriceDraft(row);
   const next=system?{...current,systemPrice:{...current.systemPrice,...patch}}:{...current,...patch};
   if(!wholesalePriceChanged(row,next)){const copy={...previous};delete copy[row.id];return copy;}
   return {...previous,[row.id]:next};
  });
  setError('');setNotice('');
 }
 function changeConfiguration(patch){if(frozen)return;setConfigurationDraft(previous=>({...(previous||wholesaleConfigurationDraft(data)),...patch}));setError('');setNotice('');}
 function changeConfigurationUser(id,checked){if(frozen)return;setConfigurationDraft(previous=>wholesaleConfigurationUser(previous||wholesaleConfigurationDraft(data),id,checked,data.eligibleUsers));setError('');setNotice('');}
 function saveConfiguration(){if(frozen||!configurationNeedsSave)return;if(configurationError){setError(configurationError);return;}void write('configure',wholesaleConfigurationPayload(configuration,data.revision));}
 function reload(){if(busy||pending)return;if(Object.keys(drafts).length||configurationDirty){setReloadWarning(true);return;}void load();}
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
   if(['scope','configure'].includes(attempt.action)&&!hasScopeState(result.data))throw new Error('لم يصل تأكيد كامل لحفظ إعدادات الإلزام.');
   clearWholesalePriceAttempt(userId,attempt.id);
   if(!mounted.current||liveUser.current!==userId)return;
   setPending(null);setConflict(false);setReloadWarning(false);
   setData(reconcileWholesaleSave(data,result.data,attempt.action,dirtyCount>0,configurationDirty));
   if(attempt.action==='save')setDrafts(previous=>{const next={...previous};for(const item of attempt.payload.items)delete next[item.productId];return next;});
   if(['scope','configure','toggle'].includes(attempt.action))setConfigurationDraft(null);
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
  {error&&<p className="wpAlert" role="alert">{error}</p>}{notice&&<p className="wpSuccess" role="status">{notice}</p>}
  {pending&&<div className="wpPending" role="status"><span>يوجد طلب حفظ لم يتأكد بعد. تبقى بيانات الطلب ثابتة حتى تأكيد النتيجة.</span><button type="button" disabled={busy||loading} onClick={()=>write(pending.action,pending.payload)}>{busy?'جاري التأكيد…':'تأكيد حفظ أسعار المواد السابق'}</button></div>}
  {isAdministrator(profile)&&<ProfitBasisUsers key={userId} actorId={userId}/>}
  {loading?<div className="wpLoading" role="status"><AppIcon name="refresh" size={19}/>جاري تحميل المواد والأسعار…</div>:!data?<div className="wpEmpty"><p>لم تُحمّل قائمة الأسعار.</p><button type="button" onClick={()=>void load()}><AppIcon name="refresh" size={17}/>إعادة التحميل</button></div>:<>
   <section className={'wpPolicy wpUnifiedPolicy'+(data.enabled?' on':'')} aria-label="إعدادات إلزام أسعار المواد">
    <header className="wpPolicyHead"><h2>الحد الأدنى لبيع الجملة</h2><span className="wpSavedStatus"><i className="wpPolicyDot"/>المحفوظ: {data.enabled?'مفعّل':'متوقف'}</span></header>
    {scopeReady?<fieldset className="wpConfiguration" disabled={frozen}>
     <legend className="wpVisuallyHidden">تشغيل الإلزام واختيار المستخدمين</legend>
     <label className="wpMasterSwitch"><span><b>تشغيل الإلزام</b><small>على مبيعات الجملة للمستخدمين المختارين أدناه</small></span><input type="checkbox" role="switch" aria-label="تشغيل الإلزام" checked={configuration.enabled} onChange={event=>changeConfiguration({enabled:event.target.checked})}/><span className="wpSwitchTrack" aria-hidden="true"/></label>
     <div className="wpScopeListHead"><small>اختر المستخدمين · الشارات تعرض الحالة المحفوظة</small>{data.eligibleUsers.length>6&&<input aria-label="البحث في مستخدمي تسعير المواد" value={usersQuery} onChange={event=>setUsersQuery(event.target.value)} placeholder="ابحث باسم المستخدم…"/>}</div>
     <div className="wpUnifiedChecklist">
      <label className="wpSelectAll"><input ref={allUsersInput} type="checkbox" aria-label="تحديد جميع المستخدمين" checked={configuration.mode==='all'} onChange={event=>changeConfiguration({mode:event.target.checked?'all':'selected',userIds:[]})}/><span>تحديد جميع المستخدمين<small>يشمل المستخدمين الجدد أيضاً</small></span><strong>{money(selectedCount)} / {money(data.eligibleUsers.length)}</strong></label>
      <div className="wpScopeUsers">{scopeUsers.map(user=>{const checked=configuration.mode==='all'||configuration.userIds.includes(user.id);return <label key={user.id} className={'wpScopeUser'+(checked?' checked':'')}>
       <input type="checkbox" aria-label={'تطبيق الأسعار على — '+user.name} checked={checked} onChange={event=>changeConfigurationUser(user.id,event.target.checked)}/><span className="wpScopeUserName">{user.name}{user.isAdmin&&<small>إدارة البرنامج</small>}</span><span className={'wpScopeStatus '+(user.effectiveEnforced?'required':'free')}>{scopeStatus(user)}</span>
      </label>;})}</div>
      {!scopeUsers.length&&<p className="wpScopeEmpty">{usersQuery?'لا يوجد مستخدم مطابق للبحث.':'لا يوجد مستخدم متاح لبيع الجملة حالياً.'}</p>}
     </div>
     <p className="wpConfigurationHint">إيقاف الإلزام يحفظ اختياراتك ولا يغيّر أساس ربح المستخدمين.</p>
     {configurationError&&<p className="wpScopeError" role="status">{configurationError}</p>}
     <div className="wpConfigurationSave"><span>{configurationDirty?'تعديلات غير محفوظة':!data.scopeConfigured?'احفظ لاعتماد اختيارك؛ الاستثناءات السابقة ما زالت سارية.':'الإعدادات محفوظة'}</span><div>{configurationDirty&&<button type="button" onClick={()=>setConfigurationDraft(null)}>إلغاء التعديل</button>}<button type="button" className="primary" disabled={!configurationNeedsSave||!!configurationError} onClick={saveConfiguration}>{busy&&pending?.action==='configure'?'جاري الحفظ…':'حفظ إعدادات الإلزام'}</button></div></div>
    </fieldset>:<p className="wpScopeEmpty">حدّث القائمة لتحميل إعدادات الإلزام.</p>}
    <details className="wpPolicyDetails"><summary>كيف يُطبّق التسعير؟</summary><p>اختيارك في هذه القائمة هو المعتمد عند الحفظ، حتى للأدمن وأصحاب صلاحية البيع الحر. عند التشغيل يلتزم المستخدمون المحددون في بيع الجملة بسعر الجملة اليدوي للمواد المفعّلة وبالكلفة الحالية لبقية المواد. يتحدّث السعر التلقائي عند تغيّر الكلفة أو سعر الصرف.</p></details><div className="wpPolicyMeta"><span>آخر تعديل: <b>{dateLabel(data.updatedAt)}</b></span>{data.updatedByName&&<span>بواسطة: <b>{data.updatedByName}</b></span>}</div>
   </section>
   <div className="wpSummary">
    <div><span>مواد متوفرة</span><strong>{money(products.length)}</strong></div>
    <div><span>جملة يدوي</span><strong>{money(products.filter(isManual).length)}</strong></div>
    <div><span>مفرد يدوي</span><strong>{money(products.filter(row=>isManual(row.systemPrice)).length)}</strong></div>
   </div>
   <form onSubmit={save}>
    <section className="wpCatalog"><header className="wpCatalogHead"><h3>أسعار المواد</h3><div className="wpCatalogActions"><button type="button" className="wpCatalogRefresh" aria-label="تحديث أسعار المواد" title="تحديث" disabled={busy||!!pending} onClick={reload}><AppIcon name="refresh" size={17}/></button><button type="submit" className="wpQuickSave" aria-label="حفظ الأسعار" disabled={frozen||!dirtyCount||Object.keys(rowErrors).length>0}><AppIcon name={busy?'refresh':'check'} size={17}/>{busy?'جاري الحفظ…':dirtyCount?'حفظ ('+dirtyCount+')':'حفظ'}</button></div></header>
     <p className="wpFloorHint">لكل مادة سعران مستقلان. حدّد «يدوي» لاعتماد السعر المكتوب. عند إلغاء التحديد يبقى الرقم محفوظاً ويتبع السعر المعتمد الكلفة الحالية وسعر الصرف تلقائياً.</p>
     {refreshError&&<p className="wpScopeError" role="status">تعذّر تحديث الكلفة. <button type="button" onClick={()=>void load(true)}>إعادة المحاولة</button></p>}
     {reloadWarning&&<div className="wpReloadWarning"><span>تحديث القائمة يلغي تعديلاتك غير المحفوظة ويجلب آخر الأسعار المعتمدة.</span><div><button type="button" onClick={()=>void load()}>تحديث وإلغاء تعديلاتي</button><button type="button" onClick={()=>setReloadWarning(false)}>الاحتفاظ بتعديلاتي</button></div></div>}
     <div className="wpFilters"><label className="wpSearch"><AppIcon name="search" size={18}/><input aria-label="البحث في أسعار المواد" value={query} onChange={event=>setQuery(event.target.value)} placeholder="ابحث باسم المادة أو الكود أو البراند…"/></label><label className="wpFilterSelect">عرض<select aria-label="تصفية أسعار المواد" value={filter} onChange={event=>setFilter(event.target.value)}><option value="available">المتوفر بالمخزن</option><option value="active">الجملة · يدوي</option><option value="auto">الجملة · تلقائي</option><option value="system-active">المنظومات · يدوي</option><option value="system-auto">المنظومات · تلقائي</option><option value="changed">التعديلات الحالية</option></select></label><span className="wpFilterCount">{money(matches.length)} مادة</span></div>
     {!matches.length?<div className="wpEmpty"><AppIcon name="package" size={25}/><p>{query||filter!=='available'?'لا توجد مواد متوفرة مطابقة للبحث والتصفية.':'لا توجد مواد بكميات متوفرة ضمن مخازنك المسموحة.'}</p></div>:<div className="wpTableWrap"><table className="wpTable"><thead className="wpVisuallyHidden"><tr><th scope="col">المادة</th><th scope="col">سعر الجملة</th><th scope="col">سعر المنظومات (المفرد)</th></tr></thead><tbody>{matches.slice(0,limit).map(row=>{
      const draft=drafts[row.id]||wholesalePriceDraft(row),changed=wholesalePriceChanged(row,draft),disabled=frozen||(!changed&&dirtyCount>=WHOLESALE_PRICE_BATCH_LIMIT);
      const restricted=personalPrices||row.personalPriceBasis===true;
      return <tr key={row.id} className={changed?'isDirty':''} data-price-product={row.id}>
       <td className="wpProduct">
        <div className="wpProductHead"><bdi className="wpProductName">{row.name}</bdi>{changed&&<span className="wpRowChanged">غير محفوظ</span>}</div>
        <span className="wpProductMeta">{[row.code&&'كود '+row.code,row.brand,row.category].filter(Boolean).join(' · ')}</span>
        <div className="wpStock">
         <span>المتوفر <bdi className="wpQty" dir="ltr">{money(row.qty)}</bdi></span>
         {!restricted&&row.cost!=null&&<span className="wpCostNote">الكلفة الحالية <bdi dir="ltr">{money(row.cost)}</bdi> د.ع</span>}
        </div>
        <PriceHistory row={row}/>
       </td>
       <PriceChannel row={row} draft={draft} restricted={restricted} disabled={disabled} onChange={patch=>changeRow(row,patch)}/>
       <PriceChannel system row={row} draft={draft} restricted={restricted} disabled={disabled} onChange={patch=>changeRow(row,patch,true)}/>
      </tr>;
     })}</tbody></table></div>}
     {matches.length>limit&&<button type="button" className="wpLoadMore" onClick={()=>setLimit(value=>value+PAGE_SIZE)}>عرض {Math.min(PAGE_SIZE,matches.length-limit)} مادة أخرى</button>}
    </section>
    <div className="wpSaveBar"><div><b>{dirtyCount?dirtyCount+' مادة بانتظار الحفظ':'الأسعار المحفوظة جاهزة'}</b><small>{dirtyCount>=WHOLESALE_PRICE_BATCH_LIMIT?'احفظ هذه التعديلات قبل تعديل مواد أخرى.':'يسري التعديل عند حفظ الأسعار.'}</small></div><button type="submit" aria-label="حفظ الأسعار من أسفل القائمة" disabled={frozen||!dirtyCount||Object.keys(rowErrors).length>0}><AppIcon name={busy?'refresh':'check'} size={18}/>{busy?'جاري الحفظ…':'حفظ التعديلات'}</button></div>
   </form>
   <p className="wpPrivateNote">تُطبّق الأسعار المحفوظة على العمليات الجديدة. عند تغيير أسعار الجملة والمفرد معاً، يتلقّى المستخدمون إشعاراً مستقلاً لكل قائمة بحسب صلاحياتهم.</p>
  </>}
 </section>;
}
