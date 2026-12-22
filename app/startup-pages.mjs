// These sections have their own protected reads. Never block them on a
// company-wide ledger that won't be used in the workspace.
const standalone=new Set(['replacements','installations','userActivity','warehouse','stock','stockMovement','paymentHistory','customerPayment','systemPayment','deletionRequests','cashTransfers','wholesalePricing','operationControl','users','updates','warranty','exchangeRate','supplierBalances']);
const independentPages=new Set([...standalone,'home','salesHistory','cash','capital','customerDebts','customerCreate','customers']);
export const needsCloudSnapshot=page=>!independentPages.has(page);

// Forms and archive editors share a directory. Only the wholesale editor
// embeds a sale history; system invoices do not require historical receipts.
const directoryPages=new Set(['system','salesHistory','customerStatement','customers','customerCreate','customerDebts']);
export function workspaceSnapshotScope(page,mode){
 if(page==='home')return mode==='columns'?'full':'none';
 if(standalone.has(page))return 'none';
 if(page==='purchase'||page==='purchasesHub')return 'purchases';
 if(directoryPages.has(page))return 'directory';
 if(page==='sale')return 'wholesale';
 if(page==='profit')return 'profit';
 if(page==='products'||page==='brands')return 'catalog';
 if(page==='tahseel')return 'quote';
 if(page==='cash'||page==='capital')return 'finance';
 return 'full';
}
