import {filteredCustomers} from './customer-utils.mjs';

export function customerBalanceType(value){
 const n=Number(value);
 return n>0?'due':n<0?'credit':'zero';
}

export function directoryResults(records,{type='all',query='',balance='all',owner='all',sort='newest'}={}){
 const totals={all:0,due:0,credit:0,zero:0},rows=[];
 for(const c of filteredCustomers(records,query,type)){
  if(owner!=='all'&&String(c.ownerId)!==owner)continue;
  const state=customerBalanceType(c.balance);
  totals.all++;totals[state]++;
  if(balance==='all'||balance===state)rows.push(c);
 }
 if(sort==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,'ar'));
 if(sort==='amount')rows.sort((a,b)=>Math.abs(b.balance)-Math.abs(a.balance));
 return {totals,rows};
}
export function directoryFailure(e){
 if(e?.code==='57014'||/timeout/i.test(e?.message||''))return 'استغرق تحميل العملاء وقتاً طويلاً. أعد المحاولة لتحديث الأرصدة.';
 if(e?.code==='42501')return 'هذا الدليل غير متاح لحسابك. راجع الصلاحيات مع الإدارة.';
 return 'تعذّر تحميل العملاء. تحقّق من الاتصال ثم أعد المحاولة.';
}
