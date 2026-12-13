// These sections load their own scoped data and can open after profile checking.
const independentPages=new Set(['userActivity','wholesalePricing','home','salesHistory','paymentHistory','cash','cashTransfers','capital','installations','warehouse','stock','stockMovement','customerDebts','customerCreate','customers','supplierBalances','exchangeRate','operationControl','warranty','users','updates']);
export const needsCloudSnapshot=page=>!independentPages.has(page);

// Sections with their own scoped reads should never start the company-wide
// ledger in the background. Only the columns dashboard includes live figures.
const standalone=new Set(['installations','userActivity','warehouse','stock','stockMovement','paymentHistory','cashTransfers','wholesalePricing','operationControl','users','updates','warranty','exchangeRate','supplierBalances']);
export function workspaceSnapshotScope(page,mode){
 if(page==='home')return mode==='columns'?'full':'none';
 if(standalone.has(page))return 'none';
 if(page==='purchase'||page==='purchasesHub')return 'purchases';
 return 'full';
}
