'use client';
import {useMemo,useState} from 'react';
import AppIcon from './app-icons';
import ReportActions from './report-actions';
import './movement-export.css';

// Long ledgers can have hundreds of pages. Do not build their HTML and
// rasterize PDF pages on every search keystroke while viewing the results.
export default function MovementExport({filename,enabled,render}){
 const [open,setOpen]=useState(false);
 const html=useMemo(()=>open&&enabled?render():null,[open,enabled,render]);
 return <section className="movementExport">
  <button type="button" className="movementExportToggle" aria-expanded={open&&enabled} disabled={!enabled} onClick={()=>setOpen(v=>!v)}>
   <AppIcon name="printer" size={19}/><span>طباعة الكشف وحفظه ومشاركته</span><AppIcon name="chevron" size={16}/>
  </button>
  {open&&enabled&&<ReportActions showPrint enabled html={html} filename={filename}/>}
 </section>;
}
