import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterStatement,visibleLedgers,statementDay,statementTime,statementRange,cashStatementIndex,verifyStatement} from '../app/cash-period-model.mjs';
import {cashStatementDocument,cashStatementCurrencyTotals,statementBreakdown,cashStatementDetails} from '../app/cash-statement-report.mjs';
import {matchesCashType} from '../app/cash-finance-utils.mjs';

const request={owner_id:null,date_from:'2026-12-01',date_to:'2026-12-26',currency_filter:'all'};
const row=(id,kind,delta,balance,at,extra={})=>({id:'tx:'+id,kind,delta,balance,created_at:at,currency:'IQD',receipt_no:id,...extra});
const fixture=()=>({
 ownerId:null,ownerName:'جميع القاصات',from:request.date_from,to:request.date_to,count:4,asOf:'2026-12-26T09:00:00Z',
 ledgers:[
  {ownerId:'1',ownerName:'مسؤول المبيعات',currency:'IQD',opening:100000,incoming:2000000,outgoing:500000,closing:1600000,rows:[
   row(7,'customer_payment',2000000,2100000,'2026-12-18T21:00:00Z',{party:'أحمد علي'}),
   row(31,'customer_refund',-500000,1600000,'2026-12-26T08:57:00Z',{party:'أحمد علي',parentReceiptNo:7,isAdjustment:true,netTotal:1500000,note:'ردّ مبلغ للعميل'})
  ]},
  {ownerId:'2',ownerName:'نقد',currency:'USD',opening:120.25,incoming:0,outgoing:20.25,closing:100,
   rows:[row(44,'system_payment',-20.25,100,'2026-12-23T11:00:00Z',{receiptRestricted:true,party:'سري',note:'محجوب',currency:'USD'})]},
  {ownerId:null,ownerName:'قيد التسليم',currency:'IQD',opening:0,incoming:1000,outgoing:0,closing:1000,rows:[row(41,'transfer_transit',1000,1000,'2026-12-25T21:00:00Z')]},
  {ownerId:'idle',ownerName:'ساكن',currency:'USD',opening:0,incoming:0,outgoing:0,closing:0,rows:[]}
 ]
});

test('Baghdad period choices span new years and leap days without local timezone drift',()=>{
 assert.deepEqual(statementRange('week','2027-01-03'),{from:'2026-12-28',to:'2027-01-03'});
 assert.deepEqual(statementRange('previous','2024-03-31'),{from:'2024-02-01',to:'2024-02-29'});
 assert.deepEqual(statementRange('month','2026-12-26'),{from:'2026-12-01',to:'2026-12-26'});
 const first=fixture().ledgers[0].rows[0];
 assert.equal(statementDay(first),'19/12/2026');
 assert.equal(statementTime(first),'00:00');
});

test('a refund and its original match the same receipt number and maintain ledger running balances',()=>{
 const data=verifyStatement(fixture(),request),index=cashStatementIndex(data);
 const filtered=filterStatement(data,{query:'احمد #٧'},index);
 assert.equal(filtered.count,2);
 const refund=filterStatement(data,{query:'٥٠٠٬٠٠٠ علي',direction:'out',type:'customer_refunds'},index);
 assert.equal(refund.count,1);assert.equal(refund.unfilteredCount,4);
 const visible=visibleLedgers(refund);
 assert.equal(visible.length,1);assert.equal(visible[0].rows[0].balance,1600000);
 assert.equal(visible[0].opening,100000);assert.equal(visible[0].incoming,2000000);
 assert.equal(data.ledgers[0].rows.length,2);
 assert.equal(filterStatement(data,{type:'customer_collections'}).count,2);
 assert.ok(matchesCashType({kind:'system_supplement'},'customer_collections'));
 assert.ok(matchesCashType({kind:'system_refund'},'customer_refunds'));
 assert.equal(filterStatement(data,{query:'#٣١'}).count,1);
 const html=cashStatementDocument(refund,(_,body)=>body);
 for(const str of ['الصافي بعد الحركة','أصل التسديد #7','1,600,000','500,000','الداخل المطابق','صافي النتائج'])assert.ok(html.includes(str),str);
 assert.doesNotMatch(html,/ساكن|سري|محجوب/);
});

test('transit cash, available cash, matches and total balances are separate for each currency',()=>{
 const data=filterStatement(fixture(),{type:'customer_refunds'});
 const totals=cashStatementCurrencyTotals(data);
 assert.equal(totals[0].closing,1601000);assert.equal(totals[1].closing,100);
 assert.deepEqual(statementBreakdown(data,totals[0]),{held:1000,available:1600000,matchIn:0,matchOut:500000});
 assert.deepEqual(statementBreakdown(data,totals[1]),{held:0,available:100,matchIn:0,matchOut:0});
});

test('restricted movements preserve amounts and do not expose identity through search, print or type filters',()=>{
 const data=fixture(),r=data.ledgers[1].rows[0];
 assert.deepEqual(cashStatementDetails(r),[]);
 for(const query of ['سري','محجوب','#٤٤'])assert.equal(filterStatement(data,{query}).count,0);
 assert.equal(filterStatement(data,{type:'system_payment'}).count,0);
 assert.equal(filterStatement(data,{direction:'out'}).count,2);
 const html=cashStatementDocument(data,(_,body)=>body);
 assert.match(html,/أثر حسابي/);assert.doesNotMatch(html,/سري|محجوب|وصل #44/);
});

test('incomplete, duplicate, stale or inconsistent statement snapshots are not printable',()=>{
 for(const mutate of [
  d=>{d.count--;},d=>{d.from='2021-01-01';},d=>{d.ledgers[0].rows[0].balance++;},
  d=>{d.ledgers[0].rows[1].id='tx:7';},d=>{d.ledgers[0].rows[1].currency='USD';},
  d=>{d.ledgers[0].rows[0].delta=null;},d=>{d.ledgers[0].closing++;},d=>{d.ledgers[0].rows.reverse();},
  d=>{d.asOf='';},d=>{d.ledgers[0].rows[0].owner_id='2';},
  d=>{d.ledgers[0].rows[1].created_at='2026-12-26T21:00:00Z';},
  d=>{d.ledgers[0].incoming++;},d=>{d.ledgers.push(d.ledgers[0]);}
 ]){
  const data=fixture();mutate(data);assert.throws(()=>verifyStatement(data,request),/أرصدة/);
 }
 assert.throws(()=>verifyStatement(fixture(),{...request,owner_id:'1'}));
 assert.throws(()=>verifyStatement(fixture(),{...request,currency_filter:'USD'}));
});
