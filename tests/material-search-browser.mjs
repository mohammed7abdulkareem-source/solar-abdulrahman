import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHarness,db,rpc,sql} from './version4-browser-support.mjs';

assert.match(db,/^solar_[a-z0-9_]+_browser$/);
const stamp=Date.now();
const brand='QAModel'+stamp;
const pageTerm='QAShelf'+stamp;
const items=[
 {id:stamp,name:'16 KW / HYBRID',code:'QH-'+stamp,cost:876543.21,sale:1135789,retail:1289000,a:12,b:31},
 {id:stamp+1,name:'16KW PRO',code:'QP-'+stamp,cost:312123.75,sale:312123.75,a:4,b:7},
 {id:stamp+2,name:'160 KW / HYBRID',code:'QD-'+stamp,cost:11500,sale:11500,a:1,b:2},
 {id:stamp+3,name:'بطارية نافدة',code:'EMPTY-'+stamp,cost:100,sale:100,a:0,b:0},
 {id:stamp+4,name:'بطارية محجوزة بالكامل',code:'HELD-'+stamp,cost:200,sale:200,a:3,b:0},
 {id:stamp+5,name:'كابل برصيد جزئي',code:'PART-'+stamp,cost:300,sale:300,a:2,b:0.375}
];
const first=items[0],automatic=items[1];
const empty=items[3],fullyReserved=items[4],otherWarehouse=items[5];
const warehouseA={id:stamp+10,name:'مخزن البحث الشرقي '+stamp},warehouseB={id:stamp+11,name:'مخزن البحث الغربي '+stamp};
const accounts={wholesaleRep:randomUUID(),retailRep:randomUUID(),approved:randomUUID(),standard:randomUUID(),seller:randomUUID(),warehouse:randomUUID(),definitions:randomUUID()};
const stock=(who,payload)=>rpc(who,'solar_inventory',{action:'stock',payload});
const search=(who,term,category='products')=>rpc(who,'solar_quick_search',{term,category});
const byId=(rows,id)=>rows.find(r=>String(r.id)===String(id));
const financial=['cost','wholesalePrice','wholesalePriceSource','retailPrice','retailPriceSource','bookCost','cost_basis','lastSale','salePrice','salePriceSource','materialPrice','priceSource'];

