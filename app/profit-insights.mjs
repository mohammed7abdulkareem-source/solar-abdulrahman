// Money in posted receipt profits has two decimals. Keep the two legs of
// each margin in hundredths until grouped, including credits and losses.
const units=value=>Math.round(value*100);
const isMoney=value=>Number.isFinite(value)&&Number.isSafeInteger(units(value));
// Settlement checkpoints may retain fractions of a fils. Compare totals only
// after adding raw signed entries, allowing for floating point accumulation.
export const sameProfitAmount=(a,b)=>isMoney(a)&&isMoney(b)&&Math.abs(a-b)<0.005;
const isSale=row=>row.kind==='system'||row.kind==='sale';
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export const isExternalReset=row=>row?.kind==='external_adjustment'&&row.adjustment?.after===0;

export function externalResetCaption(reset){
 return reset?.after===0&&Number.isFinite(Date.parse(reset.at))
  ?'آخر تسوية خارجية · '+clock.format(new Date(reset.at)).replace(',',''):'';
}

// A reset covers the account as a whole. Historical receipts keep their
// original ledger amounts, even if the selected period predates the reset.
export const resetLedgerNote='تُسجّل التسوية الخارجية على رصيد المستخدم كاملًا. تُعرض حركات الفواتير للتوثيق، ويُعتمد الرصيد الحالي للتصفية.';
export const settlementFilterNote='تُحتسب التسوية الخارجية على حساب المستخدم كاملًا، من دون تقسيمها بين الجملة والمنظومات.';
export const companySettlementNote='تصفير رصيد المستخدم يسوّي أرباحه خارج البرنامج ويحافظ على ربح الشركة المسجّل. لا يترتّب عليه صرف من القاصة.';

export function periodSettlementLines(period){
 return [
  ...(period.externalCount>0?[
   ['المسوّى داخل البرنامج',period.internalSettled,'internal'],
   ['المسوّى خارجيًا',period.externalSettled,'external']
  ]:[]),
  ['إجمالي المسوّى',period.settled,'settled'],
  ...(period.adjustments?[['تعديلات الرصيد الأخرى',period.adjustments,'adjustments']]:[]),
  ['صافي أثر حركات الفترة',period.available,'available']
 ];
}

export function cycleCaption(cycle){
 if(!cycle||cycle.kind==='beginning')return 'منذ البداية · لا توجد تصفية سابقة';
 const label=cycle.kind==='reset'?'تسوية خارجية بتصفير الرصيد':'آخر تصفية معتمدة';
 return label+' · '+clock.format(new Date(cycle.at)).replace(',','');
}

export function validProfitCycle(cycle,period,rows){
 if(!cycle||!['approved','reset','beginning'].includes(cycle.kind)
  ||(cycle.kind==='beginning'?cycle.at!==null:!Number.isFinite(Date.parse(cycle.at)))
  ||!['earned','carried','adjustments','available'].every(key=>isMoney(cycle[key]))
  ||!sameProfitAmount(period?.available,cycle.available)
  ||!sameProfitAmount(cycle.earned+cycle.carried+cycle.adjustments,cycle.available))return false;
 if(!rows)return true;
 const totals={earned:0,carried:0,adjustments:0};
 for(const row of rows){
  if(!Object.hasOwn(totals,row.cycleBucket)||!isMoney(row.available))return false;
  totals[row.cycleBucket]+=row.available;
 }
 return Object.keys(totals).every(key=>sameProfitAmount(totals[key],cycle[key]));
}

function figures({internal,customer,other,count}){
 const invoices=internal+customer;
 return {internal:internal/100,customer:customer/100,invoices:invoices/100,other:other/100,net:(invoices+other)/100,count};
}

