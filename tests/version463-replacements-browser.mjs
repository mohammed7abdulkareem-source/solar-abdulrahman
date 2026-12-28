// Isolated browser regression. The shared harness denies non-local financial
// requests and accepts only a disposable database ending in "_browser".
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {base,createHarness,ids,rpc,sql,scalar,cash} from './version4-browser-support.mjs';

const fixture=Date.now(),suffix=String(fixture).slice(-6),inv=fixture,panel=fixture+1,other=fixture+2;
const buyer='مكتب النور '+suffix,home='منزل الربيع '+suffix,code='INV-'+suffix;
const products=[
 [inv,'12KW Hybrid',code,'انفيرتر',10,500000],
 [panel,'645W Double Glass','PV-'+suffix,'ألواح',15,100000],
 [other,'15KW Pro','PRO-'+suffix,'انفيرتر',4,550000],
 [fixture+3,'قاطع حماية','AUX-'+suffix,'مستلزمات',10,5000],
 [fixture+4,'كابل ربط','C-'+suffix,'كابلات',10,4000],
 [fixture+5,'هيكل تثبيت','S-'+suffix,'هياكل',10,30000]
];
const nameButton=(p,name)=>p.getByRole('button',{name,exact:true});
const stage=(p,s)=>p.locator('.rxOrder[data-stage="'+s+'"]').filter({hasText:buyer});
const stock=()=>[inv,panel,other].map(id=>scalar('select qty from solar_private.warehouse_stocks where warehouse_id=1 and product_id='+id));
const h=await createHarness('replacements-463');

async function seed(){
 sql(`begin;
  insert into products(id,name,code,category,qty,cost) values
  ${products.map(([id,name,c,cat,qty,cost])=>"("+id+",'"+name+"','"+c+"','"+cat+"',"+qty+","+cost+")").join(',')};
  insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values
  ${products.map(([id,,,,qty])=>'(1,'+id+','+qty+')').join(',')}
  on conflict(warehouse_id,product_id) do update set qty=excluded.qty;
  insert into customers(id,name,customer_type,owner_id) values
   (${inv},'${buyer}','wholesale','${ids.owner}'),(${panel},'${home}','system','${ids.owner}');
  commit;`);
 const save=payload=>rpc('owner','solar_invoice_save',{request_id:randomUUID(),payload:{mode:'credit',warehouseId:1,...payload}});
 const sale=await save({kind:'sale',party:buyer,partyId:inv,
  warranty:{enabled:true,items:[{id:inv,duration:1,unit:'years'}]},
  items:products.filter(([id])=>id!==other).map(([id,,,,,cost])=>({id,qty:id===panel?2:1,price:cost+50000}))});
 const system=await save({kind:'system',party:home,partyId:panel,installerId:ids.installer,
  customerAddress:'الكرادة، بغداد',total:900000,items:[{id:inv,qty:1,price:0}]});
 const find=()=>rpc('owner','solar_replacements',{action:'sales',request_id:null,payload:{format:'materials',search:code}});
 assert.equal((await find()).count,0);
 sql(`update transactions set warehouse_status='ready',warehouse_prepared_at=clock_timestamp(),
  warehouse_prepared_by='${ids.warehouse}' where id in (${Number(sale.id)},${Number(system.id)})`);
 const prepared=await find();
 assert.equal(prepared.count,2);
 assert.ok(prepared.rows.every(s=>s.materials[0].original.id===inv&&s.materials[0].matched));
 assert.equal(prepared.rows.find(s=>s.kind==='sale').materials[0].coverage.duration,1);
 assert.deepEqual(stock(),[8,13,4]);
 h.checks.preparedOnly=true;
 return {sale,system};
}

