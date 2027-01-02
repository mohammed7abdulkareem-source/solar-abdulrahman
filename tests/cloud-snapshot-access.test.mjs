import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudSnapshotAccess,workspaceChangeTables} from '../app/cloud-snapshot-access.mjs';
import {salesAuthorizationKey} from '../app/sales-read-scope.mjs';
import {loadCloud,supabase} from '../app/supabase.js';

const office=(permissions={},patch={})=>({id:'person',active:true,is_admin:false,user_type:'admin_staff',permissions,...patch});
const restricted=office({tahseel:true,tahseelFull:true,ownSales:true,ownCash:true,salesDeleteOwn:true});
const product={id:3,name:'لوح 600W',code:'A12',category:'ألواح',brands:{name:'FULLMAX'},cost:10000,qty:110,bookQty:120,cost_basis:{usd:45}};

test('quote-only loads only the quote catalog on startup and refresh, with the granted pricing projection',async t=>{
 let profile=restricted;const calls=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  calls.push(table);assert.equal(table,'profiles');
  return {select(){return this},eq(column,id){assert.equal(column,'id');assert.equal(id,profile.id);return this},single:async()=>({data:profile})};
 });
 t.mock.method(supabase,'rpc',async(name,options)=>{
  calls.push(name);assert.equal(name,'solar_inventory');assert.deepEqual(options,{action:'catalog'});return {data:[product]};
 });
 for(const full of [true,false]){
  profile={...restricted,permissions:{...restricted.permissions,tahseelFull:full}};
  calls.length=0;
  const result=await loadCloud({fresh:true});
  assert.equal(result.authorizationKey,salesAuthorizationKey(profile));
  assert.deepEqual(calls,['profiles','solar_inventory']);
  assert.deepEqual(result.products,[{id:3,name:'لوح 600W',code:'A12',category:'ألواح',brand:'FULLMAX',...(full?{cost:10000}:{})}]);
  for(const table of ['brands','tx','customers','suppliers'])assert.deepEqual(result[table],[]);
  assert.equal(result.cashBalances,null);
 }
 profile=office({warranty:true,deletionRequests:true});
 calls.length=0;assert.deepEqual((await loadCloud({fresh:true})).products,[]);
 assert.deepEqual(calls,['profiles']);
});

test('personal system quotes keep retail separate from wholesale and require full quote access',async t=>{
 let profile;
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',()=>({
  select(){return this},eq(){return this},single:async()=>({data:profile}),in(){return this},order(){return this},range:async()=>({data:[]})
 }));
 const priced={...product,personalPriceBasis:true,cost:145000};
 t.mock.method(supabase,'rpc',async name=>({data:name==='solar_inventory'?[
  {...priced,systemMaterialPrice:165000.25},
  {...priced,id:4,systemMaterialPrice:null},
  {...priced,id:5},
  {...priced,id:6,systemMaterialPrice:-1}
 ]:[]}));
 for(const sale of [false,true]){
  for(const tahseelFull of [true,false]){
   profile=office({sale,tahseel:true,tahseelFull,profitUsesWholesalePrice:true});
   const {products}=await loadCloud({fresh:true});
   if(tahseelFull){
    assert.equal(products[0].cost,145000);
    assert.equal(products[0].systemMaterialPrice,165000.25);
    assert.equal(products[1].systemMaterialPrice,null);
    assert.equal(products[2].systemMaterialPrice,undefined);
    assert.equal(products[3].systemMaterialPrice,undefined);
   }else assert.ok(products.every(row=>!Object.hasOwn(row,'systemMaterialPrice')));
  }
 }
});

test('a fresh authorization check during a slower read returns the downgraded scope to all waiters',async t=>{
 let profile=restricted;
 const started=Promise.withResolvers(),complete=Promise.withResolvers();
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  assert.equal(table,'profiles');return {select(){return this},eq(){return this},single:async()=>({data:profile})};
 });
 t.mock.method(supabase,'rpc',async name=>{assert.equal(name,'solar_inventory');started.resolve();return complete.promise;});
 const first=loadCloud();await started.promise;
 profile=office({warranty:true});
 const next=loadCloud({fresh:true});
 // The load first awaits the local auth session before issuing the newer read.
 await new Promise(resolve=>setImmediate(resolve));complete.resolve({data:[product]});
 for(const result of await Promise.all([first,next])){
  assert.equal(result.authorizationKey,salesAuthorizationKey(profile));assert.deepEqual(result.products,[]);
  assert.deepEqual(result.tx,[]);assert.equal(result.cashBalances,null);
 }
});

