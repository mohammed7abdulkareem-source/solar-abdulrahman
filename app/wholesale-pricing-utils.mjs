import {wholesaleSuggestedPrice} from './wholesale-invoice-pricing.mjs';
import {priceListLabels} from './price-lists.mjs';

export const WHOLESALE_PRICE_BATCH_LIMIT=100;

// This is a settings view filter only. Keep the full server policy intact so an
// out-of-stock item's saved floor still applies when stock returns.
export function availableWholesalePriceProducts(products){
 return Array.isArray(products)?products.filter(row=>{
  const quantity=row?.qty;
  return (typeof quantity==='number'||typeof quantity==='string'&&quantity.trim()!=='')&&Number.isFinite(Number(quantity))&&Number(quantity)>0;
 }):[];
}

export function wholesalePriceSaveNotice(action,payload,result){
 const changed=Number.isInteger(result?.changedCount)&&result.changedCount>=0?result.changedCount:null;
 const notified=Number.isInteger(result?.notifiedCount)&&result.notifiedCount>0;
 if(action==='configure'||(['toggle','scope'].includes(action)&&typeof result?.enabled==='boolean')){
  const enabled=typeof result?.enabled==='boolean'?result.enabled:payload.enabled;
  const mode=['all','selected'].includes(result?.scopeMode)?result.scopeMode:payload.mode;
  const status=enabled?'مفعّل'+(mode==='all'?' لجميع المستخدمين':mode==='selected'?' للمستخدمين المحددين':''):'متوقف للجميع مع الاحتفاظ بالاختيارات';
  return 'تم تأكيد حفظ إعدادات الإلزام؛ الحالة الحالية: '+status+'.'+(changed>0&&notified?' تم إرسال إشعار بالتغيير المحفوظ.':'');
 }
 if(changed===0)return action==='save'?'الأسعار مطابقة للمحفوظ؛ لا توجد تغييرات جديدة.':'حالة الأسعار الإلزامية مطابقة للمحفوظ.';
 if(action==='save'){
  if(changed===null)return 'تم حفظ أسعار المواد.';
  const items=Array.isArray(payload?.items)?payload.items:[];
  const lists=Object.keys(priceListLabels).filter(key=>items.some(item=>
   key==='wholesale'?Object.hasOwn(item,'enabled'):item[key+'Price']));
  const label=lists.map(key=>priceListLabels[key]).join(' و')||'المواد';
  return 'تم تحديث أسعار '+label+'. عدد المواد المعدّلة '+changed+'.'+(notified?' تم إرسال إشعار لكل قائمة تغيّرت، بحسب صلاحيات المستخدمين.':'');
 }
 if(action==='scope')return 'تم حفظ المستخدمين المشمولين بالأسعار الإلزامية'+(changed!==null&&notified?' وإرسال إشعار للمستخدمين.':'.');
 const message=payload.enabled?'تم تشغيل الأسعار الإلزامية':'تم إيقاف الأسعار الإلزامية مع الاحتفاظ بالأسعار المحفوظة';
 return message+(changed!==null&&notified?' وإرسال إشعار للمستخدمين.':'.');
}

const uniqueSortedIds=ids=>[...new Set(Array.isArray(ids)?ids:[])].sort();
export function wholesaleScopeDraft(state){
 const eligible=new Set((state?.eligibleUsers||[]).map(user=>user.id));
 return {mode:state?.scopeMode==='selected'?'selected':'all',userIds:uniqueSortedIds(state?.selectedUserIds).filter(id=>eligible.has(id))};
}
export function wholesaleScopeChanged(state,draft){
 if(!draft)return false;
 const saved=wholesaleScopeDraft(state);
 return state?.scopeConfigured===false||draft.mode!==saved.mode||(draft.mode==='selected'&&JSON.stringify(uniqueSortedIds(draft.userIds))!==JSON.stringify(saved.userIds));
}
export function wholesaleScopeValidation(draft,eligibleUsers){
 if(!['all','selected'].includes(draft?.mode))return 'اختر المستخدمين المشمولين بالتسعير.';
 if(draft.mode==='all')return '';
 const ids=uniqueSortedIds(draft.userIds),eligible=new Set((eligibleUsers||[]).map(user=>user.id));
 if(!ids.length)return 'اختر مستخدماً واحداً على الأقل قبل حفظ النطاق.';
 if(ids.some(id=>!eligible.has(id)))return 'تغيّرت قائمة المستخدمين المتاحين. حدّث القائمة وراجع الاختيار.';
 return '';
}
export function wholesaleScopePayload(draft,revision){
 return {mode:draft.mode,userIds:draft.mode==='all'?[]:uniqueSortedIds(draft.userIds),expectedRevision:revision};
}