async function layout(p,label,anchor){
 const sizes=[320,360,390,768,1366];
 for(const width of sizes){
  await p.setViewportSize({width,height:width<360?710:890});
  if(anchor)await anchor.evaluate(e=>e.scrollIntoView({block:'center'}));
  await p.evaluate(()=>document.fonts.ready);
  const overflow=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll(
   '.rxWorkspace,.rxForm,.rxPanel,.rxLine,.rxInvoice,.rxOriginals button,.rxPicked,.rxPair>div,.rxOrder,.rxConfirm,.rxProduct'
  )].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.className,e.clientWidth,e.scrollWidth]));
  assert.deepEqual(overflow,[],label+' '+width+' '+JSON.stringify(overflow));
  if(width===390||width===320)await p.screenshot({path:h.dir+'/'+label+'-'+width+'.png',animations:'disabled'});
 }
 await p.setViewportSize({width:390,height:890});
 h.checks[label+'Widths']=sizes;
}

try{
 const {sale}=await seed();
 const opening=cash(ids.owner);
 const {page:p,ctx}=await h.open('owner','/?section=salesHistory');
 const card=p.locator('.saleHistoryCard').filter({hasText:buyer}).first();
 await card.locator('.archiveReplace').click();
 const invoice=p.locator('.rxInvoice').filter({hasText:buyer});
 await invoice.locator('.rxMoreMaterials').waitFor();
 assert.equal(await invoice.locator('.rxChooseProduct').count(),3);
 await layout(p,'archive',invoice);
 await invoice.click();
 const originals=p.locator('.rxOriginals');
 const lookup=p.getByLabel('ابحث في مواد الفاتورة');
 await lookup.fill('انفرتر');
 assert.equal(await originals.locator('button').count(),1);
 await lookup.fill('');
 await layout(p,'originals',originals);
 await p.locator('[data-original="'+inv+'"]').click();
 const first=p.locator('.rxEditLine').first();
 await first.locator('.rxPicked').waitFor();
 assert.match(await first.locator('.rxCoverage').textContent(),/ساري/);
 await first.locator('.rxSerialInput summary').click();
 await first.locator('.rxSerialInput input').fill('INV-A12');
 await first.locator('.rxPicked .rxLink').click();
 await first.locator('.rxPicker input[type=search]').fill('PRO-'+suffix);
 await first.locator('.rxItems button').filter({hasText:'15KW Pro'}).click();
 await layout(p,'pair',first);
 await p.locator('.rxAdd').click();
 const second=p.locator('.rxEditLine').nth(1);
 assert.ok(await second.locator('[data-original="'+inv+'"]').isDisabled());
 await second.locator('[data-original="'+panel+'"]').click();
 await second.locator('.rxUnits input').fill('٣');
 await nameButton(p,'خلل في الأداء').click();
 const review=p.locator('.rxFormBody button[type=submit]');
 assert.ok(await review.isDisabled());
 await second.locator('.rxUnits input').fill('٢');
 await nameButton(p,'على الزبون').click();
 await p.locator('.rxField input[placeholder="0"]').fill('٧٥٠٠٠');
 await review.click();
 await p.locator('.rxReviewPair').first().waitFor();
 assert.equal(await p.locator('.rxReviewPair').count(),2);
 assert.match(await p.locator('.rxDifference').textContent(),/75,000/);
 await layout(p,'review',p.locator('.rxReviewPair').last());
 await nameButton(p,'إرسال الفاتورة إلى المخزن').click();
 await stage(p,'pending').locator('.rxDetails').waitFor();
 assert.deepEqual(stock(),[8,13,4]);
 const block=stage(p,'pending');
 assert.equal(await block.locator('.rxDetails > button.rxPrimary').count(),0);
 const differenceCount=()=>scalar(`select count(*) from transactions t join solar_private.battery_replacements r
  on r.movement_id=t.id where r.invoice_id=${Number(sale.id)} and t.total=-75000 and not t.cash`);
 assert.equal(differenceCount(),0);
 await nameButton(p,'طباعة ومشاركة PDF').click();
 const html=await h.report(p,ctx,block.locator('.reportExport'),'mixed');
 for(const s of ['12KW Hybrid','15KW Pro','645W Double Glass','INV-A12','75,000'])assert.ok(html.includes(s),s);
 assert.doesNotMatch(html,/بطاري|NaN/);
 h.checks.mixedInverterPanelInvoice=true;
 console.log('Mixed invoice and PDF OK');

 // The alternative path starts at the section’s invoice finder and goes
 // straight to a system receipt containing an inverter and nothing else.
 await p.goto(base+'/?section=replacements');
 await nameButton(p,'فاتورة استبدال جديدة').click();
 await p.getByLabel('الزبون أو الوصل أو المادة').fill(code);
 const single=p.locator('.rxInvoice').filter({hasText:home});
 await single.waitFor();
 await p.locator('.rxInvoice').filter({hasText:buyer}).waitFor({state:'detached'});
 await layout(p,'lookup',single);
 await single.click();
 await p.locator('.rxPicked').waitFor();
 assert.match(await p.locator('.rxPicked').textContent(),/نفس المادة/);
 assert.match(await p.locator('.rxSource').textContent(),/12KW Hybrid/);
 assert.equal(await p.locator('.rxAdd').count(),0);
 await nameButton(p,'توقّف التشغيل').click();
 await p.locator('.rxFormBody button[type=submit]').click();
 await nameButton(p,'إرسال الفاتورة إلى المخزن').click();
 await p.locator('.rxOrder[data-stage="pending"]').filter({hasText:home}).waitFor();
 await nameButton(p,'إلغاء طلب الاستبدال').click();
 await p.locator('.rxConfirm textarea').fill('اختبار إلغاء استبدال منظومة');
 await p.locator('.rxConfirm .rxDanger').click();
 await p.locator('.rxOrder[data-stage="cancelled"]').filter({hasText:home}).waitFor();
 assert.deepEqual(stock(),[8,13,4]);
 h.checks.systemInverterAndCancel=true;
 console.log('System invoice and cancellation OK');

 const {page:w}=await h.open('warehouse','/?section=replacements');
 await stage(w,'pending').locator('.rxOrderToggle').click();
 assert.equal(await w.locator('.rxDetails .rxDifference').count(),0);
 await stage(w,'pending').locator('.rxDetails > button.rxPrimary').click();
 await w.locator('.rxConfirm input').first().fill('PRO-B15');
 await w.locator('.rxConfirm .rxPrimary').click();
 await stage(w,'awaiting').locator('.rxDetails').waitFor();
 assert.equal(differenceCount(),1);
 assert.deepEqual(stock(),[8,11,3]);
 await stage(w,'awaiting').locator('.rxDetails > button.rxPrimary').click();
 await w.locator('.rxReceive').filter({hasText:'645W Double Glass'}).locator('input').fill('٢');
 await layout(w,'receive',w.locator('.rxConfirm'));
 await w.locator('.rxConfirm .rxPrimary').click();
 await w.locator('.rxSuccess').filter({hasText:'الاستلام الجزئي'}).waitFor();
 assert.deepEqual(stock(),[8,13,3]);
 await stage(w,'awaiting').locator('.rxDetails > button.rxPrimary').click();
 await w.locator('.rxConfirm .rxPrimary').click();
 await stage(w,'completed').waitFor();
 assert.deepEqual(stock(),[9,13,3]);
 assert.equal(differenceCount(),1);
 assert.equal(cash(ids.owner),opening);
 assert.equal(scalar(`select count(*) from products p where p.id between ${inv} and ${other}
   and p.qty<>(select sum(qty) from solar_private.warehouse_stocks s where s.product_id=p.id)`),0);
 h.checks.warehouseDispatchAndPartialReturns=true;
 h.checks.differencePostedOnce=true;
 console.log('Stock, balance and cash OK');
 h.setCurrent(p);
 await p.goto(base+'/?section=replacements');
 await nameButton(p,'التقرير الشهري').click();
 await p.locator('.rxEvents').waitFor();
 await layout(p,'month',p.locator('.rxMainStats'));
 const events=p.locator('.rxEvents button').filter({hasText:buyer});
 assert.equal(await events.count(),4);
 await nameButton(p,'طباعة ومشاركة تقرير الشهر').click();
 const report=await h.report(p,ctx,p.locator('.rxMonth .reportExport'),'monthly');
 for(const s of [buyer,'12KW Hybrid','15KW Pro','645W Double Glass'])assert.ok(report.includes(s),s);
 await h.finish();
 console.log(JSON.stringify(h.checks));
}catch(e){await h.fail(e);throw e}finally{await h.close()}
