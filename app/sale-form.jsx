'use client';
import {useId,useState} from 'react';
import AppIcon from './app-icons';
import {WarrantyToggle,WarrantyFields} from './warranty-editor';
import MoneyInput from './money-input';
import {materialItemTotal} from './material-quantity.mjs';
import {formatMoney} from './money-format.mjs';
import './system-sale-form.css';
import './system-materials.css';
import './sale-form.css';

export function SaleHeading({title,editing}){
 return <header className="saleHeading">
  <div>
   <AppIcon name={editing?'edit':'receipt'} size={20}/>
   <h1>{title}{editing&&<> <bdi dir="ltr">#{editing.number}</bdi></>}</h1>
  </div>
  <time>{new Date(editing?.date||Date.now()).toLocaleDateString('en-GB',{timeZone:'Asia/Baghdad'})}</time>
 </header>;
}

export function StepHeading({number,title,complete,priceWarning,aside}){
 return <div className="systemFormHeading">
  <span>{number}</span>
  <h2 id={'system-title-'+number}>{title}</h2>
  {aside}
  {priceWarning?<small className="systemPriceCaution"><AppIcon name="info" size={15}/>تنبيه</small>
   :complete&&<small><AppIcon name="check" size={15}/>مكتمل</small>}
 </div>;
}

export function SaleStep({number,title,complete,priceWarning,className='',aside,children}){
 return <section id={'system-step-'+number} tabIndex={-1} aria-labelledby={'system-title-'+number} className={'systemFormStep '+className}>
  <StepHeading number={number} title={title} complete={complete} priceWarning={priceWarning} aside={aside}/>
  {children}
 </section>;
}

// Keep the actual amount in the invoice state. A restored draft or a saved
// charge must be visible even before this control has been touched.
export function SaleOptions({items,warranty,onWarranty,notes,onNotes,notesLabel='ملاحظات الفاتورة',expense,children}){
 const [entering,setEntering]=useState(false);
 const id=useId();
 const enabled=entering||!!Number(expense?.value);
 const removed=Number(expense?.original)>0&&!Number(expense?.value);
 function toggle(checked){
  setEntering(checked);
  if(!checked)expense.onChange('');
 }
 return <div className="saleOptions">
  <div className="saleOptionGrid">
   {expense&&<label className="saleOption">
    <input type="checkbox" checked={enabled} aria-label={expense.label}
     aria-controls={enabled?id:undefined} onChange={e=>toggle(e.target.checked)}/>
    <span>{expense.label}</span>
   </label>}
   <WarrantyToggle compact items={items} value={warranty} onChange={onWarranty}/>
   {expense&&enabled&&<div className="saleExpenseBody" id={id}>
    <label>
     <span>{expense.inputLabel} · د.ع</span>
     <MoneyInput aria-label={expense.inputLabel} value={expense.value} placeholder="0"
      onChange={value=>{setEntering(true);expense.onChange(value);}}/>
    </label>
    {children}
   </div>}
   {removed&&<div className="saleExpenseUndo" role="status">
    <span>سيُحذف مبلغ <bdi>{formatMoney(expense.original)} د.ع</bdi> عند الحفظ.</span>
    <button type="button" onClick={()=>expense.onChange(String(expense.original))}>تراجع</button>
   </div>}
   <WarrantyFields items={items} value={warranty} onChange={onWarranty}/>
  </div>
  <textarea className="saleNotes" aria-label={notesLabel} rows={1} maxLength={4000}
   placeholder="ملاحظات الفاتورة (اختياري)" value={notes} onChange={e=>onNotes(e.target.value)}/>
 </div>;
}

export function SaleTotals({items,total,empty=false}){
 const quantity=materialItemTotal(items.map(({qty})=>({qty:qty||0})));
 const price=empty?'—':formatMoney(total);
 return <div className="deskGrand saleTotals" data-long={price.length+quantity.length>14} aria-live="polite" aria-atomic="true">
  <div><span>السعر الإجمالي</span><strong><bdi dir="ltr">{price}</bdi> <small>د.ع</small></strong></div>
  <div><span>العدد الكلي</span><strong><bdi dir="ltr">{quantity}</bdi></strong></div>
 </div>;
}
