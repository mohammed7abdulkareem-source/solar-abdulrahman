import {receiptQuery} from './supplier-utils.mjs';
import {baghdadToday,balanceDate} from './party-balances-utils.mjs';
import {partyBalanceMeaning,partyReportScope} from './compact-party-utils.mjs';

export const ledgerTabs=[['all','كشف حساب'],['invoices','مبيعات'],['payments','تسديدات'],['other','أخرى']];
export const ranges=[['all','كل الفترة'],['7','7 أيام'],['30','30 يوماً'],['month','هذا الشهر'],['90','90 يوماً']];
export const initialLedger={category:'all',query:'',from:'',to:'',days:'all',order:'desc'};
export function dateRange(days,today=baghdadToday()){
 if(days==='all')return {days,from:'',to:''};
 if(days==='month')return {days,from:today.slice(0,8)+'01',to:today};
 const start=new Date(today+'T12:00:00Z');
 start.setUTCDate(start.getUTCDate()-Number(days)+1);
 return {days,from:start.toISOString().slice(0,10),to:today};
}
export function ledgerQuery(raw){
 const q=String(raw??'').trim();
 return /^[#\s]*[۰-۹٠-٩0-9][۰-۹٠-٩0-9,٬\s]*$/.test(q)?receiptQuery(q):q;
}
const sum=values=>values.reduce((s,v)=>s+Math.round(Number(v)*100),0)/100;
export function ledgerTotals(rows){
 // Only signed, posted effects participate in the running balance. In particular
 // a cash sale has a receipt amount but no credit exposure.
 const sales=rows.filter(r=>r.category==='invoices'&&!r.receiptRestricted);
 const settled=rows.filter(r=>r.category==='payments'&&!r.receiptRestricted);
 const increases=sum(rows.map(r=>Math.max(0,r.effect)));
 const decreases=sum(rows.map(r=>Math.max(0,-r.effect)));
 return {sales:sum(sales.map(r=>r.amount)),cashSales:sum(sales.filter(r=>r.cash&&r.effect===0).map(r=>r.amount)),
  payments:sum(settled.map(r=>r.mode==='payment_refund'?-r.amount:r.amount)),salesCount:sales.length,paidCount:settled.length,
  increases,decreases,net:sum([increases,-decreases]),restricted:rows.some(r=>r.receiptRestricted)};
}
export function ledgerFilter(period,category,query){
 const term=ledgerQuery(query).toLowerCase();
 const counts={all:0,invoices:0,payments:0,other:0},rows=[];
 for(const row of period.all){
  if(term&&![row.label,row.notes,row.receiptNo].join(' ').toLowerCase().includes(term))continue;
  const type=['invoices','payments'].includes(row.category)?row.category:'other';
  counts.all++;counts[type]++;
  if(category==='all'||category===type)rows.push(row);
 }
 return {...period,rows,counts,visibleTotals:ledgerTotals(rows)};
}
export const previousBalance=row=>sum([row.balance,-row.effect]);
export const ledgerEffect=row=>row.effect>0?'زيادة على الحساب':row.effect<0?'تخفيض من الحساب':'بلا أثر على الرصيد';
export const customerDirection=value=>partyBalanceMeaning('customer',value);
export const periodCaption=({from,to})=>!from&&!to?'كل الفترة':(from?from.split('-').reverse().join('/'):'بداية التعامل')+' – '+(to?to.split('-').reverse().join('/'):'آخر حركة');
export function ledgerCsv(account,period,options){
 const scope=partyReportScope(account,period,options.from,options.to,options);
 const totals=period.visibleTotals;
 const content=[['كشف حساب عميل',account.name],['الفترة',periodCaption(options)],['عملة الحساب',scope.currencyLabel],
  ['نطاق التقرير',scope.filterLabel],['عدد الحركات',scope.countLabel],['رصيد أول المدة',period.opening],
  ['رصيد نهاية الفترة',period.balance,customerDirection(period.balance)],['نطاق الأرصدة',scope.balanceNote],
  ['الزيادات المعروضة',totals.increases],['التخفيضات المعروضة',totals.decreases],[],
  ['التاريخ','البيان','رقم الوصل','مبلغ الحركة','الرصيد السابق','زيادة الحساب','تسديد / تخفيض','الرصيد بعد الحركة','حالة الرصيد','ملاحظات'],
  ...period.rows.map(r=>[balanceDate(r.date),r.label,r.receiptNo??'',r.amount,previousBalance(r),Math.max(0,r.effect),Math.max(0,-r.effect),r.balance,customerDirection(r.balance),r.notes])];
 const cell=v=>typeof v==='number'?String(v):'"'+String(v??'').replaceAll('"','""').replace(/^(?=\s*[=+@\-])/,"'")+'"';
 return '\uFEFF'+content.map(line=>line.map(cell).join(',')).join('\r\n');
}
