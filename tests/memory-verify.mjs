import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const local=createRequire(process.env.SOLAR_QA_DEPS+'/package.json');
const {PGlite}=local('@electric-sql/pglite');
const pg=new PGlite('memory://');
try{
 for(const key of ['base','upgrade','cases']){
  const sql=await readFile('tests/memory-'+key+'.sql','utf8');
  await pg.exec(key==='upgrade'?'begin;\n'+sql+'\ncommit;':sql);
 }
}finally{await pg.close()}
