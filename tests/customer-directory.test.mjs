import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directoryResults,directoryFailure,customerBalanceType} from '../app/customer-directory.mjs';
const data=[
 {id:1,name:'أحمد',ownerName:'صالح',phone:'07704441111',balance:400,ownerId:'x',customerType:'wholesale'},
 {id:2,name:'خالد',ownerName:'صالح',phone:'07704441112',balance:-510,ownerId:'x',customerType:'system'},
 {id:3,name:'حسن',ownerName:'علي',phone:'07704441113',balance:0,ownerId:'y',customerType:'wholesale'}
];
test('the initial directory includes debit, credit and settled customers',()=>{
 assert.deepEqual(directoryResults(data).totals,{all:3,due:1,credit:1,zero:1});
 assert.equal(customerBalanceType(-0.15),'credit');
 assert.equal(customerBalanceType(0.15),'due');
 assert.equal(directoryResults(data,{query:'٠٧٧٠٤٤٤١١١١'}).rows[0].id,1);
});
test('the balance buttons count only the matching owner, sale type and search',()=>{
 assert.deepEqual(directoryResults(data,{owner:'x',balance:'credit'}),{rows:[data[1]],totals:{all:2,due:1,credit:1,zero:0}});
 assert.deepEqual(directoryResults(data,{type:'system',query:'صالح'}).rows,[data[1]]);
 assert.equal(directoryResults(data,{balance:'zero'}).rows[0].id,3);
 assert.equal(directoryResults(data,{sort:'amount'}).rows[0].id,2);
 assert.equal(data[0].id,1);
});
test('a customer directory timeout is recoverable and makes no balance claim',()=>{
 const msg=directoryFailure({code:'57014',message:'canceling statement due to statement timeout'});
 assert.match(msg,/أعد المحاولة/);assert.doesNotMatch(msg,/timeout|لا توجد ديون/);
 assert.match(directoryFailure({code:'42501'}),/الصلاحيات/);
});
