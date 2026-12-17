import test from 'node:test';
import assert from 'node:assert/strict';
import {searchCategories,searchSections,balanceCaption,searchBalanceAmount,scopedSearchResults} from '../app/quick-search-utils.mjs';
import {createSearchReader} from '../app/search-request.mjs';

test('quick search categories follow live role capabilities even with stale administrator flags',()=>{
 const p={active:true,user_type:'admin_staff',is_admin:false,permissions:{cash:true}};
 assert.deepEqual(searchCategories(p),['all']);
 assert.deepEqual(searchCategories({...p,permissions:{customerCreate:true,sale:true,suppliers:true}}),['all','customers','products','suppliers']);
 assert.deepEqual(searchCategories({...p,is_admin:true}),['all','customers','products','suppliers']);
 assert.deepEqual(searchCategories({...p,is_admin:true,user_type:'warehouse'}),['all','products']);
 assert.deepEqual(searchCategories({...p,is_admin:true,user_type:'installer'}),['all']);
 assert.deepEqual(searchCategories({...p,active:false,is_admin:true,user_type:'warehouse'}),['all']);
});
test('section shortcuts search Arabic words in any order and exclude unauthorized destinations',()=>{
 const groups=[['sales',[['sale','فاتورة بَيْع جملة'],['purchase','فاتورة شراء'],['users','المستخدمون']]]];
 const p={active:true,user_type:'admin_staff',permissions:{sale:true}};
 assert.deepEqual(searchSections(groups,p,'جملة بيع'),[['sale','فاتورة بَيْع جملة']]);
 assert.deepEqual(searchSections(groups,p,'فاتورة'),[['sale','فاتورة بَيْع جملة']]);
 assert.deepEqual(searchSections(groups,p,''),[]);
});
test('account captions distinguish a customer debt, credit and settled balance from supplier debt',()=>{
 assert.equal(balanceCaption(100),'مطلوب من الزبون');
 assert.equal(balanceCaption(-100),'رصيد للزبون');
 assert.equal(balanceCaption(0),'الحساب مسدد');
 assert.equal(balanceCaption(100,true),'مستحق للمورد');
 assert.equal(balanceCaption(-100,true),'رصيدنا عند المورد');
});

test('a live downgrade discards already returned entity results, including counts',async()=>{
 const {scopedSearchResults}=await import('../app/quick-search-utils.mjs');
 const reply={customers:[{id:1}],products:[{id:2}],suppliers:[{id:3}],more:{customers:true,products:true,suppliers:true}};
 const profile={id:'office',active:true,user_type:'admin_staff',permissions:{sale:true,customers:true}};
 assert.deepEqual(scopedSearchResults(profile,'customers',reply),{customers:[{id:1}],products:[],suppliers:[],more:{customers:true}});
 const restricted={...profile,permissions:{tahseel:true,tahseelFull:true,salesDeleteOwn:true}};
 assert.deepEqual(scopedSearchResults(restricted,'all',reply),{customers:[],products:[],suppliers:[],more:{}});
 assert.deepEqual(scopedSearchResults(restricted,'products',reply),{customers:[],products:[],suppliers:[],more:{}});
});

test('supplier search filters protected records while retaining an unprotected namesake',async()=>{
 const {scopedSearchResults}=await import('../app/quick-search-utils.mjs');
 const staff={id:'abdulrahman',active:true,permissions:{suppliers:true}};
 const reply={suppliers:[{id:1,name:'عبدالرحمن',admin_only:true},{id:2,name:'عبدالرحمن'}]};
 assert.deepEqual(scopedSearchResults(staff,'suppliers',reply).suppliers,[reply.suppliers[1]]);
 assert.deepEqual(scopedSearchResults({...staff,is_admin:true},'suppliers',reply).suppliers,reply.suppliers);
});

