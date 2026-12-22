export {warehouseReceiptDocument as warehouseDocument} from './warehouse-receipt-document.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {materialQuantity,materialItemTotal} from './material-quantity.mjs';
export const quantity=n=>Number(n||0).toLocaleString('en-US',{maximumFractionDigits:3});
export const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const movementLabel={replacement_out:'تسليم بديل',replacement_in:'استلام بطارية راجعة',purchase:'شراء / دخول',sale:'جملة / خروج',system:'منظومة / خروج',transfer_reserved:'حجز لطلب نقل',transfer_cancelled:'إلغاء حجز النقل',stock_adjustment:'تسوية رصيد',transfer_in:'نقل وارد',transfer_out:'نقل صادر',transfer_return_in:'إلغاء نقل / دخول',transfer_return_out:'إلغاء نقل / خروج'};
export function inboundMovementCaption(row){
 const actor=row.inboundResponsibleName;
 if(row.inboundMode==='direct')return actor?'دخول مباشر بمسؤولية '+actor:'دخول مباشر';
 if(row.inboundMode==='accepted')return actor?'أكّد الاستلام '+actor:'استلام مؤكّد';
 return '';
}
export const warehouseDate=s=>new Date(s).toLocaleDateString('ar-IQ',{timeZone:'Asia/Baghdad'});
export function filteredStock(rows,query='',brand='',category='',available=false){const q=normalizeSearch(query);return rows.filter(p=>(!available||Number(p.qty)>0)&&(!brand||p.brand===brand)&&(!category||p.category===category)&&normalizeSearch([p.name,p.code,p.brand,p.category].join(' ')).includes(q));}
export function quantityDocument(rows){return '<table><thead><tr><th>الكود</th><th>المادة / البراند / الصنف</th><th>الرصيد</th></tr></thead><tbody>'+rows.map(p=>'<tr><td>'+escapeHtml(p.code)+'</td><td>'+escapeHtml(p.name)+'<br><small>'+escapeHtml([p.brand,p.category].filter(Boolean).join(' • '))+'</small></td><td>'+quantity(p.qty)+'</td></tr>').join('')+'</tbody></table>';}
const movementClock=new Intl.DateTimeFormat('en-GB',{
 timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
});
export function warehouseMovementTime(value){
 const date=value&&new Date(value);
 return date&&Number.isFinite(date.getTime())?movementClock.format(date).replace(', ',' · '):'—';
}

// A hidden supplier receipt is still an authorized stock movement. Only
// inventory fields are visible on it, even in the search index and PDF.
export function movementReference(row){
 if(String(row.id).startsWith('restricted:')){
  return {party:'بيانات محجوبة',receipt:'—',receiving:'',note:'',restricted:true};
 }
 const receipt=String(row.receiptNo??'').trim();
 return {
  party:row.kind==='stock_adjustment'?'':String(row.party??'').trim()||'غير مسجّل',
  receipt:receipt?'#'+receipt:'—',receiving:inboundMovementCaption(row),note:row.note||'',restricted:false
 };
}

function movementDocumentLine(row,format){
 const {party,receipt,receiving,note}=movementReference(row);
 const chars=Array.from(String(note));
 const notes=Array.from({length:Math.ceil(chars.length/260)},(_,i)=>chars.slice(i*260,(i+1)*260).join(''));
 const type=movementLabel[row.kind]||row.kind||'حركة';
 const identity=[row.code,row.brand,row.category].filter(Boolean).join(' · ');
 const stamp=escapeHtml(warehouseMovementTime(row.date)).replace(' · ','<br>');
 const extra=[identity,row.warehouseName,party,receiving,notes[0]].filter(Boolean).map(value=>'<br>'+escapeHtml(value)).join('');
 return '<tr data-movement-id="'+escapeHtml(row.id)+'"><td><bdi>'+stamp+'</bdi><br><b>'+escapeHtml(type)+'</b> <bdi>'+escapeHtml(receipt)+'</bdi></td>'+
  '<td><b>'+escapeHtml(row.name)+'</b>'+extra+'</td>'+
  '<td class="wmIn"><bdi>'+format(row.inQty)+'</bdi></td><td class="wmOut"><bdi>'+format(row.outQty)+'</bdi></td>'+
  '<td class="wmBalance"><bdi>'+format(row.balance)+'</bdi></td></tr>'+
  notes.slice(1).map(rest=>'<tr data-note-for="'+escapeHtml(row.id)+'"><td>تكملة البيان <bdi>'+escapeHtml(receipt)+'</bdi></td><td colspan="4">'+escapeHtml(rest)+'</td></tr>').join('');
}

export function movementDocument(rows,{formatQuantity=materialQuantity,totals,countMovements=false}={}){
 const total=field=>totals?formatQuantity(totals[field]):countMovements?
  formatQuantity(rows.filter(row=>Number(row[field+'Qty'])>0).length):materialItemTotal(rows.map(row=>({qty:row[field+'Qty']??0})));
 const css='<style>.warehouseMovementReport table{width:100%;table-layout:fixed;font-size:11px}.warehouseMovementReport th{background:#e8f1f6!important;color:#173b4f!important;font-weight:800!important}.warehouseMovementReport th,.warehouseMovementReport td{border:1px solid #aebfca!important;line-height:1.55;padding:5px;overflow-wrap:anywhere}.warehouseMovementReport td:nth-child(2){text-align:start;white-space:pre-wrap}.warehouseMovementReport bdi{font-variant-numeric:tabular-nums;direction:ltr}.warehouseMovementReport .wmIn,.warehouseMovementReport .wmIn bdi{color:#096b50!important}.warehouseMovementReport .wmOut,.warehouseMovementReport .wmOut bdi{color:#a72e36!important}.warehouseMovementReport .wmBalance{background:#eff5f9!important;font-weight:800!important}.warehouseMovementReport tfoot td{background:#e9f5ef!important;font-weight:800!important}.warehouseMovementReport p{font-size:11px;line-height:1.8}</style>';
 const lines=rows.length?rows.map(row=>movementDocumentLine(row,formatQuantity)).join(''):'<tr><td colspan="5">لا توجد حركات مطابقة للفترة والبحث.</td></tr>';
 return '<section class="warehouseMovementReport">'+css+
  '<table data-pdf-paginate data-pdf-keep-footer-with-row><colgroup><col style="width:20%"><col style="width:38%"><col style="width:13%"><col style="width:13%"><col style="width:16%"></colgroup>'+
  '<thead><tr><th>التوقيت / المستند</th><th>المادة / المخزن / الطرف</th><th>دخول</th><th>خروج</th><th>الرصيد بعد الحركة</th></tr></thead>'+
  '<tbody>'+lines+'</tbody><tfoot><tr><td colspan="2">'+(countMovements?'عدد حركات الدخول والخروج':'مجموع كميات الحركات الظاهرة')+'</td>'+
  '<td class="wmIn"><bdi>'+total('in')+'</bdi></td><td class="wmOut"><bdi>'+total('out')+'</bdi></td>'+
  '<td>لكل مادة ومخزن رصيد مستقل</td></tr></tfoot></table><p>عدد الحركات '+formatQuantity(rows.length)+' · توقيت بغداد. الرصيد بعد الحركة يخص المادة في مخزنها، ويشمل الحركات السابقة حتى عند تصفية الكشف.</p></section>';
}
