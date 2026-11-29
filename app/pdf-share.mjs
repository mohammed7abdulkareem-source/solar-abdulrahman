const PDF_PAGE_WIDTH=595.28;
const PDF_PAGE_HEIGHT=841.89;
const CSS_PAGE_WIDTH=794;
const CSS_PAGE_HEIGHT=1123;
const RASTER_SCALE=1.8;
const SVG_NS='http://www.w3.org/2000/svg';
const XHTML_NS='http://www.w3.org/1999/xhtml';

export function makePdfObjects(images){
 const encoder=new TextEncoder(),chunks=[],offsets=[0];let length=0;
 const push=data=>{const bytes=typeof data==='string'?encoder.encode(data):data;chunks.push(bytes);length+=bytes.length;};
 const object=(id,body)=>{offsets[id]=length;push(id+' 0 obj\n'+body+'\nendobj\n');};
 const binaryObject=(id,header,binary,footer)=>{offsets[id]=length;push(id+' 0 obj\n'+header);push(binary);push(footer+'\nendobj\n');};
 push('%PDF-1.4\n%');push(new Uint8Array([226,227,207,211]));push('\n');
 object(1,'<< /Type /Catalog /Pages 2 0 R >>');
 object(2,'<< /Type /Pages /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] /Count '+images.length+' >>');
 images.forEach((image,i)=>{
  const page=3+i*3,content=page+1,bitmap=page+2;
  object(page,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+PDF_PAGE_WIDTH+' '+PDF_PAGE_HEIGHT+'] /Resources << /XObject << /Im0 '+bitmap+' 0 R >> >> /Contents '+content+' 0 R >>');
  const stream='q\n'+PDF_PAGE_WIDTH+' 0 0 '+PDF_PAGE_HEIGHT+' 0 0 cm\n/Im0 Do\nQ\n';
  object(content,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
  binaryObject(bitmap,'<< /Type /XObject /Subtype /Image /Width '+image.width+' /Height '+image.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.bytes.length+' >>\nstream\n',image.bytes,'\nendstream');
 });
 const xref=length;push('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(let i=1;i<offsets.length;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 push('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
 return new Blob(chunks,{type:'application/pdf'});
}

function renderPage(doc,body,styles,top,height,width){
 const svg=doc.implementation.createDocument(SVG_NS,'svg',null),root=svg.documentElement;
 root.setAttribute('width',String(width));root.setAttribute('height',String(height));root.setAttribute('viewBox','0 0 '+width+' '+height);
 const background=svg.createElementNS(SVG_NS,'rect');background.setAttribute('width','100%');background.setAttribute('height','100%');background.setAttribute('fill','#fff');root.appendChild(background);
 const foreign=svg.createElementNS(SVG_NS,'foreignObject');foreign.setAttribute('width',String(width));foreign.setAttribute('height',String(height));root.appendChild(foreign);
 const container=svg.createElementNS(XHTML_NS,'div');container.setAttribute('xmlns',XHTML_NS);container.setAttribute('dir',doc.documentElement.dir||'rtl');container.setAttribute('style','width:'+width+'px;height:'+body.height+'px;overflow:visible;transform:translateY(-'+top+'px);transform-origin:top left;padding:38px 0;box-sizing:border-box;background:#fff;color:#17364b;font-family:Solar Naskh,Tahoma,serif;');foreign.appendChild(container);
 for(const css of styles){const style=svg.createElementNS(XHTML_NS,'style');style.textContent=css.textContent||'';container.appendChild(style);}
 const cloned=svg.importNode(body,true);cloned.setAttribute('xmlns',XHTML_NS);cloned.style.setProperty('width','190mm','important');cloned.setAttribute('dir',doc.documentElement.dir||'rtl');cloned.style.minHeight='0';container.appendChild(cloned);
 return new Blob([new XMLSerializer().serializeToString(svg)],{type:'image/svg+xml;charset=utf-8'});
}

async function jpegPage(doc,body,styles,top,height){
 // Use an inline SVG data URL: Chromium taints canvas when a foreignObject SVG is loaded from a blob URL.
 const markup=renderPage(doc,body,styles,top,height,CSS_PAGE_WIDTH),url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(await markup.text());
  const image=new Image();image.src=url;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=Math.round(CSS_PAGE_WIDTH*RASTER_SCALE);canvas.height=Math.round(height*RASTER_SCALE);
  const context=canvas.getContext('2d',{alpha:false});if(!context)throw new Error('تعذر تجهيز صورة صفحة PDF');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const jpg=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('تعذر تحويل الصفحة إلى PDF')),'image/jpeg',0.9));
  return {width:canvas.width,height:canvas.height,bytes:new Uint8Array(await jpg.arrayBuffer())};
}

