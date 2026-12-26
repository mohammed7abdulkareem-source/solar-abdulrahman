import {cashMovementTotals} from './cash-ledger-display.mjs';
import {cashKind} from './cash-utils.mjs';
export const baghdadDay=(date=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export const monthStart=()=>baghdadDay().slice(0,8)+'01';
export const cashGroups={customer_refunds:['customer_refund','system_refund'],customer_collections:['customer_payment','system_payment','customer_supplement','system_supplement','customer_refund','system_refund'],expenses:['expense','cash_expense','installation_payout','installation_refund','handover_expense','supplier_payment_refund','purchase_cancelled','purchase_refund','purchase_correction','cash_income'],transfers:['admin_transfer_out','admin_transfer_in','transfer_out','transfer_in','transfer_refund','transfer_transit'],capital:['capital_deposit','capital_withdraw','external_profit','profit_distribution','distribution']};
export const cashTypes=['cash_income','expense','external_profit','capital_deposit','capital_withdraw','cash_reconcile','admin_transfer_out','admin_transfer_in','transfer_out','transfer_in','transfer_refund','buy_usd','sell_usd','sale','system','purchase','purchase_cancelled','purchase_refund','purchase_correction','customer_payment','system_payment','customer_refund','system_refund','customer_supplement','system_supplement','supplier_payment','installation_payout','installation_refund','handover_expense','profit_distribution'];
export const cashTypeOptions=['customer_refunds','customer_collections',...cashTypes].map(k=>[k,cashKind(k)]);
export const matchesCashType=(row,type='all')=>type==='all'||(cashGroups[type]?cashGroups[type].includes(row.kind):row.kind===type||(type==='expense'&&row.kind==='cash_expense'));
export function cashVisibleMovement(row){
 if(!row.receiptRestricted)return row;
 return {id:row.id,receiptRestricted:true,kind:row.kind,currency:row.currency,delta:row.delta,balance:row.balance,ownerBalance:row.ownerBalance,created_at:row.created_at,ownerName:'قاصتك',party:'',note:'أثر حسابي',receipt_no:null};
}
export function cashPage(data,type='all',offset=0,limit=50){
 if(type==='all')return {...data,rows:data.rows.map(cashVisibleMovement)};
 if(data.count>5000)throw new Error('الحركات كثيرة؛ حدد فترة أقصر لتصفية نوع الحركة كاملة.');
 const rows=data.rows.filter(r=>matchesCashType(r,type));
 return {...data,count:rows.length,matchingTotals:cashMovementTotals(rows),rows:rows.slice(offset,offset+limit).map(cashVisibleMovement),offset,limit};
}
// The RPC caps each read at 5,000. Overlap pages and check their boundary
// before exporting so a changed ledger cannot silently skip or repeat a row.
export async function readCashLedgerReport(filters,type,readPage){
 const limit=5000;
 const first=await readPage({...filters,offset:0,limit});
 const rows=[...first.rows];
 const changed=()=>new Error('تغيرت الحركات أثناء تجهيز الكشف. حدّث الحركات وأعد المحاولة.');
 while(rows.length<first.count){
  if(rows.length<limit)throw changed();
  const last=rows.at(-1);
  const next=await readPage({...filters,offset:rows.length-1,limit});
  const boundary=next.rows[0];
  if(next.count!==first.count||next.ownerId!==first.ownerId||next.rows.length<2||
     boundary.id!==last.id||boundary.ownerBalance!==last.ownerBalance||boundary.balance!==last.balance)throw changed();
  rows.push(...next.rows.slice(1));
 }
 if(rows.length!==first.count||new Set(rows.map(row=>row.id)).size!==rows.length)throw changed();
 const visible=rows.filter(row=>matchesCashType(row,type)).map(cashVisibleMovement);
 return {...first,rows:visible,count:visible.length};
}
export function statementByType(data,type='all'){
 if(type==='all')return data;
 const ledgers=data.ledgers.map(g=>({...g,rows:g.rows.filter(r=>matchesCashType(r,type))}));
 return {...data,ledgers,count:ledgers.reduce((n,g)=>n+g.rows.length,0),filterLabel:cashKind(type),unfilteredCount:data.count};
}
export const cashIcon=kind=>/transfer/.test(kind)?'exchange':/expense|payout|withdraw|distribution/.test(kind)?'receipt':/profit/.test(kind)?'chart':/usd|reconcile/.test(kind)?'coins':/purchase|supplier/.test(kind)?'truck':'wallet';
export const cashTone=row=>Number(row.delta)<0?'out':Number(row.delta)>0?'in':'neutral';
export const cashRole=user=>user?.honorific||({admin_staff:'إداري',accountant:'محاسب',finance:'مسؤول المالية'}[user?.user_type])||(user?.is_admin?'الإدارة':'');
export function cashTotals(owners=[]){const cents=owners.reduce((r,o)=>({IQD:r.IQD+Math.round(Number(o.IQD||0)*100),USD:r.USD+Math.round(Number(o.USD||0)*100)}),{IQD:0,USD:0});return{IQD:cents.IQD/100,USD:cents.USD/100};}
