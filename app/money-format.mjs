// Round a displayed IQD amount once, after valuation. Unit costs, quantities,
// exchange rates and posted amounts keep their original precision.
const wholeDinar=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
export function formatWholeDinar(value){
 if(value==null||String(value).trim()==='')return '—';
 const amount=Number(value);
 if(!Number.isFinite(amount))return '—';
 return wholeDinar.format(Math.abs(amount)<0.5?0:amount);
}

export function formatMoney(value,currency='IQD'){
 const amount=Number(value||0),rounded=Math.round((amount+Number.EPSILON)*100)/100;
 return (Number.isFinite(amount)?amount:0).toLocaleString('en-US',{minimumFractionDigits:currency==='USD'&&!Number.isInteger(rounded)?2:0,maximumFractionDigits:2});
}
export const currencyName=currency=>currency==='USD'?'الدولار الأمريكي':'الدينار العراقي';
export const currencyUnit=currency=>currency==='USD'?'$':'د.ع';
// Older purchase lines store only the Iraqi-dinar value.
export function purchaseUnitPrice(item,currency,receiptRate){
 const saved=item.sourcePrice??item.source_price;
 if(saved!=null)return Number(saved);
 return Number(item.price)/(currency==='USD'?Number(receiptRate):1);
}
export function purchaseDisplayTotal(row){
 const currency=row.sourceCurrency||'IQD',rate=Number(row.marketRate>1?row.marketRate:row.exchangeRate||1);
 const value=currency==='USD'?Math.round((Number(row.sourceSubtotal??(Number(row.total||0)-Number(row.expenses||0))/rate)+Number(row.expenses||0)/rate)*100)/100:Number(row.total||0);
 return {currency,value};
}
