import {a4} from './document-template.mjs';
import {escapeHtml as e} from './document-format.mjs';
import {capitalDinar,capitalScope,capitalTime,valuationNote} from './capital-model.mjs';
import {capitalStockReport,capitalDebtReport,capitalCashReport} from './capital-reports.mjs';
import {capitalSnapshotReport} from './capital-snapshot-report.mjs';

function detailReport(s,v){
 if(v.category==='stock')return capitalStockReport(v.rows,v.personalPrices,v.total);
 if(v.category==='accounts')return capitalDebtReport(v,v.supplier);
 return capitalCashReport({scope:s.scope,cash:{
  allocations:v.rows,pendingHandovers:v.pending,iqd:v.dollar?0:v.total,
  usd:v.dollar?v.original:0,usdBook:v.dollar?v.total:0
 }},v.currency);
}

export function capitalDocument(s,personal=false,view=null){
 const report=view?detailReport(s,view):capitalSnapshotReport(s,personal);
 const title=report.title+(view?.filtered?' · نتائج مفلترة':'');
 let before='';
 if(view){
  const filter=[view.query&&'البحث عن «'+e(view.query)+'»',view.filterCurrency!=='all'&&e(view.filterCurrency)].filter(Boolean).join(' · ');
  before='<div class="capMeta"><span>'+capitalScope(s)+'</span><span>'+
   (view.side==='assets'?'الموجودات':'المطلوبات')+'</span></div>'+
   (view.filtered?'<div class="capSelection">'+filter+'<br>مجموع النتائج <bdi dir="ltr">'+capitalDinar(view.total,true)+'</bdi> د.ع'+
    ' · إجمالي البند قبل التصفية <bdi dir="ltr">'+capitalDinar(view.unfilteredTotal,true)+'</bdi> د.ع</div>':'');
 }
 const time=capitalTime(s.asOf);
 const warning=!view||view.category==='stock'?valuationNote(view?.rows??s.stock.rows):'';
 if(warning)before+='<p class="capValuationNote">'+e(warning)+'</p>';
 const body='<section class="capitalPaper" data-pdf-flow>'+before+report.body+'</section>';
 return {title,filename:title+' — '+time.slice(0,10).replaceAll('/','-'),
  html:a4(title,body,'','<bdi dir="ltr">'+time+'</bdi> · توقيت بغداد',{styles})};
}

const styles=`
.sheet.capitalSheet{font-variant-numeric:tabular-nums;line-height:1.6;color:#123847;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.sheet.capitalSheet>.head{margin-bottom:12px;border-color:#0b7d71;padding-block-end:12px}
.sheet.capitalSheet>.head .logo{background:#fff;border:1px solid #d7e6e6;width:49px;height:49px;border-radius:12px}
.sheet.capitalSheet>.head .logo svg{width:40px;height:40px}
.capitalSheet .head .doc small{font-size:12px}
.capitalPaper{font-size:13px;overflow-wrap:anywhere}
.capitalPaper .capMeta,.capitalPaper .capCashTotal,.capitalPaper .capNetPrint,.capitalPaper .capLedger>div{
 display:flex;align-items:center;justify-content:space-between;gap:12px
}
.capitalPaper .capMeta{color:#415e69;font-size:14px;margin:12px 0 16px}
.capitalPaper .capNetPrint,.capitalPaper .capCashTotal{background:#113e4e;color:#fff;padding:14px 18px;font-weight:bold;font-size:15px;border-radius:9px}
.capitalPaper .capNetPrint strong,.capitalPaper .capCashTotal strong{font-size:21px;color:white}
.capitalPaper .capNetPrint small{display:block;font-size:13px;color:#e0f4f1;font-weight:400;margin-top:3px}
.capitalPaper .capNetPrint[data-sign="-1"] strong{color:#ffdfa7}
.capitalPaper .capLedger{border-radius:8px;overflow:hidden;margin-top:15px;border:1px solid #cddede;break-inside:avoid}
.capitalPaper .capLedger h3{margin:0;padding:8px 15px;background:#e2f4ef;color:#07594f;font-size:16px}
.capitalPaper .capLedger.owed h3{background:#fdf0dd;color:#744813}
.capitalPaper .capLedger>div{border-top:1px solid #dce6ea;padding:11px 15px;font-size:16px}
.capitalPaper .capLedger bdi{font-size:17px;font-weight:bold}
.capitalPaper .capSum{background:#f1f6f8;color:#0c4151;font-weight:bold}
.capitalPaper .capPaperNote,.capitalPaper .capSelection{color:#405b67;margin-top:12px;background:#f4f8fa;border-radius:7px;padding:10px 14px;font-size:12px}
.capitalPaper p{margin:6px 0 12px;font-size:13px;line-height:1.7}
.capitalPaper .capValuationNote{color:#77410e;background:#fff5df;padding:7px 12px}
.capitalPaper .capPaperNote p{margin:0}
.capitalPaper .reportSummary{grid-template-columns:repeat(auto-fit,minmax(145px,1fr));margin:12px 0}
.capitalPaper .reportMetric{padding:9px 12px;background:#ecf6f4;border-color:#c5dfd9;border-radius:7px}
.capitalPaper .reportMetric span{color:#265d5c;font-size:12px}
.capitalPaper .reportMetric strong{font-size:16px;color:#133f4a;direction:ltr;unicode-bidi:isolate;text-align:right}
.sheet.capitalSheet .capitalPaper table{table-layout:fixed;width:100%;margin:8px 0}
.sheet.capitalSheet .capitalPaper :is(th,td){font-size:13px;word-break:normal;overflow-wrap:anywhere;padding:7px 6px!important}
.sheet.capitalSheet .capitalPaper th{background:#16495a!important;color:white!important}
.sheet.capitalSheet .capitalPaper :is(th,td):last-child{font-weight:bold!important}
.capitalPaper td .documentPhoneContact{max-width:100%;white-space:normal!important;flex-wrap:wrap}
.capitalPaper td small{font-size:11px}
.capitalPaper .documentPhoneContact bdi{font-size:11px}
`;