test('a sale snapshot asks for its own receipt kinds, material and customer data and avoids cash or purchase entries',async t=>{
 const profile=office({sale:true}),seen=new Map();
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  const entry={};seen.set(table,entry);return {
   select(columns){entry.columns=columns;return this},eq(){return this},single:async()=>({data:profile}),
   in(column,values){entry.filter={column,values};return this},order(){return this},range:async()=>({data:[]})
  };
 });
 t.mock.method(supabase,'rpc',async name=>{seen.set(name,{});return {data:[]};});
 await loadCloud({fresh:true});
 assert.deepEqual([...seen.keys()].sort(),['profiles','solar_inventory','customers','transactions','transaction_items','solar_receipt_contacts'].sort());
 assert.deepEqual(seen.get('transactions').filter,{column:'kind',values:['sale']});
 assert.deepEqual(seen.get('transaction_items').filter,{column:'receipt.kind',values:['sale']});
 assert.match(seen.get('transaction_items').columns,/receipt:transactions!inner\(kind\)/);
});

test('snapshot fetches only shared data consumed by the granted office workspaces',()=>{
 for(const profile of [null,office({}, {active:false,is_admin:true}),office({}, {user_type:'installer',is_admin:true}),office({}, {user_type:'warehouse',is_admin:true})]){
  const s=cloudSnapshotAccess(profile);
  for(const key of ['catalog','transactions','items','cashEntries','cashBalances','fxHistory','suppliers','customers','staff','brands'])assert.ok(!s[key],key);
 }
 for(const flags of [{ownSales:true,salesDeleteOwn:true},{deletionRequests:true},{warranty:true},{exchangeRate:true},{salesHistory:true}]){
  const s=cloudSnapshotAccess(office(flags));assert.equal(s.transactions,false);assert.equal(s.cashBalances,false);assert.equal(s.catalog,null);
 }
 const purchase=cloudSnapshotAccess(office({purchase:true}));assert.deepEqual(purchase.transactionKinds,['purchase']);assert.equal(purchase.suppliers,true);assert.equal(purchase.customers,false);
 const payer=cloudSnapshotAccess(office({supplierPayment:true}));assert.equal(payer.suppliers,true);assert.deepEqual(payer.transactionKinds,['supplier_payment']);assert.equal(payer.purchaseSupplierLookupOnly,false);
 const receiver=cloudSnapshotAccess(office({financeReceive:true}));assert.equal(receiver.cashBalances,true);assert.equal(receiver.transactions,false);assert.equal(receiver.fxHistory,false);
 const admin=cloudSnapshotAccess(office({}, {is_admin:true}));assert.equal(admin.transactionKinds,null);assert.equal(admin.cashEntries,true);assert.equal(admin.fxHistory,true);assert.equal(admin.staff,true);
});

test('purchase-only staff load every page of the minimal supplier picker without querying the directory',async t=>{
 const profile=office({purchase:true}),tables=[],ranges=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  tables.push(table);
  return {select(){return this},eq(){return this},single:async()=>({data:profile}),in(){return this},order(){return this},range:async()=>({data:[]})};
 });
 t.mock.method(supabase,'rpc',name=>{
  if(name!=='solar_purchase_suppliers')return Promise.resolve({data:[]});
  return {order(column){assert.equal(column,'id');return this},range:async(start,end)=>{
   ranges.push([start,end]);
   return {data:Array.from({length:start===0?1000:1},(_,i)=>({id:start+i+1,name:'مورد',admin_only:start===0&&i===0,account_currency:'USD',currency_revision:2}))};
  }};
 });
 const snapshot=await loadCloud({fresh:true});
 assert.equal(tables.includes('suppliers'),false);
 assert.deepEqual(ranges,[[0,999],[1000,1999]]);
 assert.equal(snapshot.suppliers.length,1000);
 assert.ok(!snapshot.suppliers.some(s=>s.id===1));
 assert.deepEqual(snapshot.suppliers.at(-1),{id:1001,adminOnly:false,name:'مورد',phone:'',accountCurrency:'USD',currencyRevision:2});
});

test('personal pricing paginates receipts through their protected projection and preserves hidden costs',async t=>{
 const profile=office({sale:true,profitUsesWholesalePrice:true}),queries=[],pages=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  queries.push(table);
  return {select(){return this},eq(){return this},single:async()=>({data:profile}),in(){return this},order(){return this},range:async()=>({data:[]})};
 });
 t.mock.method(supabase,'rpc',async(name,params)=>{
  if(name==='solar_inventory')return {data:[{...product,cost:null,personalPriceBasis:true}]};
  if(name!=='solar_personal_receipt_snapshot')return {data:[]};
  pages.push(params);
  const receipt=id=>({header:{id,kind:'sale',total:150,profit:10,cost:null,personalCostHidden:true},
   items:[{id,transaction_id:id,product_id:3,qty:1,price:150,cost:null,personalCostHidden:true}]});
  return {data:params.after_id==null?Array.from({length:200},(_,n)=>receipt(n+1)):[receipt(201)]};
 });
 const data=await loadCloud({fresh:true});
 assert.equal(queries.includes('transaction_items'),false);
 assert.deepEqual(pages,[{after_id:null,kinds:['sale']},{after_id:200,kinds:['sale']}]);
 assert.equal(data.products[0].cost,null);assert.equal(data.products[0].personalPriceBasis,true);
 assert.equal(data.tx.length,201);assert.equal(data.tx[200].profit,10);
 assert.equal(data.tx[200].cost,null);assert.equal(data.tx[200].items[0].cost,null);
});

