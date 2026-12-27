import test from 'node:test';
import assert from 'node:assert/strict';
import {exampleCapital} from './capital-test-data.mjs';
import {
 accountAmount,capitalDinar,capitalError,capitalGroups,capitalLineValue,capitalRelation,capitalTime,capitalView,verifyCapitalSnapshot
} from '../app/capital-model.mjs';
import {capitalDocument} from '../app/capital-document.mjs';
import {workspaceURL} from '../app/workspace-history.mjs';

const admin={id:'account',active:true,is_admin:true,user_type:'admin'};
const staff={id:'a',active:true,is_admin:false,user_type:'admin_staff',permissions:{capital:true}};
const groups=(s,personal=false)=>Object.fromEntries(capitalGroups(s,personal).map(g=>[g.key,g]));

test('the statement reconciles gross sides, advances, FX book value and signed cash without adding the transit twice',()=>{
 const s=exampleCapital(),before=structuredClone(s);
 assert.equal(verifyCapitalSnapshot(s,admin),s);
 const g=groups(s);
 assert.deepEqual(Object.keys(g),['stock','iqd','usd','receivable','prepayments','payable','advances']);
 for(const side of ['assets','liabilities']){
  const total=Object.values(g).filter(r=>r.side===side).reduce((n,r)=>n+r.total,0);
  assert.equal(total.toFixed(2),s[side].toFixed(2));
 }
 assert.equal(capitalView(g.iqd).total,230000.10);
 assert.equal(g.iqd.pending.length,1);
 assert.equal(g.usd.total,188250);
 assert.equal(g.usd.original,125.5);
 assert.equal(capitalView(g.iqd,{query:'قاصة الفرع الثاني'}).total,-20000);
 assert.equal(capitalView(g.iqd,{query:'قاصة الفرع الثاني'}).pending.length,1);
 assert.equal(capitalView(g.iqd,{query:'قيد الاستلام'}).total,50000.10);
 assert.equal(g.advances.rows.length,1);
 assert.equal(g.receivable.rows.length,2);
 assert.deepEqual(s,before);
});

test('scope and incomplete accounts fail closed, including a foreign allocation and third-party handover',()=>{
 const s=exampleCapital();
 for(const p of [null,{...admin,active:false},{...admin,user_type:'warehouse'},{...admin,user_type:'installer'},staff]){
  assert.throws(()=>verifyCapitalSnapshot(s,p),/نطاق الحساب/);
 }
 s.scope='own';
 assert.throws(()=>verifyCapitalSnapshot(s,staff),/نطاق الحساب/);
 s.cash.allocations=[{...s.cash.allocations[0],iqd:s.cash.iqd,usd:s.cash.usd,usdBook:s.cash.usdBook}];
 assert.doesNotThrow(()=>verifyCapitalSnapshot(s,staff));
 assert.throws(()=>verifyCapitalSnapshot(s,{...staff,permissions:{capital:false}}),/نطاق الحساب/);
 s.cash.pendingHandovers[0].senderId='c';
 assert.throws(()=>verifyCapitalSnapshot(s,staff),/نطاق الحساب/);
 for(const change of [
  v=>v.net+=.01,v=>v.assets-=1,v=>v.stock.value+=.02,v=>v.suppliers.rows[0].balance+=1,v=>v.customers.rows.pop(),
  v=>v.cash.iqd+=10,v=>v.cash.allocations.pop(),v=>v.cash.usd+=.01,v=>v.cash.usdBook+=.01,
  v=>delete v.stock.rows[0].bookQty,v=>delete v.cash.pendingHandovers,v=>delete v.suppliers.rows[0].amount,
  v=>v.cash.pendingHandovers[0].createdAt='invalid',v=>v.currency='USD',v=>v.asOf='invalid'
 ]){
  const invalid=exampleCapital();change(invalid);
  assert.throws(()=>verifyCapitalSnapshot(invalid,admin),/التحقق/);
 }
 assert.match(capitalError({code:'42501'}),/صلاحيات/);
 assert.match(capitalError({code:'57014'}),/تأخّر/);
 assert.doesNotMatch(capitalError({message:'raw SQL detail'}),/raw SQL/);
});

test('an empty ledger stays usable and optional zero balances are collapsed',()=>{
 const s=exampleCapital();
 for(const g of [s.cash,s.stock,s.customers,s.suppliers]){
  for(const k of Object.keys(g))g[k]=Array.isArray(g[k])?[]:0;
 }
 s.net=s.assets=s.liabilities=0;
 assert.deepEqual(Object.keys(groups(verifyCapitalSnapshot(s,admin))),['stock','iqd','receivable','payable']);
 assert.equal(capitalRelation(s.net),'الموجودات تساوي المطلوبات');
 assert.ok(capitalDocument(s,false,capitalView(groups(s).payable)).html.includes('لا توجد بيانات'));
});

