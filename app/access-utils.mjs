import {salesRole,isPriceViewer,hasConflictingSalesRoles} from './sales-roles.mjs';
import {canReadPaymentKind,paymentKinds} from './record-browser-utils.mjs';
export const cashOwner = row => row.cashboxUserId || row.createdBy || null;
export const isWarehouse = profile => profile?.user_type === 'warehouse';
export const isEngineer = profile => profile?.user_type === 'installer';
export const isAdministrator = profile => !!profile?.active && !!profile?.is_admin && !isEngineer(profile) && !isWarehouse(profile);
export function representativeCustomerType(profile){
  if(!profile?.active || profile.is_admin || isWarehouse(profile) || isEngineer(profile))return null;
  if(profile.permissions?.wholesaleRep===true)return 'wholesale';
  return profile.permissions?.retailRep===true?'system':null;
}
export function cashRowsFor(rows, userId, all = false) {
  return rows.filter(row => row.cash && row.cashCurrency!=='USD' && (all || (!!userId && cashOwner(row) === userId)));
}
export function cashBalance(rows, userId, all = false) {
  return cashRowsFor(rows,userId,all).reduce((sum,row) =>
    sum + (row.cashDelta!==undefined ? Number(row.cashDelta) : (['purchase','supplier_payment','cash_expense','profit_distribution'].includes(row.kind) ? -1 : 1) * Number(row.total || 0)),0);
}
export function canOpenPage(profile, page) {
  if (!profile?.active) return false;
  if (page === 'home') return true;
  if (isEngineer(profile)) return page === 'installations' ||
    (page === 'stock' && profile.permissions?.stockViewConfigured===true && profile.permissions.stock===true);
  if (isWarehouse(profile)) return ['warehouse','stock','stockMovement','replacements'].includes(page);
  if (page==='replacements') return canOpenPage(profile,'sale')||canOpenPage(profile,'system');
  if (isAdministrator(profile)) return true;
  const permissions=profile.permissions||{};
  const has=key=>permissions[key]===true;
  // A system sale normally enables additional workflows implicitly.
  // Fixed roles opt in to their pages explicitly, even with a stale grant.
  const role=salesRole(profile);
  if(role){
    if(hasConflictingSalesRoles(profile))return false;
    if(page==='stock')return has('stock');
    if(isPriceViewer(profile))return false;
    if(page==='customerCreate'||page==='customers')return has('customerCreate');
    if(page==='sale')return role!=='retailRep'&&has('sale');
    if(page==='system'||page==='installations')return role!=='wholesaleRep'&&has('system');
    return page==='salesHistory'&&has(page);
  }
  const quoteAccess=permissions.tahseel===undefined?has('system'):has('tahseel');
  if (['users','userActivity','updates','operationControl'].includes(page)) return false;
  if (page==='exchangeRate') return has('exchangeRate')||has('exchangeRateEdit');
  if (page==='warranty') return permissions.warranty===undefined?quoteAccess||has('sale')||has('system'):has('warranty');
  if (page==='salesHistory') return permissions.salesHistory===undefined?has('sale')||has('system'):has('salesHistory');
  if (page==='deletionRequests') return has('deletionRequests');
  if (page==='wholesalePricing') return has('wholesalePricingManage');
  if (page==='cash') return ['cash','cashDeposit','cashExpense','cashExchange','cashExternalProfit','cashTransferSend','financeReceive'].some(has);
  if (page==='purchasesHub') return has('purchase');
  if (page==='profit') return has('profit')||has('profitSettlement');
  if (page==='customerCreate'||page==='customers') return has('customerCreate')||has('customers');
  if (page==='tahseel') return quoteAccess;
  if (page==='cashTransfers') return has('cashTransferSend')||has('financeReceive');
  if (page==='installations') return has('installations')||has('system');
  if (page==='paymentHistory') return paymentKinds.some(([kind])=>canReadPaymentKind(profile,kind));
  return has(page);
}
// Visibility follows the supplier record through renames and across user accounts.
export function canAccessSupplier(profile,record) {
  return !!profile?.active && !isWarehouse(profile) && !isEngineer(profile) && !salesRole(profile) && !!record &&
    (isAdministrator(profile) || !(record.admin_only === true || record.adminOnly === true));
}
export const canRequestReceiptDeletion = (profile,kind,record={}) => canOpenPage(profile,'deletionRequests') &&
  (kind!=='supplier_payment' || (canOpenPage(profile,'supplierPayment') && canAccessSupplier(profile,record)));
export function canDeleteSale(profile,ownerId,kind,receipt){
  if(isAdministrator(profile))return true;
  if(!ownerId||profile?.id!==ownerId)return false;
  if(!kind)return !salesRole(profile)&&(canOpenPage(profile,'sale')||canOpenPage(profile,'system'));
  if(!['sale','system'].includes(kind)||!canOpenPage(profile,kind))return false;
  if(!receipt)return !salesRole(profile);
  if(receipt.canDelete===false||receipt.assignedReceipt)return false;
  if((receipt.created_by??receipt.createdBy??ownerId)!==ownerId||(receipt.kind??kind)!==kind)return false;
  if(canOpenPage(profile,'deletionRequests'))return true;
  // Fixed roles only receive a per-receipt action. Check the live warehouse
  // status too, in case preparation occurred after the archive loaded.
  return (!receipt.operationalOwnerId||receipt.operationalOwnerId===profile.id)
    &&(receipt.warehouseStatus??receipt.warehouse_status)==='pending'
    &&Number(receipt.warehouseRevision??receipt.warehouse_revision??0)===0
    &&!(receipt.warehousePreparedAt||receipt.warehouse_prepared_at||receipt.warehouse_prepared_by)
    &&!(receipt.profitSettlementId||receipt.profit_settlement_id||receipt.profitSupplierSettlementId||receipt.profit_supplier_settlement_id)
    &&(kind!=='system'||(receipt.installationStatus??receipt.installation_status)==='pending'&&Number(receipt.installationExpenses??receipt.installation_expenses??0)===0);
}
export function canDeletePurchase(profile,receipt) {
  return canOpenPage(profile,'purchase') && receipt?.kind==='purchase' && canAccessSupplier(profile,receipt);
}
export const canSeeCash = profile => !isEngineer(profile) && canOpenPage(profile,'cash');

export const canManageQuotes = profile => canOpenPage(profile,'tahseel') && (isAdministrator(profile) || profile.permissions?.tahseelFull === true);

export const canManageQuoteDefaults = profile => canManageQuotes(profile) && (isAdministrator(profile) || profile.permissions?.tahseelDefaults === true);

export const canManageWholesalePricing = profile => canOpenPage(profile,'wholesalePricing');
