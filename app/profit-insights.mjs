// Money in posted receipt profits has two decimals. Keep the two legs of
// each margin in hundredths until grouped, including credits and losses.
const units=value=>Math.round(value*100);
const isMoney=value=>Number.isFinite(value)&&Number.isSafeInteger(units(value));
const isSale=row=>row.kind==='system'||row.kind==='sale';
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});

export function cycleCaption(cycle){
 if(!cycle||cycle.kind==='beginning')return 'منذ البداية · لا توجد تصفية سابقة';
 const label=cycle.kind==='reset'?'آخر تصفير للرصيد':'آخر تصفية معتمدة';
 return label+' · '+clock.format(new Date(cycle.at)).replace(',','');
}

export function validProfitCycle(cycle,period,rows){
 if(!cycle||!['approved','reset','beginning'].includes(cycle.kind)
  ||(cycle.kind==='beginning'?cycle.at!==null:!Number.isFinite(Date.parse(cycle.at)))
  ||!['earned','carried','adjustments','available'].every(key=>isMoney(cycle[key]))
  ||!isMoney(period?.available)||units(period.available)!==units(cycle.available)
  ||units(cycle.earned)+units(cycle.carried)+units(cycle.adjustments)!==units(cycle.available))return false;
 if(!rows)return true;
 const totals={earned:0,carried:0,adjustments:0};
 for(const row of rows){
  if(!Object.hasOwn(totals,row.cycleBucket)||!isMoney(row.available))return false;
  totals[row.cycleBucket]+=row.available;
 }
 return Object.keys(totals).every(key=>units(totals[key])===units(cycle[key]));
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
