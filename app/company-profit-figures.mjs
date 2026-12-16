import {saleExpensesOnCustomer} from './currency-utils.mjs';

// Use the historical invoice or its beneficiary's saved material amount.
// Customer-billed charges sit outside merchandise sales and profit.
export function invoiceCharges(invoice, materialBasis=null){
 const system=invoice.kind==='system';
 const materials=Number(materialBasis??((system||invoice.fxPricing)&&invoice.cost!=null
  ?invoice.cost:(invoice.items||[]).reduce((sum,item)=>sum+Number(item.qty||0)*Number(item.cost||0),0)));
 const billed=!system&&saleExpensesOnCustomer(invoice);
 const expense=Number(invoice.expenses||0);
 const invoiceExpenses=billed?0:expense,customerExpenses=billed?expense:0;
 const installation=system?Number(invoice.installationExpenses||0):0;
 return {materials,invoiceExpenses,customerExpenses,installation,cost:materials+invoiceExpenses+installation};
}

export function companyInvoiceCost(invoice,materialBasis=null){
 return invoiceCharges(invoice,materialBasis).cost;
}

export function companyMovementTotals(rows){
 let expenses=0,fx=0,externalProfit=0;
 for(const row of rows){
  const amount=Number(row.value);
  if(row.kind==='external_profit')externalProfit+=amount;
  else if(row.kind==='fx_gain')fx+=amount;
  else if(!['sale','system','external_adjustment','personal_distribution'].includes(row.kind))expenses-=amount;
 }
 return {expenses,fx,externalProfit};
}
