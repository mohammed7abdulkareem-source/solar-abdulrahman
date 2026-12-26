import {formatMoney as money,currencyUnit as unit} from './money-format.mjs';
import {escapeHtml as e} from './supplier-utils.mjs';
import {cashRowBalance,cashTransferFacts,cashMovementTotals} from './cash-ledger-display.mjs';
import {cashDate,cashLedgerRows,resetTitle,cashNoteChunks} from './cash-movement-utils.mjs';
export const cashKind=kind=>({customer_refunds:'جميع ردود التسديد',customer_collections:'تسديدات العملاء والردود',customer_refund:'ردّ فرق تسديد جملة',system_refund:'ردّ فرق تسديد منظومة',customer_supplement:'تكملة تسديد جملة',system_supplement:'تكملة تسديد منظومة',admin_transfer_out:'تسليم مباشر صادر',admin_transfer_in:'استلام مباشر من الإدارة',external_profit:'أرباح خارجية',supplier_payment_refund:'إرجاع تسديد مورد ملغى',cash_reconcile:'تسوية قاصة إدارية',sale:'بيع جملة نقدي',system:'بيع منظومة',purchase:'شراء نقدي',purchase_correction:'تصحيح شراء',purchase_cancelled:'شراء ملغى',purchase_refund:'استرجاع شراء ملغى',customer_payment:'قبض بيع جملة',system_payment:'قبض منظومات',supplier_payment:'تسديد مورد',cash_income:'إيداع نقدي',cash_expense:'صرف نقدي',profit_distribution:'توزيع أرباح',buy_usd:'شراء دولار',sell_usd:'بيع دولار',capital_deposit:'إضافة رأس مال',capital_withdraw:'سحب رأس مال',deposit:'إضافة رصيد',expense:'مصروف تشغيلي',distribution:'توزيع أرباح',installation_payout:'صرف تنصيب',installation_refund:'استرجاع تنصيب',handover_expense:'مصروف تسليم القاصة',transfer_out:'تحويل صادر',transfer_in:'تحويل وارد',transfer_refund:'إرجاع تحويل',transfer_transit:'قيد التسليم'}[kind]||kind);
export function cashReceiptBody(r){
 if(r.mode==='cash_reconcile')return '<div class="meta"><div>وصل تسوية #'+e(r.receiptNo)+'</div><div>الأدمن: '+e(r.actorName)+'</div><div>التاريخ: '+e(new Date(r.date).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}))+'</div></div><table data-pdf-paginate><thead><tr><th>القاصة</th><th>العملة</th><th>قبل</th><th>بعد</th><th>فرق التسوية</th></tr></thead><tbody>'+r.rows.flatMap(row=>['IQD','USD'].map(c=>'<tr><td>'+e(row.ownerName)+'</td><td>'+c+'</td><td>'+money(row['before'+c],c)+'</td><td>'+money(row['after'+c],c)+'</td><td>'+money(Number(row['after'+c])-Number(row['before'+c]),c)+'</td></tr>')).join('')+'</tbody></table><p>السبب: '+e(r.note)+'</p><p>تسوية نقدية مستقلة؛ لا تغيّر حسابات العملاء والموردين أو الأرباح.</p>';

 return '<div class="meta"><div>القاصة: '+e(r.ownerName)+'</div><div>الحركة: '+e(cashKind(r.mode))+'</div><div>الوصل: #'+e(r.receiptNo)+'</div><div>التاريخ: '+e(new Date(r.date).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}))+'</div></div><table><thead><tr><th>العملة</th><th>الرصيد السابق</th><th>الرصيد الجديد</th></tr></thead><tbody>'+['IQD','USD'].map(c=>'<tr><td>'+c+'</td><td>'+money(r['before'+c],c)+' '+unit(c)+'</td><td>'+money(r['after'+c],c)+' '+unit(c)+'</td></tr>').join('')+'</tbody></table><p>مبلغ الحركة: '+money(r.amount,r.currency)+' '+unit(r.currency)+'</p>'+(r.currency==='USD'?'<p>الصرف المثبت: '+money(r.rate)+' د.ع لكل دولار</p>':'')+(r.mode==='external_profit'?'<p>المضاف إلى الأرباح: '+money(r.profitAmountIQD)+' د.ع · أرباح خارجية</p>':'')+'<p>'+e(r.note)+'</p>';
}
export function cashLedgerBody(data,filters){
 const rows=cashLedgerRows(data.rows);
 const period=(filters.from||'بداية الحركات')+' — '+(filters.to||'آخر حركة');
 const typeLabel={all:'جميع الحركات',expenses:'المصروفات والإيداعات',transfers:'الحركات بين القاصات',capital:'رأس المال والأرباح'}[filters.type]||cashKind(filters.type);
 const metadata=[['القاصة',data.ownerName],['الفترة',period],['نوع الحركة',typeLabel],['العملة',filters.currency==='all'?'الدينار والدولار':filters.currency],['الاتجاه',{all:'داخل وخارج',in:'داخل',out:'خارج'}[filters.direction]],['البحث',filters.query],['عدد الحركات',rows.length]];
 const header='<div class="meta">'+metadata.filter(([,value])=>value!=null&&value!=='').map(([label,value])=>'<div>'+label+' · <bdi>'+e(value)+'</bdi></div>').join('')+'</div>';
 const currencies=filters.currency==='IQD'||filters.currency==='USD'?[filters.currency]:['IQD','USD'];
 const sums=cashMovementTotals(rows);
 const totals=currencies.map(c=>'<div><strong>'+e(c)+'</strong> · الداخل '+money(sums['period'+c+'In'],c)+' '+unit(c)+' · الخارج '+money(sums['period'+c+'Out'],c)+' '+unit(c)+'</div>');
 const body=rows.map(row=>{
  const restricted=row.receiptRestricted;
  const ownerName=restricted?'قاصتك':row.ownerName;
  const details=restricted?[]:cashTransferFacts(row.kind,row.transfer).map(({label,value})=>label+' '+value);
  if(!restricted&&row.party)details.push(row.party);
  const notes=!restricted&&row.note&&row.note!==row.party?cashNoteChunks(row.note):[];
  if(notes.length)details.push(notes[0]);
  const continued=notes.slice(1).map(part=>'<tr><td>تكملة البيان</td><td colspan="5">'+e(part)+'</td></tr>').join('');
  const resetBalance=restricted?null:row.reconciliation?.['after'+row.currency];
  const after=cashRowBalance({...row,ownerBalance:row.ownerBalance??resetBalance},data.ownerId);
  const marker=!restricted&&row.showReset?'<tr><td colspan="6"><strong>'+e(resetTitle(row))+' · وصل #'+e(row.reconciliation.receiptNo)+'</strong></td></tr>':'';
  const receipt=!restricted&&row.receipt_no!=null?'<br>وصل #'+e(row.receipt_no):'';
  const title=restricted?'أثر حسابي':cashKind(row.kind);
  return marker+'<tr><td><bdi>'+e(cashDate(row.created_at))+'</bdi>'+receipt+'</td><td><strong>'+e(title)+'</strong><br>'+e(ownerName)+details.map(d=>'<div>'+e(d)+'</div>').join('')+'</td><td>'+e(row.currency)+'</td><td class="cashStatementIn">'+money(Math.max(0,Number(row.delta)),row.currency)+'</td><td class="cashStatementOut">'+money(Math.max(0,-Number(row.delta)),row.currency)+'</td><td class="cashStatementBalance">'+(after==null?'غير متوفر':money(after,row.currency))+'</td></tr>'+continued;
 }).join('');
 return header+'<h3>مجاميع الحركات المعروضة</h3><div class="meta">'+totals.join('')+'</div><table class="cashStatementTable" data-pdf-paginate><thead><tr><th>التاريخ والوصل</th><th>الحركة والقاصة والأطراف</th><th>العملة</th><th>داخل</th><th>خارج</th><th>رصيد القاصة بعد الحركة</th></tr></thead><tbody>'+body+'</tbody></table>';
}
