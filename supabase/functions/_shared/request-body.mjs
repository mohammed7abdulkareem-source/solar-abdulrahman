// Bound the stream even when the caller omits Content-Length.
export async function readJsonBody(request,limit=8192){
 if(Number(request.headers.get('content-length'))>limit)throw new Error('body_limit');
 const reader=request.body?.getReader();
 if(!reader)throw new Error('body_missing');
 const bytes=new Uint8Array(limit);
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   if(size+value.byteLength>limit){await reader.cancel();throw new Error('body_limit');}
   bytes.set(value,size);
   size+=value.byteLength;
  }
 }finally{reader.releaseLock();}
 const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)));
 if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('body_invalid');
 return data;
}