function pdfFilename(name){const safe=String(name||'مستند').replace(/[\\/:*?"<>|\r\n]+/g,'-').slice(0,90)||'مستند';return (safe.toLowerCase().endsWith('.pdf')?safe:safe+'.pdf');}

// Lay out every document before rasterizing. Tables flow by complete rows,
// repeating their headings; wrappers and multiple tables retain document order.
export function reportPages(sheet,doc){
 const header=sheet.querySelector(':scope > .head'),footer=sheet.querySelector(':scope > .foot');
 const pages=[];let page,containers;
 const limit=CSS_PAGE_HEIGHT-156; // physical margins plus a footer allowance
 const addPage=()=>{page=sheet.cloneNode(false);page.removeAttribute('id');if(header)page.append(header.cloneNode(true));doc.body.append(page);pages.push(page);containers=new Map();};
 const parentFor=ancestors=>{let parent=page;for(const source of ancestors){let copy=containers.get(source);if(!copy){copy=source.cloneNode(false);copy.removeAttribute('id');parent.append(copy);containers.set(source,copy)}parent=copy}return parent};
 const fits=()=>page.getBoundingClientRect().height<=limit;
 const hasContent=()=>page.textContent!== (header?.textContent||'');
 const removeEmpty=()=>{for(const [source,copy] of [...containers].reverse()){if(!copy.textContent.trim()&&!copy.querySelector('img,svg')){copy.remove();containers.delete(source)}}};
 const appendBlock=(source,ancestors)=>{
  const hadContent=hasContent(),copy=source.cloneNode(true);parentFor(ancestors).append(copy);
  if(fits())return;
  copy.remove();removeEmpty();if(hadContent)addPage();parentFor(ancestors).append(copy);
  if(!fits()){
   copy.remove();removeEmpty();
   // Long notes may span pages, while invoice rows always remain intact.
   if(source.nodeType===1&&source.matches('.notes,[data-pdf-end]')&&source.textContent.trim()){
    const words=source.textContent.trim().split(/\s+/);let part=source.cloneNode(false);parentFor(ancestors).append(part);
    for(const word of words){const before=part.textContent;part.textContent+=(before?' ':'')+word;if(!fits()){part.textContent=before;if(!before)throw new Error('تعذر تنسيق الملاحظات على صفحة PDF');addPage();part=source.cloneNode(false);part.textContent=word;parentFor(ancestors).append(part)}}
   }else throw new Error('أحد أجزاء المستند أطول من صفحة PDF. اختصر النص ثم حاول مجدداً.');
  }
 };
 const flow=(source,ancestors=[])=>{
  if(source===header||source===footer||source.nodeType===1&&source.matches('style,script'))return;
  if(source.nodeType===3&&!source.textContent.trim())return;
  if(source.nodeType===1&&source.tagName==='TABLE'){
   const makeTable=()=>{const copy=source.cloneNode(false);for(const child of source.children)if(['CAPTION','COLGROUP','THEAD'].includes(child.tagName))copy.append(child.cloneNode(true));const body=doc.createElement('tbody');copy.append(body);parentFor(ancestors).append(copy);containers.set(source,copy);return {copy,body}};
   const rows=[...source.tBodies].flatMap(body=>[...body.rows]);let current=makeTable();
   if(!rows.length){if(!fits()){current.copy.remove();removeEmpty();addPage();current=makeTable()}return}
   for(const row of rows){const copy=row.cloneNode(true);current.body.append(copy);if(!fits()){
    copy.remove();if(!current.body.rows.length)current.copy.remove();removeEmpty();addPage();current=makeTable();current.body.append(copy);
    if(!fits())throw new Error('أحد صفوف التقرير طويل جداً لصفحة PDF. اختصر وصف المادة.');
   }}
   if(source.tFoot){
    const foot=source.tFoot.cloneNode(true);current.copy.append(foot);
    if(!fits()){
     foot.remove();
     // An itemized invoice should not leave its subtotal on a page by itself.
     const lastRow=source.hasAttribute('data-pdf-keep-footer-with-row')?current.body.lastElementChild:null;
     if(lastRow){lastRow.remove();if(!current.body.rows.length)current.copy.remove();removeEmpty();}
     addPage();current=makeTable();if(lastRow)current.body.append(lastRow);current.copy.append(foot);
     if(!fits()&&lastRow){foot.remove();if(!fits())throw new Error('أحد صفوف التقرير طويل جداً لصفحة PDF. اختصر وصف المادة.');addPage();current=makeTable();current.copy.append(foot);}
     if(!fits())throw new Error('ملخص الجدول أطول من صفحة PDF');
    }
   }
  }else if(source.nodeType===1&&(source.hasAttribute('data-pdf-flow')||source.querySelector('table'))){
   for(const child of source.childNodes)flow(child,[...ancestors,source]);
  }else appendBlock(source,ancestors);
 };
 addPage();for(const child of sheet.childNodes)flow(child);
 pages.forEach((p,i)=>{const foot=footer?footer.cloneNode(true):doc.createElement('div');foot.className='foot';foot.textContent+=(foot.textContent?' • ':'')+'صفحة '+(i+1)+' من '+pages.length;p.append(foot)});
 return pages;
}

// A foreignObject loaded as an image cannot read external font URLs. Inline
// the same local files used by HTML print before measuring and rasterizing.
const localFontData=new Map();
function embeddedFont(url){
 if(!localFontData.has(url)){
  const request=fetch(url,{cache:'force-cache'}).then(async response=>{
   if(!response.ok)throw new Error('تعذر تحميل خط المستند.');
   const bytes=await response.arrayBuffer();
   if(new TextDecoder().decode(bytes.slice(0,4))!=='wOFF')throw new Error('ملف خط المستند غير صالح.');
   return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([bytes],{type:'font/woff'}));
   });
  }).catch(error=>{localFontData.delete(url);throw error;});
  localFontData.set(url,request);
 }
 return localFontData.get(url);
}

