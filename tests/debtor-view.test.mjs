import test from 'node:test';
import assert from 'node:assert/strict';
import {debtorView,paymentDays,validReportDate,reportDate} from '../app/debtor-view.mjs';
import {balancesDocument,balancesTotal} from '../app/party-balances-utils.mjs';

const rows=[
 {id:1,name:'أحمد علي',phone:'07800000001 / 07701234567',owner_id:'a',owner_name:'مسؤول أول',balance:'7000.06',customer_type:'wholesale',last_payment:500,last_payment_at:'2026-10-31T21:00:00Z'},
 {id:2,name:'عميل آخر',owner_id:'a',owner_name:'مسؤول أول',balance:9900.04,customer_type:'system',last_payment:100,last_payment_at:'2026-10-31T20:59:59Z'},
 {id:3,name:'بلا تسديد',owner_id:'b',owner_name:'مسؤول ثان',balance:12500,customer_type:'wholesale',last_payment_at:null},
 {id:4,name:'واصل بالكامل',owner_id:'b',balance:0,customer_type:'system'},
 {id:5,name:'رصيد دائن',owner_id:'b',balance:-75,customer_type:'system'},
 {id:6,name:'بلا مسؤول',owner_id:null,balance:42.7,customer_type:'system'}
];
const data={rows,owners:[{id:'a',name:'مسؤول أول'},{id:'b',name:'مسؤول ثان'},{id:null,name:'غير مخصّص'}],scope:'جميع المستخدمين',
 unresolved_rows:[{id:-1,name:'حركة قديمة',owner_id:'a',customer_type:'system',effect:1100000}]};
const asOf='2026-11-30',view=options=>debtorView(data,{asOf,...options});
const ids=options=>view(options).rows.map(row=>row.id);

test('only positive balances count, with separate customer types and independent legacy entries',()=>{
 assert.deepEqual(ids(),[3,2,1,6]);
 assert.equal(view().total,29442.8);
 assert.deepEqual(view().breakdown.map(r=>[r.total,r.count]),[[19500.06,2],[9942.74,2]]);
 assert.equal(view().legacy.length,1);
 assert.deepEqual(ids({ownerId:'unassigned'}),[6]);
 assert.equal(view({ownerId:'b'}).legacy.length,0);
 assert.equal(view({ownerId:'a',category:'system'}).total,9900.04);
 assert.equal(view({ownerId:'a',category:'wholesale'}).legacy.length,0);
 assert.deepEqual(view({category:'system',ownerId:'a'}).counts,{all:2,wholesale:1,system:1});
 assert.equal(view({query:'لا يوجد'}).total,0);
});

test('day boundaries are based on Baghdad, and payments without a date never appear in a date window',()=>{
 assert.equal(paymentDays(rows[0].last_payment_at,asOf),29);
 assert.equal(paymentDays(rows[1].last_payment_at,asOf),30);
 assert.deepEqual(ids({payments:'older'}),[2]);
 assert.deepEqual(ids({payments:'recent'}),[1]);
 assert.deepEqual(ids({payments:'none'}),[3,6]);
 assert.equal(paymentDays(null,asOf),null);
 assert.equal(paymentDays('invalid',asOf),null);
 assert.equal(paymentDays('2026-11-29T21:00:00Z',asOf),0);
});

test('sorting preserves the source, reports and the priority of dated payments',()=>{
 assert.deepEqual(ids({order:'lowest'}),[6,1,2,3]);
 assert.deepEqual(ids({order:'oldest'}),[2,1,3,6]);
 assert.deepEqual(ids({order:'latest'}),[1,2,3,6]);
 assert.deepEqual(rows.map(r=>r.id),[1,2,3,4,5,6]);
 const result=view({groupByOwner:true,order:'latest'});
 assert.deepEqual(result.groups.map(g=>g.id),['a','b','unassigned']);
 assert.deepEqual(result.groups[0].rows.map(r=>r.id),[1,2]);
 assert.equal(balancesTotal(result.groups.map(g=>({balance:g.total}))),result.total);
 assert.deepEqual(ids({query:'أحمدعلي'}),[1]);
 assert.deepEqual(ids({query:'+٩٦٤٧٧٠١٢٣٤٥٦٧'}),[1]);
});

test('only valid, nonfuture report dates may be loaded',()=>{
 assert.equal(validReportDate('2024-02-29',asOf),true);
 assert.equal(validReportDate(asOf,asOf),true);
 for(const date of ['','2025-02-29','2026-13-01','2026-12-01','not-a-date','2026-11-3'])assert.equal(validReportDate(date,asOf),false);
 assert.equal(reportDate(asOf),'30/11/2026');
});

test('a grouped export uses every filtered account in the same order and safely separates the appendix',()=>{
 const result=view({order:'latest',groupByOwner:true});
 const html=balancesDocument(result.rows,{asOf,groupByOwner:true,showType:true,unresolved:result.legacy,sortLabel:'أحدث تسديد',query:'<img src=x>'});
 for(const word of ['أحدث تسديد','مسؤول أول','29,442.8','19,500.06','9,942.74','حركة قديمة','1,100,000','&lt;img','30/11/2026'])assert.ok(html.includes(word),word);
 assert.equal(html.includes('<img src=x>'),false);
 assert.ok(html.indexOf('أحمد علي')<html.indexOf('عميل آخر'));
 assert.ok(html.indexOf('عميل آخر')<html.indexOf('بلا تسديد'));
 for(const word of ['رصيد دائن','واصل بالكامل','07701234567'])assert.ok(!html.includes(word));
 assert.equal((html.match(/<tr class="printOwner">/g)||[]).length,4);
});

test('a single-channel document has one labelled amount without a duplicate total',()=>{
 for(const [category,label] of [['wholesale','إجمالي ديون الجملة'],['system','إجمالي ديون المنظومات']]){
  const report=view({category});
  const html=balancesDocument(report.rows,{asOf,groupByOwner:false,wholesale:report.wholesale,systems:report.systems});
  assert.ok(html.includes(label));
  assert.equal((html.match(/<div><span>إجمالي/g)||[]).length,1);
  assert.equal(html.includes('<span>ديون الجملة</span>'),false);
  assert.equal(html.includes('<span>ديون المنظومات</span>'),false);
 }
});
