import {companyMovementTotals} from './company-profit-figures.mjs';
import {companyProfitSplit} from './profit-insights.mjs';

const dinar=new Intl.NumberFormat('en-US',{maximumFractionDigits:0});
const percent=new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
export const wholeDinar=value=>Number.isFinite(value)?dinar.format(Math.abs(value)<.5?0:value):'—';
export const percentText=value=>Number.isFinite(value)?percent.format(Math.abs(value)<.005?0:value)+'%':'—';
export const cents=value=>Math.sign(value)*Math.round((Math.abs(value)+Number.EPSILON)*100);
// Movement and material amounts may retain more precision than a posted
// profit. Aggregate them before applying the reporting precision.
export const moneySum=(rows,get)=>cents(rows.reduce((sum,row)=>sum+get(row),0))/100;
export const paymentAmount=row=>cents(row.employee+row.supplier+row.withdrawn)/100;
export function paymentSummary(events){
 if(!Array.isArray(events))return null;
 const employee=moneySum(events,r=>r.employee),supplier=moneySum(events,r=>r.supplier),withdrawn=moneySum(events,r=>r.withdrawn);
 return {employee,supplier,withdrawn,total:paymentAmount({employee,supplier,withdrawn}),count:events.length};
}
export const financialEvent=row=>!row.deleted&&!['personal_distribution','external_adjustment'].includes(row.kind);
export const isInvoice=row=>['sale','system'].includes(row.kind);
export const isOperating=row=>financialEvent(row)&&!isInvoice(row)&&!['fx_gain','external_profit'].includes(row.kind);

// Time filters change activity. Only the ledger's all-time balance is spendable.
// A beneficiary and the company can have different cost bases for the same sale.
export function profitDashboard(balance,rows){
 if(!balance)return null;
 const company=balance.ownerId==='all',split=company?companyProfitSplit(balance):null;
 const {expenses:operating,fx,externalProfit}=companyMovementTotals(balance.rows.filter(financialEvent));
 const complete=rows.every(row=>!row.incomplete&&row.charges);
 const sales=complete?moneySum(rows,r=>r.sales):null;
 const materials=complete?moneySum(rows,r=>r.charges.materials):null;
 const invoiceExpenses=complete?moneySum(rows,r=>r.charges.invoiceExpenses):null;
 const installation=complete?moneySum(rows,r=>r.charges.installation):null;
 const customerExpenses=complete?moneySum(rows,r=>r.charges.customerExpenses):null;
 const expenses=complete?moneySum([invoiceExpenses,installation,operating],v=>v):null;
 const invoices=moneySum(rows,r=>r.earned);
 const customer=company?split?.customer??null:invoices;
 const internal=company?split?.internal??null:balance.comparison?
  (cents(balance.comparison.companyEarned)-cents(balance.comparison.personalEarned))/100:null;
 const combined=internal!=null&&customer!=null?(cents(internal)+cents(customer))/100:null;
 const net=balance.period.earned;
 const paid=paymentSummary(balance.dashboard?.events);
 const other=moneySum([fx,externalProfit,-operating],v=>v);
 const reconciliation=complete?moneySum([net,-sales,materials,expenses,-fx,-externalProfit],v=>v):null;
 return {company,complete,count:rows.length,sales,materials,invoiceExpenses,installation,customerExpenses,operating,expenses,
  invoices,customer,internal,combined,net,other,fx,externalProfit,reconciliation,split,
  margin:sales>0?net*100/sales:null,paid,distributed:paid?.total??null,remaining:balance.remaining};
}

export function balanceBreakdown(balance){
 const lifetime=balance.dashboard?.lifetime;
 if(!lifetime)return null;
 const totalPaid=paymentAmount(lifetime);
 const correction=moneySum([balance.remaining,-lifetime.earned,-lifetime.adjustments,totalPaid],v=>v);
 return {...lifetime,totalPaid,remaining:balance.remaining,correction};
}

export const metricNames={
 sales:'إجمالي المبيعات',materials:'كلفة المواد',expenses:'المصاريف',net:'صافي الربح',
 margin:'نسبة الربح',distributed:'الأرباح الموزّعة',remaining:'الرصيد المتبقي',
 internal:'ضمن الشركة',customer:'ضمن الزبون',combined:'ربح الفواتير',operating:'مصاريف التشغيل',
 invoiceExpenses:'مصاريف الفواتير',installation:'مصاريف التنصيب',customerExpenses:'مصاريف على الزبون',
 fx:'فرق الصرف المحقّق',externalProfit:'الأرباح الخارجية',other:'صافي الحركات الأخرى'
};
export const metricTitle=(key,company)=>key==='materials'&&!company?'قيمة المواد المقرّرة':metricNames[key];
export function receiptMetric(row,metric){
 if(['internal','customer','combined'].includes(metric))return row.margins?.[metric==='combined'?'company':metric];
 if(metric==='sales')return row.sales;
 if(metric==='expenses')return row.charges?row.charges.invoiceExpenses+row.charges.installation:null;
 if(['invoiceExpenses','materials','installation','customerExpenses'].includes(metric))return row.charges?.[metric];
 return row.earned;
}
