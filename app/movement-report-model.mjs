import {normalizeSearch} from './party-search-utils.mjs';
import {baghdadDay} from './record-browser-utils.mjs';
import {materialVisibleTotals,materialReportPeriod} from './material-movement-utils.mjs';
import {movementLabel,movementReference,movementDocument,escapeHtml} from './warehouse-utils.mjs';

export const directions={all:'جميع الاتجاهات',in:'دخول فقط',out:'خروج فقط'};

export function movementPeriod(preset,now=new Date()){
 if(preset==='all')return {from:'',to:''};
 const today=baghdadDay(now);
 if(preset==='month')return {from:today.slice(0,8)+'01',to:today};
 const date=new Date(today+'T12:00:00Z');
 if(preset==='week')date.setUTCDate(date.getUTCDate()-6);
 return {from:date.toISOString().slice(0,10),to:today};
}

const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'});
export function matchesMovementScope(rows,filters,customer){
 if(!Array.isArray(rows))return false;
 return rows.every(r=>{
  if(!r||r.id==null||r.productId==null||r.warehouseId==null)return false;
  if(filters.warehouse&&String(r.warehouseId)!==filters.warehouse)return false;
  if(customer&&(String(r.productId)!==filters.product||!filters.customer||r.customerKey!==filters.customer||!['sale','system'].includes(r.kind)))return false;
  if(filters.from||filters.to){
   const instant=Date.parse(r.date);
   if(!Number.isFinite(instant))return false;
   const day=localDay.format(instant);
   if(filters.from&&day<filters.from||filters.to&&day>filters.to)return false;
  }
  return true;
 });
}

// The reference is the same redacted projection used on screen and in the PDF.
// Build search text once per row, only if a search term has been entered.
const searchText=new WeakMap();
function textFor(row){
 if(searchText.has(row))return searchText.get(row);
 const {party,receiving,note,receipt}=movementReference(row);
 const text=normalizeSearch([row.name,row.code,row.brand,row.category,row.warehouseName,receipt,party,note,receiving,movementLabel[row.kind]].filter(Boolean).join(' '));
 searchText.set(row,text);
 return text;
}
export function selectMovementRows(rows,{direction='all',query='',kind='',newest=false}={}){
 const terms=normalizeSearch(query).replace(/#\s+(?=\d)/g,'#').split(/\s+/).filter(Boolean);
 const selected=rows.filter(row=>{
  if(kind&&row.kind!==kind)return false;
  if(direction==='in'&&!(Number(row.inQty)>0)||direction==='out'&&!(Number(row.outQty)>0))return false;
  return terms.every(term=>/^#\d+$/.test(term)?
   normalizeSearch(movementReference(row).receipt)===term:textFor(row).includes(term));
 });
 // The server resolves timestamps tied to the same second and computes each
 // balance across the complete warehouse ledger. Never recompute or re-sort.
 return newest?selected.reverse():selected;
}

export function movementSummary(rows,customer){
 if(customer)return materialVisibleTotals(rows);
 const counts={in:0,out:0};
 for(const row of rows){
  if(Number(row.inQty)>0)counts.in++;
  if(Number(row.outQty)>0)counts.out++;
 }
 return counts;
}

export function movementReportBody(rows,filters,view,totals,customer){
 const labels=[filters.productLabel,filters.customerLabel,filters.warehouseLabel,materialReportPeriod(filters.from,filters.to),
  directions[view.direction],movementLabel[view.kind],view.query.trim()&&'بحث «'+view.query.trim()+'»',view.newest?'الأحدث أولاً':'الأقدم أولاً'];
 const context=labels.filter(Boolean).map(text=>'<div>'+escapeHtml(text)+'</div>').join('');
 return '<div class="meta">'+context+'</div>'+movementDocument(rows,{totals,countMovements:!customer});
}
