'use client';
import {memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {canManageWholesalePricing,isAdministrator} from './access-utils.mjs';
import {usesPersonalSalePrices} from './inventory-valuation.mjs';
import {priceListLabels,wholesaleListLabel} from './price-lists.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {formatMoney as money} from './money-format.mjs';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {VALUATION_EVENT} from './valuation-events.mjs';
import {saveRequest} from './save-request.mjs';
import {unlockNotificationSound,playNotificationSound} from './notification-sound.mjs';
import {WHOLESALE_PRICE_BATCH_LIMIT,availableWholesalePriceProducts,refreshWholesalePricing,reconcileWholesaleSave,wholesaleEffectivePrice,systemEffectivePrice,priceChannelValidation,wholesalePriceSaveNotice,wholesalePriceDraft,wholesalePriceChanged,wholesalePriceValidation,wholesalePriceItems,wholesaleConfigurationDraft,wholesaleConfigurationChanged,wholesaleConfigurationValidation,wholesaleConfigurationPayload,wholesaleConfigurationUser,readWholesalePriceAttempt,rememberWholesalePriceAttempt,clearWholesalePriceAttempt} from './wholesale-pricing-utils.mjs';
import AppIcon from './app-icons';
import MoneyInput from './money-input';
import dynamic from 'next/dynamic';
const ProfitBasisUsers=dynamic(()=>import('./profit-basis-users'),{loading:()=><p className="wpLoading" role="status">جارٍ تحميل إعدادات الربح…</p>});
import './wholesale-pricing.css';

const dateLabel=value=>{const date=value?new Date(value):null;return date&&!Number.isNaN(date.getTime())?date.toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}):'لم يُسجل تغيير بعد';};
const PAGE_SIZE=24;
const hasScopeState=state=>['all','selected'].includes(state?.scopeMode)&&typeof state?.scopeConfigured==='boolean'&&Array.isArray(state?.eligibleUsers)&&Array.isArray(state?.selectedUserIds);
const scopeStatus=user=>user.effectiveEnforced===true?'سعر إلزامي':user.reason==='override'?'بيع حر بصلاحية':user.reason==='outside_scope'?'بيع حر · خارج النطاق':user.reason==='disabled'?'الإلزام متوقف':'بانتظار التحديث';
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
 const [configurationDraft,setConfigurationDraft]=useState(null),[usersQuery,setUsersQuery]=useState('');
 const sequence=useRef(0),controller=useRef(null),lock=useRef(false),mounted=useRef(true),liveUser=useRef(userId);liveUser.current=userId;
 const personalPrices=usesPersonalSalePrices(profile);
 const products=useMemo(()=>availableWholesalePriceProducts(data?.products),[data?.products]),dirtyRows=products.filter(row=>wholesalePriceChanged(row,drafts[row.id])),dirtyCount=dirtyRows.length;
 const rowErrors=Object.fromEntries(dirtyRows.map(row=>[row.id,wholesalePriceValidation(drafts[row.id],row)]).filter(([,message])=>message));
 const frozen=loading||busy||!!pending||conflict||!data;
 const scopeReady=hasScopeState(data),configuration=configurationDraft||wholesaleConfigurationDraft(data),configurationDirty=wholesaleConfigurationChanged(data,configurationDraft),configurationNeedsSave=scopeReady&&(!data.scopeConfigured||configurationDirty),configurationError=wholesaleConfigurationValidation(configuration,data?.eligibleUsers),scopeUsers=(data?.eligibleUsers||[]).filter(user=>!usersQuery||normalizeSearch(user.name).includes(normalizeSearch(usersQuery)));
 const selectedCount=configuration.mode==='all'?(data?.eligibleUsers?.length||0):configuration.userIds.length;
 const allUsersInput=useRef(null);
 useEffect(()=>{if(allUsersInput.current)allUsersInput.current.indeterminate=configuration.mode==='selected'&&selectedCount>0;},[configuration.mode,selectedCount,loading,scopeReady,panel]);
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
  <nav className="wpTabs" aria-label="أقسام أسعار المواد" ref={top}>
   {[
    ['prices','الأسعار','tag',dirtyCount>0],
    ['policy','إلزام الجملة','shield',configurationDirty],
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
   {reloadWarning&&<div className="wpReloadWarning"><span>تحديث القائمة يلغي التعديلات غير المحفوظة على الأسعار وإعدادات الإلزام.</span><div><button type="button" onClick={()=>void load()}>تحديث وإلغاء التعديلات</button><button type="button" onClick={()=>setReloadWarning(false)}>الاحتفاظ بالتعديلات</button></div></div>}
   {panel==='policy'?<section className={'wpPolicy wpUnifiedPolicy'+(data.enabled?' on':'')} aria-label="إعدادات إلزام أسعار المواد">
    <header className="wpPolicyHead"><h2>الحد الأدنى لقائمتَي الجملة</h2><span className="wpSavedStatus"><i className="wpPolicyDot"/>الإلزام {data.enabled?'مفعّل':'متوقف'}</span></header>
    {scopeReady?<fieldset className="wpConfiguration" disabled={frozen}>
     <legend className="wpVisuallyHidden">تشغيل الإلزام واختيار المستخدمين</legend>
     <label className="wpMasterSwitch"><span><b>تشغيل الإلزام</b><small>بحسب قائمة الجملة المخصّصة لكل مستخدم</small></span><input type="checkbox" role="switch" aria-label="تشغيل الإلزام" checked={configuration.enabled} onChange={event=>changeConfiguration({enabled:event.target.checked})}/><span className="wpSwitchTrack" aria-hidden="true"/></label>
     <div className="wpScopeListHead"><small>حدّد من يلتزم بالحد الأدنى. تظهر الحالة المحفوظة بجانب كل اسم.</small>{data.eligibleUsers.length>6&&<input aria-label="البحث في مستخدمي تسعير المواد" value={usersQuery} onChange={event=>setUsersQuery(event.target.value)} placeholder="ابحث باسم المستخدم…"/>}</div>
     <div className="wpUnifiedChecklist">
      <label className="wpSelectAll"><input ref={allUsersInput} type="checkbox" aria-label="تحديد جميع المستخدمين" checked={configuration.mode==='all'} onChange={event=>changeConfiguration({mode:event.target.checked?'all':'selected',userIds:[]})}/><span>تحديد جميع المستخدمين<small>يشمل المستخدمين الجدد أيضاً</small></span><strong><bdi dir="ltr">{money(selectedCount)} / {money(data.eligibleUsers.length)}</bdi></strong></label>
      <div className="wpScopeUsers">{scopeUsers.map(user=>{const checked=configuration.mode==='all'||configuration.userIds.includes(user.id);return <label key={user.id} className={'wpScopeUser'+(checked?' checked':'')}>
       <input type="checkbox" aria-label={'تطبيق الأسعار على — '+user.name} checked={checked} onChange={event=>changeConfigurationUser(user.id,event.target.checked)}/><span className="wpScopeUserName">{user.name}<small>{wholesaleListLabel(user.wholesaleTier)}{user.isAdmin?' · إدارة البرنامج':''}</small></span><span className={'wpScopeStatus '+(user.effectiveEnforced?'required':'free')}>{scopeStatus(user)}</span>
      </label>;})}</div>
      {!scopeUsers.length&&<p className="wpScopeEmpty">{usersQuery?'لا يوجد مستخدم مطابق للبحث.':'لا يوجد مستخدم متاح لبيع الجملة حالياً.'}</p>}
     </div>
     <p className="wpConfigurationHint">يمكنك إيقاف الإلزام مع الاحتفاظ بالاختيارات. يبقى أساس الربح مستقلاً.</p>
     {configurationError&&<p className="wpScopeError" role="status">{configurationError}</p>}
     <div className="wpConfigurationSave"><span>{configurationDirty?'تعديلات غير محفوظة':!data.scopeConfigured?'احفظ لاعتماد اختيارك؛ الاستثناءات السابقة ما زالت سارية.':'الإعدادات محفوظة'}</span><div>{configurationDirty&&<button type="button" onClick={()=>setConfigurationDraft(null)}>إلغاء التعديل</button>}<button type="button" className="primary" disabled={!configurationNeedsSave||!!configurationError} onClick={saveConfiguration}>{busy&&pending?.action==='configure'?'جاري الحفظ…':'حفظ إعدادات الإلزام'}</button></div></div>
    </fieldset>:<p className="wpScopeEmpty">حدّث القائمة لتحميل إعدادات الإلزام.</p>}
    <details className="wpPolicyDetails"><summary>كيف يُطبّق التسعير؟</summary><p>اختيارك في هذه القائمة هو المعتمد عند الحفظ، حتى للأدمن وأصحاب صلاحية البيع الحر. عند التشغيل يلتزم المستخدمون المحددون في بيع الجملة بالسعر اليدوي للمادة من قائمة كل مستخدم وبالكلفة الحالية لبقية المواد. يتحدّث السعر التلقائي عند تغيّر الكلفة أو سعر الصرف.</p></details><div className="wpPolicyMeta"><span>آخر تعديل: <b>{dateLabel(data.updatedAt)}</b></span>{data.updatedByName&&<span>بواسطة: <b>{data.updatedByName}</b></span>}</div>
   <button type="button" className="wpRefreshPolicy" onClick={reload} disabled={busy||!!pending}><AppIcon name="refresh" size={17}/>تحديث الإعدادات</button>
   </section>:<>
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
      <p>لكل مستخدم قائمة واحدة للبيع بالجملة، إما «جملة الجملة» أو «الجملة». المنظومات تعتمد سعر المفرد فقط. لتطبيق سعر ثابت، أدخله وحدّد «يدوي» ثم احفظ.</p>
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
  </>}
 </section>;
}
