'use client';
import {useEffect,useRef,useState} from 'react';
import {bindDisplayPreference} from './display-preference.mjs';
import './display-preference.css';

export default function DisplayPreference({userId}){
 const control=useRef(null);
 const [{large,temporary},setDisplay]=useState({large:false,temporary:false});
 useEffect(()=>{
  if(!userId)return;
  const active=bindDisplayPreference(userId,setDisplay);
  control.current=active;
  return ()=>{active.dispose();control.current=null;};
 },[userId]);
 if(!userId)return null;
 return <>
  <button type="button" role="switch" aria-checked={large} className="displayPreferenceToggle"
   onClick={()=>control.current?.toggle()}>
   <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" fill="none">
    <path d="M2 19l3.5-9L9 19m-5.7-3.2h4.4M11 19l5.5-14L22 19m-9.1-4.8h7.2"/>
   </svg>
   تكبير النص
   <span className="displayPreferenceIndicator" aria-hidden="true"/>
  </button>
  {temporary&&<p className="displayPreferenceHint" role="status">تعذّر حفظ الاختيار على الجهاز. يسري التغيير مؤقتاً.</p>}
 </>;
}
