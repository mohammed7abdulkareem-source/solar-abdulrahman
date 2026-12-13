'use client';
import {createContext,useCallback,useContext,useEffect,useState} from 'react';
import {supabase} from './supabase';
import AppIcon from './app-icons';
import {defaultSectionLayout,orderedSections,moveSection} from './section-layout-utils.mjs';
export const SectionLayoutContext=createContext(null);
const readLayout=()=>supabase.rpc('solar_section_layout',{action:'get'});
export function startSectionLayout(userId){
 const start={userId};
 start.request=readLayout().then(result=>{
  if(!result.error)start.layout={...defaultSectionLayout,...result.data};
  return result;
 }).catch(error=>({error}));
 return start;
}
export function useSectionLayout(userId,layoutStart){
 const shared=useContext(SectionLayoutContext),inherited=shared?.userId===userId?shared:null;
 const [initial]=useState(()=>layoutStart?.current?.userId===userId?layoutStart.current:null);
 const [revision,reload]=useState(0);
 const refresh=useCallback(()=>reload(v=>v+1),[]);
 const [layout,updateLayout]=useState(initial?.layout||defaultSectionLayout),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const setLayout=useCallback(next=>{updateLayout(next);window.dispatchEvent(new CustomEvent('solar-section-layout',{detail:{userId,layout:next}}));},[userId]);
 useEffect(()=>{if(inherited)return;let live=true;setLoading(true);setError('');
  const receive=e=>{if(e.detail?.userId===userId)updateLayout(current=>e.detail.layout.revision>=current.revision?e.detail.layout:current);};window.addEventListener('solar-section-layout',receive);
  if(initial&&layoutStart?.current===initial)layoutStart.current=null;
  const request=revision===0&&initial?initial.request:readLayout();
  request.then(({data,error})=>{if(live){if(error)setError('تعذر تحميل ترتيب الأقسام.');else{updateLayout(current=>data.revision>=current.revision?{...defaultSectionLayout,...data}:current);setError('');}}}).catch(()=>live&&setError('تعذر تحميل ترتيب الأقسام.')).finally(()=>live&&setLoading(false));return()=>{live=false;window.removeEventListener('solar-section-layout',receive);};},[userId,!!inherited,revision,initial,layoutStart]);
 return inherited||{layout,setLayout,error,setError,loading,refresh};
}

export default function SectionLayoutEditor({layout,rows,onSaved,onCancel}){
 const [mobile,setMobile]=useState(layout.mobileColumns),[desktop,setDesktop]=useState(layout.desktopColumns),[order,setOrder]=useState(()=>orderedSections(rows,layout.order).map(r=>r[0])),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dragging,setDragging]=useState(''),[picked,setPicked]=useState('');
 const names=new Map(rows);
 function move(from,to){setOrder(list=>moveSection(list,from,to));setPicked('');}
 async function save(){if(busy)return;setBusy(true);setError('');try{const {data,error}=await supabase.rpc('solar_section_layout',{action:'save',payload:{mobileColumns:Number(mobile),desktopColumns:Number(desktop),order,expectedRevision:layout.revision}});if(error)throw error;onSaved(data);}catch(e){setError(e.message||'تعذر حفظ الترتيب. حاول مجددًا.');}finally{setBusy(false);}}
 return <section className="sectionLayoutEditor" aria-label="تخصيص أقسام البرنامج"><header><div><h2>رتّب أقسامك</h2><p>اختر عدد الأعمدة، ثم اختر أيقونة ومكانها الجديد، أو اسحبها.</p></div><button type="button" disabled={busy} aria-label="إغلاق تخصيص الأقسام" onClick={onCancel}>×</button></header><fieldset disabled={busy}><div className="sectionColumnChoices"><label>أعمدة الموبايل<select aria-label="أعمدة الموبايل" value={mobile} onChange={e=>setMobile(Number(e.target.value))}>{Array.from({length:7},(_,i)=><option value={i+1} key={i}>{i+1} · {['أحادي','ثنائي','ثلاثي','رباعي','خماسي','سداسي','سباعي'][i]}</option>)}</select></label><label>أعمدة اللاب توب<select aria-label="أعمدة اللاب توب" value={desktop} onChange={e=>setDesktop(Number(e.target.value))}>{Array.from({length:7},(_,i)=><option value={i+1} key={i}>{i+1} · {['أحادي','ثنائي','ثلاثي','رباعي','خماسي','سداسي','سباعي'][i]}</option>)}</select></label></div><p className="sectionMoveHint" role="status">{picked?'اضغط على القسم الذي تريد النقل إلى مكانه.':'يمكنك أيضًا استعمال أزرار التقديم والتأخير بجانب كل قسم.'}</p><ol className="sectionReorderList">{order.map((id,index)=><li key={id} className={picked===id?'picked':''} draggable={!busy} onDragStart={e=>{setDragging(id);e.dataTransfer.setData('text/plain',id);e.dataTransfer.effectAllowed='move';}} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='move';}} onDrop={e=>{e.preventDefault();move(dragging||e.dataTransfer.getData('text/plain'),id);setDragging('');}} onDragEnd={()=>setDragging('')}><button type="button" className="sectionMovePick" aria-pressed={picked===id} aria-label={'اختيار مكان '+names.get(id)} onClick={()=>{if(picked&&picked!==id)move(picked,id);else setPicked(picked===id?'':id);}}><span className="sectionMovePosition">{index+1}</span><AppIcon name={id} size={17}/><b>{names.get(id)}</b></button><button type="button" aria-label={'تقديم '+names.get(id)} disabled={!index} onClick={()=>move(id,order[index-1])}>↑</button><button type="button" aria-label={'تأخير '+names.get(id)} disabled={index===order.length-1} onClick={()=>move(id,order[index+1])}>↓</button></li>)}</ol></fieldset>{error&&<p role="alert" className="accountAlert error">{error}</p>}<div className="sectionLayoutActions"><button type="button" disabled={busy} className="premiumButton primary" onClick={save}>{busy?'جاري حفظ الترتيب…':'حفظ ترتيب الأقسام'}</button><button type="button" disabled={busy} onClick={()=>{setMobile(3);setDesktop(6);setOrder(rows.map(r=>r[0]));setPicked('');}}>الترتيب الافتراضي</button><button type="button" disabled={busy} onClick={onCancel}>إلغاء</button></div><small>يُحفظ الترتيب لحسابك على أجهزتك. لا يغيّر صلاحيات الأقسام.</small></section>;
}
