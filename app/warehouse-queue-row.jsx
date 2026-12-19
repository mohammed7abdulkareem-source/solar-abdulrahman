'use client';
import {useEffect,useId,useState} from 'react';
import AppIcon from './app-icons';
import {WarehouseField} from './warehouse-data';
import {materialQuantity,materialItemTotal} from './material-quantity.mjs';
import {quantity} from './warehouse-utils.mjs';

export function QueueStates({label,choices,counts,value,onChange}){
 return <nav className="warehouseQueueTabs" aria-label={label}>
  {choices.map(([key,text,short])=>{
   const count=counts?.[key||'all'];
   const total=count==null?'—':quantity(count);
   return <button type="button" className="warehouseStateFilter" key={key} data-queue-filter={key||'all'}
    aria-label={text+' '+total} aria-pressed={value===key} onClick={()=>onChange(key)}>
    <span>{short||text}</span>
    <bdi className="warehouseMetric">{total}</bdi>
   </button>;
  })}
 </nav>;
}

// Keep the location visible when searching or switching queues. The two
// queues share the warehouse selection, but keep separate search terms.
export function QueueToolbar({inventory,transfer=false,query,onQuery,onSubmit,onReset,filtered,loading,children}){
 const single=inventory.warehouses.length===1&&!inventory.error;
 return <div className="warehouseQueueTools">
  <form className="warehouseDailySearch" onSubmit={onSubmit}>
   <div className="warehouseSearchBox">
    <AppIcon name="search" size={18}/>
    <input type="text" autoComplete="off" enterKeyHint="search" aria-label={transfer?'بحث طلبات النقل':'بحث فواتير التجهيز'}
     placeholder={transfer?'رقم الطلب أو المخزن أو المستخدم':'رقم الوصل أو اسم الزبون'}
     value={query} onChange={event=>onQuery(event.target.value)}/>
    <button className="warehouseFind" type="submit" disabled={loading} aria-label="بحث / تحديث">بحث</button>
   </div>
   {single&&transfer?<span className="warehouseSingleSource"><AppIcon name="warehouse" size={17}/>{inventory.warehouses[0].name}</span>:
    <WarehouseField inventory={inventory} allowAll label={transfer?'مخزن المصدر':'مخزن التجهيز'}/>}
   {filtered&&<button type="button" className="warehouseClearSearch" onClick={onReset}><AppIcon name="close" size={15}/>
     {transfer?'عرض طلبات النقل كاملة':'عرض قائمة التجهيز كاملة'}</button>}
  </form>
  {children}
 </div>;
}

export function WarehouseMaterials({items,transfer=false,inbound=false}){
 return <div className={'warehouseRowItems'+(transfer?' sourceTransferItems':'')}>
  <header className="warehouseMaterialsHeading">
   <h3><AppIcon name="package" size={17}/>{inbound?'المواد الواردة':transfer?'مواد طلب النقل':'مواد الوصل'}</h3>
   <span>الكمية</span>
  </header>
  {items.map((item,index)=><div className="warehouseOrderLine" key={item.lineId??index}>
   <span>
    <b dir="auto">{item.name}</b>
    <small>{[item.code&&'كود '+item.code,item.brand,item.category].filter(Boolean).join(' · ')}</small>
   </span>
   <strong dir="ltr">{materialQuantity(item.qty)}</strong>
  </div>)}
 </div>;
}

export default function WarehouseQueueRow({id,selected,className,detailsClass,state,transfer=false,label,identity,title,context,status,items,quantityLabel,quantityTestId,children}){
 const [open,setOpen]=useState(selected),description=useId(),statusDescription=useId();
 useEffect(()=>{if(selected)setOpen(true);},[selected]);
 const total=materialItemTotal(items);
 return <article id={id} tabIndex={-1} className={'warehouseQueueRow '+className+(selected?' highlighted':'')} data-row-state={state}
  data-transfer-state={transfer?state:undefined} data-preparation-state={transfer?undefined:state}>
  <details className={detailsClass} open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
   <summary className="warehouseRowSummary" aria-label={label} aria-describedby={description+' '+statusDescription}>
    <span className="warehouseRowIdentity"><AppIcon name={transfer?'truck':'receipt'} size={17}/>{identity}</span>
    <span className={'warehouseBadge '+state} id={statusDescription}>{status}</span>
    <span className="warehouseRowMain" id={description}>
     <strong className="warehouseRowTitle">{title}</strong>
     <span className="warehouseRowContext">{context}</span>
    </span>
    <span className="warehouseRowStats">
     <span className="warehouseRowCounts">
      <span>الفقرات <bdi>{quantity(items.length)}</bdi></span>
      <span>{quantityLabel} <bdi data-testid={quantityTestId}>{total}</bdi></span>
     </span>
     <span className="warehouseExpandIcon" aria-hidden="true">{open?'إخفاء':'التفاصيل'}<AppIcon name="chevron" size={17}/></span>
    </span>
   </summary>
   {open&&<div className="warehouseRowBody">{children()}</div>}
  </details>
 </article>;
}
