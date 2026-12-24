import test from 'node:test';
import assert from 'node:assert/strict';
import {priceListLabels,assignedWholesaleList} from '../app/price-lists.mjs';
import {accountAccess,accountPermissions,accountUsesWholesaleList,selectedPermissionLabels} from '../app/user-admin-permissions.mjs';
import {stockPricePermissions} from '../app/stock-price-permissions.mjs';
import {canOpenPage} from '../app/access-utils.mjs';
import {scopedSearchResults} from '../app/quick-search-utils.mjs';
import {verifyBalancePrices,visibleBalancePrices} from '../app/inventory-balance-prices.mjs';
import {draftInput,readDraft,writeDraft} from '../app/invoice-draft-store.mjs';
import {wholesalePriceDraft,wholesalePriceItems,wholesalePriceChanged,wholesalePriceValidation,
 wholesaleEffectivePrice,systemEffectivePrice,refreshWholesalePricing,wholesalePriceSaveNotice} from '../app/wholesale-pricing-utils.mjs';
import {wholesaleLinePricing,wholesalePriceDefault} from '../app/wholesale-invoice-pricing.mjs';
import {canEditArchivedInvoice,historicalListRestricted} from '../app/invoice-edit-utils.mjs';
import {invoicePayload} from '../app/currency-utils.mjs';
import {priceNoticeChannels} from '../app/price-notice-access.mjs';
import {structuredNotification,notificationBanners} from '../app/notification-details.mjs';
import {saleCaption} from '../app/profit-receipt-index.mjs';

const warehouse={all:false,ids:[31],transferDirections:{fromPrimary:true,toPrimary:true,other:true}};
const user=(permissions,role='admin_staff')=>({id:'price-fixture',active:true,user_type:role,permissions});
const price=(minPrice,revision,enabled=true)=>({enabled,minPrice,revision});
const product={id:42,cost:100,qty:9,...price(125,2),tradePrice:price(155,5),systemPrice:price(185,8)};

