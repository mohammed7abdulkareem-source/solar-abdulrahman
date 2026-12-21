import test from 'node:test';
import assert from 'node:assert/strict';
import {validDebtLimit,debtStatus,debtPreview,paymentPreview,creditSaleChange} from '../app/debt-limit-utils.mjs';

test('debt limits distinguish zero, no restriction and invalid IQD amounts',()=>{
 for(const value of [0,'0',1,12345678,'1000000000000000'])assert.ok(validDebtLimit(value));
 for(const value of [null,undefined,'',-1,'1.2',1.5,'2e2',' ','1,000',Infinity,1e15+1])assert.equal(validDebtLimit(value),false);
 assert.equal(debtStatus(null,1000),null);
 assert.equal(debtPreview({limitIQD:null,usedIQD:1500},1e6),null);
 assert.deepEqual(debtStatus(0,500),{limit:0,used:500,ratio:100,available:0,excess:500});
 assert.equal(debtPreview({limitIQD:0,usedIQD:0},0.01).blocked,true);
});

test('charges share the exact ceiling across both sales channels, down to the last cent',()=>{
 const row={limitIQD:10_000_000,usedIQD:7_950_000.25,creditIQD:0};
 const exact=debtPreview(row,2_049_999.75);
 assert.equal(exact.before.available,2_049_999.75);
 assert.equal(exact.after.available,0);
 assert.equal(exact.blocked,false);
 const over=debtPreview(row,2_049_999.76);
 assert.equal(over.blocked,true);
 assert.equal(over.after.excess,0.01);
 assert.equal(over.after.ratio,100);
});

test('a lower limit leaves receipts and repayments enabled and applies only this customer’s advance',()=>{
 const row={limitIQD:100,usedIQD:130.75,creditIQD:10.25};
 assert.equal(debtPreview(row,0).blocked,false);
 assert.equal(debtPreview(row,10.25).blocked,false);
 assert.equal(debtPreview(row,10.26).blocked,true);
 assert.equal(debtPreview(row,10.26).after.excess,30.76);
 const receipt=debtPreview({...row,creditIQD:0},-40.76);
 assert.equal(receipt.blocked,false);
 assert.equal(receipt.after.available,10.01);
 assert.equal(debtPreview(row,-10.25).after.excess,20.5);
});

test('collection preview distinguishes a cash receipt from a non-cash addition',()=>{
 assert.deepEqual(paymentPreview(300.01,15.2,123.45,false),
  {valid:true,overpaid:false,change:-123.45,balanceAfter:176.56,cashAfter:138.65});
 assert.deepEqual(paymentPreview(-50,200,25,true),
  {valid:true,overpaid:false,change:25,balanceAfter:-25,cashAfter:200});
 assert.equal(paymentPreview(25,null,25,false).cashAfter,null);
 assert.equal(paymentPreview(25,0,25,false).balanceAfter,0);
 assert.equal(paymentPreview(25,0,25.01,false).overpaid,true);
 assert.equal(paymentPreview(-1,0,0.01,false).overpaid,true);
 for(const amount of ['',0,-0.01,1.123,NaN,Infinity,1e12+1]){
  const invalid=paymentPreview(10,10,amount,true);
  assert.equal(invalid.valid,false);
  assert.equal(invalid.balanceAfter,10);
  assert.equal(invalid.cashAfter,10);
 }
});

test('an existing invoice contributes only its increase and customer changes need both server ledgers',()=>{
 const original={partyId:1,kind:'sale',cash:false,total:220.13};
 assert.equal(creditSaleChange('',100),0);
 assert.equal(creditSaleChange(1,100),100);
 assert.equal(creditSaleChange('1',240.32,original),20.19);
 assert.equal(creditSaleChange(1,100,original),0);
 assert.equal(creditSaleChange(1,100,{...original,cash:true}),100);
 assert.equal(creditSaleChange(1,230.14,{...original,kind:'system'}),10.01);
 assert.equal(creditSaleChange(2,230,original),0);
});
