import {createPdfDocument,downloadPdf,prepareDocumentFonts} from './pdf-share.mjs';
import {previewMarkup} from './premium-pdf.mjs';

const pendingDownloads=new Set();
export async function savePdf(html,name='مستند'){
 const key=name+'\n'+html;if(pendingDownloads.has(key))return;
 pendingDownloads.add(key);
 const notice=document.createElement('div');notice.setAttribute('role','status');notice.textContent='جاري تجهيز ملف PDF…';
 notice.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:10000;background:#174d67;color:white;padding:12px 22px;border-radius:8px;font:14px Solar Naskh,Tahoma,serif;box-shadow:0 4px 20px #0003;';document.body.appendChild(notice);
 try{await downloadPdf(name,html)}catch(error){console.error('PDF download',error);alert('تعذر تجهيز ملف PDF. حاول مرة أخرى.')}finally{pendingDownloads.delete(key);notice.remove()}
}

// Safari and installed mobile apps can block a new browsing window. An inline
// dialog keeps the same preview and print controls available without a popup.
function previewHost(inApp){
 let popup;if(!inApp)try{popup=window.open('','_blank');if(popup){void popup.document;return {view:popup,closed:()=>popup.closed,close:()=>popup.close(),inline:false};}}catch{try{popup?.close()}catch{}}
 const focus=document.activeElement,overflow=document.body.style.overflow,overlay=document.createElement('div'),frame=document.createElement('iframe');
 overlay.className='inlineDocumentPreview';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','معاينة المستند');
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483600;background:#f3f6f8;display:flex;';
 frame.title='معاينة المستند والطباعة';frame.style.cssText='width:100%;height:100%;border:0;background:white;';overlay.append(frame);document.body.append(overlay);document.body.style.overflow='hidden';
 const siblings=[...document.body.children].filter(x=>x!==overlay).map(x=>[x,x.inert]);for(const [node]of siblings)node.inert=true;
 let closed=false;const close=()=>{if(closed)return;closed=true;overlay.remove();for(const [node,inert]of siblings)node.inert=inert;document.body.style.overflow=overflow;focus?.focus?.({preventScroll:true});};
 return {view:frame.contentWindow,closed:()=>closed,close,inline:true};
}

