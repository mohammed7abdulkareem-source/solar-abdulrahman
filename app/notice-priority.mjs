const action=new Set(['assigned','warehouse_new','warehouse_reopened','stock_transfer_pending','inbound_receipt_pending',
 'replacement_pending','replacement_waiting','receipt_delete_requested','profit_requested','profit_transfer_requested','cash_received']);
const important=new Set(['admin_message','operation_paused','invoice_deleted','cash_rejected','stock_transfer_cancelled',
 'stock_transfer_reversed','profit_decided','profit_transfer_decided','receipt_delete_decided','replacement_cancelled']);
export const priorityLabels={action:'طلبات للمتابعة',important:'إشعارات مهمة',updates:'المستجدات',read:'المقروءة'};
const keys=['job_id','replacement_id','transfer_id','stock_transfer_id','inbound_receipt_id','delete_request_id','profit_transfer_request_id'];
const repeatInterval=90000;
export function noticePriority(row){
 if(action.has(row.event))return 'action';
 if(row.event==='admin_message'&&/^تحديث عبدالرحمن سولار \d+\.\d+\.\d+$/.test(row.title))return 'updates';
 return important.has(row.event)?'important':'updates';
}

// Similar amounts or product names never identify a receipt. Only merge a
// repeat of the same linked event, or an identical company announcement.
function repeatKey(row){
 if(row.event!=='admin_message'&&!keys.some(k=>row[k]!=null))return null;
 return JSON.stringify([row.user_id,row.event,...keys.map(k=>row[k]),row.title,row.body,row.details]);
}
export function noticeSections(rows,keepUnread=''){
 const sections=new Map(Object.keys(priorityLabels).map(key=>[key,{key,label:priorityLabels[key],count:0,entries:[]}]));
 const seen=new Set(),lastByKey=new Map();
 for(const row of rows){
  if(seen.has(row.id))continue;
  seen.add(row.id);
  const section=sections.get(row.read_at&&row.id!==keepUnread?'read':noticePriority(row));
  const hash=repeatKey(row),key=hash&&section.key+hash;
  const prior=key&&lastByKey.get(key);
  section.count++;
  if(prior&&Math.abs(Date.parse(prior.row.created_at)-Date.parse(row.created_at))<repeatInterval){
   prior.copies.push(row);continue;
  }
  const entry={row,copies:[]};
  section.entries.push(entry);
  if(key)lastByKey.set(key,entry);
 }
 return [...sections.values()].filter(s=>s.entries.length);
}
export function createAlertFilter(){
 const latest=new Map();
 return rows=>rows.filter(row=>{
  const key=repeatKey(row),time=Date.parse(row.created_at);
  if(!key||!Number.isFinite(time))return true;
  const previous=latest.get(key);
  if(previous!=null&&Math.abs(time-previous)<repeatInterval)return false;
  latest.delete(key);latest.set(key,time);
  if(latest.size>200)latest.delete(latest.keys().next().value);
  return true;
 }).sort((a,b)=>Object.keys(priorityLabels).indexOf(noticePriority(a))-Object.keys(priorityLabels).indexOf(noticePriority(b)));
}
