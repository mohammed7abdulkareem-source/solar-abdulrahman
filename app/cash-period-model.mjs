import {baghdadDay,matchesCashType} from './cash-finance-utils.mjs';
import {cashStatementDetails,cashStatementNotes,cashStatementKind} from './cash-statement-report.mjs';
import {cashKind} from './cash-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';

export const ranges=[['today','اليوم'],['week','آخر ٧ أيام'],['month','هذا الشهر'],['previous','الشهر الماضي'],['custom','فترة محددة']];
export const directions=[['all','الكل'],['in','داخل'],['out','خارج']];
export const currencies=[['all','العملتان'],['IQD','دينار'],['USD','دولار']];

export function statementRange(range,day=baghdadDay()){
 const [y,m,d]=day.split('-').map(Number);
 const date=(month,n)=>new Date(Date.UTC(y,month-1,n)).toISOString().slice(0,10);
 if(range==='previous')return {from:date(m-1,1),to:date(m,0)};
 return {from:range==='today'?day:range==='week'?date(m,d-6):date(m,1),to:day};
}

export const ledgerKey=g=>(g.ownerId??'transit')+'-'+g.currency;
const norm=s=>normalizeSearch(s).replace(/[٬,،]/g,'').replace(/٫/g,'.');
const asDay=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'});
export const statementDay=r=>asDay.format(new Date(r.created_at));
const time=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hour:'2-digit',minute:'2-digit'});
export const statementTime=r=>time.format(new Date(r.created_at));
const safeKind=r=>r.receiptRestricted?'أثر حسابي':cashStatementKind(r);
export function cashStatementIndex(data){
 const index=new Map();
 for(const g of data.ledgers)for(const row of g.rows){
  const details=row.receiptRestricted?[]:[...cashStatementDetails(row),cashStatementNotes(row),row.parentReceiptNo];
  index.set(row,norm([g.ownerName,safeKind(row),statementDay(row),Math.abs(row.delta),...details].join(' ')));
 }
 return index;
}

export function filterStatement(data,{query='',type='all',direction='all'}={},index){
 const q=norm(query),terms=q.split(/\s+/).filter(Boolean);
 if(!terms.length&&type==='all'&&direction==='all')return data;
 const lookup=terms.length?(index||cashStatementIndex(data)):null;
 const ledgers=data.ledgers.map(g=>({...g,rows:g.rows.filter(row=>{
  if(type!=='all'&&(row.receiptRestricted||!matchesCashType(row,type)))return false;
  if(direction==='in'&&!(row.delta>0)||direction==='out'&&!(row.delta<0))return false;
  return terms.every(word=>/^#\d+$/.test(word)?
   !row.receiptRestricted&&(String(row.receipt_no)===word.slice(1)||String(row.parentReceiptNo)===word.slice(1)):lookup.get(row).includes(word));
 })}));
 const label=[type!=='all'&&cashKind(type),direction!=='all'&&(direction==='in'?'داخل':'خارج'),q&&'بحث عن «'+query.trim()+'»'].filter(Boolean).join(' · ');
 return {...data,ledgers,count:ledgers.reduce((sum,g)=>sum+g.rows.length,0),unfilteredCount:data.count,filterLabel:label};
}

// Never derive a historical running balance from filtered movements.
export function afterMovement(row,currency){
 return Number(row.reconciliation?.['after'+currency]??row.balance);
}

export function visibleLedgers(data){
 return data.ledgers.filter(g=>g.rows.length||!data.filterLabel&&
   (Number(g.opening)!==0||Number(g.closing)!==0||!!data.ownerId))
  .sort((a,b)=>Number(!!b.rows.length)-Number(!!a.rows.length));
}

// Validate the complete, unfiltered server snapshot before any preview or print.
export function verifyStatement(data,request){
 const fail=()=>{throw new Error('تعذّر تأكيد أرصدة كشف الصندوق. حدّث الكشف وأعد المحاولة.');};
 if(!data||!Number.isFinite(Date.parse(data.asOf))||data.from!==request.date_from||data.to!==request.date_to||!Array.isArray(data.ledgers)||
    request.owner_id&&data.ownerId!==request.owner_id)fail();
 const seen=new Set(),groups=new Set();
 const number=value=>{
  if(value==null||typeof value==='boolean'||String(value).trim()===''||!Number.isFinite(Number(value)))fail();
  return Number(value);
 };
 const consistent=(a,b)=>Math.abs(a-b)<0.005;
 for(const g of data.ledgers){
  if(!g||!Array.isArray(g.rows)||!['IQD','USD'].includes(g.currency)||groups.has(ledgerKey(g))||
     request.currency_filter!=='all'&&request.currency_filter!==g.currency||
     data.ownerId&&g.ownerId!==data.ownerId)fail();
  groups.add(ledgerKey(g));
  let incoming=0,outgoing=0,balance=number(g.opening),previous=-Infinity;
  for(const row of g.rows){
   if(!row?.id||seen.has(row.id)||!Number.isFinite(Date.parse(row.created_at))||row.currency!==g.currency)fail();
   seen.add(row.id);
   const delta=number(row.delta);
   const time=Date.parse(row.created_at);
   const [day,month,year]=asDay.format(time).split('/');
   const localDay=[year,month,day].join('-');
   if(localDay<data.from||localDay>data.to||Object.hasOwn(row,'owner_id')&&row.owner_id!==g.ownerId)fail();
   balance+=delta;
   if(time<previous||!consistent(balance,number(row.balance)))fail();
   previous=time;
   if(delta<0)outgoing-=delta;
   else incoming+=delta;
  }
  if(!consistent(incoming,number(g.incoming))||!consistent(outgoing,number(g.outgoing))||
     !consistent(number(g.opening)+incoming-outgoing,number(g.closing)))fail();
 }
 if(seen.size!==data.count)fail();
 return data;
}
