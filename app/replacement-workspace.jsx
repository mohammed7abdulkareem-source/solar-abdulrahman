'use client';
import {useEffect,useState} from 'react';
import AppIcon from './app-icons';
import ReplacementForm from './replacement-form';
import ReplacementOrder from './replacement-order';
import ReplacementMonth from './replacement-month';
import {monthKey,numberText,replacementStages} from './replacement-utils.mjs';
import {useDelayedValue,useReplacementRead} from './replacement-service';
import {Finder,Pager,ReadState,ReturnHome,WarehouseSelect} from './replacement-parts';
import {canOpenPage,isAdministrator} from './access-utils.mjs';
import './replacements.css';

const initial={status:'open',search:'',warehouseId:'',offset:0,fallbackOnly:false};
const feedback={
 create:'أُرسل الطلب إلى المخزن بانتظار التجهيز.',
 dispatch:'سُلّم البديل وخُصم من المخزن. الطلب بانتظار إرجاع البطارية.',
 cancel:'أُلغي الطلب دون تغيير الرصيد.'
};
const goTop=()=>window.scrollTo({top:0,behavior:'instant'});

function ReplacementList({profile,a4,filter,setFilter,detail,onSaved,closeDetail}){
 const [expanded,setExpanded]=useState(null),[filters,setFilters]=useState(false);
 const search=useDelayedValue(filter.search.trim());
 const read=useReplacementRead('list',detail?{id:detail.id}:{...filter,search},profile.id,{live:true});
 const data=read.data;
 function change(patch){
  setFilter({...filter,offset:0,...patch});setExpanded(null);
 }
 return <div className="rxQueue">
  {detail?<button type="button" className="rxLink" onClick={closeDetail}><AppIcon name="arrow" size={17}/>{detail.source==='report'?'العودة إلى التقرير':'جميع طلبات الاستبدال'}</button>:<>
   {isAdministrator(profile)&&(filter.fallbackOnly||filters)&&<div className="rxSegments" role="group" aria-label="مسؤولية الاستبدال">
    <button type="button" aria-pressed={!filter.fallbackOnly} onClick={()=>change({fallbackOnly:false,warehouseId:''})}>كل المخازن</button>
    <button type="button" aria-pressed={filter.fallbackOnly} onClick={()=>change({fallbackOnly:true,warehouseId:''})}>مخازن دون مسؤول</button>
   </div>}
   <div className="rxStats">{[['pending','package','بانتظار التجهيز','pendingQty'],['awaiting','battery','بانتظار الإرجاع','waitingQty']].map(([key,icon,title,units])=>
    <button type="button" key={key} data-stage={key} aria-pressed={filter.status===key} onClick={()=>change({status:filter.status===key?'open':key})}>
     <AppIcon name={icon} size={21}/><strong>{data?numberText(data[key]):'…'} <small>طلب</small></strong>
     <span>{title}{data?.[units]>0&&<small>{numberText(data[units])} {key==='pending'?'قطعة':'بطارية'}</small>}</span>
    </button>)}</div>
   <section className="rxPanel rxFilters">
    <Finder label="الطلب أو الوصل أو الزبون أو المادة" value={filter.search} onChange={s=>change({search:s})}/>
    <div className="rxFilterToggle">
     <span>{filter.status==='all'?'كل الحالات':replacementStages[filter.status]||'الطلبات المفتوحة'}
      {filter.warehouseId&&' · '+(data?.warehouses.find(w=>String(w.id)===filter.warehouseId)?.name||'المخزن المحدد')}</span>
     <button className="rxLink" type="button" aria-expanded={filters} onClick={()=>setFilters(value=>!value)}><AppIcon name="filter" size={16}/>تصفية</button>
    </div>
    {filters&&<div className="rxFilterPair">
     <label className="rxField"><span>حالة الطلب</span>
      <select value={filter.status} onChange={e=>change({status:e.target.value})}>
       <option value="open">المفتوحة</option>
       {Object.entries(replacementStages).map(([key,label])=><option key={key} value={key}>{label}</option>)}
       <option value="all">جميع الحالات</option>
      </select>
     </label>
     {data?.warehouses.length>1&&<WarehouseSelect rows={data.warehouses.filter(w=>!filter.fallbackOnly||w.handler==='admin')} all value={filter.warehouseId} change={warehouseId=>change({warehouseId})}/>}
    </div>}
   </section>
   <div className="rxLine rxCount"><h2>فواتير الاستبدال</h2>
    {data&&<span>{numberText(data.count)} طلب</span>}</div>
  </>}
  <ReadState {...read}/>
  {data&&<>
   {!data.rows.length&&<div className="rxEmpty"><AppIcon name="battery" size={36}/>
    <strong>{detail?'الطلب غير متاح ضمن صلاحياتك.':filter.status==='open'&&!filter.search?'لا توجد طلبات مفتوحة.':'لا توجد طلبات مطابقة.'}</strong>
    {!detail&&<button type="button" className="rxLink" onClick={()=>change({...initial,status:'all'})}>عرض جميع الطلبات</button>}
   </div>}
   <div className="rxOrders">{data.rows.map(row=><ReplacementOrder key={row.id} row={row} a4={a4} onSaved={onSaved}
    open={!!detail||expanded===row.id} toggle={()=>detail?closeDetail():setExpanded(expanded===row.id?null:row.id)}/>)}</div>
   {!detail&&<Pager count={data.count} offset={filter.offset} size={20} setOffset={offset=>{change({offset});goTop();}}/>}
  </>}
 </div>;
}

