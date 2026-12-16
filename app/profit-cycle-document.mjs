import {cycleCaption,priceBasisNote,profitCycleLines,validProfitCycle} from './profit-insights.mjs';
import {dateKey,escapeHtml as e,money} from './supplier-utils.mjs';

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const labels={sale:'بيع جملة',system:'منظومة مغلقة',external_profit:'ربح خارجي',fx_gain:'فرق صرف',
 external_adjustment:'تعديل الرصيد',personal_distribution:'توزيع أرباح',handover_expense:'مصروف تسليم القاصة'};

function amount(value,signed=false){
 const formatted=(signed&&value>0?'+':'')+money(value);
 return '<bdi dir="ltr" class="reportNumber'+(formatted.length>13?' reportNumberLong':'')+'">'+formatted+'</bdi>';
}
function metric(label,value){
 return '<div class="reportMetric"><span>'+label+'</span><strong>'+amount(value)+' د.ع</strong></div>';
}
function table(columns,rows,empty){
 return '<table data-pdf-paginate><colgroup>'+columns.map(([width])=>'<col style="width:'+width+'%">').join('')+
  '</colgroup><thead><tr>'+columns.map(([,title])=>'<th>'+title+'</th>').join('')+'</tr></thead><tbody>'+
  (rows.length?rows.map(cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join(''):
   '<tr><td class="reportEmpty" colspan="'+columns.length+'">'+empty+'</td></tr>')+'</tbody></table>';
}
function movement(row){
 const restricted=row.receiptRestricted;
 const time=new Date(row.date);
 const name=restricted?'أثر حسابي':labels[row.kind]||'مصروف';
 const receipt=!restricted&&row.receiptNo!=null?' · وصل <bdi dir="ltr">#'+e(row.receiptNo)+'</bdi>':'';
 const description=!restricted&&row.label&&row.label!==name?'<br><small>'+e(row.label)+'</small>':'';
 return ['<bdi dir="ltr">'+dateKey(time)+'</bdi><br><small dir="ltr">'+clock.format(time)+'</small>',
  '<b>'+name+'</b>'+receipt+(row.deleted?' · ملغاة':'')+description,
  '<strong>'+amount(row.available,true)+'</strong>'];
}

// The ledger has already applied receipt permissions, personal prices and settlement checkpoints.
export function profitCycleDocument({balance,ownerName}){
 const cycle=balance?.cycle;
 if(!balance?.ownerId||balance.ownerId==='all'||balance.from||balance.type!=='all'||!Array.isArray(balance.rows)
  ||balance.rows.some(row=>row.ownerId!==balance.ownerId)||!validProfitCycle(cycle,balance.period,balance.rows))return '';
 const movements=balance.rows.filter(row=>row.cycleBucket!=='carried');
 const through=cycle.through?' · نهاية فترة التصفية <bdi>'+e(cycle.through)+'</bdi>':'';
 const heading=cycle.kind==='beginning'?'صافي الربح منذ البداية':cycle.kind==='reset'?'صافي الربح منذ آخر تصفير':'صافي الربح منذ آخر تصفية';
 return '<div class="meta"><div>المستخدم <b>'+e(ownerName)+'</b></div><div>حتى <bdi>'+e(balance.to)+'</bdi> · بتوقيت بغداد</div></div>'+
  '<div class="reportCurrentBalance"><strong>'+heading+' &nbsp; '+amount(cycle.earned)+' د.ع</strong>'+
  '<p>'+e(cycleCaption(cycle))+through+'</p></div>'+
  '<div class="reportSummary">'+metric('المرحّل من الحركات السابقة',cycle.carried)+metric('التعديلات والتوزيعات',cycle.adjustments)+metric('المتبقي للتصفية',cycle.available)+'</div>'+
  '<p class="notes">المتبقي للتصفية يساوي صافي الربح مضافًا إليه المرحّل وأثر التعديلات والتوزيعات. تظهر المبالغ المخصومة بإشارة سالبة.</p>'+
  '<h3 class="reportSectionTitle">بنود صافي الربح</h3><p class="notes">'+priceBasisNote+'</p>'+
  '<div class="reportSummary">'+profitCycleLines(movements).map(([label,value])=>metric(label,value)).join('')+'</div>'+
  '<h3 class="reportSectionTitle">حركات الربح والتعديلات · بالدينار العراقي</h3>'+
  table([[21,'التاريخ والوقت'],[53,'الحركة والبيان'],[26,'الأثر على المتبقي']],movements.map(movement),'لا توجد حركات خلال هذه الفترة.');
}

export function profitCyclesDocument({users,to}){
 if(!Array.isArray(users)||users.some(user=>!validProfitCycle(user.cycle,user.period)))return '';
 const sum=key=>users.reduce((total,user)=>total+Math.round(user.cycle[key]*100),0)/100;
 const rows=users.map(({name,cycle})=>['<b>'+e(name)+'</b><br><small>'+e(cycleCaption(cycle))+'</small>',
  amount(cycle.earned),amount(cycle.carried),amount(cycle.adjustments),'<strong>'+amount(cycle.available)+'</strong>']);
 return '<div class="meta"><div>حتى <bdi>'+e(to)+'</bdi> · بتوقيت بغداد</div><div>عدد المستخدمين <b>'+users.length+'</b></div></div>'+
  '<div class="reportSummary">'+metric('مجموع صافي الأرباح',sum('earned'))+metric('المرحّل والتعديلات والتوزيعات',sum('carried')+sum('adjustments'))+metric('مجموع المتبقي للتصفية',sum('available'))+'</div>'+
  '<p class="notes">تبدأ فترة كل مستخدم من آخر تصفية معتمدة أو تصفير لرصيده، أيّهما أحدث. إذا لم تسبق له تصفية أو تصفير، يبدأ الحساب من أول حركة.</p>'+
  '<h3 class="reportSectionTitle">أرباح المستخدمين · بالدينار العراقي</h3>'+
  table([[28,'المستخدم وبداية الحساب'],[18,'صافي الربح'],[18,'المرحّل'],[18,'التعديلات والتوزيعات'],[18,'المتبقي للتصفية']],rows,'لا يوجد مستخدمون في هذا الكشف.');
}
