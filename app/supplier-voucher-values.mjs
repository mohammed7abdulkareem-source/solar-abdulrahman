export const hasAmount=value=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value));
const absolute=value=>hasAmount(value)?Math.abs(Number(value)):null;

// Never reprice an archived receipt. Keep each amount with its own recorded
// currency. The fallback book total is always IQD, even for a USD supplier.
export function voucherValues(row,charge){
 const sourceCurrency=row.sourceCurrency||'IQD';
 const accountCurrency=row.accountCurrency||'IQD';
 const cash=!charge&&hasAmount(row.cashAmount);
 const source=hasAmount(row.sourceSubtotal);
 const primary=absolute(cash?row.cashAmount:source?row.sourceSubtotal:row.total);
 const primaryCurrency=cash?(row.cashCurrency||sourceCurrency):source?sourceCurrency:'IQD';
 const foreign=primaryCurrency!==accountCurrency;
 const accountValue=absolute(row.accountAmount)??(accountCurrency==='IQD'?absolute(row.total):null);
 const rate=[row.marketRate,row.exchangeRate].find(value=>hasAmount(value)&&Number(value)>1);
 return {primary,primaryCurrency,accountValue,accountCurrency,foreign,rate:rate?Number(rate):null};
}

// A posting can supply balances when the original receipt predates the
// snapshots. A reversal or a correction belongs to a different movement.
export function withPostedBalances(receipt,entry){
 if(receipt?.kind!=='supplier_payment'||!entry||entry.receiptRestricted||
    !['payments','charges'].includes(entry.category)||!hasAmount(entry.balance)||!hasAmount(entry.effect)||
    String(entry.original?.id)!==String(receipt.id))return receipt;
 const after=Number(entry.balance);
 const before=(Math.round(after*100)-Math.round(Number(entry.effect)*100))/100;
 return {...receipt,beforeBalance:hasAmount(receipt.beforeBalance)?receipt.beforeBalance:before,
  afterBalance:hasAmount(receipt.afterBalance)?receipt.afterBalance:after};
}

export function supplierPosition(value){
 return Number(value)>0?'مستحق للمورد':Number(value)<0?'رصيد لنا عند المورد':'الحساب متعادل';
}
