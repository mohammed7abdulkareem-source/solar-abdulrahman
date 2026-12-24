'use client';
import {Children,useEffect,useRef,useState} from 'react';
import {wholesaleListLabel} from './price-lists.mjs';
import AppIcon from './app-icons';
import {useInvoiceOperation} from './operation-controls';
import {normalizeSearch} from './party-search-utils.mjs';
import MoneyInput from './money-input';
import {formatMoney} from './money-format.mjs';
import {moneyInput} from './supplier-utils.mjs';
import ReportActions from './report-actions';
import {belowSystemMinimum,formatMaterialUnitPrice} from './system-pricing-utils.mjs';
const number=value=>Number(value||0).toLocaleString('en-US',{maximumFractionDigits:2});
export function InvoiceShell({title,header,checkoutIntro,operation,children,saving=false,editing=null,className='',currency='IQD',kind='sale'}){
 const {paused,reload}=useInvoiceOperation(kind,operation);
 const all=Children.toArray(children),checkout=all.filter(c=>[InvoiceSummary,InvoiceActions].includes(c.type)),body=all.filter(c=>!checkout.includes(c));
 return <section className={'invoiceWorkspace '+className} aria-label={title}>{header||<header className="deskHeader"><div><small>المبيعات والمشتريات / {editing?'مراجعة الفاتورة':'فاتورة جديدة'}</small><h1>{title}</h1></div><div className="deskHeaderMeta"><span>{editing?'تعديل فاتورة #'+editing.number:'فاتورة جديدة'}</span><time>{new Date(editing?.date||Date.now()).toLocaleDateString('en-GB',{timeZone:'Asia/Baghdad'})}</time><span>{currency==='USD'?'الدولار الأمريكي · USD':'الدينار العراقي · IQD'}</span></div></header>}{paused&&<div className="operationPausedNotice" role="alert"><div><b>{kind==='purchase'?'الشراء متوقف مؤقتًا':'البيع متوقف مؤقتًا'}</b><span>أوقفت الإدارة هذا القسم مؤقتًا.</span></div><button type="button" onClick={reload}>تحديث الحالة</button></div>}<fieldset className="deskForm" disabled={saving||paused}><div className="deskMain">{body}</div>{checkout.length>0&&<aside className="deskCheckout">{checkoutIntro??<h2>ملخص الفاتورة</h2>}{checkout}</aside>}</fieldset></section>;
}
export function InvoiceField({label,children,className=''}){return <div className={'deskField '+className}><div className="deskLabel">{label}</div>{children}</div>}
export function InvoiceCatalog({products,items,query,placeholder="ابحث عن اسم المادة أو الكود…",onQuery,onAdd,availableOnly=false}){
 const [open,setOpen]=useState(false),words=normalizeSearch(query).split(/\s+/).filter(Boolean),matches=!open?[]:products.filter(p=>{const text=normalizeSearch([p.name,p.code,p.brand,p.category].join(' '));return (!availableOnly||Number(p.qty)>0)&&words.every(w=>text.includes(w));});
 function add(p){onAdd(p);setOpen(false);onQuery('');}
 return <aside className="deskCatalog" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setOpen(false);}}><div className="deskCatalogSearch"><AppIcon name="search" size={18}/><input data-invoice-search aria-label="البحث عن مادة" onFocus={()=>setOpen(true)} onKeyDown={e=>{if(e.key==='Escape')setOpen(false);if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();const first=matches.find(p=>!items.some(i=>i.id===p.id));if(first)add(first);}}} value={query} onChange={e=>{onQuery(e.target.value);setOpen(true);}} placeholder={placeholder}/><button type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><AppIcon name="add" size={17}/>إضافة مادة</button></div>{open&&<div className="deskCatalogList">{matches.map(p=>{const added=items.some(i=>i.id===p.id);return <button type="button" className="deskProduct" key={p.id} disabled={added} onMouseDown={e=>e.preventDefault()} onClick={()=>add(p)} aria-label={'إضافة '+p.name}><span className="deskProductMark"><AppIcon name="package" size={20}/></span><span><b>{p.name}</b><small>{[p.brand,p.category,p.code].filter(Boolean).join(' · ')} · المتوفر {number(p.qty)}</small></span><span className="deskAdd">{added?'مضاف':'+ إضافة'}</span></button>;})}{!matches.length&&<p className="deskEmptySmall">{availableOnly?'لا توجد مواد متوفرة مطابقة في المخزن المختار':products.length?'لا توجد مادة مطابقة للبحث':'لا توجد مواد مسجلة'}</p>}</div>}</aside>;
}
const wholesaleReasons={required:'حد أدنى',override:'بيع حر للحساب',outside_scope:'غير ملزم لهذا الحساب',unmarked:'بيع حر للمادة',historical:'اتفاق سابق',disabled:'البيع حر'};

