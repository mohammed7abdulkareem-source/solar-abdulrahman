import {wholesaleLists} from './price-lists.mjs';
import {validProfitCycle,invoiceMargins,sameProfitAmount} from './profit-insights.mjs';
import {invoiceCharges} from './company-profit-figures.mjs';

const scopeError=()=>new Error('تعذّر التحقق من حساب الأرباح أو فترة التقرير. أعد التحديث.');
const amount=value=>typeof value==='number' && Number.isFinite(value);
const validExternal=data=>Number.isSafeInteger(data.externalCount)&&data.externalCount>=0&&amount(data.externalSettled)
 &&(data.externalCount>0||data.externalSettled===0);
const validReset=reset=>reset==null||reset.after===0&&amount(reset.before)&&Number.isFinite(Date.parse(reset.at));
function validPeriod(period){
 if(!period||!['earned','settled','available','adjustments'].every(key=>amount(period[key])))return false;
 if(!['internalSettled','externalCount','externalSettled'].some(key=>Object.hasOwn(period,key)))return true;
 return validExternal(period)&&amount(period.internalSettled)
  &&sameProfitAmount(period.settled,period.internalSettled+period.externalSettled);
}

function matchesPeriod(data,from,to,type){
 return data && (data.from??'')===from && (!to || data.to===to) && data.type===type;
}

function validDashboard(dashboard,owner){
 const {lifetime,events}=dashboard||{};
 return !!lifetime&&['earned','adjustments','employee','supplier','withdrawn'].every(key=>amount(lifetime[key]))
  &&Array.isArray(events)&&events.every(event=>event?.ownerId&&(owner==='all'||event.ownerId===owner)
    &&['settlement','withdrawal'].includes(event.kind)&&Number.isFinite(Date.parse(event.date))
    &&['approved','employee','supplier','withdrawn'].every(key=>amount(event[key])));
}

function validAnalysis(items){
 return Array.isArray(items)&&items.every(item=>item&&amount(item.qty)&&item.qty>0
  &&['name','brand','code','id'].every(key=>item[key]==null||typeof item[key]==='string')
  &&['actual','basis','sales'].every(key=>item[key]==null||amount(item[key])));
}

function validReceipt(row,admin){
 const receipt=row.receipt;
 if(receipt==null)return true;
 if(row.receiptRestricted||row.deleted||!['sale','system'].includes(row.kind)||
    !/^tx:-?\d+$/.test(row.key)||typeof receipt.party!=='string'||
    (receipt.partyId!=null&&!/^-?\d+$/.test(receipt.partyId)))return false;
 if(Object.hasOwn(receipt,'wholesaleTier')&&(row.kind!=='sale'||!wholesaleLists.includes(receipt.wholesaleTier)))return false;
 if(!admin)return Object.keys(receipt).every(key=>key==='party'||key==='partyId'||key==='wholesaleTier');
 return [receipt.sales,receipt.expenses,receipt.installation].every(amount)
  && (!Object.hasOwn(receipt,'items')||validAnalysis(receipt.items))
  &&(receipt.materials==null||amount(receipt.materials))&&typeof receipt.expensesOnCustomer==='boolean';
}

export function verifyProfitBalance(data,{owner,from,to,type,admin}){
 if(!matchesPeriod(data,from,to,type) || data.ownerId!==owner || data.currency!=='IQD'
   || (data.dashboard!=null&&(!admin||!validDashboard(data.dashboard,owner)))
   || !amount(data.remaining) || !validPeriod(data.period) || !Array.isArray(data.rows)
   || !validReset(data.lastExternalReset) || (owner==='all'&&data.lastExternalReset!=null)
   || (data.userSettlements!=null&&(!admin||owner!=='all'||type!=='all'||!validExternal(data.userSettlements)||!amount(data.userSettlements.remaining)))
   || data.rows.some(row=>!row?.ownerId || (owner!=='all' && row.ownerId!==owner)||!validReceipt(row,admin))
   || (owner!=='all'&&!from&&!to&&type==='all'&&!validProfitCycle(data.cycle,data.period,data.rows))
   || (!admin && (owner==='all' || data.comparison || data.rows.some(row=>row.companyReceiptProfit!=null||row.beneficiaryProfit!=null||row.personalMaterialCost!=null))))throw scopeError();
 return data;
}

export function verifyProfitUsers(data,{from,to,type}){
 if(!matchesPeriod(data,from,to,type) || !Array.isArray(data.users))throw scopeError();
 const ids=new Set();
 for(const user of data.users){
  if(!user?.id || ids.has(user.id) || typeof user.name!=='string' || typeof user.active!=='boolean'
    || (!from&&!to&&type==='all'&&!validProfitCycle(user.cycle,user.period))
    || !validPeriod(user.period) || !validReset(user.lastExternalReset) || !amount(user.comparison?.personalEarned) || !amount(user.comparison?.companyEarned)
    || !['remaining','invoiceCount','employeeShare','supplierShare','legacyRetained','approvedAmount','approvedCount'].every(key=>amount(user[key])))throw scopeError();
  ids.add(user.id);
 }
 return data.users;
}

// The server selects each receipt's period, inclusion and beneficiary. A
// snapshot may lack material details for an otherwise reportable ledger entry.
export function profitInvoiceRows(transactions,balance){
 const invoices=new Map((transactions||[]).map(invoice=>[String(invoice.id),invoice]));
 return (balance?.rows||[]).filter(row=>!row.deleted && ['system','sale'].includes(row.kind)).map(row=>{
  const key=String(row.key);
  const invoiceId=key.startsWith('tx:')?key.slice(3):null;
  const invoice=invoices.get(invoiceId);
  // The compact report is read in the ledger's transaction. No second
  // inventory read or re-pricing of historical invoices is needed.
  const receipt=row.receiptRestricted?null:row.receipt;
  const source=receipt?{
   kind:row.kind,party:receipt.party,partyId:receipt.partyId,total:receipt.sales,
   ...(receipt.wholesaleTier?{wholesaleTier:receipt.wholesaleTier}:{}),
   expenses:receipt.expenses,expensesOnCustomer:receipt.expensesOnCustomer,
   installationExpenses:receipt.installation,cost:receipt.materials
  }:!row.receiptRestricted&&invoice?.kind===row.kind?invoice:null;
  const salesAmount=source && (row.kind==='system'?source.total:source.subtotal??source.total);
  const sales=salesAmount!=null && Number.isFinite(Number(salesAmount))?Number(salesAmount):null;
  const hasCost=source && !source.personalCostHidden && (row.kind==='system'?row.personalMaterialCost!=null || source.cost!=null
   :row.personalMaterialCost!=null || ((receipt||source.fxPricing) && source.cost!=null) ||
    (source.items?.length>0 && source.items.every(item=>item.cost!=null)));
  const charges=hasCost?invoiceCharges(source,row.personalMaterialCost??receipt?.materials):null;
  const cost=charges?.cost??null;
  return {...source,id:source?.id??(invoiceId==null?key:Number(invoiceId)),key,kind:row.kind,
   date:row.date,party:row.receiptRestricted?'أثر حسابي':source?.party||row.label,receiptNo:row.receiptRestricted?null:source?.receiptNo??row.receiptNo,
   receiptRestricted:!!row.receiptRestricted,charges,margins:invoiceMargins(balance,row),
   ...(receipt?.items?{analysisItems:receipt.items,actualMaterials:receipt.materials}:{}),
   sales,cost,earned:row.value,settled:row.settled,available:row.available,
   profitOwnerId:row.ownerId,profitOwnerName:row.ownerName,deleted:false,incomplete:sales==null||cost==null};
 });
}