async function seed() {
 sql(`begin;
 insert into brands(id,name) values(${stamp},'${brand}');
 insert into solar_private.warehouses(id,name,code,active) overriding system value
 values(${warehouseA.id},'${warehouseA.name}','QA-A-${stamp}',true),(${warehouseB.id},'${warehouseB.name}','QA-B-${stamp}',true);
 insert into profiles(id,display_name,active,is_admin,user_type,phone,permissions) values
 ('${accounts.approved}','بائع بسعر المادة التجريبي',true,false,'admin_staff','07700000401','{"stock":true,"sale":true}'),
 ('${accounts.standard}','قارئ الكلفة التجريبي',true,false,'admin_staff','07700000402','{"stock":true,"sale":true}'),
 ('${accounts.seller}','بائع جملة تجريبي',true,false,'admin_staff','07700000405','{"sale":true}'),
 ('${accounts.warehouse}','أمين مخزن تجريبي',true,false,'warehouse','07700000403','{}'),
 ('${accounts.wholesaleRep}','مندوب جملة تجريبي',true,false,'admin_staff','07700000406','{"wholesaleRep":true}'),
 ('${accounts.retailRep}','مندوب مفرد تجريبي',true,false,'admin_staff','07700000407','{"retailRep":true}'),
 ('${accounts.definitions}','مسؤول تعريف المواد التجريبي',true,false,'admin_staff','07700000404','{"products":true}');
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values
 ('${accounts.wholesaleRep}',array[${warehouseA.id}]::bigint[]),('${accounts.retailRep}',array[${warehouseA.id}]::bigint[]),
 ('${accounts.approved}',array[${warehouseA.id}]::bigint[]),('${accounts.standard}',array[${warehouseA.id}]::bigint[]),('${accounts.seller}',array[${warehouseA.id}]::bigint[]),('${accounts.warehouse}',array[${warehouseA.id}]::bigint[]);
 ${items.map(p=>`insert into products(id,code,name,brand_id,category,qty,cost) values(${p.id},'${p.code}','${p.name}',${stamp},'${p===first?pageTerm:'انفيرتر'}',${p.a+p.b},${p.cost});
 update solar_private.warehouse_stocks set qty=0 where product_id=${p.id};
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(${warehouseA.id},${p.id},${p.a}),(${warehouseB.id},${p.id},${p.b});`).join('\n')}
 insert into products(id,code,name,category,qty,cost)
 select ${stamp}+100+n,'PAGE-${stamp}-'||n,'000 نافد '||n,'${pageTerm}',0,100 from generate_series(1,21) n;
 insert into solar_private.system_product_prices(product_id,minimum_price,enabled) values (${first.id},${first.retail},true);
 commit;`);
 const prices=await rpc('admin','solar_wholesale_pricing',{action:'state'});
 await rpc('admin','solar_wholesale_pricing',{action:'configure',request_id:randomUUID(),payload:{enabled:true,mode:'selected',userIds:[accounts.standard,accounts.seller,accounts.approved],expectedRevision:prices.revision}});
 await rpc('admin','solar_wholesale_pricing',{action:'save',request_id:randomUUID(),payload:{items:[{productId:first.id,minPrice:first.sale,enabled:true,expectedRevision:byId(prices.products,first.id).revision}]}});
 const policy=await rpc('admin','solar_profit_basis_users',{action:'state'});
 await rpc('admin','solar_profit_basis_users',{action:'save',request_id:randomUUID(),payload:{token:policy.token,changes:[{id:accounts.approved,enabled:true}]}});
 const local=await stock('admin',{warehouseId:warehouseA.id});
 const heldLines=[[first,2],[fullyReserved,3],[otherWarehouse,2]].map(([p,qty])=>({productId:p.id,qty,revision:byId(local.products,p.id).stockRevision}));
 await rpc('admin','solar_inventory',{action:'transfer',request_id:randomUUID(),payload:{fromId:warehouseA.id,toId:warehouseB.id,note:'حجز طلب نقل تجريبي',items:heldLines}});
}

async function checkApi(){
 for(const category of ['all','products']){
  const result=await search('admin',pageTerm,category);
  assert.deepEqual(result.products.map(p=>p.id),[first.id],'in-stock results must survive the '+category+' page limit');
  assert.equal(result.more.products,false,'empty matches cannot add a next page');
  for(const p of [empty,fullyReserved])assert.deepEqual((await search('admin',p.code,category)).products,[],p.name);
  const other=byId((await search('admin',otherWarehouse.code,category)).products,otherWarehouse.id);
  assert.equal(other.qty,0.375);assert.equal(other.reserved,2);
  assert.deepEqual((await search(accounts.approved,otherWarehouse.code,category)).products,[]);
 }
 for(const term of ['16kw','١٦ KW','۱۶kw','16 KW']){
  const r=await search('admin',term+' '+brand);
  assert.deepEqual(r.products.map(x=>x.id).sort(),[first.id,automatic.id].sort(),term);
 }
 for(const role of ['admin','approved','standard','warehouse','wholesaleRep','retailRep']){
  const user=accounts[role]||role;
  const [result,catalog]=await Promise.all([search(user,brand),stock(user,{balancePrices:true})]);
  for(const fixture of [first,automatic]){
   const row=byId(result.products,fixture.id),item=byId(catalog.products,fixture.id);
   assert.ok(row&&item);
   assert.deepEqual([row.qty,row.reserved,row.bookQty],[item.qty,item.reservedQty,item.bookQty],role+' quantities');
   assert.equal(row.qty,fixture.a+(role==='admin'?fixture.b:0)-(fixture===first?2:0));
   if(role!=='admin')assert.ok(!row.warehouses.some(w=>String(w.id)===String(warehouseB.id)));
   for(const key of ['cost','wholesalePrice','wholesalePriceSource','retailPrice','retailPriceSource']){
    assert.equal(row[key],item[key],role+' '+key);
   }
   if(role==='admin'){assert.equal(row.cost,fixture.cost);assert.equal(row.wholesalePrice,fixture.sale);assert.equal(row.retailPrice,fixture.retail??fixture.cost);}
   if(role.endsWith('Rep')){
    const channel=role==='retailRep'?'retailPrice':'wholesalePrice';
    assert.deepEqual(financial.filter(key=>Object.hasOwn(row,key)),[channel,channel+'Source']);
    assert.equal(row[channel],role==='retailRep'?fixture.retail??fixture.cost:fixture.sale);
   }
   if(role==='standard'){assert.equal(row.cost,item.cost);assert.ok(!Object.hasOwn(row,'salePrice'));assert.ok(!Object.hasOwn(row,'materialPrice'));}
   if(role==='approved'){assert.equal(row.wholesalePrice,item.wholesalePrice);assert.ok(!Object.hasOwn(row,'bookCost'));assert.ok(!JSON.stringify(row).includes(String(first.cost)));}
   if(role==='warehouse')assert.deepEqual(financial.filter(key=>Object.hasOwn(row,key)),[]);
  }
 }
 const seller=byId((await search(accounts.seller,first.code)).products,first.id);
 assert.equal(seller.materialPrice,first.sale);assert.equal(seller.qty,first.a-2);
 assert.ok(!Object.hasOwn(seller,'cost')&&!Object.hasOwn(seller,'salePrice'));
 const all=await search(accounts.definitions,brand,'all');assert.deepEqual(all.products,[]);
}