// Both the preview images and the downloaded PDF use the same rendered pages.
export async function previewPdf(html,name,prepared,{autoPrint=false,variant}={}){
 const supplier=html.includes('<section class="supplierVoucher');
 if(!variant&&(supplier||html.includes('<section class="lgSheet"')))variant='account';
 const installed=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone;
 const host=previewHost(variant==='account'&&installed&&!autoPrint),popup=host.view;
 const urls=[];const cleanup=()=>{for(const url of urls)URL.revokeObjectURL(url);urls.length=0};
 popup.document.write(previewMarkup(window.location.origin,variant));
 popup.document.close();popup.addEventListener('pagehide',cleanup,{once:true});
 const doc=popup.document,title=name||new DOMParser().parseFromString(html,'text/html').title||'مستند';
 let displayTitle=variant==='warehouse'?title.replace(/-/g,' '):title;
 if(supplier){
  const original=new DOMParser().parseFromString(html,'text/html');
  const number=original.querySelector('.svNumber')?.textContent;
  displayTitle=[original.title,number].filter(Boolean).join(' ');
 }
 doc.title=displayTitle+' — معاينة PDF';doc.getElementById('pdfTitle').textContent=displayTitle;
 // An about:blank preview loads toolbar fonts through the opener. Printed PDF
 // pages already contain the document fonts baked into their rendered images.
 void prepareDocumentFonts(doc).catch(()=>{});
 doc.getElementById('pdfClose').onclick=()=>{cleanup();host.close()};
 doc.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();cleanup();host.close()}});
 const zoom=doc.getElementById('pdfZoom');
 function applyZoom(){
  const scale=Number(zoom.value);
  for(const page of doc.querySelectorAll('.pdfPage')){
   page.style.width='min('+794*scale+'px, '+100*scale+'%)';
   page.style.maxWidth=scale>1?'none':'100%';
  }
 }
 zoom.onchange=applyZoom;
 try{
  const result=prepared||await createPdfDocument(html);if(host.closed())return;
  if(!result.pages.length)throw new Error('لم تتوفر صفحات PDF للطباعة.');
  const fileUrl=URL.createObjectURL(result.blob);urls.push(fileUrl);
  const filename=String(title).replace(/[\\/:*?"<>|\r\n]+/g,'-').slice(0,90).replace(/\.pdf$/i,'')+'.pdf';
  const images=[];
  result.pages.forEach((page,index)=>{
   const url=URL.createObjectURL(new Blob([page.bytes],{type:'image/jpeg'}));urls.push(url);
   const figure=doc.createElement('figure');figure.className='pdfPage';const img=doc.createElement('img');img.src=url;img.width=page.width;img.height=page.height;img.alt='صفحة '+(index+1)+' من '+result.pages.length;images.push(img);
   const caption=doc.createElement('figcaption');caption.textContent=img.alt;figure.append(img,caption);doc.querySelector('.pdfPages').appendChild(figure);
  });
  applyZoom();
  await Promise.all(images.map(img=>img.decode()));if(host.closed()){cleanup();return;}
  doc.querySelector('.pdfStatus').remove();doc.getElementById('pdfCount').textContent=result.pages.length+' صفحة';
  const download=doc.getElementById('pdfDownload');download.disabled=false;download.onclick=()=>{const link=doc.createElement('a');link.href=fileUrl;link.download=filename;doc.body.appendChild(link);link.click();link.remove()};
  const share=doc.getElementById('pdfShare');share.disabled=false;
  const file=new File([result.blob],filename,{type:'application/pdf'});
  share.onclick=async()=>{
   if(share.disabled)return;
   const notice=doc.getElementById('pdfNotice');notice.hidden=true;share.disabled=true;
   try{
    if(popup.navigator.share&&popup.navigator.canShare?.({files:[file]})){
     await popup.navigator.share({title,files:[file]});
    }else{
     download.onclick();notice.textContent='تم تنزيل ملف PDF. يمكنك مشاركته من الملفات أو التنزيلات.';notice.hidden=false;
    }
   }catch(error){
    if(error?.name!=='AbortError'){
     if(variant==='warehouse'){
      download.onclick();notice.textContent='تم تنزيل الوصل. تقدر ترسله كمرفق من التنزيلات.';
     }else notice.textContent='تعذرت المشاركة. حاول مرة أخرى أو احفظ PDF وشاركه من الملفات.';
     notice.hidden=false;
    }
   }finally{share.disabled=false;}
  };
  const print=doc.getElementById('pdfPrint');print.disabled=false;print.onclick=()=>{popup.focus();popup.print()};
  if(autoPrint){try{print.click()}catch{ /* The preview keeps its print button when a browser blocks automatic printing. */ }}
  doc.getElementById('pdfClose').focus({preventScroll:true});
 }catch(error){
  cleanup();console.error('PDF preview',error);if(host.closed())return;
  // Native HTML remains viewable and printable if PDF rasterization fails.
  const pages=doc.querySelector('.pdfPages');pages.replaceChildren();
  const frame=doc.createElement('iframe');frame.title='المستند للطباعة المباشرة';frame.className='nativeDocumentPreview';frame.style.cssText='display:block;width:100%;min-height:1123px;border:0;background:#fff;';pages.append(frame);
  frame.onload=()=>{
   const original=frame.contentDocument;
   if(host.closed()||!original?.body||original.URL==='about:blank')return;
   original.querySelectorAll('.previewNav,.actions').forEach(node=>node.remove());
   const fit=()=>{if(!host.closed())frame.style.height=Math.max(1123,original.documentElement.scrollHeight)+'px';};
   fit();
   const print=doc.getElementById('pdfPrint');
   let printed=false;
   print.onclick=()=>{printed=true;frame.contentWindow.focus();frame.contentWindow.print();};
   print.disabled=false;
   // Use the browser's native font fallback if embedding stalls. A manual
   // print during preparation also satisfies an outstanding auto-print request.
   const printOnce=()=>{if(autoPrint&&!printed&&!host.closed())print.click();};
   const timer=autoPrint?setTimeout(printOnce,2000):null;
   void prepareDocumentFonts(original).catch(()=>{}).then(()=>{clearTimeout(timer);fit();printOnce();});
  };
  frame.srcdoc=html;
  const notice=doc.getElementById('pdfNotice');notice.textContent='يمكنك معاينة المستند وطباعته مباشرة. تعذر تجهيز PDF؛ أعد المحاولة للحفظ والمشاركة.';notice.hidden=false;
  const retry=doc.createElement('button');retry.type='button';retry.id='pdfRetry';retry.textContent='إعادة تجهيز PDF';retry.onclick=()=>{cleanup();host.close();void previewPdf(html,name,undefined,{autoPrint,variant})};doc.querySelector('.pdfSideActions').append(retry);doc.getElementById('pdfClose').focus({preventScroll:true});
 }
}