export function wholesaleConfigurationDraft(state){
 return {enabled:state?.enabled===true,...wholesaleScopeDraft(state)};
}
export function wholesaleConfigurationChanged(state,draft){
 return !!draft&&(draft.enabled!==(state?.enabled===true)||wholesaleScopeChanged(state,draft));
}
export function wholesaleConfigurationValidation(draft,eligibleUsers){
 if(typeof draft?.enabled!=='boolean')return 'حدد تشغيل الإلزام أو إيقافه.';
 if(draft.mode==='selected'&&Array.isArray(draft.userIds)&&draft.userIds.length===0)return draft.enabled?'اختر مستخدماً واحداً على الأقل لتشغيل الإلزام.':'';
 return wholesaleScopeValidation(draft,eligibleUsers);
}
export function wholesaleConfigurationPayload(draft,revision){
 return {enabled:draft.enabled,...wholesaleScopePayload(draft,revision)};
}
export function wholesaleConfigurationUser(draft,id,checked,eligibleUsers){
 const eligible=uniqueSortedIds((eligibleUsers||[]).map(user=>user.id));
 if(!eligible.includes(id))return draft;
 const selected=new Set(draft.mode==='all'?eligible:uniqueSortedIds(draft.userIds).filter(value=>eligible.includes(value)));
 if(checked)selected.add(id);else selected.delete(id);
 return {...draft,mode:eligible.every(value=>selected.has(value))?'all':'selected',userIds:eligible.every(value=>selected.has(value))?[]:[...selected].sort()};
}

// A channel owns its override and automatic quote. The only shared monetary
// input is the current cost, used when previewing a disabled override.
const automaticQuote=(price,cost)=>price?.floorSource==='cost'?price.effectiveMinPrice??cost:cost;
function effectivePrice(price,draft,cost,restricted){
 const amount=Number(draft?.minPrice??price?.minPrice);
 if((draft?.enabled??price?.enabled)&&amount>0)return {source:'configured',amount};
 const raw=restricted?null:automaticQuote(price,cost);
 return {source:'cost',amount:raw!=null&&raw!==''&&Number.isFinite(Number(raw))&&Number(raw)>=0?Number(raw):null};
}

export function wholesaleEffectivePrice(row,draft,personalPrices=false,tier='wholesale'){
 const result=effectivePrice(tier==='trade'?row.tradePrice:row,tier==='trade'?draft?.tradePrice:draft,row.cost,personalPrices||row.personalPriceBasis);
 return result.source==='cost'?{...result,amount:wholesaleSuggestedPrice(result.amount)}:result;
}

export function systemEffectivePrice(row,draft,personalPrices=false){
 // System invoices round the basket total, not each individual unit.
 return effectivePrice(row.systemPrice,draft?.systemPrice,row.cost,personalPrices||row.personalPriceBasis);
}

function refreshPriceQuote(price,livePrice,live){
 const custom=price.enabled&&Number(price.minPrice)>0;
 return {...price,floorSource:custom?'configured':'cost',
  effectiveMinPrice:custom?price.minPrice:live.personalPriceBasis?null:automaticQuote(livePrice,live.cost)};
}

export function refreshWholesalePricing(previous,latest,editing){
 if(!editing||!previous)return latest;
 // Keep the settings/revisions the administrator actually edited. Refresh only
 // valuation fields so a concurrent override still requires conflict review.
 const liveRows=new Map(latest.products.map(row=>[row.id,row]));
 const products=previous.products.map(row=>{
  const live=liveRows.get(row.id);
  if(!live)return row;
  const product=refreshPriceQuote(row,live,live);
  if(row.tradePrice)product.tradePrice=refreshPriceQuote(row.tradePrice,live.tradePrice,live);
  if(row.systemPrice)product.systemPrice=refreshPriceQuote(row.systemPrice,live.systemPrice,live);
  return {...product,cost:live.cost,personalPriceBasis:live.personalPriceBasis};
 });
 return {...previous,products};
}

// The two save buttons are independent. Retain the original revision for
// unsaved edits, while accepting the policy revision bumped by our own
// wholesale edits when the policy itself is unchanged.
export function reconcileWholesaleSave(previous,latest,action,priceEdits,scopeEdits){
 if(!previous)return latest;
 if(action!=='save'&&priceEdits)return {...latest,products:refreshWholesalePricing(previous,latest,true).products};
 if(action==='save'&&scopeEdits){
  const changed=previous.scopeConfigured!==latest.scopeConfigured||
   JSON.stringify(wholesaleConfigurationDraft(previous))!==JSON.stringify(wholesaleConfigurationDraft(latest));
  if(changed)return {...previous,products:latest.products};
 }
 return latest;
}

