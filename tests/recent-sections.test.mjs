import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberSection, recentSections} from '../app/recent-sections.mjs';

const profile = {id:'a',active:true,user_type:'admin_staff',permissions:{sale:true,stock:true,cash:true}};
function memoryStore() {
  const values = new Map();
  return {getItem:key=>values.get(key) ?? null, setItem:(key,value)=>values.set(key,value)};
}
test('latest three permitted sections are deduplicated per authenticated user', () => {
  const storage = memoryStore();
  for (const id of ['sale','cash','stock','salesHistory','stock','home','users','invalid']) rememberSection(profile,id,storage);
  assert.deepEqual(recentSections(profile,storage), ['stock','salesHistory','cash']);
  assert.deepEqual(recentSections({...profile,id:'another'},storage), []);
  const revoked = {...profile, permissions:{sale:true}};
  assert.deepEqual(recentSections(revoked,storage), ['salesHistory']);
  rememberSection(revoked,'cash',storage);
  assert.deepEqual(recentSections(revoked,storage), ['salesHistory']);
  assert.deepEqual(recentSections({...profile,active:false},storage), []);
});
test('missing, unavailable, corrupt and manually seeded storage never grants a shortcut', () => {
  const broken = {getItem(){throw new Error('Unavailable');},setItem(){throw new Error('Unavailable');}};
  rememberSection(profile,'sale',broken);
  assert.deepEqual(recentSections(profile,broken), []);
  assert.deepEqual(recentSections(null), []);
  for (const raw of ['{','false','{}']) {
    assert.deepEqual(recentSections(profile,{getItem:()=>raw}), []);
  }
  const injected = {getItem:()=>JSON.stringify(['users','home','madeUp','sale','sale','cash'])};
  assert.deepEqual(recentSections(profile,injected), ['sale','cash']);
});
