// Dates and balances in the debt report are snapshots at the end of a Baghdad day.
import {baghdadDayKey,balancesTotal,filterBalances,filterUnresolved,groupBalances,ownerKey} from './party-balances-utils.mjs';

export const debtorOrders=[
 ['highest','الأعلى ديناً'],['lowest','الأقل ديناً'],['name','الاسم أبجدياً'],
 ['oldest','أقدم تسديد'],['latest','أحدث تسديد']
];
export const paymentWindows=[
 ['all','جميع المدينين'],['none','دون تسديد مسجّل'],
 ['older','منذ 30 يوماً أو أكثر'],['recent','خلال آخر 30 يوماً']
];
export const debtChannels=[['all','الكل'],['wholesale','جملة'],['system','منظومات']];
export const debtorDefaults={
 query:'',ownerId:'all',category:'all',order:'highest',payments:'all',
 groupByOwner:false,showPhone:true,showType:true
};
const byName=new Intl.Collator('ar',{numeric:true,sensitivity:'base'});
const nameOrder=(a,b)=>byName.compare(a.name,b.name)||Number(a.id)-Number(b.id);
const byDebt=(a,b)=>Number(b.balance)-Number(a.balance)||nameOrder(a,b);
export const reportDate=iso=>iso?iso.split('-').reverse().join('/'):'';
export function validReportDate(date,today){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>today||date<'0001-01-01')return false;
 const ms=Date.parse(date);
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===date;
}
export function paymentDays(value,asOf){
 const time=value?Date.parse(value):NaN;
 if(!Number.isFinite(time))return null;
 return (Date.parse(asOf)-Date.parse(baghdadDayKey(time)))/86400000;
}
function matchesWindow(row,asOf,window){
 if(window==='all')return true;
 const days=paymentDays(row.last_payment_at,asOf);
 if(window==='none')return days===null;
 return days!==null&&days>=0&&(window==='older'?days>=30:days<30);
}
function comparePayments(first,last,order){
 // Accounts with no recorded payment have no payment date to sort on.
 const a=Date.parse(first.last_payment_at),b=Date.parse(last.last_payment_at);
 if(Number.isFinite(a)!==Number.isFinite(b))return Number.isFinite(a)?-1:1;
 return (order==='oldest'?a-b:b-a)||byDebt(first,last);
}
function sortRows(rows,order){
 if(order==='name')return rows.sort(nameOrder);
 if(order==='lowest')return rows.sort((a,b)=>Number(a.balance)-Number(b.balance)||nameOrder(a,b));
 if(order==='oldest'||order==='latest')return rows.sort((a,b)=>comparePayments(a,b,order));
 return rows;
}
export function debtorView(data,options){
 const {asOf,category,query,ownerId,payments,order,groupByOwner}={...debtorDefaults,...options};
 const due=filterBalances(data?.rows||[],{ownerId,query}).filter(row=>matchesWindow(row,asOf,payments));
 const counts={all:due.length,wholesale:0,system:0};
 for(const row of due)counts[row.customer_type==='wholesale'?'wholesale':'system']++;
 const wholesale=category!=='system',systems=category!=='wholesale';
 const rows=sortRows(due.filter(r=>r.customer_type==='wholesale'?wholesale:systems),order);
 const total=balancesTotal(rows);
 const breakdown=debtChannels.slice(1).map(([key,label])=>{
  const matches=rows.filter(row=>(row.customer_type==='wholesale'?'wholesale':'system')===key);
  return {key,label,count:matches.length,total:balancesTotal(matches)};
 });
 const groups=groupByOwner?groupBalances(rows):[{id:'all',name:'',rows,total}];
 const ownerName=ownerId==='all'?data?.scope:data?.owners?.find(o=>ownerKey(o.id)===ownerId)?.name||'غير مخصّص';
 // Unmatched historical entries have no account or last payment. Keep them
 // separate from both the payable amount and any payment-based selection.
 const legacy=filterUnresolved(data?.unresolved_rows||[],{query,ownerId,wholesale,systems});
 return {rows,total,breakdown,counts,groups,ownerName,legacy,wholesale,systems};
}
export function debtorStateKey(profile){
 return [profile?.id,profile?.user_type,profile?.is_admin,JSON.stringify(profile?.permissions||{})].join('|');
}
