import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

export async function printFixtureServer(modules=['pdf-share.mjs']){
 const routes=new Map();
 for(const name of modules){
  routes.set('/'+name,{type:'application/javascript',body:await readFile(new URL('../app/'+name,import.meta.url))});
 }
 for(const weight of ['regular','bold']){
  const path='/fonts/noto-naskh-arabic-'+weight+'.woff';
  routes.set(path,{type:'font/woff',body:await readFile(new URL('../public'+path,import.meta.url))});
 }
 return createServer((req,res)=>{
  const asset=routes.get(req.url);
  if(asset){res.setHeader('Content-Type',asset.type);res.end(asset.body);return;}
  res.writeHead(req.url==='/'?200:404,{'Content-Type':'text/html'});
  res.end('<!doctype html><title>Local print fixture</title>');
 });
}
