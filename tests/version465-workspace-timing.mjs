// Point SOLAR_APP_URL and SOLAR_BASELINE_URL at loopback Next production
// builds against the same disposable V4 fixture. No timing threshold in CI.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

const routes={
 sale:'.wholesaleInvoicePolicy[data-tier]',
 system:'.warehouseLocationField select',
 customerStatement:'.directoryList [role=option]',
 customerDebts:'.accountOpenCustomer'
};
const versions={before:process.env.SOLAR_BASELINE_URL,after:process.env.SOLAR_APP_URL};
const browsers=[],times={},runs=5,delay=180;
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];

try{
 for(const [version,url] of Object.entries(versions)){
  assert.equal(new URL(url).hostname,'127.0.0.1');
  process.env.SOLAR_APP_URL=url;
  const {createHarness}=await import('./version4-browser-support.mjs?version='+version);
  const h=await createHarness('timing-'+version);
  h.setIntercept(async()=>{await wait(delay);return false;});
  browsers.push({version,h});
 }
 for(let i=0;i<runs;i++){
  for(const [section,selector] of Object.entries(routes)){
   const group=times[section]??={before:[],after:[]};
   for(const {version,h} of i%2?browsers.slice().reverse():browsers){
    const {page,ctx}=await h.open('admin','/?section=home');
    try{
     await page.locator('.premiumDashboard').waitFor();
     await wait(delay+240);
     const link=page.locator('.premiumDashboard a[href="/?section='+section+'"]').first();
     await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('switch'),{capture:true,once:true}));
     await link.click();
     const result=await page.waitForFunction(({section,selector})=>{
      if(!document.querySelector(selector))return;
      if(['sale','system'].includes(section)&&!document.querySelector('.warehouseLocationField select')?.value)return;
      return Math.round(performance.now()-performance.getEntriesByName('switch')[0].startTime);
     },{section,selector});
     group[version].push(await result.jsonValue());
     await wait(260);
     assert.deepEqual(h.errors,[]);
    }finally{await ctx.close();}
   }
  }
 }
 console.table(Object.entries(times).map(([section,{before,after}])=>({
  section,beforeMs:median(before),afterMs:median(after),
  reduction:Math.round((1-median(after)/median(before))*100)+'%'
 })));
}finally{for(const {h} of browsers)await h.close();}