test('one account selects one wholesale list and neither the role nor a missing flag upgrades it',()=>{
 for(const value of [undefined,false,'true',1,null])assert.equal(assignedWholesaleList({tradeWholesale:value}),'wholesale');
 for(const role of ['wholesaleRep','salesOffice','retailRep','wholesaleViewer','retailViewer']){
  for(const tradeWholesale of [true,false]){
   const access=accountAccess(role,{tradeWholesale},warehouse);
   const {permissions:p}=access,profile=user(p);
   assert.equal(p.tradeWholesale,tradeWholesale);
   assert.equal(canOpenPage(profile,'sale'),['wholesaleRep','salesOffice'].includes(role));
   assert.equal(canOpenPage(profile,'system'),['salesOffice','retailRep'].includes(role));
   assert.equal(canOpenPage(profile,'wholesalePricing'),false);
   assert.deepEqual(access.warehouse.ids,[31]);
   assert.ok(Object.values(access.warehouse.transferDirections).every(value=>value===false));
   const listed=['salesOffice','wholesaleRep','wholesaleViewer'].includes(role);
   const grants=stockPricePermissions(profile);
   assert.equal(accountUsesWholesaleList(role,p),listed);
   assert.equal(grants.cost,false);
   assert.equal(grants.wholesale,listed&&!tradeWholesale);
   assert.equal(!!grants.trade,listed&&tradeWholesale);
   assert.equal(grants.retail,['salesOffice','retailRep','retailViewer'].includes(role));
   if(listed)assert.ok(selectedPermissionLabels(role,p).join(' ').includes('سعر '+priceListLabels[assignedWholesaleList(p)]));
  }
 }
});
test('stock visibility is independent of invoicing, and staff never inherit another list',()=>{
 const hidden={stockViewConfigured:true,stockWholesalePrice:false,stockRetailPrice:false};
 const staff=accountAccess('salesOffice',{tradeWholesale:true},warehouse,hidden);
 assert.equal(staff.permissions.sale,true);
 assert.deepEqual(stockPricePermissions(user(staff.permissions)),{cost:false,wholesale:false,retail:false});
 for(const role of ['installer','warehouse']){
  const p=accountAccess(role,{tradeWholesale:true},warehouse,{...hidden,stockWholesalePrice:true}).permissions;
  const profile=user({...p,stock:true},role);
  assert.equal(canOpenPage(profile,'sale'),false);
  assert.deepEqual(stockPricePermissions(profile),{cost:false,wholesale:false,trade:true,retail:false});
  assert.equal(accountUsesWholesaleList(role,p),true);
 }
 const custom=accountPermissions({sale:true,tradeWholesale:true,stock:true,stockWholesalePrice:true,stockRetailPrice:false,stockCost:false});
 assert.equal(accountAccess('user',custom,warehouse).permissions.tradeWholesale,true);
 assert.equal(accountPermissions(custom).stockWholesalePrice,true);
 const admin={...user({tradeWholesale:true}),is_admin:true};
 assert.deepEqual(stockPricePermissions(admin),{cost:true,wholesale:true,retail:true,trade:true});
 assert.equal(assignedWholesaleList(admin.permissions),'trade');
});
test('search, restricted stock, exports and drafts cannot reuse prices from an earlier role',()=>{
 const staff=user(accountAccess('wholesaleRep',{tradeWholesale:true},warehouse).permissions);
 const search=props=>scopedSearchResults(staff,'products',{products:[{id:1,qty:2,...props},{id:2,qty:0}]}).products;
 const row=search({cost:100,wholesalePrice:125,tradePrice:155,tradePriceSource:'configured',retailPrice:185})[0];
 assert.equal(row.tradePrice,155);assert.equal(row.tradePriceSource,'configured');
 for(const key of ['wholesalePrice','retailPrice','cost'])assert.ok(!Object.hasOwn(row,key));
 assert.equal(search({salePrice:125,materialPrice:125}).length,1);
 assert.equal(search({salePrice:125,materialPrice:125})[0].tradePrice,undefined);
 const grants=stockPricePermissions(staff);
 verifyBalancePrices({pricePermissions:grants,products:[{tradePrice:155}]},'trade');
 for(const extra of [{cost:100},{wholesalePrice:125},{tradePriceSource:'configured'}])
  assert.throws(()=>verifyBalancePrices({pricePermissions:grants,products:[{tradePrice:155,...extra}]},'trade'));
 const old=user({...staff.permissions,tradeWholesale:false});
 assert.deepEqual(visibleBalancePrices(grants,stockPricePermissions(old),{wholesale:true,trade:true}),{cost:false,wholesale:false,retail:false,trade:false});
 const map=new Map(),storage={getItem:key=>map.get(key),setItem:(k,v)=>map.set(k,v)};
 writeDraft(old,'sale',draftInput('sale',{},[{id:1,qty:2,price:125}]),null,storage);
 assert.ok(readDraft(old,'sale',storage));assert.equal(readDraft(staff,'sale',storage),null);
});
test('only edited lists and their original revision go into a material-price save',()=>{
 const draft=wholesalePriceDraft(product);
 assert.equal(wholesalePriceChanged(product,draft),false);
 draft.tradePrice.minPrice='162';
 const changes=wholesalePriceItems([product],{42:draft});
 assert.deepEqual(changes,[{productId:42,tradePrice:{minPrice:162,enabled:true,expectedRevision:5}}]);
 assert.equal(wholesalePriceValidation(draft,product),'');
 assert.match(wholesalePriceSaveNotice('save',{items:changes},{changedCount:1,notifiedCount:2}),/أسعار الجملة/);
 assert.equal(wholesaleEffectivePrice(product,draft).amount,125);
 assert.equal(wholesaleEffectivePrice(product,draft,false,'trade').amount,162);
 assert.equal(systemEffectivePrice(product,draft).amount,185);
 draft.tradePrice.minPrice='';
 assert.ok(wholesalePriceValidation(draft,product));
 draft.tradePrice.enabled=false;
 assert.equal(wholesalePriceValidation(draft,product),'');
 assert.equal(wholesaleEffectivePrice(product,draft,false,'trade').amount,100);
 draft.minPrice='127';draft.systemPrice.minPrice='196';
 assert.deepEqual(wholesalePriceItems([product],{42:draft}),[{productId:42,minPrice:127,enabled:true,expectedRevision:2,
  tradePrice:{minPrice:null,enabled:false,expectedRevision:5},systemPrice:{minPrice:196,enabled:true,expectedRevision:8}}]);
});
test('automatic trade price follows live cost and never inherits an inactive quote, bulk or retail',()=>{
 const original={...product,tradePrice:price(144,9,false)};
 const latest={products:[{...product,cost:108,tradePrice:price(171,10)}]};
 const edited=refreshWholesalePricing({products:[original]},latest,true).products[0];
 assert.equal(edited.tradePrice.revision,9);assert.equal(edited.tradePrice.enabled,false);
 assert.deepEqual(wholesaleEffectivePrice(edited,null,false,'trade'),{source:'cost',amount:108});
 assert.equal(wholesaleEffectivePrice(edited,null,true,'trade').amount,null);
 const state={wholesaleTier:'trade',enabled:true,canOverride:false,products:[{id:42,...edited.tradePrice}]};
 assert.equal(wholesalePriceDefault(state,42),'108');
 assert.equal(wholesaleLinePricing(state,42).wholesaleTier,'trade');
 assert.equal(wholesaleLinePricing(state,42,{historical:true}).required,false);
 assert.equal(invoicePayload('sale',state,[]).wholesaleTier,'trade');
 for(const kind of ['system','purchase'])assert.equal(Object.hasOwn(invoicePayload(kind,state,[]),'wholesaleTier'),false);
});
test('price alerts are grouped by list, suppress disabled amounts, and receipts keep a distinct label',()=>{
 const alerts=['wholesale','trade','system'].map((kind,index)=>{
  const event=kind+'_prices_updated';
  const notice={id:index,event,details:{type:event,currency:'IQD',items:[{name:'بطارية',enabled:false,minPrice:155,cost:97}]}};
  const result=structuredNotification(notice);
  assert.equal(result.title,'تحديث أسعار '+priceListLabels[kind]);
  assert.equal(result.items[0].minPrice,null);assert.equal(Object.hasOwn(result.items[0],'cost'),false);
  return notice;
 });
 const combined=notificationBanners(alerts,[{...alerts[1],id:99},alerts[1]]);
 assert.deepEqual(combined.map(n=>n.id),[0,2,99]);
 assert.match(saleCaption({kind:'sale',wholesaleTier:'trade',receiptNo:11}),/^الجملة/);
 assert.match(saleCaption({kind:'sale',wholesaleTier:'wholesale',receiptNo:11}),/^جملة الجملة/);
 assert.doesNotMatch(saleCaption({kind:'sale',wholesaleTier:'trade',privateRow:true}),/الجملة/);
});

