import {supabase} from './supabase';
export async function customerDirectory(signal){
 const request=supabase.rpc('solar_customer_directory');
 const {data,error}=await (signal?request.abortSignal(signal):request);
 if(error)throw error;
 if(!Array.isArray(data)||data.some(c=>!c?.id||typeof c.name!=='string'||c.balance==null||!Number.isFinite(Number(c.balance))))throw Error('directory');
 return data;
}
export async function customerRecord(id){const {data,error}=await supabase.rpc('solar_customer_get',{customer_id:Number(id)});if(error)throw error;return data;}
export async function customerTransferOptions(customerId){
 const [record,targets,candidates]=await Promise.all([
  customerRecord(customerId),
  supabase.rpc('solar_customer_transfer_targets'),
  supabase.rpc('solar_customer_transfer_receipts',{customer_id:Number(customerId)})
 ]);
 if(targets.error)throw targets.error;
 if(candidates.error)throw candidates.error;
 const {receiptToken,receipts}=candidates.data||{};
 if(String(record?.id)!==String(customerId)||!record.token||record.balance==null||!Number.isFinite(Number(record.balance))||
    !Array.isArray(targets.data)||!receiptToken||!Array.isArray(receipts))throw new Error('تعذّر تحميل بيانات التحويل. أعد المحاولة.');
 return {record,owners:targets.data,receiptToken,receipts};
}
export async function checkCustomer(name,phone,id){const {data,error}=await supabase.rpc('solar_customer_check',{customer_name:name,phone,exclude_id:id??null});if(error)throw error;return data;}
export async function saveCustomer(attempt,action,payload){
 const signature=JSON.stringify({action,payload});
 if(attempt.current&&attempt.current.signature!==signature)throw new Error('توجد محاولة حفظ لم يتأكد ردّها. أعد تأكيد الحفظ بنفس البيانات أولاً.');
 if(!attempt.current)attempt.current={signature,requestId:crypto.randomUUID()};
 const {data,error}=await supabase.rpc('solar_customer_save',{action,payload,request_id:attempt.current.requestId});
 if(error){if(error.code)attempt.current=null;throw error;}
 attempt.current=null;return data;
}