export function companyProfitSplit(balance){
 if(balance?.ownerId!=='all'||!Array.isArray(balance.rows)||!isMoney(balance.period?.earned))return null;
 const owners=new Map();
 for(const row of balance.rows){
  if(row.deleted)continue;
  if(!row.ownerId||!isMoney(row.value)||['personal_distribution','external_adjustment'].includes(row.kind))return null;
  if(!owners.has(row.ownerId))owners.set(row.ownerId,{id:row.ownerId,name:row.ownerName||'مستخدم',count:0,internal:0,customer:0,other:0});
  const owner=owners.get(row.ownerId);
  if(isSale(row)){
   if(!isMoney(row.beneficiaryProfit))return null;
   owner.internal+=units(row.value)-units(row.beneficiaryProfit);
   owner.customer+=units(row.beneficiaryProfit);
   owner.count++;
  }else owner.other+=row.value;
 }
 const total={internal:0,customer:0,other:0,count:0},users=[];
 for(const owner of owners.values()){
  for(const key of Object.keys(total))total[key]+=owner[key];
  users.push({id:owner.id,name:owner.name,...figures({...owner,other:units(owner.other)})});
 }
 const summary=figures({...total,other:units(total.other)});
 if(units(summary.net)!==units(balance.period.earned))return null;
 return {...summary,users:users.sort((a,b)=>b.net-a.net||a.name.localeCompare(b.name,'ar'))};
}

export function profitCycleLines(rows){
 const totals={sale:0,system:0,external_profit:0,fx_gain:0,expenses:0};
 for(const row of rows){
  if(row.cycleBucket!=='earned')continue;
  const key=Object.hasOwn(totals,row.kind)?row.kind:'expenses';
  totals[key]+=row.available;
 }
 return [
  ['ربح الجملة',totals.sale],['ربح المنظومات المغلقة',totals.system],
  ['مصاريف التشغيل',totals.expenses],['الأرباح الخارجية',totals.external_profit],['فرق الصرف',totals.fx_gain]
 ].filter(([,value],index)=>index<2||value!==0);
}

// A company-wide row holds company profit in value. A user row holds
// beneficiary profit there. Only an administrator receives both figures.
// A missing comparison on a personal statement must never imply a zero spread.
export function invoiceMargins(balance,row){
 if(!isSale(row)||row.deleted||!isMoney(row.value))return null;
 const companyScope=balance.ownerId==='all';
 const customer=companyScope?row.beneficiaryProfit:row.value;
 if(!isMoney(customer))return null;
 const company=row.receiptRestricted?null:companyScope?row.value:balance.comparison?
  (row.companyReceiptProfit??(row.personalMaterialCost==null?row.value:null)):null;
 return {customer,company:isMoney(company)?company:null,
  internal:isMoney(company)?(units(company)-units(customer))/100:null};
}

export function profitChannels(balance){
 if(!Array.isArray(balance?.rows))return [];
 const groups=[
  {kind:'sale',label:'بيع الجملة'},
  {kind:'system',label:'المنظومات المغلقة'}
 ].filter(({kind})=>!balance.type||balance.type==='all'||balance.type===kind)
  .map(group=>({...group,count:0,customer:0,company:balance.ownerId==='all'||balance.comparison?0:null}));
 for(const row of balance.rows){
  const group=groups.find(entry=>entry.kind===row.kind);
  if(!group||row.deleted)continue;
  const margins=invoiceMargins(balance,row);
  if(!margins)return [];
  group.count++;
  group.customer+=units(margins.customer);
  if(group.company!==null)group.company=margins.company===null?null:group.company+units(margins.company);
 }
 return groups.map(({customer,company,...group})=>({...group,customer:customer/100,
  company:company===null?null:company/100,internal:company===null?null:(company-customer)/100}));
}

export const priceBasisNote='تُعتمد الأسعار المثبّتة في كل فاتورة. في الفواتير الجديدة، يُطبّق سعر الجملة حسب قائمة المستخدم «جملة الجملة» أو «الجملة» وسعر المفرد على المنظومات للمستخدمين المشمولين بالتسعير. عند غياب السعر أو تعطيله تُعتمد كلفة المادة وقت البيع.';
