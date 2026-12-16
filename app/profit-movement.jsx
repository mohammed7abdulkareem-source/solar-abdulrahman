'use client';
import PhoneActions from './phone-actions';
import {useEffect,useId,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import {formatMaterialUnitPrice} from './system-pricing-utils.mjs';
import {profitMaterialLabels,receiptMargins,receiptProfitFigures,profitMaterialDocument} from './profit-material-document.mjs';
import {money,dateKey,escapeHtml as e} from './supplier-utils.mjs';

export default function ProfitMovement({row,ownerId,a4,meta,companyBasis=false,margins,amountMode='default'}){
 const [open,setOpen]=useState(false),[data,setData]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),id=useId();
 useEffect(()=>{if(!open||row.receiptRestricted)return;let live=true;setLoading(true);setError('');setData(null);
  supabase.rpc(companyBasis?'solar_company_profit_detail':'solar_profit_detail',{source_key:row.key,owner_id:ownerId}).then(({data,error})=>{if(!live)return;if(error){setError(error.message||'تعذر فتح تفاصيل الوصل.');return;}setData(data);}).catch(()=>{if(live)setError('تعذر الاتصال. أعد المحاولة.');}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[open,row.key,row.value,row.settled,row.available,row.receiptRestricted,ownerId,companyBasis,retry]);
 const invoice=data?.invoice,breakdown=data?.breakdown,isSale=!!breakdown,system=breakdown?.kind==='system',document=breakdown?profitMaterialDocument(breakdown,row,{margins,companyBasis}):null;
 const comparison=receiptMargins(breakdown,row,{margins,companyBasis});
 const materialLabels=breakdown&&profitMaterialLabels(breakdown);
 const external=row.kind==='external_adjustment';
 const adjustment=external&&(data?.movement?.adjustment||row.adjustment);
 const detailDoc=data&&!isSale?a4('تفاصيل حركة أرباح','<div class="meta"><div>الحركة: '+e(row.label)+'</div><div>التاريخ: '+e(dateKey(row.date))+'</div></div><p>الربح / الأثر: '+money(row.value)+' د.ع</p><p>المسوّى سابقاً: '+money(row.settled)+' د.ع</p><p>غير المسوّى: '+money(row.available)+' د.ع</p>'+(invoice?.notes?'<p class="notes">'+e(invoice.notes)+'</p>':'')):'';
 const displayAmount=amountMode==='earned'&&!external?row.value:external&&adjustment&&amountMode!=='open'?adjustment.delta:row.available;
 if(row.receiptRestricted||data?.receiptRestricted)return <article className="profitMovement profitMovementRestricted"><div className="profitMovementRestrictedHead"><span className="profitMovementIdentity"><b>أثر حسابي على أرباحك</b><small>{dateKey(row.date)}</small><small>المسوّى: {money(row.settled)} د.ع</small></span><strong className={Number(displayAmount)<0?'negative':''}><bdi dir="ltr">{money(displayAmount)}</bdi> <small>د.ع</small></strong></div></article>;
 if(row.kind==='personal_distribution')return <article className="profitMovement profitMovementRestricted"><div className="profitMovementRestrictedHead">
  <span className="profitMovementIdentity"><b>{row.label}</b><small>{dateKey(row.date)}</small><small>المبلغ المدفوع: <bdi>{money(row.settled)}</bdi> د.ع</small></span>
  <span>الأثر على المتاح <strong><bdi>{money(row.available)}</bdi> د.ع</strong></span>
 </div></article>;
 return <details className="profitMovement" open={open} onToggle={ev=>setOpen(ev.currentTarget.open)}><summary aria-controls={id} aria-label={external?'تفاصيل تسوية الأرباح الخارجية':'تفاصيل الوصل '+(row.receiptNo||row.label)}><span className="profitMovementIdentity"><b>{row.label}{row.deleted?' · حركة ملغاة':''}</b><small>{dateKey(row.date)}{row.receiptNo?' · #'+row.receiptNo:''}</small>{meta&&<small>{meta}</small>}</span><strong className={Number(displayAmount)<0?'negative':''}><bdi dir="ltr">{money(displayAmount)}</bdi> <small>د.ع</small></strong><span className="profitMovementArrow"><AppIcon name="chevron" size={18}/></span></summary>
  <div id={id} className="profitMovementDetail">{loading&&<p role="status">جارٍ تحميل تفاصيل الفاتورة…</p>}{error&&<div role="alert"><p>{error}</p><button type="button" className="uiButton" onClick={()=>setRetry(n=>n+1)}>إعادة المحاولة</button></div>}{data&&<>
   <h3>{isSale?(system?'فاتورة بيع منظومة':'فاتورة بيع جملة'):external?'تسوية أرباح خارجية':'تفاصيل الحركة'}{row.receiptNo?' #'+row.receiptNo:''}</h3>
   {adjustment&&<div className="profitExternalAudit">
    <dl>{[['الرصيد قبل التعديل',adjustment.before],['الرصيد بعد التعديل',adjustment.after],['فرق التعديل',adjustment.delta]].map(([label,value])=><div key={label}><dt>{label}</dt><dd><bdi>{money(value)}</bdi> د.ع</dd></div>)}</dl>
    {adjustment.actorName&&<p>سجّل التعديل: {adjustment.actorName}</p>}{adjustment.note&&<p>{adjustment.note}</p>}
   </div>}
   {invoice&&<p className="profitMovementAuthor">{invoice.creatorName}{invoice.creatorPhone&&<> · <PhoneActions phone={invoice.creatorPhone} label={invoice.creatorName||'المسؤول'}/></>}</p>}
   {breakdown&&<><p className="profitMovementAuthor">{breakdown.party||'زبون نقدي'} · {breakdown.warehouseName}</p>{breakdown.responsibleName&&<p className="profitMovementAuthor">منشئ الوصل {breakdown.creatorName||'غير محدد'} · المسؤول عن الوصل {breakdown.responsibleName}</p>}<dl className="receiptProfitFigures">{receiptProfitFigures(breakdown).map(([key,label,value])=><div data-profit-component={key} key={key}><dt>{label}</dt><dd><bdi>{money(value)}</bdi> د.ع</dd></div>)}</dl><p className="profitMovementBalance">{materialLabels.note}</p>
    {comparison.length>0&&<section className="receiptMargins"><h4>تفصيل ربح الفاتورة</h4>
     <dl>{comparison.map(([label,value])=><div key={label}><dt>{label}</dt><dd className={value<0?'negative':undefined}><bdi dir="ltr">{money(value)}</bdi> د.ع</dd></div>)}</dl>
    </section>}<div className="profitMovementTable"><table><thead><tr><th>المادة</th><th>العدد</th>{!system&&<th>سعر البيع / وحدة</th>}<th>{materialLabels.unit}</th><th>{materialLabels.line}</th>{!system&&<th>ربح الفقرة</th>}</tr></thead><tbody>{breakdown.items.map((item,index)=><tr key={item.id||index}><td><b>{item.name}</b><small>{[item.code&&'كود '+item.code,item.brand,item.category].filter(Boolean).join(' · ')}</small></td><td data-caption="العدد">{formatMaterialUnitPrice(item.qty)}</td>{!system&&<td data-caption="سعر بيع الوحدة">{formatMaterialUnitPrice(item.unitPrice)}</td>}<td data-caption={materialLabels.unit}>{formatMaterialUnitPrice(item.unitCost)}</td><td data-caption={materialLabels.line}>{item.lineCost==null?'—':money(item.lineCost)}</td>{!system&&<td data-caption="ربح الفقرة">{item.lineProfit==null?'—':money(item.lineProfit)}</td>}</tr>)}</tbody></table></div></>}
   {data.transferred&&<p className="profitMovementBalance">ربح هذه الفاتورة محوّل إلى حسابك.</p>}{!isSale&&invoice?.notes&&<p>{invoice.notes}</p>}<p className="profitMovementBalance">المسوّى سابقاً: <b>{money(row.settled)}</b> · غير المسوّى: <b>{money(row.available)} د.ع</b></p>
   <ReportActions enabled html={document?a4(document.title,document.body,document.total,document.subtitle):detailDoc} filename={'وصل-'+(row.receiptNo||'حركة-أرباح')}/>
  </>}</div>
 </details>;
}
