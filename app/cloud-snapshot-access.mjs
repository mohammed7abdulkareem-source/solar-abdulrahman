import {canOpenPage,isAdministrator,isEngineer,isWarehouse} from './access-utils.mjs';
import {invoiceFormScope,reportScope} from './startup-pages.mjs';

export function cloudSnapshotAccess(profile,scope='full'){
 const office=!!profile?.id&&profile.active===true&&!isEngineer(profile)&&!isWarehouse(profile);
 const can=page=>office&&canOpenPage(profile,page);
 const admin=office&&isAdministrator(profile);
 const purchases=can('purchase');
 const supplierDirectory=can('suppliers')||can('supplierStatement')||can('supplierBalances')||can('supplierPayment')||admin;
 if(scope==='purchases'){
  const purchaseKinds=purchases?['purchase']:[];
  return {
   catalog:purchases?'inventory':null,suppliers:purchases,purchaseSupplierLookupOnly:purchases&&!supplierDirectory,
   transactions:purchases,transactionKinds:purchaseKinds,items:purchases,itemKinds:purchaseKinds,receiptContacts:purchases,
   brands:false,staff:false,customers:false,cashEntries:false,cashBalances:false,fxHistory:false
  };
 }
 const kinds=[];
 if(can('sale'))kinds.push('sale');
 if(can('system'))kinds.push('system');
 if(purchases)kinds.push('purchase');
 // Payment editors use the original cashbox owner to verify that an editable row belongs to the caller.
 if(can('customerPayment'))kinds.push('customer_payment');
 if(can('systemPayment'))kinds.push('system_payment');
 if(can('supplierPayment'))kinds.push('supplier_payment');
 const invoiceKinds=kinds.filter(kind=>['sale','system','purchase'].includes(kind));
 // The account, history, stock-movement and cash workspaces have their own protected reads.
 const inventory=['products','stock','sale','purchase','system'].some(can);
 const full={
  catalog:inventory?'inventory':can('tahseel')?'quote':null,
  brands:can('products')||can('brands'),
  customers:can('sale')||can('system')||can('customers')||can('customerDebts'),
  suppliers:purchases||can('suppliers')||can('supplierStatement')||can('supplierPayment')||admin,
  purchaseSupplierLookupOnly:purchases&&!supplierDirectory,
  staff:admin||can('system'),
  transactions:admin||kinds.length>0,transactionKinds:admin?null:kinds,
  items:admin||invoiceKinds.length>0,itemKinds:admin?null:invoiceKinds,
  receiptContacts:admin||invoiceKinds.length>0,
  cashBalances:can('cash'),cashEntries:admin,fxHistory:admin
 };
 if(scope==='full')return full;
 // Start with no shared reads. A reduced scope can only narrow the authority
 // granted by the current profile. An unknown scope must never load the ledger.
 const empty={
  catalog:null,brands:false,staff:false,customers:false,suppliers:false,purchaseSupplierLookupOnly:false,
  transactions:false,transactionKinds:[],items:false,itemKinds:[],receiptContacts:false,
  cashBalances:false,cashEntries:false,fxHistory:false
 };
 if(scope==='dashboard'){
  const transactionKinds=['sale','system','customer_payment','system_payment'].filter(kind=>admin||kinds.includes(kind));
  const showLedger=transactionKinds.length>0&&(can('salesHistory')||can('customerDebts'));
  const personalKinds=invoiceKinds.filter(kind=>kind!=='purchase');
  return {...empty,customers:full.customers&&can('customerDebts'),catalog:can('stock')?full.catalog:null,
   receiptContacts:!admin&&showLedger&&personalKinds.length>0,itemKinds:personalKinds,
   transactions:showLedger,transactionKinds:showLedger?transactionKinds:[],cashBalances:full.cashBalances};
 }
 if(scope==='paymentSuppliers')return {...empty,suppliers:can('supplierPayment')};
 if(scope==='supplierAccounts'&&supplierDirectory){
  const allowed=['purchase','supplier_payment'].filter(kind=>admin||kinds.includes(kind));
  return {...empty,suppliers:true,catalog:purchases?'inventory':null,
   transactions:allowed.length>0,transactionKinds:allowed,items:purchases,
   itemKinds:purchases?['purchase']:[],receiptContacts:allowed.length>0};
 }
 if(scope==='brands')return {...empty,brands:can('brands')};
 if(scope==='customerReport')return {...empty,staff:admin};
 if(scope==='newCustomer')return {...empty,staff:admin,customers:full.customers};
 // Forms already read the selected warehouse, including prices and quantities.
 // Load archived receipts separately when the user expands the history.
 if(scope==='purchaseForm')return {...empty,suppliers:purchases,purchaseSupplierLookupOnly:purchases&&!supplierDirectory};
 if(scope==='saleForm')return {...empty,customers:can('sale')};
 if(scope==='systemForm')return {...empty,customers:can('system'),staff:can('system')};
 if(scope==='directory'){
  return {...empty,catalog:full.catalog,customers:full.customers,staff:full.staff};
 }
 if(scope==='catalog'&&full.brands){
  return {...empty,brands:true,catalog:can('products')?'inventory':null};
 }
 if(scope==='quote'&&can('tahseel'))return {...empty,catalog:full.catalog};
 if(scope==='finance')return {...empty,staff:full.staff};
 if(scope==='profit')return empty;
 if(scope==='wholesale'&&can('sale')){
  const saleKinds=['sale'];
  return {...empty,catalog:full.catalog,customers:full.customers,
   transactions:true,transactionKinds:saleKinds,items:true,itemKinds:saleKinds,receiptContacts:true};
 }
 return empty;
}

// A cash entry can invalidate a profit or capital report without that page
// having to download all cash entries. Keep the existing scoped subscriptions.
export function workspaceChangeTables(profile,scope){
 if(scope==='none')return [];
 if(scope==='customerReport'||scope==='newCustomer')return canOpenPage(profile,'customers')?['customers','transactions']:[];
 const access=cloudSnapshotAccess(profile,reportScope(scope)?'full':scope);
 // A sale or a payment changes the balances in the protected customer
 // directory. Invalidate those reads without retrieving the ledger itself.
 const form=invoiceFormScope(scope)&&(access.customers||access.suppliers);
 const watchTx=access.transactions||form||(scope==='directory'&&cloudSnapshotAccess(profile).transactions);
 return [
  ...(watchTx?['transactions','transaction_items']:[]),
  ...(access.catalog==='inventory'||form?['products']:[]),
  ...(access.brands||access.catalog==='inventory'&&scope!=='purchases'&&canOpenPage(profile,'brands')?['brands']:[]),
  ...(access.customers?['customers']:[]),...(access.suppliers?['suppliers']:[]),
  ...(access.cashBalances?['solar_cash_entries']:[])
 ];
}
