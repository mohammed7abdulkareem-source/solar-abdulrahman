import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {a4} from '../app/document-template.mjs';
const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const dir=process.env.SOLAR_PREVIEW_ARTIFACTS||'/workspace/solar-review/v386/preview';await mkdir(dir,{recursive:true});
const server=createServer(async(req,res)=>{try{
 if(req.url==='/fail/pdf-share.mjs'){res.setHeader('Content-Type','application/javascript');res.end("export async function createPdfDocument(){throw new Error('simulated raster failure')} export function downloadPdf(){} export {prepareDocumentFonts} from '/pdf-share.mjs';");return;}
 if(['/stall/pdf-share.mjs','/stall-native/pdf-share.mjs'].includes(req.url)){
  const native=req.url.startsWith('/stall-native/');
  res.setHeader('Content-Type','application/javascript');
  res.end((native?"export async function createPdfDocument(){throw new Error('simulated raster failure')}":"export {createPdfDocument} from '/pdf-share.mjs';")+`
   export {downloadPdf} from '/pdf-share.mjs';
   export function prepareDocumentFonts(doc){
    const view=doc.defaultView;
    view.print=()=>{view.__printCount=(view.__printCount||0)+1};
    if(doc.getElementById('pdfPrint')){
     const decode=view.HTMLImageElement.prototype.decode;
     view.HTMLImageElement.prototype.decode=async function(){
      await decode.call(this);
      await new Promise(resolve=>{view.__releaseDecode=resolve});
     };
    }
    return new Promise(()=>{});
   }
  `);return;
 }
 const path=req.url.split('?')[0];
 if(path.endsWith('.mjs')){res.setHeader('Content-Type','application/javascript');res.end(await readFile(new URL('../app/'+path.split('/').at(-1),import.meta.url)));return;}
 if(path.startsWith('/fonts/')){res.setHeader('Content-Type','font/woff');res.end(await readFile(new URL('../public'+path,import.meta.url)));return;}
 res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><body><button id="open">معاينة المستند</button></body></html>');
 }catch{res.statusCode=404;res.end('missing');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']}),errors=[],results=[];
const html=a4('وصل اختبار الطباعة','<h2>المخزن الرئيسي</h2><table><thead><tr><th>المادة</th><th>العدد</th></tr></thead><tbody><tr><td>بطارية المعاينة</td><td>2</td></tr></tbody></table>','500,000 د.ع');
try{
 for(const scenario of ['popup','blocked','render-failure','stalled-toolbar','stalled-native']){
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(base);
  await page.evaluate(async({html,scenario})=>{const paths={'render-failure':'/fail','stalled-toolbar':'/stall','stalled-native':'/stall-native'};
   const module=await import((paths[scenario]||'')+'/pdf-preview.mjs');
   if(!['popup','stalled-toolbar'].includes(scenario))window.open=()=>null;
   document.querySelector('#open').onclick=()=>module.previewPdf(html,'وصل الطباعة',undefined,{autoPrint:scenario.startsWith('stalled-')});},{html,scenario});
  const isPopup=['popup','stalled-toolbar'].includes(scenario);
  const popupWait=isPopup?page.waitForEvent('popup',{timeout:10000}).catch(e=>({failed:e.message})):null;await page.getByRole('button',{name:'معاينة المستند',exact:true}).click({noWaitAfter:true,timeout:5000});
  let view;
  if(popupWait){view=await popupWait;if(view.failed){console.log(await page.evaluate(()=>({body:document.body.innerText,open:typeof window.open,errors:window.__errors})));throw new Error(view.failed)}}else{await page.getByRole('dialog',{name:'معاينة المستند',exact:true}).waitFor();view=await(await page.locator('iframe[title="معاينة المستند والطباعة"]').elementHandle()).contentFrame();assert.equal(await page.locator('#open').evaluate(x=>x.inert||x.parentElement.inert),true);}
  if(scenario==='stalled-toolbar'){
   await view.waitForFunction(()=>typeof window.__releaseDecode==='function');
   assert.ok(await view.locator('#pdfPrint').isDisabled(),'print enabled before the image decoded');
   await view.evaluate(()=>window.__releaseDecode());
  }
  await view.locator('#pdfPrint:not([disabled])').waitFor({timeout:10000});
  if(scenario==='stalled-native'){
   const native=await(await view.locator('iframe.nativeDocumentPreview').elementHandle()).contentFrame();
   await native.getByText('بطارية المعاينة',{exact:true}).waitFor();
   await native.waitForFunction(()=>window.__printCount===1,undefined,{timeout:5000});
   await view.locator('#pdfPrint').click();
   assert.equal(await native.evaluate(()=>window.__printCount),2);
  }else if(scenario==='render-failure'){
   const native=await(await view.locator('iframe.nativeDocumentPreview').elementHandle()).contentFrame();await native.getByText('بطارية المعاينة',{exact:true}).waitFor();assert.ok((await view.locator('#pdfNotice').innerText()).includes('طباعته مباشرة'));await native.evaluate(()=>window.print=()=>{window.__printed=true});await view.locator('#pdfPrint').click();assert.equal(await native.evaluate(()=>window.__printed),true);await view.locator('#pdfRetry').waitFor();
  }else{
   if(scenario==='stalled-toolbar')assert.equal(await view.evaluate(()=>window.__printCount),1);
   assert.ok(await view.locator('.pdfPage img').count()>0);await view.evaluate(()=>window.print=()=>{window.__printed=true});await view.locator('#pdfPrint').click();assert.equal(await view.evaluate(()=>window.__printed),true);
  }
  await (isPopup?view:page).screenshot({path:dir+'/'+scenario+'.png'});if(isPopup){
   const closed=view.waitForEvent('close');
   await view.locator('#pdfClose').click({noWaitAfter:true}).catch(error=>{if(!view.isClosed())throw error;});
   await closed;
  }else await view.locator('#pdfClose').click();
  if(!isPopup){assert.equal(await page.locator('.inlineDocumentPreview').count(),0);assert.equal(await page.locator('#open').evaluate(x=>x.inert),false);assert.equal(await page.evaluate(()=>document.body.style.overflow),'');}
  results.push({scenario,preview:true,printInvoked:true,closeRestoresApp:true});await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile(dir+'/results.json',JSON.stringify({pass:true,results,errors},null,2));console.log('PASS popup and inline preview, decoded-page auto-print with stalled toolbar fonts, native fallback print and close/focus/inert cleanup');
}catch(error){await writeFile(dir+'/failure.json',JSON.stringify({message:error.message,errors},null,2));throw error;}finally{await browser.close();server.close();}
