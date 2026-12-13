import {canAccessSupplier,canOpenPage} from './access-utils.mjs';
import {purchaseDisplayTotal} from './money-format.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {receiptNumber,receiptQuery} from './supplier-utils.mjs';

const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'});

export function purchaseHistoryIndex(history,profile){
 if(!canOpenPage(profile,'purchase'))return [];
 return history.filter(row=>canAccessSupplier(profile,row)).map(row=>{
  const date=new Date(row.date);
  const items=row.items||[];
  const hidden=row.personalCostHidden||items.some(item=>item.personalCostHidden);
  const money=hidden?null:purchaseDisplayTotal(row);
  return {
   row:hidden?{...row,personalCostHidden:true}:row,
   number:receiptQuery(receiptNumber(row)),
   day:Number.isFinite(date.getTime())?dayFormat.format(date):'',
   time:date.getTime(),
   money,
   text:normalizeSearch([row.party,row.warehouseName,...items.map(item=>
    [item.name,item.brand,item.category].join(' '))].join(' '))
  };
 }).sort((a,b)=>b.time-a.time||b.row.id-a.row.id);
}

export function matchingPurchases(index,{query='',from='',to='',warehouse='',currency=''}){
 const text=normalizeSearch(query);
 const words=text.split(/\s+/).filter(Boolean);
 const digits=receiptQuery(query);
 const receiptOnly=/^#?[\d٬,\s]+$/.test(text)&&/^\d+$/.test(digits);
 return index.filter(item=>{
  if((from&&item.day<from)||(to&&(!item.day||item.day>to)))return false;
  if(warehouse&&item.row.warehouseName!==warehouse)return false;
  if(currency&&item.money?.currency!==currency)return false;
  if(receiptOnly)return item.number.includes(digits);
  return words.every(word=>word.startsWith('#')?item.number.includes(receiptQuery(word)):item.text.includes(word));
 });
}

// Purchase totals already include expenses at the rate fixed on the receipt.
// Add displayed minor units within each currency and never convert at today's FX.
export function purchaseSummary(entries){
 const totals=new Map();
 for(const entry of entries){
  if(!entry.money||!Number.isFinite(entry.money.value))return [];
  const {currency,value}=entry.money;
  totals.set(currency,(totals.get(currency)||0)+Math.round(value*100));
 }
 return ['IQD','USD'].filter(currency=>totals.has(currency))
  .map(currency=>({currency,value:totals.get(currency)/100}));
}