const region=p=>p.getByRole('region',{name:'نتائج المواد',exact:true});
const materialBox=p=>p.getByRole('textbox',{name:'البحث في المواد',exact:true});
const materialCard=(part,p)=>part.locator('details.quickSearchProduct').filter({hasText:p.code});
const numberOn=async locator=>Number((await locator.innerText()).replaceAll(',','').trim());
const priceOn=(card,label)=>card.locator('.quickSearchPrices > span').filter({has:card.page().getByText(label,{exact:true})}).locator('bdi');
async function enterSearch(page,box,term,category){
 const response=page.waitForResponse(r=>r.url().includes('/rpc/solar_quick_search')&&r.request().postDataJSON()?.term===term&&r.request().postDataJSON()?.category===category);
 await box.fill(term);assert.ok((await response).ok());
}
async function expectEmptyHome(page,fixture){
 await enterSearch(page,materialBox(page),fixture.code,'products');
 await region(page).getByText(/لا توجد مواد/).waitFor();
 assert.equal(await region(page).locator('details.quickSearchProduct').count(),0);
}
async function find(page,term,fixture){
 await materialBox(page).fill(term);const card=materialCard(region(page),fixture);await card.waitFor();return card;
}
const h=await createHarness('material-search');
try{
 await seed();await checkApi();
 const {page:admin}=await h.open('admin');
 await admin.getByRole('textbox',{name:'البحث في الأقسام'}).fill('16kw');
 await admin.getByRole('button',{name:'بحث في المواد',exact:true}).click();
 assert.equal(await materialBox(admin).inputValue(),'16kw');
 await region(admin).locator('summary').first().waitFor();
 await h.layout(admin,'model-search');
 const card=await find(admin,brand+' ١٦ KW',first);await card.locator('summary').click();
 await card.getByText(warehouseA.name,{exact:true}).waitFor();await card.getByText(warehouseB.name,{exact:true}).waitFor();
 assert.equal(await numberOn(card.locator('.quickSearchStock strong')),first.a+first.b-2);
 assert.equal(await numberOn(priceOn(card,'سعر الكلفة')),first.cost);
 assert.equal(await numberOn(priceOn(card,'سعر بيع الجملة')),first.sale);
 assert.equal(await numberOn(priceOn(card,'سعر بيع المفرد')),first.retail);
 const partial=await find(admin,otherWarehouse.code,otherWarehouse);await partial.locator('summary').click();
 await partial.getByText(warehouseB.name,{exact:true}).waitFor();
 assert.equal(await partial.getByText(warehouseA.name,{exact:true}).count(),0,'warehouse with fully reserved stock');
 assert.equal(await numberOn(partial.locator('.quickSearchStock strong')),0.375);
 assert.equal(await numberOn(partial.locator('.materialSearchBooked bdi').last()),2);
 await h.layout(admin,'positive-warehouses',partial);
 await expectEmptyHome(admin,fullyReserved);
 await admin.screenshot({path:h.dir+'/fully-reserved-empty.png'});
 await find(admin,automatic.code,automatic);await materialCard(region(admin),first).waitFor({state:'detached'});
 await materialBox(admin).fill('XYZZY'+stamp);await region(admin).getByText(/لا توجد مواد/).waitFor();
 const groups=admin.getByRole('group',{name:'نوع البحث في الرئيسية'});await groups.getByRole('button',{name:'الأقسام',exact:true}).click();
 assert.equal(await admin.getByRole('textbox',{name:'البحث في الأقسام'}).inputValue(),'XYZZY'+stamp);
 await admin.keyboard.press('Control+k');
 const dialog=admin.getByRole('dialog',{name:'البحث السريع'}),globalBox=dialog.getByRole('textbox',{name:'البحث العام'});
 await enterSearch(admin,globalBox,fullyReserved.code,'all');await dialog.locator('.quickSearchBody[aria-busy="false"]').waitFor();
 assert.equal(await dialog.locator('details.quickSearchProduct').count(),0);
 await enterSearch(admin,globalBox,otherWarehouse.code,'all');await materialCard(dialog,otherWarehouse).waitFor();
 await admin.keyboard.press('Escape');
 for(const role of ['approved','standard','seller','warehouse','wholesaleRep','retailRep']){
  const {page}=await h.open(accounts[role]);await page.getByRole('group',{name:'نوع البحث في الرئيسية'}).getByRole('button',{name:'المواد',exact:true}).click();
  const row=await find(page,first.code,first);await row.locator('summary').click();
  assert.ok(!(await row.innerText()).includes(warehouseB.name));await row.getByText(warehouseA.name,{exact:true}).waitFor();
  assert.equal(await numberOn(row.locator('.quickSearchStock strong')),first.a-2);
  assert.equal(await numberOn(row.locator('.materialSearchBooked bdi').last()),2);
  assert.equal(await row.getByText('سعر الكلفة',{exact:true}).count(),role==='standard'?1:0);assert.equal(await row.getByText('سعر بيع المفرد',{exact:true}).count(),role==='retailRep'?1:0);
  assert.equal(await row.getByText('سعر بيع الجملة',{exact:true}).count(),['approved','seller','wholesaleRep'].includes(role)?1:0);
  if(role==='standard')assert.equal(await numberOn(priceOn(row,'سعر الكلفة')),first.cost);
  if(role==='retailRep')assert.equal(await numberOn(priceOn(row,'سعر بيع المفرد')),first.retail);
  if(role==='seller'||role==='wholesaleRep')assert.equal(await numberOn(priceOn(row,'سعر بيع الجملة')),first.sale);
  if(role==='approved'){
   assert.equal(await numberOn(priceOn(row,'سعر بيع الجملة')),first.sale);
   await find(page,automatic.code,automatic);
   const automaticRow=materialCard(region(page),automatic);await automaticRow.locator('summary').click();
   assert.equal(await numberOn(priceOn(automaticRow,'سعر بيع الجملة')),automatic.cost);
  }
  await h.layout(page,role+'-catalog');
  if(role==='approved')await expectEmptyHome(page,otherWarehouse);
 }
 const {page:definitions}=await h.open(accounts.definitions);
 await definitions.getByRole('textbox',{name:'البحث في الأقسام'}).fill('16kw');
 assert.equal(await definitions.getByRole('group',{name:'نوع البحث في الرئيسية'}).count(),0);
 assert.equal(await definitions.getByRole('button',{name:'بحث في المواد',exact:true}).count(),0);
 h.checks.stockParity={adminAllPrices:true,approvedFallback:true,warehouseQuantityOnly:true,definitionOnlyExcluded:true,reservation:2};
 h.checks.positiveStock={zeroExcluded:true,fullyReservedExcluded:true,warehouseScoped:true,fractional:0.375,unavailableBeforeLimit:21};
 await h.finish();console.log('Material lookup, model matching, permitted warehouse balances and role-specific prices passed.');
}catch(e){await h.fail(e);throw e;}finally{await h.close();}
