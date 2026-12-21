import {escapeHtml as e} from './document-format.mjs';
import {formatMoney} from './money-format.mjs';
import {balanceDate,partyType} from './party-balances-utils.mjs';
import {partyReportScope} from './compact-party-utils.mjs';
import {ledgerTotals,previousBalance,periodCaption,customerDirection} from './customer-ledger-utils.mjs';

const style=`<style>
.customerLedgerSheet .logo{width:60px;height:55px;background:white}
.customerLedgerSheet .logo svg{width:100%;height:auto}
.customerLedgerSheet .doc h2{font-size:24px}
.customerLedgerSheet .lgRepeatName{display:block;font-size:14px;color:#134752;font-weight:bold;overflow-wrap:anywhere}
.customerLedgerSheet:has(.lgName) .lgRepeatName{display:none}
.customerLedgerSheet .head{margin-bottom:10px}
.lgSheet {color:#173944;font-size:15px;line-height:1.65;overflow-wrap:anywhere}
.lgSheet .lgName {display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-top:12px}
.lgName strong {font-size:23px;line-height:1.6}
.lgName span {flex-shrink:0;font-size:14px;color:#395966}
.lgSheet .lgPeriod {margin:5px 0 11px;color:#405c6d}
.lgSheet .lgSummary {display:grid;grid-template-columns:1fr 1fr 1fr 1.15fr;gap:7px}
.lgSummary>div {border:1px solid #cddfdf;background:#f4f9f9;display:grid;align-content:start;border-radius:7px;padding:10px 11px}
.lgSummary>div:last-child {color:white;background:#0e4650;border-color:#0e4650}
.lgSummary>div>b {font-size:18px;line-height:1.45;margin-top:2px}
.lgSummary>div small{font-size:13px}
.lgSheet p {margin:8px 0;font-size:14px;line-height:1.65}
.lgSheet table {table-layout:fixed;width:100%;margin:12px 0 8px}
.lgSheet table :is(td,th){font-size:13.5px!important;text-align:center;vertical-align:middle;line-height:1.55!important;padding:9px 3px!important;overflow-wrap:anywhere}
.lgSheet tbody td:nth-child(2){text-align:right}
.lgSheet tbody td small {display:block;font-size:12px;white-space:pre-wrap}
.lgSheet tbody td:last-child {background:#eef7f5!important;font-weight:700!important;color:#064a46!important}
.lgSheet tbody td[data-kind="debit"]{color:#904108!important}
.lgSheet tbody td[data-kind="credit"]{color:#006557!important}
.lgSheet tfoot th {font-size:13.5px!important;background:#d9eeeb!important}
.lgSheet bdi{font-variant-numeric:tabular-nums}
.lgSheet tr {break-inside:avoid}
.lgSheet tbody .lgContinuation td:last-child{background:#f6f9fb!important;color:#3d5967!important;text-align:right;font-weight:400!important}
.lgSheet .lgWide{font-size:11px;white-space:nowrap}
.lgSummary .lgWide{font-size:14px}
.lgSheet .lgSummary>div{min-width:0}
.lgSheet .lgTotals>span{display:inline-flex;align-items:baseline;gap:6px}
.lgSheet .lgTotals b{font-size:17px}
.lgSheet .lgScope {border-inline-start:3px solid #0c8980;background:#f1f7f8;padding:8px 11px;margin-top:12px;font-size:12px}
.lgSheet .lgTotals {display:flex;gap:12px;justify-content:space-between;margin:9px 0;flex-wrap:wrap}
</style>`;

