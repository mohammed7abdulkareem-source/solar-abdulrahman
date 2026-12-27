// Run from the repository root with Playwright, esbuild and Chromium in an
// isolated test directory. No credentials or connection to the live app.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const local=createRequire(resolve(process.env.SOLAR_QA_DEPS||'.','package.json'));
const {build}=local('esbuild'),{chromium}=local('playwright-core');
const source=await readFile('app/layout.js','utf8');
const styles=Array.from(source.matchAll(/import '\.\/([\w-]+\.css)';/g),m=>"import './app/"+m[1]+"';").join('\n');
const built=await build({
 stdin:{contents:styles+"\nimport './tests/mobile-v46-fixture.jsx';",resolveDir:process.cwd()},
 bundle:true,write:false,outfile:'mobile.js',platform:'browser',minify:false,jsx:'automatic',
 loader:{'.js':'jsx'},define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'offline',setup(b){
  b.onResolve({filter:/.*/},args=>{
   if(args.kind==='url-token')return {path:args.path,external:true};
   if(args.path==='next/dynamic')return {path:'dynamic',namespace:'mock'};
   if(/\/supabase(\.js)?$/.test(args.path))return {path:'supabase',namespace:'mock'};
  });
  b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({resolveDir:process.cwd(),contents:path==='dynamic'?
   `import React from 'react';export default function dynamic(load){const C=React.lazy(load);
     return props=>React.createElement(React.Suspense,{fallback:null},React.createElement(C,props));}`:
   `module.exports={supabase:{rpc:(name,params)=>{
       const result=Promise.resolve({data:window.mockSolarRpc(name,params)});
       result.abortSignal=()=>result;return result;
    }}};`}));
 }}]
});
const asset=ext=>built.outputFiles.find(f=>f.path.endsWith(ext)).text;
const opts={headless:true};
if(process.env.SOLAR_QA_BROWSER)opts.executablePath=process.env.SOLAR_QA_BROWSER;
else{
 const chrome=local('@sparticuz/chromium');
 opts.executablePath=await chrome.executablePath();opts.args=chrome.args;
}
const browser=await chromium.launch(opts);
try{
 const ctx=await browser.newContext({viewport:{width:390,height:870},locale:'ar-IQ',hasTouch:true,serviceWorkers:'block'});
 const failures=[];
 await ctx.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='https://solar.test')return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ar" dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><body class="premiumSolar"><div id="app"></div></body></html>'});
  if(/^\/fonts\/[\w-]+\.woff2$/.test(url.pathname))return route.fulfill({path:'public'+url.pathname,contentType:'font/woff2'});
  return route.abort();
 });
 const page=await ctx.newPage();
 page.on('pageerror',e=>failures.push(e.message));
 page.setDefaultTimeout(8000);
 await page.goto('https://solar.test/');
 await page.addStyleTag({content:asset('.css')});
 await page.addScriptTag({content:asset('.js')});
 const setView=key=>page.evaluate(key=>window.showDemo(key),key);
 const element=selector=>page.locator(selector);
 const show=selector=>element(selector).first().waitFor({state:'visible'});
 const click=selector=>element(selector).first().click();
 let checks=0;
 async function fit(selector){
  await show(selector);
  for(const [width,large] of [[320,false],[360,true],[390,false],[430,true],[768,false],[1366,false]]){
   await page.setViewportSize({width,height:875});
   const result=await page.evaluate(async ({large,selector})=>{
    document.body.dataset.solarText=large?'large':'standard';
    await document.fonts.ready;
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const rect=document.querySelector(selector).getBoundingClientRect();
    return [document.documentElement.scrollWidth-innerWidth,rect.left,rect.right-innerWidth];
   },{large,selector});
   assert.ok(result[0]<=2&&result[1]>=-2&&result[2]<=2,[selector,width,large,result].join(' '));
   checks++;
  }
  await page.setViewportSize({width:390,height:875});
  await page.evaluate(()=>document.body.removeAttribute('data-solar-text'));
 }
 await setView('customers');
 await fit('.clientFailure');
 assert.equal(await element('.uiEmpty').count(),0);
 await click('.clientFailure button');await fit('.clientBook');
 assert.equal(await element('.clientEntry').count(),12);
 await click('.clientSearch button');await fit('.clientFilters');
 await element('.clientSearch input').fill('منظومات');
 await show('.clientEntry');
 assert.equal(await element('.clientEntry').count(),1);
 await click('.clientEntry button.customerCard');assert.equal(await page.evaluate(()=>window.testCustomer),1);
 await setView('replacements');await fit('.rxWorkspace');
 await click('.rxWorkspace button.rxPrimary');await fit('.rxInvoice');
 await click('.rxInvoice');await click('[data-original="2"]');await show('.rxPicked');
 await element('.rxUnits input').first().fill('٢');
 await click('.rxPicked .rxLink');
 await click('.rxItems button:has-text("INVERTER")');
 await click('.rxAdd');await click('[data-original="3"]');
 await fit('.rxFormBody');
 await click('.rxReasons button');
 await click('button:has-text("على الزبون")');
 await element('.rxField input[placeholder="0"]').fill('٧٥٠٠٠');
 await click('.rxFormBody button[type=submit]');
 await fit('.rxReviewPair');
 assert.equal(await element('.rxReviewPair').count(),2);
 await click('button:has-text("إرسال الفاتورة إلى المخزن")');
 await show('.rxDetails');
 const payload=await page.evaluate(()=>window.testCalls.find(c=>c.action==='create')?.payload);
 assert.equal(payload.difference,75000);assert.equal(payload.lines.length,2);
 assert.equal(payload.lines[0].substituteId,4);assert.equal(payload.lines[0].qty,2);
 await setView('keeper');await fit('.rxDetails');
 assert.equal(await element('.rxDifference').count(),0);
 await click('.rxDetails button.rxPrimary');await fit('.rxConfirm');
 await element('.rxReceive input').nth(1).fill('1');
 await click('.rxConfirm button.rxPrimary');
 const incoming=await page.evaluate(()=>window.testCalls.find(c=>c.action==='receive')?.payload);
 assert.deepEqual(incoming.lines,[{id:81,qty:0},{id:82,qty:1}]);
 await setView('profit');await fit('.pdHome');
 assert.equal(await element('.pdStats .pdTile').count(),5);
 assert.ok((await element('[data-metric=net]').innerText()).includes('40,000,000'));
 assert.equal(await page.evaluate(()=>window.testCalls.some(c=>c.payload?.includeItems)),false);
 for(const key of ['sales','materials','expenses','net','margin','distributed','remaining','internal','customer','combined']){
  await click('[data-metric="'+key+'"]');await show('.pdDrill');
  if(['distributed','remaining','net'].includes(key))await fit('.pdDrill');
  await click('.pdBack button');await show('.pdHome');
 }
 for(const key of ['materialsList','brands']){
  await click('[data-report="'+key+'"]');await fit('.pdProducts');
  await click('.pdSelect');await fit('.pdGroup .pdFacts');
  await click('.pdBack button');await show('.pdHome');
 }
 for(const key of ['customers','receipts','systems']){
  await click('[data-report="'+key+'"]');await fit('.receiptExplorer');
  await click('.pdBack button');await show('.pdHome');
 }
 assert.ok(await page.evaluate(()=>window.testCalls.some(c=>c.payload?.includeItems)));
 await setView('personal');
 await fit('.profitCycle');
 await click('.cycleMovements summary');
 await click('[data-testid=cycle-earned]');
 await show('.cycleMovements[open] .cycleRows');
 await click('.cycleMode button:has-text("حسب الفترة")');
 await fit('.personalProfitSummary');
 await click('[data-testid=personal-period-earned]');
 await show('.personalProfitLedger[open] .personalProfitEntries');
 await click('[data-testid=personal-current-balance]');
 await show('.profitCycle');
 assert.equal(await element('.pdStats').count(),0);
 assert.equal(await page.evaluate(()=>window.testCalls.some(c=>c.payload?.ownerId==='demo-owner'&&(c.payload.includeDashboard||c.payload.includeItems))),false);
 assert.deepEqual(failures,[]);
 console.log('All phone and desktop cases passed',checks);
}finally{
 await browser.close();
}