test('the archive keeps original-list access after a change and permits management to correct the receipt',()=>{
 const trade=user({sale:true,system:true,tradeWholesale:true});
 const row={kind:'sale',created_by:trade.id,wholesale_tier:null};
 assert.equal(historicalListRestricted(trade,row),true);
 assert.equal(canEditArchivedInvoice(trade,row),false);
 assert.equal(canEditArchivedInvoice(user({sale:true}),row),true);
 assert.equal(canEditArchivedInvoice({...trade,is_admin:true},row),true);
 assert.equal(canEditArchivedInvoice(trade,{...row,wholesale_tier:'trade'}),true);
 assert.equal(canEditArchivedInvoice(trade,{...row,kind:'system'}),true);
 assert.equal(canEditArchivedInvoice(user({sale:true}),{kind:'sale',createdBy:trade.id,wholesaleTier:'trade'}),false);
});

test('notice settings reflect account-specific roles, stock-only visibility and authority to edit prices',()=>{
 assert.deepEqual(priceNoticeChannels(user({stock:true,stockWholesalePrice:true,tradeWholesale:true})),['trade']);
 assert.deepEqual(priceNoticeChannels(user({stock:true,stockRetailPrice:true})),['system']);
 assert.deepEqual(priceNoticeChannels(user({stock:true})),[]);
 assert.deepEqual(priceNoticeChannels(user({stockWholesalePrice:true})),[]);
 assert.deepEqual(priceNoticeChannels(user({sale:true,system:true})),['wholesale','system']);
 assert.deepEqual(priceNoticeChannels(user({wholesalePricingManage:true})),['wholesale','trade','system']);
 assert.deepEqual(priceNoticeChannels(user({sale:true,tradeWholesale:true,stock:true,stockViewConfigured:true,
  wholesaleRep:true,stockWholesalePrice:false})),[]);
 assert.deepEqual(priceNoticeChannels({...user({sale:true,tradeWholesale:true}),active:false}),[]);
});