export async function prepareDocumentFonts(doc){
 const style=doc.querySelector('style[data-document-font]');
 if(style){
  const css=style.textContent;
  const assets=[...css.matchAll(/url\("([^"]+)"\)/g)];
  const files=await Promise.all(assets.map(match=>{
   const url=new URL(match[1],window.location.origin);
   if(url.origin!==window.location.origin||!/^\/fonts\/[a-z0-9-]+\.woff$/.test(url.pathname))throw new Error('مسار خط المستند غير صالح.');
   return embeddedFont(url.pathname);
  }));
  let embedded=css;
  assets.forEach((match,i)=>{embedded=embedded.replace(match[0],'url("'+files[i]+'")');});
  style.textContent=embedded;
  if(doc.fonts){
   await Promise.all([400,700].map(weight=>doc.fonts.load(weight+' 16px "Solar Naskh"','العربية')));
  }
 }
 await doc.fonts?.ready;
}

export async function createPdfDocument(html){
 if(typeof document==='undefined')throw new Error('إنشاء PDF متاح من داخل البرنامج');
 const frame=document.createElement('iframe');frame.setAttribute('aria-hidden','true');frame.title='تجهيز ملف PDF';
 Object.assign(frame.style,{position:'fixed',left:'-10000px',top:'0',width:CSS_PAGE_WIDTH+'px',height:CSS_PAGE_HEIGHT+'px',border:'0',visibility:'hidden'});
 document.body.appendChild(frame);
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('استغرق تجهيز الصفحة وقتاً طويلاً')),20000);frame.onload=()=>{clearTimeout(timer);resolve();};frame.srcdoc=html;});
  const doc=frame.contentDocument;if(!doc)throw new Error('تعذر قراءة صفحة الوصل');
  await prepareDocumentFonts(doc);
  doc.querySelectorAll('.previewNav,.actions').forEach(node=>node.remove());
  const sheets=[...doc.querySelectorAll('.sheet')];if(!sheets.length)sheets.push(doc.body);
  // SVG foreignObject has no HTML body ancestor. Freeze inherited typography
  // so rasterized rows have exactly the same height as the pagination layout.
  for(const sheet of sheets){
  const typography=doc.defaultView.getComputedStyle(sheet);
  for(const property of ['font-size','font-family','font-weight','line-height','letter-spacing','color']){
   sheet.style.setProperty(property,typography.getPropertyValue(property));
  }
  sheet.style.setProperty('width','190mm','important');sheet.style.setProperty('max-width','none','important');sheet.style.setProperty('min-height','0','important');sheet.style.setProperty('margin','0 auto','important');sheet.style.setProperty('padding','0','important');
  }
  doc.documentElement.style.cssText+=';width:794px!important;min-height:0!important;overflow:visible!important;background:#fff!important';
  doc.body.style.cssText+=';width:794px!important;min-height:0!important;margin:0!important;padding:0!important;overflow:visible!important;background:#fff!important';
  const styles=[...doc.querySelectorAll('style')];
  const reports=sheets.flatMap(sheet=>reportPages(sheet,doc)),images=[];
  for(const page of reports){const body=page.cloneNode(true);body.height=CSS_PAGE_HEIGHT;images.push(await jpegPage(doc,body,styles,0,CSS_PAGE_HEIGHT));}
  return {blob:makePdfObjects(images),pages:images};
 }finally{frame.remove();}
}

export async function createPdf(html){return (await createPdfDocument(html)).blob;}

export async function sharePdf(title,html){
 return sharePreparedPdf(title,await createPdf(html));
}

// A prepared file lets navigator.share run directly in the user's click event.
// Rendering before that call can consume transient browser activation.
export async function sharePreparedPdf(title,blob){
 const filename=pdfFilename(title),file=new File([blob],filename,{type:'application/pdf'});
 if(typeof navigator!=='undefined'&&navigator.share&&navigator.canShare?.({files:[file]})){
  try{await navigator.share({title,files:[file]});return 'shared';}
  catch(error){if(error?.name==='AbortError')return 'cancelled';}
 }
 downloadPreparedPdf(title,blob);
 return 'downloaded';
}

export async function downloadPdf(title,html){
 downloadPreparedPdf(title,await createPdf(html));
}
export function downloadPreparedPdf(title,blob){
 const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=pdfFilename(title);document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
