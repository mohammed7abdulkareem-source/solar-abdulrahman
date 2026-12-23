import {salesAuthorizationKey} from './sales-read-scope.mjs';
import {canOpenPage} from './access-utils.mjs';

const kinds=['purchase','sale','system'];
export const draftKey=(uid,kind)=>'solar-invoice-draft-v1:'+uid+':'+kind;
export const draftEvent='solar-invoice-draft-posted';
const field=v=>typeof v==='string'||Number.isFinite(v)?String(v):'';
const term=value=>({duration:field(value?.duration),unit:['days','months','years'].includes(value?.unit)?value.unit:'months'});
const currency=value=>value==='USD'?'USD':'IQD';

// Do not persist inventory rows, costs, prices computed by the server,
// customer directories, approval tokens or prior invoice snapshots.
export function draftInput(kind,fields,items){
 const w=fields.warranty;
 return {
  warehouseId:field(fields.warehouseId),partyId:field(fields.partyId),
  notes:field(fields.notes),expenses:field(fields.expenses),
  mode:fields.mode==='cash'?'cash':'credit',
  ...(kind==='purchase'?{currency:currency(fields.currency),cashCurrency:currency(fields.cashCurrency),
   exchangeRate:field(fields.exchangeRate),directInbound:fields.directInbound===true}:{}),
  ...(kind==='sale'?{directPreparation:fields.directPreparation===true,expensesOnCustomer:fields.expensesOnCustomer!==false}:{}),
  ...(kind==='system'?{address:field(fields.address),installerId:field(fields.installerId),salePrice:field(fields.salePrice),
   installDate:field(fields.installDate),installTime:field(fields.installTime),scheduleEnabled:fields.scheduleEnabled===true}:{}),
  warranty:{enabled:w?.enabled===true,notes:field(w?.notes),maintenance:term(w?.maintenance),
   items:Array.isArray(w?.items)?w.items.map(i=>({id:field(i.id),...term(i)})):[]},
  items:items.map(row=>({id:field(row.id),qty:field(row.qty),
   ...(kind==='system'?{}:{price:kind==='sale'&&row.useWholesaleFloor?'':field(row.price),
    useWholesaleFloor:kind==='sale'&&row.useWholesaleFloor===true})}))
 };
}

export function hasDraftInput(data){
 return Boolean(data.items.length||data.partyId||data.notes||data.expenses||data.address||data.installerId||
  data.salePrice||data.scheduleEnabled||data.directPreparation||data.directInbound||data.warranty.enabled||
  data.mode==='cash'||data.expensesOnCustomer===false);
}

export function readDraft(profile,kind,storage=globalThis.localStorage){
 if(!kinds.includes(kind)||!profile?.id||!canOpenPage(profile,kind))return null;
 const raw=storage.getItem(draftKey(profile.id,kind));
 if(!raw)return null;
 const record=JSON.parse(raw);
 if(!record||record.scope!==salesAuthorizationKey(profile)||record.kind!==kind)return null;
 if(typeof record.id!=='string'||!record.id||!Number.isSafeInteger(record.at)||!Number.isFinite(new Date(record.at).getTime())||
    !Array.isArray(record.data?.items))throw Error('draft');
 const data=draftInput(kind,record.data,record.data.items);
 if(!hasDraftInput(data)||data.items.some(item=>!item.id)||new Set(data.items.map(i=>i.id)).size!==data.items.length)throw Error('draft');
 return {id:record.id,data,at:record.at};
}

export function writeDraft(profile,kind,data,previous,storage=globalThis.localStorage){
 if(!kinds.includes(kind)||!profile?.id||!canOpenPage(profile,kind))throw Error('scope');
 const key=draftKey(profile.id,kind);
 const current=readDraft(profile,kind,storage);
 if((current?.id??null)!==(previous??null))throw Error('conflict');
 const clean=draftInput(kind,data,data.items);
 if(!hasDraftInput(clean)){
  if(current)storage.removeItem(key);
  return null;
 }
 const record={kind,id:crypto.randomUUID(),data:clean,at:Date.now(),scope:salesAuthorizationKey(profile)};
 storage.setItem(key,JSON.stringify(record));
 return record.id;
}

// A late acknowledgement for an earlier request must not clear a newer draft.
export function clearPostedDraft(uid,kind,id,storage){
 if(!uid||!id||!kinds.includes(kind))return;
 try{
  const key=draftKey(uid,kind);
  storage??=globalThis.localStorage;
  if(JSON.parse(storage.getItem(key)||'null')?.id!==id)return;
  storage.removeItem(key);
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent(draftEvent,{detail:{key,id}}));
 }catch{/* An acknowledged invoice remains saved even when storage is disabled. */}
}

export function rebuildDraft(data,{products,parties,installers=[]}){
 const find=(list,id)=>id?list.find(row=>String(row.id)===String(id)):null;
 const party=find(parties,data.partyId),installer=find(installers,data.installerId);
 const missing=[];
 if(data.partyId&&!party)missing.push('الحساب');
 if(data.installerId&&!installer)missing.push('المهندس');
 const items=[];
 const byId=new Map(products.map(p=>[String(p.id),p]));
 for(const line of data.items){
  const product=byId.get(line.id);
  if(product)items.push({...product,...line,id:product.id,availableQty:Number(product.qty||0)});
 }
 if(items.length!==data.items.length)missing.push((data.items.length-items.length)+' مادة');
 const warranty={...data.warranty,items:data.warranty.items.flatMap(term=>{
  const product=byId.get(term.id);
  return product&&items.some(i=>i.id===product.id)?[{...term,id:product.id}]:[];
 })};
 return {party,installer,items,missing,warranty};
}
