import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('the production version file includes fresh, bounded highlights for the app and notification service',()=>{
 const {version,releaseNotes}=JSON.parse(read('public/version.json'));
 assert.equal(version,JSON.parse(read('package.json')).version);
 assert.match(version,/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
 assert.ok(read('app/app-update.jsx').includes("APP_VERSION='"+version+"'"));
 assert.ok(read('public/sw.js').includes('solar-v'+version.replaceAll('.','-')));
 assert.equal(releaseNotes.version,version);
 assert.ok(releaseNotes.features.length>=1&&releaseNotes.features.length<=8);
 for(const line of releaseNotes.features){
  assert.ok(line.trim().length>=5&&line.length<=200);
  assert.doesNotMatch(line,/[\u0000-\u001f<>]|https?:\/\/|www\./i);
 }
 assert.ok(releaseNotes.features.map(line=>'• '+line).join('\n').length<=650);
});
