import {belowSystemMinimum} from './system-pricing-utils.mjs';
import {wholesaleLists} from './price-lists.mjs';

function priceAmount(value){
 if(typeof value!=='number'&&(typeof value!=='string'||value.trim()===''))return null;
 const parsed=Number(value);
 return Number.isFinite(parsed)&&parsed>=0?parsed:null;
}

export function wholesalePricingReady(state){
 return state?.currency==='IQD'&&Number.isSafeInteger(priceAmount(state.revision))&&
  (state.wholesaleTier==null||wholesaleLists.includes(state.wholesaleTier))&&Array.isArray(state.products);
}

function lineSignature(items){
 return JSON.stringify((items||[]).map(item=>[String(item.productId??item.product_id??item.id),Number(item.qty),Number(item.price)]).sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]||a[2]-b[2]));
}

// A header-only edit keeps its original quote, even after an assignment change.
export function wholesaleEconomicsChanged(items,originalItems){
 return !Array.isArray(originalItems)||lineSignature(items)!==lineSignature(originalItems);
}

export function wholesaleSuggestedPrice(price){
 if(priceAmount(price)==null)return null;
 const nearest=Math.round(Number(price)*100)/100;
 return belowSystemMinimum(nearest,price)?Number((nearest+.01).toFixed(2)):nearest;
}

export function wholesaleLinePricing(state,productId,{historical=false}={}){
 const product=state?.products?.find(row=>String(row.id)===String(productId));
 const automatic=product?.floorSource==='cost';
 // Older servers expose only the configured price. An automatic row may carry
 // an inactive saved override; it must never stand in for the current cost.
 const raw=automatic||product?.floorSource==='configured'?product.effectiveMinPrice:product?.enabled===true?product.minPrice:null;
 const price=priceAmount(raw);
 const suggested=wholesaleSuggestedPrice(price);
 return {price,suggested,automatic,historical,...(state?.wholesaleTier?{wholesaleTier:state.wholesaleTier}:{})};
}

// These tokens protect the reference used for profit, not the negotiated price.
// Keep the wire key for pending requests from the previous release.
export function wholesaleFloorTokens(state,items,originalItems){
 if(!state||!wholesaleEconomicsChanged(items,originalItems))return undefined;
 const selected=new Set(items.map(i=>String(i.id??i.productId??i.product_id)));
 const tokens=Object.fromEntries((state.products||[]).filter(row=>selected.has(String(row.id))&&typeof row.floorToken==='string'&&row.floorToken).map(row=>[String(row.id),row.floorToken]));
 return Object.keys(tokens).length?tokens:undefined;
}

export function wholesalePricingIssues(state,items){
 if(!wholesalePricingReady(state))return [{message:'انتظر تأكيد أسعار بيع الجملة أو حدّث الأسعار قبل الحفظ.'}];
 return items.flatMap(item=>{
  // Empty inputs and stock availability are validated by the invoice form.
  if(item.price===''||item.price==null)return [];
  if(priceAmount(item.price)!=null)return [];
  return [{id:item.id,message:'تحقّق من سعر بيع «'+(item.name||'المادة المحددة')+'».'}];
 });
}
