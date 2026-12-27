import {materialQuantity,sumMaterialQuantities} from './material-quantity.mjs';
import {phoneContactDocument} from './phone-contact-utils.mjs';
import {accountEffect} from './reconciliation-utils.mjs';
import {supplierEffect,money} from './supplier-utils.mjs';
import {escapeHtml as e} from './warehouse-utils.mjs';
import {personalStockPricingNote,stockBookQuantity,stockPriceSource,stockUnitPrice} from './inventory-balance-report.mjs';
import {accountAmount,capitalDinar,capitalTime} from './capital-model.mjs';

const rounded=n=>Math.round((n+Number.EPSILON)*100)/100;
const precise=n=>capitalDinar(n,true);
const metric=(label,value,unit='د.ع',format=precise)=>'<div class="reportMetric"><span>'+e(label)+'</span><strong>'+format(value)+' '+unit+'</strong></div>';
const table=(headers,rows,widths=[],nowrapFirst=true)=>'<table data-pdf-paginate>'+(widths.length?'<colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup>':'')+'<thead><tr>'+headers.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr></thead><tbody>'+(rows.length?rows.map(cells=>'<tr>'+cells.map((c,i)=>'<td'+(nowrapFirst&&i===0?' style="white-space:nowrap"':'')+'>'+c+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+headers.length+'">لا توجد بيانات</td></tr>')+'</tbody></table>';
export function capitalAccounts(tx,parties=[],supplier=false){
 const posted=new Set(tx.filter(t=>t.fxAccountEntry&&t.linkedTransaction!=null).map(t=>String(t.linkedTransaction)));
 const kinds=supplier?['purchase','supplier_payment','supplier_fx_book']:['sale','system','customer_payment','system_payment'];
 const accounts=new Map();
 for(const t of tx.filter(t=>kinds.includes(t.kind))){
  if(supplier&&!t.fxAccountEntry&&posted.has(String(t.id)))continue;
  const value=supplier?(t.fxAccountEntry?Number(t.total):supplierEffect(t)):accountEffect(t);if(!value)continue;
  const named=parties.filter(p=>p.name===t.party);
  const party=t.partyId?parties.find(p=>String(p.id)===String(t.partyId)):named.length===1?named[0]:null;
  const key=t.partyId?'id:'+t.partyId:party?'id:'+party.id:'name:'+(t.party||'غير محدد');
  const account=accounts.get(key)||{name:party?.name||t.party||'غير محدد',phone:party?.phone||'',balance:0};
  account.balance=rounded(account.balance+value);accounts.set(key,account);
 }
 const rows=[...accounts.values()].filter(r=>r.balance!==0).sort((a,b)=>b.balance-a.balance||a.name.localeCompare(b.name,'ar'));
 const net=rounded(rows.reduce((sum,r)=>sum+r.balance,0));
 return {rows,net,total:rounded(rows.reduce((sum,r)=>sum+Math.max(0,r.balance),0)),credit:rounded(rows.reduce((sum,r)=>sum+Math.max(0,-r.balance),0))};
}
export function capitalStockReport(products,personalPrices=false,statementTotal){
 const rows=products.map(p=>({...p,qty:stockBookQuantity(p)})).filter(p=>Number(p.qty)>0);
 const total=statementTotal??rows.reduce((sum,p)=>sum+Number(p.qty)*Number(p.cost??0),0);
 const title=personalPrices?'كشف المخزون بأسعار المواد':'كشف المخزون بالكلفة';
 const unitLabel=personalPrices?'سعر المادة د.ع':'كلفة الوحدة د.ع';
 const valueLabel=personalPrices?'القيمة بسعر المادة د.ع':'القيمة الدفترية د.ع';
 const quantity=materialQuantity(sumMaterialQuantities(rows.map(p=>p.qty)));
 const valueFormat=statementTotal==null?stockUnitPrice:precise;
 const items=rows.map((p,i)=>[i+1,'<strong>'+e(p.name)+'</strong><br><small>'+
  e([p.code,p.brand,p.category].filter(Boolean).join(' · '))+'</small>',
  materialQuantity(p.qty)+(p.reservedQty>0?'<br><small>محجوز '+materialQuantity(p.reservedQty)+'</small>':''),
  stockUnitPrice(p.cost)+(personalPrices&&stockPriceSource(p)?'<br><small>'+stockPriceSource(p)+'</small>':''),
  p.cost==null?'—':valueFormat(p.qty*p.cost)]);
 return {title,total,displayTotal:valueFormat(total),body:
  '<div class="reportSummary">'+metric(personalPrices?'قيمة المخزون بأسعار المواد':'قيمة المخزون الدفترية',total,'د.ع',valueFormat)+
  '<div class="reportMetric"><span>عدد الأصناف</span><strong>'+rows.length+'</strong></div>'+
  '<div class="reportMetric" aria-label="مجموع الكميات: '+quantity+'"><span>مجموع الكميات</span><strong>'+quantity+'</strong></div></div>'+
  '<p>تشمل الكمية الدفترية المحجوز للنقل. تُحسب القيمة قبل تقريب '+(personalPrices?'سعر الوحدة. '+personalStockPricingNote:'كلفة الوحدة.')+'</p>'+
  table(['ت','المادة والكود','الكمية الدفترية',unitLabel,valueLabel],items,[7,34,16,20,23])};
}

