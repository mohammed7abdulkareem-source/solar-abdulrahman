// These sections have their own protected reads. Never block them on a
// company-wide ledger that won't be used in the workspace.
const standalone=new Set(['customerStatement','customerDebts','replacements','installations','userActivity','warehouse','stock','stockMovement','paymentHistory','customerPayment','systemPayment','deletionRequests','cashTransfers','wholesalePricing','operationControl','users','updates','warranty','exchangeRate','supplierBalances']);
const independentPages=new Set([...standalone,'home','salesHistory','cash','capital','profit','customerCreate','customers']);
export const needsCloudSnapshot=page=>!independentPages.has(page);

export const reportScope=scope=>scope==='finance'||scope==='capital'||scope==='profit'||scope==='customerReport'||scope==='newCustomer';
export const invoiceFormScope=scope=>['saleForm','systemForm','purchaseForm'].includes(scope);
export function workspaceSnapshotScope(page,mode,purchaseEdit=false){
 if(page==='home')return mode==='columns'?'dashboard':'none';
 if(standalone.has(page))return 'none';
 if(page==='purchasesHub'||page==='purchase'&&purchaseEdit)return 'purchases';
 if(['sale','system','purchase'].includes(page))return page+'Form';
 if(page==='salesHistory')return 'directory';
 if(page==='customers')return 'customerReport';
 if(page==='customerCreate')return 'newCustomer';
 if(page==='supplierPayment')return 'paymentSuppliers';
 if(page==='suppliers'||page==='supplierStatement')return 'supplierAccounts';
 if(page==='profit')return 'profit';
 if(page==='products')return 'catalog';
 if(page==='brands')return 'brands';
 if(page==='tahseel')return 'quote';
 if(page==='cash')return 'finance';
 if(page==='capital')return 'capital';
 return 'none';
}

// Only screens with live prices or current valuations need the exchange-rate
// watcher. Historical receipts and reports already have a posted price basis.
const livePrices=new Set(['products','sale','system','purchase','purchasesHub','suppliers','supplierPayment',
 'supplierStatement','supplierBalances','stock','stockMovement','cash','capital','wholesalePricing','tahseel',
 'exchangeRate','salesHistory']);
export function watchPageRate(page,mode){
 return page==='home'?mode==='columns':livePrices.has(page);
}
export const readsInitialRate=page=>['purchase','supplierPayment','exchangeRate'].includes(page);
