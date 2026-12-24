import {wholesaleSuggestedPrice} from './wholesale-invoice-pricing.mjs';
import {priceListLabels} from './price-lists.mjs';

export const WHOLESALE_PRICE_BATCH_LIMIT=100;

// Hiding an unavailable material never clears its saved price.
export function availableWholesalePriceProducts(products){
 return Array.isArray(products)?products.filter(row=>{
  const quantity=row?.qty;
  return (typeof quantity==='number'||typeof quantity==='string'&&quantity.trim()!=='')&&Number.isFinite(Number(quantity))&&Number(quantity)>0;
 }):[];
}

export function wholesalePriceSaveNotice(action,payload,result){
 const changed=Number.isInteger(result?.changedCount)&&result.changedCount>=0?result.changedCount:null;
 const notified=Number.isInteger(result?.notifiedCount)&&result.notifiedCount>0;
 if(action!=='save')return '';
 if(changed===0)return 'الأسعار مطابقة للمحفوظ. لا توجد تغييرات جديدة.';
 if(changed===null)return 'تم حفظ أسعار المواد.';
 const items=Array.isArray(payload?.items)?payload.items:[];
 const lists=Object.keys(priceListLabels).filter(key=>items.some(item=>
   key==='wholesale'?Object.hasOwn(item,'enabled'):item[key+'Price']));
 const label=lists.map(key=>priceListLabels[key]).join(' و')||'المواد';
 return 'تم تحديث أسعار '+label+'. عدد المواد المعدّلة '+changed+'.'+(notified?' تم إرسال إشعار لكل قائمة تغيّرت، بحسب صلاحيات المستخدمين.':'');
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
  if(!attempt||typeof attempt.id!=='string'||!/^[a-f0-9-]{36}$/i.test(attempt.id)||attempt.action!=='save'||!attempt.payload||typeof attempt.payload!=='object')return null;
  return Array.isArray(attempt.payload.items)&&attempt.payload.items.length>0&&attempt.payload.items.length<=WHOLESALE_PRICE_BATCH_LIMIT?attempt:null;
 }catch{return null;}
}
export function rememberWholesalePriceAttempt(userId,attempt){
 if(attempt?.action!=='save')return false;
 try{const storage=attemptStore(),key=attemptKey(userId),value=JSON.stringify(attempt);if(!storage)return false;storage.setItem(key,value);return storage.getItem(key)===value;}catch{return false;}
}
export function clearWholesalePriceAttempt(userId,id){try{if(readWholesalePriceAttempt(userId)?.id===id)attemptStore()?.removeItem(attemptKey(userId));}catch{}}
