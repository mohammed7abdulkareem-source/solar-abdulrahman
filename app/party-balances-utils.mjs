import {phoneContactDocument,splitContactPhones} from './phone-contact-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {escapeHtml,money} from './supplier-utils.mjs';
import {customerNameKey,customerPhoneKey} from './customer-utils.mjs';

const baghdadDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'});
const accountDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad'});
export function baghdadDayKey(value){
 const parts=Object.fromEntries(baghdadDay.formatToParts(value).map(({type,value})=>[type,value]));
 return [parts.year.padStart(4,'0'),parts.month,parts.day].join('-');
}
export const baghdadToday=()=>baghdadDayKey(new Date());
export function balanceDate(value){
 const date=value?new Date(value):null;
 return date&&Number.isFinite(date.getTime())?accountDate.format(date):'—';
}
export const partyType=value=>value==='wholesale'?'جملة':'منظومات';
export const ownerKey=value=>value==null||value===''?'unassigned':String(value);
export function matchesAccount(row,query=''){
 if(!String(query??'').trim())return true;
 const words=normalizeSearch(query).split(/\s+/).filter(Boolean),text=normalizeSearch([row.name,row.phone].join(' ')),phone=customerPhoneKey(query),name=customerNameKey(query);
 return !words.length||words.every(w=>text.includes(w))||(phone&&splitContactPhones(row.phone).some(p=>customerPhoneKey(p)===phone))||(name&&customerNameKey(row.name).includes(name));
}
export const filterAccountCustomers=(rows,query='')=>rows.filter(r=>matchesAccount(r,query));
export function filterBalances(rows,{query='',wholesale=true,systems=true,dueOnly=true,mode='customers',ownerId='all'}={}){
 return rows.filter(r=>(mode!=='customers'||((r.customer_type==='wholesale'?wholesale:systems)&&(ownerId==='all'||ownerKey(r.owner_id)===ownerId)))&&(!dueOnly||Number(r.balance)>0)&&matchesAccount(r,query))
  .sort((a,b)=>Number(b.balance)-Number(a.balance)||a.name.localeCompare(b.name,'ar'));
}
export function filterUnresolved(rows,options={}){
 const {mode='customers',query='',ownerId='all',wholesale=true,systems=true}=options;
 return rows.filter(r=>(mode!=='customers'||((r.customer_type==='wholesale'?wholesale:systems)&&(ownerId==='all'||ownerKey(r.owner_id)===ownerId)))&&matchesAccount(r,query));
}
export function groupBalances(rows){
 const groups=new Map();for(const row of rows){const key=ownerKey(row.owner_id);if(!groups.has(key))groups.set(key,{id:key,name:row.owner_name||'غير مخصص',rows:[]});groups.get(key).rows.push(row);}
 return [...groups.values()].map(g=>({...g,total:balancesTotal(g.rows)})).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'ar'));
}
export const legacyReason=row=>row.reason==='deleted_opening'?'افتتاحي لزبون غير موجود':row.reason==='ambiguous_name'?'اسم قديم يطابق أكثر من حساب':'حركة غير مرتبطة بحساب مسجّل';
export const balancesTotal=rows=>Math.round(rows.reduce((s,r)=>s+Number(r.balance),0)*100)/100;
// The export receives all matching rows, independently of the page currently
// on screen. Group headers are repeated with the columns on subsequent pages.
export function balancesDocument(rows,{
 mode='customers',asOf,scope,wholesale=true,systems=true,dueOnly=true,showPhone=false,showType=false,query='',
 ownerName='',groupByOwner=true,showOwner=false,unresolved=[],sortLabel='',paymentLabel=''
}={}){
 const customer=mode==='customers',e=escapeHtml;
 const kind=customer?[wholesale&&'جملة',systems&&'منظومات'].filter(Boolean).join(' و')||'بدون تصنيف':dueOnly?'المبالغ المستحقة للموردين':'جميع الأرصدة';
 const headings=['#',customer?'اسم العميل':'اسم المورد',...(showPhone?['الهاتف']:[]),...(customer&&showType?['النوع']:[]),
  customer?'الدين المتبقي':'رصيد المورد','آخر تسديد','تاريخ التسديد'];
 const widths=[5,49-(showPhone?21:0)-(customer&&showType?10:0),...(showPhone?[21]:[]),...(customer&&showType?[10]:[]),17,15,14];
 const cols=widths.map(size=>'<col style="width:'+size+'%">').join('');
 const heads=headings.map(h=>'<th>'+h+'</th>').join('');
 let index=0;
 function renderRow(r){
  const owner=customer&&showOwner&&!groupByOwner?'<small>'+e(r.owner_name||'غير مخصّص')+'</small>':'';
  const fields=[++index,'<bdi>'+e(r.name)+'</bdi>'+owner,...(showPhone?[phoneContactDocument(r.phone)]:[]),
   ...(customer&&showType?[partyType(r.customer_type)]:[]),
   '<b dir="ltr">'+money(r.balance)+'</b>',r.last_payment==null?'—':'<bdi dir="ltr">'+money(r.last_payment)+'</bdi>',
   '<bdi dir="ltr">'+balanceDate(r.last_payment_at)+'</bdi>'];
  return '<tr>'+fields.map(x=>'<td>'+x+'</td>').join('')+'</tr>';
 }
 const groups=customer&&groupByOwner?groupBalances(rows):[{rows}];
 const body=groups.filter(g=>g.rows.length).map(g=>{
  const header=g.name?'<tr class="printOwner"><th colspan="'+headings.length+'">'+e(g.name)+' · '+g.rows.length+' عميل · '+money(g.total)+' د.ع</th></tr>':'';
  return '<table class="balancePrint" data-pdf-paginate><colgroup>'+cols+'</colgroup><thead>'+header+'<tr>'+heads+'</tr></thead><tbody>'+g.rows.map(renderRow).join('')+'</tbody></table>';
 }).join('');
 const appendix=unresolved.length?'<table class="balancePrint balanceLegacyPrint" data-pdf-paginate><thead>'+
  '<tr class="printOwner"><th colspan="5">ملحق الحركات القديمة للمراجعة · حركات غير مرتبطة بحساب مسجّل وغير مضافة إلى الإجمالي</th></tr>'+
  '<tr><th>الاسم المسجل</th><th>مسؤول الحركة</th><th>التاريخ</th><th>الأثر د.ع</th><th>التوضيح</th></tr></thead><tbody>'+
  unresolved.map(r=>'<tr><td>'+e(r.name||'بدون اسم')+'</td><td>'+e(r.owner_name||'غير مخصص')+'</td><td>'+balanceDate(r.date)+
   '</td><td dir="ltr">'+money(r.effect)+'</td><td>'+e(legacyReason(r))+'</td></tr>').join('')+'</tbody></table>':'';
 const card=(label,value)=>'<div><span>'+label+'</span><b><bdi dir="ltr">'+money(value)+'</bdi> د.ع</b></div>';
 const both=customer&&wholesale&&systems;
 const totalLabel=!customer?'إجمالي الأرصدة':wholesale===systems?'إجمالي الديون':wholesale?'إجمالي ديون الجملة':'إجمالي ديون المنظومات';
 const totals=card(totalLabel,balancesTotal(rows))+(both?
  card('ديون الجملة',balancesTotal(rows.filter(r=>r.customer_type==='wholesale')))+
  card('ديون المنظومات',balancesTotal(rows.filter(r=>r.customer_type!=='wholesale'))):'');
 const filters=[ownerName||scope,kind,paymentLabel,sortLabel,query.trim()&&'نتائج البحث عن «'+query.trim()+'»'].filter(Boolean).map(e).join(' · ');
 const date=String(asOf||'').split('-').reverse().join('/');
 return `<style>
 .balancePrint{width:100%;table-layout:fixed;margin-block:14px}
 .balancePrint th,.balancePrint td{padding:7px 4px!important;font-size:11px!important;overflow-wrap:anywhere;white-space:normal;line-height:1.55}
 .balancePrint td:nth-child(2){text-align:right!important}
 .balancePrint td small{display:block;font-size:10px}
 .balancePrint .documentPhoneContact{max-width:100%;flex-wrap:wrap;justify-content:center;white-space:normal!important;gap:2px!important}
 .balancePrint thead{display:table-header-group}
 .balancePrint tr{break-inside:avoid}
 .reportSheet .balancePrint thead .printOwner th{background:#ddf2ed!important;color:#174e48!important;text-align:right!important;font-size:12px!important;padding:8px!important}
 .reportSheet .balanceLegacyPrint thead .printOwner th{background:#fff4df!important;color:#7a4b14!important}
 .balanceCaption{line-height:1.7;margin:12px 0;color:#304e5e;overflow-wrap:anywhere}
 .balanceCaption strong{display:block;font-size:13px}
 .balanceFigures{display:flex;gap:8px;margin:11px 0 2px}
 .balanceFigures>div{flex:1;border:1px solid #d7e4e9;border-inline-start:4px solid #4b9f93;padding:9px 12px;background:#f5fafb;border-radius:6px}
 .balanceFigures>div:first-child{background:#103c4c;color:white;border-color:#103c4c}
 .balanceFigures>div:nth-child(3){border-inline-start-color:#e0a431}
 .balanceFigures b{display:block;margin-top:3px;font-size:15px}
 </style>
 <div class="balanceCaption"><strong>الأرصدة لغاية <bdi dir="ltr">${e(date)}</bdi> · العدد ${rows.length} · بالدينار العراقي</strong>${filters}
 <div class="balanceFigures">${totals}</div></div>${body}${appendix}${customer?'':'<p class="balanceCaption">الرصيد الموجب مستحق للمورد، والسالب دفعة مقدمة لنا عنده.</p>'}`;
}