test('a former participant reads frozen sales alongside new ordinary receipts',async t=>{
 const profile=office({sale:true});
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>({
  select(){return this},eq(){return this},single:async()=>({data:profile}),in(){return this},order(){return this},
  range:async()=>({data:table==='transactions'?[{id:2,kind:'sale',cost:300,profit:200}]:[]})
 }));
 t.mock.method(supabase,'rpc',async name=>{
  if(name==='solar_receipt_contacts')return {data:[{id:profile.id,hasPersonalReceipts:true}]};
  if(name==='solar_personal_receipt_snapshot')return {data:[{header:{id:1,kind:'sale',cost:400,profit:100},items:[]}]};
  return {data:[]};
 });
 const result=await loadCloud({fresh:true});
 assert.deepEqual(result.tx.map(x=>[x.id,x.profit]).sort(),[[1,100],[2,200]]);
});

test('purchase scope omits unrelated company information even for administrators',()=>{
 const admin=cloudSnapshotAccess(office({}, {is_admin:true}),'purchases');
 assert.deepEqual(admin.transactionKinds,['purchase']);
 assert.deepEqual(admin.itemKinds,['purchase']);
 for(const field of ['brands','customers','staff','cashBalances','cashEntries','fxHistory'])assert.equal(admin[field],false,field);
 const seller=cloudSnapshotAccess(office({sale:true}),'purchases');
 for(const field of ['catalog','transactions','items','receiptContacts','suppliers','purchaseSupplierLookupOnly'])assert.ok(!seller[field],field);
 assert.equal(cloudSnapshotAccess(office({purchase:true}),'purchases').purchaseSupplierLookupOnly,true);
});

test('concurrent purchase and sales reads stay separate for the same user',async t=>{
 const profile=office({sale:true,purchase:true,suppliers:true});
 const filters=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>({
  select(){return this},eq(){return this},single:async()=>({data:profile}),
  in(column,values){filters.push([table,column,...values]);return this},order(){return this},range:async()=>({data:[]})
 }));
 t.mock.method(supabase,'rpc',async()=>({data:[]}));
 const [purchases,all]=await Promise.all([loadCloud({scope:'purchases'}),loadCloud()]);
 assert.equal(purchases.scope,'purchases');
 assert.equal(all.scope,'full');
 assert.deepEqual(filters.sort(),[
  ['transactions','kind','purchase'],['transaction_items','receipt.kind','purchase'],
  ['transactions','kind','sale','purchase'],['transaction_items','receipt.kind','sale','purchase']
 ].sort());
});

test('system forms and archive editors fetch only their directory, even as an administrator',async t=>{
 const profile=office({}, {is_admin:true});
 const calls=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  calls.push(table);
  return {select(){return this},eq(){return this},single:async()=>({data:profile}),order(){return this},range:async()=>({data:table==='customers'?[{id:9,owner_id:profile.id,customer_type:'system'}]:[]})};
 });
 t.mock.method(supabase,'rpc',async name=>{calls.push(name);return {data:[product]};});
 for(const [scope,expected] of [
  ['directory',['profiles','solar_inventory','customers']],
  ['catalog',['profiles','brands','solar_inventory']],
  ['quote',['profiles','solar_inventory']]
 ]){
  calls.length=0;
  const data=await loadCloud({scope,fresh:true});
  assert.equal(data.scope,scope);
  assert.deepEqual(calls.sort(),expected.sort());
  assert.equal(data.products[0].id,product.id);
  assert.equal(data.customers.length,scope==='directory'?1:0);
  assert.equal(data.cashBalances,null);
  assert.deepEqual(data.tx,[]);
 }
 assert.equal(cloudSnapshotAccess(profile,'directory').staff,true);
 assert.equal(cloudSnapshotAccess(office({sale:true}),'directory').staff,false);
 assert.equal(cloudSnapshotAccess(office({system:true}),'directory').staff,true);
 await assert.rejects(loadCloud({scope:'unknown'}));
});

