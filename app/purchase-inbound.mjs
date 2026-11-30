export function isPrimaryReceiptWarehouse(inventory){
 const warehouse=inventory.warehouses.find(row=>String(row.id)===String(inventory.warehouseId));
 return warehouse?.primary===true;
}

export function purchaseInboundText(receipt){
 if(!receipt)return '';
 const responsible=receipt.responsibleName||'';
 switch(receipt.status){
  case 'pending':
   return 'بانتظار تأكيد الاستلام من '+(receipt.managerName||responsible||'مسؤول المخزن الرئيسي');
  case 'direct':
   return 'دخول مباشر'+(responsible||receipt.issuerName?' · مسؤولية '+(responsible||receipt.issuerName):'');
  case 'accepted':
   return 'تم استلام المواد'+(responsible?' · استلمها '+responsible:'');
  case 'cancelled':
   return 'أُلغي طلب استلام المواد';
  case 'draft_pending':
   return 'عند الحفظ يُرسل الوصل إلى مسؤول المخزن الرئيسي لتأكيد الاستلام';
  case 'draft_direct':
   return 'دخول مباشر عند الحفظ'+(receipt.issuerName?' · مسؤولية '+receipt.issuerName:'');
  case 'loading':return 'جاري التحقق من حالة الاستلام';
  case 'unavailable':return 'تعذّر التحقق من حالة استلام المخزن';
  default:return '';
 }
}

export function savedInvoiceMessage(result){
 const status=purchaseInboundText(result.inboundReceipt);
 return 'تم حفظ الفاتورة #'+result.receiptNo+(status?'\n'+status:'');
}
