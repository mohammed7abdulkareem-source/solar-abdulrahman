// Read an exact count (including items outside the first page) and the
// recent IDs in the same RLS snapshot. A closed bell needs no message bodies.
export async function readNotificationPage(client,owner,full,columns){
 if(!full){
  const {data,error}=await client.rpc('solar_notification_badge');
  if(!error){
   if(data?.viewer!==owner||!Array.isArray(data.rows)||!Number.isSafeInteger(data.unread)||data.unread<0){
    throw new Error('تعذر التحقق من عدد الإشعارات.');
   }
   return {rows:data.rows,unread:data.unread};
  }
  // Compatibility while an older PostgREST schema cache is being refreshed.
  if(error.code!=='PGRST202')throw error;
 }
 const [list,count]=await Promise.all([
  client.from('solar_notifications').select(full?columns:'id,read_at').eq('user_id',owner).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(30),
  client.from('solar_notifications').select('id',{count:'exact',head:true}).eq('user_id',owner).is('read_at',null)
 ]);
 if(list.error)throw list.error;
 return {rows:list.data||[],unread:count.count,countError:count.error};
}
