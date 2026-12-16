import test from 'node:test';
import assert from 'node:assert/strict';
import {publishProfitChange,subscribeProfitChanges} from '../app/profit-refresh.mjs';

function browser(t){
 const timers=new Map(),writes=[];
 const win=Object.assign(new EventTarget(),{
  localStorage:{setItem(key,value){writes.push([key,value]);}},
  setInterval(fn,delay){timers.set(fn,delay);return fn;},
  clearInterval(fn){timers.delete(fn);}
 });
 const doc=Object.assign(new EventTarget(),{hidden:false});
 globalThis.window=win;
 globalThis.document=doc;
 t.after(()=>{delete globalThis.window;delete globalThis.document;});
 return {win,doc,writes,timers};
}

test('a confirmed settlement invalidates the current view and other tabs without copying financial data',t=>{
 const {win,writes,timers}=browser(t);
 const calls=[];
 const unsubscribe=subscribeProfitChanges(changed=>calls.push(changed),{poll:false});
 assert.equal(timers.size,0);
 publishProfitChange();
 assert.deepEqual(calls,[true]);
 assert.equal(writes.length,1);
 const [[key,value]]=writes;
 assert.match(value,/^\d+-[0-9.e-]+$/);
 const storage=name=>win.dispatchEvent(Object.assign(new Event('storage'),{key:name}));
 storage('other-key');
 assert.deepEqual(calls,[true]);
 storage(key);
 assert.deepEqual(calls,[true,true]);
 win.localStorage.setItem=()=>{throw Error('Storage disabled');};
 publishProfitChange();
 assert.deepEqual(calls,[true,true,true]);
 unsubscribe();
 publishProfitChange();
 storage(key);
 assert.equal(calls.length,3);
});

test('remote balance checks run while visible and on resume, then stop when the view closes',t=>{
 const {win,doc,timers}=browser(t);
 const calls=[];
 const unsubscribe=subscribeProfitChanges(changed=>calls.push(changed));
 const [[poll,ms]]=timers;
 assert.equal(ms,60000);
 doc.hidden=true;
 poll();
 win.dispatchEvent(new Event('focus'));
 assert.deepEqual(calls,[]);
 doc.hidden=false;
 doc.dispatchEvent(new Event('visibilitychange'));
 win.dispatchEvent(new Event('focus'));
 assert.deepEqual(calls,[false]);
 unsubscribe();
 assert.equal(timers.size,0);
 win.dispatchEvent(new Event('online'));
 assert.deepEqual(calls,[false]);
});