function WholesaleMaterialPrice({item,rule,error,onEdit}){
 if(!rule)return <small className="deskWholesalePrice">{error?'تعذّر تحديث سعر المادة':'جاري تحميل سعر المادة…'}</small>;
 const reference=rule.suggested===rule.price;
 const unit=<strong data-testid={'approved-material-price-'+item.id}>{rule.price==null?'غير متاح':<><bdi>{formatMaterialUnitPrice(rule.price)}</bdi> د.ع</>}</strong>;
 return <small className={'deskWholesalePrice'+(rule.required?' required':'')} data-tier={rule.wholesaleTier}>
  <span>{wholesaleListLabel(rule.wholesaleTier)} · {rule.historical?'السعر الحالي':'السعر المعتمد'}</span>
  {reference?<span data-testid={'wholesale-minimum-'+item.id}>{unit}</span>:unit}
  {rule.price!=null&&<em>{rule.automatic?'حسب الكلفة الحالية':'سعر محدد'}</em>}
  <em>{wholesaleReasons[rule.reason]}</em>
  {!reference&&<span>سعر قابل للإدخال <strong data-testid={'wholesale-minimum-'+item.id}><bdi>{number(rule.suggested)}</bdi> د.ع</strong></span>}
  {rule.price!=null&&(item.price===''||Number(item.price)!==rule.suggested)&&<button type="button" className="deskUseWholesalePrice" aria-label={'استخدام السعر المقرر — '+item.name} onClick={()=>onEdit(item.id,'price',String(rule.suggested),true)}>استخدام السعر المقرر</button>}
 </small>;
}

