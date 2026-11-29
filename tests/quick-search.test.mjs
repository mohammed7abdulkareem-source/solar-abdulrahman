import test from 'node:test';
import assert from 'node:assert/strict';
import {searchCategories,searchSections,balanceCaption,searchBalanceAmount} from '../app/quick-search-utils.mjs';

test('quick search categories follow live role capabilities even with stale administrator flags',()=>{
 const p={active:true,user_type:'admin_staff',is_admin:false,permissions:{cash:true}};
 assert.deepEqual(searchCategories(p),['all']);
 assert.deepEqual(searchCategories({...p,permissions:{customerCreate:true,sale:true,suppliers:true}}),['all','customers','products','suppliers']);
 assert.deepEqual(searchCategories({...p,is_admin:true}),['all','customers','products','suppliers']);
 assert.deepEqual(searchCategories({...p,is_admin:true,user_type:'warehouse'}),['all','products']);
 assert.deepEqual(searchCategories({...p,is_admin:true,user_type:'installer'}),['all']);
 assert.deepEqual(searchCategories({...p,active:false,is_admin:true,user_type:'warehouse'}),['all']);
});
test('section shortcuts search Arabic words in any order and exclude unauthorized destinations',()=>{
 const groups=[['sales',[['sale','فاتورة بَيْع جملة'],['purchase','فاتورة شراء'],['users','المستخدمون']]]];
 const p={active:true,user_type:'admin_staff',permissions:{sale:true}};
 assert.deepEqual(searchSections(groups,p,'جملة بيع'),[['sale','فاتورة بَيْع جملة']]);
 assert.deepEqual(searchSections(groups,p,'فاتورة'),[['sale','فاتورة بَيْع جملة']]);
 assert.deepEqual(searchSections(groups,p,''),[]);
});
test('account captions distinguish a customer debt, credit and settled balance from supplier debt',()=>{
 assert.equal(balanceCaption(100),'مطلوب من الزبون');
 assert.equal(balanceCaption(-100),'رصيد للزبون');
 assert.equal(balanceCaption(0),'الحساب مسدد');
 assert.equal(balanceCaption(100,true),'مستحق للمورد');
 assert.equal(balanceCaption(-100,true),'رصيدنا عند المورد');
});

test('a live downgrade discards already returned entity results, including counts',async()=>{
 const {scopedSearchResults}=await import('../app/quick-search-utils.mjs');
 const reply={customers:[{id:1}],products:[{id:2}],suppliers:[{id:3}],more:{customers:true,products:true,suppliers:true}};
 const profile={id:'office',active:true,user_type:'admin_staff',permissions:{sale:true,customers:true}};
 assert.deepEqual(scopedSearchResults(profile,'customers',reply),{customers:[{id:1}],products:[],suppliers:[],more:{customers:true}});
 const restricted={...profile,permissions:{tahseel:true,tahseelFull:true,salesDeleteOwn:true}};
 assert.deepEqual(scopedSearchResults(restricted,'all',reply),{customers:[],products:[],suppliers:[],more:{}});
 assert.deepEqual(scopedSearchResults(restricted,'products',reply),{customers:[],products:[],suppliers:[],more:{}});
});

test('supplier search filters protected records while retaining an unprotected namesake',async()=>{
 const {scopedSearchResults}=await import('../app/quick-search-utils.mjs');
 const staff={id:'abdulrahman',active:true,permissions:{suppliers:true}};
 const reply={suppliers:[{id:1,name:'عبدالرحمن',admin_only:true},{id:2,name:'عبدالرحمن'}]};
 assert.deepEqual(scopedSearchResults(staff,'suppliers',reply).suppliers,[reply.suppliers[1]]);
 assert.deepEqual(scopedSearchResults({...staff,is_admin:true},'suppliers',reply).suppliers,reply.suppliers);
});

test('familiar Iraqi terms find only accessible destinations',()=>{
 const groups=[['أقسام',[['cash','الصندوق'],['customers','العملاء'],['stock','المخزون']]]];
 const admin={active:true,is_admin:true,user_type:'admin_staff'};
 assert.deepEqual(searchSections(groups,admin,'قاصة'),[['cash','الصندوق']]);
 assert.deepEqual(searchSections(groups,admin,'زبائن'),[['customers','العملاء']]);
 assert.deepEqual(searchSections(groups,admin,'مخازن'),[['stock','المخزون']]);
 assert.deepEqual(searchSections(groups,{active:true,user_type:'installer'},'قاصة'),[]);
});
test('an unavailable balance is distinguishable from a settled account',()=>{
 for(const value of [null,undefined,'','  ','bad',Infinity]){
  assert.equal(searchBalanceAmount(value),null);
  assert.equal(balanceCaption(value),'الرصيد غير متاح');
 }
 assert.equal(searchBalanceAmount('0'),0);
 assert.equal(balanceCaption('0'),'الحساب مسدد');
});
