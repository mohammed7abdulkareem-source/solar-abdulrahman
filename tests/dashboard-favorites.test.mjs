import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedFavorites,favoriteKey,favoriteLimit,readFavorites,writeFavorites} from '../app/dashboard-favorites.mjs';

const owner={id:'owner',active:true,is_admin:true};
const employee={id:'employee',active:true,permissions:{sale:true,stock:true}};
function memory(){
 const map=new Map();
 return {getItem:key=>map.get(key),setItem:(key,value)=>map.set(key,value)};
}

test('shortcut storage keeps the chosen order, scoped to the current account and cleared explicitly',()=>{
 const store=memory();
 assert.ok(writeFavorites(owner,['stockMovement','profit','stock','stockMovement'],store));
 assert.deepEqual(readFavorites(owner,store),['stockMovement','profit','stock']);
 assert.deepEqual(readFavorites(employee,store),[]);
 assert.ok(writeFavorites(employee,['users','stock','sale'],store));
 assert.deepEqual(JSON.parse(store.getItem(favoriteKey(employee.id))),['stock','sale']);
 assert.deepEqual(readFavorites({...employee,permissions:{sale:true}},store),['sale']);
 assert.deepEqual(readFavorites({...employee,active:false},store),[]);
 assert.ok(writeFavorites(owner,[],store));
 assert.deepEqual(readFavorites(owner,store),[]);
 assert.deepEqual(readFavorites(employee,store),['stock','sale']);
});

test('shortcuts honor role changes, restricted warehouses, unknown IDs and the visible limit',()=>{
 const ids=['home',null,'constructor','unknown','profit','users','sale','stock','stockMovement','warehouse','installations','purchase'];
 assert.deepEqual(allowedFavorites(owner,ids),['profit','users','sale','stock','stockMovement','warehouse'].slice(0,favoriteLimit));
 assert.deepEqual(allowedFavorites({...owner,user_type:'warehouse'},ids),['stock','stockMovement','warehouse']);
 assert.deepEqual(allowedFavorites({...owner,user_type:'installer'},ids),['installations']);
 assert.deepEqual(allowedFavorites(null,ids),[]);
});

test('disabled or malformed storage cannot break dashboard navigation',()=>{
 const broken={getItem(){throw Error();},setItem(){throw Error();}};
 for(const value of ['[',null,'["home","madeUp"]','{}','true']){
  assert.deepEqual(readFavorites(owner,{getItem:()=>value}),[]);
 }
 assert.deepEqual(readFavorites(owner,broken),[]);
 assert.equal(writeFavorites(owner,['sale'],broken),false);
 assert.equal(writeFavorites(null,['stock'],memory()),false);
});