export function InvoiceItems({items,products,kind,onEdit,onRemove,landed,average,conversionPending=false,currency='IQD',wholesalePricing=null,materialPricesReady=true,materialPriceError=''}){
 const system=kind==='system',tableRef=useRef(null),previousIds=useRef(new Set(items.map(i=>i.id)));
 useEffect(()=>{const added=items.find(i=>!previousIds.current.has(i.id));previousIds.current=new Set(items.map(i=>i.id));if(added){const input=Array.from(tableRef.current?.querySelectorAll('[data-quantity-id]')||[]).find(el=>el.dataset.quantityId===String(added.id));input?.focus({preventScroll:true});input?.select();input?.closest('tr')?.scrollIntoView({block:'nearest'});}},[items]);
 const advance=(e,price=false)=>{if(e.key!=='Enter'||e.nativeEvent.isComposing)return;e.preventDefault();const next=price?e.currentTarget.closest('tr')?.querySelector('[data-invoice-price]'):e.currentTarget.closest('.invoiceWorkspace')?.querySelector('[data-invoice-search]');next?.focus({preventScroll:price});next?.select();};
 return <section className="deskItems" ref={tableRef}><div className="deskSectionTitle"><h2>{system?'مواد المنظومة · مفرد':kind==='sale'?'مواد الفاتورة · جملة':'مواد الفاتورة'}</h2><span>{items.length} صنف</span></div>{!items.length?<div className="deskEmpty"><span aria-hidden="true"><AppIcon name="receipt" size={30}/></span><h3>ابدأ بإضافة المواد</h3><p>اختر المادة من القائمة، ثم أدخل الكمية{system?'':' والسعر'}.</p></div>:<table className="deskTable"><thead><tr><th>#</th><th>المادة</th><th>المتوفر</th><th>الكمية</th><th>{system?'سعر المادة':kind==='purchase'?'سعر الشراء '+(currency==='USD'?'$':'د.ع'):'سعر المادة د.ع'}</th><th>المجموع</th><th><span className="deskSrOnly">حذف</span></th></tr></thead><tbody>{items.map((i,index)=>{const stock=Number(products.find(p=>p.id===i.id)?.qty||0),over=kind!=='purchase'&&Number(i.qty)>stock,pricing=kind==='sale'?wholesalePricing?.get(String(i.id)):null,belowPrice=!!pricing?.required&&pricing.price!==null&&i.price!==''&&i.price!=null&&belowSystemMinimum(i.price,pricing.price);return <tr key={i.id} className={over?'deskOver':''}><td className="deskIndex">{index+1}</td><td className="deskMaterial"><b dir="auto">{i.name}</b><div className="deskProductDetails"><small className="deskProductIdentity">{[i.brand,i.category,i.code&&'كود '+i.code].filter(Boolean).join(' · ')}</small><small className="deskInlineStock">المتوفر <bdi>{number(stock)}</bdi></small></div>{kind==='sale'&&<>
  {!i.personalPriceBasis&&<small className="deskUnitCost">كلفة الوحدة <bdi>{i.cost==null?'—':formatMaterialUnitPrice(i.cost)}</bdi>{i.cost!=null&&' د.ع'}</small>}
  <WholesaleMaterialPrice item={i} rule={pricing} error={materialPriceError} onEdit={onEdit}/>
 </>}{belowPrice&&<small className="deskWholesaleWarning" role="alert">أقل سعر مسموح {number(pricing.suggested)} د.ع. ارفع السعر إلى هذا المبلغ أو أعلى.</small>}{kind==='purchase'&&<small className="deskLanded">{conversionPending?'كلفة الوحدة بانتظار سعر الصرف':i.price!==''&&i.price!=null&&Number.isFinite(Number(i.price))&&Number(i.price)>=0&&Number(i.qty)>0?<>واصل المخزن: {formatMaterialUnitPrice(landed(i))} د.ع / وحدة</>:Number(i.cost)>0?<>كلفة المخزن الحالية: {formatMaterialUnitPrice(i.cost)} د.ع / وحدة</>:<>واصل المخزن: يُحسب بعد إدخال العدد والسعر</>}</small>}{average&&average(i)!=null&&<small>متوسط الكلفة بعد الشراء: {formatMaterialUnitPrice(average(i))} د.ع / وحدة</small>}{over&&<small className="deskWarning">الكمية أكبر من المتوفر</small>}</td><td data-label="المتوفر" className="deskStock">{number(stock)}</td><td className="deskQuantity" data-label="الكمية"><input data-quantity-id={i.id} onKeyDown={e=>advance(e,!system)} aria-label={'الكمية — '+i.name} inputMode="decimal" value={i.qty} aria-invalid={over} onChange={e=>onEdit(i.id,'qty',moneyInput(e.target.value))}/></td><td className="deskUnitPrice" data-label={system?'سعر المادة':kind==='purchase'?'سعر الشراء '+(currency==='USD'?'$':'د.ع'):'سعر المادة د.ع'}>{system?<b data-testid={'system-material-price-'+i.id}>{i.materialPrice!=null?formatMaterialUnitPrice(i.materialPrice):materialPriceError?'تعذّر التحديث':!materialPricesReady?'جاري التحميل…':'غير معروض في الوصل'}</b>:<MoneyInput currency={currency} aria-invalid={belowPrice||undefined} data-invoice-price onKeyDown={e=>advance(e)} aria-label={(kind==='purchase'?'سعر الشراء — ':'سعر المادة — ')+i.name} inputMode="decimal" value={i.price??''} onChange={value=>onEdit(i.id,'price',value)}/>}</td><td className="deskLineSum" data-label="المجموع"><b data-unit={kind==='purchase'?(currency==='USD'?'$':'د.ع'):undefined}>{system?i.materialPrice==null?'—':formatMaterialUnitPrice(Number(i.qty||0)*Number(i.materialPrice)):formatMoney(Number(i.qty||0)*Number(i.price||0),currency)}</b></td><td className="deskRemoveCell"><button type="button" className="deskRemove" aria-label={'حذف '+i.name} onClick={()=>onRemove(i.id)}>×</button></td></tr>})}</tbody></table>}</section>;
}
export function InvoiceSummary({entries,total,label='الإجمالي',empty=false,currency='IQD',secondary=''}){const [expanded,setExpanded]=useState(false);return <div className="deskSummary"><button type="button" className="deskSummaryToggle" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'إخفاء التفاصيل':'تفاصيل المجموع'}<AppIcon name="chevron" size={13}/></button><div className="deskSummaryDetails" data-expanded={expanded}>{entries.map(([title,value])=><div key={title} data-summary-label={title}><span>{title}</span><b>{value}</b></div>)}</div><div className="deskGrand"><span>{label}</span><strong>{empty?'—':formatMoney(total,currency)} <small>{currency==='USD'?'$':'د.ع'}</small></strong>{secondary&&<small className="deskBaseTotal">{secondary}</small>}</div></div>;}
// Generating document pages is expensive. Keep it out of the purchase
// editor's keystroke path until the user requests the draft.
function DraftExport({title="معاينة وطباعة الفاتورة",getHtml,enabled,disabledNotice,filename}){
 const [open,setOpen]=useState(false);
 return <details className="purchaseDraftExport" onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><AppIcon name="printer" size={17}/>{title}<AppIcon name="chevron" size={16}/></summary>
  {open&&<ReportActions enabled={enabled} disabledNotice={disabledNotice} html={enabled?getHtml():''} filename={filename}/>}
 </details>;
}

