// Local Auth stub for browser tests. All reads and edits go through the
// migrated staff wizard. Refuse to modify any pre-existing account.
import assert from 'node:assert/strict';
import {db,sql,ids} from './version4-browser-support.mjs';

assert.match(db,/^solar_v4[45]\w*_browser$/);
export const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
export const adminCall=(action,key,payload)=>JSON.parse(sql(
 "select public.solar_admin_user_wizard('"+ids.admin+"',"+quote(action)+","+
 (key?quote(key):'null')+","+quote(JSON.stringify(payload))+"::jsonb)"));
export const created=new Set();
export async function adminHandler(body){
 const {action,request_id:key,password,...input}=body;
 if(action==='directory')return {ok:true,...adminCall(action,null,{})};
 if(action==='save_details'){
  assert.ok(!input.user_id&&password.length>=12);
  assert.match(key,/^[\da-f-]{36}$/);
  created.add(key);
  sql("insert into public.profiles(id,display_name,active,is_admin,user_type,permissions) values ("+
   quote(key)+",'حساب تجريبي',false,false,'admin_staff','{}')");
  return {ok:true,...adminCall(action,key,{...input,user_id:key,creating:true})};
 }
 assert.equal(action,'finalize');
 assert.ok(created.has(input.user_id));
 return {ok:true,...adminCall(action,key,input)};
}
