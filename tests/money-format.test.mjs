import test from 'node:test';
import assert from 'node:assert/strict';
import {formatMoney,formatWholeDinar,purchaseDisplayTotal} from '../app/money-format.mjs';
test('USD fractions have two places, integer dollars have none',()=>{
 for(const [value,expected] of [[125,'125'],[125.5,'125.50'],[125.25,'125.25'],[0,'0'],[1000.5,'1,000.50'],[-125.5,'-125.50'],['125.00','125'],[125.999,'126']])assert.equal(formatMoney(value,'USD'),expected);
 assert.equal(formatMoney(1500000,'IQD'),'1,500,000');
});
test('purchase totals retain invoice currency including IQD expenses converted at the saved rate',()=>{
 assert.deepEqual(purchaseDisplayTotal({sourceCurrency:'USD',sourceSubtotal:251,expenses:3000,total:379500,marketRate:1500}),{currency:'USD',value:253});
 assert.deepEqual(purchaseDisplayTotal({sourceCurrency:'USD',total:188250,exchangeRate:1500}),{currency:'USD',value:125.5});
 assert.deepEqual(purchaseDisplayTotal({sourceCurrency:'IQD',total:188250}),{currency:'IQD',value:188250});
});
test('IQD costs round half away from zero, preserve grouping and distinguish unavailable from zero',()=>{
 for(const [amount,text] of [[0,'0'],['0.1','0'],[-0.4,'0'],[1.49,'1'],['1234.50','1,235'],[-10.5,'-11'],[null,'—'],['','—'],[undefined,'—'],[NaN,'—']]){
  assert.equal(formatWholeDinar(amount),text);
 }
 assert.equal(formatMoney(1234.5,'USD'),'1,234.50');
});
