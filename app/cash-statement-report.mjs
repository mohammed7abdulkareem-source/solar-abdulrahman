import {escapeHtml as e} from './supplier-utils.mjs';
import {formatMoney as money,currencyUnit as unit} from './money-format.mjs';
import {cashKind} from './cash-utils.mjs';
import {cashDate,paymentMode,cashTransferDocumentLines,cashNoteChunks} from './cash-movement-utils.mjs';

export const statementDate=value=>value?value.split('-').reverse().join('/'):'—';
export function cashStatementDetails(r){
 if(r.receiptRestricted)return [];
 const parts=[];
 if(r.party)parts.push(r.party);
 if(r.invoice_deleted)parts.push('الوصل محذوف — أُلغيت مصاريفه');
 if(r.receipt_no!=null)parts.push('وصل #'+r.receipt_no);
 if(r.job_receipt!=null&&r.job_receipt!==r.receipt_no)parts.push('منظومة #'+r.job_receipt);
 if(r.warehouse_name)parts.push('المخزن: '+r.warehouse_name);
 if(r.payment_mode&&!['payment','payment_refund','payment_supplement'].includes(r.payment_mode)&&paymentMode(r.payment_mode)!=='—')parts.push('طريقة الدفع · '+paymentMode(r.payment_mode));
 if(r.isAdjustment&&r.parentReceiptNo!=null)parts.push('أصل التسديد #'+r.parentReceiptNo);
 if(r.isAdjustment&&r.netTotal!=null)parts.push('الصافي بعد الحركة · '+money(r.netTotal)+' د.ع');
 if(r.current_expenses!=null)parts.push('مصاريف التنصيب المعتمدة حاليًا: '+money(r.current_expenses)+' د.ع');
 if(r.actor_name&&r.actor_name!==r.transfer?.decidedBy)parts.push('المسجل: '+r.actor_name);
 const transfer=r.transfer||r.sender_name||r.recipient_name||r.transfer_status||r.transfer_amount!=null
  ?{sender:r.sender_name,recipient:r.recipient_name,status:r.transfer_status,
    amount:r.transfer_amount,expense:r.transfer_expense,...r.transfer}:null;
 parts.push(...cashTransferDocumentLines(r.kind,transfer));
 if(r.source_currency==='USD')parts.push('أصل الحركة: '+money(r.source_amount,'USD')+' $ · الصرف المثبت: '+money(r.rate)+' د.ع');
 return parts;
}
export function cashStatementNotes(r){
 if(r.receiptRestricted)return 'أثر حسابي';
 return [...new Set([r.note,r.transfer?.note,r.transfer_note,r.transfer?.expenseNote,r.expense_note,r.reconciliation?.note].filter(Boolean))].join('\n');
}
export const cashStatementNoteParts=r=>cashNoteChunks(cashStatementNotes(r)||'—');
export const cashStatementKind=r=>r.receiptRestricted?'أثر حسابي':r.kind==='installation_payout'&&Number(r.current_expenses)===0&&r.current_paid!=null&&Number(r.current_paid)===0?'صرف تنصيب مُلغى — أُعيد للقاصة':r.reconciliation?.mode==='zero'?'تصفير القاصة':cashKind(r.kind);
export const cashStatementCurrencyName=currency=>currency==='USD'?'الدولار الأمريكي · USD':'الدينار العراقي · IQD';
export function cashStatementCurrencyTotals(data,currency='all'){
 return ['IQD','USD'].filter(c=>(currency==='all'||currency===c)&&data.ledgers.some(g=>g.currency===c)).map(c=>({currency:c,...data.ledgers.filter(g=>g.currency===c).reduce((sum,g)=>Object.fromEntries(['opening','incoming','outgoing','closing'].map(k=>[k,sum[k]+Number(g[k]||0)])),{opening:0,incoming:0,outgoing:0,closing:0})}));
}
export function statementBreakdown(data,summary){
 const rows=data.ledgers.filter(g=>g.currency===summary.currency);
 const held=rows.filter(g=>g.ownerId===null).reduce((total,g)=>total+Number(g.closing),0);
 let matchIn=0,matchOut=0;
 if(data.filterLabel)for(const g of rows)for(const row of g.rows){
  if(row.delta<0)matchOut-=Number(row.delta);
  else matchIn+=Number(row.delta);
 }
 return {held,available:summary.closing-held,matchIn,matchOut};
}
function breakdownLines(data,g){
 const {held,available,matchIn,matchOut}=statementBreakdown(data,g);
 const amounts=rows=>'<p class="csPrintLine">'+rows.map(([label,value])=>
  label+' <bdi>'+e(money(value,g.currency))+'</bdi> '+e(unit(g.currency))).join(' · ')+'</p>';
 return (held?amounts([['المتاح في القاصات',available],['قيد التسليم',held]]):'')+
  (data.filterLabel?amounts([['الداخل المطابق',matchIn],['الخارج المطابق',matchOut],['صافي النتائج',matchIn-matchOut]]):'');
}
export function cashStatementSummary(data){
 return '<div class="cashStatementSummaries">'+cashStatementCurrencyTotals(data).map(g=>'<section class="cashStatementSummary" data-currency="'+g.currency+'"><h3>'+cashStatementCurrencyName(g.currency)+'</h3><div>'+[['opening','الرصيد الافتتاحي'],['incoming','إجمالي الداخل'],['outgoing','إجمالي الخارج'],['closing','الرصيد الختامي']].map(([key,label])=>'<div class="'+key+'"><span>'+label+'</span><strong class="'+(Number(g[key])<0||key==='outgoing'?'negative':'')+'"><bdi>'+e(money(g[key],g.currency))+'</bdi> <small>'+e(unit(g.currency))+'</small></strong></div>').join('')+'</div>'+breakdownLines(data,g)+'</section>').join('')+'</div>';
}
export function cashStatementTable(g,filtered=false){
 const u=unit(g.currency),label=v=>v==null?'—':'<bdi class="'+(money(v,g.currency).length>15?'cashStatementLongNumber':'')+'">'+e(money(v,g.currency))+'</bdi>';
 const balance=r=>r.reconciliation?.['after'+g.currency]??r.balance;
 return '<table class="cashStatementTable" data-pdf-paginate><colgroup><col style="width:12%"><col style="width:26%"><col style="width:17%"><col style="width:15%"><col style="width:15%"><col style="width:15%"></colgroup><thead><tr><th colspan="6" class="cashStatementGroup">'+(g.ownerId===null?'':'قاصة ')+e(g.ownerName)+' · '+e(cashStatementCurrencyName(g.currency))+'</th></tr><tr><th>التاريخ</th><th>نوع الحركة والتفاصيل</th><th>الملاحظات</th><th>داخل</th><th>خارج</th><th>الرصيد بعد الحركة</th></tr></thead><tbody><tr class="cashStatementOpening"><td colspan="5">الرصيد السابق قبل بداية الفترة</td><td>'+label(g.opening)+'</td></tr>'+(g.rows||[]).map(r=>(!r.receiptRestricted&&r.reconciliation?.mode==='zero'?'<tr class="cashStatementReset"><td colspan="6">تصفير القاصة · '+e(cashDate(r.created_at))+' · وصل #'+e(r.reconciliation.receiptNo||r.receipt_no||'—')+'</td></tr>':'')+'<tr data-movement-id="'+e(r.id)+'"><td class="csPrintedTime"><bdi dir="ltr">'+e(cashDate(r.created_at)).split(', ').join('</bdi><br><bdi dir="ltr">')+'</bdi></td><td><strong>'+e(cashStatementKind(r))+'</strong>'+'<div>'+cashStatementDetails(r).map(d=>e(d)).join(' · ')+'</div>'+'</td><td class="cashStatementNotes">'+e(cashStatementNoteParts(r)[0])+'</td><td class="cashStatementIn">'+label(Number(r.delta)>0?r.delta:null)+'</td><td class="cashStatementOut">'+label(Number(r.delta)<0?-Number(r.delta):null)+'</td><td class="cashStatementBalance '+(Number(balance(r))<0?'cashStatementOut':'')+'">'+label(balance(r))+'</td></tr>'+cashStatementNoteParts(r).slice(1).map(part=>'<tr data-note-for="'+e(r.id)+'"><td>تكملة الملاحظات</td><td colspan="5" class="cashStatementNotes">'+e(part)+'</td></tr>').join('')).join('')+(!(g.rows||[]).length?'<tr><td colspan="6">'+(filtered?'لا توجد حركات مطابقة':'لا توجد حركات خلال الفترة')+'</td></tr>':'')+'<tr class="cashStatementClosing"><td colspan="3">'+(filtered?'إجمالي الفترة كاملة ورصيد النهاية':'المجاميع ورصيد نهاية الفترة')+' · '+e(u)+'</td><td class="cashStatementIn">'+label(g.incoming)+'</td><td class="cashStatementOut">'+label(g.outgoing)+'</td><td>'+label(g.closing)+'</td></tr></tbody></table>';
}
export function cashStatementDocument(data,a4){
 const title='كشف حساب الصندوق',range=statementDate(data.from)+' — '+statementDate(data.to);
 const body='<section class="cashStatementDocument"><div class="cashStatementHeading"><h2>'+e(data.ownerName)+'</h2><p>للفترة من <bdi>'+e(statementDate(data.from))+'</bdi> إلى <bdi>'+e(statementDate(data.to))+'</bdi></p><small>وقت الاحتساب في بغداد · '+e(cashDate(data.asOf))+' · '+e(data.count)+' حركة معروضة</small></div>'+cashStatementSummary(data)+'<p class="cashStatementEquation">الرصيد الختامي = الرصيد الافتتاحي + الداخل − الخارج · كل عملة مستقلة.</p>'+(data.filterLabel?'<p class="cashStatementFootnote">التصفية · '+e(data.filterLabel)+' · عرض '+e(data.count)+' من '+e(data.unfilteredCount)+' حركة. الأرصدة والمجاميع تشمل كل حركات الفترة. يعرض الجدول تفاصيل الحركات المطابقة فقط.</p>':'')+data.ledgers.filter(g=>g.rows.length||Number(g.opening)||Number(g.incoming)||Number(g.outgoing)||Number(g.closing)||data.ownerId).map(g=>cashStatementTable(g,!!data.filterLabel)).join('')+'<p class="cashStatementFootnote">كل قاصة وعملة مستقلة. الرصيد السابق يسبق بداية الفترة، ورصيد النهاية يشمل آخر يوم. يظهر ردّ التسديد في تاريخ إعادة المبلغ إلى الزبون.</p></section>';
 return a4(title,body,'',e(range));
}
