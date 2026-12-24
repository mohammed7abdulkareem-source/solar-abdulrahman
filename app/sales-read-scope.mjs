import {isAdministrator,canOpenPage} from './access-utils.mjs';

export const salesReadAllowed=profile=>!!profile?.id&&canOpenPage(profile,'salesHistory');

export function allowedSaleHistoryKinds(profile){
 if(!salesReadAllowed(profile))return [];
 const kinds=['sale','system'];
 const granted=kinds.filter(kind=>canOpenPage(profile,kind));
 return granted.length?granted:kinds;
}

// A role change must discard snapshots, report HTML and editors loaded under
// the previous authorization, even when the signed-in account stays the same.
export function salesAuthorizationKey(profile){
 const permissions=Object.entries(profile?.permissions||{}).sort(([left],[right])=>left.localeCompare(right));
 return JSON.stringify([profile?.id||'',profile?.active===true,profile?.user_type||'',profile?.is_admin===true,permissions,
  // Version zero leaves existing drafts usable. Warehouse-only changes
  // must invalidate old snapshots even when the grants are identical.
  ...(Number(profile?.access_revision)>0?[String(profile.access_revision)]:[])]);
}

export function salesReadOwner(profile,selectedOwner=null){
 return isAdministrator(profile)?selectedOwner||null:profile?.id||null;
}

const scopeFailure=()=>Object.assign(new Error('تعذر تأكيد أن المبيعات تخص الحساب المحدد. أعد التحديث.'),{code:'SALES_SCOPE_MISMATCH'});

export function verifySalesResponse(data,profile,selectedOwner=null,{period=false}={}){
 const ownerId=salesReadOwner(profile,selectedOwner);
 if(!salesReadAllowed(profile)||!data||!Array.isArray(data.rows)||data.ownerId!==ownerId)throw scopeFailure();
 if(!isAdministrator(profile)&&Array.isArray(data.users)&&data.users.some(user=>user?.id!==profile.id))throw scopeFailure();
 if(period){
  if(data.scope!==(ownerId===null?'company':'own')||!data.summary||typeof data.summary!=='object')throw scopeFailure();
 }else{
  const permitted=allowedSaleHistoryKinds(profile);
  if(permitted.length===1&&data.rows.some(row=>!permitted.includes(row.kind)))throw scopeFailure();
  // Reject the whole page, including totals and document actions, instead of
  // trimming foreign records but retaining a different owner's total count.
  const matchesOwner=row=>row?.created_by===ownerId||(!isAdministrator(profile)&&row?.assignedReceipt===true&&row.operationalOwnerId===ownerId);
  if(!Number.isFinite(data.count)||data.count<0||ownerId!==null&&data.rows.some(row=>!matchesOwner(row)))throw scopeFailure();
 }
 return data;
}
