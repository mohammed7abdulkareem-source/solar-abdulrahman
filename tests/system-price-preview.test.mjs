import test from 'node:test';
import assert from 'node:assert/strict';
import {systemPricePreview,priceDistance} from '../app/system-price-preview.mjs';
import {systemMaterialTotal,systemMinimumQuote} from '../app/system-pricing-utils.mjs';
import {amountInput} from '../app/customer-utils.mjs';

const products=[
 {id:1,qty:2,cost:2100000,wholesalePrice:2460000,materialPrice:2500000},
 {id:2,qty:12,cost:130000,wholesalePrice:140000,materialPrice:150000},
 {id:3,qty:1,cost:1480598.191176,wholesalePrice:1500000,materialPrice:1550000}
];
function preview(price='',updates={},items=products){
 return systemPricePreview({items,materialsTotal:systemMaterialTotal(items),pricesReady:true,inventoryReady:true,price,...updates});
}
test('the system reference is visible before entering the sale price regardless of markup policy',()=>{
 assert.deepEqual(preview(),{state:'ready',total:8350000,difference:null});
 assert.equal(preview(amountInput('١٠٢٠٠٠٠٠')).difference,1850000);
 assert.equal(preview(amountInput('٨٬٣٤٩٬٩٩٩')).difference,-1);
 assert.equal(preview('8350000').difference,0);
 for(const invalid of [0,'0','',null,'.','bad',-1,Infinity])assert.equal(preview(invalid).difference,null);
 for(const percent of [15,25]){
  const q=systemMinimumQuote(products,percent,0,0,'materialPrice');
  assert.equal(preview(q.minimum).total,8350000);
  assert.equal(preview(q.minimum).difference,8350000*percent/100);
 }
});
test('changing quantities, removing a line and repricing use only the current permitted material quotes',()=>{
 assert.equal(preview('4000000',{},[{...products[0],qty:1.5}]).difference,250000);
 assert.equal(preview('4000000',{},products.slice(1)).total,3350000);
 assert.equal(preview('4000000',{},[{...products[0],materialPrice:2250000}]).difference,-500000);
 assert.equal(preview('10',{},[{qty:1,materialPrice:0}]).total,0);
});
test('no incomplete, stale or price-restricted amount can be inferred from the displayed comparison',()=>{
 assert.deepEqual(preview(123,{},[]),{state:'empty'});
 for(const [input,state] of [[{pricesReady:false},'pending'],[{inventoryReady:false},'pending'],[{inventoryError:'offline'},'stockError'],[{priceError:'offline'},'error'],[{lineError:'quantity'},'invalid']]){
  assert.deepEqual(preview(9999999,input),{state});
 }
 assert.deepEqual(preview(123,{expenses:1},[products[0],{...products[1],materialPrice:null}]),{state:'hidden'});
});
test('editing a receipt distinguishes material prices from approved expenses and compares exact hundredths',()=>{
 const row=[{qty:3,materialPrice:'0.1'}];
 assert.equal(preview('0.30',{},row).difference,0);
 assert.equal(preview('0.31',{},row).difference,0.01);
 const revised=preview('8400000',{expenses:60000});
 assert.equal(revised.total,8350000);
 assert.equal(revised.difference,50000);
 assert.equal(revised.afterExpenses,-10000);
 assert.equal(preview('8350000.02',{expenses:0.02}).afterExpenses,0);
 assert.equal(priceDistance(-0.01),'أقل من دينار');
 assert.equal(priceDistance(-150000),'150,000 د.ع');
});