export function InvoiceActions({saving,draftTitle,saveHint,saveDisabled=false,onSave,saveLabel='حفظ الوصل',onPreview,onPdf,onShare,onClear,onCancel,documentHtml='',documentName='فاتورة',documentEnabled=true,documentNotice='',children}){
 const enabled=!saving&&documentEnabled;
 return <>
  {saveHint}
  <div className="deskActions">
   <button type="button" className="deskSave" onClick={onSave} disabled={saving||saveDisabled}><AppIcon name="check" size={16}/>{saving?'جاري الحفظ…':saveLabel}</button>
   {onCancel&&<button type="button" className="deskCancel" onClick={onCancel}>إلغاء التعديل</button>}
   {!documentHtml&&<>
    <button type="button" onClick={onPreview}>معاينة A4</button>
    <button type="button" onClick={onPdf}>حفظ PDF</button>
    <button type="button" onClick={onShare}>مشاركة</button>
   </>}
   {onClear&&<button type="button" className="deskClear" onClick={onClear}>تفريغ الفاتورة</button>}
  </div>
  {typeof documentHtml==='function'?
   <DraftExport title={draftTitle} key={documentName} enabled={enabled} disabledNotice={documentNotice||undefined} getHtml={documentHtml} filename={documentName}/>:
   documentHtml&&<ReportActions enabled={enabled} disabledNotice={documentNotice||undefined} html={documentHtml} filename={documentName}/>}
  {children&&<details className="deskMore"><summary>خيارات نسخة المخزن</summary><div className="deskCopyActions">{children}</div></details>}
 </>;
}
