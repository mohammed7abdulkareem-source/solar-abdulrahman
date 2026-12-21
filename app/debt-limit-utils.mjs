// The database is authoritative. Keep receipt amounts at their posted
// precision when showing a preview, including a customer's own advance.
const cents=n=>Math.round(Number(n)*100);
export function validDebtLimit(value){
 return /^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))&&Number(value)<=1e15;
}
export function debtStatus(limit,used){
 if(limit==null||used==null||!Number.isFinite(Number(used))||!validDebtLimit(limit))return null;
 const remaining=(cents(limit)-cents(used))/100;
 return {limit:Number(limit),used:Number(used),available:Math.max(0,remaining),excess:Math.max(0,-remaining),
  ratio:Number(limit)>0?Math.min(100,100*Number(used)/Number(limit)):100};
}
export function debtPreview(record,change=0){
 const status=debtStatus(record?.limitIQD,record?.usedIQD);
 if(!status)return null;
 const amount=Number.isFinite(Number(change))?cents(change):0;
 const before=cents(status.used);
 // Positive changes first consume any prepayment on this account only.
 const delta=amount>0?Math.max(0,amount-cents(record.creditIQD||0)):amount;
 const after=debtStatus(status.limit,Math.max(0,before+delta)/100);
 return {before:status,after,blocked:delta>0&&after.excess>0};
}
export function paymentPreview(balance,cash,value,charge){
 const amount=cents(value),debt=cents(balance);
 const valid=Number.isFinite(amount)&&amount>0&&Number(value)<=1e12&&Math.abs(Number(value)*100-amount)<0.0001;
 const overpaid=valid&&!charge&&amount>Math.max(0,debt);
 const effect=valid&&!overpaid?(charge?amount:-amount):0;
 return {valid:valid&&!overpaid,overpaid,change:effect/100,
  balanceAfter:(debt+effect)/100,cashAfter:cash==null?null:(cents(cash)-(charge?0:effect))/100};
}
// Changing the customer can move debt between two accounts. Only the server
// has both ledgers; the client must not count the same edited invoice twice.
export function creditSaleChange(customerId,total,original){
 if(!customerId||!Number.isFinite(Number(total)))return 0;
 if(!original)return Number(total);
 if(String(original.partyId)!==String(customerId))return 0;
 const previous=original.kind==='sale'&&original.cash?0:Number(original.total);
 return Math.max(0,(cents(total)-cents(previous))/100);
}