export function capitalDebtReport(accounts,supplier=false){
 const {rows,credit}=accounts;
 const separated=typeof credit==='boolean';
 const regular=supplier?'ديون الموردين علينا':'ديون العملاء لنا';
 const prepaid=supplier?'سلفنا لدى الموردين':'أرصدة العملاء الدائنة';
 const label=(separated?credit:rows.length&&rows.every(r=>r.balance<0))?prepaid:regular;
 const currency=supplier&&rows.some(r=>r.currency);
 const format=n=>'<bdi dir="ltr">'+precise(n)+'</bdi>';
 const cols=separated?[credit?(supplier?'لنا · دفتري د.ع':'للعميل · دفتري د.ع'):(supplier?'علينا · دفتري د.ع':'لنا · دفتري د.ع')]:
  [supplier?'علينا · دفتري د.ع':'لنا · دفتري د.ع',supplier?'لنا · دفتري د.ع':'للعميل · دفتري د.ع'];
 const items=rows.map((r,i)=>[
  i+1,'<strong>'+e(r.name)+'</strong>'+(r.phone?'<br>'+phoneContactDocument(r.phone):''),
  ...(currency?['<bdi dir="ltr">'+money(separated?accountAmount(r,credit):r.amount,r.currency)+' '+(r.currency==='USD'?'$':'د.ع')+'</bdi>']:[]),
  ...(separated?[format(Math.abs(r.balance))]:[format(Math.max(0,r.balance)),format(Math.max(0,-r.balance))])
 ]);
 const widths=separated?(currency?[7,39,25,29]:[8,56,36]):(currency?[6,31,21,21,21]:[7,43,25,25]);
 const context=separated?(credit?(supplier?'أرصدة لنا مدفوعة للموردين مقدّماً.':'أرصدة مستحقّة للعملاء لدينا.'):(supplier?'المبالغ المستحقّة للموردين فقط.':'المبالغ المستحقّة على العملاء فقط.')):
   (supplier?'الموجب مستحق للموردين، والسالب سلف وأرصدة لنا عندهم.':'الموجب مستحق لنا على العملاء، والسالب أرصدة للعملاء عندنا.');
 return {title:'كشف '+label,total:accounts.total,body:
  '<div class="reportSummary">'+metric(label,accounts.total)+(separated?'':metric('صافي أرصدة الحسابات',accounts.net))+
  '<div class="reportMetric"><span>عدد الحسابات</span><strong>'+rows.length+'</strong></div></div>'+
  '<p>'+context+' عملة المجاميع والقيمة الدفترية: الدينار العراقي · IQD.'+
    (currency?' عمود «الرصيد بعملة الحساب» يعرض العملة الأصلية لكل حساب.':'')+'</p>'+
  table(['ت',supplier?'المورد':'العميل',...(currency?['الرصيد بعملة الحساب']:[]),...cols],items,widths)};
}
export function capitalCashReport(snapshot,currency='IQD'){
 const {cash,scope}=snapshot;
 const dollar=currency==='USD', unit=dollar?'$':'د.ع';
 const balance=row=>Number(dollar?row.usd:row.iqd);
 const hasBalance=row=>balance(row)!==0||(dollar&&Number(row.usdBook)!==0);
 const allocations=cash.allocations.filter(hasBalance);
 const owners=allocations.filter(row=>row.kind==='owner');
 const pending=cash.pendingHandovers.filter(row=>row.currency===currency);
 const available=owners.reduce((sum,row)=>sum+balance(row),0);
 const held=allocations.find(row=>row.kind==='transit');
 const unassigned=allocations.find(row=>row.kind==='unassigned');
 const cashMoney=n=>dollar?money(n,'USD'):precise(n);
 const amount=value=>'<bdi dir="ltr">'+cashMoney(value)+'</bdi>';
 const balanceRow=(label,row)=>[e(label),amount(balance(row)),...(dollar?['<bdi dir="ltr">'+precise(row.usdBook)+'</bdi>']:[])];
 const cashboxes=owners.map(row=>balanceRow(row.ownerName,row));
 if(unassigned)cashboxes.push(balanceRow('رصيد غير مسند إلى قاصة مستخدم',unassigned));

 const summary=[metric(scope==='company'?'المتاح في قاصات المستخدمين':'المتاح في قاصتي',available,unit,cashMoney)];
 if(unassigned)summary.push(metric('رصيد غير مسند',balance(unassigned),unit,cashMoney));
 if(scope==='company'&&held)summary.push(metric('الرصيد قيد الاستلام',balance(held),unit,cashMoney));
 if(dollar)summary.push(metric('القيمة الدفترية بالدينار',cash.usdBook));

 const sections=[
  '<div class="capCashTotal"><span>'+(dollar?'رصيد قاصة الدولار':'إجمالي الصندوق بالدينار')+'</span><strong>'+amount(dollar?cash.usd:cash.iqd)+' '+unit+'</strong></div>',
  '<div class="reportSummary">'+summary.join('')+'</div>',
  '<h3 class="reportSectionTitle">أرصدة القاصات الحالية</h3>',
  cashboxes.length?table(['صاحب القاصة','الرصيد الحالي · '+unit,...(dollar?['القيمة الدفترية · د.ع']:[])],cashboxes,dollar?[44,28,28]:[62,38],false):'<p>لا توجد قاصات برصيد حالي بهذه العملة.</p>'
 ];
 if(pending.length){
  const pendingTotal=pending.reduce((sum,row)=>sum+Number(row.amount),0);
  sections.push('<h3 class="reportSectionTitle">مبالغ قيد الاستلام</h3>',
   table(['من المستخدم','إلى المستخدم','المبلغ · '+unit,'وقت الإرسال · بغداد'],pending.map(row=>[e(row.senderName),e(row.recipientName),amount(row.amount),
    row.createdAt?'<bdi dir="ltr">'+capitalTime(row.createdAt)+'</bdi>':'—']),[27,27,20,26],false),
   '<p data-pdf-end>مجموع التسليمات بانتظار الاستلام <b>'+amount(pendingTotal)+' '+unit+'</b></p>');
  if(scope==='company')sections.push('<p>للمتابعة فقط. يشمل مجموع الصندوق المبالغ قيد الاستلام مرة واحدة.</p>');
  if(scope==='own')sections.push('<p>التسليمات المعلّقة معروضة للمتابعة. رصيد قاصتك يعرض المبلغ المتاح حالياً.</p>');
 }
 return {title:dollar?'كشف قاصة الدولار':'كشف الصندوق',total:dollar?cash.usdBook:cash.iqd,body:sections.join('')};
}
