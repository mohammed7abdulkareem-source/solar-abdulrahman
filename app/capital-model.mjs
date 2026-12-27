import {stockBookQuantity,stockPriceSource} from './inventory-balance-report.mjs';
import {formatWholeDinar} from './money-format.mjs';
import {filterParties,normalizeSearch} from './party-search-utils.mjs';

const instant=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const capitalTime=value=>instant.format(new Date(value)).replace(',',' ·');
const cents=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export function capitalDinar(value,precise=false){
 if(!Number.isFinite(value))return '—';
 if((precise||Math.abs(value)<.5)&&Math.abs(value)>=.005&&!Number.isInteger(value))return cents.format(value);
 return formatWholeDinar(value);
}
export const capitalScope=s=>s.scope==='company'?'جميع حسابات الشركة':'حركات المستخدم وقاصته والمخازن المسموحة له';
export const capitalRelation=value=>value<0?'المطلوبات أكبر من الموجودات':value>0?'الموجودات أكبر من المطلوبات':'الموجودات تساوي المطلوبات';
export const cashInCurrency=(r,dollar)=>dollar?r.usd!==0||r.usdBook!==0:r.iqd!==0;
export const cashName=r=>r.kind==='transit'?'قيد الاستلام':r.kind==='unassigned'?'رصيد غير مسند إلى قاصة مستخدم':r.ownerName;
// The book balance sets the side of the statement. If FX adjustments put
// the original balance on the other side, retain its relative minus sign.
export const accountAmount=(row,credit)=>credit?-row.amount:row.amount;
const amounts=(row,fields)=>fields.every(k=>Number.isFinite(row?.[k]));
const sum=(list,get)=>list.reduce((total,row)=>total+get(row),0);
const stockLineValue=r=>stockBookQuantity(r)*(r.cost??0);
const listedProduct=r=>stockBookQuantity(r)>0;
export function valuationNote(rows=[]){
 const count=rows.filter(r=>listedProduct(r)&&r.cost==null).length;
 return count?'عدد الأصناف التي لم تتوفر لها قيمة ضمن هذا الحساب '+count+'. تظهر بعلامة «—» ولا تدخل في مجموع المخزون.':'';
}
const invalid='تعذّر التحقق من أرصدة رأس المال. أعد تحديث الحساب.';
const denied='تعذّر تأكيد نطاق الحساب. أعد تحميل صلاحياتك.';

// This screen uses one server statement. A partial result must never become
// a zero balance or an export. Check scope before exposing any detail rows.
export function verifyCapitalSnapshot(s,profile){
 if(!profile?.active||!profile.id||['warehouse','installer'].includes(profile.user_type)||
  !(profile.is_admin||profile.permissions?.capital===true)||s?.scope!==(profile.is_admin?'company':'own'))throw new Error(denied);
 if(s.currency!=='IQD'||!s.asOf||!Number.isFinite(Date.parse(s.asOf))||!amounts(s,['assets','liabilities','net'])||
  !amounts(s.stock,['value'])||!amounts(s.cash,['iqd','usd','usdBook'])||
  !amounts(s.customers,['receivable','advances'])||!amounts(s.suppliers,['payable','prepayments'])||
  ![s.stock.rows,s.cash.allocations,s.cash.pendingHandovers,s.customers.rows,s.suppliers.rows].every(Array.isArray))throw new Error(invalid);
 const {stock,cash,customers,suppliers}=s;
 if(s.scope==='own'&&(cash.allocations.some(r=>r?.kind!=='owner'||r.ownerId!==profile.id)||
    cash.pendingHandovers.some(r=>r?.senderId!==profile.id&&r?.recipientId!==profile.id)))throw new Error(denied);
 if(cash.allocations.some(r=>!amounts(r,['iqd','usd','usdBook'])||!['owner','transit','unassigned'].includes(r.kind))||
    cash.pendingHandovers.some(r=>!Number.isFinite(r?.amount)||!['IQD','USD'].includes(r.currency)||!Number.isFinite(Date.parse(r.createdAt)))||
    stock.rows.some(r=>typeof r?.name!=='string'||!Number.isFinite(r.bookQty)||(r.cost!=null&&!Number.isFinite(r.cost)))||
    suppliers.rows.some(r=>!Number.isFinite(r?.amount)||!['IQD','USD'].includes(r.currency))||
    [customers,suppliers].some(group=>group.rows.some(r=>!Number.isFinite(r?.balance)||typeof r.name!=='string')))throw new Error(invalid);
 // Each displayed component is rounded independently by PostgreSQL.
 // Assets use the unrounded inventory and cash sums before final rounding.
 const agrees=(a,b,tolerance=.0051)=>Number.isFinite(b)&&Math.abs(a-b)<=tolerance;
 const gross=(group,sign)=>sum(group.rows,r=>Math.max(0,sign*r.balance));
 if(!agrees(s.net,s.assets-s.liabilities)||!agrees(s.liabilities,suppliers.payable+customers.advances)||
    !agrees(s.assets,stock.value+cash.iqd+cash.usdBook+customers.receivable+suppliers.prepayments,.0201)||
    !agrees(customers.receivable,gross(customers,1))||!agrees(customers.advances,gross(customers,-1))||
    !agrees(suppliers.payable,gross(suppliers,1))||!agrees(suppliers.prepayments,gross(suppliers,-1))||
    !agrees(stock.value,sum(stock.rows,r=>listedProduct(r)?stockLineValue(r):0))||
    ['iqd','usd','usdBook'].some(k=>!agrees(cash[k],sum(cash.allocations,r=>r[k]))))throw new Error(invalid);
 return s;
}

