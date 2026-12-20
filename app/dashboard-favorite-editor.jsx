'use client';
import {useState} from 'react';
import AppIcon from './app-icons';
import WorkspaceDialog from './workspace-dialog';
import {sectionGroups} from './section-directory.mjs';
import {recentSections} from './recent-sections.mjs';
import {matchesSectionQuery} from './quick-search-utils.mjs';
import {normalizeSearch} from './party-search-utils.mjs';
import {favoriteLimit} from './dashboard-favorites.mjs';
import './dashboard-favorite-editor.css';

export default function DashboardFavoriteEditor({profile,labels,selected,onClose,onSave}){
 const [draft,setDraft]=useState(selected);
 const [recent]=useState(()=>recentSections(profile));
 const [query,setQuery]=useState('');
 const needle=normalizeSearch(query);
 const groups=sectionGroups.map(({title,ids})=>({
  title,
  ids:ids.filter(id=>labels.has(id)&&(needle
   ?normalizeSearch(title).includes(needle)||matchesSectionQuery(id,labels.get(id),needle)
   :!recent.includes(id)))
 })).filter(group=>group.ids.length>0);
 if(!needle&&recent.length)groups.unshift({title:'آخر الأقسام المستخدمة',ids:recent});
 function toggle(id){
  setDraft(current=>current.includes(id)?current.filter(item=>item!==id):current.length<favoriteLimit?[...current,id]:current);
 }
 return <WorkspaceDialog open title="الأقسام المفضلة" onClose={onClose} className="dashboardFavoriteDialog">
  <div className="favoriteEditorHint">
   <p>تظهر الاختصارات في الرئيسية على هذا الجهاز بترتيب اختيارك.</p>
   <label className="workspaceSectionSearch">
    <AppIcon name="search" size={18}/>
    <input aria-label="البحث عن قسم للمفضلة" type="search" autoComplete="off" maxLength={100} value={query} onChange={event=>setQuery(event.target.value)} placeholder="ابحث عن قسم…"/>
   </label>
   <div className="favoriteSelectionCount">
    <span role="status">{draft.length===favoriteLimit?'أزل اختياراً لإضافة قسم آخر':'الأقسام المحددة'}</span>
    <strong>{draft.length} من {favoriteLimit}</strong>
   </div>
   {!!draft.length&&<div className="favoriteSelection" aria-label="الاختصارات المحددة">
    {draft.map(id=><button type="button" key={id} aria-label={'إزالة '+labels.get(id)+' من المفضلة'} onClick={()=>toggle(id)}>
     {labels.get(id)}<AppIcon name="close" size={14}/>
    </button>)}
   </div>}
  </div>
  <div className="favoriteEditorList" key={needle}>
   {groups.map(group=><fieldset key={group.title}>
    <legend>{group.title}</legend>
    {group.ids.map(id=>{
     const selected=draft.includes(id),disabled=!selected&&draft.length===favoriteLimit;
     return <label key={id} className="favoriteChoice" data-selected={selected} data-disabled={disabled}>
      <AppIcon name={id} size={20}/>
      <span>{labels.get(id)}</span>
      <input type="checkbox" checked={selected} onChange={()=>toggle(id)} disabled={disabled}/>
     </label>;
    })}
   </fieldset>)}
   {!groups.length&&<p role="status">لا يوجد قسم مطابق لبحثك.</p>}
  </div>
  <div className="favoriteEditorActions">
   <button type="button" onClick={()=>onSave(draft)}><AppIcon name="check" size={18}/>حفظ المفضلة</button>
   <button type="button" onClick={onClose}>إلغاء</button>
  </div>
 </WorkspaceDialog>;
}
