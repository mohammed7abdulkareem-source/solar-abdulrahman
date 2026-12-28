import {baghdadDayKey} from './baghdad-day.mjs';
import {numberText,signedDifference,wholeAmount,wholeDigits} from './replacement-utils.mjs';

// The pre-4.6.3 grouped RPC returned the same entries under "batteries".
export const invoiceMaterials=invoice=>invoice?.materials??invoice?.batteries??[];
export const invoiceLines=row=>row.lines?.length?row.lines:[row];
export function warrantyCaption(coverage,asOf=baghdadDayKey(new Date())){
 const {duration,through,unit}=coverage||{};
 if(!through||!(duration>0))return {state:'none',text:'لا يوجد ضمان مسجّل للمادة'};
 const active=through>=asOf;
 const term=numberText(duration)+' '+(duration>=3&&duration<=10?
  {days:'أيام',months:'أشهر',years:'سنوات'}:{days:'يوم',months:'شهر',years:'سنة'})[unit];
 const date=through.split('-').reverse().join('/');
 return {state:active?'active':'expired',text:'ضمان '+term+(active?' · ساري حتى ':' · انتهى في ')+date};
}

// The server repeats the same limits under the inventory lock. The preview
// treats repeated substitutes as one stock pool and repeated sources as one
// invoice entitlement. The difference is attached to the invoice once.
export function prepareExchange({invoice,warehouseId,lines,stock,reason,direction,amount}){
 const originals=new Map(invoiceMaterials(invoice).map(b=>[b.original.id,b]));
 const available=new Map((stock||[]).filter(s=>Number(s.qty)>0).map(s=>[s.id,s]));
 const outgoing=new Map(),incoming=new Map();
 const items=lines.map(draft=>{
  const source=originals.get(draft.productId);
  const other=available.get(draft.choice==='auto'?draft.productId:draft.choice);
  const count=wholeAmount(draft.qty,999999999);
  if(source&&count)incoming.set(draft.productId,(incoming.get(draft.productId)||0)+count);
  if(other&&count)outgoing.set(other.id,(outgoing.get(other.id)||0)+count);
  return {...draft,source,other,count};
 });
 let message='',qty=0;
 for(const [index,item] of items.entries()){
  const {count,source,other}=item;
  const sold=source&&incoming.get(source.original.id);
  item.sourceLeft=source?Math.max(0,source.remaining-(sold||0)+(count||0)):0;
  item.needed=other?outgoing.get(other.id):0;
  item.error=!source?'اختر المادة الأصلية من الفاتورة.':!count?'أدخل عدداً صحيحاً أكبر من صفر.':
   sold>source.remaining?'الكمية المطلوبة تتجاوز المتبقي من المادة في فاتورة البيع.':
   !other?'اختر المادة البديلة من المخزن.':item.needed>other.qty?
   'مجموع المطلوب '+numberText(item.needed)+' والمتاح '+numberText(other.qty)+' فقط.':
   item.serial.length>240?'اختصر التسلسل.':'';
  if(!message&&item.error)message='الفقرة '+(index+1)+' · '+item.error;
  if(source)qty+=count||0;
 }
 const difference=signedDifference(direction,amount);
 if(!warehouseId)message='حدّد مخزن الاستبدال.';
 if(!items.length||items.length>300)message='اختر من فقرة واحدة إلى ٣٠٠ فقرة.';
 if(!message&&(!reason.trim()||reason.trim().length>500))message='اذكر سبب الاستبدال.';
 if(!message&&(difference==null||difference!==0&&!invoice?.canAdjust))message='راجع فرق السعر والصلاحيات.';
 const payload=message?null:{invoiceId:invoice.invoiceId,warehouseId:Number(warehouseId),reason:reason.trim(),difference,
  lines:items.map(i=>({productId:i.source.original.id,expectedRemaining:i.source.remaining,qty:i.count,
    substituteId:i.other.id,serial:i.serial.trim(),coverage:i.source.coverage??null}))};
 const remaining=new Map();
 for(const [id,line] of originals)remaining.set(id,Math.max(0,line.remaining-(incoming.get(id)||0)));
 return {items,qty,remaining,message,difference,payload};
}

export function prepareReturn(row,values){
 const lines=[];let count=0;
 for(const part of invoiceLines(row)){
  const remaining=part.qty-part.returned;
  const entered=wholeDigits(values[part.id]);
  const qty=(!entered||entered==='0')?0:wholeAmount(entered,remaining);
  if(qty==null)return null;
  count+=qty;
  lines.push({id:part.id,qty});
 }
 return count>0?{count,lines}:null;
}
