'use client';
import {warrantyPolicy} from './warranty-utils.mjs';

function Term({label,value,onChange}){
 return <div className="warrantyTerm"><span>{label}</span>
  <div>
   <input aria-label={'مدة '+label} type="number" inputMode="numeric" min="0" step="1" value={value.duration??''}
    placeholder="بدون ضمان" onChange={e=>onChange({...value,duration:e.target.value})}/>
   <select aria-label={'وحدة '+label} value={value.unit||'months'} onChange={e=>onChange({...value,unit:e.target.value})}>
    <option value="days">يوم</option><option value="months">شهر</option><option value="years">سنة</option>
   </select>
  </div>
 </div>;
}

export function WarrantyToggle({value,items,onChange,compact=false}){
 return <label className="warrantyToggle">
  <input type="checkbox" aria-label="إضافة ضمان للفاتورة" checked={!!value?.enabled}
   onChange={e=>onChange({...warrantyPolicy(value,items),enabled:e.target.checked})}/>
  <span><b>{compact?'إضافة ضمان':'إضافة ضمان للفاتورة'}</b>
   {!compact&&<small>المواد والصيانة · يبدأ من تاريخ الوصل</small>}
  </span>
 </label>;
}

export function WarrantyFields({value,items,onChange}){
 if(!value?.enabled)return null;
 const w=warrantyPolicy(value,items);
 return <div className="warrantyFields">
  <p>يبدأ الضمان من تاريخ الوصل. اترك المدة فارغة أو صفرًا للمادة غير المشمولة.</p>
  {items.map((item,index)=><Term key={item.id} label={'ضمان '+(item.name||item.product_name)}
   value={w.items[index]} onChange={term=>onChange({...w,items:w.items.map((r,i)=>i===index?term:r)})}/>)}
  {!items.length&&<small>أضف المواد لتحديد ضمانها.</small>}
  <Term label="ضمان الصيانة" value={w.maintenance} onChange={maintenance=>onChange({...w,maintenance})}/>
  <label>شروط الضمان · اختياري
   <textarea aria-label="شروط الضمان" value={w.notes||''} maxLength={2000} onChange={e=>onChange({...w,notes:e.target.value})}/>
  </label>
  <small>المعاينة قبل الحفظ مسودة. رمز QR المعتمد يصدر مع الفاتورة المحفوظة.</small>
 </div>;
}

export default function WarrantyEditor(props){
 return <section className="warrantyEditor">
  <WarrantyToggle {...props}/>
  <WarrantyFields {...props}/>
 </section>;
}
