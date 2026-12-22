import {normalizeSearch} from './party-search-utils.mjs';
import {baghdadDayKey} from './baghdad-day.mjs';

export const replacementStages={
 pending:'بانتظار التجهيز',awaiting:'بانتظار الإرجاع',completed:'مكتمل',cancelled:'ملغى'
};
export const replacementKind=kind=>kind==='system'?'مفرد · منظومة':'جملة';
export const numberText=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:3});
export const iqDinar=n=>numberText(Math.abs(n))+' د.ع';
export const differenceLabel=n=>n>0?'على الزبون':n<0?'لصالح الزبون':'بدون فرق سعر';
export const handlerLabel=value=>value==='warehouse'?'مسؤول المخزن':'الإدارة';
export const monthKey=(date=new Date())=>baghdadDayKey(date).slice(0,7);
const timeFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function replacementDate(value,time=true){
 if(!value)return '—';
 const date=new Date(value);
 if(!Number.isFinite(+date))return '—';
 return baghdadDayKey(date).split('-').reverse().join('/')+(time?' · '+timeFormatter.format(date):'');
}
export function shiftMonth(value,step){
 const [year,month]=value.split('-').map(Number);
 return new Date(Date.UTC(year,month-1+step,1)).toISOString().slice(0,7);
}
export function monthLabel(value){
 return new Intl.DateTimeFormat('ar-IQ-u-nu-latn',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'-01T00:00:00Z'));
}

// Never turn "1.5" or "-2" into a valid but different whole amount.
export function wholeDigits(input){
 return String(input??'').trim().replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c>='۰'?1776:1632)));
}
export function wholeAmount(value,max=1_000_000_000_000){
 const text=wholeDigits(value);
 if(!/^(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)$/.test(text))return null;
 const amount=Number(text.replace(/[,٬]/g,''));
 return Number.isSafeInteger(amount)&&amount>0&&amount<=max?amount:null;
}
export function signedDifference(direction,value){
 if(direction==='none')return 0;
 const amount=wholeAmount(value);
 if(!amount||!['charge','credit'].includes(direction))return null;
 return direction==='charge'?amount:-amount;
}
export function replacementProducts(rows,query,originalId){
 const words=normalizeSearch(query).split(/\s+/).filter(Boolean);
 return rows.filter(item=>{
  if(!(item.qty>0))return false;
  const label=normalizeSearch([item.name,item.brand,item.code,item.category].join(' '));
  return words.every(word=>label.includes(word));
 }).sort((a,b)=>Number(b.id===originalId)-Number(a.id===originalId));
}
export function replacementPayload({line,warehouseId,substitute,qty,reason,serial,direction,amount}){
 const difference=signedDifference(direction,amount);
 const units=wholeAmount(qty,line?.remaining);
 if(!line?.invoiceId||!line.original?.id||!Number.isSafeInteger(Number(warehouseId))||!Number(warehouseId)||
    !substitute?.id||!units||!(units<=substitute.qty)||
    difference==null||(difference!==0&&!line.canAdjust)||!reason?.trim()||reason.length>500||(serial?.length??0)>240)return null;
 return {invoiceId:line.invoiceId,productId:line.original.id,expectedRemaining:line.remaining,
  warehouseId:Number(warehouseId),substituteId:substitute.id,qty:units,reason:reason.trim(),serial:serial?.trim()||'',difference};
}

export function monthlyBreakdown(events){
 const staff=new Map(),materials=new Map();
 for(const e of events){
  const outgoing=e.event==='dispatch',product=outgoing?e.substitute:e.original;
  const staffId=e.requesterId||e.requester;
  const person=staff.get(staffId)||{id:staffId,name:e.requester,dispatched:0,received:0};
  const material=materials.get(product.id)||{...product,dispatched:0,received:0};
  const key=outgoing?'dispatched':'received';
  material[key]+=Number(e.qty);
  person[key]+=Number(e.qty);
  materials.set(product.id,material);staff.set(staffId,person);
 }
 const order=(a,b)=>b.dispatched-a.dispatched||b.received-a.received;
 return {staff:[...staff.values()].sort(order),materials:[...materials.values()].sort(order)};
}
