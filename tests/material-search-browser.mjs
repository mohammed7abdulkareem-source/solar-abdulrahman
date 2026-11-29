import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createHarness,db,rpc,sql} from './version4-browser-support.mjs';

assert.match(db,/^solar_[a-z0-9_]+_browser$/);
const stamp=Date.now();
const brand='QAModel'+stamp;
const items=[
 {id:stamp,name:'16 KW / HYBRID',code:'QH-'+stamp,cost:876543.21,sale:1135789,a:12,b:31},
 {id:stamp+1,name:'16KW PRO',code:'QP-'+stamp,cost:312123.75,sale:312123.75,a:4,b:7},
 {id:stamp+2,name:'160 KW / HYBRID',code:'QD-'+stamp,cost:11500,sale:11500,a:1,b:2}
];
const first=items[0],automatic=items[1];
const warehouseA={id:stamp+10,name:'مخزن البحث الشرقي '+stamp},warehouseB={id:stamp+11,name:'مخزن البحث الغربي '+stamp};
const accounts={approved:randomUUID(),standard:randomUUID(),seller:randomUUID(),warehouse:randomUUID(),definitions:randomUUID()};
const stock=(who,payload)=>rpc(who,'solar_inventory',{action:'stock',payload});
const search=(who,term,category='products')=>rpc(who,'solar_quick_search',{term,category});
const byId=(rows,id)=>rows.find(r=>String(r.id)===String(id));
const financial=['cost','bookCost','cost_basis','lastSale','salePrice','salePriceSource','materialPrice','priceSource'];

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
 ('${accounts.definitions}','مسؤول تعريف المواد التجريبي',true,false,'admin_staff','07700000404','{"products":true}');
 insert into solar_private.warehouse_access(user_id,warehouse_ids) values
 ('${accounts.approved}',array[${warehouseA.id}]::bigint[]),('${accounts.standard}',array[${warehouseA.id}]::bigint[]),('${accounts.seller}',array[${warehouseA.id}]::bigint[]),('${accounts.warehouse}',array[${warehouseA.id}]::bigint[]);
 ${items.map(p=>`insert into products(id,code,name,brand_id,category,qty,cost) values(${p.id},'${p.code}','${p.name}',${stamp},'انفيرتر',${p.a+p.b},${p.cost});
 update solar_private.warehouse_stocks set qty=0 where product_id=${p.id};
 insert into solar_private.warehouse_stocks(warehouse_id,product_id,qty) values(${warehouseA.id},${p.id},${p.a}),(${warehouseB.id},${p.id},${p.b});`).join('\n')}
 commit;`);
 const prices=await rpc('admin','solar_wholesale_pricing',{action:'state'});
 await rpc('admin','solar_wholesale_pricing',{action:'configure',request_id:randomUUID(),payload:{enabled:true,mode:'selected',userIds:[accounts.standard,accounts.seller,accounts.approved],expectedRevision:prices.revision}});
 await rpc('admin','solar_wholesale_pricing',{action:'save',request_id:randomUUID(),payload:{items:[{productId:first.id,minPrice:first.sale,enabled:true,expectedRevision:byId(prices.products,first.id).revision}]}});
 const policy=await rpc('admin','solar_profit_basis_users',{action:'state'});
 await rpc('admin','solar_profit_basis_users',{action:'save',request_id:randomUUID(),payload:{token:policy.token,changes:[{id:accounts.approved,enabled:true}]}});
 const local=await stock('admin',{warehouseId:warehouseA.id});
 await rpc('admin','solar_inventory',{action:'transfer',request_id:randomUUID(),payload:{fromId:warehouseA.id,toId:warehouseB.id,note:'حجز طلب نقل تجريبي',items:[{productId:first.id,qty:2,revision:byId(local.products,first.id).stockRevision}]}});
}

async function checkApi(){
 for(const term of ['16kw','١٦ KW','۱۶kw','16 KW']){
  const r=await search('admin',term+' '+brand);
  assert.deepEqual(r.products.map(x=>x.id).sort(),[first.id,automatic.id].sort(),term);
 }
 for(const [role,flags] of [['admin',{adminSalePrices:true}],['approved',{inventoryMaterialPrices:true}],['standard',{}],['warehouse',{}]]){
  const user=accounts[role]||role;
  const [result,catalog]=await Promise.all([search(user,brand),stock(user,flags)]);
  for(const fixture of [first,automatic]){
   const row=byId(result.products,fixture.id),item=byId(catalog.products,fixture.id);
   assert.ok(row&&item);
   assert.deepEqual([row.qty,row.reserved,row.bookQty],[item.qty,item.reservedQty,item.bookQty],role+' quantities');
   assert.equal(row.qty,fixture.a+(role==='admin'?fixture.b:0)-(fixture===first?2:0));
   if(role!=='admin')assert.ok(!row.warehouses.some(w=>String(w.id)===String(warehouseB.id)));
   if(role==='admin'){assert.equal(row.cost,item.cost);assert.equal(row.salePrice,item.salePrice);}
   if(role==='standard'){assert.equal(row.cost,item.cost);assert.ok(!Object.hasOwn(row,'salePrice'));assert.ok(!Object.hasOwn(row,'materialPrice'));}
   if(role==='approved'){assert.equal(row.materialPrice,item.cost);assert.ok(!Object.hasOwn(row,'bookCost'));assert.ok(!JSON.stringify(row).includes(String(first.cost)));}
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
 assert.equal(await numberOn(priceOn(card,'كلفة الوحدة')),first.cost);
 assert.equal(await numberOn(priceOn(card,'سعر البيع')),first.sale);
 await find(admin,automatic.code,automatic);await materialCard(region(admin),first).waitFor({state:'detached'});
 await materialBox(admin).fill('XYZZY'+stamp);await region(admin).getByText(/لا توجد مواد/).waitFor();
 const groups=admin.getByRole('group',{name:'نوع البحث في الرئيسية'});await groups.getByRole('button',{name:'الأقسام',exact:true}).click();
 assert.equal(await admin.getByRole('textbox',{name:'البحث في الأقسام'}).inputValue(),'XYZZY'+stamp);
 for(const role of ['approved','standard','seller','warehouse']){
  const {page}=await h.open(accounts[role]);await page.getByRole('group',{name:'نوع البحث في الرئيسية'}).getByRole('button',{name:'المواد',exact:true}).click();
  const row=await find(page,first.code,first);await row.locator('summary').click();
  assert.ok(!(await row.innerText()).includes(warehouseB.name));await row.getByText(warehouseA.name,{exact:true}).waitFor();
  assert.equal(await numberOn(row.locator('.quickSearchStock strong')),first.a-2);
  assert.equal(await numberOn(row.locator('.materialSearchBooked bdi').last()),2);
  assert.equal(await row.getByText('كلفة الوحدة',{exact:true}).count(),role==='standard'?1:0);assert.equal(await row.getByText('سعر البيع',{exact:true}).count(),0);
  assert.equal(await row.getByText('سعر المادة المعتمد',{exact:true}).count(),['approved','seller'].includes(role)?1:0);
  if(role==='standard')assert.equal(await numberOn(priceOn(row,'كلفة الوحدة')),first.cost);
  if(role==='seller')assert.equal(await numberOn(priceOn(row,'سعر المادة المعتمد')),first.sale);
  if(role==='approved'){
   assert.equal(await numberOn(priceOn(row,'سعر المادة المعتمد')),first.sale);
   await find(page,automatic.code,automatic);
   const automaticRow=materialCard(region(page),automatic);await automaticRow.locator('summary').click();
   assert.equal(await numberOn(priceOn(automaticRow,'سعر المادة المعتمد')),automatic.cost);
  }
  await h.layout(page,role+'-catalog');
 }
 const {page:definitions}=await h.open(accounts.definitions);
 await definitions.getByRole('textbox',{name:'البحث في الأقسام'}).fill('16kw');
 assert.equal(await definitions.getByRole('group',{name:'نوع البحث في الرئيسية'}).count(),0);
 assert.equal(await definitions.getByRole('button',{name:'بحث في المواد',exact:true}).count(),0);
 h.checks.stockParity={adminBoth:true,approvedFallback:true,warehouseQuantityOnly:true,definitionOnlyExcluded:true,reservation:2};
 await h.finish();console.log('Material lookup, model matching, permitted warehouse balances and role-specific prices passed.');
}catch(e){await h.fail(e);throw e;}finally{await h.close();}