test('only the opened wholesale archive fetches lines and contacts while the admin profit report uses the ledger',async t=>{
 const profile=office({}, {is_admin:true});
 const calls=[],filters=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  calls.push(table);
  let kinds=[];
  return {select(){return this},eq(){return this},single:async()=>({data:profile}),order(){return this},
   in(column,values){filters.push([table,column,...values]);kinds=values;return this},
   range:async()=>({data:kinds.map((kind,id)=>table==='transactions'?{id,kind,created_by:profile.id,created_at:'2026-12-01'}:{transaction_id:id,product_id:product.id,qty:2,cost:17})})};
 });
 t.mock.method(supabase,'rpc',async name=>{
  calls.push(name);return {data:name==='solar_inventory'?[product]:[{id:profile.id,creatorName:'creator'}]};
 });
 const [a,b]=await Promise.all([loadCloud({scope:'wholesale'}),loadCloud({scope:'profit'})]);
 assert.deepEqual(filters.sort(),[
  ['transactions','kind','sale'],['transaction_items','receipt.kind','sale']
 ].sort());
 assert.deepEqual(a.tx.map(row=>row.kind),['sale']);
 assert.deepEqual(b.tx,[]);
 assert.equal(a.tx[0].items[0].cost,17);
 assert.equal(calls.filter(name=>name==='solar_receipt_contacts').length,1);
 assert.equal(a.tx[0].creatorName,'creator');
 assert.equal(calls.filter(table=>table==='customers').length,1);
 assert.ok(!calls.some(name=>['suppliers','solar_cash_entries','solar_cash_read_balances','solar_fx','brands'].includes(name)));
});

test('personal profit relies on the protected report, while wholesale and quotes retain the price projection',async t=>{
 const profile=office({profit:true,profitUsesWholesalePrice:true,sale:true,system:true,tahseel:true,tahseelFull:true});
 const calls=[],pages=[];
 t.mock.method(supabase.auth,'getSession',async()=>({data:{session:{user:{id:profile.id}}}}));
 t.mock.method(supabase,'from',table=>{
  calls.push(table);return {select(){return this},eq(){return this},single:async()=>({data:profile}),in(){return this},order(){return this},range:async()=>({data:[]})};
 });
 t.mock.method(supabase,'rpc',async(name,params)=>{
  calls.push(name);
  if(name==='solar_personal_receipt_snapshot')pages.push(params);
  return {data:name==='solar_inventory'?[{...product,personalPriceBasis:true,systemMaterialPrice:17000,cost:12000}]:[]};
 });
 await loadCloud({scope:'profit'});
 assert.deepEqual(calls,['profiles']);
 const quote=await loadCloud({scope:'quote'});
 assert.equal(quote.products[0].systemMaterialPrice,17000);
 const sale=await loadCloud({scope:'wholesale'});
 assert.equal(sale.products[0].cost,12000);
 assert.deepEqual(pages,[{after_id:null,kinds:['sale']}]);
 assert.ok(!calls.includes('transaction_items'));
});

test('finance reads its own report and retains realtime invalidations without loading account history',()=>{
 const admin=office({}, {is_admin:true}),seller=office({sale:true,cash:true,profit:true});
 for(const profile of [admin,seller,office({cash:true})]){
  const data=cloudSnapshotAccess(profile,'finance');
  for(const key of ['transactions','items','catalog','cashEntries','cashBalances','fxHistory','customers','suppliers'])assert.ok(!data[key],key);
  for(const scope of ['finance','capital','profit']){
   assert.deepEqual(workspaceChangeTables(profile,scope),workspaceChangeTables(profile,'full'));
   assert.ok(workspaceChangeTables(profile,scope).includes('solar_cash_entries'));
  }
 }
 assert.equal(cloudSnapshotAccess(admin,'finance').staff,true);
 assert.equal(cloudSnapshotAccess(admin,'capital').staff,false);
 assert.equal(cloudSnapshotAccess(admin,'profit').staff,false);
 assert.equal(cloudSnapshotAccess(admin,'full').cashBalances,true);
 assert.deepEqual(workspaceChangeTables(admin,'none'),[]);
 for(const profile of [office({}, {active:false,is_admin:true}),office({}, {user_type:'installer'}),office({}, {user_type:'warehouse'})]){
  for(const scope of ['directory','catalog','wholesale','quote','finance','profit']){
   assert.deepEqual(workspaceChangeTables(profile,scope),[]);
  }
 }
});

test('customer balances still refresh after sales without adding a directory ledger read',()=>{
 const owner=office({customers:true,sale:true,customerPayment:true});
 assert.ok(workspaceChangeTables(owner,'directory').includes('transactions'));
 assert.equal(cloudSnapshotAccess(owner,'directory').transactions,false);
 assert.ok(!workspaceChangeTables({...owner,active:false},'directory').includes('transactions'));
});
