import test from 'node:test';
import assert from 'node:assert/strict';
import {systemSaleChecks} from '../app/system-sale-readiness.mjs';
import {bookingSelectionKey} from '../app/installation-utils.mjs';
import {blankWarranty} from '../app/warranty-utils.mjs';

const installer={id:23};
const installDate='2026-07-17',installTime='15:00';
const booking={key:bookingSelectionKey(installDate,installer.id,installTime,null),valid:true};
const eligible=['','','',''];
const checks=(updates={})=>systemSaleChecks({
 party:'أحمد',inventory:{ready:true,warehouseId:2},
 installer,installerId:installer.id,installers:[installer],address:'بغداد',
 scheduleEnabled:true,installDate,installTime,booking,
 products:[{id:7,name:'لوح',qty:3}],items:[{id:7,qty:2,materialPrice:500,price:''}],
 materialPrices:{ready:true},pricingReady:true,pricingStatus:{systemFreePricing:false},
 materialsTotal:1000,minimumQuote:{minimum:1150},belowMinimum:false,
 salePrice:'1150',expenses:0,warranty:blankWarranty(),...updates
});

test('a ready sale returns four empty messages, including when material prices are hidden',()=>{
 assert.deepEqual(checks(),eligible);
 assert.deepEqual(checks({items:[{id:7,qty:2,materialPrice:null}],materialsTotal:null,minimumQuote:null}),eligible);
 assert.deepEqual(checks({pricingStatus:{systemFreePricing:true},minimumQuote:null}),eligible);
});

test('customer and warehouse must be ready, regardless of later steps',()=>{
 assert.match(checks({party:'  '})[0],/العميل/);
 for(const inventory of [{ready:true},{warehouseId:2,ready:false},{warehouseId:2,error:'offline'}]){
  assert.match(checks({inventory})[0],/المخزن|مخزن/);
 }
});

test('installation requires an authorised engineer and address even without scheduling',()=>{
 assert.match(checks({installers:[]})[1],/الإدارة/);
 assert.match(checks({installers:[{id:99}]})[1],/مهندس/);
 assert.match(checks({installer:null})[1],/مهندس/);
 assert.match(checks({address:'  ',scheduleEnabled:false})[1],/عنوان/);
 assert.deepEqual(checks({scheduleEnabled:false,booking:null,installDate:'',installTime:''}),eligible);
});

test('the calendar must confirm this exact engineer, date and time',()=>{
 for(const change of [{installTime:''},{installDate:''},{installTime:'16:00'},{installDate:'2026-07-18'},
  {installer:{id:24},installerId:24,installers:[{id:24}]},{booking:null},{booking:{...booking,valid:false}}]){
  assert.ok(checks(change)[1]);
 }
 assert.match(checks({booking:{...booking,valid:false,conflict:true}})[1],/محجوز/);
});

test('system lines check quantities and stock independently of individual sale prices',()=>{
 assert.match(checks({items:[]})[2],/مادة/);
 assert.match(checks({items:[{id:7,qty:0}]})[2],/كمية/);
 assert.match(checks({items:[{id:7,qty:4}]})[2],/لوح/);
 assert.match(checks({products:[]})[2],/موجودة/);
 assert.match(checks({materialPrices:{ready:false}})[2],/انتظر/);
 assert.match(checks({materialPrices:{ready:false,error:'offline'}})[2],/أعد المحاولة/);
});

test('the final step enforces price policy, valid amounts and visible minimums',()=>{
 for(const change of [{pricingReady:false},{pricingStatus:null},{pricingStatusError:'offline'}]){
  assert.match(checks(change)[3],/تسعير/);
 }
 for(const salePrice of [0,-1,'',Infinity,'bad'])assert.match(checks({salePrice})[3],/سعراً/);
 for(const expenses of [-1,Infinity,NaN,'bad'])assert.match(checks({expenses})[3],/مصاريف/);
 assert.match(checks({minimumQuote:null})[3],/الحد الأدنى/);
 assert.match(checks({salePrice:'1149.99',belowMinimum:true})[3],/1,150/);
});

test('warranty terms must apply to current materials or maintenance',()=>{
 const warranty={...blankWarranty(),enabled:true};
 assert.match(checks({warranty})[3],/ضمان/);
 const term={id:7,unit:'months',duration:12};
 assert.match(checks({warranty:{...warranty,items:[{...term,id:8}]}})[3],/ضمان/);
 assert.deepEqual(checks({warranty:{...warranty,items:[term]}}),eligible);
});
