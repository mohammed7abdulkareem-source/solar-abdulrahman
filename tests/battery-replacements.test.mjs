import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {canOpenPage} from '../app/access-utils.mjs';
import {sections,sectionGroups} from '../app/section-directory.mjs';
import {searchSections} from '../app/quick-search-utils.mjs';
import {needsCloudSnapshot,workspaceSnapshotScope} from '../app/startup-pages.mjs';
import {workspaceURL} from '../app/workspace-history.mjs';
import {wholeDigits,wholeAmount,signedDifference,replacementProducts,replacementPayload,monthKey,shiftMonth,
 monthlyBreakdown,replacementDate,differenceLabel} from '../app/replacement-utils.mjs';
import {replacementSlip,replacementReport} from '../app/replacement-document.mjs';
import {a4} from '../app/document-template.mjs';
import {customerAccount} from '../app/compact-party-utils.mjs';
import {ledgerFilter,ledgerTotals} from '../app/customer-ledger-utils.mjs';
import {materialMovementGroup,materialSignedQuantity} from '../app/material-movement-utils.mjs';
import {movementLabel} from '../app/warehouse-utils.mjs';

const wholesale={active:true,user_type:'admin_staff',permissions:{sale:true,wholesaleRep:true}};
const retail={...wholesale,permissions:{system:true,retailRep:true}};
const keeper={active:true,user_type:'warehouse'};
const admin={active:true,is_admin:true,user_type:'admin_staff'};
const battery={id:11,name:'16KW/314AH',category:'بطارية',brand:'Test',qty:1,code:'0123'};
const alternate={id:22,name:'لوح شمسي',brand:'AZM',code:'0004',category:'ألواح',qty:5};
const line={invoiceId:90,original:battery,remaining:3,canAdjust:true};
const form={line,warehouseId:'4',qty:'٢',reason:'  لا تقبل الشحن ',serial:' OLD-01 ',
 substitute:alternate,direction:'credit',amount:'٥٠٬٠٠٠'};