export function capitalError(err){
 if(err?.code==='42501')return 'رأس المال غير متاح ضمن صلاحيات حسابك.';
 if(err?.code==='57014'||/timeout/i.test(err?.message||''))return 'تأخّر تحميل الأرصدة. أعد المحاولة لتحديث الحساب.';
 if(err?.message===denied||err?.message===invalid)return err.message;
 return 'تعذّر تحميل رأس المال. تحقّق من الاتصال ثم أعد المحاولة.';
}

// Split the two sides even when the same directory contains both. A supplier
// can still have a foreign-currency balance with a zero IQD carrying amount.
const isCredit=r=>(r.balance||r.amount||0)<0;
const hasAccountBalance=r=>r.balance!==0||!!r.amount;
export function capitalGroups(s,personalPrices=false){
 const {stock,cash,customers,suppliers}=s;
 const entries=[];
 function add(key,side,label,icon,total,category,rows,options={}){
  if(options.optional&&!total&&!rows.length&&!options.pending?.length)return;
  entries.push({key,side,label,icon,total,category,rows,...options});
 }
 add('stock','assets',personalPrices?'المخزون بأسعار المواد':'المخزون بالكلفة','package',stock.value,'stock',stock.rows.filter(listedProduct),{personalPrices});
 for(const currency of ['IQD','USD']){
  const dollar=currency==='USD';
  add(dollar?'usd':'iqd','assets',dollar?'قاصة الدولار بالكلفة':'الصندوق بالدينار',dollar?'banknote':'wallet',
   dollar?cash.usdBook:cash.iqd,'cash',cash.allocations.filter(r=>cashInCurrency(r,dollar)),{
    dollar,currency,optional:dollar,pending:cash.pendingHandovers.filter(r=>r.currency===currency),original:dollar?cash.usd:cash.iqd
   });
 }
 function accounts(key,side,label,total,supplier,credit){
  const source=supplier?suppliers:customers;
  const rows=source.rows.filter(r=>hasAccountBalance(r)&&isCredit(r)===credit);
  add(key,side,label,supplier?'truck':'users',total,'accounts',rows,{supplier,credit,optional:credit});
 }
 accounts('receivable','assets','ديون العملاء لنا',customers.receivable,false,false);
 accounts('prepayments','assets','سلفنا لدى الموردين',suppliers.prepayments,true,true);
 accounts('payable','liabilities','ديون الموردين علينا',suppliers.payable,true,false);
 accounts('advances','liabilities','أرصدة العملاء الدائنة',customers.advances,false,true);
 return entries;
}

export function capitalLineValue(group,r){
 if(group.category==='stock')return r.cost==null?null:stockLineValue(r);
 if(group.category==='cash')return group.dollar?r.usdBook:r.iqd;
 return Math.abs(r.balance);
}

const byName=new Intl.Collator('ar',{numeric:true});
const titleOf=(group,row)=>group.category==='cash'?cashName(row):row.name;
export function capitalView(group,{query='',currency='all',sort='largest'}={}){
 const term=normalizeSearch(query),words=term.split(/\s+/).filter(Boolean);
 const matches=(...parts)=>{
  const key=normalizeSearch(parts.filter(p=>p!=null).join(' '));
  return words.every(w=>key.includes(w));
 };
 const filtered=!!term||currency!=='all';
 const accounts=group.category==='accounts';
 const source=accounts?filterParties(group.rows,term):group.rows;
 const rows=source.filter(r=>{
  if(currency!=='all'&&currency!==(r.currency||'IQD'))return false;
  if(!term||accounts)return true;
  if(group.category==='stock')return matches(r.name,r.brand,r.category,r.code,group.personalPrices?stockPriceSource(r):null);
  return matches(cashName(r));
 });
 const alpha=(a,b)=>byName.compare(titleOf(group,a),titleOf(group,b));
 rows.sort(sort==='name'?alpha:(a,b)=>(capitalLineValue(group,b)??0)-(capitalLineValue(group,a)??0)||alpha(a,b));
 const pending=(group.pending||[]).filter(r=>!term||matches(r.senderName,r.recipientName));
 // Never add handovers here. The company already carries transit in its cash,
 // while the individual sees just their own available allocation.
 const total=filtered?sum(rows,r=>capitalLineValue(group,r)??0):group.total;
 const original=group.dollar?(filtered?sum(rows,r=>r.usd):group.original):null;
 return {...group,rows,pending,total,original,filtered,unfilteredTotal:group.total,query:query.trim(),filterCurrency:currency};
}