test('familiar Iraqi terms find only accessible destinations',()=>{
 const groups=[['أقسام',[['cash','الصندوق'],['customers','العملاء'],['stock','المخزون']]]];
 const admin={active:true,is_admin:true,user_type:'admin_staff'};
 assert.deepEqual(searchSections(groups,admin,'قاصة'),[['cash','الصندوق']]);
 assert.deepEqual(searchSections(groups,admin,'زبائن'),[['customers','العملاء']]);
 assert.deepEqual(searchSections(groups,admin,'مخازن'),[['stock','المخزون']]);
 assert.deepEqual(searchSections(groups,{active:true,user_type:'installer'},'قاصة'),[]);
});
test('an unavailable balance is distinguishable from a settled account',()=>{
 for(const value of [null,undefined,'','  ','bad',Infinity]){
  assert.equal(searchBalanceAmount(value),null);
  assert.equal(balanceCaption(value),'الرصيد غير متاح');
 }
 assert.equal(searchBalanceAmount('0'),0);
 assert.equal(balanceCaption('0'),'الحساب مسدد');
});

test('all and materials share the permitted quantities and price columns',()=>{
 const office={id:'viewer',active:true,user_type:'admin_staff',permissions:{}};
 const row={id:7,name:'16KW',qty:'0.001',reserved:2,bookQty:'2.001',cost:150,materialPrice:200,priceSource:'configured',
  lastSale:{amount:235},salePrice:225,salePriceSource:'cost',bookCost:125,
  warehouses:[{id:4,name:'المخزن',active:true,qty:'0.001',reserved:2,bookQty:'2.001',cost:125}]};
 for(const category of ['all','products']){
  const result=(profile,product=row)=>scopedSearchResults(profile,category,{viewerId:profile.id,products:[product]}).products[0];
  for(const viewer of [{...office,user_type:'warehouse',is_admin:true},{...office,permissions:{warehouse:true}},{...office,permissions:{stockMovement:true}}]){
   const item=result(viewer);
   assert.equal(item.qty,'0.001');assert.equal(item.warehouses[0].reserved,2);
   assert.deepEqual(['cost','materialPrice','salePrice','lastSale','bookCost'].filter(field=>Object.hasOwn(item,field)),[]);
   assert.equal(Object.hasOwn(item.warehouses[0],'cost'),false);
  }
  const staff=permissions=>({...office,permissions});
  const sale=result(staff({sale:true}));
  assert.equal(sale.materialPrice,200);assert.equal(sale.priceSource,'configured');
  assert.equal(Object.hasOwn(sale,'cost'),false);assert.equal(Object.hasOwn(sale,'salePrice'),false);
  const stock=result(staff({stock:true}));
  assert.equal(stock.cost,150);assert.equal(Object.hasOwn(stock,'materialPrice'),false);
  for(const access of [{stock:true,sale:true},{purchase:true,system:true}]){
   const item=result(staff(access));assert.equal(item.cost,150);assert.equal(Object.hasOwn(item,'materialPrice'),false);
  }
  assert.equal(result(staff({purchase:true})).cost,150);
  const personal=result(staff({stock:true,profitUsesWholesalePrice:true}),{...row,personalPriceBasis:true,materialPrice:null});
  assert.equal(personal.materialPrice,null);assert.equal(Object.hasOwn(personal,'cost'),false);
  assert.equal(Object.hasOwn(result(staff({sale:true}),{id:1,qty:1,cost:200,lastSale:{amount:180}}),'materialPrice'),false);
  assert.equal(result(staff({sale:true}),{...row,materialPrice:0}).materialPrice,0);
  assert.equal(Object.hasOwn(result(staff({system:true}),row),'materialPrice'),false);
  const admin=result({...office,is_admin:true});
  assert.equal(admin.salePrice,225);assert.equal(admin.cost,150);assert.equal(Object.hasOwn(admin,'lastSale'),false);
 }
});
test('a mismatched viewer or category cannot surface result rows or counts',()=>{
 const viewer={id:'new',active:true,user_type:'admin_staff',is_admin:true};
 const reply={viewerId:'old',products:[{id:1}],customers:[{id:2}],more:{products:true,customers:true}};
 assert.deepEqual(scopedSearchResults(viewer,'all',reply),{customers:[],products:[],suppliers:[],more:{}});
 assert.deepEqual(scopedSearchResults(viewer,'products',{...reply,viewerId:'new',available:['customers']}),{customers:[],products:[],suppliers:[],more:{}});
});
test('simultaneous scoped searches share one read and cancellation affects only its subscribers',async()=>{
 const calls=[];
 const search=createSearchReader((params,signal)=>new Promise(resolve=>calls.push({params,signal,resolve})));
 const home=search('alice|products|16',{term:'16'}),modal=search('alice|products|16',{term:'16'});
 const other=search('bob|products|16',{term:'16'});
 await Promise.resolve();
 assert.equal(calls.length,2);assert.equal(home.promise,modal.promise);
 home.release();home.release();assert.equal(calls[0].signal.aborted,false);
 modal.release();assert.equal(calls[0].signal.aborted,true);assert.equal(calls[1].signal.aborted,false);
 const retry=search('alice|products|16',{term:'16'});
 calls[0].resolve('old');calls[1].resolve('bob');
 await Promise.resolve();calls[2].resolve('new');
 assert.deepEqual(await Promise.all([home.promise,other.promise,retry.promise]),['old','bob','new']);
 const fresh=search('alice|products|16',{term:'16'});await Promise.resolve();assert.equal(calls.length,4);
 calls[3].resolve('latest');assert.equal(await fresh.promise,'latest');
});

