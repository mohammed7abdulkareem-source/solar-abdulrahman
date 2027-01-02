'use client';
import {useEffect,useState} from 'react';

export function SectionLoading(){
 return <div className="empty" role="status">جارٍ فتح القسم…</div>;
}

// These sections only mount after sign-in. Render the panel as soon as its
// chunk arrives so its data reads do not wait on a Suspense fallback.
// Share code only, never props, a rendered element, or the previous user's data.
export function workspaceSection(importPanel){
 let Panel,loading;
 function load(){
  loading??=importPanel().then(module=>{
   Panel=module.default||module;
   return Panel;
  }).catch(error=>{
   loading=null;
   throw error;
  });
  return loading;
 }
 return function WorkspaceSection(props){
  const [Ready,setReady]=useState(()=>Panel);
  const [failure,setFailure]=useState(null);
  useEffect(()=>{
   if(Ready)return;
   let current=true;
   load().then(Component=>{if(current)setReady(()=>Component);},
    error=>{if(current)setFailure(error);});
   return ()=>{current=false;};
  },[Ready]);
  if(failure)throw failure;
  return Ready?<Ready {...props}/>:<SectionLoading/>;
 };
}
