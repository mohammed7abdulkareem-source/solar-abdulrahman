import {supplierPosition,withPostedBalances} from './supplier-voucher-values.mjs';
import {phoneContactDocument} from './phone-contact-utils.mjs';
import {accountEffect,accountLabel} from './reconciliation-utils.mjs';
import {supplierLabel,supplierIsCharge,escapeHtml as e,dateKey,receiptNumber} from './supplier-utils.mjs';
import {formatMoney as money,currencyUnit as unit} from './money-format.mjs';
export const partyInitials=name=>String(name||'').trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
export function partyBalanceMeaning(type,value){
 if(Number(value)===0)return 'الحساب متعادل';
 return type==='supplier'?supplierPosition(value):(Number(value)>0?'مستحق لنا على العميل':'رصيد للعميل عندنا');
}
export const partyBalanceLegend=type=>type==='supplier'?'الرصيد الموجب مستحق للمورد، والسالب رصيد لنا عنده.':'الرصيد الموجب مستحق لنا على العميل، والسالب رصيد للعميل عندنا.';
export function partyReportScope(account,period,from='',to='',filters={}){
 const category=filters.category||'all',query=String(filters.query||'').trim(),count=period.rows.length,total=(period.all||period.rows).length;
 const filtered=category!=='all'||!!query||count!==total;
 const categoryLabel={all:count!==total&&!query?'الحركات المصفاة':'كل الحركات',invoices:account.type==='supplier'?'المشتريات':'المبيعات',payments:'التسديدات',other:'الحركات الأخرى'}[category]||'الحركات المعروضة';
 return {filtered,periodLabel:'من '+(from||'بداية التعامل')+' إلى '+(to||'آخر حركة'),currencyLabel:account.currency==='USD'?'الدولار الأمريكي · USD':'الدينار العراقي · IQD',
  filterLabel:categoryLabel+(query?' · البحث: '+query:''),countLabel:count+' حركة معروضة من أصل '+total+' حركة في الفترة',
  balanceNote:filtered?'الأرصدة تخص كامل الفترة؛ تصفية الحركات لا تعيد احتساب الرصيد.':'الأرصدة تخص كامل الفترة المحددة.'};
}
export function partyReportOverviewBody(account,period,from,to,filters={}){
 const scope=partyReportScope(account,period,from,to,filters),currency=account.currency,hasBalances=period.opening!=null&&period.balance!=null;
 return '<div class="meta partyReportMeta"><div>'+(account.type==='supplier'?'المورد':'العميل')+': '+e(account.name)+'</div><div>عملة الحساب: '+e(scope.currencyLabel)+'</div><div>الفترة: '+e(scope.periodLabel)+'</div><div>نطاق التقرير: '+e(scope.filterLabel)+'</div><div>'+e(scope.countLabel)+'</div></div>'+
  (hasBalances?'<div class="partyReportSummary"><div>رصيد أول المدة: <b>'+money(period.opening,currency)+' '+unit(currency)+'</b> · '+partyBalanceMeaning(account.type,period.opening)+'</div><div><b>رصيد الحساب بنهاية الفترة: '+money(period.balance,currency)+' '+unit(currency)+'</b> · '+partyBalanceMeaning(account.type,period.balance)+'</div></div>':'')+'<p>'+(hasBalances?e(scope.balanceNote)+' ':'')+partyBalanceLegend(account.type)+'</p>';
}
export function customerAccount(record){
 return {...record,type:'customer',currency:'IQD',ownerId:record.ownerId??record.owner_id,customerType:record.customerType||record.customer_type,ownerName:record.ownerName||record.owner_name,
  rows:(record.rows||[]).map(r=>r.receiptRestricted?restrictedAccountEffect(r):({...r,date:r.date,effect:accountEffect(r),amount:Math.abs(Number(r.total)),label:accountLabel(r),
   category:r.mode==='opening_balance'?'opening':['account_reconciliation','replacement_difference'].includes(r.mode)?'adjustment':['sale','system'].includes(r.kind)?'invoices':Number(r.total)>0||r.mode==='payment_refund'?'payments':'charges',original:r}))};
}
// A protected receipt contributes to the account balance, but is not a document
// the caller may open. Keep only the approved accounting projection in the UI.
export function restrictedAccountEffect(row){
 const effect=Number(row.effect??row.delta??0);
 const opening=row.mode==='opening_balance'||String(row.entry_type||'').includes('opening');
 return {id:row.id,date:row.date??row.created_at,effect,amount:Math.abs(effect),label:opening?'رصيد افتتاحي':'أثر حسابي',category:opening?'opening':'adjustment',kind:'account_effect',receiptRestricted:true,receiptNo:null,notes:'',original:null};
}
export function supplierAccount(data,name,transactions=[],revision=data.revision){
 const entries=(data.rows||[]).filter(r=>r.revision===revision),currency=entries[0]?.currency||data.currency;
 const document=(t,items,rowCurrency)=>t?{...transactions.find(x=>String(x.id)===String(t.id)),id:t.id,kind:t.kind,voided:!!t.supplier_payment_voided_at,party:t.party_name,partyId:t.party_id,receiptNo:t.receipt_no,notes:t.notes,cash:t.cash,total:Number(t.total),mode:t.payment_mode,sourceCurrency:t.source_currency,sourceSubtotal:t.source_subtotal,marketRate:t.market_rate,exchangeRate:Number(t.exchange_rate),accountCurrency:rowCurrency,accountAmount:t.account_amount,cashCurrency:t.cash_currency,cashAmount:t.cash_amount,date:t.created_at,expenses:Number(t.expenses),fxPricing:t.fx_pricing,pricingRevision:t.pricing_revision,warehouseId:t.warehouse_id,warehouseName:t.warehouse_name,items:(items||[]).map(i=>({id:i.product_id,name:i.product_name,qty:Number(i.qty),price:Number(i.price),sourcePrice:i.source_price,cost:Number(i.cost),brand:i.brand_name,category:i.category}))}:null;
 const rows=entries.map(r=>{
  if(r.receiptRestricted)return {...restrictedAccountEffect(r),revision};
  const t=r.transaction,current=document(t,r.items,r.currency),historical=r.originalTransaction?document(r.originalTransaction,r.originalItems,r.currency):null,original=historical||current;
  const category=r.correction_for?'adjustment':!original?((String(r.entry_type).includes('opening')||String(r.note||'').startsWith('تحويل رصيد باتفاق جديد'))?'opening':'adjustment'):original.kind==='purchase'?'invoices':supplierIsCharge(original)?'charges':'payments';
  const ledgerAmount=(typeof r.ledgerAmount==='number'||typeof r.ledgerAmount==='string'&&r.ledgerAmount.trim()!=='')&&Number.isFinite(Number(r.ledgerAmount))?Math.abs(Number(r.ledgerAmount)):original?.kind==='purchase'&&!original.cash?Math.abs(Number(r.delta)):original?Math.abs(Number(original.accountAmount)):Math.abs(Number(r.delta));
  return {id:r.id,date:r.created_at,effect:Number(r.delta),amount:ledgerAmount,receiptNo:original?receiptNumber(original):r.archivedPurchase?.receiptNo??null,
   label:original?supplierLabel(original)+(historical?' · أصل الوصل قبل التصحيح':''):r.archivedPurchase?({original:'شراء ملغى',correction:'تصحيح شراء'}[r.archivedPurchase.entryRole]||'إلغاء شراء'):r.note||'تسوية حساب',notes:r.archivedPurchase?[r.archivedPurchase.party,r.archivedPurchase.notes].filter(Boolean).join(' · '):original?.notes||r.note||'',category,kind:original?.kind,voided:original?.voided,voidedAt:t?.supplier_payment_voided_at,rate:Number(r.rate),original,currentOriginal:historical?current:null,revision};
 });
 return {id:data.supplierId||data.id,name,type:'supplier',currency,rows,revision};
}
// Locate the payment in its original account currency revision. Never use a
// supplier's current balance in place of the historical running balance.
export function archivedSupplierPayment(receipt,statement){
 if(!receipt?.id||!receipt.supplierId||String(receipt.supplierId)!==String(statement?.supplierId)||!Array.isArray(statement.rows))return receipt;
 const posting=statement.rows.find(r=>!r.receiptRestricted&&!r.correction_for&&r.transaction?.kind==='supplier_payment'&&String(r.transaction.id)===String(receipt.id));
 if(!posting||receipt.accountCurrency!==posting.currency||receipt.accountRevision!=null&&String(receipt.accountRevision)!==String(posting.revision))return receipt;
 const {rows}=supplierAccount(statement,receipt.party,[],posting.revision);
 const entry=compactPeriod(rows).all.find(r=>r.id===posting.id);
 return withPostedBalances(receipt,entry);
}
export function compactPeriod(rows,from='',to='',category='all',query=''){
 let balance=0,opening=0;const period=[];
 const sorted=rows.map((r,index)=>({...r,_order:index})).sort((a,b)=>new Date(a.date)-new Date(b.date)||a._order-b._order);
 for(const r of sorted){const day=dateKey(r.date);if(to&&day>to)continue;balance=Math.round((balance+Number(r.effect))*100)/100;if(from&&day<from){opening=balance;continue;}period.push({...r,balance});}
 const matches=period.filter(r=>(category==='all'||r.category===category||category==='other'&&!['invoices','payments'].includes(r.category))&&(!query||[r.label,r.notes,r.receiptNo].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
 return {rows:matches,all:period,opening,balance,
  invoices:period.filter(r=>r.category==='invoices'&&!r.voided).reduce((s,r)=>s+r.amount,0),
  payments:period.filter(r=>r.category==='payments'&&(!r.voided||(to&&r.voidedAt&&dateKey(r.voidedAt)>to))).reduce((s,r)=>s+(r.mode==='payment_refund'?-r.amount:r.amount),0),
  originalOpening:period.filter(r=>r.category==='opening').reduce((s,r)=>s+r.effect,0)};
}
export function compactStatementBody(account,period,from,to,filters={}){
 const currency=account.currency,positive=period.rows.reduce((sum,r)=>sum+Math.max(0,Number(r.effect)),0),negative=period.rows.reduce((sum,r)=>sum+Math.max(0,-Number(r.effect)),0);
 return '<style>.partyReport table{border:1px solid #748ca0!important;margin:12px 0;table-layout:fixed}.partyReport th,.partyReport td{border:1px solid #9cabb6!important;padding:5px 4px;font-size:11px;line-height:1.6}.partyReport th{background:#dce9f6!important;color:#153f5b!important;font-weight:700!important}.partyReport td{color:#182e3a!important}.partyReport .description{text-align:right;white-space:pre-wrap}.partyReport .number{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}.partyReport .partyReportSummary{border:1px solid #9cabb6;background:#f1f7fa;padding:9px;line-height:1.9}.partyReport p{font-size:11px;line-height:1.8}</style><section class="partyReport">'+partyReportOverviewBody(account,period,from,to,filters)+'<h3>حركات الحساب المعروضة</h3><table data-pdf-paginate><colgroup><col style="width:12%"><col style="width:28%"><col style="width:15%"><col style="width:15%"><col style="width:15%"><col style="width:15%"></colgroup><thead><tr><th>التاريخ</th><th>البيان / رقم الوصل / الملاحظات</th><th>مبلغ الوصل</th><th>زيادة رصيد الحساب</th><th>تسديد / تخفيض</th><th>الرصيد بعد الحركة</th></tr></thead><tbody>'+period.rows.map(r=>'<tr><td>'+e(new Date(r.date).toLocaleDateString('en-GB',{timeZone:'Asia/Baghdad'}))+'</td><td class="description">'+e(r.label)+(r.receiptNo?' #'+e(r.receiptNo):'')+(r.notes?'<br>'+e(r.notes):'')+'</td><td class="number">'+money(r.amount,currency)+'</td><td class="number">'+money(Math.max(0,r.effect),currency)+'</td><td class="number">'+money(Math.max(0,-r.effect),currency)+'</td><td class="number">'+money(r.balance,currency)+'</td></tr>').join('')+'</tbody><tfoot><tr><th colspan="3">مجموع الحركات المعروضة</th><th>'+money(positive,currency)+'</th><th>'+money(negative,currency)+'</th><th>—</th></tr></tfoot></table><p>مجاميع الزيادة والتخفيض أعلاه تخص الصفوف المعروضة فقط. الرصيد بعد كل حركة يشمل جميع حركات الحساب حتى ذلك التاريخ.</p></section>';
}
export function compactMovementBody(account,row){
 return '<div class="meta"><div>'+e(account.name)+'</div><div>'+e(row.label)+'</div><div>عملة الحساب: '+e(account.currency)+' · '+unit(account.currency)+'</div><div>وصل #'+e(row.receiptNo||'—')+'</div><div>'+e(new Date(row.date).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}))+'</div>'+(row.original?.creatorPhone?'<div>صاحب الوصل: '+e(row.original.creatorName||'')+'</div><div>هاتف صاحب الوصل: '+phoneContactDocument(row.original.creatorPhone)+'</div>':'')+'</div><table><thead><tr><th>مبلغ الوصل</th><th>أثره على رصيد الحساب</th><th>الرصيد بعد الحركة</th></tr></thead><tbody><tr><td>'+money(row.amount,account.currency)+'</td><td>'+money(row.effect,account.currency)+'</td><td>'+money(row.balance,account.currency)+'</td></tr></tbody></table><p>الرصيد بعد الحركة: '+partyBalanceMeaning(account.type,row.balance)+'. '+partyBalanceLegend(account.type)+'</p><p>'+e(row.notes||'')+'</p>';
}