test('product results include only strictly positive available quantities within the viewer’s warehouse scope',()=>{
 const viewer={id:'seller',active:true,user_type:'admin_staff',permissions:{sale:true,customers:true}};
 const unavailable=[0,-1,null,'',false,'broken',Infinity,undefined];
 const unavailableRows=unavailable.map((qty,i)=>({id:i+10,qty,reserved:8,bookQty:8}));
 const product={id:5,name:'16KW',qty:'0.00001',reserved:'8',bookQty:'8.00001',
  warehouses:[{id:42,name:'A',qty:'0.00001',reserved:0,bookQty:'0.00001'},...unavailableRows]};
 const customer={id:1,name:'16KW',balance:0};
 for(const category of ['products','all']){
  const reply={products:[...unavailableRows,product],customers:[customer],more:{products:true}};
  const projected=scopedSearchResults(viewer,category,reply);
  assert.deepEqual(projected.products.map(r=>r.id),[5]);
  assert.deepEqual(projected.products[0].warehouses.map(w=>w.id),[42]);
  assert.equal(projected.products[0].qty,'0.00001');
  assert.equal(projected.products[0].reserved,'8');
  assert.equal(projected.products[0].bookQty,'8.00001');
  assert.equal(projected.more.products,false);
  assert.deepEqual(projected.customers,category==='all'?[customer]:[]);
  const none=scopedSearchResults(viewer,category,{products:unavailableRows,more:{products:true}});
  assert.deepEqual(none.products,[]);
  assert.equal(none.more.products,false);
  const page=scopedSearchResults(viewer,category,{products:[product],more:{products:true}});
  assert.equal(page.more.products,true);
 }
});

