// Compact accounting ledger against real local stock records, never production.
import assert from 'node:assert/strict';
process.env.SOLAR_FIXTURE_DB ||= 'solar_v416_browser';
process.env.SOLAR_FIXTURE_API ||= 'http://127.0.0.1:3159';
process.env.SOLAR_APP_URL ||= 'http://127.0.0.1:3100';
process.env.SOLAR_ARTIFACT_DIR ||= '/workspace/solar-review/v416/material-table-browser';
const {rpc,sql,fingerprint,createHarness}=await import('./version4-browser-support.mjs');
const admin='00000000-0000-0000-0000-000000415501',warehouse='00000000-0000-0000-0000-000000415503',other='00000000-0000-0000-0000-000000415504';
const A=-415501,B=-415502,F=-415601,codeA='V415-A-15',codeB='V415-B-15',codeF='V416-FRACTION';
const call=(actor,id,filters={},status=200)=>rpc(actor,'solar_inventory',{action:'material_report',payload:{productId:id,...filters}},status);
const h=await createHarness('material-table-browser'),number=s=>Number(s.replaceAll(',','').replaceAll('−','-'));
const table=p=>p.getByTestId('material-movement-table'),mainRows=p=>table(p).locator('tbody>tr[data-movement-id]'),picker=p=>p.getByRole('combobox',{name:'البحث عن مادة للحركة',exact:true});
const openLedger=p=>p.locator('[data-movement-mode="ledger"]').click();
const edit=p=>p.getByRole('button',{name:'تعديل معايير الكشف',exact:true}).click();
const submit=p=>p.getByRole('button',{name:'عرض حركة المادة',exact:true}).click();
async function choose(p,code){await picker(p).fill(code);await p.getByRole('option',{name:new RegExp(code)}).tap();await p.locator('.mlCompactProduct').filter({hasText:code}).waitFor();await table(p).waitFor();}
async function assertRows(p,expected){
 await p.waitForFunction(n=>document.querySelectorAll('[data-testid="material-movement-table"] tbody>tr[data-movement-id]').length===n,expected.length);
 const actual=await mainRows(p).evaluateAll(rows=>rows.map(r=>({id:r.dataset.movementId,balance:r.querySelector('[data-testid="material-row-balance"]').dataset.balance,balanceText:r.querySelector('[data-testid="material-row-balance"]').textContent,quantity:r.querySelector('[data-testid="material-row-quantity"]').textContent,date:r.querySelector('time').textContent})));
 assert.deepEqual(actual.map(r=>r.id),expected.map(r=>r.id),'one chronological row for every returned movement');
 for(let i=0;i<expected.length;i++){const a=actual[i],e=expected[i];assert.equal(Number(a.balance),Number(e.balance));assert.equal(number(a.balanceText),Number(e.balance));assert.ok(a.quantity.startsWith(Number(e.inQty)>0?'+':Number(e.outQty)>0?'−':'0'),'explicit quantity sign '+e.id);assert.equal(number(a.quantity),Number(e.inQty)-Number(e.outQty));assert.ok(a.date.length>5);}
 return actual;
}
async function footer(p,rows){const expected=new Map();for(const r of rows)expected.set(String(r.warehouseId),Number(r.balance));const values=await p.getByTestId('material-last-balance').evaluateAll(els=>els.map(el=>({warehouse:el.dataset.warehouseId,balance:Number(el.dataset.balance),text:el.querySelector('bdi').textContent})));assert.equal(values.length,expected.size);for(const item of values){assert.equal(item.balance,expected.get(item.warehouse));assert.equal(number(item.text),item.balance);}}
async function absent(p){assert.equal(await table(p).count(),0);assert.equal(await p.locator('.mlWorkspace .reportExport').count(),0);assert.equal(await p.getByTestId('material-current-qty').count(),0);}
async function exportReport(page,ctx,label){
 const toggle=page.getByRole('button',{name:'طباعة الكشف وحفظه ومشاركته',exact:true});
 const actions=page.locator('.mlWorkspace .reportExport');
 assert.equal(await actions.count(),0,'the ledger must not prepare the entire PDF until requested');
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.click();
 assert.equal(await toggle.getAttribute('aria-expanded'),'true');
 return h.report(page,ctx,actions,label);
}
async function layout(p,label){
 const region=p.getByRole('region',{name:'جدول حركة المادة',exact:true});
 const widths=[320,360,390,768,1366];
 for(const width of widths){
  await p.setViewportSize({width,height:920});
  await region.scrollIntoViewIfNeeded();
  assert.equal(await region.getAttribute('tabindex'),'0');
  await region.focus();
  const dimensions=await region.evaluate(el=>{
   const box=el.getBoundingClientRect();
   const rows=Array.from(el.querySelectorAll('tbody tr[data-movement-id]'));
   const fits=node=>{
    const cell=node.getBoundingClientRect();
    return cell.width>0&&cell.height>0&&cell.left>=box.left-1&&cell.right<=box.right+1;
   };
   return {client:el.clientWidth,scroll:el.scrollWidth,
    cards:rows.every(row=>getComputedStyle(row).display==='grid'),
    table:getComputedStyle(el.querySelector('table')).display,
    inside:rows.every(row=>fits(row)&&[...row.querySelectorAll('td')].every(fits)),
    labels:rows.every(row=>fits(row.querySelector('.mlCellBalance .mlMobileLabel'))),
   };
  });
  if(width<=760){
   assert.ok(dimensions.cards&&dimensions.labels,'labelled movement cards at '+width);
   assert.ok(dimensions.scroll<=dimensions.client+1&&dimensions.inside,'all card fields visible without horizontal scrolling at '+width);
  }else assert.equal(dimensions.table,'table','accounting ledger on wider screens');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page stays within '+width);
  await p.locator('.mlTableCaption').evaluate(el=>el.scrollIntoView({block:'start'}));
  await p.evaluate(()=>window.scrollBy(0,-95));
  await p.screenshot({path:h.dir+'/'+label+'-'+width+'.png',animations:'disabled'});
 }
 await p.setViewportSize({width:390,height:920});
 h.checks[label+'Responsive']=widths;
}
const containsAll=(html,rows)=>{const ids=[...html.matchAll(/data-movement-id="([^"]+)"/g)].map(m=>m[1]);assert.deepEqual(ids,rows.map(r=>r.id));};
let release;
try{
 const before=fingerprint(),full=await call(admin,A),fraction=await call(admin,F),alternate=await call(admin,B),priced=await call(admin,A,{withPrices:true});assert.equal(fraction.rows.length,37);assert.equal(fraction.rows[0].balance,-1.5);assert.equal(fraction.currentQty,6.125);assert.ok(fraction.rows.some(r=>r.inQty===0.125));
 for(const rows of[full.rows,fraction.rows])for(let i=1;i<rows.length;i++)assert.ok(new Date(rows[i-1].date)<=new Date(rows[i].date));
 const session=await h.open(admin,'/?section=stockMovement'),p=session.page;
 await openLedger(p);await picker(p).waitFor();await picker(p).fill(codeA);await p.getByRole('option',{name:new RegExp(codeA)}).waitFor();await picker(p).press('Enter');await table(p).waitFor();
 assert.equal(await table(p).evaluate(el=>el.tagName),'TABLE');assert.equal(await table(p).locator('thead th[scope="col"]').count(),6);assert.equal(await p.locator('article.mlMovement').count(),0);assert.equal(await p.locator('.mlSupplement').getAttribute('open'),null);
 await assertRows(p,full.rows);await footer(p,full.rows);await layout(p,'compact-ledger');
 // Full information is available on demand without duplicating or reordering events.
 const adjust=full.rows.find(r=>r.kind==='stock_adjustment'),sale=full.rows.find(r=>r.kind==='sale'),purchase=full.rows.find(r=>r.kind==='purchase');
 async function expand(row){
  const tr=p.locator('tr[data-movement-id="'+row.id+'"]');
  const button=tr.getByRole('button',{name:/تفاصيل الحركة/});
  await button.click();
  const detail=p.locator('tr[data-movement-detail="'+row.id+'"]');
  await detail.waitFor();
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  const prior=detail.getByText('الرصيد قبل الحركة',{exact:true}).locator('..').locator('bdi');
  assert.equal(number(await prior.innerText()),row.balance-row.inQty+row.outQty);
  return detail;
 }
 const detail=await expand(adjust);assert.ok((await detail.innerText()).includes('نهاية ملاحظة الجدول V416'));assert.ok((await detail.innerText()).includes(adjust.note));await assertRows(p,full.rows);assert.equal(await table(p).locator('tbody>tr').count(),full.rows.length+1);
 const saleDetail=await expand(sale);assert.ok((await saleDetail.innerText()).includes('مجهز كشف المواد'));assert.ok((await saleDetail.innerText()).includes('مسؤول تجهيز المخزن'));assert.ok((await saleDetail.innerText()).includes('بائع كشف المواد'));
 const purchaseDetail=await expand(purchase);assert.ok((await purchaseDetail.innerText()).includes(purchase.party));assert.ok(!(await purchaseDetail.innerText()).includes('بانتظار التجهيز'));assert.ok(!(await purchaseDetail.innerText()).includes('مسؤول تجهيز المخزن'));await p.locator('tr[data-movement-id="'+purchase.id+'"]').getByRole('button').click();
 h.checks.oneRowChronologyAndCompleteExpandedDetails=true;
 const kind=p.getByLabel('نوع حركة المادة',{exact:true});
 await kind.selectOption('sale');
 const sales=full.rows.filter(r=>r.kind==='sale');
 await assertRows(p,sales);
 await footer(p,sales);
 const sold=sales.reduce((total,row)=>total+row.outQty,0);
 assert.deepEqual((await p.locator('.mlFigures bdi').allInnerTexts()).map(number),[0,sold,-sold]);
 await p.getByRole('button',{name:'مسح التصفية',exact:true}).click();
 await assertRows(p,full.rows);
 assert.equal(await kind.inputValue(),'all');
 const directions=p.getByRole('group',{name:'اتجاه حركة المادة',exact:true});await directions.getByRole('button',{name:'خروج',exact:true}).click();await assertRows(p,full.rows.filter(r=>r.outQty>0));await footer(p,full.rows.filter(r=>r.outQty>0));await directions.getByRole('button',{name:'دخول',exact:true}).click();await assertRows(p,full.rows.filter(r=>r.inQty>0));await directions.getByRole('button',{name:'الكل',exact:true}).click();
 await p.getByLabel('بحث تفاصيل حركة المادة',{exact:true}).fill('مورد كشف دولار');await assertRows(p,full.rows.filter(r=>r.party==='مورد كشف دولار'));await p.getByLabel('بحث تفاصيل حركة المادة',{exact:true}).fill('');
 const today=sql("select(now()at time zone'Asia/Baghdad')::date::text"),dated=await call(admin,A,{from:today});await edit(p);
 const periods=p.getByRole('group',{name:'فترة حركة المادة',exact:true});
 await periods.getByRole('button',{name:'اليوم',exact:true}).click();
 for(const name of ['بداية حركة المادة','نهاية حركة المادة'])assert.equal(await p.getByLabel(name,{exact:true}).inputValue(),today);
 await periods.getByRole('button',{name:'كل الفترات',exact:true}).click();
 assert.equal(await p.getByLabel('نهاية حركة المادة',{exact:true}).inputValue(),'');
 await p.getByLabel('بداية حركة المادة',{exact:true}).fill(today);await p.getByRole('button',{name:'عرض حركة المادة',exact:true}).click();await assertRows(p,dated.rows);for(const r of dated.rows)assert.equal(r.balance,full.rows.find(x=>x.id===r.id).balance);
 await edit(p);await p.getByLabel('مخزن كشف المادة',{exact:true}).selectOption('2');await p.getByRole('button',{name:'عرض حركة المادة',exact:true}).click();await assertRows(p,dated.rows.filter(r=>r.warehouseId===2));await footer(p,dated.rows.filter(r=>r.warehouseId===2));assert.equal(number(await p.getByTestId('material-current-qty').innerText()),2);
 await edit(p);await p.getByLabel('مخزن كشف المادة',{exact:true}).selectOption('');await p.getByLabel('بداية حركة المادة',{exact:true}).fill('');await p.getByLabel('عرض الأسعار المثبتة بالمستند',{exact:true}).check();await submit(p);await p.getByTestId('material-row-price').first().waitFor();await assertRows(p,priced.rows);assert.equal(await table(p).locator('thead th').count(),7);
 assert.ok((await p.getByTestId('material-row-price').allTextContents()).some(t=>t.includes('2,075')));assert.ok((await p.getByTestId('material-row-price').allTextContents()).some(t=>t.includes('3,000')));assert.equal((await p.locator('tr[data-movement-id="'+full.rows.find(r=>r.kind==='system').id+'"]').getByTestId('material-row-price').locator('bdi').innerText()).trim(),'—');
 await layout(p,'priced-ledger');const pricedHtml=await exportReport(p,session.ctx,'compact-priced');containsAll(pricedHtml,full.rows);const pdfNote=await p.evaluate(({html,id})=>{const doc=new DOMParser().parseFromString(html,'text/html');return Array.from(doc.querySelectorAll('[data-note-for="'+id+'"] .mlReportNote')).map(cell=>cell.textContent).join('')},{html:pricedHtml,id:adjust.id});assert.equal(pdfNote,adjust.note);assert.ok(pricedHtml.includes('مجهز كشف المواد'));assert.ok(pricedHtml.includes('2,075 د.ع'));h.checks.filtersDoNotRecalculateAndPriceOptInExact=true;
 await edit(p);await p.getByLabel('عرض الأسعار المثبتة بالمستند',{exact:true}).uncheck();await p.getByTestId('material-row-price').first().waitFor({state:'detached'});await choose(p,codeF);assert.equal(number(await p.getByTestId('material-current-qty').innerText()),6.125);
 await assertRows(p,fraction.rows.slice(0,30));await footer(p,fraction.rows);assert.equal((await mainRows(p).first().getByTestId('material-row-quantity').innerText()).trim(),'−1.5');assert.ok((await p.getByTestId('material-row-quantity').allTextContents()).includes('+0.125'));assert.equal((await mainRows(p).first().getByTestId('material-row-balance').innerText()).trim(),'−1.5');
 await layout(p,'fraction-negative-ledger');await p.getByRole('navigation',{name:'صفحات كشف المادة',exact:true}).getByRole('button',{name:'التالي',exact:true}).click();await assertRows(p,fraction.rows.slice(30));await footer(p,fraction.rows);h.checks.lastBalancePerWarehouseAcrossAllFilteredPages=true;assert.equal(number(await mainRows(p).last().getByTestId('material-row-balance').innerText()),6.125);
 const plainHtml=await exportReport(p,session.ctx,'compact-fraction-plain');containsAll(plainHtml,fraction.rows);assert.ok(plainHtml.includes('0.125'));assert.ok(plainHtml.includes('−1.5'));assert.ok(!plainHtml.includes('2,000 د.ع'));assert.ok(!plainHtml.includes('1,000 د.ع'));assert.ok(h.checks['compact-fraction-plainPDF'].pages>=2);h.checks.fractionalAndNegativeBalancesAndAll37PdfRows=true;
 // Starting a new search removes the old table/export immediately, including page two.
 await edit(p);await picker(p).fill('15KW');await absent(p);await p.getByRole('option',{name:new RegExp(codeB)}).tap();await assertRows(p,alternate.rows);
 let held=false;const gate=new Promise(resolve=>{release=resolve});h.setIntercept(async({route,call,response})=>{if(!held&&call.body?.action==='material_report'&&call.body.payload.productId===A){held=true;await gate;await route.fulfill({response});return true;}return false;});
 await edit(p);await picker(p).fill(codeA);await p.getByRole('option',{name:new RegExp(codeA)}).tap();for(let i=0;!held&&i<100;i++)await new Promise(resolve=>setTimeout(resolve,20));assert.ok(held);await edit(p);await choose(p,codeB);await assertRows(p,alternate.rows);release();release=null;h.setIntercept(null);await p.waitForTimeout(200);await assertRows(p,alternate.rows);
 let failure=true;h.setIntercept(async({route,call})=>{if(failure&&call.body?.action==='material_report'){failure=false;await route.fulfill({status:503,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({code:'TEST503',message:'تعذر تأكيد الجدول التجريبي'})});return true;}return false;});await edit(p);await submit(p);await p.getByRole('button',{name:'إعادة المحاولة',exact:true}).waitFor();await absent(p);h.setIntercept(null);await p.getByRole('button',{name:'إعادة المحاولة',exact:true}).click();await assertRows(p,alternate.rows);h.checks.newSearchDelayedResponseAndRefreshFailureSafe=true;
 const stock=await h.open(warehouse,'/?section=stockMovement');await openLedger(stock.page);await choose(stock.page,codeA);const scoped=await call(warehouse,A);await assertRows(stock.page,scoped.rows);assert.equal(await stock.page.getByTestId('material-row-price').count(),0);assert.equal(await stock.page.getByLabel('عرض الأسعار المثبتة بالمستند',{exact:true}).count(),0);await call(warehouse,A,{withPrices:true},403);
 const foreign=await h.open(other,'/?section=stockMovement');await openLedger(foreign.page);await choose(foreign.page,codeA);await assertRows(foreign.page,[]);assert.ok(!(await table(foreign.page).innerText()).includes('زبون بيع الألواح'));h.checks.warehousePricesAndForeignReceiptPrivacyPreserved=true;
 assert.equal(fingerprint(),before);h.checks.stockFinanceFingerprintUnchanged=before;await h.finish();console.log('PASS V4.1.6 native compact ledger, signed fractional quantities, negative/saved balances, row details, responsive cards without mobile overflow, scoped prices and complete multipage PDFs.');
}catch(error){release?.();await h.fail(error);throw error;}finally{await h.close();}