export default function ReplacementWorkspace({profile,a4,onBack,onChanged,target,embedded=false,refreshKey=0}){
 const [tab,setTab]=useState(target?.invoiceId?'new':'list'),[detail,setDetail]=useState(target?.id?{id:target.id}:null);
 const [filter,setFilter]=useState(()=>({...initial,fallbackOnly:(embedded||!!target?.warehouse)&&isAdministrator(profile)}));
 const [period,setPeriod]=useState(()=>({month:monthKey(),warehouseId:'',kind:''}));
 const [message,setMessage]=useState(''),[version,setVersion]=useState(0),[invoiceId,setInvoiceId]=useState(target?.invoiceId);
 const canCreate=!embedded&&(canOpenPage(profile,'sale')||canOpenPage(profile,'system'));
 useEffect(()=>{
  if(target?.id||target?.invoiceId){
   setDetail(target.id?{id:target.id}:null);setInvoiceId(target.invoiceId);
   setTab(target.invoiceId?'new':'list');setMessage('');goTop();
  }
 },[target]);
 function switchTo(next){
  setDetail(null);setInvoiceId(null);setMessage('');setTab(next);goTop();
 }
 function closeDetail(){switchTo(detail?.source==='report'?'report':'list');}
 function onSaved(result,action){
  setTab('list');setDetail({id:result.id,source:detail?.source});setVersion(n=>n+1);
  setMessage(feedback[action]||(result.status==='completed'?'اكتمل الاستبدال. أُضيفت الكمية المستلمة إلى الرصيد المتاح.':
   'ثُبّت الاستلام الجزئي. المتبقي '+numberText(result.qty-result.returned)+' من البطاريات.'));
  window.dispatchEvent(new Event('solar-warehouse-queue-changed'));
  window.dispatchEvent(new Event('solar-warehouse-changed'));
  onChanged?.(true);goTop();
 }
 return <section className="rxWorkspace" data-embedded={embedded} aria-label="فواتير الاستبدال">
  {tab==='new'&&canCreate?<ReplacementForm {...{profile,invoiceId,onSaved}} onClose={()=>switchTo('list')}/>:<>
   {!embedded&&<ReturnHome title="فواتير الاستبدال" back={detail?closeDetail:onBack} refresh={()=>setVersion(v=>v+1)}/>}
   {!detail&&<>
    <nav className="rxSegments rxTabs" aria-label="أقسام الاستبدال">
     {[['list','receipt','الفواتير'],['report','chart','التقرير الشهري']].map(([key,icon,label])=>
      <button type="button" key={key} aria-pressed={tab===key} onClick={()=>switchTo(key)}><AppIcon name={icon} size={19}/>{label}</button>)}
    </nav>
    {tab==='list'&&canCreate&&<button type="button" className="rxPrimary" onClick={()=>switchTo('new')}><AppIcon name="add" size={22}/>فاتورة استبدال جديدة</button>}
   </>}
   {message&&<div role="status" className="rxSuccess"><AppIcon name="check" size={21}/>{message}</div>}
   {tab==='report'?<ReplacementMonth key={version+":"+refreshKey} profile={profile} a4={a4} filter={period} change={setPeriod}
     onOpen={id=>{setTab('list');setDetail({id,source:'report'});goTop();}}/>:
    <ReplacementList key={version+":"+refreshKey} {...{profile,a4,detail,onSaved,filter,setFilter,closeDetail}}/>}
  </>}
 </section>;
}
