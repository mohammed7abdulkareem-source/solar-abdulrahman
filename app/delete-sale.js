import {requestReceiptDeletion} from './receipt-deletion.mjs';

export async function deleteSale(id,profile){
 try{
  const result=await requestReceiptDeletion(id,undefined,profile);
  return result?{...result,pending:!result.direct&&result.status!=='deleted'}:false;
 }catch(error){
  if(error.code==='42501'&&error.message==='Not permitted'){
   throw Object.assign(new Error('لم يعد الوصل متاحًا للحذف. راجع حالة التجهيز وصلاحية الحساب.'),{code:error.code});
  }
  throw error;
 }
}