test('sales, warehouse and administration can open replacements, no price viewer, conflicting role or installer',()=>{
 for(const profile of [wholesale,retail,keeper,admin,{active:true,permissions:{salesOffice:true,sale:true,system:true}}]){
  assert.ok(canOpenPage(profile,'replacements'));
  assert.ok(searchSections(sections,profile,'بطاريات').some(([id])=>id==='replacements'));
 }
 for(const profile of [{...wholesale,active:false},{...admin,user_type:'installer'},{active:true,permissions:{stock:true}},
  {...retail,permissions:{system:true,retailViewer:true}},{...wholesale,permissions:{sale:true,retailRep:true}},
  {active:true,permissions:{sale:true,wholesaleRep:true,retailRep:true}}]){
  assert.equal(canOpenPage(profile,'replacements'),false);
  assert.deepEqual(searchSections(sections,profile,'استبدال'),[]);
 }
 const groups=sectionGroups.find(x=>x.id==='sales').ids;
 assert.equal(groups[groups.indexOf('salesHistory')+1],'replacements');
 assert.equal(sectionGroups.flatMap(x=>x.ids).filter(id=>id==='replacements').length,1);
 assert.equal(needsCloudSnapshot('replacements'),false);
 assert.equal(workspaceSnapshotScope('replacements','columns'),'none');
 assert.equal(workspaceURL('home','https://solar.example/?section=replacements&replacement=19&updated=4.2.6'),'/');
});
test('amounts are optional signed whole dinars, never a guessed direction or silently rounded decimal',()=>{
 assert.equal(wholeDigits(' ٣۵۰۲ '),'3502');
 assert.equal(wholeAmount('۲٬۴۰۰٬۰۰۰'),2400000);
 assert.equal(wholeAmount('1,200'),1200);
 for(const bad of ['','0',-1,'5.0','−3','1/2','١٫٥','٢٬٠٠','1,2,343','1e4','1000000000001'])assert.equal(wholeAmount(bad),null);
 assert.equal(signedDifference('charge','١٢٣'),123);
 assert.equal(signedDifference('credit','۲۰۰'),-200);
 assert.equal(signedDifference('none','435'),0);
 assert.equal(signedDifference('charge',''),null);
 assert.equal(signedDifference('unknown','123'),null);
 assert.equal(differenceLabel(-400),'لصالح الزبون');
 assert.equal(differenceLabel(400),'على الزبون');
});
test('default same battery and any available replacement in the chosen warehouse',()=>{
 const options=[alternate,{...battery,id:12,qty:0},{...alternate,id:13,qty:-2},battery];
 assert.deepEqual(replacementProducts(options,'',11),[battery,alternate]);
 assert.deepEqual(replacementProducts(options,'azm ٠٠٠٤ الواح',11),[alternate]);
 assert.deepEqual(replacementProducts(options,'١٦kw Test',11),[battery]);
});
test('a single signed total applies to the entire request with a sold quantity check',()=>{
 assert.deepEqual(replacementPayload(form),{invoiceId:90,productId:11,warehouseId:4,substituteId:22,qty:2,
  expectedRemaining:3,reason:'لا تقبل الشحن',serial:'OLD-01',difference:-50000});
 for(const bad of [{qty:'4'},{qty:'1.2'},{substitute:battery},{substitute:null},{warehouseId:'none'},{reason:'  '},
  {serial:'a'.repeat(241)},{reason:'a'.repeat(501)},{line:{...line,canAdjust:false}},{direction:'charge',amount:'-1'}]){
  assert.equal(replacementPayload({...form,...bad}),null);
 }
 const free=replacementPayload({...form,substitute:battery,qty:'1',direction:'none',line:{...line,canAdjust:false}});
 assert.equal(free.difference,0);
 assert.equal(free.productId,free.substituteId);
});
test('Iraq month boundary and partial receipts distinguish returned units, substitute SKUs and same-name accounts',()=>{
 assert.equal(monthKey(new Date('2026-12-31T20:59:59Z')),'2026-12');
 assert.equal(monthKey(new Date('2026-12-31T21:00:00Z')),'2027-01');
 assert.equal(shiftMonth('2026-12',1),'2027-01');
 assert.equal(shiftMonth('2027-01',-1),'2026-12');
 assert.equal(replacementDate('2026-12-31T21:00:00Z'),'01/01/2027 · 00:00');
 const base={requester:'علي',requesterId:'a',original:battery,substitute:alternate};
 const {staff,materials}=monthlyBreakdown([{...base,event:'dispatch',qty:2},{...base,event:'return',qty:1},
  {...base,requesterId:'b',event:'dispatch',qty:1},{...base,event:'return',qty:1}]);
 assert.deepEqual(staff.map(r=>[r.id,r.dispatched,r.received]),[['a',2,2],['b',1,0]]);
 assert.deepEqual(materials.map(r=>[r.id,r.dispatched,r.received]),[[22,3,0],[11,0,2]]);
});
test('ledger signs and counts stay independent from money actually collected',()=>{
 const {rows}=customerAccount({rows:[
  {kind:'sale',total:120000,cash:false},
  {kind:'customer_payment',total:-50000,mode:'replacement_difference',cash:false},
  {kind:'system_payment',total:30000,mode:'replacement_difference',systemReceiptNo:41,cash:false},
  {kind:'customer_payment',total:9000,cash:true}]});
 assert.deepEqual(rows.map(x=>x.effect),[120000,50000,-30000,-9000]);
 assert.equal(rows[1].label,'فرق استبدال على الزبون');
 assert.match(rows[2].label,/لصالح الزبون.*41/);
 const totals=ledgerTotals(rows);
 assert.equal(totals.net,131000);assert.equal(totals.sales,120000);
 assert.equal(totals.payments,9000);assert.equal(totals.paidCount,1);
 assert.equal(ledgerFilter({all:rows},'other','استبدال').rows.length,2);
 assert.equal(ledgerFilter({all:rows},'payments','استبدال').rows.length,0);
});
test('both inventory directions filter as a replacement and preserve quantities',()=>{
 for(const kind of ['replacement_in','replacement_out']){
  assert.equal(materialMovementGroup({kind}),'replacement');
  assert.ok(movementLabel[kind]);
 }
 assert.equal(materialSignedQuantity({kind:'replacement_in',inQty:1}).direction,'in');
 assert.equal(materialSignedQuantity({kind:'replacement_out',outQty:2}).direction,'out');
});
test('A4 slip and report escape user content and never infer hidden warehouse values',()=>{
 const hostile='<img src=x onerror=alert(1)>';
 const row={id:9,customer:hostile,kind:'sale',receiptNo:2,original:battery,substitute:alternate,reason:hostile,
  warehouse:'صيادة',requestedBy:'مبيعات',requestedAt:'2026-12-18T08:00Z',dispatchedAt:'2026-12-20T08:00Z',
  dispatchedBy:'مسؤول المخزن',status:'awaiting',qty:2,returned:1,originalSerial:hostile,substituteSerial:'NEW1',
  returns:[{qty:1,by:'مسؤول المخزن',at:'2026-12-20T12:15Z',note:hostile}]};
 const keeperSlip=replacementSlip(a4,row);
 assert.doesNotMatch(keeperSlip,/فرق السعر|قيد الحساب|<img src=x|الإجمالي \/ الرصيد/);
 assert.match(keeperSlip,/&lt;img/);assert.match(keeperSlip,/المستلم 1 من 2 · المتبقي 1/);
 const sellerSlip=replacementSlip(a4,{...row,movementNo:10,difference:-70000});
 assert.match(sellerSlip,/لصالح الزبون.*70,000.*د.ع/);assert.match(sellerSlip,/قيد الحساب.*#10/);
 const report={month:'2026-12',requested:1,dispatchedRequests:1,dispatched:2,received:1,sale:2,system:0,
  cancelled:0,opening:0,waiting:1,events:[{...row,event:'dispatch',actor:hostile,requester:hostile,date:row.dispatchedAt}]};
 const keeperReport=replacementReport(a4,report,hostile);
 assert.doesNotMatch(keeperReport,/فرق السعر|فروق على الزبائن|<img src=x|NaN/);
 assert.match(keeperReport,/الكميات حسب المادة/);assert.match(keeperReport,/الكميات حسب صاحب الطلب/);
 assert.match(replacementReport(a4,{...report,charged:9000,credited:150},'الجملة'),/9,000 د.ع/);
});
test('replacement push opens only the correct order for the bound user',async()=>{
 const handlers={},opened=[],shown=[],userId='11111111-1111-4111-8111-111111111111';
 const context=vm.createContext({URL,self:{location:{origin:'https://solar.example'},addEventListener:(n,f)=>handlers[n]=f,
  registration:{showNotification:async(t,o)=>shown.push(o)},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(new URL(url))}}});
 vm.runInContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),context);
 vm.runInContext('pushIdentity=async()=>"'+userId+'"',context);
 const click=async data=>{let done;handlers.notificationclick({notification:{data,close(){}},waitUntil:p=>done=p});await done;};
 for(const event of ['replacement_pending','replacement_waiting','replacement_dispatched','replacement_received','replacement_cancelled']){
  let done;handlers.push({data:{json:()=>({userId,id:'notice',event,replacementId:29})},waitUntil:p=>done=p});await done;
  const options=shown.at(-1);
  assert.equal(options.requireInteraction,['replacement_pending','replacement_waiting'].includes(event));
  assert.equal(options.silent,false);assert.equal(options.renotify,true);
  await click(options.data);assert.equal(opened.at(-1).search,'?section=replacements&replacement=29');
 }
 await click({...shown.at(-1).data,userId:'different-account'});assert.equal(opened.length,5);
 await click({...shown.at(-1).data,replacementId:'29&section=cash'});assert.equal(opened.at(-1).searchParams.get('replacement'),null);
});