const channelDraft=price=>({minPrice:price.minPrice==null?'':String(price.minPrice),enabled:price.enabled===true});
export function wholesalePriceDraft(row){
 const draft=channelDraft(row);
 if(row.tradePrice)draft.tradePrice=channelDraft(row.tradePrice);
 if(row.systemPrice)draft.systemPrice=channelDraft(row.systemPrice);
 return draft;
}

const comparablePrice=value=>value===''||value==null?null:Number(value);
function channelChanged(price,draft){
 if(!price||!draft||!Object.hasOwn(draft,'minPrice')||typeof draft.enabled!=='boolean')return false;
 return draft.enabled!==(price.enabled===true)||comparablePrice(draft.minPrice)!==comparablePrice(price.minPrice);
}

export function wholesalePriceChanged(row,draft){
 return channelChanged(row,draft)||channelChanged(row.tradePrice,draft?.tradePrice)||channelChanged(row.systemPrice,draft?.systemPrice);
}

export function priceChannelValidation(draft,price){
 if(price&&!channelChanged(price,draft))return '';
 if(!draft||!Object.hasOwn(draft,'minPrice'))return '';
 if(draft.minPrice==='')return draft.enabled?'أدخل السعر اليدوي أو ألغِ التحديد لاستخدام الكلفة الحالية.':'';
 const value=Number(draft.minPrice);
 if(!/^\d*(?:\.\d{1,2})?$/.test(draft.minPrice)||!Number.isFinite(value)||value<=0||value>1e12)return 'أدخل سعراً يدوياً أكبر من صفر أو امسح الحقل لاستخدام الكلفة الحالية.';
 return '';
}

export function wholesalePriceValidation(draft,row){
 return priceChannelValidation(draft,row)||priceChannelValidation(draft?.tradePrice,row?.tradePrice)||priceChannelValidation(draft?.systemPrice,row?.systemPrice);
}

function channelPayload(price,draft){
 return {minPrice:comparablePrice(draft.minPrice),enabled:draft.enabled,expectedRevision:price.revision};
}

export function wholesalePriceItems(products,drafts){
 const items=[];
 for(const row of products){
  const draft=drafts[row.id];
  const wholesale=channelChanged(row,draft),system=channelChanged(row.systemPrice,draft?.systemPrice);
  const trade=channelChanged(row.tradePrice,draft?.tradePrice);
  if(!wholesale&&!trade&&!system)continue;
  const item={productId:row.id};
  if(wholesale)Object.assign(item,channelPayload(row,draft));
  if(trade)item.tradePrice=channelPayload(row.tradePrice,draft.tradePrice);
  if(system)item.systemPrice=channelPayload(row.systemPrice,draft.systemPrice);
  items.push(item);
 }
 return items;
}

const attemptKey=userId=>'solar-wholesale-pricing-attempt-v1:'+userId;
const attemptStore=()=>{try{return globalThis.sessionStorage;}catch{return null;}};
export function readWholesalePriceAttempt(userId){
 try{
  const attempt=JSON.parse(attemptStore()?.getItem(attemptKey(userId))||'null');
  if(!attempt||typeof attempt.id!=='string'||!/^[a-f0-9-]{36}$/i.test(attempt.id)||!['save','toggle','scope','configure'].includes(attempt.action)||!attempt.payload||typeof attempt.payload!=='object')return null;
  if(attempt.action==='toggle')return typeof attempt.payload.enabled==='boolean'&&Number.isInteger(attempt.payload.expectedRevision)&&attempt.payload.expectedRevision>=0?attempt:null;
  if(attempt.action==='scope'||attempt.action==='configure'){
   const {mode,userIds,expectedRevision}=attempt.payload;
   const configuration=attempt.action==='configure';
   if(configuration&&typeof attempt.payload.enabled!=='boolean')return null;
   return ['all','selected'].includes(mode)&&Array.isArray(userIds)&&userIds.every(id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))&&new Set(userIds).size===userIds.length&&Number.isInteger(expectedRevision)&&expectedRevision>=0&&(mode==='all'?userIds.length===0:userIds.length>0||configuration&&attempt.payload.enabled===false)?attempt:null;
  }
  return Array.isArray(attempt.payload.items)&&attempt.payload.items.length>0&&attempt.payload.items.length<=WHOLESALE_PRICE_BATCH_LIMIT?attempt:null;
 }catch{return null;}
}
export function rememberWholesalePriceAttempt(userId,attempt){
 try{const storage=attemptStore(),key=attemptKey(userId),value=JSON.stringify(attempt);if(!storage)return false;storage.setItem(key,value);return storage.getItem(key)===value;}catch{return false;}
}
export function clearWholesalePriceAttempt(userId,id){try{if(readWholesalePriceAttempt(userId)?.id===id)attemptStore()?.removeItem(attemptKey(userId));}catch{}}
