const same=(a,b)=>String(a)===String(b);
const units=qty=>Math.round((Number(qty)||0)*1000);
export function warehouseHeld(items,productId){
 return items.filter(i=>same(i.productId,productId)).reduce((n,i)=>n+units(i.qty),0)/1000;
}
export function warehouseCapacity(products,booked,productId){
 return (units(products.find(p=>same(p.id,productId))?.qty)+units(warehouseHeld(booked,productId)))/1000;
}
// Count the original reservation exactly once, even if an invoice has several
// lines for the same product. Work in thousandths to match invoice precision.
export function warehouseLineLimits(lines,products,booked){
 const left=new Map(products.map(p=>[String(p.id),units(p.qty)]));
 function apply(item,sign){
  const id=String(item.productId);
  left.set(id,(left.get(id)||0)+sign*units(item.qty));
 }
 booked.forEach(item=>apply(item,1));
 lines.forEach(item=>apply(item,-1));
 return lines.map(item=>Math.max(0,(left.get(String(item.productId))+units(item.qty))/1000));
}
export function warehouseEditError(lines,products,booked){
 if(!lines.length||lines.length>300)return 'اختر من فقرة واحدة إلى 300 فقرة.';
 for(const i of lines){
  const n=Number(i.qty);
  if(!Number.isFinite(n)||n<=0||n>1000000||Math.abs(n*1000-units(n))>.000001)return 'اكتب كمية صحيحة للمادة '+i.name;
 }
 const limits=warehouseLineLimits(lines,products,booked);
 const over=lines.find((item,index)=>units(item.qty)>units(limits[index]));
 if(over)return 'الكمية المطلوبة أكبر من المتاح للمادة '+over.name;
 return '';
}
export function warehouseEditPayload(lines){
 return lines.map(i=>({lineId:i.lineId??null,productId:Number(i.productId),qty:Number(i.qty)}));
}
