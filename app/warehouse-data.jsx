'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import {VALUATION_EVENT,watchStockPriceChanges} from './valuation-events.mjs';

const emptyRows=[];

export async function inventoryCall(action,payload={},requestId=null,signal){
 const request=supabase.rpc('solar_inventory',{action,payload,request_id:requestId});
 const {data,error}=await (signal?request.abortSignal(signal):request);
 if(error)throw error;return data;
}
export function useInventoryRequest(){
 const attempt=useRef(null);
 return async(action,payload)=>{
  const key=JSON.stringify({action,payload});
  if(attempt.current&&attempt.current.key!==key)throw new Error('أعد تأكيد العملية السابقة بنفس البيانات أولاً.');
  if(!attempt.current)attempt.current={key,id:crypto.randomUUID()};
  try{const result=await inventoryCall(action,payload,attempt.current.id);attempt.current=null;return result;}
  catch(error){if(error.code)attempt.current=null;throw error;}
 };
}
export function useWarehouseInventory({aggregate=false,versionKey,initialWarehouseId,byWarehouse=false,inventoryMaterialPrices=false,adminSalePrices=false}={}){
 const [warehouseId,setWarehouse]=useState(()=>initialWarehouseId?String(initialWarehouseId):''),[version,setVersion]=useState(0),[data,setData]=useState(null),[loaded,setLoaded]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const scope=JSON.stringify([warehouseId,byWarehouse,inventoryMaterialPrices,adminSalePrices,versionKey??null]);
 const generation=useRef(0);
 const refresh=useCallback(()=>setVersion(v=>v+1),[]);
 useEffect(()=>{
  if(inventoryMaterialPrices||adminSalePrices)return watchStockPriceChanges(refresh);
  window.addEventListener(VALUATION_EVENT,refresh);
  return()=>window.removeEventListener(VALUATION_EVENT,refresh);
 },[inventoryMaterialPrices,adminSalePrices,refresh]);
 useEffect(()=>{const id=++generation.current;let live=true;setLoading(true);setError('');
  inventoryCall('stock',{warehouseId:warehouseId?Number(warehouseId):null,...(byWarehouse?{byWarehouse:true}:{}),...(inventoryMaterialPrices?{inventoryMaterialPrices:true}:{}),...(adminSalePrices?{adminSalePrices:true}:{})}).then(result=>{
   if(!live||id!==generation.current)return;
   if(byWarehouse&&!Array.isArray(result.warehouseBalances))throw new Error('تعذّر تحميل تفصيل الأرصدة حسب المخزن.');
   if(adminSalePrices&&(!Array.isArray(result.products)||result.products.some(p=>!Object.hasOwn(p,'salePrice')||!['configured','cost'].includes(p.salePriceSource))))throw new Error('تعذّر تأكيد أسعار البيع للمخزون. حدّث الأرصدة وأعد المحاولة.');
   setData(result);
   if(!aggregate&&!warehouseId){const first=result.warehouses.find(w=>w.active);if(first){setWarehouse(String(first.id));return;}}
   setLoaded(scope);setLoading(false);
  }).catch(e=>{if(live&&id===generation.current){setError(e.message||'تعذر تحميل المخازن');setLoading(false);setLoaded(null);}});
  return()=>{live=false;};
 },[warehouseId,version,aggregate,byWarehouse,inventoryMaterialPrices,adminSalePrices,scope]);
 const ready=!loading&&loaded===scope&&!error;
 const products=useMemo(()=>loaded===scope&&!error?(data?.products||emptyRows).map(p=>({...p,brand:p.brand||p.brands?.name||'',brandId:p.brand_id,costBasis:p.cost_basis||{},costingRevision:p.costing_revision||0})):emptyRows,[scope,loaded,data,error]);
 return {...data,products,warehouseBalances:ready&&byWarehouse?data.warehouseBalances:emptyRows,warehouses:data?.warehouses||emptyRows,warehouseId,warehouseName:data?.warehouses.find(w=>String(w.id)===warehouseId)?.name||'',setWarehouse,loading:loading||(!error&&loaded!==scope),error,ready,refresh};
}
export function WarehouseField({inventory,disabled=false,label='مخزن الفاتورة',allowAll=false,allLabel='جميع المخازن المسموحة'}){
 return <label className="warehouseLocationField">{label}<select aria-label={label} disabled={disabled||(!inventory.warehouses.length&&inventory.loading)} value={inventory.warehouseId} onChange={e=>inventory.setWarehouse(e.target.value)}>
  <option value="" disabled={!allowAll}>{allowAll?allLabel:'اختر المخزن'}</option>
  {inventory.warehouses.filter(w=>w.active||String(w.id)===inventory.warehouseId).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
 </select>{inventory.loading&&<small role="status">جاري تحديث رصيد المخزن…</small>}{inventory.error&&<small role="alert">{inventory.error} <button type="button" onClick={inventory.refresh}>إعادة المحاولة</button></small>}</label>;
}