test('search handles Arabic numerals, diacritics and formatted phone numbers with deterministic sorting',()=>{
 const s=exampleCapital(),g=groups(s);
 assert.equal(capitalView(g.receivable).rows[0].balance,125000);
 assert.equal(capitalView(g.receivable,{query:'اَلأمَل'}).total,125000);
 assert.equal(capitalView(g.receivable,{query:'٠٧٠٠٠٠٠٠٠٠١'}).total,75000);
 assert.equal(capitalView(g.receivable,{query:'غير موجود'}).total,0);
 assert.equal(capitalView(g.stock,{query:'a١٢٣ test'}).rows.length,1);
 assert.equal(capitalView(g.stock,{query:'بطاريات'}).total,300000.375);
 const sorted=capitalView(g.receivable,{sort:'name'});
 assert.ok(sorted.rows[0].name.localeCompare(sorted.rows[1].name,'ar')<0);
 assert.equal(g.receivable.rows[0].balance,75000);
 assert.equal(capitalView(g.stock).rows.length,3);
});

test('book inventory includes reservations, keeps precise totals and does not export a hidden cost',()=>{
 const s=exampleCapital();
 Object.assign(s.stock.rows[0],{bookCost:777777,floorSource:'configured'});
 const group=groups(s,true).stock;
 const view=capitalView(group);
 assert.equal(capitalLineValue(group,group.rows[0]),300000.375);
 assert.equal(view.total,700400.38);
 const {html}=capitalDocument(s,true,view);
 assert.match(html,/700,400\.38/);
 assert.match(html,/300,000\.38/);
 assert.match(html,/محجوز 1/);
 assert.match(html,/0\.04/);
 assert.match(html,/TEST &amp; CO/);
 assert.doesNotMatch(html,/777,777|777777|صنف بلا رصيد/);
 const denied=capitalView({...group,rows:[{...group.rows[0],cost:null}],total:0});
 assert.equal(capitalLineValue(denied,denied.rows[0]),null);
 const hidden=capitalDocument(s,true,denied).html;
 assert.doesNotMatch(hidden,/777,777|777777/);
 assert.match(hidden,/لم تتوفر لها قيمة/);
 assert.doesNotMatch(html,/لم تتوفر لها قيمة/);
});

test('filtered export uses the same set, original foreign amount, unfiltered total and escaped input',()=>{
 const s=exampleCapital(),g=groups(s);
 const usd=capitalView(g.payable,{currency:'USD'});
 assert.equal(usd.total,1500000.25);
 assert.equal(usd.unfilteredTotal,1600000.25);
 const {html,title}=capitalDocument(s,false,usd);
 assert.match(title,/نتائج مفلترة/);
 assert.match(html,/1,000 \$/);
 assert.match(html,/1,500,000\.25/);
 assert.match(html,/1,600,000\.25/);
 assert.doesNotMatch(html,/مورد محلي|مورد السلفة/);
 const credit=capitalDocument(s,false,capitalView(g.prepayments)).html;
 assert.match(credit,/مورد السلفة/);
 assert.doesNotMatch(credit,/مورد محلي|مورد خارجي/);
 assert.equal(accountAmount({amount:-9},true),9);
 assert.equal(accountAmount({amount:9},true),-9);
 const unexpected='<img src=x onerror=example>';
 g.receivable.rows[0].name=unexpected;
 const search=capitalDocument(s,false,capitalView(g.receivable,{query:unexpected})).html;
 assert.ok(!search.includes(unexpected));
 assert.match(search,/&lt;img src=x onerror=example&gt;/);
});

test('foreign amounts with zero book balance stay on the correct side',()=>{
 const s=exampleCapital();
 s.suppliers.rows.push({name:'مورد بعملة أجنبية',balance:0,currency:'USD',amount:-10});
 const g=groups(verifyCapitalSnapshot(s,admin));
 const v=capitalView(g.prepayments,{currency:'USD'});
 assert.equal(v.total,0);
 assert.equal(v.rows.length,1);
 assert.match(capitalDocument(s,false,v).html,/10 \$/);
});

test('net, currency, snapshot time and precise values remain readable for mobile and PDF',()=>{
 assert.equal(capitalDinar(-117316.10),'-117,316');
 assert.equal(capitalDinar(-117316.10,true),'-117,316.10');
 assert.equal(capitalDinar(-.01),'-0.01');
 assert.equal(capitalDinar(12000,true),'12,000');
 assert.equal(capitalDinar(null),'—');
 assert.equal(capitalTime('2026-12-26T22:44:00Z'),'27/12/2026 · 01:44');
 const {html,filename}=capitalDocument(exampleCapital());
 assert.match(filename,/تقرير رأس المال — 27-12-2026/);
 assert.match(html,/المطلوبات أكبر من الموجودات/);
 assert.match(html,/-201,349\.77/);
 assert.ok(html.indexOf('إجمالي الموجودات')<html.indexOf('إجمالي المطلوبات'));
 assert.doesNotMatch(html,/عميل الأمل|مورد السلفة|قاصة الفرع الثاني/);
 assert.equal(workspaceURL('home','https://example.test/?section=capital&capitalView=stock&keep=true'),'/?keep=true');
});
