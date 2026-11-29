// Compare the actual SVG image used by PDF export with the same page without
// its embedded fonts. Identical CSS family names alone cannot prove glyph use.
import assert from 'node:assert/strict';
import {a4} from '../app/document-template.mjs';
import {printFixtureServer} from './print-fixture-server.mjs';

const {chromium}=await import(process.env.SOLAR_PLAYWRIGHT_MODULE||'playwright-core');
const server=await printFixtureServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const context=await browser.newContext();
 const page=await context.newPage();
 await page.goto('http://127.0.0.1:'+server.address().port);
 const html=a4('كشف الحساب','<p style="font-size:28px">المبلغ المستلم من مسؤول المبيعات</p><strong>الرصيد بعد الحركة</strong>');
 const first=await page.evaluate(async html=>{
  const {createPdfDocument}=await import('/pdf-share.mjs');
  let svg;
  const serialize=XMLSerializer.prototype.serializeToString;
  XMLSerializer.prototype.serializeToString=function(node){
   const value=serialize.call(this,node);
   if(node.documentElement?.localName==='svg')svg=value;
   return value;
  };
  let pdf;
  try{pdf=await createPdfDocument(html);}finally{XMLSerializer.prototype.serializeToString=serialize;}
  const imagePixels=async markup=>{
   const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(markup);await image.decode();
   const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
   const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return ctx.getImageData(0,0,canvas.width,canvas.height).data;
  };
  const withFont=await imagePixels(svg);
  const withoutFont=await imagePixels(svg.replace(/@font-face\{[^}]*\}/g,''));
  let changedPixels=0;
  for(let i=0;i<withFont.length;i+=4)if(Math.abs(withFont[i]-withoutFont[i])>40)changedPixels++;
  return {fonts:svg.match(/data:font\/woff;base64,/g)?.length,changedPixels,size:pdf.blob.size,hash:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await pdf.blob.arrayBuffer())))};
 },html);
 assert.equal(first.fonts,2);
 assert.ok(first.changedPixels>100,'embedded Naskh glyphs must change rendered pixels');
 await context.setOffline(true);
 const offline=await page.evaluate(async html=>{
  const {createPdfDocument}=await import('/pdf-share.mjs');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await (await createPdfDocument(html)).blob.arrayBuffer())));
 },html);
 assert.deepEqual(offline,first.hash);
 console.log('Verified regular/bold Naskh in export,',first.changedPixels,'glyph pixels changed, and offline PDF',first.size,'bytes.');
}finally{
 await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
