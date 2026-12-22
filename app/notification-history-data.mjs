import {notificationPreview,structuredNotification} from './notification-details.mjs';
import {normalizeSearch} from './party-search-utils.mjs';

export const noticeColumns='id,job_id,replacement_id,transfer_id,stock_transfer_id,inbound_receipt_id,delete_request_id,profit_transfer_request_id,event,title,body,details,created_at,read_at';
export const noticePageSize=30;

function searchText(text){
 return normalizeSearch(text).replace(/(\d)[,٬](?=\d)/g,'$1').replace(/٫/g,'.').replace(/#/g,'');
}

export function searchNotifications(rows,search){
 const terms=searchText(search).split(/\s+/).filter(Boolean);
 if(!terms.length)return rows;
 return rows.filter(notice=>{
  // Search only text the recipient may see. The source body of a structured
  // purchase can contain supplier and accounting data excluded from the card.
  const details=structuredNotification(notice);
  const {title,body}=details?{title:details.title,body:details.summary}:notificationPreview(notice);
  const fields=[title,body];
  for(const item of details?.items||[]){
   fields.push(item.name,item.brand,item.category,item.qty,item.minPrice,item.oldMinPrice);
   if(item.enabled===false||item.oldEnabled===false)fields.push('تلقائي');
  }
  const visible=searchText(fields.join(' '));
  return terms.every(term=>visible.includes(term));
 });
}

export async function olderNotifications(client,{userId,cursor,unreadOnly,signal}){
 const {id,created_at:date}=cursor||{};
 if(!userId||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||
    !/^[0-9T:+.Z-]+$/.test(date)||!Number.isFinite(Date.parse(date))){
  throw new Error('تعذّر تحديد آخر إشعار في القائمة.');
 }
 // Use the exact server timestamp, including fractions, and the UUID for ties.
 let query=client.from('solar_notifications').select(noticeColumns).eq('user_id',userId)
   .or(`created_at.lt."${date}",and(created_at.eq."${date}",id.lt.${id})`)
   .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(noticePageSize+1);
 if(unreadOnly)query=query.is('read_at',null);
 if(signal)query=query.abortSignal(signal);
 const {data,error}=await query;
 if(error)throw error;
 if(!Array.isArray(data))throw new Error('تعذّرت قراءة الإشعارات.');
 return {rows:data.slice(0,noticePageSize),hasMore:data.length>noticePageSize};
}
