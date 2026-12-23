'use client';
import PhoneActions from './phone-actions';
import {useEffect,useId,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {materialQuantity} from './material-quantity.mjs';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {formatProfitFigure,profitMaterialLabels,receiptMargins,receiptProfitFigures,profitMaterialDocument} from './profit-material-document.mjs';
import {isExternalReset,resetLedgerNote} from './profit-insights.mjs';
import {money,dateKey,escapeHtml as e} from './supplier-utils.mjs';

export default function ProfitMovement({row,ownerId,a4,meta,lastExternalReset,companyBasis=false,margins,summary,amountMode='default'}){
 const [open,setOpen]=useState(false),[data,setData]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),id=useId();
 useEffect(()=>{if(!open||row.receiptRestricted)return;let live=true;setLoading(true);setError('');setData(null);
  supabase.rpc(companyBasis?'solar_company_profit_detail':'solar_profit_detail',{source_key:row.key,owner_id:ownerId}).then(({data,error})=>{if(!live)return;if(error){setError(error.message||'تعذر فتح تفاصيل الوصل.');return;}setData(data);}).catch(()=>{if(live)setError('تعذر الاتصال. أعد المحاولة.');}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[open,row.key,row.value,row.settled,row.available,row.receiptRestricted,ownerId,companyBasis,retry]);
 const invoice=data?.invoice,breakdown=data?.breakdown,isSale=!!breakdown,system=breakdown?.kind==='system',document=breakdown?profitMaterialDocument(breakdown,row,{margins,companyBasis,lastExternalReset}):null;
 const comparison=receiptMargins(breakdown,row,{margins,companyBasis});
 const materialLabels=breakdown&&profitMaterialLabels(breakdown);
 const external=row.kind==='external_adjustment';
 const adjustment=external&&(data?.movement?.adjustment||row.adjustment);
 const reset=isExternalReset({kind:row.kind,adjustment});
 const label=reset?'تسوية خارجية · تصفير الرصيد':external?'تعديل رصيد خارجي':row.label;
 const audit=adjustment?[
  [reset?'الرصيد قبل التسوية':'الرصيد قبل التعديل',adjustment.before],
  [reset?'الرصيد بعد التسوية':'الرصيد بعد التعديل',adjustment.after],
  [reset?'أثر التسوية على الرصيد':'فرق التعديل',adjustment.delta]
 ]:[];
 const movementLines=external?audit:[
  ['أثر الحركة',row.value],
  [companyBasis?'تسوية الحركة':lastExternalReset?'المسوّى داخليًا':'المسوّى سابقًا',row.settled],
  [companyBasis||lastExternalReset?'صافي أثر الحركة':'غير المسوّى',row.available]
 ];
 const note=lastExternalReset&&!external?resetLedgerNote:'';
 const detailDoc=data&&!isSale?a4('تفاصيل حركة أرباح','<div class="meta"><div>الحركة · '+e(label)+'</div><div>التاريخ · '+e(dateKey(row.date))+'</div></div>'+
  movementLines.map(([name,value])=>'<p>'+name+' <bdi dir="ltr">'+money(value)+'</bdi> د.ع</p>').join('')+
  (note?'<p class="notes">'+note+'</p>':'')+(invoice?.notes?'<p class="notes">'+e(invoice.notes)+'</p>':'')):'';
 const displayAmount=amountMode==='open'?row.available:reset?-adjustment.delta:external&&adjustment?adjustment.delta:amountMode==='earned'?row.value:row.available;
 const caption=external?(reset?(amountMode==='open'?'صافي أثر التسوية':'المبلغ المسوّى خارجيًا'):'أثر التعديل على الرصيد'):
  meta||(amountMode==='earned'?movementLines[2][0]+' '+money(row.available)+' د.ع':'');
 if(row.receiptRestricted||data?.receiptRestricted)return <article className="profitMovement profitMovementRestricted"><div className="profitMovementRestrictedHead"><span className="profitMovementIdentity"><b>أثر حسابي على أرباحك</b><small>{dateKey(row.date)}</small><small>المسوّى: {money(row.settled)} د.ع</small></span><strong className={Number(displayAmount)<0?'negative':''}><bdi dir="ltr">{money(displayAmount)}</bdi> <small>د.ع</small></strong></div></article>;
 if(row.kind==='personal_distribution')return <article className="profitMovement profitMovementRestricted"><div className="profitMovementRestrictedHead">
  <span className="profitMovementIdentity"><b>{row.label}</b><small>{dateKey(row.date)}</small><small>المبلغ المدفوع: <bdi>{money(row.settled)}</bdi> د.ع</small></span>
  <span>الأثر على المتاح <strong><bdi>{money(row.available)}</bdi> د.ع</strong></span>
 </div></article>;
 return <details className="profitMovement" open={open} onToggle={ev=>setOpen(ev.currentTarget.open)}><summary aria-controls={id} aria-label={external?'تفاصيل تسوية الأرباح الخارجية':'تفاصيل الوصل '+(row.receiptNo||row.label)}>{summary||<><span className="profitMovementIdentity"><b>{label}{row.deleted?' · حركة ملغاة':''}</b><small>{dateKey(row.date)}{row.receiptNo?' · #'+row.receiptNo:''}</small>{caption&&<small>{caption}</small>}</span><strong className={Number(displayAmount)<0?'negative':''}><bdi dir="ltr">{money(displayAmount)}</bdi> <small>د.ع</small></strong><span className="profitMovementArrow"><AppIcon name="chevron" size={18}/></span></>}</summary>
  <div id={id} className="profitMovementDetail">{loading&&<p role="status">جارٍ تحميل تفاصيل الفاتورة…</p>}{error&&<div role="alert"><p>{error}</p><button type="button" className="uiButton" onClick={()=>setRetry(n=>n+1)}>إعادة المحاولة</button></div>}{data&&<>
   <h3>{isSale?(system?'فاتورة بيع منظومة':'فاتورة بيع جملة'):external?label:'تفاصيل الحركة'}{row.receiptNo?' #'+row.receiptNo:''}</h3>
   {adjustment&&<div className="profitExternalAudit">
    <dl>{audit.map(([label,value])=><div key={label}><dt>{label}</dt><dd><bdi>{money(value)}</bdi> د.ع</dd></div>)}</dl>
    {adjustment.actorName&&<p>سجّل التعديل: {adjustment.actorName}</p>}{adjustment.note&&<p>{adjustment.note}</p>}
   </div>}
   {invoice&&<p className="profitMovementAuthor">{invoice.creatorName}{invoice.creatorPhone&&<> · <PhoneActions phone={invoice.creatorPhone} label={invoice.creatorName||'المسؤول'}/></>}</p>}
   {breakdown&&<><p className="profitMovementAuthor">{breakdown.party||'زبون نقدي'} · {breakdown.warehouseName}</p>{breakdown.responsibleName&&<p className="profitMovementAuthor">منشئ الوصل {breakdown.creatorName||'غير محدد'} · المسؤول عن الوصل {breakdown.responsibleName}</p>}<dl className="receiptProfitFigures">{receiptProfitFigures(breakdown).map(([key,label,value])=><div data-profit-component={key} key={key}><dt>{label}</dt><dd><bdi>{formatProfitFigure(key,value,money)}</bdi> د.ع</dd></div>)}</dl><p className="profitMovementBalance">{materialLabels.note}</p>
    {comparison.length>0&&<section className="receiptMargins"><h4>تفصيل ربح الفاتورة</h4>
     <dl>{comparison.map(([label,value])=><div key={label}><dt>{label}</dt><dd className={value<0?'negative':undefined}><bdi dir="ltr">{money(value)}</bdi> د.ع</dd></div>)}</dl>
    </section>}<div className="profitMovementTable"><table><thead><tr><th>المادة</th><th>العدد</th>{!system&&<th>سعر البيع / وحدة</th>}<th>{materialLabels.unit}</th><th>{materialLabels.line}</th>{!system&&<th>ربح الفقرة</th>}</tr></thead><tbody>{breakdown.items.map((item,index)=><tr key={item.id||index}><td><b>{item.name}</b><small>{[item.code&&'كود '+item.code,item.brand,item.category].filter(Boolean).join(' · ')}</small></td><td data-caption="العدد">{materialQuantity(item.qty)}</td>{!system&&<td data-caption="سعر بيع الوحدة">{item.unitPrice==null?'—':money(item.unitPrice)}</td>}<td data-caption={materialLabels.unit}>{formatMaterialUnitPrice(item.unitCost)}</td><td data-caption={materialLabels.line}>{formatMaterialUnitPrice(item.lineCost)}</td>{!system&&<td data-caption="ربح الفقرة">{item.lineProfit==null?'—':money(item.lineProfit)}</td>}</tr>)}</tbody></table></div></>}
   {data.transferred&&<p className="profitMovementBalance">ربح هذه الفاتورة محوّل إلى حسابك.</p>}{!isSale&&invoice?.notes&&<p>{invoice.notes}</p>}
   {!external&&<p className="profitMovementBalance">{movementLines.slice(1).map(([name,value])=><span key={name}>{name} <bdi dir="ltr">{money(value)}</bdi> د.ع </span>)}{note&&<><br/>{note}</>}</p>}
   <ReportActions enabled html={document?a4(document.title,document.body,document.total,document.subtitle):detailDoc} filename={'وصل-'+(row.receiptNo||'حركة-أرباح')}/>
  </>}</div>
 </details>;
}
