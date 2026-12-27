import {escapeHtml as e} from './warehouse-utils.mjs';
import {formatMoney as money} from './money-format.mjs';
import {personalStockPricingNote} from './inventory-balance-report.mjs';
import {capitalDinar,capitalRelation,capitalScope,capitalTime} from './capital-model.mjs';

export function capitalLines(s,personalPrices=false){
 return [
  {label:'الموجودات',total:s.assets,rows:[
   [personalPrices?'المخزون بأسعار المواد':'المخزون بالكلفة',s.stock.value],
   ['الصندوق بالدينار',s.cash.iqd],['قاصة الدولار بالقيمة الدفترية',s.cash.usdBook],
   ['ديون العملاء لنا',s.customers.receivable],['سلفنا لدى الموردين',s.suppliers.prepayments]
  ]},
  {label:'المطلوبات',total:s.liabilities,rows:[
   ['ديون الموردين علينا',s.suppliers.payable],['أرصدة العملاء الدائنة',s.customers.advances]
  ]}
 ];
}

export function capitalSnapshotReport(s,personalPrices=false){
 const amount=n=>'<bdi dir="ltr">'+capitalDinar(n,true)+'</bdi>';
 const parts=capitalLines(s,personalPrices).map(({label,total,rows},i)=>
  '<section class="capLedger '+(i?'owed':'held')+'"><h3>'+label+'</h3>'+
  rows.map(([k,v])=>'<div><span>'+e(k)+'</span>'+amount(v)+'</div>').join('')+
  '<div class="capSum"><strong>إجمالي '+label+'</strong>'+amount(total)+'</div></section>').join('');
 const note=s.cash.usd!=null&&(s.cash.usd!==0||s.cash.usdBook!==0)?
  '<p>رصيد قاصة الدولار الأصلي: <b>'+money(s.cash.usd)+' USD</b> · قيمته الدفترية المدرجة أعلاه: <b>'+money(s.cash.usdBook)+' د.ع</b>.</p>':'';
 const title=s.scope==='company'?'تقرير رأس المال':'ملخص أرصدة المستخدم';
 const statement='<div class="capNetPrint" data-sign="'+Math.sign(s.net)+'"><span>الصافي · الموجودات − المطلوبات<small>'+capitalRelation(s.net)+'</small></span>'+
  '<strong>'+amount(s.net)+' د.ع</strong></div>';
 return {title,total:s.net,body:
  '<div class="capMeta"><span>'+capitalScope(s)+'</span><span>الدينار العراقي · IQD</span></div>'+
  statement+parts+'<div class="capPaperNote">'+note+(personalPrices?'<p>'+personalStockPricingNote+'</p>':'')+
  '<p>الأرصدة حتى '+e(capitalTime(s.asOf))+' بتوقيت بغداد. تعتمد المجاميع على القيم الأصلية قبل التقريب.</p></div>'};
}