function value(n,sign=''){
 const number=sign+formatMoney(n);
 return '<bdi dir="ltr"'+(number.length>12?' class="lgWide"':'')+'>'+number+'</bdi>';
}
function entry(row){
 const kind=row.effect>0?'debit':row.effect<0?'credit':'cash';
 const id=row.receiptNo?' <bdi dir="ltr">#'+e(row.receiptNo)+'</bdi>':'';
 const impact=row.effect===0?'دون تغيير':value(Math.abs(row.effect),row.effect>0?'+':'−');
 // The PDF paginator keeps table rows together. Break oversized notes into
 // continuation rows without duplicating their financial effect.
 const notes=String(row.notes||'').trim().replace(/\s+/gu,' ').match(/.{1,260}(?:\s+|$)|.{1,260}/gu)||[];
 const note=notes.length?'<small>'+e(notes.shift())+'</small>':'';
 const more=notes.map(text=>'<tr class="lgContinuation"><td>تابع'+id+'</td><td colspan="5">'+e(text)+'</td></tr>').join('');
 return '<tr><td><bdi dir="ltr">'+balanceDate(row.date)+'</bdi></td><td><b>'+e(row.label)+id+'</b>'+note+'</td>'+
  '<td>'+value(row.amount)+'</td><td>'+value(previousBalance(row))+'</td><td data-kind="'+kind+'">'+impact+'</td><td>'+value(row.balance)+'</td></tr>'+more;
}

// The report is always chronological. Each balance comes from the full ledger
// even if the selected category or search hides an intervening movement.
export function customerLedgerDocument(account,period,filters){
 const {from,to}=filters;
 const scope=partyReportScope(account,period,from,to,filters);
 const full=ledgerTotals(period.all),visible=period.visibleTotals;
 const summary=[['رصيد أول المدة',period.opening,customerDirection(period.opening)],['الزيادات',full.increases,'كامل الفترة'],
  ['التخفيضات',full.decreases,'كامل الفترة'],['رصيد نهاية الفترة',period.balance,customerDirection(period.balance)]];
 return style+'<section class="lgSheet" data-pdf-flow>'+
  '<div class="lgName"><strong><bdi>'+e(account.name)+'</bdi></strong><span>عميل '+partyType(account.customerType)+' · بالدينار العراقي</span></div>'+
  '<div class="lgPeriod">'+e(periodCaption(filters))+' · '+e(scope.filterLabel)+' · '+e(scope.countLabel)+'</div>'+
  '<div class="lgSummary">'+summary.map(([label,n,hint])=>'<div><span>'+label+'</span><b>'+value(n)+'</b><small>'+hint+'</small></div>').join('')+'</div>'+
  '<div class="lgTotals"><span>المبيعات'+(full.restricted?' الظاهرة':'')+' <b>'+value(full.sales)+'</b></span>'+
   (full.cashSales?'<span>منها نقدي <b>'+value(full.cashSales)+'</b></span>':'')+
   '<span>التسديدات'+(full.restricted?' الظاهرة':'')+' <b>'+value(full.payments)+'</b></span></div>'+
  (scope.filtered||full.restricted?'<div class="lgScope">تشمل الأرصدة جميع حركات الفترة. '+
    (scope.filtered?'يقتصر الجدول على الحركات المطابقة للتصفية. ':'')+(full.restricted?'تظهر تفاصيل الوصولات المتاحة ضمن صلاحياتك فقط.':'')+'</div>':'')+
  '<p>الرصيد الموجب مستحق لنا على العميل، والسالب رصيد للعميل عندنا. البيع النقدي لا يغيّر الرصيد.</p>'+
  '<table data-pdf-paginate data-pdf-keep-footer-with-row><colgroup>'+[13,21,16,16,17,17].map(width=>'<col style="width:'+width+'%">').join('')+'</colgroup>'+
   '<thead><tr>'+['التاريخ','البيان ورقم الوصل','مبلغ الحركة','الرصيد السابق','أثر الحركة','الرصيد بعدها'].map(h=>'<th>'+h+'</th>').join('')+'</tr></thead>'+
   '<tbody>'+(period.rows.length?period.rows.map(entry).join(''):'<tr><td colspan="6">لا توجد حركات مطابقة خلال الفترة.</td></tr>')+'</tbody>'+
   '<tfoot><tr><th colspan="2">مجاميع الحركات المعروضة</th><th colspan="2">زيادة '+value(visible.increases)+'</th><th colspan="2">تخفيض '+value(visible.decreases)+'</th></tr></tfoot></table></section>';
}
