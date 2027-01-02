// An opening form can start its protected warehouse read while its directory
// is on the wire. Only that form can take it, once. No stock cache survives
// the handoff, a refresh, or a change of account, rights or sale type.
export async function readInvoiceStock(client,kind,signal){
 const {data,error}=await client.rpc('solar_invoice_stock',{invoice_kind:kind}).abortSignal(signal);
 if(error?.code==='PGRST202'){
  const context=await client.rpc('solar_inventory',{action:'context',request_id:null,payload:{invoiceKind:kind}}).abortSignal(signal);
  if(context.error)throw context.error;
  return context.data;
 }
 if(error)throw error;
 return data;
}

export async function readWholesalePrices(client,{expectedTier,saleMaterialPrices,subjectInvoice},signal){
 const payload={...(expectedTier?{wholesaleTier:expectedTier}:{}),...(saleMaterialPrices?{saleMaterialPrices:true}:{}),
  ...(subjectInvoice==null?{}:{invoiceId:Number(subjectInvoice)})};
 const {data,error}=await client.rpc('solar_wholesale_pricing',{action:'state',request_id:null,payload}).abortSignal(signal);
 if(error)throw error;
 return data;
}

export function startInvoiceReads(client,kind,authorization,tier){
 const stock=startRead(kind,authorization,signal=>readInvoiceStock(client,kind,signal));
 const prices=kind==='sale'&&tier?startRead(tier,authorization,signal=>readWholesalePrices(client,{expectedTier:tier,saleMaterialPrices:true},signal)):null;
 return {stock,prices,cancel(){stock.cancel();prices?.cancel();}};
}

function startRead(kind,authorization,readOnce){
 const controller=new AbortController(),started=Date.now();
 let pending=readOnce(controller.signal).then(data=>({data}),error=>({error}));
 function cancel(){
  if(!pending)return;
  pending=null;
  controller.abort();
 }
 function take(requested,viewer,signal){
  if(!pending)return null;
  if(viewer!==authorization||requested!==kind||signal.aborted||Date.now()-started>5000){
   cancel();
   return null;
  }
  const read=pending;
  pending=null;
  const abort=()=>controller.abort();
  signal.addEventListener('abort',abort,{once:true});
  return read.then(({data,error})=>{
   signal.removeEventListener('abort',abort);
   if(error)throw error;
   return data;
  });
 }
 return {take,cancel};
}
