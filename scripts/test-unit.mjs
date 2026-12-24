// The documented .test.mjs suites use synthetic fixtures; never run browser
// or SQL integration scripts against a deployment's environment.
import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
const files=readdirSync('tests').filter(name=>name.endsWith('.test.mjs')).sort().map(name=>join('tests',name));
if(!files.length) throw Error('NO_UNIT_TESTS_FOUND');
const environment={NODE_ENV:'test',TZ:'UTC'};
for(const name of ['PATH','HOME','USERPROFILE','SYSTEMROOT','TEMP','TMP','TMPDIR','LANG']){
  if(process.env[name]!==undefined)environment[name]=process.env[name];
}
const result=spawnSync(process.execPath,['--test',...files],{env:environment,stdio:'inherit'});
if(result.error) throw result.error;
process.exitCode=result.status??1;
