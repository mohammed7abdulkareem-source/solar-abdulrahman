import test from 'node:test';
import assert from 'node:assert/strict';
import {bindDisplayPreference} from '../app/display-preference.mjs';

function fixture(){
 const browser=new EventTarget(),data=new Map(),attrs=new Map(),states=[];
 browser.localStorage={
  getItem:key=>data.get(key)??null,
  setItem:(key,value)=>data.set(key,value),
  removeItem:key=>data.delete(key)
 };
 const body={setAttribute:(key,value)=>attrs.set(key,value),removeAttribute:key=>attrs.delete(key)};
 const bind=user=>bindDisplayPreference(user,value=>states.push(value),browser,body);
 const storage=key=>browser.dispatchEvent(Object.assign(new Event('storage'),{key}));
 return {browser,data,attrs,states,bind,storage};
}

test('larger text is opt-in, reversible, and limited to this user on the device',()=>{
 const {bind,attrs,data}=fixture();
 const first=bind('first');
 assert.equal(attrs.has('data-solar-text'),false);
 first.toggle();
 assert.equal(attrs.get('data-solar-text'),'large');
 first.dispose();
 assert.equal(attrs.has('data-solar-text'),false);
 const other=bind('other');
 assert.equal(attrs.has('data-solar-text'),false);
 other.toggle();
 first.dispose();
 assert.equal(attrs.get('data-solar-text'),'large');
 other.dispose();
 const again=bind('first');
 assert.equal(attrs.get('data-solar-text'),'large');
 again.toggle();
 assert.equal(attrs.has('data-solar-text'),false);
 assert.deepEqual([...data.keys()],['solar-large-text:other']);
 again.dispose();
});

test('the control follows preference changes in other tabs until disposal',()=>{
 const {bind,states,storage,data,attrs}=fixture();
 const control=bind('one');
 data.set('solar-large-text:one','large');
 storage('solar-large-text:two');
 assert.equal(states.length,1);
 storage('solar-large-text:one');
 assert.equal(attrs.get('data-solar-text'),'large');
 data.clear();
 storage(null);
 assert.equal(attrs.has('data-solar-text'),false);
 control.dispose();
 storage(null);
 control.toggle();
 assert.equal(states.length,3);
});

test('private browsing with blocked storage still allows temporary text enlargement',()=>{
 const {bind,browser,states,attrs}=fixture();
 Object.defineProperty(browser,'localStorage',{get(){throw new Error('unavailable');}});
 const control=bind('one');
 control.toggle();
 assert.deepEqual(states.at(-1),{large:true,temporary:true});
 assert.equal(attrs.get('data-solar-text'),'large');
 control.dispose();
 assert.equal(attrs.has('data-solar-text'),false);
});