test('active inventory permissions independently restrict quick search in both locations',()=>{
 const row={id:7,qty:2,cost:45.25,wholesalePrice:48,wholesalePriceSource:'configured',
  retailPrice:0,retailPriceSource:'cost',materialPrice:51,salePrice:48,bookCost:45,lastSale:{amount:50}};
 const keys=['cost','wholesalePrice','wholesalePriceSource','retailPrice','retailPriceSource','materialPrice','salePrice','bookCost','lastSale'];
 for(const category of ['products','all']){
  const select=(permissions,params={})=>{
   const viewer={id:'viewer',active:true,user_type:'admin_staff',permissions:{stock:true,...permissions},...params};
   const [material]=scopedSearchResults(viewer,category,{products:[row]}).products;
   return Object.fromEntries(keys.filter(key=>Object.hasOwn(material,key)).map(key=>[key,material[key]]));
  };
  const cost={cost:45.25},wholesale={wholesalePrice:48,wholesalePriceSource:'configured'},retail={retailPrice:0,retailPriceSource:'cost'};
  const grants={sale:true,system:true,stockCost:true,stockWholesalePrice:true,stockRetailPrice:true};
  assert.deepEqual(select({}, {is_admin:true}),{...cost,...wholesale,...retail});
  assert.deepEqual(select(grants),{...cost,...wholesale,...retail});
  assert.deepEqual(select({...grants,wholesaleRep:true}),wholesale);
  assert.deepEqual(select({...grants,retailRep:true}),retail);
  assert.deepEqual(select({...grants,profitUsesWholesalePrice:true}),{...wholesale,...retail});
  assert.deepEqual(select({...grants,stockWholesalePrice:false}),{...cost,...retail});
  assert.deepEqual(select({sale:true,system:true,stockCost:false,stockWholesalePrice:false,stockRetailPrice:false}),{});
  assert.deepEqual(select(grants,{is_admin:true,user_type:'warehouse'}),{});
 }
});

test('switching from a sales office to a price viewer drops the old response, links, parties and legacy price aliases',()=>{
 const former={id:'office',active:true,user_type:'admin_staff',permissions:{stock:true,salesOffice:true,customerCreate:true,sale:true,system:true}};
 const grants={stock:true,stockCost:true,stockWholesalePrice:true,stockRetailPrice:true,customerCreate:true,customers:true,suppliers:true,sale:true,system:true};
 const product={id:10,qty:12,reserved:5,bookQty:17,warehouses:[{id:1,name:'الرئيسي',qty:12,reserved:5,bookQty:17}],cost:155,wholesalePrice:200,retailPrice:225,lastSale:{amount:390},salePrice:212,materialPrice:201,bookCost:158};
 const stale={viewerId:'office',available:['customers','products'],products:[product],customers:[{id:2}],suppliers:[{id:3}],more:{customers:true,products:true,suppliers:true}};
 const office=scopedSearchResults(former,'all',stale);
 assert.deepEqual(office.customers,[{id:2}]);
 assert.deepEqual(office.suppliers,[]);
 assert.equal(office.products[0].wholesalePrice,200);
 assert.equal(office.products[0].retailPrice,225);
 assert.equal(Object.hasOwn(office.products[0],'cost'),false);
 for(const role of ['wholesaleViewer','retailViewer']){
  const viewer={...former,permissions:{...grants,[role]:true}};
  assert.deepEqual(searchCategories(viewer),['all','products']);
  assert.deepEqual(searchSections([['sections',[['sale','بيع جملة'],['system','بيع منظومات'],['customers','بيع الزبائن'],['suppliers','بيع الموردين']]]],viewer,'بيع'),[]);
  assert.deepEqual(scopedSearchResults(viewer,'all',stale),{customers:[],products:[],suppliers:[],more:{}});
  const permitted={...stale,available:['products']};
  for(const category of ['all','products']){
   const item=scopedSearchResults(viewer,category,permitted);
   assert.deepEqual(item.customers,[]);
   assert.deepEqual(item.suppliers,[]);
   assert.deepEqual(item.more,{products:true});
   assert.equal(item.products[0].qty,12);
   assert.equal(item.products[0].warehouses[0].qty,12);
   for(const el of [item.products[0],item.products[0].warehouses[0]])assert.ok(!Object.hasOwn(el,'reserved')&&!Object.hasOwn(el,'bookQty'));
   const fields=['cost','wholesalePrice','retailPrice','lastSale','salePrice','materialPrice','bookCost'];
   assert.deepEqual(fields.filter(key=>Object.hasOwn(item.products[0],key)),[role==='retailViewer'?'retailPrice':'wholesalePrice']);
   const previous=scopedSearchResults(viewer,category,{...permitted,products:[{id:1,qty:12,salePrice:301,materialPrice:302}]});
   assert.ok(fields.every(key=>!Object.hasOwn(previous.products[0],key)));
  }
 }
});
